/**
 * Node-Graph Domain Foundation — Normalization
 * ==============================================
 * Deterministic fixpoint pass (mirrors the other environments): makes any
 * candidate state well-formed WITHOUT changing its meaning where possible.
 *
 *   - node/link fields coerced to safe finites (NaN/Infinity → 0; positions
 *     rounded to 2 decimals);
 *   - socket lists cloned-clean with unique ids per side (later duplicates
 *     dropped) and non-empty labels defaulted to the socket id;
 *   - payload coerced to JSON-safe scalars (objects/arrays dropped);
 *   - links: dead references dropped, exact duplicates (same endpoints)
 *     collapsed to the LAST, ONE incoming link per input socket (last
 *     wins — DCC "connect replaces"), deterministic id-stable order;
 *   - view clamped like the board (zoom within MIN_ZOOM..MAX_ZOOM);
 *   - nextId raised above every parsed nd/ln id.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { MAX_ZOOM, MIN_ZOOM } from "../canvas-2d/types";
import type {
  GraphLink,
  GraphNode,
  NodeGraphState,
  NodePayload,
  NodePayloadValue,
  NodeSocket,
} from "./types";

/** Coerce to a finite number (fallback 0). */
function finite(n: unknown, fallback = 0): number {
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Normalize one socket list: drop duplicate ids (first wins), default
 *  labels, coerce types to non-empty strings. */
function normalizeSockets(sockets: NodeSocket[]): NodeSocket[] {
  const out: NodeSocket[] = [];
  const seen = new Set<string>();
  for (const s of sockets) {
    const id = String(s?.id ?? "").trim();
    if (id.length === 0 || id.length > 64 || seen.has(id)) continue;
    seen.add(id);
    const type = String(s?.type ?? "value").trim() || "value";
    const label = String(s?.label ?? "").trim() || id;
    out.push({ id, type, label });
  }
  return out;
}

/** Coerce a payload record to JSON-safe scalars. */
function normalizePayload(payload: NodePayload): NodePayload {
  const out: NodePayload = {};
  for (const [key, value] of Object.entries(payload ?? {})) {
    if (key.length === 0 || key.length > 64) continue;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      if (typeof value === "number" && !Number.isFinite(value)) continue;
      out[key] = value as NodePayloadValue;
    }
  }
  return out;
}

/** Extract the numeric suffix of "nd12"/"ln3" style ids (0 when absent). */
function idCounter(id: string): number {
  const m = /^n[dln](\d+)$/.exec(id);
  return m ? Number(m[1]) : 0;
}

/** In-place normalization to fixpoint (idempotent by construction). */
export function normalizeNodeGraph(state: NodeGraphState): void {
  // ---- nodes ----
  const nodes: GraphNode[] = [];
  const nodeIds = new Set<string>();
  for (const node of state.nodes) {
    const id = String(node?.id ?? "").trim();
    if (id.length === 0 || nodeIds.has(id)) continue;
    nodeIds.add(id);
    nodes.push({
      id,
      kind: String(node?.kind ?? "").trim() || "unknown",
      name: String(node?.name ?? "").trim() || id,
      x: round2(finite(node?.x)),
      y: round2(finite(node?.y)),
      inputs: normalizeSockets(node?.inputs ?? []),
      outputs: normalizeSockets(node?.outputs ?? []),
      payload: normalizePayload(node?.payload ?? {}),
    });
  }
  state.nodes = nodes;

  // ---- links (dead refs dropped; one link per input; duplicates collapsed) ----
  const links: GraphLink[] = [];
  const byInput = new Map<string, GraphLink>(); // "node:socket" → link (last wins)
  for (const link of state.links) {
    const id = String(link?.id ?? "").trim();
    if (id.length === 0) continue;
    const from = String(link?.fromNodeId ?? "").trim();
    const to = String(link?.toNodeId ?? "").trim();
    const fromSocket = String(link?.fromSocket ?? "").trim();
    const toSocket = String(link?.toSocket ?? "").trim();
    const fromNode = state.nodes.find((n) => n.id === from);
    const toNode = state.nodes.find((n) => n.id === to);
    if (!fromNode || !toNode) continue;
    if (!fromNode.outputs.some((s) => s.id === fromSocket)) continue;
    if (!toNode.inputs.some((s) => s.id === toSocket)) continue;
    const next: GraphLink = { id, fromNodeId: from, fromSocket, toNodeId: to, toSocket };
    byInput.set(`${to}:${toSocket}`, next); // later links replace earlier ones
  }
  // stable output order: first-seen position among the kept links
  const kept = new Set(byInput.values());
  const seenIds = new Set<string>();
  for (const link of state.links) {
    const keptLink = [...kept].find((k) => k.id === link.id);
    if (!keptLink || seenIds.has(keptLink.id)) continue;
    seenIds.add(keptLink.id);
    links.push(keptLink);
  }
  // replacement links (last-wins) that were not the first occurrence
  for (const link of kept) {
    if (!seenIds.has(link.id)) {
      seenIds.add(link.id);
      links.push(link);
    }
  }
  state.links = links;

  // ---- viewport (board clamp semantics) ----
  state.view = {
    panX: round2(finite(state.view?.panX)),
    panY: round2(finite(state.view?.panY)),
    zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, finite(state.view?.zoom, 1) || 1)),
  };

  // ---- counter above every issued id ----
  let maxId = Number.isFinite(state.nextId) ? Math.floor(state.nextId) : 0;
  for (const node of state.nodes) maxId = Math.max(maxId, idCounter(node.id));
  for (const link of state.links) maxId = Math.max(maxId, idCounter(link.id));
  state.nextId = Math.max(0, maxId);
}
