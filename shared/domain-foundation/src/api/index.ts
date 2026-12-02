/**
 * Domain Foundation — Foundation API block boundary
 * ================================================
 * The API layer over the reusable domain environments: each facade owns one
 * environment's authoritative state and exposes it as a self-contained,
 * ready-to-use base with high-level customization, serialization, undo/redo,
 * a change stream and a manifest. This barrel is the package's public API
 * surface (re-exported from the domain-foundation root).
 *
 * Available facades: the canvas-2d BOARD foundation and the NODE-GRAPH
 * foundation; the same pattern extends to every other environment.
 *
 * Architecture position: shared/domain-foundation/src/api (the API layer
 * over the environments — reusable, headless).
 * Spec: docs/02-formal-architecture-specification.md §4.2; the Applications
 * API page on the website's Documentation page.
 */

export {
  createBoardFoundation,
  type BoardFoundationApi,
  type AddShapeInput,
  type ShapePatch,
} from "./board-foundation";
export {
  createNodeGraphFoundation,
  type NodeGraphFoundationApi,
  type AddNodeInput,
} from "./node-graph-foundation";
export {
  FoundationChangeStream,
  type FoundationApi,
  type FoundationApplyResult,
  type FoundationManifest,
  type FoundationMethodDoc,
  type FoundationOperationDoc,
} from "./foundation-api";
