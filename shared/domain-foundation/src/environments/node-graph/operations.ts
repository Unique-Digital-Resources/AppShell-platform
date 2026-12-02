/**
 * Node-Graph Domain Foundation — Operations & Outcomes
 * ======================================================
 * Value-type structural operations for the node-graph state, mirroring the
 * animation-track `applyTimelineOperation` / audio `applyAudioOperation`
 * pipelines:
 *
 *   AddNode     — append a node
 *   RemoveNodes — delete nodes (+ every touching link, cascaded)
 *   MoveNodes   — reposition nodes (one gesture = one operation)
 *   PatchNode   — patch name / payload / socket lists
 *   AddLink     — connect an output socket to an input socket (REPLACES a
 *                 link already feeding that input — DCC semantics; type
 *                 equality enforced; cycles rejected)
 *   RemoveLink  — delete one link
 *   RemoveLinks — delete several links (one gesture)
 *   SetNodes    — wholesale replacement (reconciliation / restore)
 *
 * Each operation:
 *   1. clones the state (candidate),
 *   2. mutates the candidate,
 *   3. normalizes (shared pass),
 *   4. validates (steady-state gate),
 *   5. on success commits (swaps the candidate's fields into the passed
 *      state) + returns a NodeGraphOutcome with UndoData.
 *
 * On failure the original state is untouched.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { cloneNodeGraphState, findCycleNode, wouldCreateCycle } from "./model";
import { normalizeNodeGraph } from "./normalization";
import { validateNodeGraph } from "./validation";
import type { NodeGraphError } from "./error";
import type {
  GraphLink,
  GraphNode,
  NodeGraphState,
  NodePayload,
  NodeSocket,
} from "./types";

/** Patchable node fields (PatchNode). Only listed fields change; socket
 *  lists replace wholesale when present. */
export interface NodePatch {
  name?: string;
  payload?: NodePayload;
  inputs?: NodeSocket[];
  outputs?: NodeSocket[];
}

export interface NodeGraphOperationAddNode {
  type: "AddNode";
  node: GraphNode;
}
export interface NodeGraphOperationRemoveNodes {
  type: "RemoveNodes";
  ids: string[];
}
export interface NodeGraphOperationMoveNodes {
  type: "MoveNodes";
  moves: Array<{ id: string; x: number; y: number }>;
}
export interface NodeGraphOperationPatchNode {
  type: "PatchNode";
  id: string;
  patch: NodePatch;
}
export interface NodeGraphOperationAddLink {
  type: "AddLink";
  link: GraphLink;
}
export interface NodeGraphOperationRemoveLink {
  type: "RemoveLink";
  id: string;
}
export interface NodeGraphOperationRemoveLinks {
  type: "RemoveLinks";
  ids: string[];
}
export interface NodeGraphOperationSetNodes {
  type: "SetNodes";
  nodes: GraphNode[];
  links: GraphLink[];
}

export type NodeGraphOperation =
  | NodeGraphOperationAddNode
  | NodeGraphOperationRemoveNodes
  | NodeGraphOperationMoveNodes
  | NodeGraphOperationPatchNode
  | NodeGraphOperationAddLink
  | NodeGraphOperationRemoveLink
  | NodeGraphOperationRemoveLinks
  | NodeGraphOperationSetNodes;

/** Inverse payload. `previousState` is a deep clone taken before apply. */
export interface NodeGraphUndoData {
  previousState: NodeGraphState;
  createdIds: string[];
}

export interface NodeGraphOutcome {
  /** Name for history entries, e.g. "nodeGraph.AddLink". */
  name: string;
  /** Human label for toast/feedback. */
  label: string;
  undo: NodeGraphUndoData;
}

/** Commit a candidate state into `target` by replacing every field. */
function commitNodeGraph(target: NodeGraphState, candidate: NodeGraphState): void {
  target.nodes = candidate.nodes;
  target.links = candidate.links;
  target.view = candidate.view;
  target.settings = candidate.settings;
  target.nextId = candidate.nextId;
}

/**
 * Apply an operation to `state` in place.
 * On success returns a NodeGraphOutcome with UndoData; on failure returns a
 * NodeGraphError and leaves `state` untouched.
 */
