/**
 * Table-Grid Domain Foundation — public boundary
 * =====================================================
 * The "table-grid" environment: the headless TABLE EDITOR model —
 * renameable + resizable columns, labeled rows and string cells kept
 * length-aligned — with the canonical clone → mutate → normalize →
 * validate → commit pipeline.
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
