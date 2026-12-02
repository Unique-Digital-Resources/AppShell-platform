/**
 * Layer-Tree Domain Foundation — Operations & Outcomes
 * ======================================================
 *
 * Value-type operations for the layer-tree model, following the board
 * environment's applyOperation pattern exactly:
 *
 *   1. snapshot the previous state (for undo),
 *   2. clone the state into a candidate,
 *   3. mutate the candidate,
 *   4. normalize (shared deterministic pass),
 *   5. validate (steady-state gate),
 *   6. on success commit (swap the candidate's fields into the live state)
 *      and return an Outcome with UndoData; on failure return a
 *      LayerTreeError and leave the original state untouched.
 *
 * Scope: only the structural essentials (creating / removing / reordering /
 * grouping / renaming / collapsing) — app attributes (visibility, opacity,
 * blend …) are NOT operations here; they belong to the app's domain engine.
 *
 * Ordering contract: the flat `nodes` array is the canonical TOP-FIRST
 * order; a node's descendants always sit contiguously right after it
 * (normalization re-flattens to this layout). The source template's
 * drag-drop / group / ungroup / delete array surgery is ported 1:1 in
 * spirit (upload/Layers.html `_applyDrop` / `group` / `ungroup` / `del`).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { canAdopt, childrenOf, descendantsOf } from "../../relations/parenting";
import { cloneLayerTreeState, findLayerNode } from "./model";
import { normalizeLayerTree } from "./normalization";
import { validateLayerTree } from "./validation";
import type { LayerTreeError } from "./error";
import type { LayerNode, LayerTreeState } from "./types";

// ─── Operation payloads ──────────────────────────────────────────────────────

/** Append a node under `node.parentId` at `siblingIndex` (default 0 = top of
 *  that parent's children — the source template unshifts new layers). */
export interface LayerTreeOperationAddNode {
  type: "AddNode";
  node: LayerNode;
  siblingIndex?: number;
}

/** Remove nodes by id (plus their whole subtrees); tolerant of unknown ids. */
export interface LayerTreeOperationRemoveNodes {
  type: "RemoveNodes";
  ids: string[];
}

/**
 * Move one node (with its subtree) so it lands immediately before the
 * sibling `beforeId` under `parentId` — the drag-drop result.
 * `beforeId: null` = append at the END of `parentId`'s children block.
 */
export interface LayerTreeOperationMoveNode {
  type: "MoveNode";
  id: string;
  parentId: string | null;
  beforeId: string | null;
}

/**
 * Wrap sibling nodes in a new group inserted at the topmost member's
 * position (source `group()`): members keep their relative order and become
 * the group's children.
 */
export interface LayerTreeOperationGroupNodes {
  type: "GroupNodes";
  ids: string[];
  /** Fresh group id (issue it via issueLayerNodeId on a scratch/engine state). */
  groupId: string;
  name: string;
}

/** Dissolve groups (source `ungroup()`): children are re-parented to the
 *  group's parent, keeping their positions; the group nodes are removed. */
export interface LayerTreeOperationUngroupNodes {
  type: "UngroupNodes";
  ids: string[];
}

/** Collapse / expand a group (like docking SetCollapsed). */
export interface LayerTreeOperationSetExpanded {
  type: "SetExpanded";
  id: string;
  expanded: boolean;
}

/** Rename a node (basic identity, part of the structural set). */
export interface LayerTreeOperationRenameNode {
  type: "RenameNode";
  id: string;
  name: string;
}

export type LayerTreeOperation =
  | LayerTreeOperationAddNode
  | LayerTreeOperationRemoveNodes
  | LayerTreeOperationMoveNode
  | LayerTreeOperationGroupNodes
  | LayerTreeOperationUngroupNodes
  | LayerTreeOperationSetExpanded
  | LayerTreeOperationRenameNode;

// ─── Outcomes ────────────────────────────────────────────────────────────────

/** Inverse payload. `previousState` is a deep clone taken before apply. */
export interface LayerTreeUndoData {
  previousState: LayerTreeState;
  /** Ids created by this operation (AddNode / GroupNodes; empty otherwise). */
  createdIds: string[];
}

export interface LayerTreeOutcome {
  /** Name for history entries, e.g. "layers.AddNode". */
  name: string;
  /** Human label for toast/feedback. */
  label: string;
  undo: LayerTreeUndoData;
}

// ─── Shared array-surgery helpers (candidate only) ──────────────────────────

/**
 * Index just past the last member of `id`'s subtree in the flat array —
 * i.e. where "append at end of children" inserts. Robust to non-contiguous
 * intermediate layouts (scans the whole tail, not just the next block).
 */
