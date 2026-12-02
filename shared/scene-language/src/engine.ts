/**
 * Scene Language — Engine (diff planner + minimal printer)
 * =========================================================
 * The semantic core of the scene language:
 *
 *   - `applySceneScript(text, store)` — parse a script, diff it against the
 *     store's current elements, and apply ONLY the differences (creates,
 *     per-property updates, removals). Elements the script does not name
 *     are untouched — exactly the CSS "only what you write changes" model.
 *   - `printScene(store)` — serialize the current scene back to the
 *     language, emitting ONLY non-default property values (identity is
 *     always printed; a fully-default singleton is omitted entirely).
 *   - `describeSceneProfile(store)` — the agent-facing profile manifest:
 *     element kinds, property tables, types, defaults, choices.
 *
 * The engine is profile-agnostic: it works over any SceneStore, so every
 * application (vector board, application-builder graph, …) shares one
 * grammar and one diff semantics.
 *
 * Architecture position: shared/scene-language (reusable, headless
 * AI/human harness language over the domain foundations).
 * Spec: the Applications API page on the website's Documentation page.
 */

import { parseSceneScript, type SceneDeclaration } from "./parser";
import type {
  SceneChange,
  SceneChangeOutcome,
  SceneElement,
  SceneError,
  SceneKindDescriptor,
  ScenePlainValue,
  ScenePropSchema,
  SceneStatementReport,
  SceneStore,
  SceneValue,
} from "./types";
import type { SceneScript, SceneStatement } from "./parser";

/* ------------------------------------------------------------------ */
/* Value equality + formatting                                          */
/* ------------------------------------------------------------------ */

/** Structural equality of two plain values (colors case-insensitive). */
export function sceneValuesEqual(a: ScenePlainValue, b: ScenePlainValue): boolean {
  if (typeof a === "number" && typeof b === "number") return a === b;
  if (typeof a === "boolean" && typeof b === "boolean") return a === b;
  if (typeof a === "string" && typeof b === "string") {
    // colors compare case-insensitively
    if (a.startsWith("#") && b.startsWith("#")) return a.toLowerCase() === b.toLowerCase();
    return a === b;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sceneValuesEqual(v, b[i]));
  }
  return false;
}

/** Words that may stay bare in printed output (everything else is quoted). */
const BARE_WORD_RE = /^[A-Za-z0-9_\-./@+#]+$/;

function quoteSceneString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Formats one plain value as script text. */
export function formatSceneValue(value: ScenePlainValue): string {
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    return BARE_WORD_RE.test(value) ? value : quoteSceneString(value);
  }
  if (Array.isArray(value)) return value.map((v) => formatSceneValue(v)).join(" ");
  return "null";
}

/* ------------------------------------------------------------------ */
/* Declaration coercion                                                 */
/* ------------------------------------------------------------------ */

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const TRUE_WORDS = new Set(["true", "on", "yes"]);
const FALSE_WORDS = new Set(["false", "off", "no"]);

type CoerceResult = { ok: true; value: ScenePlainValue } | { ok: false; error: string };

