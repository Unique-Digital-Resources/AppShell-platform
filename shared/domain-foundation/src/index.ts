/**
 * Domain Foundation — public boundary
 * ====================================
 * Reusable, headless domain structures shared by applications. Each domain
 * environment lives as a sibling folder under `./environments/`:
 *
 *   - docking (present) — headless docking-layout tree model, operations,
 *     validation, normalization, and serialization.
 *   - animation-track (present) — headless timeline model (tracks, clips,
 *     keyframes, playback state) for the animation track editor.
 *   - canvas-2d (present) — headless 2D board model (shapes, selection,
 *     view, lattice geometry) for the board component.
 *   - layer-tree (present) — headless layer-stack model (nodes + groups,
 *     flat-array parenting, top-first canonical order) with only the
 *     structural essentials: creating / removing / reordering / grouping /
 *     renaming / collapse.
 *   - audio (present) — headless AUDIO processed-object model (media data,
 *     display peaks, audible parameters: volume + the pitch filter) that
 *     pairs with the animation-track environment (a linked clip track
 *     places the object in time and may carry its per-property keyframes).
 *   - node_graph (present) — headless graph-nodes model (nodes with typed
 *     input/output sockets, directed links, positions) whose viewport
 *     REUSES the canvas-2d board view/settings (the graph is an infinite
 *     pannable/zoomable canvas like the board; the reusable node-graph UI
 *     component mounts the board UI component as its wrapper parent).
 *   - color (present) — headless DIGITAL COLORS foundation: pure color
 *     math (hex ⇄ rgb ⇄ hsl ⇄ hsv, the 0xRRGGBB timeline-keyframe
 *     encoding + RGB-space lerp) and the swatch/palette model (renameable
 *     palettes bound to docking panels as picker tabs; the no-duplicate
 *     rule as an operation semantic).
 *   - team-task (present) — headless PRODUCT-TASK & TEAMS MANAGEMENT
 *     model: team users (avatars with role badges), task phases (gantt
 *     bands) and tasks (kanban priority lanes, phase + order, period
 *     days, assignees, colors) for the kanban / gantt / calendar views.
 *   - table-grid (present) — headless TABLE EDITOR model: renameable +
 *     resizable columns, labeled rows and string cells kept length-
 *     aligned, for the spreadsheet component.
 *   - geo (present) — headless GIS model: the generated WORLD REGION
 *     TREE (Continent → Country → Province, ids matching the SVG world
 *     map) plus the three-level drill selection and the pinned team
 *     locations, for the world-map orb / cascading lists.
 *   - world-3d (present) — headless 3D WORLD model: scene objects on the
 *     UNORDERED scene-tree relation (parenting without sibling order —
 *     unlike the layers editor's ordered stack), TRS transforms + the 3D
 *     calculations (Euler-XYZ matrices, hierarchical world matrices,
 *     world AABBs, framing, ray intersections), the turntable camera
 *     state, and the ORDERED MODIFIER STACK (the Blender-style array
 *     effect + its evaluation engine), for the three.js 3D viewport
 *     component.
 *   - vector-graphics (present) — headless VECTOR-GRAPHICS effects model:
 *     the ORDERED per-shape effect stack (array + fisheye distortion) with
 *     pure evaluation math (outline sampling, instance transforms, the
 *     spherical fisheye mapping) and frozen baked outlines (the flattened
 *     effect result), for the shapes board's non-destructive effects.
 *   - future: text_editor
 *     (docs/02-formal-architecture-specification.md §4.2).
 *
 * Two cross-environment module groups live alongside the environments
 * (siblings of `./environments/`):
 *
 *   - relations (present) — generic relation primitives over flat node
 *     arrays, reusable by any tree-shaped domain; currently the ORDERED
 *     parenting relation (children, roots, subtrees, ancestry, depth,
 *     adoption legality, validation, normalization, DFS layout — the
 *     layers editor consumes it) and the UNORDERED scene-tree relation
 *     (sort-key-derived display order, no layout pass, order-insensitive
 *     equality — the 3D scene outliner consumes it).
 *   - utilities (present) — general-purpose helpers; currently the
 *     named-slot FilterSet (AND-combined active filters over item lists).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export * from "./environments/docking";
export * from "./environments/animation-track";
export * from "./environments/canvas-2d";
export * from "./environments/layer-tree";
export * from "./environments/audio";
export * from "./environments/node-graph";
export * from "./environments/color";
export * from "./environments/team-task";
export * from "./environments/table-grid";
export * from "./environments/geo";
export * from "./environments/world-3d";
export * from "./environments/vector-graphics";
export * from "./relations";
export * from "./utilities";
export * from "./observability";
export * from "./api";

// Name clash resolution: the docking environment exports a DockNode-specific
// `childrenOf` (the historical barrel binding, whitelisted for reusable-ui in
// AGENT/CONVENTIONS.md §1) and the generic parenting relation exports a
// flat-array `childrenOf`. Two bare star exports would make the name
// ambiguous (tsc error TS2308), so the ambiguity is resolved explicitly:
// docking keeps the barrel name, and the parenting version is re-exported
// under an alias. Its original name remains available via deep imports of
// `./relations` (and inside the package).
export { childrenOf } from "./environments/docking";
export { childrenOf as childrenOfParenting } from "./relations";
