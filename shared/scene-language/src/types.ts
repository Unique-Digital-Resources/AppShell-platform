/**
 * Scene Language — Type Model (values, prop schemas, stores, reports)
 * ==================================================================
 * The shared type vocabulary of the AppShell SCENE LANGUAGE — a CSS-like,
 * minimal-diff script format for creating / editing / removing scene
 * elements through an application's headless tool API. The language is
 * deliberately generic: it knows NOTHING about boards, graphs or docking —
 * every application provides a SceneStore (element kinds + property tables
 * + change applier) and the engine (see ./engine.ts) does the rest.
 *
 * Design mirrors the CSS example the language follows:
 *   - a script states ONLY what is needed: modified values, new elements,
 *     removals — defaults and unchanged values are never written;
 *   - applying a script generates / edits / removes ONLY the elements it
 *     names; everything else is untouched;
 *   - printing a scene emits only non-default property values.
 *
 * Architecture position: shared/scene-language (reusable, headless
 * AI/human harness language over the domain foundations).
 * Spec: docs/02-formal-architecture-specification.md §4.2; the
 * Applications API page on the website's Documentation page.
 */

/* ------------------------------------------------------------------ */
/* Values                                                              */
/* ------------------------------------------------------------------ */

/** One lexed/parsed script value (discriminated by `t`). */
export type SceneValue =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "word"; v: string }
  | { t: "list"; v: SceneValue[] };

/**
 * A plain (resolved) property value — what stores keep in elements and what
 * prop schemas declare as defaults. Vectors are number arrays; enums and
 * colors are strings; bools are booleans; `null` means "no default known".
 */
export type ScenePlainValue = number | string | boolean | number[] | string[] | null;

/* ------------------------------------------------------------------ */
/* Prop + kind schemas                                                 */
/* ------------------------------------------------------------------ */

/** One property of a scene element kind (name, type, default, choices). */
export interface ScenePropSchema {
  /** Scene-facing property name, kebab-case (e.g. "grid-size"). */
  readonly name: string;
  /** The state field this property maps to (documentation/manifest only). */
  readonly field?: string;
  readonly type: "number" | "string" | "color" | "enum" | "bool" | "vector" | "any";
  /** Choice list for `enum` properties. */
  readonly values?: readonly string[];
  /** Required arity for `vector` properties (e.g. 2 for x/y). */
  readonly length?: number;
  /** Default value; `undefined` AND not required = "always print" (identity). */
  readonly default?: ScenePlainValue;
  /** Required on create (missing → semantic error). */
  readonly required?: boolean;
  /** One-line human/agent-facing description. */
  readonly description?: string;
}

/** How a kind's elements are identified inside a scene. */
export type SceneIdentity = "name" | "singleton" | "props";

/** One element kind of a scene profile (selector word + property table). */
export interface SceneKindDescriptor {
  /** The selector word (e.g. "shape", "node", "board", "link"). */
  readonly kind: string;
  /** Human/agent-facing description of what the kind is. */
  readonly description: string;
  /**
   * - "name":      selector carries a name; the name IS the element id.
   * - "singleton": exactly one element exists; selector is the kind alone.
   * - "props":     elements are identified by identity props (e.g. a link's
   *                from/to pair); selectors are anonymous.
   */
  readonly identity: SceneIdentity;
  /** For "props" identity: the properties that identify an element. */
  readonly identityProps?: readonly string[];
  /** The kind's property table. */
  readonly props: readonly ScenePropSchema[];
}

/* ------------------------------------------------------------------ */
/* Elements + changes                                                  */
/* ------------------------------------------------------------------ */

/** One element of a scene as the engine sees it (kind, name, plain props). */
export interface SceneElement {
  readonly kind: string;
  readonly name: string | null;
  readonly props: Record<string, ScenePlainValue>;
}

/** One planned change (the diff output the store applies). */
export interface SceneChange {
  readonly action: "create" | "update" | "remove";
  readonly kind: string;
  readonly name: string | null;
  /** create: declared props only (store fills defaults); update: changed only; remove: identity values. */
  readonly props: Record<string, ScenePlainValue>;
  /** 1-based source line (for reports). */
  readonly line: number;
}

/** The result of a store applying one change. */
export interface SceneChangeOutcome {
  readonly action: "create" | "update" | "remove";
  readonly kind: string;
  readonly name: string | null;
  readonly ok: boolean;
  /** Human-readable summary, e.g. "created shape hero (4 props)". */
  readonly label: string;
  /** Failure reason (ok=false only). */
  readonly error?: string;
}

/* ------------------------------------------------------------------ */
/* The store contract (implemented per application profile)            */
/* ------------------------------------------------------------------ */

/**
 * The scene-side adapter an application's tool API provides over its domain
 * foundation state. Pure data in / changes out — no parsing, no printing:
 * those live in the engine so every application gets identical syntax and
 * identical diff semantics for free.
 */
export interface SceneStore {
  /** Profile id (e.g. "vector", "builder"). */
  readonly profileId: string;
  /** Printed scene name (the optional `scene "…"` header value). */
  readonly sceneName: string;
  /** The profile's element-kind table. */
  kinds(): readonly SceneKindDescriptor[];
  /** All current elements, in print order (singletons first is typical). */
  elements(): readonly SceneElement[];
  /** Apply planned changes; one outcome per change, same order. */
  apply(changes: readonly SceneChange[]): readonly SceneChangeOutcome[];
}

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

/** One parse/semantic error with its 1-based source position. */
export interface SceneError {
  readonly message: string;
  readonly line: number;
  readonly column: number;
}

/** The outcome of one script statement. */
export type SceneStatementReport =
  | {
      statement: "rule";
      kind: string;
      name: string | null;
      result: "created" | "updated" | "unchanged" | "error";
      /** Changed property names (created/updated only). */
      props?: readonly string[];
      /** Summary label, e.g. "shape hero: fill, rotation". */
      label?: string;
      error?: string;
    }
  | {
      statement: "remove";
      kind: string;
      name: string | null;
      result: "removed" | "missing" | "error";
      label?: string;
      error?: string;
    };

/** The whole apply report (parse outcome + per-statement results). */
export interface SceneApplyReport {
  /** False when anything failed (parse error or any statement error). */
  readonly ok: boolean;
  /** The fatal parse error (nothing applied when set). */
  readonly parseError: SceneError | null;
  /** One entry per statement, source order. */
  readonly statements: readonly SceneStatementReport[];
  /** How many changes the store applied. */
  readonly applied: number;
  /** All semantic statement errors (parseError excluded). */
  readonly errors: readonly SceneError[];
}
