/**
 * Layer-Tree Domain Foundation — Model
 * ======================================
 *
 * Factories, lookup, and clone helpers for the headless layer-tree state,
 * following the same conventions as the board/timeline environments:
 *   - Ids are counter-issued ("ly{n}" for layers, "gr{n}" for groups) and
 *     never renumbered on removal.
 *   - The counter is part of the state (normalization keeps it past any
 *     "ly{n}"/"gr{n}" id found in nodes).
 *   - Factories create values; only operations mutate state.
 *
 * Tree walks delegate to the foundation's generic parenting relation
 * (`relations/parenting.ts`) — the layer tree is one consumer of it.
 *
 * JS reference: upload/Layers.html (App.get / descendants / _visibleList).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  childrenOf,
  descendantsOf,
} from "../../relations/parenting";
import type { LayerNode, LayerNodeKind, LayerTreeState } from "./types";

/** A fresh empty layer stack: no nodes, no selection, nextId 0. */
export function createLayerTreeState(): LayerTreeState {
  return { nodes: [], selectedIds: [], activeId: null, nextId: 0 };
}

/**
 * Issue the next node id ("ly{n}" / "gr{n}") from the state counter. The
 * counter is bumped past BOTH prefixes on every issue so ids never collide
 * across kinds.
 */
export function issueLayerNodeId(state: LayerTreeState, kind: LayerNodeKind): string {
  state.nextId += 1;
  return kind === "group" ? `gr${state.nextId}` : `ly${state.nextId}`;
}

/** Build a layer node value (not attached — commit via the AddNode operation). */
export function createLayerNode(id: string, name: string, parentId: string | null): LayerNode {
  return { id, kind: "layer", name, parentId, expanded: true };
}

/** Build a group node value (not attached — commit via the AddNode operation). */
export function createGroupNode(id: string, name: string, parentId: string | null): LayerNode {
  return { id, kind: "group", name, parentId, expanded: true };
}

/** Deep clone the whole tree state (candidate snapshots / undo). */
export function cloneLayerTreeState(state: LayerTreeState): LayerTreeState {
  return structuredClone(state);
}

/** Find a node by id. Returns null if not present. */
export function findLayerNode(state: LayerTreeState, id: string): LayerNode | null {
  return state.nodes.find((n) => n.id === id) ?? null;
}

/** Direct children of a parent (null = roots), in canonical (top-first) order. */
export function layerChildrenOf(state: LayerTreeState, parentId: string | null): LayerNode[] {
  return childrenOf(state.nodes, parentId);
}

/** All descendants of a node (depth-first, canonical order). */
export function layerDescendantsOf(state: LayerTreeState, id: string): LayerNode[] {
  return descendantsOf(state.nodes, id);
}

/** The currently selected nodes, in canonical order. */
export function selectedLayerNodes(state: LayerTreeState): LayerNode[] {
  const sel = new Set(state.selectedIds);
  return state.nodes.filter((n) => sel.has(n.id));
}

/** The active node, or null. */
export function activeLayerNode(state: LayerTreeState): LayerNode | null {
  return state.activeId == null ? null : findLayerNode(state, state.activeId);
}

/**
 * The display order: depth-first walk honoring group collapse — collapsed
 * groups contribute only their header row (source `_visibleList`).
 */
export function visibleLayerNodes(state: LayerTreeState): LayerNode[] {
  const out: LayerNode[] = [];
  const walk = (parentId: string | null): void => {
    for (const node of childrenOf(state.nodes, parentId)) {
      out.push(node);
      if (node.kind === "group" && node.expanded) walk(node.id);
    }
  };
  walk(null);
  return out;
}
