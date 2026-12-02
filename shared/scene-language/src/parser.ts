/**
 * Scene Language — Parser
 * ========================
 * The recursive-descent parser of the CSS-like scene script format. Grammar
 * (see the Applications API documentation page for the human version):
 *
 *   script    := "scene" [name] block
 *   block     := "{" statement* "}"
 *   statement := rule | remove
 *   rule      := kind [name] declBlock
 *   remove    := "remove" kind [name] [declBlock] [";"]
 *   declBlock := "{" declaration* "}"
 *   declaration := prop ":" value+ [";"]    // trailing ";" optional (CSS)
 *   value     := number | string | word
 *
 * Parse errors fail CLOSED (nothing applies). Semantic errors (unknown
 * kind/property, bad value, missing identity) are detected later by the
 * engine against the profile's kind table and only skip their statement.
 *
 * Architecture position: shared/scene-language (reusable, headless
 * AI/human harness language over the domain foundations).
 * Spec: the Applications API page on the website's Documentation page.
 */

import { lexSceneScript, SCENE_NUMBER_RE, type SceneToken } from "./lexer";
import type { SceneValue } from "./types";

/** One parsed declaration: `prop: value value …`. */
export interface SceneDeclaration {
  readonly prop: string;
  readonly values: readonly SceneValue[];
  readonly line: number;
}

/** One parsed element rule: `kind name { … }`. */
export interface SceneRule {
  readonly type: "rule";
  readonly kind: string;
  readonly name: string | null;
  readonly declarations: readonly SceneDeclaration[];
  readonly line: number;
}

/** One parsed removal: `remove kind name { … }` (props identify the target). */
export interface SceneRemove {
  readonly type: "remove";
  readonly kind: string;
  readonly name: string | null;
  readonly declarations: readonly SceneDeclaration[];
  readonly line: number;
}

export type SceneStatement = SceneRule | SceneRemove;

/** A parsed, not-yet-planned script. */
export interface SceneScript {
  readonly name: string | null;
  readonly statements: readonly SceneStatement[];
}

export type SceneParseResult =
  | { ok: true; script: SceneScript }
  | { ok: false; message: string; line: number; column: number };

/** Parses scene script text into a plan-ready script. */
export function parseSceneScript(source: string): SceneParseResult {
  const lexed = lexSceneScript(source);
  if (!lexed.ok) {
    return { ok: false, message: lexed.message, line: lexed.line, column: lexed.column };
  }
  const parser = new SceneParser(lexed.tokens);
  try {
    const script = parser.parseScript();
    return { ok: true, script };
  } catch (error) {
    if (error instanceof ParseError) {
      return { ok: false, message: error.message, line: error.line, column: error.column };
    }
    return { ok: false, message: String(error), line: 1, column: 1 };
  }
}

/* ------------------------------------------------------------------ */

class SceneParser {
  private pos = 0;

  constructor(private readonly tokens: readonly SceneToken[]) {}

  private peek(): SceneToken | null {
    return this.tokens[this.pos] ?? null;
  }

  private lastLine(): number {
    return this.tokens.length > 0 ? this.tokens[this.tokens.length - 1].line : 1;
  }

  private matchPunct(value: string): boolean {
    const token = this.peek();
    if (token && token.type === "punct" && token.value === value) {
      this.pos++;
      return true;
    }
    return false;
  }

  private expectPunct(value: string): void {
    const token = this.peek();
    if (!token || token.type !== "punct" || token.value !== value) {
      throw new ParseError(
        `expected '${value}', got ${this.describe(token)}`,
        token?.line ?? this.lastLine(),
        token?.column ?? 1,
      );
    }
    this.pos++;
  }

  private expectKeyword(value: string): void {
    const token = this.peek();
    if (!token || token.type !== "word" || token.value !== value) {
      throw new ParseError(
        `expected the keyword '${value}', got ${this.describe(token)}`,
        token?.line ?? this.lastLine(),
        token?.column ?? 1,
      );
    }
    this.pos++;
  }

  private describe(token: SceneToken | null): string {
    return token === null ? "end of script" : `'${token.value}' (${token.type})`;
  }

