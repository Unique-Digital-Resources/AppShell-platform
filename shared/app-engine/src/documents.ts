/**
 * App Engine — Documents (sectioned document format)
 * ==================================================
 * Tokenizer, parser, canonical printer and fluent builder for "sectioned
 * documents": a compact, human-readable text format for application
 * documents (optional `!format vN` header, `[section]` blocks, one entry per
 * line, `//` comments, double-quoted strings with escapes, JSON-style
 * numbers). Entries keep both their raw text (so foreign line formats can be
 * embedded verbatim) and their token stream (for structured codecs).
 * Pure text in / text out — no DOM, no storage, no side effects.
 *
 * Architecture position: shared/app-engine (reusable, headless runtime infrastructure).
 * Spec: docs/02-formal-architecture-specification.md §4.1.
 */

/** One lexed token of a document line. */
export type DocToken =
  | { kind: "word"; value: string }
  | { kind: "string"; value: string }
  | { kind: "number"; value: number };

/** One entry (non-empty line) inside a section. Keeps both the raw text and
 *  its token stream: raw for embedding foreign line formats, tokens for
 *  structured codecs. */
export interface DocumentEntry {
  raw: string;
  tokens: DocToken[];
}

export interface DocumentHeader {
  format: string;
  version: number;
}

/** A parsed sectioned document. Section order = insertion order of the Map. */
export interface SectionedDocument {
  header: DocumentHeader | null;
  sections: Map<string, DocumentEntry[]>;
}

export type DocumentParseResult =
  | { ok: true; doc: SectionedDocument }
  | { ok: false; error: string };

/** Bare tokens that are numbers: JSON-style integers/decimals with optional
 *  leading sign and exponent (`-120`, `3.5`, `1e3`, `-0.25`), plus the
 *  signed leading-dot form (`-.5`). One combined regex by design. */
const NUMBER_TOKEN_RE = /^-?(?:\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?$|^-\.\d+(?:[eE][+-]?\d+)?$/;

/** Document header line, e.g. `!graphics v1`. */
const HEADER_LINE_RE = /^!(.+?)\s+v(\d+)$/;

/** Section opener `[name]`; the name is constrained to letters/digits/dashes. */
// section names: letters/digits/dashes/DOTS (the dot namespaced sections
// carry per-ANIMATION timelines — "[timeline.an1]", "[anim.an1]", …)
const SECTION_LINE_RE = /^\[([a-z0-9.-]+)\]$/i;

/** Strings that may stay bare (unquoted) in `DocumentBuilder.line()` output. */
const BARE_WORD_RE = /^[A-Za-z0-9_\-./:@+]+$/;

/** Index of the `//` starting a line comment (outside strings only), or -1.
 *  Quote-aware: `//` inside a double-quoted string does not start a comment,
 *  and `\"` inside a string does not close it. */
function findCommentStart(line: string): number {
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inString) {
      if (ch === "\\") i++; // skip the escaped character
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === "/" && line[i + 1] === "/") {
      return i;
    }
  }
  return -1;
}

/** Remove a `//` comment (outside strings) and trailing whitespace. */
function stripLineComment(line: string): string {
  const start = findCommentStart(line);
  const code = start >= 0 ? line.slice(0, start) : line;
  return code.replace(/\s+$/, "");
}

/** Quote a string value, escaping `" \ \n \t \r` (document escape set). */
function quoteDocumentString(value: string): string {
  let out = '"';
  for (const c of value) {
    if (c === "\\") out += "\\\\";
    else if (c === '"') out += '\\"';
    else if (c === "\n") out += "\\n";
    else if (c === "\t") out += "\\t";
    else if (c === "\r") out += "\\r";
    else out += c;
  }
  return out + '"';
}

/** Tokenize one line. Whitespace separates tokens. `//` starts a comment
 *  (stripped to end of line) OUTSIDE strings only. Double-quoted strings
 *  support escapes: \" \\ \n \t \r. Numbers: JSON-style integers/decimals
 *  with optional leading sign and exponent (e.g. -120, 3.5, 1e3, -0.25).
 *  Everything else (including `{`, `}`, `!flag`, `#fff` when it survives
 *  comment rules) is a word token. Empty/comment-only lines → []. */