/** Coerces parsed declaration values into one plain value per the schema. */
function coercePropValue(
  schema: ScenePropSchema,
  values: readonly SceneValue[],
): CoerceResult {
  switch (schema.type) {
    case "number": {
      if (values.length !== 1 || values[0].t !== "num") {
        return { ok: false, error: `expected a single number, got ${describeValues(values)}` };
      }
      return { ok: true, value: values[0].v };
    }
    case "color": {
      if (values.length !== 1 || values[0].t !== "word") {
        return { ok: false, error: `expected a color (#rrggbb), got ${describeValues(values)}` };
      }
      const word = values[0].v;
      if (!HEX_COLOR_RE.test(word)) {
        return { ok: false, error: `'${word}' is not a hex color (use #rrggbb)` };
      }
      return { ok: true, value: word.toLowerCase() };
    }
    case "enum": {
      if (values.length !== 1 || values[0].t !== "word") {
        return { ok: false, error: `expected one of ${(schema.values ?? []).join(", ")}, got ${describeValues(values)}` };
      }
      const word = values[0].v;
      if (!(schema.values ?? []).includes(word)) {
        return {
          ok: false,
          error: `'${word}' is not one of: ${(schema.values ?? []).join(", ")}`,
        };
      }
      return { ok: true, value: word };
    }
    case "bool": {
      if (values.length !== 1 || values[0].t !== "word") {
        return { ok: false, error: `expected true/false (or on/off), got ${describeValues(values)}` };
      }
      const word = values[0].v.toLowerCase();
      if (TRUE_WORDS.has(word)) return { ok: true, value: true };
      if (FALSE_WORDS.has(word)) return { ok: true, value: false };
      return { ok: false, error: `expected true/false or on/off, got '${values[0].v}'` };
    }
    case "vector": {
      const length = schema.length ?? 2;
      if (values.length !== length || values.some((v) => v.t !== "num")) {
        return {
          ok: false,
          error: `expected ${length} space-separated numbers, got ${describeValues(values)}`,
        };
      }
      return { ok: true, value: values.map((v) => (v as { t: "num"; v: number }).v) };
    }
    case "string": {
      if (values.length !== 1 || (values[0].t !== "str" && values[0].t !== "word")) {
        return { ok: false, error: `expected a single string value, got ${describeValues(values)}` };
      }
      return { ok: true, value: values[0].v };
    }
    case "any": {
      if (values.length !== 1) {
        return { ok: false, error: `expected a single value, got ${describeValues(values)}` };
      }
      const value = values[0];
      if (value.t === "num" || value.t === "str" || value.t === "word") {
        return { ok: true, value: value.v };
      }
      return { ok: false, error: `expected a single scalar value, got a list` };
    }
  }
}

function describeValues(values: readonly SceneValue[]): string {
  return values.map((v) => (v.t === "str" ? `"${v.v}"` : v.t === "list" ? "(list)" : String(v.v))).join(" ");
}

/* ------------------------------------------------------------------ */
/* Planning                                                             */
/* ------------------------------------------------------------------ */

interface PlannedStatement {
  readonly statement: SceneStatement;
  readonly report: SceneStatementReport;
  readonly change: SceneChange | null;
}

/** One statement's semantic error (positioned at its line). */
function semanticError(message: string, line: number): SceneError {
  return { message, line, column: 1 };
}

/** Resolves a statement's declarations against the kind's property table. */
function resolveDeclarations(
  descriptor: SceneKindDescriptor,
  declarations: readonly SceneDeclaration[],
): { ok: true; props: Record<string, ScenePlainValue> } | { ok: false; errors: SceneError[] } {
  const props: Record<string, ScenePlainValue> = {};
  const errors: SceneError[] = [];
  for (const declaration of declarations) {
    const schema = descriptor.props.find((p) => p.name === declaration.prop);
    if (!schema) {
      const known = descriptor.props.map((p) => p.name).join(", ");
      errors.push(semanticError(`unknown property '${declaration.prop}' on '${descriptor.kind}' (known: ${known})`, declaration.line));
      continue;
    }
    const coerced = coercePropValue(schema, declaration.values);
    if (!coerced.ok) {
      errors.push(semanticError(`property '${declaration.prop}': ${coerced.error}`, declaration.line));
      continue;
    }
    props[schema.name] = coerced.value;
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, props };
}

