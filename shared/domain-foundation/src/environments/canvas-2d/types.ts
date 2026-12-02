/**
 * Canvas-2D Board Domain Foundation — Type Model
 * =================================================
 *
 * Headless infinite-canvas ("board") state model. Ported from
 * `ui-components-clone/src/lib/components/board/board.ts` (the BoardItem /
 * options / view parts) and reshaped to follow AppShell's domain-foundation
 * conventions:
 *   - Stable, opaque identity (counter-issued string ids).
 *   - Operations are value-type discriminated unions applied via
 *     clone → mutate → normalize → validate → commit.
 *   - Outcomes carry inverse data for undo.
 *   - Whole-state validation + deterministic normalization.
 *   - NO DOM, canvas, pointer input, rendering, or windowing lives here.
 *
 * Deviations from the source component (deliberate, logical-model only):
 *   - Selection lives ONLY in `BoardState.selectedIds` — the source's cached
 *     `selected: boolean` flag on each item is dropped (single source of truth).
 *   - Items live in an array; z-order = array order (index 0 = bottom).
 *   - Optional min/max bounds become required fields defaulting to 0
 *     (0 / Infinity = no limit), so every item carries its full contract.
 *   - `latticeDisplay` and the visual-only option fields are rendering
 *     concerns and are NOT part of the domain state.
 *
 * Kept from the source verbatim (pure math, do not "fix"):
 *   - Center-based coordinates (x/y = shape center, not top-left).
 *   - Degree-based rotation.
 *   - Negative width/height = mirrored (flipped) item.
 *   - pivotX/pivotY relative (0–1) to the bounding box.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type ShapeType = "circle" | "rect" | "triangle";
export type GridMode = "dots" | "lines" | "none";

/**
 * One stop of a shape's GRADIENT fill: a position along the fill axis
 * (0–1, left → right of the bounding box) + a "#rrggbb" color. Gradients
 * are the multi-stop fill mode driven by the color-ramp editor; the solid
 * `color` field stays the base (and the color-animation channel).
 *
 * `id` is the stop's STABLE IDENTITY for the gradient gizmo / ramp sync
 * ("which stop did the user grab"). It is OPTIONAL by necessity: the board
 * normalization pass (which this module cannot reach into from every
 * consumer) rebuilds stop records position-by-position and does not carry
 * the id through — treat it as advisory/session-stable and resolve stops
 * by `findGradientStopIndexById` (exact id first, index-derived fallback
 * "gs{n}") rather than assuming it is always present.
 */
export interface ShapeGradientStop {
  /** Stable identity ("gs{n}") — see the interface doc above. */
  id?: string;
  position: number;
  color: string;
}

/** How a shape's fill is shaded: a flat `color`, a multi-stop `gradient`
 *  along a LINEAR axis, or a multi-stop `gradient` radiating from a center.
 *  Absent on the item DERIVES from the gradient data (see shapeShadingOf). */
export type ShadingType = "solid" | "linear" | "radial";

export type TransformMode = "global" | "local";
export type PivotPosition =
  | "center"
  | "top-left" | "top-center" | "top-right"
  | "middle-left" | "middle-right"
  | "bottom-left" | "bottom-center" | "bottom-right";
export type AlignType = "left" | "center-h" | "right" | "top" | "center-v" | "bottom";
export type DistributeType = "horizontal" | "vertical";
/** The JUSTIFY mechanism: arrange the selection as an evenly-spaced
 *  row / column spanning the selection's AABB (a layout justify — the
 *  perpendicular axis centers on the AABB's mid-line). */
export type JustifyType = "row" | "column";

/**
 * A shape on the board. Coordinates are in board space; (x, y) is the CENTER
 * of the shape (the source component's coordinate model). `width`/`height`
 * MAY be negative (mirrored/flipped item) or zero; `rotation` is in degrees.
 */