export function tokenizeDocumentLine(
  line: string,
): { ok: true; tokens: DocToken[] } | { ok: false; error: string } {
  const start = findCommentStart(line);
  const code = start >= 0 ? line.slice(0, start) : line;
  const tokens: DocToken[] = [];
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      i++;
      continue;
    }
    if (ch === '"') {
      i++; // opening quote
      let value = "";
      let closed = false;
      while (i < code.length) {
        const c = code[i];
        if (c === "\\") {
          const next = code[i + 1];
          if (next === '"') {
            value += '"';
            i += 2;
          } else if (next === "\\") {
            value += "\\";
            i += 2;
          } else if (next === "n") {
            value += "\n";
            i += 2;
          } else if (next === "t") {
            value += "\t";
            i += 2;
          } else if (next === "r") {
            value += "\r";
            i += 2;
          } else {
            value += c; // unknown escape: keep the backslash literally
            i += 1;
          }
        } else if (c === '"') {
          closed = true;
          i++;
          break;
        } else {
          value += c;
          i++;
        }
      }
      if (!closed) {
        return {
          ok: false,
          error: `unterminated string in document line: ${JSON.stringify(line)}`,
        };
      }
      tokens.push({ kind: "string", value });
      continue;
    }
    // Word token: runs until whitespace or an opening quote.
    let word = "";
    while (i < code.length) {
      const c = code[i];
      if (c === " " || c === "\t" || c === "\r" || c === "\n" || c === '"') break;
      word += c;
      i++;
    }
    tokens.push(
      NUMBER_TOKEN_RE.test(word)
        ? { kind: "number", value: Number(word) }
        : { kind: "word", value: word },
    );
  }
  return { ok: true, tokens };
}

/** Parse a whole document. Rules:
 *  - optional header as the FIRST non-empty line: `!format vN` (e.g. `!graphics v1`);
 *    a `!`-line elsewhere is an error
 *  - `[name]` opens a section; name must match /^[a-z0-9-]+$/i; duplicate section
 *    names are an error
 *  - every other non-empty line becomes an entry of the current section; an entry
 *    before any section header is an error
 *  - empty lines are skipped; `//` comments allowed anywhere
 *  - entries keep their raw text (comment-stripped, trailing whitespace trimmed)
 *    and tokens
 *  - error messages include the 1-based line number. */
export function parseSectionedDocument(text: string): DocumentParseResult {
  const sections = new Map<string, DocumentEntry[]>();
  let header: DocumentHeader | null = null;
  let sawFirstContent = false;
  let current: DocumentEntry[] | null = null;

  const lines = text.split("\n");
  for (let idx = 0; idx < lines.length; idx++) {
    const lineNo = idx + 1;
    const original = lines[idx].endsWith("\r") ? lines[idx].slice(0, -1) : lines[idx];
    const raw = stripLineComment(original);
    if (raw.trim() === "") continue; // empty or comment-only line
    const trimmed = raw.trim();

    if (trimmed.startsWith("!")) {
      if (!sawFirstContent) {
        const m = HEADER_LINE_RE.exec(trimmed);
        if (m) {
          header = { format: m[1], version: Number(m[2]) };
          sawFirstContent = true;
          continue;
        }
        return {
          ok: false,
          error:
            `Line ${lineNo}: malformed document header (expected "!<format> v<version>"): ` +
            JSON.stringify(trimmed),
        };
      }
      return {
        ok: false,
        error:
          `Line ${lineNo}: "!" header line is only allowed as the first non-empty line: ` +
          JSON.stringify(trimmed),
      };
    }
    sawFirstContent = true;

    if (trimmed.startsWith("[")) {
      const m = SECTION_LINE_RE.exec(trimmed);
      if (!m) {
        return {
          ok: false,
          error:
            `Line ${lineNo}: invalid section header (expected "[name]" with a name of ` +
            `letters/digits/dashes): ${JSON.stringify(trimmed)}`,
        };
      }
      const name = m[1];
      if (sections.has(name)) {
        return { ok: false, error: `Line ${lineNo}: duplicate section "${name}"` };
      }
      const entries: DocumentEntry[] = [];
      sections.set(name, entries);
      current = entries;
      continue;
    }

    if (current === null) {
      return {
        ok: false,
        error: `Line ${lineNo}: entry before any section header: ${JSON.stringify(trimmed)}`,
      };
    }
    const tok = tokenizeDocumentLine(raw);
    if (!tok.ok) {
      return { ok: false, error: `Line ${lineNo}: ${tok.error}` };
    }
    current.push({ raw, tokens: tok.tokens });
  }

  return { ok: true, doc: { header, sections } };
}

