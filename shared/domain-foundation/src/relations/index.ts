/**
 * Domain Foundation — Relations (public boundary)
 * ================================================
 * Generic relation primitives over flat node arrays, shared by every
 * tree-shaped domain (layer trees, node graphs, outlines, scene graphs…):
 *
 *   - ./parenting  — the ORDERED parenting relation (sibling order is domain
 *     data; canonical contiguous DFS layout; the layers editor consumes it).
 *   - ./scene-tree — the UNORDERED scene-tree relation (sibling order is NOT
 *     domain data; deterministic iteration derives from sort keys; no layout
 *     pass; order-insensitive equality; the 3D scene outliner consumes it).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export * from "./parenting";
export * from "./scene-tree";