/** Finds the element a statement targets (per the kind's identity model). */
function resolveTarget(
  descriptor: SceneKindDescriptor,
  statement: SceneStatement,
  elements: readonly SceneElement[],
  props: Record<string, ScenePlainValue>,
): { element: SceneElement | null; error: string | null } {
  if (descriptor.identity === "name") {
    if (!statement.name) {
      return { element: null, error: `'${descriptor.kind}' elements are named — add a name to the selector` };
    }
    const element = elements.find((e) => e.kind === descriptor.kind && e.name === statement.name);
    return { element: element ?? null, error: null };
  }
  if (descriptor.identity === "singleton") {
    const element = elements.find((e) => e.kind === descriptor.kind);
    return { element: element ?? null, error: null };
  }
  // props identity — every identity prop must be declared
  const identityProps = descriptor.identityProps ?? [];
  const missing = identityProps.filter((p) => props[p] === undefined);
  if (missing.length > 0) {
    return { element: null, error: `'${descriptor.kind}' selectors need the identity properties: ${identityProps.join(", ")} (missing ${missing.join(", ")})` };
  }
  const element = elements.find((e) => {
    if (e.kind !== descriptor.kind) return false;
    return identityProps.every((p) => props[p] !== undefined && sceneValuesEqual(e.props[p], props[p]));
  });
  return { element: element ?? null, error: null };
}

/** Plans one statement into a report + optional change. */
function planStatement(
  statement: SceneStatement,
  kindTable: Map<string, SceneKindDescriptor>,
  elements: readonly SceneElement[],
): PlannedStatement {
  const line = statement.line;
  if (statement.type === "remove") {
    const descriptor = kindTable.get(statement.kind);
    if (!descriptor) {
      return {
        statement,
        report: { statement: "remove", kind: statement.kind, name: statement.name, result: "error", error: unknownKind(statement.kind, kindTable) },
        change: null,
      };
    }
    const resolved = resolveDeclarations(descriptor, statement.declarations);
    if (!resolved.ok) {
      const first = resolved.errors[0];
      return {
        statement,
        report: { statement: "remove", kind: statement.kind, name: statement.name, result: "error", error: first.message },
        change: null,
      };
    }
    const target = resolveTarget(descriptor, statement, elements, resolved.props);
    if (target.error) {
      return {
        statement,
        report: { statement: "remove", kind: statement.kind, name: statement.name, result: "error", error: target.error },
        change: null,
      };
    }
    if (!target.element) {
      return {
        statement,
        report: { statement: "remove", kind: statement.kind, name: statement.name, result: "missing" },
        change: null,
      };
    }
    const identityProps: Record<string, ScenePlainValue> = {};
    for (const prop of descriptor.identityProps ?? []) identityProps[prop] = resolved.props[prop];
    return {
      statement,
      report: { statement: "remove", kind: statement.kind, name: statement.name, result: "removed", label: removeLabel(descriptor, statement, resolved.props) },
      change: { action: "remove", kind: statement.kind, name: statement.name, props: identityProps, line },
    };
  }

  // rule
  const descriptor = kindTable.get(statement.kind);
  if (!descriptor) {
    return {
      statement,
      report: { statement: "rule", kind: statement.kind, name: statement.name, result: "error", error: unknownKind(statement.kind, kindTable) },
      change: null,
    };
  }
  const resolved = resolveDeclarations(descriptor, statement.declarations);
  if (!resolved.ok) {
    const first = resolved.errors[0];
    return {
      statement,
      report: { statement: "rule", kind: statement.kind, name: statement.name, result: "error", error: first.message },
      change: null,
    };
  }
  const target = resolveTarget(descriptor, statement, elements, resolved.props);
  if (target.error) {
    return {
      statement,
      report: { statement: "rule", kind: statement.kind, name: statement.name, result: "error", error: target.error },
      change: null,
    };
  }

  if (target.element) {
    // edit — only genuinely different properties
    const changed: string[] = [];
    const delta: Record<string, ScenePlainValue> = {};
    for (const [prop, value] of Object.entries(resolved.props)) {
      const current = target.element.props[prop];
      if (current === undefined || !sceneValuesEqual(current, value)) {
        changed.push(prop);
        delta[prop] = value;
      }
    }
    if (changed.length === 0) {
      return {
        statement,
        report: { statement: "rule", kind: statement.kind, name: statement.name, result: "unchanged" },
        change: null,
      };
    }
    return {
      statement,
      report: {
        statement: "rule",
        kind: statement.kind,
        name: statement.name,
        result: "updated",
        props: changed,
        label: `${selectorLabel(statement)}: ${changed.join(", ")}`,
      },
      change: { action: "update", kind: statement.kind, name: statement.name, props: delta, line },
    };
  }

  // create — required properties must be declared
  const missing: string[] = [];
  for (const prop of descriptor.props) {
    if (prop.required && resolved.props[prop.name] === undefined) missing.push(prop.name);
  }
  if (missing.length > 0) {
    return {
      statement,
      report: {
        statement: "rule",
        kind: statement.kind,
        name: statement.name,
        result: "error",
        error: `creating '${statement.kind}' requires: ${missing.join(", ")}`,
      },
      change: null,
    };
  }
  const declaredCount = Object.keys(resolved.props).length;
  return {
    statement,
    report: {
      statement: "rule",
      kind: statement.kind,
      name: statement.name,
      result: "created",
      props: Object.keys(resolved.props),
      label: `${selectorLabel(statement)} (${declaredCount} prop${declaredCount === 1 ? "" : "s"})`,
    },
    change: { action: "create", kind: statement.kind, name: statement.name, props: resolved.props, line },
  };
}