export interface ShapeItem {
  id: string;
  type: ShapeType;
  /** Center X in board coordinates (NOT top-left). */
  x: number;
  /** Center Y in board coordinates (NOT top-left). */
  y: number;
  /** May be negative (mirrored item) — the source allows flips. */
  width: number;
  /** May be negative (mirrored item). */
  height: number;
  /** Degrees. */
  rotation: number;
  /** CSS color. */
  color: string;
  /**
   * Optional GRADIENT fill (>= MIN_GRADIENT_STOPS stops). When present the
   * painter fills with the gradient and the solid `color` becomes the
   * (still animated) base. null/undefined = solid fill.
   */
  gradient?: ShapeGradientStop[] | null;
  /**
   * Fill shading model. Absent DERIVES: gradient with >= 2 stops →
   * "linear", else "solid" (see `shapeShadingOf`). Switching to "solid"
   * keeps the gradient data dormant (it returns when switching back).
   */
  shading?: ShadingType;
  /** Linear axis START in LOCAL normalized coords (x, y ∈ 0..1 across the
   *  item's width/height). Default `{ x: 0, y: 0.5 }` (left edge center). */
  gradientStart?: { x: number; y: number };
  /** Linear axis END. Default `{ x: 1, y: 0.5 }` (right edge center). */
  gradientEnd?: { x: number; y: number };
  /** Radial CENTER in LOCAL normalized coords. Default `{ x: 0.5, y: 0.5 }`. */
  gradientCenter?: { x: number; y: number };
  /** Radial RADIUS normalized to the bounding-box diagonal. Default 0.5. */
  gradientRadius?: number;
  /** Radial RADIUS-END handle in LOCAL normalized coords — the FREE
   *  Illustrator/Inkscape-style radius end point (drag it anywhere; the
   *  radius is the distance from the center, and the radius line follows
   *  the handle). Absent = the legacy fixed direction through the center
   *  (the local +x ray, painter's flipped frame); every free drag stores
   *  this point together with the derived `gradientRadius`. */
  gradientRadiusEnd?: { x: number; y: number };
  /** 0–1 relative to bounding box left; default 0.5. */
  pivotX: number;
  /** 0–1 relative to bounding box top; default 0.5. */
  pivotY: number;
  /** Minimum width. 0 = no limit. */
  minWidth: number;
  /** Minimum height. 0 = no limit. */
  minHeight: number;
  /** Maximum width. 0 or Infinity = no limit. */
  maxWidth: number;
  /** Maximum height. 0 or Infinity = no limit. */
  maxHeight: number;
}

/** Persisted view state (like flexGrow in docking — data, not structure). */
export interface BoardView {
  panX: number;
  panY: number;
  zoom: number;
}

/** Board-wide settings (the source's BoardOptions, minus render-only fields). */
export interface BoardSettings {
  gridMode: GridMode;
  /** >= MIN_GRID_SIZE. */
  gridSize: number;
  /** >= 1. */
  subGridDivisions: number;
  snapToGrid: boolean;
  snapToItems: boolean;
  transformMode: TransformMode;
  selectionPivot: PivotPosition;
  allowRotation: boolean;
  allowResize: boolean;
}

/**
 * The whole board domain state. `items` z-order = array order (index 0 =
 * bottom). Selection IS domain state here (align/distribute/resize ops need
 * it), but it is kept only in `selectedIds` — items carry no selected flag.
 */
export interface BoardState {
  items: ShapeItem[];
  selectedIds: string[];
  view: BoardView;
  settings: BoardSettings;
  /** Monotonic id counter, part of state (never reset by removals). */
  nextId: number;
}

// ─── Constants (ported from the source component) ────────────────────────────

/** Minimum allowed grid size (source: `Math.max(4, n)`). */
export const MIN_GRID_SIZE = 4;

/** Minimum allowed zoom (source: `clamp(zoom, 0.05, 10)`). */
export const MIN_ZOOM = 0.05;

/** Maximum allowed zoom (source: `clamp(zoom, 0.05, 10)`). */
export const MAX_ZOOM = 10;

/** Padding in board units around content when fitting (source: `60`). */
export const FIT_PADDING = 60;

/** Upper zoom cap when fitting (source: `Math.min(w/bw, h/bh, 5)`). */
export const FIT_ZOOM_CAP = 5;

/**
 * Programmatic resize floor used by gesture math
 * (source: `Math.max(2, item.width * sx)`). Not enforced by applyItemBounds,
 * which only applies per-item min/max bounds.
 */
export const MIN_ITEM_SIZE = 2;

/** Default shape color (source: `addItem` default `#D9FF66`). */
export const DEFAULT_SHAPE_COLOR = "#D9FF66";

/** A gradient fill needs at least this many stops (fewer normalize to null). */
export const MIN_GRADIENT_STOPS = 2;

/** Upper bound on gradient stops per shape (defensive import cap). */
export const MAX_GRADIENT_STOPS = 16;

/** The item's gradient, or null when the item is a solid fill (normalizes
 * undefined/empty/too-few stops away). */
export function shapeGradientOf(item: ShapeItem): ShapeGradientStop[] | null {
  if (!item.gradient || item.gradient.length < MIN_GRADIENT_STOPS) return null;
  return item.gradient;
}

/** The item's effective shading model: the explicit `shading` when present,
 *  else derived — a gradient with >= 2 stops reads as "linear", everything
 *  else as "solid". */
export function shapeShadingOf(item: ShapeItem): ShadingType {
  if (item.shading != null) return item.shading;
  return item.gradient && item.gradient.length >= MIN_GRADIENT_STOPS ? "linear" : "solid";
}

// ─── Gradient geometry defaults + stop identities ───────────────────────────

