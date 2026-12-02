/**
 * Color Domain Foundation — public boundary
 * ============================================
 * The "color" environment: (1) pure COLOR MATH (hex ⇄ rgb ⇄ hsl ⇄ hsv,
 * the 0xRRGGBB keyframe encoding + RGB-space channel lerp for animating
 * colors) and (2) the SWATCH / PALETTE processed-object model (renameable
 * palettes bound to docking panels as picker tabs; swatches with icon
 * markers; the no-duplicate rule as an operation semantic) with the
 * canonical clone → mutate → normalize → validate → commit pipeline.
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
