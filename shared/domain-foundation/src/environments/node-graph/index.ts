/**
 * Node-Graph Domain Foundation — public boundary
 * ================================================
 * The "node_graph" environment: headless graph nodes structure (nodes with
 * typed input/output sockets, directed links, positions, a canvas-2d-board
 * based viewport) with the canonical clone → mutate → normalize → validate
 * → commit operation pipeline. Kind SEMANTICS (what a node computes) stay
 * with the host application's domain engine.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export * from "./types";
export * from "./model";
export * from "./operations";
export * from "./normalization";
export * from "./validation";
export * from "./serialization";
export * from "./error";
