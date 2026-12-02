/**
 * Node-Graph Domain Foundation — Type Model
 * ===========================================
 *
 * Headless node-graph state model (the "node_graph" environment — the
 * Blender / Godot / Unreal style graph nodes system): nodes with TYPED
 * input/output sockets connected by directed links. Mirrors the
 * domain-foundation conventions (animation-track / audio / canvas-2d):
 *   - Stable, opaque counter-issued ids ("nd{n}" nodes, "ln{n}" links).
 *   - Operations are value-type discriminated unions applied through
 *     `applyNodeGraphOperation` (clone → mutate → normalize → validate).
 *   - Outcomes carry inverse data for undo.
 *   - Whole-state validation + deterministic normalization.
 *   - NO DOM, no rendering, no evaluation — the semantics of what a node
 *     KIND means (its payload schema, how outputs compute) belong to the
 *     host application's domain engine. The foundation models the
 *     STRUCTURE: boxes, sockets, wires, positions.
 *
 * The VIEWPORT reuses the canvas-2d board environment as its base
 * (`NodeGraphState.view` / `.settings` are the board's `BoardView` /
 * `BoardSettings`) — the graph is an infinite pannable/zoomable canvas
 * exactly like the board, and the reusable node-graph UI component mounts
 * the reusable board UI component as its wrapper parent (grid + theme).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { BoardSettings, BoardView } from "../canvas-2d/types";

/** A typed connection point on a node. Input sockets accept AT MOST ONE
 *  incoming link; output sockets may fan out to many. `type` is an opaque
 *  host-app data tag ("number", "color", …) — the foundation enforces
 *  equality on both ends of a link. */
export interface NodeSocket {
  /** Socket id, unique among its node's inputs (and among its outputs);
   *  an input and an output MAY share an id (a property row with both an
   *  in and an out socket, DCC-style). */
  id: string;
  /** Opaque data type tag; links require equal types on both ends. */
  type: string;
  /** Display label (the reusable UI renders it). */
  label: string;
}

/**
 * One graph node: a box at a graph-space position carrying typed socket
 * lists and an opaque host-app payload (e.g. a shape binding, a constant
 * value, a math operation). The foundation treats `payload` as an opaque
 * JSON-safe record; kind semantics live in the host app.
 */
export interface GraphNode {
  /** Stable opaque id, e.g. "nd7". */
  id: string;
  /** Host-app kind tag ("shape" / "value" / "math" / …). */
  kind: string;
  /** Display name (the node header). */
  name: string;
  /** Graph-space position of the node box's TOP-LEFT corner. */
  x: number;
  /** Graph-space position of the node box's TOP-LEFT corner. */
  y: number;
  /** Input sockets (left edge; at most one incoming link each). */
  inputs: NodeSocket[];
  /** Output sockets (right edge; fan-out allowed). */
  outputs: NodeSocket[];
  /** Opaque host-app payload (JSON-safe scalars only). */
  payload: NodePayload;
}

/** JSON-safe node payload values (opaque to the foundation). */
export type NodePayloadValue = string | number | boolean | null;
export type NodePayload = Record<string, NodePayloadValue>;

/** A directed link: data flows from an OUTPUT socket to an INPUT socket. */
export interface GraphLink {
  /** Stable opaque id, e.g. "ln3". */
  id: string;
  /** Source node id. */
  fromNodeId: string;
  /** Source socket id (must exist in that node's outputs). */
  fromSocket: string;
  /** Target node id. */
  toNodeId: string;
  /** Target socket id (must exist in that node's inputs). */
  toSocket: string;
}

/**
 * The whole node-graph domain state. Node array order = DOM/z order
 * (insertion order — nodes never re-sort). Selection is deliberately NOT
 * domain state (view-local, like the timeline) — only positions, sockets,
 * links and the viewport are.
 */
export interface NodeGraphState {
  nodes: GraphNode[];
  links: GraphLink[];
  /** Viewport — the canvas-2d board view model (pan/zoom), reused as the
   *  graph's own persisted view state. */
  view: BoardView;
  /** Viewport settings — the board settings model (grid), reused so the
   *  board UI component can serve as the graph's wrapper parent. */
  settings: BoardSettings;
  /** Monotonic id counter shared by node + link ids (like TimelineState). */
  nextId: number;
}

/** Create a socket (positional convenience). */
export function socket(id: string, type: string, label = id): NodeSocket {
  return { id, type, label };
}

/** Default graph settings — the board defaults (dots grid). */
export const DEFAULT_GRAPH_SETTINGS: BoardSettings = {
  gridMode: "dots",
  gridSize: 40,
  subGridDivisions: 4,
  snapToGrid: false,
  snapToItems: false,
  transformMode: "global",
  selectionPivot: "center",
  allowRotation: true,
  allowResize: true,
};

/** Default node width in graph units (the reusable UI's layout constant —
 *  mirrored here so domain-side placement math can reason about boxes). */
export const DEFAULT_NODE_WIDTH = 180;
