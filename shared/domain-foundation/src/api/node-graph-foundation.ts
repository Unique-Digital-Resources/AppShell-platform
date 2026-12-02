/**
 * Domain Foundation — Node-Graph Foundation API
 * ==============================================
 * The typed foundation API block over the NODE-GRAPH environment — a
 * ready-to-use graph base with high-level customization:
 *
 *   - owns the authoritative `NodeGraphState` (nodes, links, board-based
 *     viewport + settings, counter);
 *   - raw pipeline operations (`apply`) via `applyNodeGraphOperation`
 *     (clone → mutate → normalize → validate → commit);
 *   - high-level methods: addNode (sockets supplied by the caller — kind
 *     semantics stay with the app's domain engine), setNodeName,
 *     setNodePayload (merge semantics), moveNodes, connect / disconnect
 *     (ids issued from the state counter), setSettings / setView;
 *   - a per-foundation UNDO/REDO stack over serialized snapshots;
 *   - JSON serialization round-trips;
 *   - a change stream (what `AppEngineApi.foundations.register` bridges);
 *   - a manifest (the discovery surface for humans and agents).
 *
 * Architecture position: shared/domain-foundation/src/api (the API layer
 * over the node-graph environment — reusable, headless).
 * Spec: docs/02-formal-architecture-specification.md §4.2; the Applications
 * API page on the website's Documentation page.
 */

import {
  applyNodeGraphOperation,
  type NodeGraphOperation,
} from "../environments/node-graph/operations";
import {
  DEFAULT_GRAPH_SETTINGS,
  type GraphLink,
  type GraphNode,
  type NodeGraphState,
  type NodePayload,
  type NodeSocket,
} from "../environments/node-graph/types";
import type { BoardSettings, BoardView } from "../environments/canvas-2d/types";
import { cloneNodeGraphState } from "../environments/node-graph/model";
import { normalizeNodeGraph } from "../environments/node-graph/normalization";
import { validateNodeGraph } from "../environments/node-graph/validation";
import { nodeGraphErrorToString } from "../environments/node-graph/error";
import { nodeGraphFromJson, nodeGraphToJson } from "../environments/node-graph/serialization";
import {
  FoundationApi,
  FoundationApplyResult,
  FoundationChangeStream,
  type FoundationManifest,
} from "./foundation-api";

/* ------------------------------------------------------------------ */
/* High-level inputs                                                   */
/* ------------------------------------------------------------------ */

/** A node creation input — sockets/payload default to empty. */
export interface AddNodeInput {
  /** Stable id (also the scene-language element name). */
  id: string;
  /** Host-app kind tag (semantics live in the app's domain engine). */
  kind: string;
  /** Display name (defaults to the kind's label upstream, else the id). */
  name?: string;
  /** Position of the node box's top-left corner. */
  at?: [number, number];
  inputs?: readonly NodeSocket[];
  outputs?: readonly NodeSocket[];
  payload?: NodePayload;
}

/** A socket endpoint: `"nodeId.socketId"`. */
export interface SocketEndpoint {
  from: { nodeId: string; socketId: string };
  to: { nodeId: string; socketId: string };
}

/** The typed node-graph foundation API surface. */
export interface NodeGraphFoundationApi extends FoundationApi {
  /** The typed authoritative state (a deep clone). */
  state(): NodeGraphState;
  /** Applies a raw node-graph pipeline operation. */
  apply(op: NodeGraphOperation): FoundationApplyResult;
  /** Creates a node; returns its id. */
  addNode(input: AddNodeInput): { ok: true; id: string } | { ok: false; error: string };
  /** Renames a node (display name). */
  setNodeName(id: string, name: string): { ok: true } | { ok: false; error: string };
  /** Merges payload entries into a node (only listed keys change). */
  setNodePayload(id: string, payload: NodePayload): { ok: true } | { ok: false; error: string };
  /** Moves nodes (one gesture = one operation). */
  moveNodes(moves: readonly { id: string; x: number; y: number }[]): { ok: true; moved: number } | { ok: false; error: string };
  /** Connects an output socket to an input socket (DCC semantics: an
   *  already-fed input is REPLACED). Ids are issued from the counter. */
  connect(endpoint: { from: { nodeId: string; socketId: string }; to: { nodeId: string; socketId: string } }): { ok: true; linkId: string } | { ok: false; error: string };
  /** Removes one link by id. */
  disconnect(linkId: string): { ok: true } | { ok: false; error: string };
  /** Removes nodes + every touching link (cascaded). */
  removeNodes(ids: readonly string[]): { ok: true; removed: number } | { ok: false; error: string };
  /** Patches the graph viewport settings (grid …). */
  setSettings(patch: Partial<BoardSettings>): { ok: true } | { ok: false; error: string };
  /** Patches the persisted view (pan/zoom). */
  setView(patch: Partial<BoardView>): { ok: true } | { ok: false; error: string };
  /** The nodes, read-only. */
  nodes(): readonly GraphNode[];
  /** The links, read-only. */
  links(): readonly GraphLink[];
  /** Parses node-graph JSON. */
  parse(text: string): { ok: true } | { ok: false; error: string };
}

