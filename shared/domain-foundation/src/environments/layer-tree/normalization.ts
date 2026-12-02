/**
 * Layer-Tree Domain Foundation — Normalization (deterministic cleanup)
 * =====================================================================
 * Mirrors the other environments' normalization pass, scoped to the layer
 * tree. Deterministic and idempotent; runs in place.
 *
 *   - parenting repaired via the generic relation pass (unknown parents /
 *     self-parents / cycles detached to root),
 *   - nodes re-flattened to the canonical contiguous layout (each parent
 *     immediately followed by its whole subtree, preserving relative order
 *     at every level — the layout operations already produce),
 *   - kind coerced to "layer" for anything unexpected,
 *   - expanded forced to true on non-groups ( meaningless for leaves),
 *   - selectedIds deduplicated + pruned to existing ids (order preserved),
 *   - activeId dropped unless it is part of the (pruned) selection,
 *   - nextId bumped past any "ly{n}" / "gr{n}" numeric suffix found in ids
 *     (ids issued elsewhere — e.g. deserialized — never collide with the
 *     counter).
 *
 * The composition of passes is idempotent (parenting repair does not change
 * relative order; the flatten preserves it), so a single run reaches the
 * fixpoint.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { flattenByParenting, normalizeParenting } from "../../relations/parenting";
import type { LayerTreeState } from "./types";

/** Normalize a layer-tree state in place (deterministic, idempotent). */
export function normalizeLayerTree(state: LayerTreeState): void {
  // structural repair (unknown parents / self-parents / cycles → root)
  normalizeParenting(state.nodes);

  // canonical contiguous layout (preserves relative order at every level)
  state.nodes = flattenByParenting(state.nodes);

  // per-node field coercion
  for (const node of state.nodes) {
    if (node.kind !== "layer" && node.kind !== "group") node.kind = "layer";
    if (node.kind !== "group") node.expanded = true;
    if (typeof node.expanded !== "boolean") node.expanded = true;
    if (typeof node.name !== "string") node.name = String(node.name ?? "");
    if (node.parentId !== null && typeof node.parentId !== "string") node.parentId = null;
  }

  // selection: prune to existing ids + dedup, preserving order
  const nodeIds = new Set(state.nodes.map((n) => n.id));
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const id of state.selectedIds) {
    if (!nodeIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    kept.push(id);
  }
  state.selectedIds = kept;
  if (state.activeId != null && !seen.has(state.activeId)) state.activeId = null;

  // nextId: bump past any "ly<n>" / "gr<n>" numeric suffix among node ids
  for (const node of state.nodes) {
    const m = /^(?:ly|gr)(\d+)$/.exec(node.id);
    if (m) {
      const n = Number(m[1]);
      if (n > state.nextId) state.nextId = n;
    }
  }
}
