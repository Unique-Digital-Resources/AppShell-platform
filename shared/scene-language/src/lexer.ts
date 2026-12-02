/**
 * Scene Language — Lexer
 * ======================
 * The tokenizer of the CSS-like scene script format. Produces a flat token
 * stream (words, quoted strings, numbers, and the punctuation `{ } : ;`)
 * with 1-based line/column positions for precise error messages.
 *
 * Comments: `/* … *\/` (may span lines) and `// …` to end of line. Strings:
 * double or single quoted with `\` escapes. Words: any run of non-space,
 * non-punctuation characters (identifiers, enum values, `#66AAFF` colors,
 * negative numbers — numeric classification happens in the parser).
 *
 * Architecture position: shared/scene-language (reusable, headless
 * AI/human harness language over the domain foundations).
 * Spec: the Applications API page on the website's Documentation page.
 */

/** One lexed token. */
export interface SceneToken {
  /** Word / string / number / punct (`{` `}` `:` `;`). */
  readonly type: "word" | "string" | "number" | "punct";
  readonly value: string;
  readonly line: number;
  readonly column: number;
}

/** Lexes the whole script; returns tokens or a positioned error. */
export function lexSceneScript(source: string): { ok: true; tokens: SceneToken[] } | { ok: false; message: string; line: number; column: number } {
  const tokens: SceneToken[] = [];
  let line = 1;
  let column = 1;
  let i = 0;

  const punct = new Set(["{", "}", ":", ";"]);

  /** Punctuation must be free-standing (not glued into a word). */
  const punctOf = (ch: string): boolean => punct.has(ch);

  while (i < source.length) {
    const ch = source[i];
    if (ch === "\n") {
      i++;
      line++;
      column = 1;
      continue;
    }
    if (ch === " " || ch === "\t" || ch === "\r") {
      i++;
      column++;
      continue;
    }
    // comments
    if (ch === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      continue; // the newline itself is handled next loop
    }
    if (ch === "/" && source[i + 1] === "*") {
      const startLine = line;
      const startColumn = column;
      i += 2;
      column += 2;
      let closed = false;
      while (i < source.length) {
        if (source[i] === "*" && source[i + 1] === "/") {
          i += 2;
          column += 2;
          closed = true;
          break;
        }
        if (source[i] === "\n") {
          line++;
          column = 1;
        } else {
          column++;
        }
        i++;
      }
      if (!closed) {
        return { ok: false, message: "unterminated /* comment", line: startLine, column: startColumn };
      }
      continue;
    }
    // strings
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      const startColumn = column;
      let value = "";
      i++;
      column++;
      let closed = false;
      while (i < source.length) {
        const c = source[i];
        if (c === "\\" && i + 1 < source.length) {
          const next = source[i + 1];
          value += next === "n" ? "\n" : next === "t" ? "\t" : next;
          i += 2;
          column += 2;
          continue;
        }
        if (c === quote) {
          i++;
          column++;
          closed = true;
          break;
        }
        if (c === "\n") {
          // strings may not span lines — keeps errors simple
          break;
        }
        value += c;
        i++;
        column++;
      }
      if (!closed) {
        return { ok: false, message: `unterminated string starting with ${quote}`, line: startLine, column: startColumn };
      }
      tokens.push({ type: "string", value, line: startLine, column: startColumn });
      continue;
    }
    // punctuation
    if (punctOf(ch)) {
      tokens.push({ type: "punct", value: ch, line, column });
      i++;
      column++;
      continue;
    }
    // words — runs until whitespace, punct, quote or comment start
    let word = "";
    const startLine = line;
    const startColumn = column;
    while (i < source.length) {
      const c = source[i];
      if (c === " " || c === "\t" || c === "\r" || c === "\n") break;
      if (punctOf(c)) break;
      if (c === '"' || c === "'") break;
      if (c === "/" && (source[i + 1] === "/" || source[i + 1] === "*")) break;
      word += c;
      i++;
      column++;
    }
    if (word.length === 0) {
      // only possible for stray backslashes etc.
      return { ok: false, message: `unexpected character '${ch}'`, line, column };
    }
    tokens.push({ type: "word", value: word, line: startLine, column: startColumn });
  }
  return { ok: true, tokens };
}

/** Numbers: JSON-style with optional sign (also matched inside the parser). */
export const SCENE_NUMBER_RE = /^-?(?:\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?$|^-\.\d+(?:[eE][+-]?\d+)?$/;
