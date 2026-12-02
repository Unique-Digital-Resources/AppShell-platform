/**
 * Vector-Graphics Domain Foundation — module boundary
 * ======================================================
 * Public surface of the vector-graphics environment (the 2D effect stack:
 * ordered per-shape effects, pure evaluation math, baked outlines),
 * following the same barrel shape as the sibling environments.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export * from "./types";
export * from "./error";
export * from "./model";
export * from "./operations";
export * from "./evaluation";
export * from "./normalization";
export * from "./validation";
export * from "./serialization";