/** Creates a fresh default node-graph state. */
function createDefaultGraphState(): NodeGraphState {
  return {
    nodes: [],
    links: [],
    view: { panX: 0, panY: 0, zoom: 1 },
    settings: { ...DEFAULT_GRAPH_SETTINGS },
    nextId: 0,
  };
}

/* ------------------------------------------------------------------ */
/* The foundation API block                                             */
/* ------------------------------------------------------------------ */

/** Creates the node-graph foundation API block (JSON-seeded optionally). */
export function createNodeGraphFoundation(initialJson?: string): NodeGraphFoundationApi {
  const state: NodeGraphState = seedGraphState(initialJson);
  const changes = new FoundationChangeStream();
  const undoStack: string[] = [];
  const redoStack: string[] = [];

  const snapshot = (): string => serializeGraph(state);

  const pushUndo = (): void => {
    undoStack.push(snapshot());
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
  };

  const api: NodeGraphFoundationApi = {
    manifest: {
      id: "node-graph",
      environment: "node-graph",
      description:
        "The headless graph base: nodes with TYPED input/output sockets " +
        "(an input accepts one link; outputs fan out), directed links with " +
        "DCC connect-replaces semantics, a canvas-2d-board-based viewport. " +
        "Kind SEMANTICS (what a node computes) stay with the app's domain " +
        "engine — the foundation models the structure.",
      stateModel: "NodeGraphState",
      operations: [
        { name: "AddNode", description: "Append a node.", input: "{ node: GraphNode }" },
        { name: "RemoveNodes", description: "Delete nodes + touching links (cascaded).", input: "{ ids: string[] }" },
        { name: "MoveNodes", description: "Reposition nodes (one gesture = one operation).", input: "{ moves: { id, x, y }[] }" },
        { name: "PatchNode", description: "Patch name / payload / socket lists.", input: "{ id, patch: NodePatch }" },
        { name: "AddLink", description: "Connect output → input (replaces a fed input; types must match; no cycles).", input: "{ link: GraphLink }" },
        { name: "RemoveLink", description: "Delete one link.", input: "{ id: string }" },
        { name: "RemoveLinks", description: "Delete several links (one gesture).", input: "{ ids: string[] }" },
        { name: "SetNodes", description: "Wholesale replacement (reconciliation / restore).", input: "{ nodes, links }" },
      ],
      methods: [
        { name: "addNode", description: "Create a node (sockets + payload optional).", input: "AddNodeInput" },
        { name: "setNodeName", description: "Rename a node (display name).", input: "(id, name)" },
        { name: "setNodePayload", description: "Merge payload entries (only listed keys change).", input: "(id, payload)" },
        { name: "moveNodes", description: "Move nodes.", input: "(moves)" },
        { name: "connect", description: "Connect output → input; ids issued from the counter.", input: "({ from: { nodeId, socketId }, to: { nodeId, socketId } })" },
        { name: "disconnect", description: "Remove one link by id.", input: "(linkId)" },
        { name: "removeNodes", description: "Delete nodes + touching links.", input: "(ids)" },
        { name: "undo / redo", description: "Foundation-level undo/redo over serialized snapshots.", input: "()" },
      ],
      formats: ["json"],
    },

    state: () => cloneNodeGraphState(state),

    apply: (op) => {
      pushUndo();
      const result = applyNodeGraphOperation(state, op);
      if (!result.ok) {
        undoStack.pop();
        return { ok: false, error: nodeGraphErrorToString(result.error) };
      }
      changes.announce(result.outcome.label);
      return { ok: true, label: result.outcome.label, name: result.outcome.name };
    },

    serialize: () => serializeGraph(state),

    parse: (text) => {
      const result = parseGraphJson(text);
      if (!result.ok) return { ok: false, error: result.error };
      pushUndo();
      state.nodes = result.state.nodes;
      state.links = result.state.links;
      state.view = result.state.view;
      state.settings = result.state.settings;
      state.nextId = result.state.nextId;
      changes.announce("parse graph state");
      return { ok: true };
    },

    validate: () => {
      const error = validateNodeGraph(state);
      return error ? nodeGraphErrorToString(error) : null;
    },

    defaults: () => ({
      settings: { ...DEFAULT_GRAPH_SETTINGS },
      view: { panX: 0, panY: 0, zoom: 1 },
      node: { payload: {}, inputs: [], outputs: [] },
    }),

    subscribe: (onChange) => changes.subscribe(onChange),

    undo: () => {
      const previous = undoStack.pop();
      if (previous === undefined) return false;
      redoStack.push(snapshot());
      restoreGraphText(state, previous);
      changes.announce("undo");
      return true;
    },

    redo: () => {
      const next = redoStack.pop();
      if (next === undefined) return false;
      undoStack.push(snapshot());
      restoreGraphText(state, next);
      changes.announce("redo");
      return true;
    },

    /* ----- high-level customization ----- */

    addNode: (input) => {
      const node: GraphNode = {
        id: input.id,
        kind: input.kind,
        name: input.name ?? input.id,
        x: input.at?.[0] ?? 0,
        y: input.at?.[1] ?? 0,
        inputs: (input.inputs ?? []).map((s) => ({ ...s })),
        outputs: (input.outputs ?? []).map((s) => ({ ...s })),
        payload: { ...(input.payload ?? {}) },
      };
      const result = api.apply({ type: "AddNode", node });
      if (!result.ok) return { ok: false, error: result.error ?? "AddNode failed" };
      return { ok: true, id: node.id };
    },

    setNodeName: (id, name) => {
      const result = api.apply({ type: "PatchNode", id, patch: { name } });
      return result.ok ? { ok: true } : { ok: false, error: result.error ?? "PatchNode failed" };
    },

    setNodePayload: (id, payload) => {
      const node = state.nodes.find((n) => n.id === id);
      if (!node) return { ok: false, error: `no node with id '${id}'` };
      // merge semantics — only listed keys change
      const merged: NodePayload = { ...node.payload, ...payload };
      const result = api.apply({ type: "PatchNode", id, patch: { payload: merged } });
      return result.ok ? { ok: true } : { ok: false, error: result.error ?? "PatchNode failed" };
    },

    moveNodes: (moves) => {
      const result = api.apply({ type: "MoveNodes", moves: moves.map((m) => ({ ...m })) });
      if (!result.ok) return { ok: false, error: result.error ?? "MoveNodes failed" };
      return { ok: true, moved: moves.length };
    },

    connect: (endpoint) => {
      // id issuance mirrors the app engine's convention: bump the shared
      // counter, then issue from it (monotonic — never reissued, and a
      // failed attempt burns the id rather than rewinding it)
      state.nextId += 1;
      const linkId = `ln${state.nextId}`;
      const link: GraphLink = {
        id: linkId,
        fromNodeId: endpoint.from.nodeId,
        fromSocket: endpoint.from.socketId,
        toNodeId: endpoint.to.nodeId,
        toSocket: endpoint.to.socketId,
      };
      const result = api.apply({ type: "AddLink", link });
      if (!result.ok) return { ok: false, error: result.error ?? "AddLink failed" };
      return { ok: true, linkId };
    },

    disconnect: (linkId) => {
      const result = api.apply({ type: "RemoveLink", id: linkId });
      return result.ok ? { ok: true } : { ok: false, error: result.error ?? "RemoveLink failed" };
    },

    removeNodes: (ids) => {
      const result = api.apply({ type: "RemoveNodes", ids: [...ids] });
      if (!result.ok) return { ok: false, error: result.error ?? "RemoveNodes failed" };
      return { ok: true, removed: ids.length };
    },

    setSettings: (patch) => {
      const candidate = cloneNodeGraphState(state);
      candidate.settings = { ...candidate.settings, ...patch };
      pushUndo();
      normalizeNodeGraph(candidate);
      const error = validateNodeGraph(candidate);
      if (error) {
        undoStack.pop();
        return { ok: false, error: nodeGraphErrorToString(error) };
      }
      state.settings = candidate.settings;
      changes.announce("set graph settings");
      return { ok: true };
    },

    setView: (patch) => {
      const candidate = cloneNodeGraphState(state);
      candidate.view = { ...candidate.view, ...patch };
      pushUndo();
      normalizeNodeGraph(candidate);
      const error = validateNodeGraph(candidate);
      if (error) {
        undoStack.pop();
        return { ok: false, error: nodeGraphErrorToString(error) };
      }
      state.view = candidate.view;
      changes.announce("set graph view");
      return { ok: true };
    },

    nodes: () => state.nodes.map((node) => ({
      ...node,
      inputs: node.inputs.map((s) => ({ ...s })),
      outputs: node.outputs.map((s) => ({ ...s })),
      payload: { ...node.payload },
    })),

    links: () => state.links.map((link) => ({ ...link })),
  };

  return api;
}

/* ------------------------------------------------------------------ */
/* Format helpers                                                      */
/* ------------------------------------------------------------------ */

function serializeGraph(state: NodeGraphState): string {
  return JSON.stringify(nodeGraphToJson(state), null, 2);
}

function parseGraphJson(text: string): { ok: true; state: NodeGraphState } | { ok: false; error: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  const result = nodeGraphFromJson(value);
  return result.ok ? result : { ok: false, error: result.error };
}

/** Seeds the state from optional JSON; a bad seed warns and falls back to
 *  the default (never a broken boot). */
function seedGraphState(initialJson?: string): NodeGraphState {
  if (initialJson === undefined) return createDefaultGraphState();
  const parsed = parseGraphJson(initialJson);
  if (parsed.ok) return parsed.state;
  console.warn(`[node-graph-foundation] seed JSON failed to parse — starting empty: ${parsed.error}`);
  return createDefaultGraphState();
}

function restoreGraphText(state: NodeGraphState, text: string): void {
  const result = parseGraphJson(text);
  if (!result.ok) return;
  state.nodes = result.state.nodes;
  state.links = result.state.links;
  state.view = result.state.view;
  state.settings = result.state.settings;
  state.nextId = result.state.nextId;
}