function subtreeEnd(nodes: LayerNode[], id: string): number {
  const start = nodes.findIndex((n) => n.id === id);
  if (start < 0) return nodes.length;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const inSubtree = (n: LayerNode): boolean => {
    let cur: LayerNode | undefined = n;
    while (cur) {
      if (cur.id === id) return true;
      cur = cur.parentId == null ? undefined : byId.get(cur.parentId);
    }
    return false;
  };
  let end = start + 1;
  for (let i = start + 1; i < nodes.length; i++) {
    if (inSubtree(nodes[i])) end = i + 1;
  }
  return end;
}

/** Flat-array index where a NEW child of `parentId` at `siblingIndex` goes. */
function childInsertIndex(nodes: LayerNode[], parentId: string | null, siblingIndex: number): number {
  const siblings = childrenOf(nodes, parentId);
  if (siblingIndex < siblings.length) {
    const before = siblings[siblingIndex];
    const idx = nodes.findIndex((n) => n.id === before.id);
    return idx < 0 ? nodes.length : idx;
  }
  // append at the end of the parent's child block
  return parentId == null ? nodes.length : subtreeEnd(nodes, parentId);
}

/** Validate that `parentId` can own children (exists + is a group). */
function requireGroupParent(state: LayerTreeState, parentId: string | null): LayerTreeError | null {
  if (parentId == null) return null;
  const parent = findLayerNode(state, parentId);
  if (!parent) return { kind: "UnknownNode", id: parentId };
  if (parent.kind !== "group") return { kind: "LayerWithChildren", id: parentId };
  return null;
}

// ─── Entry point ─────────────────────────────────────────────────────────────

/**
 * Apply an operation to `state`.
 * On success returns a LayerTreeOutcome with UndoData and commits the
 * change; on failure returns a LayerTreeError and leaves `state`
 * untouched (all mutation happened on a candidate clone).
 */
