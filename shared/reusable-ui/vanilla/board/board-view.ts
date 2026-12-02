/**
 * Reusable UI (vanilla) — Canvas-2D Board view
 * =============================================
 * Port of the reference `Board` component (vanilla TS class,
 * ui-components-clone/src/lib/components/board/board.ts) as a factory-function
 * component in the docking house style (closures, not a class). Mounts a
 * `.board-root` wrapper with a single `canvas.board-canvas` (role
 * "application", focusable) plus an optional `.board-minimap` navigation
 * inset (bottom-right, app-driven visibility — see `BoardMountOptions`) into
 * `host` and returns a dispose function that cancels the pending render
 * frame, disconnects the resize observer, tears down every listener and drag
 * session, and clears the host.
 *
 * Rendering and gesture math are 1:1 with the source EXCEPT the state
 * architecture — the source owned its data; this component is CONTEXT-DRIVEN
 * (`BoardViewContext`):
 *   - all reads come from `ctx.getState()` (fresh clone per render);
 *   - completed gestures commit exactly ONE operation through `ctx.execute`
 *     (item drag → MoveShapes, rotate/resize → TransformShapes, keyboard
 *     nudge/delete → MoveShapes/RemoveShapes) — undoable;
 *   - pan / zoom / selection / settings changes are transient and flow
 *     through `ctx.mutate` (NO history entries), like the source where
 *     setGridMode/zoom/selection never emitted undoable commits.
 *
 * Gesture discipline (track-editor house rule): while a drag / rotate /
 * resize / rubber-band gesture is active, the live preview lives in
 * view-local gesture state (snapshot Maps, like the source's startItems /
 * dragOffsets) and the DOMAIN STATE IS NEVER TOUCHED. On mouseup the final
 * result commits as one operation; a gesture that ends for any other reason
 * (lost pointer / blur / cancel) is DISCARDED and the board redraws from
 * state. Pan and wheel commit transient view mutations continuously.
 *
 * All mouse gestures run through `trackMouseDrag` — never raw document
 * listeners — replacing the source's pointer events + setPointerCapture.
 *
 * Theme: every visual token is a theme-registry editor token — background
 * and the accent (selection strokes, lattices, handles, pivot marker, focus
 * ring) come from the per-theme `--board-bg` / `--board-accent` values, the
 * grid from `--board-grid` (sub-levels derived via alpha) and the global
 * lattice from `--board-lattice`; the source's literals (#15151a / #D9FF66 /
 * #B9A0FF) remain as fallbacks. Resolved per render (canvas colors cannot
 * consume var() directly).
 *
 * `latticeDisplay` ("local" | "global" | "both" | "none") is a rendering
 * concern the domain state deliberately does not carry — it lives here as a
 * view-local option (source default "local").
 *
 * Architecture position: shared/reusable-ui/vanilla/board (reusable
 * presentation, framework-free). Ported from the reference component
 * `src/lib/components/board/board.ts` (canvas output 1:1).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/board.css";
import {
  applyItemBounds,
  decodeHexColor,
  DEFAULT_GRADIENT_AXIS_END,
  DEFAULT_GRADIENT_AXIS_START,
  DEFAULT_GRADIENT_CENTER,
  DEFAULT_GRADIENT_RADIUS,
  encodeHexColor,
  FIT_PADDING,
  FIT_ZOOM_CAP,
  getGlobalLattice,
  getLatticePivot,
  getLocalLattice,
  getSelectionAABB,
  gradientStopKeyOf,
  lerpEncodedColors,
  MAX_GRADIENT_STOPS,
  MAX_ZOOM,
  MIN_ZOOM,
  newGradientStopId,
  rotatePointAround,
  shapeShadingOf,
  snapCandidates,
  snapPositionToGrid,
  type BoardState,
  type Lattice,
  type PivotPosition,
  type Point,
  type ShapeGradientStop,
  type ShapeItem,
  type ShapeType,
} from "@shared/domain-foundation";
import type { BoardMountOptions, BoardViewContext } from "./context";
import { applyStyles, el, trackMouseDrag, type MouseDragSession } from "../docking/dom";
import { openPopupMenu, type PopupMenuEntry } from "../shell/popup-menu";

// --------------------------------------------------------------------------
// Constants (ported verbatim from the source component)
// --------------------------------------------------------------------------

/** Visual constants expressed in screen pixels. Converted to board units via
 *  /zoom so handles stay a constant on-screen size regardless of zoom. */
const ROTATE_HANDLE_OFFSET_PX = 24;
const HANDLE_SIZE_PX = 8;
const ROTATE_HANDLE_RADIUS_PX = 5;
const HANDLE_HIT_RADIUS_PX = 12;
const PIVOT_CROSSHAIR_RADIUS_PX = 6;

/** Minimap overlay constants (CSS px; the inset box's sizing lives in
 *  board.css — these only drive the fit math + padding). */
/** Content padding around the items' AABB inside the minimap (world units). */
const MINIMAP_PAD = 24;

/** Gradient gizmo visual constants (screen px, /zoom like the handles
 *  above — constant on-screen size regardless of zoom). */
const GRADIENT_STOP_RADIUS_PX = 5;
const GRADIENT_ENDPOINT_RADIUS_PX = 7;
/** Gradient gizmo hit constants (screen px — all >= 8 CSS px effective). */
const GRADIENT_STOP_HIT_PX = 10;
const GRADIENT_ENDPOINT_HIT_PX = 11;
const GRADIENT_LINE_HIT_PX = 6;

type HandleName = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

