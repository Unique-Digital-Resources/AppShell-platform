/**
 * Node-Graph Domain Foundation — Validation
 * ===========================================
 * Steady-state gate after normalization (mirrors the other environments):
 * everything normalization cannot repair deterministically becomes an
 * error here. Runs on every candidate commit and on restore() imports.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { findCycleNode } from "./model";
import type { NodeGraphState } from "./types";
import type { NodeGraphError } from "./error";

/** Validate a NORMALIZED graph state. Returns the first error or null. */
export function validateNodeGraph(state: NodeGraphState): NodeGraphError | null {
  // ---- ids unique ----
  const nodeIds = new Set<string>();
  for (const node of state.nodes) {
    if (nodeIds.has(node.id)) return { kind: "DuplicateId", id: node.id };
    nodeIds.add(node.id);
  }
  const linkIds = new Set<string>();
  for (const link of state.links) {
    if (linkIds.has(link.id)) return { kind: "DuplicateId", id: link.id };
    linkIds.add(link.id);
  }

  // ---- nodes well-formed ----
  for (const node of state.nodes) {
    if (node.id.length === 0 || node.id.length > 64) {
      return { kind: "InvalidNode", nodeId: node.id, reason: "id must be 1–64 chars" };
    }
    if (node.kind.length === 0 || node.kind.length > 32) {
      return { kind: "InvalidNode", nodeId: node.id, reason: "kind must be 1–32 chars" };
    }
    if (node.name.length > 120) {
      return { kind: "InvalidNode", nodeId: node.id, reason: "name too long (max 120)" };
    }
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) {
      return { kind: "InvalidNode", nodeId: node.id, reason: "position must be finite" };
    }
    for (const side of ["inputs", "outputs"] as const) {
      const seen = new Set<string>();
      for (const s of node[side]) {
        if (s.id.length === 0 || s.id.length > 64) {
          return { kind: "InvalidNode", nodeId: node.id, reason: `socket id must be 1–64 chars (${side})` };
        }
        if (s.type.length === 0 || s.type.length > 32) {
          return { kind: "InvalidNode", nodeId: node.id, reason: `socket type must be 1–32 chars (${side})` };
        }
        if (seen.has(s.id)) {
          return { kind: "InvalidNode", nodeId: node.id, reason: `duplicate socket id "${s.id}" (${side})` };
        }
        seen.add(s.id);
      }
    }
  }

  // ---- links reference existing sockets; types match; inputs single ----
  for (const link of state.links) {
    const from = state.nodes.find((n) => n.id === link.fromNodeId);
    if (!from) return { kind: "NodeNotFound", id: link.fromNodeId };
    const to = state.nodes.find((n) => n.id === link.toNodeId);
    if (!to) return { kind: "NodeNotFound", id: link.toNodeId };
    const fromSocket = from.outputs.find((s) => s.id === link.fromSocket);
    if (!fromSocket) return { kind: "SocketNotFound", nodeId: from.id, socketId: link.fromSocket };
    const toSocket = to.inputs.find((s) => s.id === link.toSocket);
    if (!toSocket) return { kind: "SocketNotFound", nodeId: to.id, socketId: link.toSocket };
    if (fromSocket.type !== toSocket.type) {
      return { kind: "TypeMismatch", fromType: fromSocket.type, toType: toSocket.type };
    }
  }
  // one incoming link per input socket (normalization guarantees it; the
  // gate stays defensive so hand-built states cannot slip through)
  const occupied = new Map<string, string>();
  for (const link of state.links) {
    const key = `${link.toNodeId}:${link.toSocket}`;
    const existing = occupied.get(key);
    if (existing != null) {
      return { kind: "InputOccupied", nodeId: link.toNodeId, socketId: link.toSocket, existingLinkId: existing };
    }
    occupied.set(key, link.id);
  }

  // ---- acyclic (evaluation graphs must terminate) ----
  const cycle = findCycleNode(state);
  if (cycle != null) return { kind: "CycleDetected", viaNodeId: cycle };

  // ---- viewport sane ----
  if (!Number.isFinite(state.view?.zoom) || state.view.zoom <= 0) {
    return { kind: "InvalidState", message: "view.zoom must be a positive finite number" };
  }
  if (!Number.isFinite(state.nextId) || state.nextId < 0) {
    return { kind: "InvalidState", message: "nextId must be a non-negative integer" };
  }
  return null;
}
