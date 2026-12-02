/**
 * Geo Domain Foundation — public boundary
 * =============================================
 * The "geo" environment: the generated static WORLD REGION TREE
 * (Continent → Country → Province — ids matching the SVG world map so
 * the orb can highlight paths, with lazy traversal indexes) plus the
 * mutable geo state — the three-level drill SELECTION (WorldMapContext
 * step semantics) and the pinned LOCATIONS — with the canonical clone →
 * mutate → normalize → validate → commit pipeline.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export * from "./types";
export * from "./world-regions";
export * from "./model";
export * from "./operations";
export * from "./normalization";
export * from "./validation";
export * from "./serialization";
export * from "./error";
