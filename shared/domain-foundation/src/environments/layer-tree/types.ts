/**
 * Layer-Tree Domain Foundation — Type Model
 * ===========================================
 *
 * Headless layer-stack state model (the "layers" environment). Ported from
 * the LayerStudio Pro layers-panel reference (`upload/Layers.html`, the
 * panel/list/script parts — the raster canvas board was deliberately NOT
 * ported; boards live in the canvas-2d environment) and reshaped to follow
 * the domain-foundation conventions:
 *   - Stable, opaque identity (counter-issued "ly{n}" / "gr{n}" ids).
 *   - The tree is stored as ONE flat array with parentId links (template
 *     `Layer.parentId`); display order = array order (index 0 = TOP of the
 *     layer stack), and normalization keeps every child block contiguous
 *     after its parent (docs/02 §4.2 parenting relation).
 *   - Operations are value-type discriminated unions applied through
 *     applyLayerTreeOperation (clone → mutate → normalize → validate).
 *   - Outcomes carry the full previous state for undo.
 *   - NO DOM, no thumbnails, no rendering here.
 *
 * FOUNDATION SCOPE (deliberate — docs/01 §2 "important distinction"): only
 * the structural essentials of a layer stack — creating, removing,
 * reordering (incl. re-parenting), grouping/ungrouping, renaming and group
 * collapse. Application-flavored attributes (visibility, locking, opacity,
 * blend mode, labels, color tags, thumbnails, …) belong to the app's own
 * domain engine keyed by node id; filtering is a general foundation
 * utility (`utilities/filtering.ts`), not part of this environment.
 *
 * Deviations from the source template (deliberate):
 *   - Kinds are only "layer" | "group" (the template's raster/vector/
 *     typography/3d types are app content, not tree structure).
 *   - Selection lives ONLY in `LayerTreeState.selectedIds` (single source of
 *     truth); nodes carry no selected flags.
 *   - `expanded` is group-only state (like docking `SetCollapsed`).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type LayerNodeKind = "layer" | "group";

/**
 * One node of the layer tree. A layer is always a LEAF (validation rejects
 * children under kind "layer"); groups may nest.
 */
export interface LayerNode {
  /** Stable opaque id, e.g. "ly3" / "gr1". */
  id: string;
  kind: LayerNodeKind;
  name: string;
  /** Owning group id, or null for a stack root. */
  parentId: string | null;
  /** Group collapse state (groups only; layers normalize to true). */
  expanded: boolean;
}

/**
 * The whole layer-tree domain state. `nodes` is the canonical order:
 * index 0 renders at the TOP of the stack (the source template unshifts new
 * layers and draws the composite in reverse). Child blocks are contiguous
 * after their parent — normalization re-flattens to that layout.
 */
export interface LayerTreeState {
  nodes: LayerNode[];
  /** Selection is domain state here (grouping consumes it), like BoardState. */
  selectedIds: string[];
  /** The active (last-clicked) selected node, or null. */
  activeId: string | null;
  /** Monotonic id counter, part of state (never reset by removals). */
  nextId: number;
}

/** Maximum group-nesting depth (validation guard). */
export const MAX_LAYER_TREE_DEPTH = 16;

/** Maximum node name length (validation guard). */
export const MAX_LAYER_NAME_LENGTH = 200;