function unknownKind(kind: string, kindTable: Map<string, SceneKindDescriptor>): string {
  const known = [...kindTable.keys()].join(", ");
  return `unknown element kind '${kind}' (known: ${known})`;
}

function selectorLabel(statement: SceneStatement): string {
  return statement.name ? `${statement.kind} ${statement.name}` : statement.kind;
}

function removeLabel(descriptor: SceneKindDescriptor, statement: SceneStatement, props: Record<string, ScenePlainValue>): string {
  const identity = descriptor.identityProps ?? [];
  const parts = identity.map((p) => `${p} ${formatSceneValue(props[p])}`);
  const suffix = parts.length > 0 ? ` (${parts.join(", ")})` : "";
  return `${selectorLabel(statement)}${suffix}`;
}

/* ------------------------------------------------------------------ */
/* Apply                                                               */
/* ------------------------------------------------------------------ */

/**
 * Parses + diffs + applies a scene script against the store. Parse errors
 * fail closed (nothing applies); semantic errors skip just their statement
 * — the remaining statements still apply, and every failure is reported
 * with its source position.
 */
export function applySceneScript(source: string, store: SceneStore): import("./types").SceneApplyReport {
  const parsed = parseSceneScript(source);
  if (!parsed.ok) {
    const parseError: SceneError = { message: parsed.message, line: parsed.line, column: parsed.column };
    return { ok: false, parseError, statements: [], applied: 0, errors: [parseError] };
  }

  const kindTable = new Map(store.kinds().map((k) => [k.kind, k] as const));
  const elements = [...store.elements()];

  // plan every statement (against the ORIGINAL element snapshot — CSS-like
  // cascade: a later duplicate selector simply wins in the store)
  const planned: PlannedStatement[] = [];
  const errors: SceneError[] = [];
  for (const statement of parsed.script.statements) {
    const result = planStatement(statement, kindTable, elements);
    planned.push(result);
    if (result.report.result === "error") {
      errors.push(semanticError(result.report.error ?? "unknown error", statement.line));
    }
  }

  // apply the planned changes
  const changes = planned.map((p) => p.change).filter((c): c is SceneChange => c !== null);
  const outcomes: readonly SceneChangeOutcome[] = changes.length > 0 ? store.apply(changes) : [];
  const outcomeByChange = new Map<SceneChange, SceneChangeOutcome>();
  if (outcomes.length === changes.length) {
    changes.forEach((change, index) => outcomeByChange.set(change, outcomes[index]));
  }

  // fold the store outcomes back into the per-statement reports
  let applied = 0;
  let failedAtApply = 0;
  const statements: SceneStatementReport[] = planned.map(({ report, change }) => {
    if (change && report.result !== "error") {
      const outcome = outcomeByChange.get(change);
      if (outcome && !outcome.ok) {
        failedAtApply += 1;
        return {
          ...report,
          result: "error" as const,
          error: outcome.error ?? outcome.label,
        };
      }
      applied += 1;
    }
    return report;
  });

  return {
    ok: errors.length === 0 && failedAtApply === 0,
    parseError: null,
    statements,
    applied,
    errors,
  };
}

