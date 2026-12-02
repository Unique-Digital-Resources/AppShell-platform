/**
 * Node-Graph Domain Foundation — Serialization
 * ==============================================
 * JSON round-trip for the node-graph state (mirrors the audio environment:
 * the GENERIC structure serializes here; the host app's document codec —
 * which knows node KINDS and derives socket lists from its registries —
 * lives in the application layer and builds on these types).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { normalizeNodeGraph } from "./normalization";
import { validateNodeGraph } from "./validation";
import type { NodeGraphState } from "./types";

/** Serialize to a JSON-safe value (deep clone of the plain state). */
export function nodeGraphToJson(state: NodeGraphState): unknown {
  return JSON.parse(JSON.stringify(state));
}

/** Parse + normalize + validate a JSON value into a fresh state. */
export function nodeGraphFromJson(value: unknown): { ok: true; state: NodeGraphState } | { ok: false; error: string } {
  try {
    const state = structuredClone(value) as NodeGraphState;
    if (
      state == null ||
      !Array.isArray(state.nodes) ||
      !Array.isArray(state.links) ||
      typeof state.view !== "object" ||
      state.view == null
    ) {
      return { ok: false, error: "nodeGraph: not a node-graph state" };
    }
    normalizeNodeGraph(state);
    const err = validateNodeGraph(state);
    if (err) return { ok: false, error: `nodeGraph: ${err.kind}` };
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: `nodeGraph: ${e instanceof Error ? e.message : String(e)}` };
  }
}
