/**
 * Docking Domain Foundation — public boundary.
 * Mirrors AppShell `src/domain_foundation/environments/docking/mod.rs`.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export * from "./types";
export * from "./model";
export * from "./operations";
export * from "./validation";
export * from "./normalization";
export * from "./error";
export * from "./serialization";