/* ------------------------------------------------------------------ */
/* Print                                                               */
/* ------------------------------------------------------------------ */

/**
 * Serializes the store's current scene to the language, emitting ONLY
 * non-default property values (identity always prints; a fully-default
 * singleton is omitted). The result is a script that, applied to a fresh
 * default scene of the same profile, reproduces the non-default state.
 */
export function printScene(store: SceneStore): string {
  const kindTable = new Map(store.kinds().map((k) => [k.kind, k] as const));
  const blocks: string[] = [];

  for (const element of store.elements()) {
    const descriptor = kindTable.get(element.kind);
    if (!descriptor) continue;
    const printable: string[] = [];
    for (const schema of descriptor.props) {
      const value = element.props[schema.name];
      if (value === undefined) continue;
      // identity properties (no default declared) always print
      const isDefault = schema.default !== undefined && sceneValuesEqual(value, schema.default);
      if (isDefault) continue;
      printable.push(`${schema.name}: ${formatSceneValue(value)};`);
    }
    const named = descriptor.identity === "name" && element.name != null;
    const selector = `${element.kind}${named ? ` ${formatSceneValue(element.name)}` : ""}`;
    if (descriptor.identity === "singleton" && printable.length === 0) {
      continue; // a fully-default singleton carries no information
    }
    if (printable.length === 0) {
      blocks.push(`${selector} { }`);
    } else {
      blocks.push(`${selector} {\n${printable.map((line) => `  ${line}`).join("\n")}\n}`);
    }
  }

  const header = `scene${store.sceneName ? ` ${formatSceneValue(store.sceneName)}` : ""} {`;
  if (blocks.length === 0) {
    return `${header}\n}`;
  }
  return `${header}\n${blocks.join("\n")}\n}`;
}

/* ------------------------------------------------------------------ */
/* Profile manifest                                                    */
/* ------------------------------------------------------------------ */

/** One kind's manifest entry (agent-facing property table). */
export interface SceneKindManifest {
  readonly kind: string;
  readonly description: string;
  readonly identity: string;
  readonly identityProps?: readonly string[];
  readonly props: readonly {
    readonly name: string;
    readonly type: string;
    readonly default?: ScenePlainValue;
    readonly values?: readonly string[];
    readonly required?: boolean;
    readonly description?: string;
  }[];
}

/** The whole profile's manifest — the agent-facing discovery surface. */
export interface SceneProfileManifest {
  readonly profileId: string;
  readonly sceneName: string;
  readonly kinds: readonly SceneKindManifest[];
}

/** Builds the profile manifest from a store's kind table. */
export function describeSceneProfile(store: SceneStore): SceneProfileManifest {
  return {
    profileId: store.profileId,
    sceneName: store.sceneName,
    kinds: store.kinds().map((descriptor) => ({
      kind: descriptor.kind,
      description: descriptor.description,
      identity: descriptor.identity,
      identityProps: descriptor.identityProps,
      props: descriptor.props.map((p) => ({
        name: p.name,
        type: p.type,
        default: p.default,
        values: p.values,
        required: p.required,
        description: p.description,
      })),
    })),
  };
}

/** Re-exported so the barrel stays one-stop (parse is part of the API). */
export { parseSceneScript };
export type { SceneScript, SceneStatement };
