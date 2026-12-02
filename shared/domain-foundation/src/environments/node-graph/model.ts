/**
 * Node-Graph Domain Foundation — Model Helpers
 * ==============================================
 * Pure constructors / finders / cloners over the node-graph state
 * (mirrors the audio environment's model.ts).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { GraphLink, GraphNode, NodeGraphState } from "./types";

/** Create an empty graph state with the default viewport. */
export function createNodeGraphState(): NodeGraphState {
  return {
    nodes: [],
    links: [],
    view: { panX: 0, panY: 0, zoom: 1 },
    settings: {
      gridMode: "dots",
      gridSize: 40,
      subGridDivisions: 4,
      snapToGrid: false,
      snapToItems: false,
      transformMode: "global",
      selectionPivot: "center",
      allowRotation: true,
      allowResize: true,
    },
    nextId: 0,
  };
}

/** Deep clone (JSON-safe model — structuredClone equivalent). */
export function cloneNodeGraphState(state: NodeGraphState): NodeGraphState {
  return structuredClone(state);
}

/** Find a node by id. */
export function findNode(state: NodeGraphState, id: string): GraphNode | null {
  return state.nodes.find((n) => n.id === id) ?? null;
}

/** Find a link by id. */
export function findLink(state: NodeGraphState, id: string): GraphLink | null {
  return state.links.find((l) => l.id === id) ?? null;
}

/** The link feeding an input socket (null when unconnected). */
export function inputLinkOf(state: NodeGraphState, nodeId: string, socketId: string): GraphLink | null {
  return (
    state.links.find((l) => l.toNodeId === nodeId && l.toSocket === socketId) ?? null
  );
}

/** All links leaving an output socket. */
export function outputLinksOf(state: NodeGraphState, nodeId: string, socketId: string): GraphLink[] {
  return state.links.filter((l) => l.fromNodeId === nodeId && l.fromSocket === socketId);
}

/** Every link touching a node (in or out). */
export function linksOfNode(state: NodeGraphState, nodeId: string): GraphLink[] {
  return state.links.filter((l) => l.fromNodeId === nodeId || l.toNodeId === nodeId);
}

/** Issue the next node id ("nd{n}") — bumps the counter. */
export function nextNodeId(state: NodeGraphState): string {
  state.nextId += 1;
  return `nd${state.nextId}`;
}

/** Issue the next link id ("ln{n}") — bumps the counter. */
export function nextLinkId(state: NodeGraphState): string {
  state.nextId += 1;
  return `ln${state.nextId}`;
}

/**
 * Would adding `fromNode:fromSocket → toNode:toSocket` close a cycle?
 * Data flows output → input; a node DEPENDS ON the sources of its inputs.
 * Walk the dependency chain backwards from the link's source: if the
 * target node is reachable as a transitive dependency of the source, the
 * link closes a loop.
 */
export function wouldCreateCycle(
  state: NodeGraphState,
  fromNodeId: string,
  toNodeId: string,
): boolean {
  if (fromNodeId === toNodeId) return true;
  // BFS over "source of my inputs" edges starting at fromNodeId.
  const seen = new Set<string>();
  const queue = [fromNodeId];
  while (queue.length > 0) {
    const id = queue.pop()!;
    if (id === toNodeId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const link of state.links) {
      if (link.toNodeId === id) queue.push(link.fromNodeId);
    }
  }
  return false;
}

/**
 * Whole-graph cycle check (the validation gate's core): a graph is
 * acyclic iff a topological order exists (Kahn's algorithm).
 * Returns the first node id on a cycle, or null when acyclic.
 */
export function findCycleNode(state: NodeGraphState): string | null {
  // indegree over dependency edges: node ← each distinct input source
  const indegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const node of state.nodes) {
    indegree.set(node.id, 0);
    dependents.set(node.id, []);
  }
  for (const link of state.links) {
    if (link.fromNodeId === link.toNodeId) return link.fromNodeId; // self link
    indegree.set(link.toNodeId, (indegree.get(link.toNodeId) ?? 0) + 1);
    dependents.get(link.fromNodeId)?.push(link.toNodeId);
  }
  const queue = [...state.nodes].filter((n) => (indegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  let visited = 0;
  while (queue.length > 0) {
    const id = queue.shift()!;
    visited += 1;
    for (const next of dependents.get(id) ?? []) {
      const d = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, d);
      if (d === 0) queue.push(next);
    }
  }
  if (visited === state.nodes.length) return null;
  // report the first node still on a cycle (deterministic: array order)
  for (const node of state.nodes) {
    if ((indegree.get(node.id) ?? 0) > 0) return node.id;
  }
  return null;
}
