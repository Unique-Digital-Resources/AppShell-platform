/**
 * Reusable UI (vanilla) — Node-Graph View Context
 * =================================================
 *
 * The UI Integration Contract for the vanilla node-graph component
 * (`node-graph-view.ts`) — a Blender / Godot / Unreal style graph-nodes
 * editor. The application (UI Manager / composition root) implements
 * `NodeGraphViewContext` — typically a thin bridge over the application's
 * NodeGraphEngine — and the component consumes only this contract, never
 * reaching into the application or the domain engine directly.
 *
 * Component split (the house "embedded specialized template" pattern):
 *   - the REUSABLE component owns the structure: the board UI component
 *     mounted as its WRAPPER PARENT (themed background + grid viewport),
 *     node boxes, socket dots, bezier links, selection, node dragging,
 *     link dragging, rubber band, pan / zoom, keyboard;
 *   - the APP TEMPLATE (optional hooks below) owns the specialized content:
 *     which ROWS a node's body shows (a property row may carry BOTH its
 *     input and its output socket, DCC-style), what a row renders beside
 *     the sockets (live value editors, indicators), header extras, and
 *     which nodes are user-removable.
 *
 * Rendering model
 * ---------------
 * `onStateChange` fires after ANY change (operations, undo/redo, restore,
 * transient `mutate` — pan/zoom) → full re-render. Continuous gestures
 * (node drag, link drag, rubber band) keep their live preview in
 * view-local state and DO NOT write through this contract while active; a
 * completed gesture commits exactly ONE operation through `execute`, and
 * pan/zoom flow through `mutate` (no history entries).
 *
 * Selection is deliberately absent from the contract: the node-graph
 * domain has no selection — the component keeps it as view-local state
 * (mirrors the track editor).
 *
 * Architecture position: shared/reusable-ui/vanilla/node-graph (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2 (UI Manager
 * connects actions to visual surfaces), §14; docs/04 §12 (UI Interaction
 * Lifecycle), §18 (UI Integration Contract).
 */

import type {
  GraphNode,
  NodeGraphOperation,
  NodeGraphState,
} from "@shared/domain-foundation";

/** One rendered row of a node body. A row may carry an INPUT socket, an
 *  OUTPUT socket, or BOTH (a property row with its in + out on the same
 *  line, DCC-style) — the component places the sockets at the row's left /
 *  right edges and computes link endpoints from the row layout. */
export interface NodeRowSpec {
  /** Stable row key within the node (unique; used for DOM identity). */
  key: string;
  /** Label rendered beside the socket(s). */
  label: string;
  /** Input socket id (must exist on the node's inputs) — left edge. */
  input?: string;
  /** Output socket id (must exist on the node's outputs) — right edge. */
  output?: string;
}

/** The app-injected specialized template (all hooks optional). */
export interface NodeGraphTemplate {
  /** The node's body ROW LAYOUT (default: every input as its own row,
   *  then every output). Returning [] renders a bare header node. */
  nodeRows?(node: GraphNode): NodeRowSpec[];
  /** Render a row's specialized CONTENT between the sockets (live value
   *  displays, inline editors, indicators). Interactive elements inside
   *  are excluded from node-drag start automatically. */
  renderRowContent?(node: GraphNode, row: NodeRowSpec, rowEl: HTMLElement): void;
  /** Append specialized content to the node HEADER (color chips, badges). */
  renderHeaderExtras?(node: GraphNode, headerEl: HTMLElement): void;
  /** May the user remove this node (Delete key / gestures)? Derived nodes
   *  (e.g. one per shape) typically follow their object instead —
   *  default true. */
  isNodeRemovable?(node: GraphNode): boolean;
}

/**
 * The node-graph view contract. Implemented by the application.
 *
 * Structural mutations go through `execute` (undoable operations routed
 * through the canonical pipeline); continuous/transient state changes go
 * through `mutate` (no history entries — the viewport pan/zoom).
 */
export interface NodeGraphViewContext {
  // ---- read models ----
  /** Fresh clone of the authoritative graph state (safe to read for rendering). */
  getState(): NodeGraphState;

  // ---- subscriptions (each returns an unsubscribe function) ----
  /** Any change (operations, undo/redo, restore, transient mutate) → re-render. */
  onStateChange(cb: () => void): () => void;

  // ---- structural mutations (undoable) ----
  /** Execute a graph operation. `error` is a human-readable message. */
  execute(op: NodeGraphOperation): { ok: true } | { ok: false; error: string };

  // ---- direct domain mutations (continuous gestures, NO history entries) ----
  /** Mutate transient fields: view (pan/zoom) / settings. */
  mutate(fn: (s: NodeGraphState) => void): void;

  // ---- id issuance (bumps the authoritative counter) ----
  nextNodeId(): string;
  nextLinkId(): string;

  // ---- optional integrations ----
  /** App-injected specialized template (row layouts, row content, header
   *  extras, removability). Absent = generic rendering. */
  nodeTemplate?: NodeGraphTemplate;
}
