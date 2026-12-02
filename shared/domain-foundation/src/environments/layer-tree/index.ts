/**
 * Layer-Tree Domain Foundation — module boundary
 * =================================================
 * Public surface of the layer-tree environment (the structural layer stack:
 * creating / removing / reordering / grouping), following the same barrel
 * shape as the docking / animation-track / canvas-2d environments.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export * from "./types";
export * from "./model";
export * from "./operations";
export * from "./normalization";
export * from "./validation";
export * from "./error";
export * from "./serialization";