/** Default linear axis start (left edge center) in local normalized coords. */
export const DEFAULT_GRADIENT_AXIS_START: { x: number; y: number } = { x: 0, y: 0.5 };
/** Default linear axis end (right edge center) in local normalized coords. */
export const DEFAULT_GRADIENT_AXIS_END: { x: number; y: number } = { x: 1, y: 0.5 };
/** Default radial center in local normalized coords. */
export const DEFAULT_GRADIENT_CENTER: { x: number; y: number } = { x: 0.5, y: 0.5 };
/** Default radial radius, normalized to the bounding-box diagonal. */
export const DEFAULT_GRADIENT_RADIUS = 0.5;

/** Session-stable gradient-stop id generator ("gs{n}", monotonic — never
 *  reissued within a session). */
let gradientStopIdCounter = 0;
export function newGradientStopId(): string {
  gradientStopIdCounter += 1;
  return `gs${gradientStopIdCounter}`;
}

/** The stop's resolvable key: its explicit id, else the index-derived
 *  fallback "gs{n}" (the same key the legacy document format assigns). */
export function gradientStopKeyOf(stop: ShapeGradientStop, index: number): string {
  return stop.id ?? `gs${index}`;
}

/** Resolve a stop id (or index-derived fallback key "gs{n}") to an index in
 *  the sorted stops array. Exact id match wins; then a "gs{n}" key maps n
 *  to the index when in range. -1 when unresolvable. */
export function findGradientStopIndexById(stops: ShapeGradientStop[], stopId: string): number {
  for (let i = 0; i < stops.length; i++) {
    if (stops[i].id === stopId) return i;
  }
  const m = /^gs(\d+)$/.exec(stopId);
  if (m) {
    const i = Number(m[1]);
    if (Number.isInteger(i) && i >= 0 && i < stops.length) return i;
  }
  return -1;
}

// ─── Gradient POINT local positions (the Local Position group's x/y) ────────

/** The radial radius-end handle's LOCAL normalized position: the stored FREE
 *  handle when the shape carries one; the legacy fixed direction (the local
 *  +x ray through the center at the radius distance — the radius normalized
 *  to the bounding-box diagonal, converted into x fractions of the width)
 *  otherwise. Mirrors the board gizmo's radial geometry exactly. */
export function gradientRadiusEndOf(item: ShapeItem): { x: number; y: number } {
  if (item.gradientRadiusEnd != null) return { ...item.gradientRadiusEnd };
  const c = item.gradientCenter ?? DEFAULT_GRADIENT_CENTER;
  const r = item.gradientRadius ?? DEFAULT_GRADIENT_RADIUS;
  const w = Math.abs(item.width) || 1;
  return { x: c.x + (r * Math.hypot(Math.abs(item.width), Math.abs(item.height))) / w, y: c.y };
}

/** The gradient line's LOCAL normalized endpoints — (start, end) for a
 *  linear shading, (center, radiusEnd) for a radial one. A gradient point's
 *  local position rides this line (lerp at its 0..1 position). */
export function gradientAxisOf(item: ShapeItem): { a: { x: number; y: number }; b: { x: number; y: number } } {
  if (shapeShadingOf(item) === "radial") {
    const a = item.gradientCenter ?? DEFAULT_GRADIENT_CENTER;
    return { a: { ...a }, b: gradientRadiusEndOf(item) };
  }
  const a = item.gradientStart ?? DEFAULT_GRADIENT_AXIS_START;
  const b = item.gradientEnd ?? DEFAULT_GRADIENT_AXIS_END;
  return { a: { ...a }, b: { ...b } };
}

/** One gradient STOP's LOCAL position — the point the board gizmo renders:
 *  the lerp of the axis endpoints at the stop's 0..1 position (linear: the
 *  axis line; radial: the center→radius-end line). This is the Local
 *  Position group's (x, y) the track editor and object-properties dock
 *  show for the gradient point. */
export function gradientStopLocalPositionAt(
  axis: { a: { x: number; y: number }; b: { x: number; y: number } },
  t: number,
): { x: number; y: number } {
  return { x: axis.a.x + (axis.b.x - axis.a.x) * t, y: axis.a.y + (axis.b.y - axis.a.y) * t };
}

/** The inverse of {@link gradientStopLocalPositionAt}: project a LOCAL
 *  normalized point onto the axis and return the 0..1 stop position (the
 *  parameter of the closest point on the line, UNCLAMPED — callers clamp
 *  to taste). Degenerate axes return 0. */
export function gradientAxisParameterAt(
  axis: { a: { x: number; y: number }; b: { x: number; y: number } },
  p: { x: number; y: number },
): number {
  const dx = axis.b.x - axis.a.x;
  const dy = axis.b.y - axis.a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return 0;
  return ((p.x - axis.a.x) * dx + (p.y - axis.a.y) * dy) / len2;
}

/** Default board settings — mirrors the source component's DEFAULTS. */
export const DEFAULT_BOARD_SETTINGS: BoardSettings = {
  gridMode: "dots",
  gridSize: 40,
  subGridDivisions: 4,
  snapToGrid: false,
  snapToItems: false,
  transformMode: "global",
  selectionPivot: "center",
  allowRotation: true,
  allowResize: true,
};
