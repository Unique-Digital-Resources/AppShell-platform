/**
 * Layer-Tree Domain Foundation — Errors
 * =======================================
 * Typed error taxonomy for the layer-tree environment + human-readable
 * rendering (mirrors the other environments' error modules).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type LayerTreeError =
  | { kind: "UnknownNode"; id: string }
  | { kind: "DuplicateId"; id: string }
  | { kind: "UnknownParent"; id: string; parentId: string }
  | { kind: "Cycle"; id: string }
  | { kind: "SelfParent"; id: string }
  | { kind: "InvalidMove"; id: string; reason: string }
  | { kind: "GroupRequiresSiblings"; required: number; actual: number }
  | { kind: "NotSameParent"; ids: string[] }
  | { kind: "NotAGroup"; id: string }
  | { kind: "LayerWithChildren"; id: string }
  | { kind: "InvalidName"; id: string }
  | { kind: "TooDeep"; depth: number; max: number }
  | { kind: "InvalidSelection"; activeId: string | null }
  | { kind: "InvalidNode"; reason: string };

/** Render an error into a human-readable one-liner (toasts, imports). */
export function layerTreeErrorToString(error: LayerTreeError): string {
  switch (error.kind) {
    case "UnknownNode":
      return `layer-tree: unknown node "${error.id}"`;
    case "DuplicateId":
      return `layer-tree: duplicate node id "${error.id}"`;
    case "UnknownParent":
      return `layer-tree: node "${error.id}" references unknown parent "${error.parentId}"`;
    case "Cycle":
      return `layer-tree: node "${error.id}" would create a parenting cycle`;
    case "SelfParent":
      return `layer-tree: node "${error.id}" cannot be its own parent`;
    case "InvalidMove":
      return `layer-tree: cannot move "${error.id}" — ${error.reason}`;
    case "GroupRequiresSiblings":
      return `layer-tree: grouping requires at least ${error.required} nodes (got ${error.actual})`;
    case "NotSameParent":
      return `layer-tree: nodes must share the same parent to group (${error.ids.join(", ")})`;
    case "NotAGroup":
      return `layer-tree: node "${error.id}" is not a group`;
    case "LayerWithChildren":
      return `layer-tree: node "${error.id}" is a layer but has children`;
    case "InvalidName":
      return `layer-tree: node "${error.id}" has an invalid name (1–200 chars)`;
    case "TooDeep":
      return `layer-tree: nesting exceeds the maximum depth of ${error.max}`;
    case "InvalidSelection":
      return `layer-tree: active id must be part of the selection`;
    case "InvalidNode":
      return `layer-tree: invalid node — ${error.reason}`;
  }
}
