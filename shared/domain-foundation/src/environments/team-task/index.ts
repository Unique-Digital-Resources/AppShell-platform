/**
 * Team-Task Domain Foundation — public boundary
 * ===================================================
 * The "team-task" environment: the headless PRODUCT-TASK & TEAMS
 * MANAGEMENT model — team users (avatars with role badges), task phases
 * (gantt bands) and tasks (kanban priority lanes, phase + order, period
 * days on the shared epoch-day axis, assignees, colors) — with the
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
