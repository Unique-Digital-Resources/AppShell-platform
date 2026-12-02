/**
 * Node-Graph Domain Foundation — Error Taxonomy
 * ==============================================
 * Mirrors the other environments' error unions (docking / timeline /
 * audio): a discriminated `kind` plus the ids involved, so callers can
 * map failures to human messages without string matching.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type NodeGraphError =
  | { kind: "DuplicateId"; id: string }
  | { kind: "NodeNotFound"; id: string }
  | { kind: "LinkNotFound"; id: string }
  | { kind: "SocketNotFound"; nodeId: string; socketId: string }
  | { kind: "TypeMismatch"; fromType: string; toType: string }
  | { kind: "InputOccupied"; nodeId: string; socketId: string; existingLinkId: string }
  | { kind: "SelfLink"; nodeId: string }
  | { kind: "CycleDetected"; viaNodeId: string }
  | { kind: "InvalidNode"; nodeId: string; reason: string }
  | { kind: "InvalidLink"; linkId: string; reason: string }
  | { kind: "InvalidState"; message: string };

/** Human-readable rendering (mirrors audio's `message` convention). */
export function nodeGraphErrorToString(err: NodeGraphError): string {
  switch (err.kind) {
    case "DuplicateId":
      return `duplicate id "${err.id}"`;
    case "NodeNotFound":
      return `no node "${err.id}"`;
    case "LinkNotFound":
      return `no link "${err.id}"`;
    case "SocketNotFound":
      return `no socket "${err.socketId}" on node "${err.nodeId}"`;
    case "TypeMismatch":
      return `link type mismatch (${err.fromType} → ${err.toType})`;
    case "InputOccupied":
      return `input "${err.socketId}" on node "${err.nodeId}" is already connected`;
    case "SelfLink":
      return `a node cannot link to itself ("${err.nodeId}")`;
    case "CycleDetected":
      return `the link would create a cycle (via node "${err.viaNodeId}")`;
    case "InvalidNode":
      return `invalid node "${err.nodeId}": ${err.reason}`;
    case "InvalidLink":
      return `invalid link "${err.linkId}": ${err.reason}`;
    case "InvalidState":
      return err.message;
  }
}