export function applyLayerTreeOperation(
  state: LayerTreeState,
  op: LayerTreeOperation,
): { ok: true; outcome: LayerTreeOutcome } | { ok: false; error: LayerTreeError } {
  const previousState = cloneLayerTreeState(state);
  const candidate = cloneLayerTreeState(state);
  const created: string[] = [];

  let name = "";
  let label = "";

  switch (op.type) {
    case "AddNode": {
      if (findLayerNode(candidate, op.node.id)) {
        return { ok: false, error: { kind: "DuplicateId", id: op.node.id } };
      }
      if (op.node.kind !== "layer" && op.node.kind !== "group") {
        return { ok: false, error: { kind: "InvalidNode", reason: `kind "${String(op.node.kind)}"` } };
      }
      const perr = requireGroupParent(candidate, op.node.parentId);
      if (perr) return { ok: false, error: perr };
      const idx = childInsertIndex(candidate.nodes, op.node.parentId, op.siblingIndex ?? 0);
      candidate.nodes.splice(idx, 0, { ...op.node });
      created.push(op.node.id);
      name = "layers.AddNode";
      label = `add ${op.node.kind} "${op.node.name}"`;
      break;
    }

    case "RemoveNodes": {
      const kill = new Set<string>();
      for (const id of op.ids) {
        const node = findLayerNode(candidate, id);
        if (!node) continue; // tolerant of unknown ids (board RemoveShapes parity)
        kill.add(id);
        for (const d of descendantsOf(candidate.nodes, id)) kill.add(d.id);
      }
      const before = candidate.nodes.length;
      candidate.nodes = candidate.nodes.filter((n) => !kill.has(n.id));
      name = "layers.RemoveNodes";
      label = `remove ${before - candidate.nodes.length} node(s)`;
      break;
    }

    case "MoveNode": {
      const node = findLayerNode(candidate, op.id);
      if (!node) return { ok: false, error: { kind: "UnknownNode", id: op.id } };
      const perr = requireGroupParent(candidate, op.parentId);
      if (perr) return { ok: false, error: perr };
      if (!canAdopt(candidate.nodes, op.id, op.parentId)) {
        return {
          ok: false,
          error: { kind: "InvalidMove", id: op.id, reason: "would create a cycle" },
        };
      }
      let before: LayerNode | null = null;
      if (op.beforeId != null) {
        if (op.beforeId === op.id) {
          return { ok: false, error: { kind: "InvalidMove", id: op.id, reason: "cannot drop before itself" } };
        }
        before = findLayerNode(candidate, op.beforeId);
        if (!before) return { ok: false, error: { kind: "UnknownNode", id: op.beforeId } };
        if (before.parentId !== op.parentId) {
          return {
            ok: false,
            error: { kind: "InvalidMove", id: op.id, reason: `"${op.beforeId}" is not a sibling under the target parent` },
          };
        }
        // beforeId may not be inside the moved subtree
        const descIds = new Set(descendantsOf(candidate.nodes, op.id).map((d) => d.id));
        if (descIds.has(op.beforeId)) {
          return {
            ok: false,
            error: { kind: "InvalidMove", id: op.id, reason: "cannot drop inside the moved subtree" },
          };
        }
      }
      // 1. collect the block (node first, descendants in canonical order)
      const block: LayerNode[] = [node, ...descendantsOf(candidate.nodes, op.id)];
      const blockIds = new Set(block.map((n) => n.id));
      // 2. detach
      candidate.nodes = candidate.nodes.filter((n) => !blockIds.has(n.id));
      // 3. re-parent
      node.parentId = op.parentId;
      // 4. insertion index in the reduced array
      let idx: number;
      if (before) {
        idx = candidate.nodes.findIndex((n) => n.id === before!.id);
        if (idx < 0) idx = candidate.nodes.length;
      } else {
        idx = op.parentId == null ? candidate.nodes.length : subtreeEnd(candidate.nodes, op.parentId);
      }
      candidate.nodes.splice(idx, 0, ...block);
      name = "layers.MoveNode";
      label = `move "${node.name}"`;
      break;
    }

    case "GroupNodes": {
      if (op.ids.length < 2) {
        return { ok: false, error: { kind: "GroupRequiresSiblings", required: 2, actual: op.ids.length } };
      }
      if (findLayerNode(candidate, op.groupId)) {
        return { ok: false, error: { kind: "DuplicateId", id: op.groupId } };
      }
      const seen = new Set<string>();
      const members: LayerNode[] = [];
      for (const id of op.ids) {
        if (seen.has(id)) continue;
        seen.add(id);
        const node = findLayerNode(candidate, id);
        if (!node) return { ok: false, error: { kind: "UnknownNode", id } };
        members.push(node);
      }
      const sharedParent = members[0].parentId;
      if (members.some((m) => m.parentId !== sharedParent)) {
        return { ok: false, error: { kind: "NotSameParent", ids: op.ids } };
      }
      // block = the members plus every descendant, canonical order
      const moveIds = new Set<string>();
      for (const m of members) {
        moveIds.add(m.id);
        for (const d of descendantsOf(candidate.nodes, m.id)) moveIds.add(d.id);
      }
      const block = candidate.nodes.filter((n) => moveIds.has(n.id));
      const minIndex = Math.min(...members.map((m) => candidate.nodes.indexOf(m)));
      const group: LayerNode = { id: op.groupId, kind: "group", name: op.name, parentId: sharedParent, expanded: true };
      for (const m of members) m.parentId = op.groupId;
      candidate.nodes = candidate.nodes.filter((n) => !moveIds.has(n.id));
      candidate.nodes.splice(minIndex, 0, group, ...block);
      created.push(op.groupId);
      name = "layers.GroupNodes";
      label = `group → "${op.name}"`;
      break;
    }

    case "UngroupNodes": {
      const groups: LayerNode[] = [];
      for (const id of op.ids) {
        const node = findLayerNode(candidate, id);
        if (!node) return { ok: false, error: { kind: "UnknownNode", id } };
        if (node.kind !== "group") return { ok: false, error: { kind: "NotAGroup", id } };
        groups.push(node);
      }
      // process in reverse array order so earlier indices stay stable
      const ordered = [...groups].sort((a, b) => candidate.nodes.indexOf(b) - candidate.nodes.indexOf(a));
      for (const g of ordered) {
        for (const child of childrenOf(candidate.nodes, g.id)) child.parentId = g.parentId;
        const i = candidate.nodes.findIndex((n) => n.id === g.id);
        if (i >= 0) candidate.nodes.splice(i, 1);
      }
      name = "layers.UngroupNodes";
      label = `ungroup ${ordered.length} group(s)`;
      break;
    }

    case "SetExpanded": {
      const node = findLayerNode(candidate, op.id);
      if (!node) return { ok: false, error: { kind: "UnknownNode", id: op.id } };
      if (node.kind !== "group") return { ok: false, error: { kind: "NotAGroup", id: op.id } };
      node.expanded = op.expanded;
      name = "layers.SetExpanded";
      label = op.expanded ? `expand "${node.name}"` : `collapse "${node.name}"`;
      break;
    }

    case "RenameNode": {
      const node = findLayerNode(candidate, op.id);
      if (!node) return { ok: false, error: { kind: "UnknownNode", id: op.id } };
      const trimmed = op.name.trim();
      if (trimmed.length === 0) return { ok: false, error: { kind: "InvalidName", id: op.id } };
      node.name = trimmed;
      name = "layers.RenameNode";
      label = `rename → "${trimmed}"`;
      break;
    }
  }

  // normalize then validate (the canonical pipeline)
  normalizeLayerTree(candidate);
  const verr = validateLayerTree(candidate);
  if (verr) {
    return { ok: false, error: verr };
  }

  // commit: swap the candidate's fields into the live state
  state.nodes = candidate.nodes;
  state.selectedIds = candidate.selectedIds;
  state.activeId = candidate.activeId;
  state.nextId = candidate.nextId;

  return {
    ok: true,
    outcome: { name, label, undo: { previousState, createdIds: created } },
  };
}