  /** A selector name: a bare word or a quoted string. */
  private name(): string {
    const token = this.peek();
    if (token && (token.type === "word" || token.type === "string") && token.value.length > 0) {
      this.pos++;
      return token.value;
    }
    throw new ParseError(
      `expected an element name (word or quoted string), got ${this.describe(token)}`,
      token?.line ?? this.lastLine(),
      token?.column ?? 1,
    );
  }

  /** Parses the whole script (public: the module function calls it directly). */
  parseScript(): SceneScript {
    this.expectKeyword("scene");
    let name: string | null = null;
    const head = this.peek();
    if (head && (head.type === "word" || head.type === "string") && head.value !== "{") {
      name = this.name();
    }
    this.expectPunct("{");
    const statements: SceneStatement[] = [];
    for (;;) {
      if (this.matchPunct("}")) break;
      statements.push(this.parseStatement());
    }
    if (this.pos !== this.tokens.length) {
      const extra = this.tokens[this.pos];
      throw new ParseError(`unexpected trailing input: ${this.describe(extra)}`, extra.line, extra.column);
    }
    return { name, statements };
  }

  private parseStatement(): SceneStatement {
    const head = this.peek();
    if (!head || head.type !== "word") {
      throw new ParseError(
        `expected a kind selector (word), got ${this.describe(head)}`,
        head?.line ?? this.lastLine(),
        head?.column ?? 1,
      );
    }
    if (head.value === "remove") {
      this.pos++; // consume 'remove'
      const kind = this.name();
      // optional name — an immediate '{' or ';' means there is none
      const after = this.peek();
      let name: string | null = null;
      if (after && (after.type === "word" || after.type === "string")) {
        name = this.name();
      }
      let declarations: SceneDeclaration[] = [];
      if (this.matchPunct("{")) {
        declarations = this.parseDeclarations();
        this.matchPunct(";"); // optional trailing ';' after a block
      } else {
        this.expectPunct(";");
      }
      return { type: "remove", kind, name, declarations, line: head.line };
    }
    // rule: kind [name] declBlock
    const kind = this.name();
    const after = this.peek();
    let name: string | null = null;
    if (after && (after.type === "word" || after.type === "string")) {
      name = this.name();
    }
    this.expectPunct("{");
    const declarations = this.parseDeclarations();
    return { type: "rule", kind, name, declarations, line: head.line };
  }

  private parseDeclarations(): SceneDeclaration[] {
    const declarations: SceneDeclaration[] = [];
    for (;;) {
      if (this.matchPunct("}")) {
        return declarations;
      }
      const prop = this.peek();
      if (!prop || prop.type !== "word") {
        throw new ParseError(
          `expected a property name or '}', got ${this.describe(prop)}`,
          prop?.line ?? this.lastLine(),
          prop?.column ?? 1,
        );
      }
      this.pos++;
      this.expectPunct(":");
      const values = this.parseValues();
      // a trailing ';' is optional only when '}' is imminent (CSS-like)
      if (!this.matchPunct(";")) {
        const next = this.peek();
        if (!(next && next.type === "punct" && next.value === "}")) {
          throw new ParseError(
            `expected ';' after the '${prop.value}' declaration, got ${this.describe(next)}`,
            next?.line ?? this.lastLine(),
            next?.column ?? 1,
          );
        }
      }
      declarations.push({ prop: prop.value, values, line: prop.line });
    }
  }

  private parseValues(): SceneValue[] {
    const values: SceneValue[] = [];
    for (;;) {
      const token = this.peek();
      if (!token || (token.type === "punct" && (token.value === ";" || token.value === "}"))) {
        break;
      }
      if (token.type === "string") {
        values.push({ t: "str", v: token.value });
      } else if (token.type === "word") {
        if (SCENE_NUMBER_RE.test(token.value)) {
          values.push({ t: "num", v: Number(token.value) });
        } else {
          values.push({ t: "word", v: token.value });
        }
      } else {
        throw new ParseError(`expected a value, got ${this.describe(token)}`, token.line, token.column);
      }
      this.pos++;
    }
    if (values.length === 0) {
      const token = this.peek();
      throw new ParseError(
        `a declaration needs at least one value`,
        token?.line ?? this.lastLine(),
        token?.column ?? 1,
      );
    }
    return values;
  }
}

class ParseError extends Error {
  constructor(
    message: string,
    readonly line: number,
    readonly column: number,
  ) {
    super(message);
  }
}
