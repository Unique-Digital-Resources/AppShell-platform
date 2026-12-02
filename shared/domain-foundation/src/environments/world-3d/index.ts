/**
 * World-3D Domain Foundation — module boundary
 * ==============================================
 * Public surface of the world-3d environment (the 3D world: unordered scene
 * tree, transforms, bounds math, turntable camera), following the same
 * barrel shape as the layer-tree / docking / canvas-2d environments.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export * from "./types";
export * from "./math3d";
export * from "./model";
export * from "./modifiers";
export * from "./operations";
export * from "./normalization";
export * from "./validation";
export * from "./error";
export * from "./serialization";
