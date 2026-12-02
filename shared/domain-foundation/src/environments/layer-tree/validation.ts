/**
 * Layer-Tree Domain Foundation — Validation
 * ============================================
 * Steady-state gate for the layer-tree model (mirrors the board/timeline
 * environments). Runs AFTER normalization in the canonical pipeline; a
 * state that passes here is structurally sound.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { maxParentingDepth, validateParenting } from "../../relations/parenting";
import type { LayerTreeError } from "./error";
import { MAX_LAYER_NAME_LENGTH, MAX_LAYER_TREE_DEPTH, type LayerTreeState } from "./types";

/** Validate a (normalized) layer-tree state. Returns the first error, or null. */
export function validateLayerTree(state: LayerTreeState): LayerTreeError | null {
  // duplicate ids
  const seen = new Set<string>();
  for (const node of state.nodes) {
    if (seen.has(node.id)) return { kind: "DuplicateId", id: node.id };
    seen.add(node.id);
  }

  // generic parenting problems (unknown parent / self-parent / cycle)
  const issue = validateParenting(state.nodes);
  if (issue) {
    switch (issue.kind) {
      case "unknown-parent":
        return { kind: "UnknownParent", id: issue.nodeId, parentId: issue.parentId };
      case "self-parent":
        return { kind: "SelfParent", id: issue.nodeId };
      case "cycle":
        return { kind: "Cycle", id: issue.nodeId };
    }
  }

  // only groups may own children; names must be sane
  const parents = new Set(state.nodes.map((n) => n.parentId).filter((p): p is string => p != null));
  for (const node of state.nodes) {
    if (node.kind !== "group" && parents.has(node.id)) {
      return { kind: "LayerWithChildren", id: node.id };
    }
    const trimmed = node.name.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_LAYER_NAME_LENGTH) {
      return { kind: "InvalidName", id: node.id };
    }
  }

  // nesting depth cap
  const depth = maxParentingDepth(state.nodes);
  if (depth > MAX_LAYER_TREE_DEPTH) {
    return { kind: "TooDeep", depth, max: MAX_LAYER_TREE_DEPTH };
  }

  // selection invariants (normalization prunes, so residual issues = bug)
  for (const id of state.selectedIds) {
    if (!seen.has(id)) return { kind: "UnknownNode", id };
  }
  if (state.activeId != null && !state.selectedIds.includes(state.activeId)) {
    return { kind: "InvalidSelection", activeId: state.activeId };
  }

  return null;
}