export function applyNodeGraphOperation(
  state: NodeGraphState,
  op: NodeGraphOperation,
): { ok: true; outcome: NodeGraphOutcome } | { ok: false; error: NodeGraphError } {
  // Snapshot BEFORE mutation (for undo). Independent of `state`.
  const previousState = cloneNodeGraphState(state);

  // Operate on a candidate clone so failures leave the original untouched.
  const candidate = cloneNodeGraphState(state);

  const created: string[] = [];
  let name = "";
  let label = "";
  let error: NodeGraphError | null = null;

  switch (op.type) {
    case "AddNode": {
      if (candidate.nodes.some((n) => n.id === op.node.id)) {
        error = { kind: "DuplicateId", id: op.node.id };
      } else {
        candidate.nodes.push(structuredClone(op.node));
        created.push(op.node.id);
        name = "nodeGraph.AddNode";
        label = `add node ${op.node.name}`;
      }
      break;
    }
    case "RemoveNodes": {
      const ids = new Set(op.ids);
      const before = candidate.nodes.length;
      candidate.nodes = candidate.nodes.filter((n) => !ids.has(n.id));
      if (candidate.nodes.length === before && ids.size > 0) {
        error = { kind: "NodeNotFound", id: op.ids[0] };
        break;
      }
      // cascade: links touching removed nodes die with them
      candidate.links = candidate.links.filter(
        (l) => !ids.has(l.fromNodeId) && !ids.has(l.toNodeId),
      );
      name = "nodeGraph.RemoveNodes";
      label = `remove ${before - candidate.nodes.length} node(s)`;
      break;
    }
    case "MoveNodes": {
      const byId = new Map(candidate.nodes.map((n) => [n.id, n]));
      let moved = 0;
      for (const move of op.moves) {
        const node = byId.get(move.id);
        if (!node) {
          error = { kind: "NodeNotFound", id: move.id };
          break;
        }
        node.x = move.x;
        node.y = move.y;
        moved += 1;
      }
      if (error == null) {
        name = "nodeGraph.MoveNodes";
        label = `move ${moved} node(s)`;
      }
      break;
    }
    case "PatchNode": {
      const node = candidate.nodes.find((n) => n.id === op.id);
      if (!node) {
        error = { kind: "NodeNotFound", id: op.id };
      } else {
        if (op.patch.name != null) node.name = op.patch.name;
        if (op.patch.payload != null) node.payload = structuredClone(op.patch.payload);
        if (op.patch.inputs != null) node.inputs = structuredClone(op.patch.inputs);
        if (op.patch.outputs != null) node.outputs = structuredClone(op.patch.outputs);
        name = "nodeGraph.PatchNode";
        label = `update node ${node.name}`;
      }
      break;
    }
    case "AddLink": {
      const from = candidate.nodes.find((n) => n.id === op.link.fromNodeId);
      const to = candidate.nodes.find((n) => n.id === op.link.toNodeId);
      if (!from) error = { kind: "NodeNotFound", id: op.link.fromNodeId };
      else if (!to) error = { kind: "NodeNotFound", id: op.link.toNodeId };
      else if (!from.outputs.some((s) => s.id === op.link.fromSocket)) {
        error = { kind: "SocketNotFound", nodeId: from.id, socketId: op.link.fromSocket };
      } else if (!to.inputs.some((s) => s.id === op.link.toSocket)) {
        error = { kind: "SocketNotFound", nodeId: to.id, socketId: op.link.toSocket };
      } else if (candidate.links.some((l) => l.id === op.link.id)) {
        error = { kind: "DuplicateId", id: op.link.id };
      } else {
        const fromSocket = from.outputs.find((s) => s.id === op.link.fromSocket)!;
        const toSocket = to.inputs.find((s) => s.id === op.link.toSocket)!;
        if (fromSocket.type !== toSocket.type) {
          error = { kind: "TypeMismatch", fromType: fromSocket.type, toType: toSocket.type };
        } else if (wouldCreateCycle(candidate, op.link.fromNodeId, op.link.toNodeId)) {
          error = { kind: "CycleDetected", viaNodeId: op.link.fromNodeId };
        } else {
          // DCC semantics: connecting an already-fed input REPLACES the
          // existing link (the component previewed the replacement).
          candidate.links = candidate.links.filter(
            (l) => !(l.toNodeId === to.id && l.toSocket === op.link.toSocket),
          );
          candidate.links.push(structuredClone(op.link));
          created.push(op.link.id);
          name = "nodeGraph.AddLink";
          label = `connect ${from.name} → ${to.name}`;
        }
      }
      break;
    }
    case "RemoveLink": {
      const before = candidate.links.length;
      candidate.links = candidate.links.filter((l) => l.id !== op.id);
      if (candidate.links.length === before) {
        error = { kind: "LinkNotFound", id: op.id };
      } else {
        name = "nodeGraph.RemoveLink";
        label = "disconnect link";
      }
      break;
    }
    case "RemoveLinks": {
      const ids = new Set(op.ids);
      candidate.links = candidate.links.filter((l) => !ids.has(l.id));
      name = "nodeGraph.RemoveLinks";
      label = `remove ${ids.size} link(s)`;
      break;
    }
    case "SetNodes": {
      candidate.nodes = structuredClone(op.nodes);
      candidate.links = structuredClone(op.links);
      name = "nodeGraph.SetNodes";
      label = "set graph";
      break;
    }
  }

  if (error == null) {
    normalizeNodeGraph(candidate);
    error = validateNodeGraph(candidate);
  }
  if (error != null) {
    return { ok: false, error };
  }

  commitNodeGraph(state, candidate);
  return {
    ok: true,
    outcome: { name, label, undo: { previousState, createdIds: created } },
  };
}

/** Re-export the cycle finder for engine-level pre-checks. */
export { findCycleNode };
