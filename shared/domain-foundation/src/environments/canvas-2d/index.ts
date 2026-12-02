/**
 * Canvas-2D Board Domain Foundation — public boundary.
 * Mirrors the docking environment's index.ts barrel.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export * from "./types";
export * from "./model";
export * from "./geometry";
export * from "./operations";
export * from "./normalization";
export * from "./validation";
export * from "./error";
export * from "./serialization";