const HANDLE_NAMES: HandleName[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

const HANDLE_CURSORS: Record<HandleName, string> = {
  nw: "nwse-resize", se: "nwse-resize",
  ne: "nesw-resize", sw: "nesw-resize",
  n: "ns-resize", s: "ns-resize",
  e: "ew-resize", w: "ew-resize",
};

/** Selection-lattice rendering mode (source LatticeDisplay; default "local"). */
type LatticeDisplay = "local" | "global" | "both" | "none";

/** (pivotX, pivotY) fractions for the 9 named selection pivot positions. */
const PIVOT_MAP: Record<PivotPosition, Point> = {
  center: { x: 0.5, y: 0.5 },
  "top-left": { x: 0, y: 0 },
  "top-center": { x: 0.5, y: 0 },
  "top-right": { x: 1, y: 0 },
  "middle-left": { x: 0, y: 0.5 },
  "middle-right": { x: 1, y: 0.5 },
  "bottom-left": { x: 0, y: 1 },
  "bottom-center": { x: 0.5, y: 1 },
  "bottom-right": { x: 1, y: 1 },
};

/** Shape palette for `addShapeAtCenter` (source playground SHAPE_COLORS). */
const SHAPE_COLORS = ["#D9FF66", "#B9A0FF", "#FF858B", "#8FE3A5", "#FFD36B"];
/** Shape size for `addShapeAtCenter` (source playground DEFAULT_SHAPE_SIZE). */
const DEFAULT_SHAPE_SIZE = 90;

/** Theme fallbacks (the source component's literals). */
const BACKGROUND_FALLBACK = "#15151a";
const ACCENT_FALLBACK = "#D9FF66";
/** Global-lattice fallback — themed via `--board-lattice` per theme. */
const PURPLE = "#B9A0FF";
/** Grid-color fallback — themed via `--board-grid` per theme. */
const GRID_FALLBACK = "#5a5a6e";
/** Sub-grid token fallback (matches docking.css's :root default). */
const SUB_GRID_FALLBACK = "#2b2b3a";

const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

const samePoint = (a: { x: number; y: number }, b: { x: number; y: number }): boolean =>
  a.x === b.x && a.y === b.y;

/** Re-color a (hex) CSS color with an alpha channel for canvas use. Values
 *  that are not `#rgb`/`#rrggbb` are returned unchanged (used as-is). */
function withAlpha(color: string, alpha: number): string {
  const hex = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  if (/^#[0-9a-fA-F]{3}$/.test(hex)) {
    const r = parseInt(hex[1] + hex[1], 16);
    const g = parseInt(hex[2] + hex[2], 16);
    const b = parseInt(hex[3] + hex[3], 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  return color;
}

// --------------------------------------------------------------------------
// Gesture state (view-local; the domain state is never touched mid-gesture)
// --------------------------------------------------------------------------

/** What part of the gradient gizmo a pointer hit (board-space hit test). */
type GradientHit =
  | { kind: "start" | "end" | "center" | "radius"; itemId: string }
  | { kind: "stop"; itemId: string; stopKey: string; stopIndex: number }
  | { kind: "line"; itemId: string; position: number };

/** View-local gradient preview state (one entry per gizmo item, only while
 *  a gradient gesture is active): the full effective gradient — stops +
 *  axis/center/radius geometry — consulted by renderItem AND the gizmo
 *  renderer. Never touches the domain state mid-gesture. `radiusEnd` is
 *  the FREE radial radius-end handle position (local normalized coords;
 *  null while the shape carries none — the legacy fixed-direction ray). */
interface LiveGradient {
  stops: ShapeGradientStop[];
  start: { x: number; y: number };
  end: { x: number; y: number };
  center: { x: number; y: number };
  radius: number;
  radiusEnd: { x: number; y: number } | null;
}

/** A gradient stop as renderItem paints it: the domain's stop shape, plus
 *  the OPTIONAL animated alpha (0–1) the app-driven ANIMATED gradient
 *  carries (the shared contract's BoardItemRenderProps stays untouched —
 *  the application's render-props type extends with the optional
 *  `gradient` field; see {@link AnimGradientRenderProps}). */
type RenderGradientStop = { position: number; color: string; alpha?: number };

/** The app-driven ANIMATED gradient riding the item render props (a
 *  structural read — the app's render-props type extends the shared
 *  BoardItemRenderProps with this optional field; authored stops apply
 *  wherever it is absent). */
interface AnimGradientRenderProps {
  gradient?: RenderGradientStop[];
}

interface Gesture {
  mode: "pan" | "drag" | "select" | "rotate" | "resize" | "gradient-axis" | "gradient-stop";
  /** pan: previous pointer position for deltas. */
  lastX: number;
  lastY: number;
  /** drag: pointer-to-center offsets per selected id + live centers. */
  dragOffsets?: Map<string, { dx: number; dy: number }>;
  liveCenters?: Map<string, Point>;
  /** rubber-band: board-space band + evolving preview selection. */
  rubberBand?: { x0: number; y0: number; x1: number; y1: number };
  previewSelection?: Set<string>;
  /** rotate / resize: snapshot of the selected items at gesture start. */
  startItems?: Map<string, ShapeItem>;
  /** rotate / resize: live full transforms per id. */
  liveItems?: Map<string, ShapeItem>;
  /** rotate / resize: pointer board position at gesture start. */
  startBoardX?: number;
  startBoardY?: number;
  /** rotate: initial angle (deg) from pivot to start pointer. */
  startRotation?: number;
  /** resize: which handle is being dragged. */
  resizeHandle?: HandleName;
  /** rotate / resize: pivot + selection lattice at gesture start. */
  startSelectionPivot?: Point;
  startSelectionLattice?: Lattice;
  /** gradient gestures: the gizmo item's id + which part is dragged. */
  gradientItemId?: string;
  gradientPart?: "start" | "end" | "center" | "radius";
  /** gradient-stop: the dragged stop's tracking id (stable across re-sort). */
  gradientStopKey?: string;
  /** gradient-stop: the dragged stop's index (kept in sync with re-sorts). */
  gradientStopIndex?: number;
  /** gradient-stop: the gesture CREATED this stop (add-on-line click) — the
   *  mouseup commit persists it even without movement. */
  gradientAddedStopId?: string;
  /** gradient gestures: geometry snapshot (center/size/rotation) at start. */
  gradientStartItem?: ShapeItem;
}

/** Imperative actions exposed to the embedding application via `onReady`. */
export interface BoardViewActions {
  /** Add a 90×90 shape at the view center (canvas px → board coords) plus a
   *  random ±70 offset, then select it (source playground behavior). */
  addShapeAtCenter(type: ShapeType): void;
  /** Remove every selected shape (one RemoveShapes operation). */
  deleteSelected(): void;
  /** Fit the view to all items (identity view when the board is empty). */
  zoomToFit(): void;
  /** Fit the view to the selection (falls back to zoomToFit when empty). */
  zoomToFitSelection(): void;
  /** Zoom IN one step around the canvas center (clamped to the zoom range). */
  zoomIn(): void;
  /** Zoom OUT one step around the canvas center (clamped to the zoom range). */
  zoomOut(): void;
  /** Set the zoom to a PERCENT (10–800) keeping the canvas center fixed. */
  setZoomPercent(percent: number): void;
  /** Reset to 100% zoom with the content bounds centered (origin when
   *  empty) — the "1:1" view. */
  resetView(): void;
  /** The live canvas viewport size in CSS px (fit/center math needs it). */
  viewportSize(): { width: number; height: number };
  /** Clear the selection (transient). */
  clearSelection(): void;
}

// --------------------------------------------------------------------------
// Component
// --------------------------------------------------------------------------

/**
 * Mount the infinite-canvas board into `host` (a docking panel body or any
 * block container). `opts` carries app-driven view options (the minimap
 * visibility) resolved per render — see `BoardMountOptions`. Returns a
 * dispose function that cancels the pending render frame, disconnects the
 * resize observer, ends any active drag session, unsubscribes the view
 * context, clears the host and reports `onReady(null)`.
 */
export function mountBoard(
  ctx: BoardViewContext,
  host: HTMLElement,
  onReady?: (actions: BoardViewActions | null) => void,
  opts?: BoardMountOptions,
): () => void {
  // ---- lifecycle ----
  let destroyed = false;
  let renderScheduled = false;
  let rafId: number | null = null;
  let resizeObserver: ResizeObserver | null = null;
  /** Active trackMouseDrag session (cancelled on dispose). */
  let dragSession: MouseDragSession | null = null;

  // ---- view-local input state ----
  /** True once the current gesture actually moved — distinguishes a drag
   *  commit from a selection click. */
  let dragMoved = false;
  let gesture: Gesture | null = null;
  let spaceDown = false;
  /** Last known pointer position (client space) — hover restore on gesture end. */
  let lastMouse = { x: 0, y: 0 };

  /** Gradient gizmo live preview (view-local; populated only while a
   *  gradient gesture is active, cleared on gesture end after the commit). */
  const liveGradient = new Map<string, LiveGradient>();

  /** SHIFT-SNAP guides (view-local; board coordinates): while a move/resize
   *  gesture runs with SHIFT held, the dragged edges snap in relation to the
   *  OTHER items' edges/centers and these guide lines (the gizmos reflecting
   *  the active snap) render across the canvas. Cleared on gesture end or
   *  when SHIFT is released mid-gesture. */
  let snapGuides: { xLines: number[]; yLines: number[] } | null = null;

  // ---- view-local rendering concerns (NOT domain state) ----
  // Lattice-display mode is a rendering option the domain state deliberately
  // does not carry (source default "local"). Held in an object so the full
  // option union stays visible to the type checker (a bare const initialized
  // with a literal would narrow to "local" and flag the other modes).
  const viewOptions: { latticeDisplay: LatticeDisplay } = {
    latticeDisplay: "local",
  };

  // ---- DOM (the wrapper is ours; the host's own classes are never touched) ----
  const wrapper = el("div", { class: "board-root" });
  const canvas = el("canvas", {
    class: "board-canvas",
    role: "application",
    "aria-label": "Board. Click to select, drag to move. Space+drag or middle-click to pan. Scroll to zoom.",
    tabindex: "0",
  });
  // CSS-percentage sizing (not fixed px styles): a canvas with a fixed pixel
  // style.width/height contributes that intrinsic size to the docking
  // panel's flex-basis and breaks splitter resizing. The canvas always fills
  // the wrapper; only the BACKING STORE (canvas.width/height) is re-measured.
  applyStyles(canvas, { width: "100%", height: "100%" });
  wrapper.appendChild(canvas);
  host.replaceChildren(wrapper);
  const g = canvas.getContext("2d");
  if (!g) {
    throw new Error("board-view: 2D canvas context unavailable");
  }

  // ---- the MINIMAP overlay (bottom-right navigation inset; the visibility
  // is app-driven through opts.minimapVisible, resolved per render) ----
  const minimapEl = el("div", {
    class: "board-minimap",
    title: "Minimap — drag to navigate",
    "aria-label": "Board minimap",
  });
  const mmCanvas = el("canvas", { class: "board-minimap-canvas" });
  // same CSS-percentage sizing rule as the main canvas (no intrinsic size
  // into the docking panel — the element's CSS box fixes the 148×110)
  applyStyles(mmCanvas, { width: "100%", height: "100%" });
  minimapEl.appendChild(mmCanvas);
  wrapper.appendChild(minimapEl);
  const mmG = mmCanvas.getContext("2d");

  // --------------------------------------------------------------------
  // Small read/compute helpers
  // --------------------------------------------------------------------

  /** Resolve a theme CSS variable on the wrapper to a literal color for
   *  canvas use (canvas cannot consume var()); falls back to the source's
   *  hardcoded literal. */
  const cssColor = (name: string, fallback: string): string => {
    const v = getComputedStyle(wrapper).getPropertyValue(name).trim();
    return v.length > 0 ? v : fallback;
  };

  /** screen = board·zoom + pan (source transform model). */
  const screenToBoard = (sx: number, sy: number): Point => {
    const rect = canvas.getBoundingClientRect();
    const state = ctx.getState();
    const cx = sx - rect.left;
    const cy = sy - rect.top;
    return {
      x: (cx - state.view.panX) / state.view.zoom,
      y: (cy - state.view.panY) / state.view.zoom,
    };
  };

  /** Items with any live gesture overrides applied (drag centers, rotate /
   *  resize full transforms) PLUS the app-driven transform overrides
   *  (e.g. the animation at the current playhead — rendering AND interaction
   *  use the overridden geometry). With neither active this is the state's
   *  own array — the source mutated its item map live; we only pretend to. */
  const effectiveItems = (): ShapeItem[] => {
    const state = ctx.getState();
    const override = ctx.itemTransformOverride;
    if (!gesture && !override) return state.items;
    const base = (() => {
      if (!gesture) return state.items;
      if (gesture.mode === "drag" && gesture.liveCenters) {
        const live = gesture.liveCenters;
        return state.items.map((it) => {
          const c = live.get(it.id);
          return c ? { ...it, x: c.x, y: c.y } : it;
        });
      }
      if ((gesture.mode === "rotate" || gesture.mode === "resize") && gesture.liveItems) {
        const live = gesture.liveItems;
        return state.items.map((it) => live.get(it.id) ?? it);
      }
      return state.items;
    })();
    if (!override) return base;
    return base.map((it) => {
      const o = override(it.id);
      if (!o) return it;
      const { scale, ...positional } = o;
      let next: ShapeItem = { ...it, ...positional };
      // uniform scale around the item's pivot (animated “scale” property):
      // width/height grow by the multiplier and x/y shift so the pivot point
      // stays anchored — rendering AND interaction share this geometry.
      if (scale != null && scale !== 1 && Number.isFinite(scale) && scale > 0) {
        const w0 = next.width;
        const h0 = next.height;
        const w = w0 * scale;
        const h = h0 * scale;
        next = {
          ...next,
          width: w,
          height: h,
          x: next.x + (w0 - w) * next.pivotX,
          y: next.y + (h0 - h) * next.pivotY,
        };
      }
      return next;
    });
  };

  /** The selection to render: the rubber-band preview during that gesture,
   *  the domain selection otherwise. */
  const effectiveSelection = (): Set<string> => {
    if (gesture?.mode === "select" && gesture.previewSelection) {
      return gesture.previewSelection;
    }
    return new Set(ctx.getState().selectedIds);
  };

  /** Selected items with overrides applied (handles + gesture snapshots use
   *  the effective geometry — what the user sees is what they grab). */
  const effectiveSelected = (): ShapeItem[] => {
    const sel = effectiveSelection();
    return effectiveItems().filter((it) => sel.has(it.id));
  };

  /**
   * The combined selection lattice (source getSelectionLattice):
   * single item → its local (rotated) lattice; multi → the AABB enclosing
   * all selected items' global lattices.
   */
  const getSelectionLatticeOf = (items: ShapeItem[]): Lattice | null => {
    if (items.length === 0) return null;
    if (items.length === 1) return getLocalLattice(items[0]);
    return getSelectionAABB(items);
  };

  /** Board-space position of an item's own pivot. */
  const getItemPivotBoard = (item: ShapeItem): Point =>
    getLatticePivot(getLocalLattice(item), item.pivotX, item.pivotY);

  /** Board-space position of the selection pivot (source getSelectionPivotPosition). */
  const getSelectionPivotPositionOf = (items: ShapeItem[], pivot: PivotPosition): Point | null => {
    const lattice = getSelectionLatticeOf(items);
    if (!lattice) return null;
    const p = PIVOT_MAP[pivot];
    return getLatticePivot(lattice, p.x, p.y);
  };

  /** Board-space positions of all 8 resize handles + the rotation handle
   *  (source getLatticeHandles; the rotation handle sits
   *  ROTATE_HANDLE_OFFSET_PX screen px above the lattice's top edge). */
  const getLatticeHandlesOf = (lattice: Lattice, zoom: number): Record<HandleName | "rotate", Point> => {
    const cx = lattice.x + lattice.w / 2;
    const cy = lattice.y + lattice.h / 2;
    const rad = (lattice.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const transform = (lx: number, ly: number): Point => ({
      x: cx + lx * cos - ly * sin,
      y: cy + lx * sin + ly * cos,
    });
    const hw = lattice.w / 2;
    const hh = lattice.h / 2;
    const rotateOffset = ROTATE_HANDLE_OFFSET_PX / zoom;
    return {
      nw: transform(-hw, -hh),
      n: transform(0, -hh),
      ne: transform(hw, -hh),
      e: transform(hw, 0),
      se: transform(hw, hh),
      s: transform(0, hh),
      sw: transform(-hw, hh),
      w: transform(-hw, 0),
      rotate: transform(0, -hh - rotateOffset),
    };
  };

  /** Hit test the rotation + resize handles (source hitTestHandles).
   *  Resize handles are on the GLOBAL lattice (AABB); the rotation handle is
   *  on the LOCAL lattice (rotated bounding box). Skipped entirely in
   *  "global" lattice-display mode (source behavior). */
  const hitTestHandles = (bx: number, by: number, selected: ShapeItem[]): "rotate" | HandleName | null => {
    if (selected.length === 0) return null;
    if (viewOptions.latticeDisplay === "global") return null;
    const state = ctx.getState();
    const zoom = state.view.zoom;
    const threshold = HANDLE_HIT_RADIUS_PX / zoom;
    // Rotation handle: on the local lattice (if allowed AND visible).
    if (state.settings.allowRotation && viewOptions.latticeDisplay !== "none") {
      const localLattice = getSelectionLatticeOf(selected);
      if (localLattice) {
        const localHandles = getLatticeHandlesOf(localLattice, zoom);
        if (Math.hypot(bx - localHandles.rotate.x, by - localHandles.rotate.y) < threshold) return "rotate";
      }
    }
    // Resize handles: on the global AABB (if allowed). In "none" mode the
    // handles aren't drawn but the hit test still works so users can resize
    // by grabbing the edges/corners.
    if (state.settings.allowResize) {
      const aabb = getSelectionAABB(selected);
      const aabbHandles = getLatticeHandlesOf(aabb, zoom);
      for (const name of HANDLE_NAMES) {
        const h = aabbHandles[name];
        if (Math.hypot(bx - h.x, by - h.y) < threshold) return name;
      }
    }
    return null;
  };

  // --------------------------------------------------------------------
  // Gradient gizmo geometry + hit testing (board space)
  // --------------------------------------------------------------------

  /** The item's effective gradient data: the live gesture preview when one
   *  is active, else the item's authored gradient + default axis geometry.
   *  The returned axis objects are the item's own (or defaults) — read-only
   *  for renderers; gesture starts clone them via beginGradientPreview. */
  const gradientDataOf = (item: ShapeItem): LiveGradient => {
    const live = liveGradient.get(item.id);
    if (live) return live;
    return {
      stops: item.gradient ? [...item.gradient] : [],
      start: item.gradientStart ?? DEFAULT_GRADIENT_AXIS_START,
      end: item.gradientEnd ?? DEFAULT_GRADIENT_AXIS_END,
      center: item.gradientCenter ?? DEFAULT_GRADIENT_CENTER,
      radius: item.gradientRadius ?? DEFAULT_GRADIENT_RADIUS,
      radiusEnd: item.gradientRadiusEnd ? { ...item.gradientRadiusEnd } : null,
    };
  };

  /** Local drawing-space vector -> board space: translate to the item center,
   *  then rotate (mirrors renderItem's transform stack; the flip is carried
   *  by the SIGNED width/height in gradientLocalToBoard). */
  const gradientLocalVecToBoard = (item: ShapeItem, lx: number, ly: number): Point => {
    const rad = (item.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return { x: item.x + lx * cos - ly * sin, y: item.y + lx * sin + ly * cos };
  };

  /** Local NORMALIZED coords (x, y in 0..1 across width/height) -> board
   *  space. Signed width/height bake the mirror flip exactly like the
   *  painter's translate->rotate->scale stack, so the gizmo handles sit on
   *  the RENDERED gradient for flipped items too. */
  const gradientLocalToBoard = (item: ShapeItem, nx: number, ny: number): Point =>
    gradientLocalVecToBoard(item, (nx - 0.5) * item.width, (ny - 0.5) * item.height);

  /** Board space -> local normalized coords (the gizmo drag inverse). */
  const gradientBoardToLocal = (item: ShapeItem, bx: number, by: number): Point => {
    const rad = (item.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = bx - item.x;
    const dy = by - item.y;
    const lx = dx * cos + dy * sin;
    const ly = -dx * sin + dy * cos;
    return {
      x: Math.abs(item.width) > 1e-9 ? lx / item.width + 0.5 : 0.5,
      y: Math.abs(item.height) > 1e-9 ? ly / item.height + 0.5 : 0.5,
    };
  };

  /** The radial gizmo geometry in board space: the center point, the radius
   *  length (board units) and the radius-line END handle. The END is the
   *  stored FREE handle position (Illustrator/Inkscape: drag it anywhere —
   *  the radius is the distance and the line follows) when the shape
   *  carries one; the legacy fixed +x direction through the center (the
   *  painter's flipped frame) otherwise. */
  const gradientRadialGeometry = (
    item: ShapeItem,
    gd: LiveGradient,
  ): { center: Point; radius: number; radiusEnd: Point } => {
    const center = gradientLocalToBoard(item, gd.center.x, gd.center.y);
    const radius = gd.radius * Math.hypot(Math.abs(item.width), Math.abs(item.height));
    if (gd.radiusEnd != null) {
      const stored = gradientLocalToBoard(item, gd.radiusEnd.x, gd.radiusEnd.y);
      return { center, radius, radiusEnd: stored };
    }
    const flipX = item.width < 0 ? -1 : 1;
    const rad = (item.rotation * Math.PI) / 180;
    const dirX = flipX * Math.cos(rad);
    const dirY = flipX * Math.sin(rad);
    return { center, radius, radiusEnd: { x: center.x + radius * dirX, y: center.y + radius * dirY } };
  };

  const lerpPoint = (a: Point, b: Point, t: number): Point => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });

  /** Distance from point P to segment AB. */
  const distToSegment = (
    px: number, py: number, ax: number, ay: number, bx: number, by: number,
  ): number => {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(px - ax, py - ay);
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };

  /** Project point P onto segment AB as a 0..1 parameter (unclamped). */
  const projectOnSegment = (
    px: number, py: number, ax: number, ay: number, bx: number, by: number,
  ): number => {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return 0;
    return ((px - ax) * dx + (py - ay) * dy) / len2;
  };

  /** The gradient's interpolated color at t (0..1) — the color a stop
   *  inserted at that position should carry (clamps to the end colors). */
  const gradientColorAt = (stops: ShapeGradientStop[], t: number, fallback: string): string => {
    if (stops.length === 0) return fallback;
    if (t <= stops[0].position) return stops[0].color;
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i].position) {
        const a = stops[i - 1];
        const b = stops[i];
        const span = b.position - a.position;
        const k = span > 0 ? (t - a.position) / span : 0;
        return decodeHexColor(lerpEncodedColors(encodeHexColor(a.color), encodeHexColor(b.color), k));
      }
    }
    return stops[stops.length - 1].color;
  };

  /** Hit test the gradient gizmo of the SINGLE selected item (null when the
   *  gizmo is not shown). Checked AFTER the rotate/resize handles (the
   *  coarser, older targets win on overlap — gradient stops are smaller)
   *  and BEFORE the item hit test: the gizmo handles sit ON the shape, so
   *  the item drag would otherwise swallow them. Within the gizmo the
   *  bigger axis/center/radius endpoints win over the stop handles, and
   *  the line body is last (it enables add-on-click). */
  const hitTestGradient = (bx: number, by: number, selected: ShapeItem[]): GradientHit | null => {
    if (selected.length !== 1) return null;
    // the gizmo is INDEPENDENT of the lattice display mode (Illustrator/
    // Inkscape: the gradient annotator is its own editing affordance)
    const item = selected[0];
    if (hiddenIds().has(item.id)) return null;
    const shading = shapeShadingOf(item);
    if (shading === "solid") return null;
    const gd = gradientDataOf(item);
    if (gd.stops.length < 2) return null;
    const zoom = ctx.getState().view.zoom;
    const endHit = GRADIENT_ENDPOINT_HIT_PX / zoom;
    const stopHit = GRADIENT_STOP_HIT_PX / zoom;
    const lineHit = GRADIENT_LINE_HIT_PX / zoom;
    if (shading === "radial") {
      const { center, radiusEnd } = gradientRadialGeometry(item, gd);
      if (Math.hypot(bx - center.x, by - center.y) < endHit) return { kind: "center", itemId: item.id };
      if (Math.hypot(bx - radiusEnd.x, by - radiusEnd.y) < endHit) return { kind: "radius", itemId: item.id };
      for (let i = 0; i < gd.stops.length; i++) {
        const p = lerpPoint(center, radiusEnd, gd.stops[i].position);
        if (Math.hypot(bx - p.x, by - p.y) < stopHit) {
          return { kind: "stop", itemId: item.id, stopKey: gradientStopKeyOf(gd.stops[i], i), stopIndex: i };
        }
      }
      if (distToSegment(bx, by, center.x, center.y, radiusEnd.x, radiusEnd.y) < lineHit) {
        return {
          kind: "line",
          itemId: item.id,
          position: clamp(projectOnSegment(bx, by, center.x, center.y, radiusEnd.x, radiusEnd.y), 0, 1),
        };
      }
      return null;
    }
    const s = gradientLocalToBoard(item, gd.start.x, gd.start.y);
    const e = gradientLocalToBoard(item, gd.end.x, gd.end.y);
    if (Math.hypot(bx - s.x, by - s.y) < endHit) return { kind: "start", itemId: item.id };
    if (Math.hypot(bx - e.x, by - e.y) < endHit) return { kind: "end", itemId: item.id };
    for (let i = 0; i < gd.stops.length; i++) {
      const p = lerpPoint(s, e, gd.stops[i].position);
      if (Math.hypot(bx - p.x, by - p.y) < stopHit) {
        return { kind: "stop", itemId: item.id, stopKey: gradientStopKeyOf(gd.stops[i], i), stopIndex: i };
      }
    }
    if (distToSegment(bx, by, s.x, s.y, e.x, e.y) < lineHit) {
      return {
        kind: "line",
        itemId: item.id,
        position: clamp(projectOnSegment(bx, by, s.x, s.y, e.x, e.y), 0, 1),
      };
    }
    return null;
  };

  /** App-driven hidden item ids (empty set when the contract omits it). */
  const hiddenIds = (): Set<string> => ctx.hiddenItemIds?.() ?? new Set<string>();

  /** App-driven locked item ids (empty set when the contract omits it). */
  const lockedIds = (): Set<string> => ctx.lockedItemIds?.() ?? new Set<string>();

  /** Items visible to interaction: hidden AND locked items are excluded
   *  (locked content still renders but cannot be grabbed or selected). */
  const interactiveItems = (): ShapeItem[] => {
    const hidden = hiddenIds();
    const locked = lockedIds();
    if (hidden.size === 0 && locked.size === 0) return effectiveItems();
    return effectiveItems().filter((it) => !hidden.has(it.id) && !locked.has(it.id));
  };

  /** Hit test items: topmost first (reverse z-order), inclusive global lattice. */
  const hitTest = (bx: number, by: number, items: ShapeItem[]): ShapeItem | null => {
    for (const item of [...items].reverse()) {
      const latt = getGlobalLattice(item);
      if (bx >= latt.x && bx <= latt.x + latt.w && by >= latt.y && by <= latt.y + latt.h) {
        return item;
      }
    }
    return null;
  };

  /** Snap a dragged center to the grid and to other items' edges/centers
   *  (source snap; dragged ids are excluded from the item candidates). */
  const snapPosition = (state: BoardState, x: number, y: number, excludeIds: ReadonlySet<string>): Point => {
    let sx = x;
    let sy = y;
    if (state.settings.snapToGrid) {
      const gridSize = state.settings.gridSize;
      sx = snapPositionToGrid(x, gridSize);
      sy = snapPositionToGrid(y, gridSize);
    }
    if (state.settings.snapToItems) {
      const threshold = 8 / state.view.zoom;
      for (const e of snapCandidates(state.items, excludeIds)) {
        if (Math.abs(sx - e) < threshold) sx = e;
        if (Math.abs(sy - e) < threshold) sy = e;
      }
    }
    return { x: sx, y: sy };
  };

  /** SHIFT-RELATION snapping: snaps the prospective lattice's edges/centers
   *  (left / centerX / right, top / centerY / bottom) of the moved item to
   *  the OTHER items' edges/centers — the alignment-relation snap, ACTIVE
   *  ONLY WHILE SHIFT IS HELD (independent of the snap settings). Returns
   *  the adjusted center plus the matched guide lines (the snap gizmos). */
  const snapItemRelation = (
    state: BoardState,
    item: ShapeItem,
    nx: number,
    ny: number,
    excludeIds: ReadonlySet<string>,
  ): { x: number; y: number; guides: { xLines: number[]; yLines: number[] } | null } => {
    const threshold = 8 / state.view.zoom;
    const candidates = snapCandidates(state.items, excludeIds);
    // the prospective lattice at the unconstrained position
    const latt = getGlobalLattice({ ...item, x: nx, y: ny });
    const xEdges = [latt.x, latt.x + latt.w / 2, latt.x + latt.w];
    const yEdges = [latt.y, latt.y + latt.h / 2, latt.y + latt.h];
    let dx = 0;
    let dy = 0;
    let bestX = Infinity;
    let bestY = Infinity;
    let guideX: number | null = null;
    let guideY: number | null = null;
    for (const candidate of candidates) {
      for (const edge of xEdges) {
        const delta = candidate - edge;
        if (Math.abs(delta) < threshold && Math.abs(delta) < Math.abs(bestX)) {
          bestX = delta;
          guideX = candidate;
        }
      }
      for (const edge of yEdges) {
        const delta = candidate - edge;
        if (Math.abs(delta) < threshold && Math.abs(delta) < Math.abs(bestY)) {
          bestY = delta;
          guideY = candidate;
        }
      }
    }
    if (Math.abs(bestX) < Infinity) dx = bestX;
    if (Math.abs(bestY) < Infinity) dy = bestY;
    const guides: { xLines: number[]; yLines: number[] } | null =
      guideX != null || guideY != null
        ? {
            xLines: guideX != null ? [guideX] : [],
            yLines: guideY != null ? [guideY] : [],
          }
        : null;
    return { x: nx + dx, y: ny + dy, guides };
  };

  /** SHIFT-RELATION snapping for a RESIZE: snaps the moving edge
   *  coordinate(s) (the pointer-driven axis) to the other items'
   *  edges/centers. Returns the adjusted pointer position + the guides. */
  const snapResizeRelation = (
    state: BoardState,
    bx: number,
    by: number,
    affectsX: boolean,
    affectsY: boolean,
    excludeIds: ReadonlySet<string>,
  ): { x: number; y: number; guides: { xLines: number[]; yLines: number[] } | null } => {
    const threshold = 8 / state.view.zoom;
    const candidates = snapCandidates(state.items, excludeIds);
    let nx = bx;
    let ny = by;
    let guideX: number | null = null;
    let guideY: number | null = null;
    if (affectsX) {
      let bestX = Infinity;
      for (const candidate of candidates) {
        const delta = candidate - bx;
        if (Math.abs(delta) < threshold && Math.abs(delta) < Math.abs(bestX)) {
          bestX = delta;
          guideX = candidate;
        }
      }
      if (Math.abs(bestX) < Infinity) nx = bx + bestX;
    }
    if (affectsY) {
      let bestY = Infinity;
      for (const candidate of candidates) {
        const delta = candidate - by;
        if (Math.abs(delta) < threshold && Math.abs(delta) < Math.abs(bestY)) {
          bestY = delta;
          guideY = candidate;
        }
      }
      if (Math.abs(bestY) < Infinity) ny = by + bestY;
    }
    const guides: { xLines: number[]; yLines: number[] } | null =
      guideX != null || guideY != null
        ? {
            xLines: guideX != null ? [guideX] : [],
            yLines: guideY != null ? [guideY] : [],
          }
        : null;
    return { x: nx, y: ny, guides };
  };

  /** Update the canvas cursor based on what is under the pointer (hover). */
  const updateHoverCursor = (clientX: number, clientY: number): void => {
    if (spaceDown) {
      canvas.style.cursor = "grab";
      return;
    }
    const selected = effectiveSelected();
    const bp = screenToBoard(clientX, clientY);
    const handle = hitTestHandles(bp.x, bp.y, selected);
    if (handle === "rotate") {
      canvas.style.cursor = "grab";
      return;
    }
    if (handle) {
      canvas.style.cursor = HANDLE_CURSORS[handle];
      return;
    }
    const gradHover = hitTestGradient(bp.x, bp.y, selected);
    if (gradHover) {
      canvas.style.cursor = gradHover.kind === "line" ? "crosshair" : "pointer";
      return;
    }
    const hit = hitTest(bp.x, bp.y, interactiveItems());
    canvas.style.cursor = hit ? "move" : "default";
  };

  // --------------------------------------------------------------------
  // Rendering (DPR-aware canvas; rAF-coalesced)
  // --------------------------------------------------------------------

  /** Resize the canvas backing store to the wrapper's CSS size.
   *  Returns true when the bitmap was actually resized — assigning
   *  canvas.width/height ALWAYS clears the bitmap, even when the value is
   *  unchanged, so redundant writes are skipped (and a zero-sized wrapper
   *  never clears a previously good bitmap). */
  const updateCanvasSize = (): boolean => {
    const w = wrapper.clientWidth;
    const h = wrapper.clientHeight;
    if (w <= 0 || h <= 0) return false;
    const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (canvas.width === bw && canvas.height === bh) return false;
    canvas.width = bw;
    canvas.height = bh;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  };

  const scheduleRender = (): void => {
    if (destroyed || renderScheduled) return;
    renderScheduled = true;
    rafId = requestAnimationFrame(() => {
      renderScheduled = false;
      rafId = null;
      if (!destroyed) render();
    });
  };

  const render = (): void => {
    const state = ctx.getState();
    const hidden = hiddenIds();
    const items = hidden.size === 0 ? effectiveItems() : effectiveItems().filter((it) => !hidden.has(it.id));
    const selectedIds = effectiveSelection();
    const selected = items.filter((it) => selectedIds.has(it.id));
    const accent = cssColor("--board-accent", ACCENT_FALLBACK);
    const w = wrapper.clientWidth;
    const h = wrapper.clientHeight;
    const zoom = state.view.zoom;

    g.clearRect(0, 0, w, h);
    // Background (theme board token).
    g.fillStyle = cssColor("--board-bg", BACKGROUND_FALLBACK);
    g.fillRect(0, 0, w, h);
    // Grid.
    if (state.settings.gridMode !== "none") renderGrid(state, w, h);
    // Items + selection overlay (board space).
    g.save();
    g.translate(state.view.panX, state.view.panY);
    g.scale(zoom, zoom);
    for (const item of items) {
      renderItem(item, selectedIds.has(item.id), accent, zoom);
    }
    renderSelectionOverlay(state, selected, accent, zoom);
    g.restore();
    // SHIFT-SNAP guide gizmos (screen space — lines across the canvas at the
    // snapped coordinates, the accent with a dashed stroke so they read as
    // construction guides, never as content).
    if (snapGuides) {
      g.save();
      g.strokeStyle = withAlpha(accent, 0.85);
      g.lineWidth = 1;
      g.setLineDash([4, 4]);
      g.beginPath();
      for (const lineX of snapGuides.xLines) {
        const sx = lineX * zoom + state.view.panX;
        g.moveTo(sx, 0);
        g.lineTo(sx, h);
      }
      for (const lineY of snapGuides.yLines) {
        const sy = lineY * zoom + state.view.panY;
        g.moveTo(0, sy);
        g.lineTo(w, sy);
      }
      g.stroke();
      g.restore();
    }
    // Rubber band (screen space).
    if (gesture?.mode === "select" && gesture.rubberBand) {
      const rb = gesture.rubberBand;
      const x0 = rb.x0 * zoom + state.view.panX;
      const y0 = rb.y0 * zoom + state.view.panY;
      const x1 = rb.x1 * zoom + state.view.panX;
      const y1 = rb.y1 * zoom + state.view.panY;
      g.fillStyle = withAlpha(accent, 0.1);
      g.strokeStyle = withAlpha(accent, 0.6);
      g.lineWidth = 1;
      g.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      g.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    }
    // Minimap overlay (its own canvas; visibility is app-driven per render).
    renderMinimap(state, items);
  };

  // --------------------------------------------------------------------
  // Minimap overlay (bottom-right navigation inset)
  // --------------------------------------------------------------------

  /** Minimap visibility: app-driven through `opts.minimapVisible`,
   *  resolved per render (undefined/true = shown). */
  const minimapShown = (): boolean => opts?.minimapVisible?.() !== false;

  /** Resize the minimap canvas backing store to its CSS box (same
   *  DPR-aware discipline as the main canvas; redundant writes skipped). */
  const updateMinimapSize = (): boolean => {
    const w = minimapEl.clientWidth;
    const h = minimapEl.clientHeight;
    if (w <= 0 || h <= 0) return false;
    const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (mmCanvas.width === bw && mmCanvas.height === bh) return false;
    mmCanvas.width = bw;
    mmCanvas.height = bh;
    mmG?.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  };

  /** The world→minimap fit: the content AABB of the given items (padded,
   *  fit-to-box, centered inside the inset). An EMPTY board fits the current
   *  viewport world rect instead so the navigation window still reads. */
  const minimapFit = (items: ShapeItem[]): { scale: number; ox: number; oy: number } => {
    const w = minimapEl.clientWidth || 148;
    const h = minimapEl.clientHeight || 110;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const item of items) {
      const latt = getGlobalLattice(item);
      minX = Math.min(minX, latt.x);
      minY = Math.min(minY, latt.y);
      maxX = Math.max(maxX, latt.x + latt.w);
      maxY = Math.max(maxY, latt.y + latt.h);
    }
    if (!Number.isFinite(minX)) {
      const st = ctx.getState();
      const startX = -st.view.panX / st.view.zoom;
      const startY = -st.view.panY / st.view.zoom;
      minX = startX;
      minY = startY;
      maxX = startX + canvas.clientWidth / st.view.zoom;
      maxY = startY + canvas.clientHeight / st.view.zoom;
    }
    minX -= MINIMAP_PAD;
    minY -= MINIMAP_PAD;
    maxX += MINIMAP_PAD;
    maxY += MINIMAP_PAD;
    const bw = Math.max(maxX - minX, 1);
    const bh = Math.max(maxY - minY, 1);
    const scale = Math.min(w / bw, h / bh);
    // center the fitted bounds inside the box
    const ox = (w - bw * scale) / 2 - minX * scale;
    const oy = (h - bh * scale) / 2 - minY * scale;
    return { scale, ox, oy };
  };

  /** Draw the minimap: every item as an accent rect (35% fill + 1px stroke)
   *  over the content AABB fit, then the current viewport world rect as the
   *  bright navigation window (accent, 1.5px). Cheap — a few rects per
   *  render. Hidden while `opts.minimapVisible()` says so. */
  const renderMinimap = (state: BoardState, items: ShapeItem[]): void => {
    const shown = minimapShown();
    minimapEl.style.display = shown ? "" : "none";
    if (!shown || !mmG) return;
    const w = minimapEl.clientWidth;
    const h = minimapEl.clientHeight;
    if (w <= 0 || h <= 0) return;
    updateMinimapSize();
    const fit = minimapFit(items);
    const accent = cssColor("--board-accent", ACCENT_FALLBACK);
    mmG.clearRect(0, 0, w, h);
    // items as accent rects (a 1px minimum so tiny items still read)
    mmG.fillStyle = withAlpha(accent, 0.35);
    mmG.strokeStyle = withAlpha(accent, 0.9);
    mmG.lineWidth = 1;
    for (const item of items) {
      const latt = getGlobalLattice(item);
      const x = latt.x * fit.scale + fit.ox;
      const y = latt.y * fit.scale + fit.oy;
      const iw = Math.max(latt.w * fit.scale, 1);
      const ih = Math.max(latt.h * fit.scale, 1);
      mmG.fillRect(x, y, iw, ih);
      mmG.strokeRect(x, y, iw, ih);
    }
    // the current viewport world rect — the bright navigation window
    const { zoom, panX, panY } = state.view;
    const vx = (-panX / zoom) * fit.scale + fit.ox;
    const vy = (-panY / zoom) * fit.scale + fit.oy;
    const vw = (canvas.clientWidth / zoom) * fit.scale;
    const vh = (canvas.clientHeight / zoom) * fit.scale;
    mmG.strokeStyle = accent;
    mmG.lineWidth = 1.5;
    mmG.strokeRect(vx, vy, vw, vh);
  };

  /** Minimap navigation: center the board on the world point under the
   *  minimap cursor (mousedown jumps, the drag pans live — the same
   *  transient view-mutation channel the canvas's own pan gesture uses;
   *  zoom untouched). Runs through trackMouseDrag like every mouse
   *  gesture here. */
  const onMinimapMouseDown = (e: MouseEvent): void => {
    if (destroyed || !minimapShown()) return;
    e.preventDefault();
    e.stopPropagation();
    if (gesture) dragSession?.cancel();
    const navigate = (clientX: number, clientY: number): void => {
      const rect = mmCanvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const hidden = hiddenIds();
      const items = hidden.size === 0
        ? effectiveItems()
        : effectiveItems().filter((it) => !hidden.has(it.id));
      const fit = minimapFit(items);
      const wx = (mx - fit.ox) / fit.scale;
      const wy = (my - fit.oy) / fit.scale;
      const st = ctx.getState();
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      ctx.mutate((s) => {
        s.view = { zoom: st.view.zoom, panX: w / 2 - wx * st.view.zoom, panY: h / 2 - wy * st.view.zoom };
      });
    };
    navigate(e.clientX, e.clientY);
    dragSession = trackMouseDrag({
      move: (ev) => navigate(ev.clientX, ev.clientY),
      end: () => {
        dragSession = null;
      },
    });
  };
  minimapEl.addEventListener("mousedown", onMinimapMouseDown);

  /** Grid dots/lines, computed in screen space (source renderGrid). */
  const renderGrid = (state: BoardState, w: number, h: number): void => {
    const { gridSize, subGridDivisions, gridMode } = state.settings;
    const { zoom, panX, panY } = state.view;
    const subSize = gridSize / subGridDivisions;
    // Visible board coordinate range.
    const startX = -panX / zoom;
    const startY = -panY / zoom;
    const endX = startX + w / zoom;
    const endY = startY + h / zoom;
    // Sub-grid.
    const subStartCol = Math.floor(startX / subSize);
    const subEndCol = Math.ceil(endX / subSize);
    const subStartRow = Math.floor(startY / subSize);
    const subEndRow = Math.ceil(endY / subSize);

    if (gridMode === "dots") {
      const dotR = 1;
      // themed grid colors — the MAIN grid token and its own SUB-grid
      // token (canvas colors are literals — the tokens are resolved once
      // per grid render; the sub level keeps an alpha trim so it always
      // reads as the finer division)
      const grid = cssColor("--board-grid", GRID_FALLBACK);
      const sub = cssColor("--board-subgrid", SUB_GRID_FALLBACK);
      const gridMain = withAlpha(grid, 0.5);
      const gridSub = withAlpha(sub, 0.5);
      for (let col = subStartCol; col <= subEndCol; col++) {
        for (let row = subStartRow; row <= subEndRow; row++) {
          const isMain = col % subGridDivisions === 0 && row % subGridDivisions === 0;
          const x = col * subSize * zoom + panX;
          const y = row * subSize * zoom + panY;
          g.beginPath();
          g.arc(x, y, isMain ? dotR + 0.5 : dotR, 0, Math.PI * 2);
          g.fillStyle = isMain ? gridMain : gridSub;
          g.fill();
        }
      }
    } else if (gridMode === "lines") {
      const grid = cssColor("--board-grid", GRID_FALLBACK);
      const sub = cssColor("--board-subgrid", SUB_GRID_FALLBACK);
      // Sub-grid lines — the sub-grid token.
      g.strokeStyle = withAlpha(sub, 0.35);
      g.lineWidth = 1;
      g.beginPath();
      for (let col = subStartCol; col <= subEndCol; col++) {
        if (col % subGridDivisions === 0) continue;
        const x = col * subSize * zoom + panX;
        g.moveTo(x, 0);
        g.lineTo(x, h);
      }
      for (let row = subStartRow; row <= subEndRow; row++) {
        if (row % subGridDivisions === 0) continue;
        const y = row * subSize * zoom + panY;
        g.moveTo(0, y);
        g.lineTo(w, y);
      }
      g.stroke();
      // Main grid lines.
      g.strokeStyle = withAlpha(grid, 0.3);
      g.lineWidth = 1;
      g.beginPath();
      const mainStartCol = Math.floor(startX / gridSize);
      const mainEndCol = Math.ceil(endX / gridSize);
      const mainStartRow = Math.floor(startY / gridSize);
      const mainEndRow = Math.ceil(endY / gridSize);
      for (let col = mainStartCol; col <= mainEndCol; col++) {
        const x = col * gridSize * zoom + panX;
        g.moveTo(x, 0);
        g.lineTo(x, h);
      }
      for (let row = mainStartRow; row <= mainEndRow; row++) {
        const y = row * gridSize * zoom + panY;
        g.moveTo(0, y);
        g.lineTo(w, y);
      }
      g.stroke();
    }
  };

  /** One shape with flip mirroring for negative dims (source renderItem).
   *  The transform stack (center translate + rotation + flip) and the
   *  app-driven render props (layer opacity + blend mode) are OURS; the
   *  item's own GRAPHICS go through the app-injected painter when present
   *  (the app's shapes as a Template) — the built-in generic painter
   *  (circle = ellipse, rect = fillRect, triangle path) is the fallback. */
  const renderItem = (item: ShapeItem, isSelected: boolean, accent: string, zoom: number): void => {
    const props = ctx.itemRenderProps?.(item.id) ?? null;
    g.save();
    if (props) {
      g.globalAlpha = props.alpha;
      g.globalCompositeOperation = props.composite as GlobalCompositeOperation;
    }
    g.translate(item.x, item.y);
    g.rotate((item.rotation * Math.PI) / 180);
    // Apply flip for negative dimensions via scale transform.
    const flipX = item.width < 0 ? -1 : 1;
    const flipY = item.height < 0 ? -1 : 1;
    g.scale(flipX, flipY);
    g.fillStyle = item.color;
    g.strokeStyle = isSelected ? accent : "rgba(0,0,0,0.4)";
    g.lineWidth = isSelected ? 2 / zoom : 1 / zoom;
    const w = Math.abs(item.width);
    const h = Math.abs(item.height);
    // GRADIENT fill (the multi-stop mode driven by the color-ramp editor /
    // the board's gradient gizmo): a linear gradient along the item's axis
    // (start->end in local normalized coords, default left->right) or a
    // radial gradient from the center replaces the solid fill. A gizmo
    // gesture overrides the stops + axis through the view-local liveGradient
    // preview; the ANIMATED gradient (the "gradient.{stopId}.*" channels
    // composed at the playhead — riding the app-driven render props, an
    // optional extension of the shared contract's BoardItemRenderProps)
    // replaces the AUTHORED stops; stops animated to alpha < 1 paint as
    // rgba. The composed "color" override (below) still wins — driving
    // the Color group's fill replaces the gradient visually.
    const animGradient = (props as AnimGradientRenderProps | null)?.gradient;
    const liveGrad = liveGradient.get(item.id);
    // SOLID shading keeps the gradient DORMANT (the stops stay for the
    // switch back) — neither the authored stops nor an animated gradient
    // may paint while the fill mode is solid
    const stops: RenderGradientStop[] | null =
      shapeShadingOf(item) === "solid"
        ? null
        : liveGrad
          ? liveGrad.stops
          : (animGradient ?? item.gradient ?? null);
    if (stops && stops.length >= 2) {
      /** One gradient stop's paint color — its animated alpha (0–1)
       *  becomes an rgba() color; opaque stops stay the plain hex. */
      const stopColor = (stop: RenderGradientStop): string =>
        stop.alpha != null && stop.alpha < 1 ? withAlpha(stop.color, stop.alpha) : stop.color;
      if (shapeShadingOf(item) === "radial") {
        const c = liveGrad ? liveGrad.center : item.gradientCenter ?? DEFAULT_GRADIENT_CENTER;
        const radius =
          (liveGrad ? liveGrad.radius : item.gradientRadius ?? DEFAULT_GRADIENT_RADIUS) *
          Math.hypot(w, h);
        const cx = (c.x - 0.5) * w;
        const cy = (c.y - 0.5) * h;
        const grad = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(radius, 0));
        for (const stop of stops) {
          grad.addColorStop(Math.max(0, Math.min(1, stop.position)), stopColor(stop));
        }
        g.fillStyle = grad;
      } else {
        const sa = liveGrad ? liveGrad.start : item.gradientStart ?? DEFAULT_GRADIENT_AXIS_START;
        const ea = liveGrad ? liveGrad.end : item.gradientEnd ?? DEFAULT_GRADIENT_AXIS_END;
        const sx = (sa.x - 0.5) * w;
        const sy = (sa.y - 0.5) * h;
        let ex = (ea.x - 0.5) * w;
        let ey = (ea.y - 0.5) * h;
        // A degenerate axis (start === end) paints nothing — keep a hair of axis.
        if (Math.abs(ex - sx) < 1e-6 && Math.abs(ey - sy) < 1e-6) ex = sx + 0.01;
        const grad = g.createLinearGradient(sx, sy, ex, ey);
        for (const stop of stops) {
          grad.addColorStop(Math.max(0, Math.min(1, stop.position)), stopColor(stop));
        }
        g.fillStyle = grad;
      }
    }
    // the Color group's composed animated fill (render props) still wins
    // over the gradient — driving the fill replaces it visually
    if (props?.color) g.fillStyle = props.color;
    const painter = ctx.itemDrawTemplate;
    if (painter) {
      painter.drawItem({ g, item, zoom });
    } else if (item.type === "circle") {
      g.beginPath();
      g.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    } else if (item.type === "rect") {
      g.fillRect(-w / 2, -h / 2, w, h);
      g.strokeRect(-w / 2, -h / 2, w, h);
    } else if (item.type === "triangle") {
      g.beginPath();
      g.moveTo(0, -h / 2);
      g.lineTo(w / 2, h / 2);
      g.lineTo(-w / 2, h / 2);
      g.closePath();
      g.fill();
      g.stroke();
    }
    g.restore();
  };

  /** Selection overlay: per-item local + global lattices (gated by
   *  latticeDisplay), 8 resize handles + a rotation handle (when local is
   *  shown), and a pivot crosshair (source renderSelectionOverlay). */
  const renderSelectionOverlay = (
    state: BoardState,
    selected: ShapeItem[],
    accent: string,
    zoom: number,
  ): void => {
    if (selected.length === 0) return;
    const lw = 1 / zoom;
    const showLocal = viewOptions.latticeDisplay === "local" || viewOptions.latticeDisplay === "both";
    const showGlobal = viewOptions.latticeDisplay === "global" || viewOptions.latticeDisplay === "both";

    if (selected.length === 1) {
      const item = selected[0];
      // Local lattice (rotated rect, dashed accent)
      if (showLocal) {
        g.save();
        g.translate(item.x, item.y);
        g.rotate((item.rotation * Math.PI) / 180);
        g.strokeStyle = withAlpha(accent, 0.7);
        g.lineWidth = lw;
        g.setLineDash([4 / zoom, 3 / zoom]);
        g.strokeRect(-item.width / 2, -item.height / 2, item.width, item.height);
        g.restore();
        g.setLineDash([]);
      }
      // Global lattice (AABB, dashed — themed via --board-lattice)
      if (showGlobal) {
        const glatt = getGlobalLattice(item);
        g.strokeStyle = withAlpha(cssColor("--board-lattice", PURPLE), 0.6);
        g.lineWidth = lw;
        g.setLineDash([2 / zoom, 2 / zoom]);
        g.strokeRect(glatt.x, glatt.y, glatt.w, glatt.h);
        g.setLineDash([]);
      }
    } else {
      // Multi-selection: combined AABB serves as both local and global lattice.
      const lattice = getSelectionLatticeOf(selected);
      if (lattice) {
        if (showGlobal) {
          g.strokeStyle = withAlpha(cssColor("--board-lattice", PURPLE), 0.6);
          g.lineWidth = lw;
          g.setLineDash([2 / zoom, 2 / zoom]);
          g.strokeRect(lattice.x, lattice.y, lattice.w, lattice.h);
          g.setLineDash([]);
        }
        if (showLocal) {
          g.strokeStyle = withAlpha(accent, 0.7);
          g.lineWidth = lw;
          g.setLineDash([4 / zoom, 3 / zoom]);
          g.strokeRect(lattice.x, lattice.y, lattice.w, lattice.h);
          g.setLineDash([]);
        }
      }
    }

    // Resize handles, rotation handle, and pivot marker — only when not "none".
    if (viewOptions.latticeDisplay !== "none" && showLocal) {
      // Resize handles on the global AABB.
      if (state.settings.allowResize) {
        drawResizeHandles(getSelectionAABB(selected), zoom);
      }
      // Rotation handle on the local lattice.
      if (state.settings.allowRotation) {
        const localLattice = getSelectionLatticeOf(selected);
        if (localLattice) {
          drawRotationHandle(localLattice, accent, zoom);
        }
      }
      drawPivotMarker(state, selected, accent, zoom);
    }
    // Gradient gizmo (linear axis / radial circle) on the single selected
    // gradient-carrying, non-solid shape — ALWAYS drawn, INDEPENDENT of the
    // lattice display mode (Illustrator/Inkscape: the gradient annotator is
    // its own editing affordance; drawGradientGizmo gates itself on the
    // shading + stops).
    if (selected.length === 1) {
      drawGradientGizmo(selected[0], accent, zoom);
    }
  };

  /** Draw 8 resize handles (white fill + dark border) on the lattice. */
  const drawResizeHandles = (lattice: Lattice, zoom: number): void => {
    const handles = getLatticeHandlesOf(lattice, zoom);
    const s = HANDLE_SIZE_PX / zoom;
    g.fillStyle = "#FFFFFF";
    g.strokeStyle = "#101014";
    g.lineWidth = 1 / zoom;
    for (const name of HANDLE_NAMES) {
      const h = handles[name];
      g.fillRect(h.x - s / 2, h.y - s / 2, s, s);
      g.strokeRect(h.x - s / 2, h.y - s / 2, s, s);
    }
  };

  /** Draw the rotation handle above the top edge (accent circle + stem line). */
  const drawRotationHandle = (lattice: Lattice, accent: string, zoom: number): void => {
    const handles = getLatticeHandlesOf(lattice, zoom);
    const rh = handles.rotate;
    const topCenter = handles.n;
    // Line from top edge to rotation handle.
    g.strokeStyle = withAlpha(accent, 0.7);
    g.lineWidth = 1 / zoom;
    g.beginPath();
    g.moveTo(topCenter.x, topCenter.y);
    g.lineTo(rh.x, rh.y);
    g.stroke();
    // Circle.
    const r = ROTATE_HANDLE_RADIUS_PX / zoom;
    g.fillStyle = accent;
    g.strokeStyle = "#101014";
    g.lineWidth = 1 / zoom;
    g.beginPath();
    g.arc(rh.x, rh.y, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  };

  /** Draw the pivot crosshair. Global mode → selection pivot; local mode →
   *  each item's own pivot (source drawPivotMarker). */
  const drawPivotMarker = (state: BoardState, selected: ShapeItem[], accent: string, zoom: number): void => {
    const pivots: Point[] = [];
    if (state.settings.transformMode === "global") {
      const p = getSelectionPivotPositionOf(selected, state.settings.selectionPivot);
      if (p) pivots.push(p);
    } else {
      for (const item of selected) {
        pivots.push(getItemPivotBoard(item));
      }
    }
    for (const p of pivots) drawCrosshair(p.x, p.y, accent, zoom);
  };

  /** Draw a small accent crosshair + ring at a board-space point. */
  const drawCrosshair = (x: number, y: number, accent: string, zoom: number): void => {
    const r = PIVOT_CROSSHAIR_RADIUS_PX / zoom;
    g.strokeStyle = accent;
    g.lineWidth = 1.5 / zoom;
    g.beginPath();
    g.moveTo(x - r, y);
    g.lineTo(x + r, y);
    g.moveTo(x, y - r);
    g.lineTo(x, y + r);
    g.stroke();
    g.beginPath();
    g.arc(x, y, 2 / zoom, 0, Math.PI * 2);
    g.stroke();
  };

  /** Draw the gradient gizmo (Illustrator/Inkscape-like): a dashed axis line
   *  with endpoint handles + per-stop handles (linear), or a dashed radius
   *  circle + radius line with center/radius handles + per-stop handles
   *  (radial). Gated on the single selected, non-solid, gradient-carrying
   *  item; the ACTIVE stop (per the context hook) gets an accent ring. */
  const drawGradientGizmo = (item: ShapeItem, accent: string, zoom: number): void => {
    if (hiddenIds().has(item.id)) return;
    const shading = shapeShadingOf(item);
    if (shading === "solid") return;
    const gd = gradientDataOf(item);
    if (gd.stops.length < 2) return;
    const active = ctx.getActiveGradientStop?.() ?? null;
    const lw = 1 / zoom;
    const lineDash = [4 / zoom, 3 / zoom];
    if (shading === "radial") {
      const { center, radius, radiusEnd } = gradientRadialGeometry(item, gd);
      g.strokeStyle = withAlpha(accent, 0.8);
      g.lineWidth = lw;
      g.setLineDash(lineDash);
      // dashed radius circle
      g.beginPath();
      g.arc(center.x, center.y, Math.max(radius, 0), 0, Math.PI * 2);
      g.stroke();
      // dashed radius line (center -> the 0-degree handle)
      g.beginPath();
      g.moveTo(center.x, center.y);
      g.lineTo(radiusEnd.x, radiusEnd.y);
      g.stroke();
      g.setLineDash([]);
      drawGradientEndpointHandle(center.x, center.y, accent, zoom);
      drawGradientEndpointHandle(radiusEnd.x, radiusEnd.y, accent, zoom);
      for (let i = 0; i < gd.stops.length; i++) {
        const p = lerpPoint(center, radiusEnd, gd.stops[i].position);
        drawGradientStopHandle(
          p,
          active != null && active.itemId === item.id && active.stopId === gradientStopKeyOf(gd.stops[i], i),
          accent,
          zoom,
        );
      }
      return;
    }
    const s = gradientLocalToBoard(item, gd.start.x, gd.start.y);
    const e = gradientLocalToBoard(item, gd.end.x, gd.end.y);
    // dashed axis line
    g.strokeStyle = withAlpha(accent, 0.8);
    g.lineWidth = lw;
    g.setLineDash(lineDash);
    g.beginPath();
    g.moveTo(s.x, s.y);
    g.lineTo(e.x, e.y);
    g.stroke();
    g.setLineDash([]);
    drawGradientEndpointHandle(s.x, s.y, accent, zoom);
    drawGradientEndpointHandle(e.x, e.y, accent, zoom);
    for (let i = 0; i < gd.stops.length; i++) {
      const p = lerpPoint(s, e, gd.stops[i].position);
      drawGradientStopHandle(
        p,
        active != null && active.itemId === item.id && active.stopId === gradientStopKeyOf(gd.stops[i], i),
        accent,
        zoom,
      );
    }
  };

  /** Axis/center/radius endpoint handle: the larger white circle with an
   *  accent stroke. */
  const drawGradientEndpointHandle = (x: number, y: number, accent: string, zoom: number): void => {
    const r = GRADIENT_ENDPOINT_RADIUS_PX / zoom;
    g.fillStyle = "#FFFFFF";
    g.strokeStyle = accent;
    g.lineWidth = 1.5 / zoom;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  };

  /** Gradient stop handle: white fill + dark stroke; the ACTIVE stop gets
   *  an extra accent ring. */
  const drawGradientStopHandle = (p: Point, isActive: boolean, accent: string, zoom: number): void => {
    const r = GRADIENT_STOP_RADIUS_PX / zoom;
    if (isActive) {
      g.strokeStyle = accent;
      g.lineWidth = 1.5 / zoom;
      g.beginPath();
      g.arc(p.x, p.y, r + 2.5 / zoom, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = "#FFFFFF";
    g.strokeStyle = "#101014";
    g.lineWidth = 1 / zoom;
    g.beginPath();
    g.arc(p.x, p.y, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  };

  // --------------------------------------------------------------------
  // Gestures (all through trackMouseDrag; non-mouseup endings are discarded)
  // --------------------------------------------------------------------

  /** Pan (middle button or space+left): transient view mutation per move. */
  const startPanGesture = (e: MouseEvent): void => {
    gesture = { mode: "pan", lastX: e.clientX, lastY: e.clientY };
    canvas.style.cursor = "grabbing";
    dragSession = trackMouseDrag({
      move: (ev) => {
        const gs = gesture;
        if (!gs || gs.mode !== "pan") return;
        const dx = ev.clientX - gs.lastX;
        const dy = ev.clientY - gs.lastY;
        gs.lastX = ev.clientX;
        gs.lastY = ev.clientY;
        ctx.mutate((s) => {
          s.view = { ...s.view, panX: s.view.panX + dx, panY: s.view.panY + dy };
        });
      },
      end: () => {
        dragSession = null;
        gesture = null;
        canvas.style.cursor = "";
        scheduleRender();
        updateHoverCursor(lastMouse.x, lastMouse.y);
      },
    });
  };

  /** Item drag: live centers in view-local state (domain untouched); the
   *  final centers commit as ONE MoveShapes operation on mouseup. */
  const startDragGesture = (e: MouseEvent, bp: Point): void => {
    // Snapshot pointer-to-center offsets for the (already updated) selection.
    // Uses the EFFECTIVE items (gesture + app overrides) — the user grabs
    // shapes where they see them.
    const state = ctx.getState();
    const items = effectiveItems();
    const dragOffsets = new Map<string, { dx: number; dy: number }>();
    for (const id of state.selectedIds) {
      const item = items.find((it) => it.id === id);
      if (item) dragOffsets.set(id, { dx: bp.x - item.x, dy: bp.y - item.y });
    }
    dragMoved = false;
    gesture = { mode: "drag", lastX: e.clientX, lastY: e.clientY, dragOffsets, liveCenters: new Map() };
    dragSession = trackMouseDrag({
      move: (ev) => {
        const gs = gesture;
        if (!gs || gs.mode !== "drag" || !gs.dragOffsets || !gs.liveCenters) return;
        dragMoved = true;
        const st = ctx.getState();
        const p = screenToBoard(ev.clientX, ev.clientY);
        const snapOn = st.settings.snapToGrid || st.settings.snapToItems;
        const draggedIds = new Set(gs.dragOffsets.keys());
        const itemsNow = effectiveItems();
        // SHIFT-snap guides reset per move (recomputed below only while
        // SHIFT is held — releasing it mid-gesture clears the gizmos)
        const guidesX = new Set<number>();
        const guidesY = new Set<number>();
        for (const [id, offset] of gs.dragOffsets) {
          const item = itemsNow.find((it) => it.id === id);
          if (!item) continue;
          let nx = p.x - offset.dx;
          let ny = p.y - offset.dy;
          if (ev.shiftKey) {
            // SHIFT: relation snapping to the other items' edges/centers
            // (independent of the snap settings) + the guide gizmos
            const snapped = snapItemRelation(st, item, nx, ny, draggedIds);
            nx = snapped.x;
            ny = snapped.y;
            if (snapped.guides) {
              for (const line of snapped.guides.xLines) guidesX.add(line);
              for (const line of snapped.guides.yLines) guidesY.add(line);
            }
          } else if (snapOn) {
            const snapped = snapPosition(st, nx, ny, draggedIds);
            nx = snapped.x;
            ny = snapped.y;
          }
          gs.liveCenters.set(id, { x: nx, y: ny });
        }
        snapGuides =
          ev.shiftKey && (guidesX.size > 0 || guidesY.size > 0)
            ? { xLines: [...guidesX], yLines: [...guidesY] }
            : null;
        scheduleRender();
      },
      end: (reason) => {
        const gs = gesture;
        dragSession = null;
        gesture = null;
        snapGuides = null; // the snap gizmos die with the gesture
        if (reason !== "mouseup" || !gs || gs.mode !== "drag") {
          // lost pointer / blur / cancel — discard, redraw from state
          scheduleRender();
          updateHoverCursor(lastMouse.x, lastMouse.y);
          return;
        }
        if (dragMoved && gs.liveCenters && gs.liveCenters.size > 0) {
          ctx.execute({
            type: "MoveShapes",
            moves: [...gs.liveCenters.entries()].map(([id, p]) => ({ id, x: p.x, y: p.y })),
          });
        }
        // A pure click only selected — nothing to commit.
        updateHoverCursor(lastMouse.x, lastMouse.y);
      },
    });
  };

  /** Rubber-band select: view-local band + preview set during the drag (the
   *  source emitted selection per move — we keep the domain untouched and
   *  commit the preview once on release). */
  const startRubberBandGesture = (e: MouseEvent, bp: Point): void => {
    const base = new Set(ctx.getState().selectedIds);
    dragMoved = false;
    gesture = {
      mode: "select",
      lastX: e.clientX,
      lastY: e.clientY,
      rubberBand: { x0: bp.x, y0: bp.y, x1: bp.x, y1: bp.y },
      previewSelection: new Set(base),
    };
    dragSession = trackMouseDrag({
      move: (ev) => {
        const gs = gesture;
        if (!gs || gs.mode !== "select" || !gs.rubberBand || !gs.previewSelection) return;
        dragMoved = true;
        const st = ctx.getState();
        const p = screenToBoard(ev.clientX, ev.clientY);
        gs.rubberBand.x1 = p.x;
        gs.rubberBand.y1 = p.y;
        // Select items intersecting the rubber band (source semantics:
        // intersecting items are added; non-intersecting are removed unless
        // shift is held, in which case adds accumulate).
        const rb = gs.rubberBand;
        const minX = Math.min(rb.x0, rb.x1), maxX = Math.max(rb.x0, rb.x1);
        const minY = Math.min(rb.y0, rb.y1), maxY = Math.max(rb.y0, rb.y1);
        const hidden = hiddenIds();
        const locked = lockedIds();
        for (const item of effectiveItems()) {
          if (hidden.has(item.id) || locked.has(item.id)) continue;
          const latt = getGlobalLattice(item);
          const intersects = latt.x < maxX && latt.x + latt.w > minX && latt.y < maxY && latt.y + latt.h > minY;
          if (intersects && !gs.previewSelection.has(item.id)) {
            gs.previewSelection.add(item.id);
          } else if (!intersects && gs.previewSelection.has(item.id) && !ev.shiftKey) {
            gs.previewSelection.delete(item.id);
          }
        }
        scheduleRender();
      },
      end: (reason) => {
        const gs = gesture;
        dragSession = null;
        gesture = null;
        if (reason === "mouseup" && gs && gs.mode === "select" && gs.previewSelection) {
          // commit the final selection (transient — no history entry)
          const ids = [...gs.previewSelection];
          ctx.mutate((s) => {
            s.selectedIds = ids;
          });
        }
        // discard: the preview is dropped, the domain selection is untouched
        scheduleRender();
        updateHoverCursor(lastMouse.x, lastMouse.y);
      },
    });
  };

  /** Begin a rotate gesture from a mousedown on the rotation handle
   *  (source startRotateMode; snapshot-relative, see applyRotateOf). */
  const startRotateGesture = (e: MouseEvent, bp: Point, state: BoardState, selected: ShapeItem[]): void => {
    if (selected.length === 0) return;
    const snapshot = new Map<string, ShapeItem>();
    for (const item of selected) snapshot.set(item.id, { ...item });
    const pivot = state.settings.transformMode === "global"
      ? getSelectionPivotPositionOf(selected, state.settings.selectionPivot)
      : selected.length === 1
        ? getItemPivotBoard(selected[0])
        : getSelectionPivotPositionOf(selected, state.settings.selectionPivot);
    const startAngle = pivot
      ? (Math.atan2(bp.y - pivot.y, bp.x - pivot.x) * 180) / Math.PI
      : 0;
    dragMoved = false;
    gesture = {
      mode: "rotate",
      lastX: e.clientX,
      lastY: e.clientY,
      startItems: snapshot,
      liveItems: new Map(),
      startBoardX: bp.x,
      startBoardY: bp.y,
      startRotation: startAngle,
      startSelectionPivot: pivot ?? { x: 0, y: 0 },
      startSelectionLattice: getSelectionLatticeOf(selected) ?? undefined,
    };
    canvas.style.cursor = "grabbing";
    dragSession = trackMouseDrag({
      move: (ev) => {
        const gs = gesture;
        if (!gs || gs.mode !== "rotate" || !gs.startItems) return;
        dragMoved = true;
        const p = screenToBoard(ev.clientX, ev.clientY);
        applyRotateOf(gs, p.x, p.y);
        scheduleRender();
      },
      end: (reason) => {
        const gs = gesture;
        dragSession = null;
        gesture = null;
        canvas.style.cursor = "";
        if (reason !== "mouseup" || !gs || gs.mode !== "rotate") {
          // lost pointer / blur / cancel — discard, redraw from state
          scheduleRender();
          updateHoverCursor(lastMouse.x, lastMouse.y);
          return;
        }
        if (dragMoved && gs.liveItems && gs.liveItems.size > 0) {
          ctx.execute({
            type: "TransformShapes",
            updates: [...gs.liveItems.values()].map((it) => ({
              id: it.id, x: it.x, y: it.y, width: it.width, height: it.height, rotation: it.rotation,
            })),
          });
        }
        updateHoverCursor(lastMouse.x, lastMouse.y);
      },
    });
  };

  /** Apply a rotate gesture delta based on the current pointer position
   *  (source applyRotate — global: around the selection pivot; local: around
   *  each item's own pivot; always snapshot-relative). Writes the live map. */
  const applyRotateOf = (gs: Gesture, bx: number, by: number): void => {
    const state = ctx.getState();
    const selected = effectiveItems().filter((it) => gs.startItems?.has(it.id));
    if (selected.length === 0) return;
    const live = new Map<string, ShapeItem>();
    if (state.settings.transformMode === "global") {
      const pivot = gs.startSelectionPivot ?? { x: 0, y: 0 };
      const currentAngle = (Math.atan2(by - pivot.y, bx - pivot.x) * 180) / Math.PI;
      const delta = currentAngle - (gs.startRotation ?? 0);
      for (const item of selected) {
        const start = gs.startItems?.get(item.id);
        if (!start) continue;
        const rotated = rotatePointAround({ x: start.x, y: start.y }, pivot, delta);
        live.set(item.id, { ...start, x: rotated.x, y: rotated.y, rotation: start.rotation + delta });
      }
    } else {
      // Local mode: each item rotates around its own pivot.
      for (const item of selected) {
        const start = gs.startItems?.get(item.id);
        if (!start) continue;
        const pivot = getItemPivotBoard(start);
        const startAngle = (Math.atan2((gs.startBoardY ?? 0) - pivot.y, (gs.startBoardX ?? 0) - pivot.x) * 180) / Math.PI;
        const currentAngle = (Math.atan2(by - pivot.y, bx - pivot.x) * 180) / Math.PI;
        const delta = currentAngle - startAngle;
        const rotated = rotatePointAround({ x: start.x, y: start.y }, pivot, delta);
        live.set(item.id, { ...start, x: rotated.x, y: rotated.y, rotation: start.rotation + delta });
      }
    }
    gs.liveItems = live;
  };

  /** Begin a resize gesture from a mousedown on a resize handle. Resize
   *  handles are on the GLOBAL lattice (AABB, rotation=0). */
  const startResizeGesture = (
    e: MouseEvent,
    bp: Point,
    state: BoardState,
    selected: ShapeItem[],
    handle: HandleName,
  ): void => {
    if (selected.length === 0) return;
    const snapshot = new Map<string, ShapeItem>();
    for (const item of selected) snapshot.set(item.id, { ...item });
    const pivot = state.settings.transformMode === "global"
      ? getSelectionPivotPositionOf(selected, state.settings.selectionPivot)
      : selected.length === 1
        ? getItemPivotBoard(selected[0])
        : getSelectionPivotPositionOf(selected, state.settings.selectionPivot);
    dragMoved = false;
    gesture = {
      mode: "resize",
      lastX: e.clientX,
      lastY: e.clientY,
      startItems: snapshot,
      liveItems: new Map(),
      startBoardX: bp.x,
      startBoardY: bp.y,
      resizeHandle: handle,
      startSelectionPivot: pivot ?? { x: 0, y: 0 },
      startSelectionLattice: getSelectionAABB(selected),
    };
    canvas.style.cursor = HANDLE_CURSORS[handle];
    dragSession = trackMouseDrag({
      move: (ev) => {
        const gs = gesture;
        if (!gs || gs.mode !== "resize" || !gs.startItems) return;
        dragMoved = true;
        const st = ctx.getState();
        const p = screenToBoard(ev.clientX, ev.clientY);
        if (ev.shiftKey && gs.resizeHandle && gs.startSelectionLattice) {
          // SHIFT: the moving edge(s) snap in relation to the other items'
          // edges/centers (gizmo guides reflect the active snap)
          const handle = gs.resizeHandle;
          const affectsX = handle === "e" || handle === "w" || handle === "nw" || handle === "ne" || handle === "se" || handle === "sw";
          const affectsY = handle === "n" || handle === "s" || handle === "nw" || handle === "ne" || handle === "se" || handle === "sw";
          const snapped = snapResizeRelation(
            st,
            p.x,
            p.y,
            affectsX,
            affectsY,
            new Set(gs.startItems.keys()),
          );
          snapGuides = snapped.guides;
          applyResizeOf(gs, snapped.x, snapped.y);
        } else {
          snapGuides = null;
          applyResizeOf(gs, p.x, p.y);
        }
        scheduleRender();
      },
      end: (reason) => {
        const gs = gesture;
        dragSession = null;
        gesture = null;
        snapGuides = null; // the snap gizmos die with the gesture
        canvas.style.cursor = "";
        if (reason !== "mouseup" || !gs || gs.mode !== "resize") {
          // lost pointer / blur / cancel — discard, redraw from state
          scheduleRender();
          updateHoverCursor(lastMouse.x, lastMouse.y);
          return;
        }
        if (dragMoved && gs.liveItems && gs.liveItems.size > 0) {
          ctx.execute({
            type: "TransformShapes",
            updates: [...gs.liveItems.values()].map((it) => ({
              id: it.id, x: it.x, y: it.y, width: it.width, height: it.height, rotation: it.rotation,
            })),
          });
        }
        updateHoverCursor(lastMouse.x, lastMouse.y);
      },
    });
  };

  /**
   * Apply a resize gesture based on the current pointer position and the
   *  dragged handle (source applyResize, ported EXACTLY — including the
   *  drift compensation for rotated items and the flip-through-zero
   *  behavior; per-item min/max bounds are applied at the end).
   *
   *  Resize handles are on the GLOBAL lattice (AABB, rotation=0), so the math
   *  is straightforward — no rotation conversion needed. The opposite edge of
   *  the AABB stays fixed while the dragged handle moves. Scale factors are
   *  computed from the AABB and applied to each item.
   */
  const applyResizeOf = (gs: Gesture, bx: number, by: number): void => {
    if (!gs.startItems) return;
    const state = ctx.getState();
    const selected = state.items.filter((it) => gs.startItems?.has(it.id));
    if (selected.length === 0) return;
    const handle = gs.resizeHandle;
    const aabb = gs.startSelectionLattice;
    if (!handle || !aabb) return;

    // Determine which axes are affected.
    const affectsX = handle === "e" || handle === "w" || handle === "nw" || handle === "ne" || handle === "se" || handle === "sw";
    const affectsY = handle === "n" || handle === "s" || handle === "nw" || handle === "ne" || handle === "se" || handle === "sw";

    // AABB has rotation=0, so board coords = local coords. The AABB edges:
    // left = aabb.x, right = aabb.x + aabb.w, top = aabb.y, bottom = aabb.y + aabb.h.
    let newW = aabb.w;
    let newH = aabb.h;
    let fixedX = aabb.x; // left edge (fixed when dragging east)
    let fixedY = aabb.y; // top edge (fixed when dragging south)

    if (affectsX) {
      if (handle === "e" || handle === "ne" || handle === "se") {
        // Dragging east → west (left) edge fixed.
        fixedX = aabb.x;
        newW = bx - fixedX;
      } else {
        // Dragging west → east (right) edge fixed.
        fixedX = aabb.x + aabb.w;
        newW = fixedX - bx;
      }
    }
    if (affectsY) {
      if (handle === "s" || handle === "sw" || handle === "se") {
        // Dragging south → north (top) edge fixed.
        fixedY = aabb.y;
        newH = by - fixedY;
      } else {
        // Dragging north → south (bottom) edge fixed.
        fixedY = aabb.y + aabb.h;
        newH = fixedY - by;
      }
    }

    // Compute scale factors from the AABB (can be negative for flip).
    const sx = aabb.w !== 0 ? newW / aabb.w : 1;
    const sy = aabb.h !== 0 ? newH / aabb.h : 1;

    // The fixed point in board space (the corner/edge that doesn't move).
    const fixedBoardX = affectsX ? fixedX : aabb.x + aabb.w / 2;
    const fixedBoardY = affectsY ? fixedY : aabb.y + aabb.h / 2;

    const live = new Map<string, ShapeItem>();
    for (const item of selected) {
      const start = gs.startItems.get(item.id);
      if (!start) continue;
      const rad = (start.rotation * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));

      // New item dimensions (scale magnitude, preserve flip sign).
      const origSignX = start.width < 0 ? -1 : 1;
      const origSignY = start.height < 0 ? -1 : 1;
      const newItemW = Math.abs(start.width) * sx;
      const newItemH = Math.abs(start.height) * sy;

      // New AABB dimensions for this item (with new w/h, same rotation).
      const newItemAabbW = newItemW * cos + newItemH * sin;
      const newItemAabbH = newItemW * sin + newItemH * cos;

      // Start AABB dimensions for this item.
      const startItemAabbW = Math.abs(start.width) * cos + Math.abs(start.height) * sin;
      const startItemAabbH = Math.abs(start.width) * sin + Math.abs(start.height) * cos;

      // Start AABB edges for this item.
      const startItemLeft = start.x - startItemAabbW / 2;
      const startItemTop = start.y - startItemAabbH / 2;

      // The item's AABB offset from the fixed selection edge at start.
      // Scale this offset by the AABB scale factor to get the new offset
      // (drift compensation for rotated items).
      let nx = start.x;
      let ny = start.y;
      if (affectsX) {
        const startOffsetX = startItemLeft - fixedBoardX; // can be negative
        const newOffsetX = startOffsetX * sx;
        const newItemLeft = fixedBoardX + newOffsetX;
        nx = newItemLeft + newItemAabbW / 2;
      }
      if (affectsY) {
        const startOffsetY = startItemTop - fixedBoardY;
        const newOffsetY = startOffsetY * sy;
        const newItemTop = fixedBoardY + newOffsetY;
        ny = newItemTop + newItemAabbH / 2;
      }

      let next: ShapeItem = {
        ...start,
        x: nx,
        y: ny,
        width: newItemW * origSignX,
        height: newItemH * origSignY,
        rotation: start.rotation,
      };
      // Apply min/max bounds (pure foundation helper; start's bounds apply).
      const bounded = applyItemBounds(next);
      next = { ...next, x: bounded.x, y: bounded.y, width: bounded.width, height: bounded.height };
      live.set(item.id, next);
    }
    gs.liveItems = live;
  };

  // --------------------------------------------------------------------
  // Gradient gizmo gestures (view-local liveGradient preview; ONE SetItems
  // commit per completed gesture — the same discipline as drag/rotate/resize)
  // --------------------------------------------------------------------

  /** Snapshot the item's effective gradient into the live preview map
   *  (fresh stops + axis objects — the preview owns its own copies). */
  const beginGradientPreview = (item: ShapeItem): LiveGradient => {
    const gd = gradientDataOf(item);
    const live: LiveGradient = {
      stops: gd.stops.map((s) => ({ ...s })),
      start: { ...gd.start },
      end: { ...gd.end },
      center: { ...gd.center },
      radius: gd.radius,
      radiusEnd: gd.radiusEnd != null ? { ...gd.radiusEnd } : null,
    };
    liveGradient.set(item.id, live);
    return live;
  };

  /** Commit the live gradient preview as ONE SetItems operation carrying the
   *  fully patched item (the same direct-write shape the document engine's
   *  gradient methods use), then clear the preview. */
  const commitGradient = (itemId: string): void => {
    const live = liveGradient.get(itemId);
    if (!live) return;
    const state = ctx.getState();
    const items = state.items.map((it) => {
      if (it.id !== itemId) return it;
      const next: ShapeItem = { ...it };
      if (live.stops.length >= 2) next.gradient = live.stops.map((s) => ({ ...s }));
      if (!samePoint(it.gradientStart ?? DEFAULT_GRADIENT_AXIS_START, live.start)) {
        next.gradientStart = { ...live.start };
      }
      if (!samePoint(it.gradientEnd ?? DEFAULT_GRADIENT_AXIS_END, live.end)) {
        next.gradientEnd = { ...live.end };
      }
      if (!samePoint(it.gradientCenter ?? DEFAULT_GRADIENT_CENTER, live.center)) {
        next.gradientCenter = { ...live.center };
      }
      if ((it.gradientRadius ?? DEFAULT_GRADIENT_RADIUS) !== live.radius) {
        next.gradientRadius = live.radius;
      }
      // the FREE radius-end handle — stored together with the derived radius
      // (unchanged items with no stored end keep the legacy direction)
      const storedEnd = it.gradientRadiusEnd ?? null;
      if (
        (live.radiusEnd == null) !== (storedEnd == null) ||
        (live.radiusEnd != null &&
          storedEnd != null &&
          !samePoint(storedEnd, live.radiusEnd))
      ) {
        next.gradientRadiusEnd = live.radiusEnd != null ? { ...live.radiusEnd } : undefined;
      }
      return next;
    });
    ctx.execute({ type: "SetItems", items, selectedIds: [...state.selectedIds] });
    liveGradient.delete(itemId);
  };

  /** Shared end-of-gesture path for both gradient gesture kinds. A pure
   *  click (no movement) makes the stop the ACTIVE one through the context
   *  hook; a gesture that CREATED a stop (add-on-line) still commits it. */
  const endGradientGesture = (reason: string): void => {
    const gs = gesture;
    dragSession = null;
    gesture = null;
    canvas.style.cursor = "";
    const itemId = gs?.gradientItemId ?? null;
    if (reason !== "mouseup" || gs == null || itemId == null) {
      // lost pointer / blur / cancel — discard the preview, redraw from state
      if (itemId != null) liveGradient.delete(itemId);
      scheduleRender();
      updateHoverCursor(lastMouse.x, lastMouse.y);
      return;
    }
    const added = gs.mode === "gradient-stop" ? gs.gradientAddedStopId : undefined;
    if (dragMoved || added != null) {
      let selectKey: string | null = null;
      if (added != null) {
        // the commit normalizes stop ids away — the index-derived key of the
        // new stop is what resolves after the op lands
        const live = liveGradient.get(itemId);
        const idx = live ? live.stops.findIndex((s) => s.id === added) : -1;
        if (idx >= 0) selectKey = `gs${idx}`;
      }
      commitGradient(itemId);
      if (selectKey != null) ctx.onGradientStopSelect?.(itemId, selectKey);
    } else if (gs.mode === "gradient-stop" && gs.gradientStopKey != null) {
      // pure click on an existing stop handle — make it the active stop
      ctx.onGradientStopSelect?.(itemId, gs.gradientStopKey);
    }
    liveGradient.delete(itemId);
    scheduleRender();
    updateHoverCursor(lastMouse.x, lastMouse.y);
  };

  /** Apply one axis/center/radius move to the live preview: the pointer's
   *  board position maps back into LOCAL normalized coords (UNCLAMPED —
   *  the gradient axis is free, Illustrator/Inkscape style). The RADIUS
   *  handle is FREE to move anywhere: its position becomes the stored
   *  radius-end point AND sets the radius (the board-space distance to the
   *  center, normalized to the bounding-box diagonal) — the radius line
   *  and the radius circle follow the handle. */
  const applyGradientAxis = (
    item: ShapeItem,
    part: "start" | "end" | "center" | "radius",
    bx: number,
    by: number,
  ): void => {
    const live = liveGradient.get(item.id);
    if (!live) return;
    if (part === "radius") {
      const c = gradientLocalToBoard(item, live.center.x, live.center.y);
      const diag = Math.hypot(Math.abs(item.width), Math.abs(item.height));
      live.radius = diag > 0 ? Math.max(0, Math.hypot(bx - c.x, by - c.y) / diag) : 0;
      // the handle's own position — free, unclamped local coords
      live.radiusEnd = gradientBoardToLocal(item, bx, by);
      return;
    }
    const n = gradientBoardToLocal(item, bx, by);
    // UNCLAMPED — the gradient axis is FREE (Illustrator/Inkscape): its
    // endpoints and the radial center may sit anywhere on the board, far
    // outside the shape's own bounds
    const p = { x: n.x, y: n.y };
    if (part === "start") live.start = p;
    else if (part === "end") live.end = p;
    else live.center = p;
  };

  /** Axis/center/radius handle drag (the pointer drives gradientStart /
   *  gradientEnd / gradientCenter / gradientRadius through the preview). */
  const startGradientAxisGesture = (
    e: MouseEvent,
    item: ShapeItem,
    part: "start" | "end" | "center" | "radius",
  ): void => {
    const snapshot: ShapeItem = { ...item };
    beginGradientPreview(item);
    dragMoved = false;
    gesture = {
      mode: "gradient-axis",
      lastX: e.clientX,
      lastY: e.clientY,
      gradientItemId: item.id,
      gradientPart: part,
      gradientStartItem: snapshot,
    };
    canvas.style.cursor = "move";
    dragSession = trackMouseDrag({
      move: (ev) => {
        const gs = gesture;
        const part = gs?.gradientPart;
        if (!gs || gs.mode !== "gradient-axis" || !gs.gradientStartItem || !part) return;
        dragMoved = true;
        const p = screenToBoard(ev.clientX, ev.clientY);
        applyGradientAxis(gs.gradientStartItem, part, p.x, p.y);
        scheduleRender();
      },
      end: (reason) => endGradientGesture(reason),
    });
  };

  /** Apply one stop move to the live preview: project the pointer onto the
   *  axis (or the radius line) -> a 0..1 position. Boundary stops pin to
   *  exactly 0/1 (interior stops move freely along the line); the array
   *  re-sorts so it stays canonical. The stop is tracked by its id (seeded
   *  at gesture start when missing) so re-sorts cannot lose it. */
  const applyGradientStop = (item: ShapeItem, bx: number, by: number): void => {
    const gs = gesture;
    const live = liveGradient.get(item.id);
    if (!gs || gs.mode !== "gradient-stop" || !live || gs.gradientStopKey == null) return;
    const trackId = gs.gradientStopKey;
    const idx = live.stops.findIndex((s) => s.id === trackId);
    if (idx < 0) return;
    let t: number;
    if (shapeShadingOf(item) === "radial") {
      const { center, radiusEnd } = gradientRadialGeometry(item, live);
      t = projectOnSegment(bx, by, center.x, center.y, radiusEnd.x, radiusEnd.y);
    } else {
      const s = gradientLocalToBoard(item, live.start.x, live.start.y);
      const e = gradientLocalToBoard(item, live.end.x, live.end.y);
      t = projectOnSegment(bx, by, s.x, s.y, e.x, e.y);
    }
    t = clamp(t, 0, 1);
    if (idx === 0) t = 0;
    else if (idx === live.stops.length - 1) t = 1;
    live.stops[idx] = { ...live.stops[idx], position: t };
    live.stops.sort((a, b) => a.position - b.position);
    gs.gradientStopIndex = live.stops.findIndex((s) => s.id === trackId);
  };

  /** The previous stop-handle press (double-press = REMOVE, the color
   *  ramp's own removal language carried onto the board gizmo). */
  let lastStopPress: { itemId: string; key: string; x: number; y: number; at: number } | null = null;

  /** Stop-handle drag. `stop` grabs an existing stop — a DOUBLE-press on the
   *  same handle (within 500ms and the grab radius) REMOVES it instead (the
   *  ramp's double-click language, mirrored on the board; the gradient keeps
   *  its 2 anchor stops); `pending` (the add-on-line click) seeds the
   *  gesture with a freshly created stop that the mouseup commit persists —
   *  one op per gesture either way. */
  const startGradientStopGesture = (
    e: MouseEvent,
    item: ShapeItem,
    stop: { key: string; index: number } | null,
    pending?: { position: number; color: string },
  ): void => {
    const snapshot: ShapeItem = { ...item };
    const live = beginGradientPreview(item);
    let key: string;
    if (pending) {
      if (live.stops.length >= MAX_GRADIENT_STOPS) {
        liveGradient.delete(item.id); // cap reached — no gesture, nothing added
        return;
      }
      lastStopPress = null; // a fresh add resets the double-press memory
      key = newGradientStopId();
      live.stops.push({ id: key, position: clamp(pending.position, 0, 1), color: pending.color });
      live.stops.sort((a, b) => a.position - b.position);
    } else {
      const index = stop?.index ?? -1;
      const grabbed = index >= 0 && index < live.stops.length ? live.stops[index] : null;
      if (!grabbed) {
        liveGradient.delete(item.id);
        return;
      }
      key = grabbed.id ?? stop?.key ?? gradientStopKeyOf(grabbed, index);
      // DOUBLE-PRESS on the same handle = REMOVE the stop (the ramp's
      // language): only while more than the 2 anchors remain; a fresh
      // neighbor becomes the active stop through the select hook
      const prev = lastStopPress;
      lastStopPress = { itemId: item.id, key, x: e.clientX, y: e.clientY, at: Date.now() };
      if (
        prev != null &&
        prev.itemId === item.id &&
        prev.key === key &&
        Date.now() - prev.at <= 500 &&
        Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= 12
      ) {
        lastStopPress = null;
        if (live.stops.length > 2) {
          // filter by INDEX (legacy stops carry no id — the seeding below
          // has not run yet on this press)
          live.stops = live.stops.filter((_, i) => i !== index);
          live.stops.sort((a, b) => a.position - b.position);
          const neighborIdx = Math.min(index, live.stops.length - 1);
          const neighborKey = live.stops[neighborIdx]
            ? gradientStopKeyOf(live.stops[neighborIdx], neighborIdx)
            : `gs${neighborIdx}`;
          commitGradient(item.id);
          ctx.onGradientStopSelect?.(item.id, neighborKey);
          scheduleRender();
          return;
        }
        // only the 2 anchors remain — nothing removable; fall through to a
        // plain press (the gesture activates the stop like a single click)
      }
      // seed a local id so re-sorts can track the dragged stop even when the
      // authored stop had none (the commit's normalization drops it again)
      if (grabbed.id == null) live.stops[index] = { ...grabbed, id: key };
    }
    dragMoved = false;
    gesture = {
      mode: "gradient-stop",
      lastX: e.clientX,
      lastY: e.clientY,
      gradientItemId: item.id,
      gradientStopKey: key,
      gradientStopIndex: live.stops.findIndex((s) => s.id === key),
      gradientAddedStopId: pending ? key : undefined,
      gradientStartItem: snapshot,
    };
    canvas.style.cursor = "pointer";
    dragSession = trackMouseDrag({
      move: (ev) => {
        const gs = gesture;
        if (!gs || gs.mode !== "gradient-stop" || !gs.gradientStartItem) return;
        dragMoved = true;
        const p = screenToBoard(ev.clientX, ev.clientY);
        applyGradientStop(gs.gradientStartItem, p.x, p.y);
        scheduleRender();
      },
      end: (reason) => endGradientGesture(reason),
    });
  };

  // --------------------------------------------------------------------
  // Pointer / keyboard / wheel input
  // (the Delete/Escape paths call the action helpers defined below — they
  //  are only ever invoked after mount, when every const is initialized)
  // --------------------------------------------------------------------

  const onMouseDown = (e: MouseEvent): void => {
    if (destroyed) return;
    canvas.focus();
    // A second button pressed mid-gesture abandons the active gesture (the
    // source simply overwrote its pointerState — here the old session is
    // discarded and the new gesture takes over).
    if (gesture) dragSession?.cancel();
    lastMouse = { x: e.clientX, y: e.clientY };

    const state = ctx.getState();
    const bp = screenToBoard(e.clientX, e.clientY);
    const isPan = e.button === 1 || (e.button === 0 && spaceDown);

    if (isPan) {
      startPanGesture(e);
      e.preventDefault();
      return;
    }

    // Gradient gizmo handles (stop / axis endpoints / center / radius / line
    // body) — FIRST, before the resize/rotate handles (Illustrator/Inkscape:
    // the gradient annotator wins while a gradient shape is selected — its
    // handles sit where the lattice's edge handles would otherwise swallow
    // them) and before the item hit test: the gizmo handles sit ON the
    // shape, so the item drag would otherwise swallow them.
    const selected = effectiveSelected();
    const gradHit = hitTestGradient(bp.x, bp.y, selected);
    if (gradHit) {
      if (gradHit.kind === "stop") {
        startGradientStopGesture(e, selected[0], { key: gradHit.stopKey, index: gradHit.stopIndex });
      } else if (gradHit.kind === "line") {
        // add-on-click: the new stop seeds the gesture (committed on mouseup
        // even without movement — still one op per gesture)
        const item = selected[0];
        const gd = gradientDataOf(item);
        const color = gradientColorAt(gd.stops, gradHit.position, item.color);
        startGradientStopGesture(e, item, null, { position: gradHit.position, color });
      } else {
        startGradientAxisGesture(e, selected[0], gradHit.kind);
      }
      e.preventDefault();
      return;
    }

    // Check transform handles (rotate / resize) before hit-testing items.
    const handleHit = hitTestHandles(bp.x, bp.y, selected);
    if (handleHit === "rotate") {
      startRotateGesture(e, bp, state, selected);
      e.preventDefault();
      return;
    }
    if (handleHit) {
      startResizeGesture(e, bp, state, selected, handleHit);
      e.preventDefault();
      return;
    }

    // Hit test items (topmost first).
    const hit = hitTest(bp.x, bp.y, interactiveItems());
    if (hit) {
      // Immediate selection update (transient): clicking an unselected item
      // selects it (clearing first unless shift); shift-clicking a selected
      // item toggles it off. Clicking always starts a drag of the selection.
      const sel = new Set(state.selectedIds);
      if (!sel.has(hit.id)) {
        if (!e.shiftKey) sel.clear();
        sel.add(hit.id);
      } else if (e.shiftKey) {
        sel.delete(hit.id);
      }
      ctx.mutate((s) => {
        s.selectedIds = [...sel];
      });
      startDragGesture(e, bp);
    } else {
      // Empty space → clear (unless shift) + rubber-band select.
      if (!e.shiftKey && state.selectedIds.length > 0) {
        ctx.mutate((s) => {
          s.selectedIds = [];
        });
      }
      startRubberBandGesture(e, bp);
    }
    scheduleRender();
    e.preventDefault();
  };

  /** Hover cursor + pointer tracking (no gesture active). */
  const onMouseMove = (e: MouseEvent): void => {
    lastMouse = { x: e.clientX, y: e.clientY };
    if (gesture || destroyed) return;
    updateHoverCursor(e.clientX, e.clientY);
  };

  /** Double-click on an INTERIOR stop handle removes it (one op; the same
   *  rule as the engine's removeShapeGradientStop — the gradient keeps its
   *  2 anchor stops). */
  const onDoubleClick = (e: MouseEvent): void => {
    if (destroyed || gesture) return;
    const selected = effectiveSelected();
    const bp = screenToBoard(e.clientX, e.clientY);
    const hit = hitTestGradient(bp.x, bp.y, selected);
    if (!hit || hit.kind !== "stop") return;
    const item = selected[0];
    const gd = gradientDataOf(item);
    if (gd.stops.length <= 2) return;
    if (hit.stopIndex === 0 || hit.stopIndex === gd.stops.length - 1) return;
    const stops = gd.stops.filter((_, i) => i !== hit.stopIndex).map((s) => ({ ...s }));
    const state = ctx.getState();
    const items = state.items.map((it) => (it.id === item.id ? { ...it, gradient: stops } : it));
    ctx.execute({ type: "SetItems", items, selectedIds: [...state.selectedIds] });
    e.preventDefault();
  };

  /** RIGHT-CLICK on the gradient gizmo: the hit POINT becomes the ACTIVE one
   *  (selectable — the same highlight the ramp's active thumb carries) and a
   *  CONTEXT MENU of the gradient point's commands opens (make active, add a
   *  point before/after, REMOVE — the same removal rules as the ramp: any
   *  point while more than the 2 anchors remain). The gizmo LINE's body
   *  offers "add point here". preventDefault keeps the shell's dock menu
   *  from opening over the gizmo's own commands. */
  const onContextMenu = (e: MouseEvent): void => {
    if (destroyed) return;
    const selected = effectiveSelected();
    const bp = screenToBoard(e.clientX, e.clientY);
    const hit = hitTestGradient(bp.x, bp.y, selected);
    if (!hit) return; // not a gizmo part — the shell's dock menu takes it
    e.preventDefault();
    e.stopPropagation();
    const item = selected[0];
    const gd = gradientDataOf(item);
    const state = ctx.getState();
    /** ONE SetItems write replacing the item's stops (the same direct-write
     *  shape the gizmo gestures use). */
    const writeStops = (stops: ShapeGradientStop[], selectKey: string | null): void => {
      const items = state.items.map((it) => (it.id === item.id ? { ...it, gradient: stops } : it));
      ctx.execute({ type: "SetItems", items, selectedIds: [...state.selectedIds] });
      if (selectKey != null) ctx.onGradientStopSelect?.(item.id, selectKey);
    };
    if (hit.kind === "line") {
      // the axis line's body — offer "add a point here" (a command row,
      // not an immediate write: right-click is a menu gesture)
      if (gd.stops.length >= MAX_GRADIENT_STOPS) return;
      const position = clamp(hit.position, 0, 1);
      const entries: PopupMenuEntry[] = [
        {
          label: "Add point here",
          hint: `${Math.round(position * 100)}% along the line`,
          disabled: gd.stops.length >= MAX_GRADIENT_STOPS,
          run: () => {
            const color = gradientColorAt(gd.stops, position, item.color);
            const stop: ShapeGradientStop = {
              id: newGradientStopId(),
              position,
              color,
            };
            const next = [...gd.stops.map((s) => ({ ...s })), stop].sort((a, b) => a.position - b.position);
            const idx = next.findIndex((s) => s.id === stop.id);
            writeStops(next, `gs${idx}`);
          },
        },
      ];
      openPopupMenu(e.clientX, e.clientY, entries);
      return;
    }
    if (hit.kind !== "stop") return; // endpoint/center/radius handles — the gizmo drags them
    const index = hit.stopIndex;
    const stopKey = hit.stopKey;
    // the right-pressed point becomes the ACTIVE one (the highlight the
    // ramp mirrors)
    ctx.onGradientStopSelect?.(item.id, stopKey);
    const removable = gd.stops.length > 2;
    /** Add a point between `index` and its neighbor on the `dir` side
     *  (midpoint position, interpolated color). */
    const addBeside = (dir: -1 | 1): void => {
      if (gd.stops.length >= MAX_GRADIENT_STOPS) return;
      const at = gd.stops[Math.max(0, Math.min(gd.stops.length - 1, index))];
      const neighbor = gd.stops[Math.max(0, Math.min(gd.stops.length - 1, index + dir))];
      const position = clamp((at.position + neighbor.position) / 2, 0, 1);
      const stop: ShapeGradientStop = {
        id: newGradientStopId(),
        position,
        color: gradientColorAt(gd.stops, position, item.color),
      };
      const next = [...gd.stops.map((s) => ({ ...s })), stop].sort((a, b) => a.position - b.position);
      const idx = next.findIndex((s) => s.id === stop.id);
      writeStops(next, `gs${idx}`);
    };
    const entries: PopupMenuEntry[] = [
      {
        label: "Add point before",
        hint: "midpoint toward the previous point",
        disabled: gd.stops.length >= MAX_GRADIENT_STOPS,
        run: () => addBeside(-1),
      },
      {
        label: "Add point after",
        hint: "midpoint toward the next point",
        disabled: gd.stops.length >= MAX_GRADIENT_STOPS,
        run: () => addBeside(1),
      },
      { kind: "sep" },
      {
        label: "Remove point",
        hint: removable ? undefined : "a gradient keeps at least 2 points",
        danger: true,
        disabled: !removable,
        run: () => {
          const next = gd.stops.filter((_, i) => i !== index).map((s) => ({ ...s }));
          const neighborIdx = Math.min(index, next.length - 1);
          const neighborKey = next[neighborIdx]
            ? (next[neighborIdx].id ?? `gs${neighborIdx}`)
            : `gs${neighborIdx}`;
          writeStops(next, neighborKey);
        },
      },
    ];
    openPopupMenu(e.clientX, e.clientY, entries);
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed) return;
    if (e.key === " ") {
      spaceDown = true;
      canvas.style.cursor = "grab";
      e.preventDefault();
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      deleteSelected();
      e.preventDefault();
    }
    if (e.key === "Escape") {
      clearSelection();
    }
    // Arrow keys nudge selected items (discrete keypresses — one undoable
    // MoveShapes per press, like the source's nudge).
    const step = e.shiftKey ? 10 : 1;
    let dx = 0, dy = 0;
    if (e.key === "ArrowLeft") dx = -step;
    if (e.key === "ArrowRight") dx = step;
    if (e.key === "ArrowUp") dy = -step;
    if (e.key === "ArrowDown") dy = step;
    if (dx !== 0 || dy !== 0) {
      const st = ctx.getState();
      const moves = effectiveItems()
        .filter((it) => st.selectedIds.includes(it.id))
        .map((it) => ({ id: it.id, x: it.x + dx, y: it.y + dy }));
      if (moves.length > 0) {
        ctx.execute({ type: "MoveShapes", moves });
      }
      e.preventDefault();
    }
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === " ") {
      spaceDown = false;
      canvas.style.cursor = "";
    }
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const st = ctx.getState();
    if (e.ctrlKey || e.metaKey) {
      // Zoom toward cursor.
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const oldZoom = st.view.zoom;
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      const newZoom = clamp(oldZoom * delta, MIN_ZOOM, MAX_ZOOM);
      const panX = mx - (mx - st.view.panX) * (newZoom / oldZoom);
      const panY = my - (my - st.view.panY) * (newZoom / oldZoom);
      ctx.mutate((s) => {
        s.view = { panX, panY, zoom: newZoom };
      });
    } else {
      // Pan.
      ctx.mutate((s) => {
        s.view = { ...s.view, panX: s.view.panX - e.deltaX, panY: s.view.panY - e.deltaY };
      });
    }
  };

  canvas.addEventListener("mousedown", onMouseDown);
  canvas.addEventListener("mousemove", onMouseMove);
  canvas.addEventListener("dblclick", onDoubleClick);
  canvas.addEventListener("contextmenu", onContextMenu);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      // REDRAW SYNCHRONOUSLY when the bitmap was just resized. Assigning
      // canvas.width clears it, and a rAF-deferred redraw would leave the
      // cleared bitmap painted for one frame — the board visibly flickered
      // on every dock-resize step. ResizeObserver callbacks run after layout
      // but BEFORE paint, so a synchronous render() here is flicker-free.
      if (updateCanvasSize()) render();
    });
    resizeObserver.observe(wrapper);
  }

  // --------------------------------------------------------------------
  // Actions (exposed via onReady; programmatic paths only)
  // --------------------------------------------------------------------

  /** Add a shape at the view center with a random offset, then select it
   *  (source playground addShape behavior). */
  const addShapeAtCenter = (type: ShapeType): void => {
    const st = ctx.getState();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    // Canvas px → board coords for the center.
    const cx = (w / 2 - st.view.panX) / st.view.zoom;
    const cy = (h / 2 - st.view.panY) / st.view.zoom;
    // Random offset near the center.
    const offX = (Math.random() - 0.5) * 140;
    const offY = (Math.random() - 0.5) * 140;
    const color = SHAPE_COLORS[Math.floor(Math.random() * SHAPE_COLORS.length)];
    const id = ctx.nextShapeId();
    const shape: ShapeItem = {
      id,
      type,
      x: cx + offX,
      y: cy + offY,
      width: DEFAULT_SHAPE_SIZE,
      height: DEFAULT_SHAPE_SIZE,
      rotation: 0,
      color,
      pivotX: 0.5,
      pivotY: 0.5,
      minWidth: 0,
      minHeight: 0,
      maxWidth: 0,
      maxHeight: 0,
    };
    const res = ctx.execute({ type: "AddShape", shape });
    if (!res.ok) return;
    ctx.mutate((s) => {
      s.selectedIds = [id];
    });
  };

  /** Remove every selected shape as one operation. */
  const deleteSelected = (): void => {
    const ids = [...ctx.getState().selectedIds];
    if (ids.length === 0) return;
    ctx.execute({ type: "RemoveShapes", ids });
  };

  /** Fit the view to the given items (source fitToItems: padding 60, zoom
   *  cap 5, setView clamps zoom into [MIN_ZOOM, MAX_ZOOM]). */
  const fitToItems = (items: ShapeItem[]): void => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const item of items) {
      const latt = getGlobalLattice(item);
      minX = Math.min(minX, latt.x);
      minY = Math.min(minY, latt.y);
      maxX = Math.max(maxX, latt.x + latt.w);
      maxY = Math.max(maxY, latt.y + latt.h);
    }
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const bw = maxX - minX + FIT_PADDING * 2;
    const bh = maxY - minY + FIT_PADDING * 2;
    const zoom = clamp(Math.min(w / bw, h / bh, FIT_ZOOM_CAP), MIN_ZOOM, MAX_ZOOM);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    ctx.mutate((s) => {
      s.view = { panX: w / 2 - cx * zoom, panY: h / 2 - cy * zoom, zoom };
    });
  };

  /** Clear the selection (transient — no history entry). */
  const clearSelection = (): void => {
    ctx.mutate((s) => {
      s.selectedIds = [];
    });
  };

  /** Multiplicative zoom step for the zoom in/out buttons (source feel). */
  const ZOOM_STEP = 1.2;

  /** Set the zoom to `targetZoom` keeping the board point under the CANVAS
   *  CENTER fixed (the same math as the wheel zoom, anchored mid-view —
   *  used by the zoom buttons / percentage input of a tools dock). */
  const zoomAtCenter = (targetZoom: number): void => {
    const st = ctx.getState();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const oldZoom = st.view.zoom;
    const newZoom = clamp(targetZoom, MIN_ZOOM, MAX_ZOOM);
    if (newZoom === oldZoom) return;
    const cx = (w / 2 - st.view.panX) / oldZoom;
    const cy = (h / 2 - st.view.panY) / oldZoom;
    ctx.mutate((s) => {
      s.view = { panX: w / 2 - cx * newZoom, panY: h / 2 - cy * newZoom, zoom: newZoom };
    });
  };

  const actions: BoardViewActions = {
    addShapeAtCenter,
    deleteSelected,
    zoomToFit: () => {
      const st = ctx.getState();
      if (st.items.length === 0) {
        ctx.mutate((s) => {
          s.view = { panX: 0, panY: 0, zoom: 1 };
        });
        return;
      }
      fitToItems(st.items);
    },
    zoomToFitSelection: () => {
      const selected = effectiveSelected();
      if (selected.length === 0) {
        actions.zoomToFit();
        return;
      }
      fitToItems(selected);
    },
    zoomIn: () => zoomAtCenter(ctx.getState().view.zoom * ZOOM_STEP),
    zoomOut: () => zoomAtCenter(ctx.getState().view.zoom / ZOOM_STEP),
    setZoomPercent: (percent) => zoomAtCenter(percent / 100),
    resetView: () => {
      // 1:1 with the CONTENT bounds centered (origin when the board is empty)
      const st = ctx.getState();
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      let cx = 0;
      let cy = 0;
      if (st.items.length > 0) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const item of st.items) {
          const latt = getGlobalLattice(item);
          minX = Math.min(minX, latt.x);
          minY = Math.min(minY, latt.y);
          maxX = Math.max(maxX, latt.x + latt.w);
          maxY = Math.max(maxY, latt.y + latt.h);
        }
        cx = (minX + maxX) / 2;
        cy = (minY + maxY) / 2;
      }
      ctx.mutate((s) => {
        s.view = { panX: w / 2 - cx, panY: h / 2 - cy, zoom: 1 };
      });
    },
    viewportSize: () => ({ width: canvas.clientWidth, height: canvas.clientHeight }),
    clearSelection,
  };

  // --------------------------------------------------------------------
  // Mount
  // --------------------------------------------------------------------

  updateCanvasSize();
  onReady?.(actions);

  const unsubState = ctx.onStateChange(() => {
    if (!destroyed) scheduleRender();
  });

  render();

  return () => {
    if (destroyed) return;
    destroyed = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    dragSession?.cancel();
    dragSession = null;
    gesture = null;
    liveGradient.clear();
    resizeObserver?.disconnect();
    resizeObserver = null;
    canvas.removeEventListener("mousedown", onMouseDown);
    canvas.removeEventListener("mousemove", onMouseMove);
    canvas.removeEventListener("dblclick", onDoubleClick);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("keydown", onKeyDown);
    minimapEl.removeEventListener("mousedown", onMinimapMouseDown);
    window.removeEventListener("keyup", onKeyUp);
    unsubState();
    host.replaceChildren();
    onReady?.(null);
  };
}