/** Print a token back to its textual form (strings re-quoted with escapes). */
export function docTokenToText(token: DocToken): string {
  if (token.kind === "word") return token.value;
  if (token.kind === "number") return String(token.value);
  return quoteDocumentString(token.value);
}

/** Deterministic canonical printer for a SectionedDocument (header line,
 *  then each section: `[name]` followed by its entry raw lines, sections
 *  separated by one blank line, file ends with a single newline). */
export function printSectionedDocument(doc: SectionedDocument): string {
  const blocks: string[] = [];
  if (doc.header) {
    blocks.push(`!${doc.header.format} v${doc.header.version}\n`);
  }
  for (const [name, entries] of doc.sections) {
    if (entries.length === 0) {
      blocks.push(`[${name}]\n`);
    } else {
      blocks.push(`[${name}]\n${entries.map((e) => e.raw).join("\n")}\n`);
    }
  }
  return blocks.join("\n");
}

/** Render one `DocumentBuilder.line()` part: numbers as String(n), booleans
 *  as the bare words true/false, strings bare only when they are non-empty
 *  safe words (letters, digits, _ - . / : @ +). */
function documentPartToText(part: string | number | boolean): string {
  if (typeof part === "number") return String(part);
  if (typeof part === "boolean") return part ? "true" : "false";
  if (part !== "" && BARE_WORD_RE.test(part)) return part;
  return quoteDocumentString(part);
}

/** Fluent builder producing canonical document text (the write-side API). */
export class DocumentBuilder {
  private readonly header: DocumentHeader;
  private readonly sections = new Map<string, DocumentEntry[]>();
  private current: DocumentEntry[] | null = null;

  constructor(format: string, version: number) {
    this.header = { format, version };
  }

  /** Switch to (or create) a section. */
  section(name: string): this {
    let entries = this.sections.get(name);
    if (!entries) {
      entries = [];
      this.sections.set(name, entries);
    }
    this.current = entries;
    return this;
  }

  /** Append one entry to the current section. Strings are auto-quoted when
   *  they contain whitespace, quotes, backslash, `#`, `[`, `]`, `{`, `}`, `,`
   *  or are empty; safe words (letters, digits, _ - . / : @ +) stay bare.
   *  Booleans print as the bare words true/false. Numbers as String(n).
   *  Throws when called before section() or with no parts at all. */
  line(...parts: Array<string | number | boolean>): this {
    const entries = this.requireSection("line()");
    if (parts.length === 0) {
      throw new Error("DocumentBuilder.line(): called with no parts (an entry needs at least one)");
    }
    this.pushRaw(entries, parts.map(documentPartToText).join(" "));
    return this;
  }

  /** Append a raw entry line (re-tokenized for consistency; throws when the
   *  line fails tokenization, contains a newline, is empty/comment-only, or
   *  would be reserved structure — a `!` header or a `[name]` section line). */
  rawLine(text: string): this {
    const entries = this.requireSection("rawLine()");
    if (/[\n\r]/.test(text)) {
      throw new Error("DocumentBuilder.rawLine(): line must not contain a newline");
    }
    const raw = stripLineComment(text);
    const trimmed = raw.trim();
    if (trimmed === "") {
      throw new Error("DocumentBuilder.rawLine(): line is empty (or comment-only)");
    }
    if (trimmed.startsWith("!")) {
      throw new Error(
        `DocumentBuilder.rawLine(): lines starting with "!" are reserved for the document header: ` +
          JSON.stringify(trimmed),
      );
    }
    if (SECTION_LINE_RE.test(trimmed)) {
      throw new Error(
        `DocumentBuilder.rawLine(): "[name]" section lines cannot be raw entries: ` +
          JSON.stringify(trimmed),
      );
    }
    this.pushRaw(entries, raw);
    return this;
  }

  toString(): string {
    return printSectionedDocument({ header: this.header, sections: this.sections });
  }

  private requireSection(method: string): DocumentEntry[] {
    if (this.current === null) {
      throw new Error(`DocumentBuilder.${method}: called before section()`);
    }
    return this.current;
  }

  /** Append an entry with tokens re-derived from its raw text, so builder
   *  output and `parseSectionedDocument` always agree token-for-token. */
  private pushRaw(entries: DocumentEntry[], raw: string): void {
    const tok = tokenizeDocumentLine(raw);
    if (!tok.ok) {
      throw new Error(`DocumentBuilder: ${tok.error}`);
    }
    entries.push({ raw, tokens: tok.tokens });
  }
}
