/**
 * Reusable UI (vanilla) — Color Wheel (multi-shape picker)
 * ==========================================================
 * A faithful port of the standalone ColorWheelPicker: a hue wheel
 * surrounding a configurable inner selection shape (triangle / square /
 * disk / none), canvas-rendered, pointer + keyboard driven,
 * framework-independent.
 *
 * CONTEXT CONTRACT (the component owns NO state):
 *   - the COLOR lives in the context (`getColor` / `setColor`): every
 *     marker move writes through `setColor`, with ONE coalescing token per
 *     pointer gesture (one drag = one undo step);
 *   - the OPTIONS (shape / size / wheelThickness / wheelSpacing /
 *     rotateShape) come from `getOptions` + `onOptionsChange` (the app's
 *     settings) and may change live — the component re-reads, resizes and
 *     re-renders. Editor-only bridges (no options half) get the original
 *     component's constructor defaults.
 *
 * ----------------------------------------------------------------------------
 * GEOMETRY (options in CSS px; clamped like the original constructor:
 * size >= 40, wheelThickness >= 4, wheelSpacing >= 0)
 * ----------------------------------------------------------------------------
 *   `size`            — diameter of the inner shape's bounding circle.
 *   `wheelSpacing`    — gap between the inner shape and the wheel's inner
 *                       edge.
 *   `wheelThickness`  — radial thickness of the hue ring.
 *
 *   innerR       = size / 2
 *   wheelInnerR  = innerR + wheelSpacing
 *   wheelOuterR  = wheelInnerR + wheelThickness
 *   total        = wheelOuterR * 2  (full component size in CSS px)
 *   cx = cy      = total / 2         (wheel is centered on the inner shape)
 *
 * The canvas backing store is total × dpr with a dpr transform (original
 * behavior). The DISPLAYED size is min(total, wrapper width, wrapper
 * height) — the wheel never grows beyond its natural size and shrinks to
 * fit the dock cell. Pointer math scales through getBoundingClientRect,
 * so interaction is unaffected by the display scaling.
 *
 * ----------------------------------------------------------------------------
 * HUE MAPPING
 * ----------------------------------------------------------------------------
 *   Hue 0° (red) is at the top (12 o'clock), increasing clockwise.
 *   Canvas y-axis is inverted (+y is down) so "clockwise" on screen equals
 *   increasing canvas angle.
 *
 *     angle(hue)  = -π/2 + hue * π/180            (canvas radians)
 *     hue(point)  = atan2(dx, -dy) in degrees     (0 = top, clockwise)
 *
 * ----------------------------------------------------------------------------
 * INNER SHAPE COLOR MAPPINGS (hue from the wheel, fixed)
 * ----------------------------------------------------------------------------
 *   triangle — Vertices: A = top (S=0, V=1, white), B = bottom-right
 *              (S=1, V=1, pure hue), C = bottom-left (V=0, black).
 *              For an interior point P = α·A + β·B + γ·C with α+β+γ=1:
 *                 V = α + β
 *                 S = β / V   (when V > 0; S is undefined at the black vertex)
 *              Inverse:
 *                 α = V·(1 − S),  β = S·V,  γ = 1 − V
 *
 *   square   — Inscribed square (side = innerR · √2) inside the inner
 *              circle. x → saturation (0..1, left → right), y → value
 *              (1..0, top → bottom).
 *
 *   disk     — Same saturation×value gradient as the square over the
 *              circumscribing square, clipped to a circle — the same flat
 *              2D color layout as the square (white left, pure hue right,
 *              black bottom) rather than a radial pattern from the center.
 *
 *   none     — Only the wheel renders; the inner area shows the current
 *              solid color and is not interactive.
 *
 * ----------------------------------------------------------------------------
 * RENDERING STRATEGY (original 1:1)
 * ----------------------------------------------------------------------------
 *   A single <canvas> renders the whole component:
 *     1. Hue wheel   — conic gradient (start −π/2, 15° stops, even-odd
 *                      annulus fill; 720 half-degree segments as the
 *                      fallback) — cached per (total, dpr).
 *     2. Inner shape — triangle: per-pixel barycentric renderer with 2×2
 *                      supersampling, composited via a temp canvas +
 *                      drawImage (respects the dpr transform); square/disk:
 *                      three stacked canvas gradients. Cached per
 *                      (shape, total, dpr, hue, rotation).
 *     3. Markers     — hue marker on the wheel ring mid-radius; inner
 *                      marker at the selected (S, V) position. Re-drawn
 *                      every frame (cheap).
 *
 *   `rotateShape` rotates the inner shape so its pure-hue feature tracks
 *   the wheel hue (triangle: pure-hue vertex B, −120°; square/disk: the
 *   S=1 V=1 corner, −45°).
 *
 *   Keyboard: Left/Right = hue −/+ (Ctrl+Left/Right = saturation −/+,
 *   Shift = ×10), Up/Down = value +/− (hue when shape "none"),
 *   Home/End = hue 0/360.
 *
 * Architecture position: shared/reusable-ui/vanilla/colors (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/color.css";
import { hsvToHex, hsvToRgb, type Hsv } from "@shared/domain-foundation";
import { hexToHsvMem, rememberHueSat } from "./hue-memory";
import { drawUnifiedThumb } from "./thumb";
import type {
  ColorEditorContext,
  ColorOptionsContext,
  ColorWheelOptions,
  ColorWheelShape,
} from "./context";
import { applyStyles, el } from "../docking/dom";

/** The original component's constructor defaults (also the fallback when
 *  the mount site provides no options half of the contract). */
const DEFAULTS: ColorWheelOptions = {
  shape: "triangle",
  size: 180,
  wheelThickness: 24,
  wheelSpacing: 8,
  rotateShape: false,
  snap: false,
  gridStyle: "lines",
  shapeSnap: false,
  shapeGridStyle: "lines",
};

const SHAPES: ReadonlySet<string> = new Set(["triangle", "square", "disk", "none"]);

/** The snap grid's divisions around the wheel (24 = every 15°, a fine
 *  ruler-like polar grid — the hue ring's natural subdivision). */
const SNAP_DIVISIONS = 24;

/** SUB grid steps between the hue ring's MAIN ticks (2 → a lighter tick at
 *  every 7.5°; 1/0 = none) — the ring's share of the house main+sub grid
 *  language. The sub ticks are SNAP TARGETS TOO: snapping locks onto the
 *  full drawn lattice, main and sub alike. */
const RING_GRID_SUB = 2;

/** Snap a hue (degrees) to the nearest grid line — MAIN or SUB: with a sub
 *  ring grid (`sub` > 1) the targets include every SUB tick between the
 *  main ones, so a snapped pick can land on any drawn grid node. */
function snapHue(hue: number, sub = 1): number {
  const divisions = sub > 1 ? SNAP_DIVISIONS * sub : SNAP_DIVISIONS;
  const step = 360 / divisions;
  return (Math.round(hue / step) * step) % 360;
}

/** The inner-shape snap grid's divisions per axis (4 → S/V steps of 1/4). */
const SHAPE_GRID_STEPS = 4;

/** The disk shape grid's radial spokes (every 45°). */
const DISK_SPOKES = 8;

/** The SQUARE grid's symmetry axes (every 45° — the 4 corner diagonals +
 *  the 4 edge-midpoint medians; the square's own D4 symmetry directions). */
const SQUARE_AXES = 8;

/** The TRIANGLE grid's symmetry axes (the 3 medians — centroid→vertex and
 *  on through the opposite edge midpoint; 6 rays at 120°). */
const TRIANGLE_AXES = 3;

/** Wheel geometry in CSS px (derived from the current options). */
interface Geometry {
  /** Inner shape bounding radius (= size / 2). */
  innerR: number;
  /** Inner edge of the hue wheel. */
  wheelInnerR: number;
  /** Outer edge of the hue wheel. */
  wheelOuterR: number;
  /** Total component size in CSS px. */
  total: number;
  /** Center x in CSS px. */
  cx: number;
  /** Center y in CSS px. */
  cy: number;
}

/** Clamp a number to [min, max] (original helper). */
function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Normalize an angle to [0, 360) (original helper). */
function clampHue(h: number): number {
  return ((h % 360) + 360) % 360;
}

/** The current device pixel ratio (1 outside the browser). */
function getDpr(): number {
  return (typeof window !== "undefined" && window.devicePixelRatio) || 1;
}

/**
 * Rotate a point `(p.x, p.y)` around the center `(cx, cy)` by `angle`
 * radians (0 = top / 12 o'clock, increasing clockwise).
 */
function rotatePoint(
  p: { x: number; y: number },
  cx: number,
  cy: number,
  angle: number,
): { x: number; y: number } {
  if (angle === 0) return p;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = p.x - cx;
  const dy = p.y - cy;
  // Standard 2D rotation. In canvas coordinates (y-down), a positive angle
  // rotates clockwise when using this matrix.
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

/**
 * Mount the color wheel into `host`. `ctx` is the wheel's context contract
 * (`ColorWheelContext`); the options half is accepted as optional so
 * editor-only bridges keep compiling — the original defaults then apply.
 * Returns the dispose function.
 */
export function mountColorWheel(
  ctx: ColorEditorContext & Partial<ColorOptionsContext<ColorWheelOptions>>,
  host: HTMLElement,
): () => void {
  let destroyed = false;

  /** Effective options (re-read on onOptionsChange; clamped like the
   *  original constructor). */
  const readOptions = (): ColorWheelOptions => {
    const raw = ctx.getOptions ? ctx.getOptions() : DEFAULTS;
    const clampSub = (v: number | undefined, fallback: number): number =>
      Math.max(0, Math.min(12, Math.round(v ?? fallback)));
    return {
      shape: SHAPES.has(raw.shape) ? raw.shape : DEFAULTS.shape,
      size: Math.max(40, raw.size ?? DEFAULTS.size),
      wheelThickness: Math.max(4, raw.wheelThickness ?? DEFAULTS.wheelThickness),
      wheelSpacing: Math.max(0, raw.wheelSpacing ?? DEFAULTS.wheelSpacing),
      rotateShape: raw.rotateShape ?? DEFAULTS.rotateShape,
      snap: raw.snap ?? DEFAULTS.snap,
      gridStyle: raw.gridStyle === "dots" ? "dots" : "lines",
      shapeSnap: raw.shapeSnap ?? DEFAULTS.shapeSnap,
      shapeGridStyle: raw.shapeGridStyle === "dots" ? "dots" : "lines",
      shapeGridSubdivisions: clampSub(raw.shapeGridSubdivisions, 2),
      ringGridSubdivisions: clampSub(raw.ringGridSubdivisions, RING_GRID_SUB),
    };
  };
  let options = readOptions();

  /** ONE coalescing token per continuous pointer gesture (one undo step). */
  let dragToken: string | null = null;
  let pointerState: { type: "wheel" | "inner"; pointerId: number } | null = null;
  let renderScheduled = false;

  // ---- Ctrl TEMP snapping (live grid visibility during a drag) ----
  // While dragging, holding Ctrl temporarily snaps the pick AND shows the
  // corresponding grid even when its "always snap" option is off. The two
  // flags below are set from each pointer event's ctrlKey and cleared on
  // drag end; the render pass consults them (both grids are drawn OUTSIDE
  // the cached layers, so a mid-drag toggle never invalidates a cache).
  let liveRingGrid = false;
  let liveShapeGrid = false;

  // ---- exact-value cache + sticky hue (drag stability) ----
  // EXACT PATH: when the bridge exposes the store's exact HSV floats
  // (`getExactHsv`), they are the source of truth — no hex parse, no
  // 8-bit RGB quantization wobble (a lightness drag on the ranges must not
  // shake this wheel's hue marker; the store keeps hue as an exact float).
  // FALLBACK PATH (editor-only bridges): every pointer move derives HSV from
  // the CURRENT color — re-parsing the QUANTIZED hex the previous move wrote
  // drifts s/v/h a little each frame (the classic round-trip instability:
  // the marker "shivers" and near-black colors wander between hues). The
  // cache returns the EXACT floats of the last write while the context still
  // carries the hex that write produced; external changes (swatches, other
  // editors) fall through to a fresh parse. The STICKY HUE (a module-level
  // memory shared by every color component — instances come and go with
  // dock re-renders) additionally survives degenerate colors (black / gray /
  // white parse as h=0 = red): dragging up from black returns to the last
  // meaningful hue instead of jumping to red.
  let hsvCache: { hex: string; hsv: Hsv } | null = null;

  /** Read the current color as HSV — the store's EXACT floats when the
   *  bridge has them, else the exact last-written floats when the context
   *  still carries our hex, else a fresh (hue-sticky) parse. */
  const readHsv = (): Hsv => {
    const exact = ctx.getExactHsv ? ctx.getExactHsv() : null;
    if (exact != null) {
      hsvCache = { hex: ctx.getColor(), hsv: exact };
      return exact;
    }
    const hex = ctx.getColor();
    if (hsvCache != null && hsvCache.hex === hex) return hsvCache.hsv;
    const hsv = hexToHsvMem(hex);
    hsvCache = { hex, hsv };
    return hsv;
  };

  // ---- DOM: a flex-centered wrapper filling the host + the canvas ----
  const wrapper = el("div", { class: "col-wheel" });
  const canvas = el("canvas", {
    class: "col-wheel-canvas",
    role: "application",
    "aria-label": "Color wheel picker. Use arrow keys to adjust hue, saturation, and value.",
    tabindex: "0",
  });
  wrapper.appendChild(canvas);
  host.replaceChildren(wrapper);

  const g = canvas.getContext("2d");
  if (!g) throw new Error("color-wheel: 2D context unavailable");

  /** Cached hue wheel canvas (only depends on geometry + dpr). */
  let wheelCache: HTMLCanvasElement | null = null;
  let wheelCacheCtx: CanvasRenderingContext2D | null = null;
  let wheelCacheKey = "";

  /** Cached inner-shape canvas (depends on shape, size, dpr, hue, rotation). */
  let innerCache: HTMLCanvasElement | null = null;
  let innerCacheCtx: CanvasRenderingContext2D | null = null;
  let innerCacheKey = "";

  // --------------------------------------------------------------------------
  // Geometry + sizing
  // --------------------------------------------------------------------------

  const getGeometry = (): Geometry => {
    const innerR = options.size / 2;
    const wheelInnerR = innerR + options.wheelSpacing;
    const wheelOuterR = wheelInnerR + options.wheelThickness;
    const total = wheelOuterR * 2;
    return { innerR, wheelInnerR, wheelOuterR, total, cx: total / 2, cy: total / 2 };
  };

  /** Natural-size refresh: backing store = total × dpr with the dpr
   *  transform (original updateCanvasSize); `render` then fits the DISPLAY
   *  size to the dock cell. */
  const updateCanvasSize = (geom: Geometry, dpr: number): void => {
    applyStyles(canvas, { width: `${geom.total}px`, height: `${geom.total}px` });
    canvas.width = Math.round(geom.total * dpr);
    canvas.height = Math.round(geom.total * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const invalidateWheelCache = (): void => {
    wheelCacheKey = "";
  };

  const invalidateInnerCache = (): void => {
    innerCacheKey = "";
  };

  /** ResizeObserver callback (the wrapper's box changed, or the DPR
   *  changed): the backing store is re-derived inside render (its keys
   *  include total + dpr, so caches refresh automatically). */
  const handleResize = (): void => {
    if (destroyed) return;
    scheduleRender();
  };

  // --------------------------------------------------------------------------
  // Rendering
  // --------------------------------------------------------------------------

  const scheduleRender = (): void => {
    if (destroyed || renderScheduled) return;
    renderScheduled = true;
    requestAnimationFrame(() => {
      renderScheduled = false;
      if (!destroyed) render();
    });
  };

  const render = (): void => {
    if (destroyed) return;
    const w = wrapper.clientWidth;
    const h = wrapper.clientHeight;
    if (w <= 0 || h <= 0) return; // dock not laid out yet
    const geom = getGeometry();
    const dpr = getDpr();

    // Self-heal the backing store (options change, DPR change, …).
    const backing = Math.round(geom.total * dpr);
    if (canvas.width !== backing || canvas.height !== backing) {
      canvas.width = backing;
      canvas.height = backing;
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Dock-aware display size: never larger than the natural size, never
    // larger than the dock cell; uniform scale (pointer math follows the
    // bounding rect, so interaction is unaffected).
    const display = Math.min(geom.total, w, h);
    applyStyles(canvas, { width: `${display}px`, height: `${display}px` });

    const hsv = readHsv();
    g.clearRect(0, 0, geom.total, geom.total);
    renderWheel(geom, dpr);
    renderInner(geom, dpr, hsv);
    renderMarkers(geom, hsv);
    updateAria();
  };

  // ---- Hue wheel ----------------------------------------------------------

  const renderWheel = (geom: Geometry, dpr: number): void => {
    const key = `wheel-${geom.total}-${dpr}-${options.snap}-${options.gridStyle}-${options.ringGridSubdivisions ?? 2}`;
    if (key !== wheelCacheKey || !wheelCache || !wheelCacheCtx) {
      if (!wheelCache) wheelCache = el("canvas");
      if (!wheelCacheCtx) wheelCacheCtx = wheelCache.getContext("2d");
      const cacheCtx = wheelCacheCtx;
      if (cacheCtx) {
        const backing = Math.round(geom.total * dpr);
        if (wheelCache.width !== backing) {
          wheelCache.width = backing;
          wheelCache.height = backing;
        }
        cacheCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        cacheCtx.clearRect(0, 0, geom.total, geom.total);
        drawWheelTo(cacheCtx, geom);
        wheelCacheKey = key;
      }
    }
    const cache = wheelCache;
    if (cache) g.drawImage(cache, 0, 0, geom.total, geom.total);

    // Ctrl TEMP snapping (ring): while options.snap is off, a Ctrl-held
    // ring drag shows the same polar grid LIVE — drawn outside the cached
    // wheel layer (like the markers) so a mid-drag toggle never
    // invalidates the cache.
    if (!options.snap && liveRingGrid) {
      drawSnapGridTo(g, geom);
    }
  };

  /**
   * Draw the hue wheel directly into a target context. Uses a conic
   * gradient for a perfectly smooth, seamless hue transition (no visible
   * segment seams). Falls back to many fine arc segments if the
   * ConicGradient API is unavailable.
   */
  const drawWheelTo = (target: CanvasRenderingContext2D, geom: Geometry): void => {
    const { cx, cy, wheelInnerR, wheelOuterR } = geom;
    const inner = Math.max(0.5, wheelInnerR);
    const outer = Math.max(inner + 0.5, wheelOuterR);

    if (typeof target.createConicGradient === "function") {
      // Conic gradient: start at top (-π/2), hue 0 (red), going clockwise.
      const startAngle = -Math.PI / 2;
      const grad = target.createConicGradient(startAngle, cx, cy);
      // 24 stops (every 15°) are enough for a perceptually smooth spectrum.
      for (let h = 0; h <= 360; h += 15) {
        grad.addColorStop(h / 360, `hsl(${h % 360}, 100%, 50%)`);
      }
      grad.addColorStop(1, "hsl(0, 100%, 50%)");
      // Fill the annulus (outer circle minus inner circle) using even-odd.
      target.beginPath();
      target.arc(cx, cy, outer, 0, Math.PI * 2);
      target.arc(cx, cy, inner, 0, Math.PI * 2, true);
      target.fillStyle = grad;
      target.fill("evenodd");
    } else {
      // Fallback: 720 half-degree segments for a near-smooth wheel.
      const segments = 720;
      for (let i = 0; i < segments; i++) {
        const a0 = -Math.PI / 2 + (i / segments) * Math.PI * 2;
        const a1 = -Math.PI / 2 + ((i + 1) / segments) * Math.PI * 2;
        target.beginPath();
        target.arc(cx, cy, outer, a0, a1);
        target.arc(cx, cy, inner, a1, a0, true);
        target.closePath();
        target.fillStyle = `hsl(${(i / segments) * 360}, 100%, 50%)`;
        target.fill();
      }
    }
    // the SNAP GRID rides ON the ring ("always snap to grid" + its style):
    // LINES = radial ticks crossing the ring at every grid division,
    // DOTS = a dot at the ring's mid-radius at every division. Drawn into the
    // cached wheel layer (its key includes snap + gridStyle).
    if (options.snap) {
      drawSnapGridTo(target, geom);
    }
  };

  /** The polar snap grid over the hue ring (see options.snap / gridStyle) —
   *  the house MAIN + SUB grid language: MAIN ticks at every SNAP_DIVISIONS
   *  division, plus a lighter/thinner SUB tick between the main ones when
   *  ringGridSubdivisions > 1. The sub ticks are SNAP TARGETS TOO (the full
   *  drawn lattice is the target set), exactly like the color circle's and
   *  the board's sub grids. DOTS mode: a bigger dot at the main divisions'
   *  mid-radius, smaller dots at the sub divisions. */
  const drawSnapGridTo = (target: CanvasRenderingContext2D, geom: Geometry): void => {
    const { cx, cy, wheelInnerR, wheelOuterR } = geom;
    const midR = (wheelInnerR + wheelOuterR) / 2;
    const sub = Math.max(1, Math.round(options.ringGridSubdivisions ?? RING_GRID_SUB));
    target.save();
    const ringTick = (i: number, count: number, isMain: boolean): void => {
      const a = -Math.PI / 2 + (i / count) * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      if (options.gridStyle === "lines") {
        if (isMain) {
          target.strokeStyle = "rgba(255, 255, 255, 0.6)";
          target.lineWidth = 1;
        } else {
          target.strokeStyle = "rgba(255, 255, 255, 0.32)";
          target.lineWidth = 0.75;
        }
        target.beginPath();
        target.moveTo(cx + cos * wheelInnerR, cy + sin * wheelInnerR);
        target.lineTo(cx + cos * wheelOuterR, cy + sin * wheelOuterR);
        target.stroke();
      } else {
        target.beginPath();
        target.fillStyle = isMain ? "rgba(255, 255, 255, 0.7)" : "rgba(255, 255, 255, 0.4)";
        target.arc(cx + cos * midR, cy + sin * midR, isMain ? 1.4 : 0.9, 0, Math.PI * 2);
        target.fill();
      }
    };
    if (sub <= 1) {
      for (let i = 0; i < SNAP_DIVISIONS; i++) ringTick(i, SNAP_DIVISIONS, true);
    } else {
      const total = SNAP_DIVISIONS * sub;
      for (let i = 0; i < total; i++) ringTick(i, total, i % sub === 0);
    }
    target.restore();
  };

  /**
   * The snap grid over the INNER shape (see options.shapeSnap /
   * shapeGridStyle / shapeGridSubdivisions) — CONCENTRIC REPETITIONS OF THE
   * SHAPE'S OWN OUTLINE from the same center, plus the shape's symmetry
   * axes (the same design language for every shape; each in the manner
   * natural to that shape):
   *
   *   - disk:     concentric circles at radius fractions k/STEPS from the
   *               center + DISK_SPOKES radial spokes to the rim;
   *   - square:   concentric SQUARE outlines at size fractions k/STEPS
   *               (same center, same orientation — scaled copies of the
   *               boundary) + the SQUARE_AXES symmetry axes (the corner
   *               diagonals + the edge-midpoint medians) through the
   *               whole shape;
   *   - triangle: concentric TRIANGLE outlines at scale fractions k/STEPS
   *               about the CENTROID (homothetic copies of the boundary)
   *               + the TRIANGLE_AXES medians (centroid→vertex and on to
   *               the opposite edge midpoint).
   *
   * SUB grid (shapeGridSubdivisions > 1, the house main+sub language shared
   * with the color circle and the board): a LIGHTER/THINNER intermediate
   * outline between every pair of main outlines (including the
   * center→first and last→boundary bands) — and, per shape, the natural
   * sub members: the disk gains SUB SPOKES between its main spokes; the
   * square gains SUB AXES at the half-step angles; the triangle keeps
   * only sub OUTLINES (its medians are the only natural axes — half-step
   * rays hit nothing). The sub members are SNAP TARGETS TOO — snapping
   * locks onto the full drawn lattice, exactly like the color circle's
   * and the board's sub grids.
   *
   * LINES draw the interior outlines + axes (the k = STEPS outline is the
   * shape's own boundary); DOTS mark every lattice intersection — MAIN
   * dots (main outline-or-boundary × main axis) bigger/brighter, SUB dots
   * (every other crossing: sub outline × any axis, main outline × sub
   * axis) smaller — plus the center.
   *
   * Drawn in the shape's LOCAL (un-rotated) space with the rotation applied
   * as a canvas transform, so the grid always aligns with the shape's S/V
   * gradient axes (the same space snapShapeSv snaps in).
   *
   * NOTE: deliberately NOT baked into the cached inner layer — it is
   * redrawn every frame like the markers, the simpler correct approach
   * over extending the cache key with a live flag: the Ctrl temp grid can
   * toggle mid-drag WITHOUT invalidating (and re-rendering) the expensive
   * per-pixel triangle layer.
   */
  const drawShapeGridTo = (
    target: CanvasRenderingContext2D,
    geom: Geometry,
    rotation: number,
  ): void => {
    const shape = options.shape;
    if (shape !== "square" && shape !== "disk" && shape !== "triangle") return;
    const { cx, cy, innerR } = geom;
    const dots = (options.shapeGridStyle ?? "lines") === "dots";
    const sub = Math.max(1, Math.round(options.shapeGridSubdivisions ?? 2));

    // MAIN + SUB outline scale fractions (0 < f < 1; main = k/STEPS, sub =
    // the j/(STEPS·sub) between them — a complete lattice like the board's)
    const mainFractions: number[] = [];
    for (let k = 1; k <= SHAPE_GRID_STEPS; k++) mainFractions.push(k / SHAPE_GRID_STEPS);
    const subFractions: number[] = [];
    if (sub > 1) {
      const total = SHAPE_GRID_STEPS * sub;
      for (let j = 1; j < total; j++) {
        if (j % sub !== 0) subFractions.push(j / total);
      }
    }

    target.save();
    // Slightly lighter than the ring grid (the shape's own colors are busy);
    // the SUB members are lighter still.
    const MAIN_STROKE = "rgba(255, 255, 255, 0.52)";
    const SUB_STROKE = "rgba(255, 255, 255, 0.28)";
    const MAIN_FILL = "rgba(255, 255, 255, 0.55)";
    const SUB_FILL = "rgba(255, 255, 255, 0.34)";
    const MAIN_DOT_R = 1.5;
    const SUB_DOT_R = 0.95;

    // Rotate into the shape's local space (aligns with the S/V axes).
    if (rotation !== 0) {
      target.translate(cx, cy);
      target.rotate(rotation);
      target.translate(-cx, -cy);
    }

    /** One lattice dot — main (bigger, brighter) or sub (smaller, lighter). */
    const gridDot = (x: number, y: number, isMain: boolean): void => {
      target.beginPath();
      target.fillStyle = isMain ? MAIN_FILL : SUB_FILL;
      target.arc(x, y, isMain ? MAIN_DOT_R : SUB_DOT_R, 0, Math.PI * 2);
      target.fill();
    };

    if (shape === "square") {
      // CONCENTRIC SQUARE OUTLINES from the center (scaled copies of the
      // boundary, same orientation) + the 8 symmetry axes (corner diagonals
      // + edge-midpoint medians) crossing the whole shape + SUB outlines
      // and SUB axes between them
      const side = innerR * Math.SQRT2;
      const half = side / 2;
      /** The axis ray endpoint at Chebyshev radius h — scaled so the ray
       *  REACHES the outline (max(|dx|,|dy|) = h along a snapped axis). */
      const axisPoint = (ang: number, h: number): { x: number; y: number } => {
        const m = Math.max(Math.abs(Math.cos(ang)), Math.abs(Math.sin(ang)));
        return { x: cx + (Math.cos(ang) * h) / m, y: cy + (Math.sin(ang) * h) / m };
      };
      const subAxisAngles = (): number[] => {
        const angles: number[] = [];
        if (sub <= 1) return angles;
        for (let a = 0; a < SQUARE_AXES; a++) {
          for (let s = 1; s < sub; s++) {
            angles.push(((a + s / sub) / SQUARE_AXES) * Math.PI * 2);
          }
        }
        return angles;
      };
      if (dots) {
        gridDot(cx, cy, true);
        // MAIN dots: (main outline ∪ boundary) × main axes
        for (const f of mainFractions) {
          const h = f * half;
          for (let a = 0; a < SQUARE_AXES; a++) {
            const p = axisPoint((a / SQUARE_AXES) * Math.PI * 2, h);
            gridDot(p.x, p.y, true);
          }
        }
        // SUB dots: sub outline × ANY axis + (main outline ∪ boundary) ×
        // sub axes — the complete lattice
        if (sub > 1) {
          const allAxes: number[] = [];
          for (let a = 0; a < SQUARE_AXES; a++) allAxes.push((a / SQUARE_AXES) * Math.PI * 2);
          for (const f of subFractions) {
            const h = f * half;
            for (const ang of [...allAxes, ...subAxisAngles()]) {
              const p = axisPoint(ang, h);
              gridDot(p.x, p.y, false);
            }
          }
          const subAngles = subAxisAngles();
          for (const f of mainFractions) {
            const h = f * half;
            for (const ang of subAngles) {
              const p = axisPoint(ang, h);
              gridDot(p.x, p.y, false);
            }
          }
        }
      } else {
        // SUB outlines (lighter/thinner) first, MAIN outlines over them
        target.strokeStyle = SUB_STROKE;
        target.lineWidth = 0.75;
        for (const f of subFractions) {
          const h = f * half;
          target.strokeRect(cx - h, cy - h, h * 2, h * 2);
        }
        target.strokeStyle = MAIN_STROKE;
        target.lineWidth = 1;
        for (let k = 1; k < SHAPE_GRID_STEPS; k++) {
          const h = (k / SHAPE_GRID_STEPS) * half;
          target.strokeRect(cx - h, cy - h, h * 2, h * 2);
        }
        // the axes: 4 full lines = 8 main rays; sub axes as light half rays
        for (let a = 0; a < SQUARE_AXES / 2; a++) {
          const ang = (a / SQUARE_AXES) * Math.PI * 2;
          const m = Math.max(Math.abs(Math.cos(ang)), Math.abs(Math.sin(ang)));
          const ex = (Math.cos(ang) * half) / m;
          const ey = (Math.sin(ang) * half) / m;
          target.strokeStyle = MAIN_STROKE;
          target.lineWidth = 1;
          target.beginPath();
          target.moveTo(cx - ex, cy - ey);
          target.lineTo(cx + ex, cy + ey);
          target.stroke();
        }
        target.strokeStyle = SUB_STROKE;
        target.lineWidth = 0.75;
        for (const ang of subAxisAngles()) {
          const m = Math.max(Math.abs(Math.cos(ang)), Math.abs(Math.sin(ang)));
          const ex = (Math.cos(ang) * half) / m;
          const ey = (Math.sin(ang) * half) / m;
          target.beginPath();
          target.moveTo(cx - ex, cy - ey);
          target.lineTo(cx + ex, cy + ey);
          target.stroke();
        }
      }
    } else if (shape === "disk") {
      const r = Math.max(1, innerR);
      /** The spoke angle list — main spokes, or main + sub when sub > 1. */
      const spokeAngles = (): Array<{ a: number; isMain: boolean }> => {
        const list: Array<{ a: number; isMain: boolean }> = [];
        if (sub <= 1) {
          for (let i = 0; i < DISK_SPOKES; i++) {
            list.push({ a: (i / DISK_SPOKES) * Math.PI * 2, isMain: true });
          }
        } else {
          for (let i = 0; i < DISK_SPOKES; i++) {
            for (let s = 0; s < sub; s++) {
              list.push({
                a: ((i + s / sub) / DISK_SPOKES) * Math.PI * 2,
                isMain: s === 0,
              });
            }
          }
        }
        return list;
      };
      if (dots) {
        gridDot(cx, cy, true);
        // MAIN dots: (main circle ∪ rim) × main spokes
        for (const f of mainFractions) {
          const rr = f * r;
          for (let i = 0; i < DISK_SPOKES; i++) {
            const a = (i / DISK_SPOKES) * Math.PI * 2;
            gridDot(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, true);
          }
        }
        // SUB dots: the complete lattice — sub circle × ANY spoke +
        // (main circle ∪ rim) × sub spokes
        if (sub > 1) {
          const all = spokeAngles();
          for (const f of subFractions) {
            const rr = f * r;
            for (const { a } of all) {
              gridDot(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, false);
            }
          }
          const subs = all.filter((s) => !s.isMain);
          for (const f of mainFractions) {
            const rr = f * r;
            for (const { a } of subs) {
              gridDot(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, false);
            }
          }
        }
      } else {
        // SUB circles (lighter/thinner) first, MAIN circles over them
        target.strokeStyle = SUB_STROKE;
        target.lineWidth = 0.75;
        for (const f of subFractions) {
          target.beginPath();
          target.arc(cx, cy, f * r, 0, Math.PI * 2);
          target.stroke();
        }
        target.strokeStyle = MAIN_STROKE;
        target.lineWidth = 1;
        for (let k = 1; k < SHAPE_GRID_STEPS; k++) {
          target.beginPath();
          target.arc(cx, cy, (k / SHAPE_GRID_STEPS) * r, 0, Math.PI * 2);
          target.stroke();
        }
        // spokes — main strong, sub light
        for (const { a, isMain } of spokeAngles()) {
          target.strokeStyle = isMain ? MAIN_STROKE : SUB_STROKE;
          target.lineWidth = isMain ? 1 : 0.75;
          target.beginPath();
          target.moveTo(cx, cy);
          target.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          target.stroke();
        }
      }
    } else {
      // Triangle — CONCENTRIC TRIANGLE OUTLINES about the CENTROID
      // (homothetic scaled copies of the boundary, same orientation) + the
      // 3 medians (centroid→vertex and on to the opposite edge midpoint).
      // SUB grid: intermediate outlines only (the medians are the only
      // natural axes — half-step rays hit nothing).
      const r = Math.max(1, innerR);
      const verts = [
        { x: cx, y: cy - r }, // A — top (white)
        { x: cx + (r * Math.sqrt(3)) / 2, y: cy + r / 2 }, // B — pure hue
        { x: cx - (r * Math.sqrt(3)) / 2, y: cy + r / 2 }, // C — black
      ];
      const centroid = {
        x: (verts[0].x + verts[1].x + verts[2].x) / 3,
        y: (verts[0].y + verts[1].y + verts[2].y) / 3,
      };
      /** The homothetic copy of the boundary at scale k about the centroid. */
      const scaledVerts = (k: number) =>
        verts.map((v) => ({
          x: centroid.x + (v.x - centroid.x) * k,
          y: centroid.y + (v.y - centroid.y) * k,
        }));
      const triPath = (vs: { x: number; y: number }[]): void => {
        target.beginPath();
        target.moveTo(vs[0].x, vs[0].y);
        target.lineTo(vs[1].x, vs[1].y);
        target.lineTo(vs[2].x, vs[2].y);
        target.closePath();
      };
      /** The 6 median-node points of one outline — each median hits it at
       *  the vertex-side point AND the opposite-edge-midpoint-side point. */
      const medianNodes = (vs: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> => {
        const nodes: Array<{ x: number; y: number }> = [];
        for (let vi = 0; vi < 3; vi++) {
          const U1 = vs[(vi + 1) % 3];
          const U2 = vs[(vi + 2) % 3];
          nodes.push(vs[vi], { x: (U1.x + U2.x) / 2, y: (U1.y + U2.y) / 2 });
        }
        return nodes;
      };
      if (dots) {
        gridDot(centroid.x, centroid.y, true);
        // MAIN dots: (main outline ∪ boundary) × median nodes
        for (const f of mainFractions) {
          for (const node of medianNodes(scaledVerts(f))) {
            gridDot(node.x, node.y, true);
          }
        }
        // SUB dots: sub outline × median nodes
        if (sub > 1) {
          for (const f of subFractions) {
            for (const node of medianNodes(scaledVerts(f))) {
              gridDot(node.x, node.y, false);
            }
          }
        }
      } else {
        // SUB outlines (lighter/thinner) first, MAIN outlines over them
        target.strokeStyle = SUB_STROKE;
        target.lineWidth = 0.75;
        for (const f of subFractions) {
          triPath(scaledVerts(f));
          target.stroke();
        }
        target.strokeStyle = MAIN_STROKE;
        target.lineWidth = 1;
        for (let k = 1; k < SHAPE_GRID_STEPS; k++) {
          triPath(scaledVerts(k / SHAPE_GRID_STEPS));
          target.stroke();
        }
        // the 3 medians — full lines through the centroid (vertex →
        // opposite edge midpoint of the OUTER boundary)
        for (let vi = 0; vi < 3; vi++) {
          const V = verts[vi];
          const U1 = verts[(vi + 1) % 3];
          const U2 = verts[(vi + 2) % 3];
          const mid = { x: (U1.x + U2.x) / 2, y: (U1.y + U2.y) / 2 };
          target.strokeStyle = MAIN_STROKE;
          target.lineWidth = 1;
          target.beginPath();
          target.moveTo(V.x, V.y);
          target.lineTo(mid.x, mid.y);
          target.stroke();
        }
      }
    }

    target.restore();
  };

  /**
   * Snap an inner-shape (S, V) pick onto the shape's CONCENTRIC grid (see
   * options.shapeSnap / drawShapeGridTo). Works in the shape's LOCAL
   * (un-rotated) space — the same space the pick math produces — so the
   * snapped marker lands exactly on a drawn grid node and stays INSIDE the
   * shape. Every shape shares the one design: the pick's "radius" (its
   * scale from the shape's center, normalized so the boundary = 1) snaps
   * to the nearest outline k/STEPS, and its angle snaps to the nearest
   * symmetry axis — landing on an outline×axis node (or the center):
   *
   *   - disk:     radius = the euclidean distance / innerR; axes = the
   *               DISK_SPOKES spokes;
   *   - square:   radius = the CHEBYSHEV distance from the center
   *               (max(|dx|,|dy|) / half — the scale of the concentric
   *               square the point sits on); axes = SQUARE_AXES at 45°;
   *   - triangle: radius = the HOMOTHETIC scale about the CENTROID (the
   *               fraction of the way from the centroid to the boundary
   *               along the pick's ray); axes = the TRIANGLE_AXES medians
   *               (both directions — toward a vertex or away from it).
   */
  const snapShapeSv = (geom: Geometry, s: number, v: number): { s: number; v: number } => {
    // the FULL drawn lattice is the snap target set: the sub grid's
    // intermediate outlines (and, per shape, its sub axes / sub spokes)
    // are snap targets exactly like the main members
    const sub = Math.max(1, Math.round(options.shapeGridSubdivisions ?? 2));
    const steps = sub > 1 ? SHAPE_GRID_STEPS * sub : SHAPE_GRID_STEPS;
    const shape = options.shape;
    const { cx, cy, innerR } = geom;

    if (shape === "square") {
      const side = innerR * Math.SQRT2;
      const half = side / 2;
      const dx = (s - 0.5) * side;
      const dy = (0.5 - v) * side;
      const cheb = Math.max(Math.abs(dx), Math.abs(dy)) / half;
      const angle = Math.atan2(dy, dx);
      const snappedCheb = clamp(Math.round(cheb * steps) / steps, 0, 1);
      // the axis lattice: main axes + the sub axes between them (the same
      // half-step angles the sub grid draws)
      const axes = sub > 1 ? SQUARE_AXES * sub : SQUARE_AXES;
      const axis = (Math.PI * 2) / axes;
      const snappedAngle = Math.round(angle / axis) * axis;
      if (snappedCheb === 0) return { s: 0.5, v: 0.5 };
      // walk the axis ray out to the Chebyshev radius (max(|cos|,|sin|)
      // normalizes the diagonal axes so the point lands ON the outline)
      const m = Math.max(Math.abs(Math.cos(snappedAngle)), Math.abs(Math.sin(snappedAngle)));
      const sx = (Math.cos(snappedAngle) * snappedCheb * half) / m;
      const sy = (Math.sin(snappedAngle) * snappedCheb * half) / m;
      return {
        s: clamp(0.5 + sx / side, 0, 1),
        v: clamp(0.5 - sy / side, 0, 1),
      };
    }

    if (shape === "disk") {
      const side = 2 * innerR;
      const left = cx - innerR;
      const top = cy - innerR;
      // The pick point in the disk's local square mapping.
      const px = left + s * side;
      const py = top + (1 - v) * side;
      const dx = px - cx;
      const dy = py - cy;
      const frac = clamp(Math.sqrt(dx * dx + dy * dy) / innerR, 0, 1);
      const angle = Math.atan2(dy, dx);
      const snappedFrac = Math.round(frac * steps) / steps;
      // the spoke lattice: main spokes + the sub spokes between them (the
      // disk's sub grid draws both)
      const spokes = sub > 1 ? DISK_SPOKES * sub : DISK_SPOKES;
      const spoke = (Math.PI * 2) / spokes;
      const snappedAngle = Math.round(angle / spoke) * spoke;
      const sx = cx + Math.cos(snappedAngle) * snappedFrac * innerR;
      const sy = cy + Math.sin(snappedAngle) * snappedFrac * innerR;
      return {
        s: clamp((sx - left) / side, 0, 1),
        v: clamp(1 - (sy - top) / side, 0, 1),
      };
    }

    if (shape === "triangle") {
      const r = Math.max(1, innerR);
      const verts = [
        { x: cx, y: cy - r }, // A — top (white)
        { x: cx + (r * Math.sqrt(3)) / 2, y: cy + r / 2 }, // B — pure hue
        { x: cx - (r * Math.sqrt(3)) / 2, y: cy + r / 2 }, // C — black
      ];
      const centroid = {
        x: (verts[0].x + verts[1].x + verts[2].x) / 3,
        y: (verts[0].y + verts[1].y + verts[2].y) / 3,
      };
      // The pick point from its barycentric weights (the marker math's
      // exact forward mapping: α = V(1−S), β = SV, γ = 1−V)
      const alpha = v * (1 - s);
      const beta = s * v;
      const gamma = 1 - v;
      const px = alpha * verts[0].x + beta * verts[1].x + gamma * verts[2].x;
      const py = alpha * verts[0].y + beta * verts[1].y + gamma * verts[2].y;
      const dx = px - centroid.x;
      const dy = py - centroid.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-9) {
        // the centroid (equal weights — V = 2/3 with the pure-hue S axis)
        return { s: 0.5, v: 2 / 3 };
      }
      /** The boundary distance from the centroid along a unit direction —
       *  the ray's intersection with the nearest forward edge. */
      const boundaryDist = (ux: number, uy: number): number => {
        let best = Infinity;
        for (let e = 0; e < 3; e++) {
          const P1 = verts[e];
          const P2 = verts[(e + 1) % 3];
          const ex = P2.x - P1.x;
          const ey = P2.y - P1.y;
          const denom = ux * ey - uy * ex;
          if (Math.abs(denom) < 1e-9) continue;
          const t = ((P1.x - centroid.x) * ey - (P1.y - centroid.y) * ex) / denom;
          if (t <= 1e-9) continue;
          const w = (centroid.x + ux * t - P1.x) / (ex || 1e-9);
          if (w < -1e-6 || w > 1 + 1e-6) continue;
          if (t < best) best = t;
        }
        return best;
      };
      const ux = dx / dist;
      const uy = dy / dist;
      const bDist = boundaryDist(ux, uy);
      // homothetic radius: the fraction of the way to the boundary
      const radius = bDist > 0 ? clamp(dist / bDist, 0, 1) : 0;
      const snappedRadius = clamp(Math.round(radius * steps) / steps, 0, 1);
      // the angle snaps to the nearest MEDIAN axis — the 6 rays (toward
      // each vertex and directly away from it)
      let snappedUx = ux;
      let snappedUy = uy;
      let bestDot = -Infinity;
      for (let vi = 0; vi < 3; vi++) {
        const vx = verts[vi].x - centroid.x;
        const vy = verts[vi].y - centroid.y;
        const vl = Math.hypot(vx, vy) || 1;
        for (const sign of [1, -1] as const) {
          const d = (ux * vx + uy * vy) / vl * sign;
          if (d > bestDot) {
            bestDot = d;
            snappedUx = (vx * sign) / vl;
            snappedUy = (vy * sign) / vl;
          }
        }
      }
      const bDistSnapped = boundaryDist(snappedUx, snappedUy);
      const sx = centroid.x + snappedUx * snappedRadius * bDistSnapped;
      const sy = centroid.y + snappedUy * snappedRadius * bDistSnapped;
      // back to barycentric weights: solve p − C = α(A−C) + β(B−C)
      const acx = verts[0].x - verts[2].x;
      const acy = verts[0].y - verts[2].y;
      const bcx = verts[1].x - verts[2].x;
      const bcy = verts[1].y - verts[2].y;
      const rx = sx - verts[2].x;
      const ry = sy - verts[2].y;
      const det = acx * bcy - acy * bcx;
      if (Math.abs(det) < 1e-9) return { s, v };
      const sa = (rx * bcy - ry * bcx) / det;
      const sb = (acx * ry - acy * rx) / det;
      const sv = Math.max(0, Math.min(1, sa + sb));
      return { s: sv > 0 ? clamp(sb / sv, 0, 1) : 0, v: sv };
    }

    return { s, v };
  };

  // ---- Inner shape --------------------------------------------------------

  const renderInner = (geom: Geometry, dpr: number, hsv: Hsv): void => {
    const { shape } = options;
    if (shape === "none") {
      renderNone(geom, hsv);
      return;
    }

    const rotation = getShapeRotation(hsv);
    const key = `inner-${shape}-${geom.total}-${dpr}-${hsv.h}-${rotation}`;
    if (key !== innerCacheKey || !innerCache || !innerCacheCtx) {
      if (!innerCache) innerCache = el("canvas");
      if (!innerCacheCtx) innerCacheCtx = innerCache.getContext("2d");
      const cacheCtx = innerCacheCtx;
      if (cacheCtx) {
        const backing = Math.round(geom.total * dpr);
        if (innerCache.width !== backing) {
          innerCache.width = backing;
          innerCache.height = backing;
        }
        cacheCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        cacheCtx.clearRect(0, 0, geom.total, geom.total);

        if (shape === "triangle") drawTriangleTo(cacheCtx, geom, rotation, hsv);
        else if (shape === "square") drawSquareTo(cacheCtx, geom, rotation, hsv);
        else if (shape === "disk") drawDiskTo(cacheCtx, geom, rotation, hsv);

        innerCacheKey = key;
      }
    }

    const cache = innerCache;
    if (cache) g.drawImage(cache, 0, 0, geom.total, geom.total);

    // The SHAPE snap grid rides ON TOP of the cached inner layer, redrawn
    // every frame like the markers (NOT baked into the cache — see the
    // note on drawShapeGridTo). Visible while shapeSnap is on OR during a
    // Ctrl-held inner-shape drag (liveShapeGrid).
    if ((options.shapeSnap ?? false) || liveShapeGrid) {
      drawShapeGridTo(g, geom, rotation);
    }
  };

  /**
   * Returns the rotation angle (radians, 0 = top, clockwise) applied to the
   * inner shape. When `rotateShape` is enabled, each shape's pure-hue
   * feature tracks the current hue position on the wheel:
   *   - triangle: pure-hue vertex B (120° default) → aligns with hue
   *   - square:   pure-hue corner (top-right, S=1 V=1, 45° default) → aligns with hue
   *   - disk:     pure-hue corner (top-right, 45° default) → aligns with hue
   */
  const getShapeRotation = (hsv: Hsv): number => {
    if (!options.rotateShape) return 0;
    const hueRad = (hsv.h * Math.PI) / 180;
    if (options.shape === "triangle") {
      // Pure-hue vertex B sits at 120° clockwise from top by default.
      const bAngleRad = (120 * Math.PI) / 180;
      return hueRad - bAngleRad;
    }
    if (options.shape === "square" || options.shape === "disk") {
      // The pure-hue corner (S = 1, V = 1) is the top-right of the gradient,
      // which sits at 45° clockwise from top. Rotate so that corner points
      // toward the wheel hue — matching how the triangle's pure-hue vertex
      // tracks the hue.
      return hueRad - (45 * Math.PI) / 180;
    }
    return 0;
  };

  /** None mode: solid filled inner circle in the current color. */
  const renderNone = (geom: Geometry, hsv: Hsv): void => {
    const { cx, cy, innerR } = geom;
    const rgb = hsvToRgb(hsv);
    g.beginPath();
    g.arc(cx, cy, Math.max(0.5, innerR), 0, Math.PI * 2);
    g.fillStyle = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
    g.fill();
  };

  /**
   * Square inner shape: inscribed square (side = innerR · √2) with three
   * stacked layers — pure hue → white-to-transparent (S) → transparent-to-
   * black (V). When `rotation` is non-zero the entire square (clip + gradient)
   * is rotated around the center so its pure-hue edge tracks the wheel hue.
   */
  const drawSquareTo = (
    target: CanvasRenderingContext2D,
    geom: Geometry,
    rotation: number,
    hsv: Hsv,
  ): void => {
    const { cx, cy, innerR } = geom;
    const side = innerR * Math.SQRT2;
    const half = side / 2;
    const left = cx - half;
    const top = cy - half;

    target.save();
    // Apply rotation first so the clip and gradient rotate together.
    if (rotation !== 0) {
      target.translate(cx, cy);
      target.rotate(rotation);
      target.translate(-cx, -cy);
    }
    // Clip to the square so corners don't bleed into the wheel gap.
    target.beginPath();
    target.rect(left, top, side, side);
    target.clip();

    // 1) Pure hue base.
    target.fillStyle = `hsl(${hsv.h}, 100%, 50%)`;
    target.fillRect(left, top, side, side);

    // 2) White → transparent (saturation, left → right).
    const gSat = target.createLinearGradient(left, 0, left + side, 0);
    gSat.addColorStop(0, "rgba(255, 255, 255, 1)");
    gSat.addColorStop(1, "rgba(255, 255, 255, 0)");
    target.fillStyle = gSat;
    target.fillRect(left, top, side, side);

    // 3) Transparent → black (value, top → bottom).
    const gVal = target.createLinearGradient(0, top, 0, top + side);
    gVal.addColorStop(0, "rgba(0, 0, 0, 0)");
    gVal.addColorStop(1, "rgba(0, 0, 0, 1)");
    target.fillStyle = gVal;
    target.fillRect(left, top, side, side);

    target.restore();
  };

  /**
   * Triangle inner shape: equilateral triangle inscribed in the inner circle.
   *   A = top             (S = 0, V = 1)  — white
   *   B = bottom-right    (S = 1, V = 1)  — pure hue
   *   C = bottom-left     (S = *, V = 0)  — black
   *
   * When `rotation` is non-zero, all three vertices are rotated around the
   * center by that angle (radians, 0 = top, clockwise) — used by the
   * `rotateShape` option so the pure-hue vertex tracks the wheel hue.
   *
   * Rendered per-pixel via barycentric coordinates with 2×2 supersampling
   * for smooth anti-aliased edges. A temp offscreen canvas is used because
   * `putImageData` ignores the context transform (dpr scaling).
   */
  const drawTriangleTo = (
    target: CanvasRenderingContext2D,
    geom: Geometry,
    rotation: number,
    hsv: Hsv,
  ): void => {
    const { cx, cy, innerR } = geom;
    const r = Math.max(1, innerR);

    // Base vertices (rotation = 0): A at top, B at bottom-right, C at bottom-left.
    const baseA = { x: cx, y: cy - r };
    const baseB = { x: cx + (r * Math.sqrt(3)) / 2, y: cy + r / 2 };
    const baseC = { x: cx - (r * Math.sqrt(3)) / 2, y: cy + r / 2 };

    const verts = [baseA, baseB, baseC].map((p) => rotatePoint(p, cx, cy, rotation));

    drawBarycentric(target, verts, hsv);
  };

  /**
   * Per-pixel triangle renderer using barycentric coordinates with 2×2
   * supersampling. Renders at device resolution into a temp canvas, then
   * composites via `drawImage` (which respects the dpr transform) —
   * `putImageData` would ignore the transform and misplace the image on
   * high-DPI displays.
   *
   * For a point P with barycentric (α, β, γ) w.r.t. (A, B, C):
   *   P = α·A + β·B + γ·C,   α + β + γ = 1
   *   V = α + β       (white + pure-hue weights)
   *   S = β / V       (pure-hue share of the non-black weights)
   */
  const drawBarycentric = (
    target: CanvasRenderingContext2D,
    verts: Array<{ x: number; y: number }>,
    hsv: Hsv,
  ): void => {
    const [A, B, C] = verts;

    // CSS-pixel bounding box.
    const minX = Math.floor(Math.min(A.x, B.x, C.x));
    const maxX = Math.ceil(Math.max(A.x, B.x, C.x));
    const minY = Math.floor(Math.min(A.y, B.y, C.y));
    const maxY = Math.ceil(Math.max(A.y, B.y, C.y));
    const cssW = maxX - minX;
    const cssH = maxY - minY;
    if (cssW <= 0 || cssH <= 0) return;

    // Device-pixel dimensions for crisp rendering on high-DPI displays.
    const dpr = getDpr();
    const dw = Math.max(1, Math.round(cssW * dpr));
    const dh = Math.max(1, Math.round(cssH * dpr));

    // Barycentric determinant and inverse (computed in CSS-pixel space).
    const det = (B.y - C.y) * (A.x - C.x) + (C.x - B.x) * (A.y - C.y);
    if (Math.abs(det) < 1e-9) return;
    const invDet = 1 / det;

    const hue = hsv.h;

    // Build the ImageData at device resolution.
    const img = target.createImageData(dw, dh);
    const data = img.data;

    for (let py = 0; py < dh; py++) {
      for (let px = 0; px < dw; px++) {
        // Convert device pixel to CSS-pixel sample point (pixel center).
        const cssPx = minX + (px + 0.5) / dpr;
        const cssPy = minY + (py + 0.5) / dpr;

        // 2×2 supersampling: sample 4 sub-pixels for smooth edges.
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;
        for (let sy = 0; sy < 2; sy++) {
          for (let sx = 0; sx < 2; sx++) {
            const subPx = cssPx + ((sx - 0.5) * 0.5) / dpr;
            const subPy = cssPy + ((sy - 0.5) * 0.5) / dpr;
            const a =
              ((B.y - C.y) * (subPx - C.x) + (C.x - B.x) * (subPy - C.y)) * invDet;
            const b =
              ((C.y - A.y) * (subPx - C.x) + (A.x - C.x) * (subPy - C.y)) * invDet;
            const gm = 1 - a - b;
            if (a >= 0 && b >= 0 && gm >= 0) {
              const v = a + b;
              const s = v > 0 ? b / v : 0;
              const rgb = hsvToRgb({ h: hue, s, v });
              rSum += rgb.r;
              gSum += rgb.g;
              bSum += rgb.b;
              count++;
            }
          }
        }
        if (count === 0) continue;
        const aa = count / 4;
        const i = (py * dw + px) * 4;
        data[i] = Math.round(rSum / count);
        data[i + 1] = Math.round(gSum / count);
        data[i + 2] = Math.round(bSum / count);
        data[i + 3] = Math.round(aa * 255);
      }
    }

    // Composite via a temp canvas + drawImage so the dpr transform is
    // respected. putImageData would ignore it and misplace the image; the
    // 4-arg drawImage lands the device-resolution image on its CSS-pixel
    // bounding box (minX, minY, cssW, cssH).
    const temp = el("canvas");
    temp.width = dw;
    temp.height = dh;
    const tctx = temp.getContext("2d");
    if (!tctx) return;
    tctx.putImageData(img, 0, 0);
    target.drawImage(temp, minX, minY, cssW, cssH);
  };

  /**
   * Disk inner shape: a saturation×value gradient (identical distribution
   * to the square) clipped to a circle. This gives the disk the same flat
   * 2D color layout as the square and triangle — white on the left, pure
   * hue on the right, black at the bottom — rather than a radial pattern
   * emanating from the center.
   *
   * The gradient fills the circumscribing square (side = 2·innerR) so the
   * entire circle is covered. When `rotation` is non-zero the gradient
   * rotates so its pure-hue edge tracks the wheel hue.
   */
  const drawDiskTo = (
    target: CanvasRenderingContext2D,
    geom: Geometry,
    rotation: number,
    hsv: Hsv,
  ): void => {
    const { cx, cy, innerR } = geom;
    const r = Math.max(1, innerR);

    target.save();
    // Clip to the circle (rotation-invariant boundary).
    target.beginPath();
    target.arc(cx, cy, r, 0, Math.PI * 2);
    target.clip();

    // Apply rotation so the SV gradient tracks the hue.
    if (rotation !== 0) {
      target.translate(cx, cy);
      target.rotate(rotation);
      target.translate(-cx, -cy);
    }

    // Circumscribing square (side = 2r) so the gradient covers the full
    // circle. x → saturation (0..1 left→right), y → value (1..0 top→bottom).
    const side = 2 * r;
    const left = cx - r;
    const top = cy - r;

    // 1) Pure hue base.
    target.fillStyle = `hsl(${hsv.h}, 100%, 50%)`;
    target.fillRect(left, top, side, side);

    // 2) White → transparent (saturation, left → right).
    const gSat = target.createLinearGradient(left, 0, left + side, 0);
    gSat.addColorStop(0, "rgba(255, 255, 255, 1)");
    gSat.addColorStop(1, "rgba(255, 255, 255, 0)");
    target.fillStyle = gSat;
    target.fillRect(left, top, side, side);

    // 3) Transparent → black (value, top → bottom).
    const gVal = target.createLinearGradient(0, top, 0, top + side);
    gVal.addColorStop(0, "rgba(0, 0, 0, 0)");
    gVal.addColorStop(1, "rgba(0, 0, 0, 1)");
    target.fillStyle = gVal;
    target.fillRect(left, top, side, side);

    target.restore();
  };

  // ---- Markers ------------------------------------------------------------

  const renderMarkers = (geom: Geometry, hsv: Hsv): void => {
    renderHueMarker(geom, hsv);
    if (options.shape !== "none") {
      renderInnerMarker(geom, hsv);
    }
  };

  /**
   * Hue marker — the UNIFIED circular thumb riding the wheel ring at the
   * angular position of the current hue (the ring's own hue color shows
   * through the thumb's transparent center). ACTIVE emphasis (thicker
   * border + accent ring) while its drag runs, plain otherwise.
   */
  const renderHueMarker = (geom: Geometry, hsv: Hsv): void => {
    const { cx, cy, wheelInnerR, wheelOuterR } = geom;
    const midR = (wheelInnerR + wheelOuterR) / 2;
    const angle = -Math.PI / 2 + (hsv.h * Math.PI) / 180;
    const x = cx + midR * Math.cos(angle);
    const y = cy + midR * Math.sin(angle);

    // Same visual size as the old marker (markerR + 1 = the clamped ring
    // half-thickness).
    const thickness = wheelOuterR - wheelInnerR;
    drawUnifiedThumb(g, {
      x,
      y,
      radius: clamp(thickness / 2, 5, 10),
      active: pointerState?.type === "wheel",
    });
  };

  /**
   * Inner marker — the UNIFIED circular thumb at the selected (S, V)
   * position inside the current shape (the shape's picked color shows
   * through the thumb's transparent center). ACTIVE emphasis (thicker
   * border + accent ring) while its drag runs, plain otherwise.
   */
  const renderInnerMarker = (geom: Geometry, hsv: Hsv): void => {
    const pos = getInnerMarkerPosition(geom, hsv);
    if (!pos) return;
    drawUnifiedThumb(g, {
      x: pos.x,
      y: pos.y,
      radius: 7,
      active: pointerState?.type === "inner",
    });
  };

  /** Compute the inner marker position from the current HSV state
   *  (s / v are 0..1 fractions in this project's color math). */
  const getInnerMarkerPosition = (
    geom: Geometry,
    hsv: Hsv,
  ): { x: number; y: number } | null => {
    const { shape } = options;
    const { cx, cy, innerR } = geom;
    const s = hsv.s;
    const v = hsv.v;

    if (shape === "square") {
      const side = innerR * Math.SQRT2;
      const half = side / 2;
      const left = cx - half;
      const top = cy - half;
      const pos = { x: left + s * side, y: top + (1 - v) * side };
      return rotatePoint(pos, cx, cy, getShapeRotation(hsv));
    }

    if (shape === "disk") {
      // Same SV mapping as the square but using the circumscribing square
      // (side = 2·innerR), then constrained to the circle and rotated.
      const side = 2 * innerR;
      const left = cx - innerR;
      const top = cy - innerR;
      let px = left + s * side;
      let py = top + (1 - v) * side;
      // Constrain to the circle so the marker stays on the visible disk.
      const ddx = px - cx;
      const ddy = py - cy;
      const dist = Math.sqrt(ddx * ddx + ddy * ddy);
      if (dist > innerR) {
        px = cx + (ddx / dist) * innerR;
        py = cy + (ddy / dist) * innerR;
      }
      return rotatePoint({ x: px, y: py }, cx, cy, getShapeRotation(hsv));
    }

    if (shape === "triangle") {
      const r = innerR;
      const rotation = getShapeRotation(hsv);
      // Base (unrotated) vertices, then apply rotation.
      const A = rotatePoint({ x: cx, y: cy - r }, cx, cy, rotation);
      const B = rotatePoint(
        { x: cx + (r * Math.sqrt(3)) / 2, y: cy + r / 2 },
        cx,
        cy,
        rotation,
      );
      const C = rotatePoint(
        { x: cx - (r * Math.sqrt(3)) / 2, y: cy + r / 2 },
        cx,
        cy,
        rotation,
      );
      const alpha = v * (1 - s);
      const beta = s * v;
      const gamma = 1 - v;
      return {
        x: alpha * A.x + beta * B.x + gamma * C.x,
        y: alpha * A.y + beta * B.y + gamma * C.y,
      };
    }

    return null;
  };

  // --------------------------------------------------------------------------
  // Color writes (one coalescing token per pointer gesture)
  // --------------------------------------------------------------------------

  const writeHsv = (next: Hsv): void => {
    // cache the EXACT floats + the hex they produce — the next pointer move
    // reads them back instead of re-parsing the quantized hex (stability);
    // meaningful hues feed the shared sticky-hue memory; the EXACT floats
    // ride along to the store so the ranges echo them without wobble
    if (next.s > 0 && next.v > 0) rememberHueSat(next.h, next.s);
    const hex = hsvToHex(next);
    hsvCache = { hex, hsv: next };
    ctx.setColor(hex, dragToken ?? undefined, { hsv: next });
    // The context usually re-renders us synchronously via onColorChange;
    // schedule regardless (deferred bridges, rejected writes).
    scheduleRender();
  };

  // --------------------------------------------------------------------------
  // Pointer interaction
  // --------------------------------------------------------------------------

  const getCanvasPoint = (e: PointerEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    // Use rect.width to scale in case the canvas has been resized via CSS.
    const geom = getGeometry();
    const scaleX = geom.total / (rect.width || geom.total);
    const scaleY = geom.total / (rect.height || geom.total);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  /** Set the LIVE ring-grid flag (Ctrl-held ring drag while snap is off);
   *  re-render only when it actually flips. */
  const setLiveRingGrid = (visible: boolean): void => {
    if (liveRingGrid === visible) return;
    liveRingGrid = visible;
    scheduleRender();
  };

  /** Set the LIVE shape-grid flag (Ctrl-held inner drag while shapeSnap is
   *  off); re-render only when it actually flips. */
  const setLiveShapeGrid = (visible: boolean): void => {
    if (liveShapeGrid === visible) return;
    liveShapeGrid = visible;
    scheduleRender();
  };

  const onPointerDown = (e: PointerEvent): void => {
    if (destroyed) return;
    const { x, y } = getCanvasPoint(e);
    const geom = getGeometry();
    const dx = x - geom.cx;
    const dy = y - geom.cy;
    const dist = Math.sqrt(dx * dx + dy * dy);

    const onWheel =
      dist >= geom.wheelInnerR - 1 && dist <= geom.wheelOuterR + 1;
    const inInner = dist <= geom.innerR;

    if (onWheel) {
      pointerState = { type: "wheel", pointerId: e.pointerId };
      dragToken = `col-wheel-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      setLiveRingGrid(!options.snap && e.ctrlKey);
      updateHueFromPoint(x, y, geom, e.ctrlKey);
      e.preventDefault();
    } else if (inInner && options.shape !== "none") {
      pointerState = { type: "inner", pointerId: e.pointerId };
      dragToken = `col-wheel-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      setLiveShapeGrid(!(options.shapeSnap ?? false) && e.ctrlKey);
      updateInnerFromPoint(x, y, geom, e.ctrlKey);
      e.preventDefault();
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (!pointerState) return;
    const { x, y } = getCanvasPoint(e);
    const geom = getGeometry();
    if (pointerState.type === "wheel") {
      // Ctrl TEMP snapping: re-read per move event (the key can be pressed
      // or released mid-drag).
      setLiveRingGrid(!options.snap && e.ctrlKey);
      updateHueFromPoint(x, y, geom, e.ctrlKey);
    } else {
      setLiveShapeGrid(!(options.shapeSnap ?? false) && e.ctrlKey);
      updateInnerFromPoint(x, y, geom, e.ctrlKey);
    }
    e.preventDefault();
  };

  const onPointerUp = (): void => {
    if (!pointerState) return;
    const id = pointerState.pointerId;
    try {
      canvas.releasePointerCapture(id);
    } catch {
      /* ignore */
    }
    pointerState = null;
    dragToken = null;
    // Drag over — drop the Ctrl temp-snap grids (the render pass consults
    // these flags).
    if (liveRingGrid || liveShapeGrid) {
      liveRingGrid = false;
      liveShapeGrid = false;
      scheduleRender();
    }
  };

  const updateHueFromPoint = (
    x: number,
    y: number,
    geom: Geometry,
    ctrlKey: boolean,
  ): void => {
    const dx = x - geom.cx;
    const dy = y - geom.cy;
    // Angle from "up" vector, increasing clockwise (matches wheel layout).
    let theta = (Math.atan2(dx, -dy) * 180) / Math.PI;
    if (theta < 0) theta += 360;
    // "always snap to grid": the picked hue locks to the polar grid — or
    // Ctrl TEMP snapping while the key is held during the drag (keyboard
    // hue stepping keeps obeying options.snap only).
    if (options.snap || ctrlKey) {
      const sub = Math.max(1, Math.round(options.ringGridSubdivisions ?? RING_GRID_SUB));
      theta = snapHue(theta, sub);
    }
    const hsv = readHsv();
    writeHsv({ ...hsv, h: clampHue(theta) });
  };

  const updateInnerFromPoint = (
    x: number,
    y: number,
    geom: Geometry,
    ctrlKey: boolean,
  ): void => {
    const { shape } = options;
    const { cx, cy, innerR } = geom;
    const hsv = readHsv();
    // "always snap to grid" (the shape's own grid) — or Ctrl TEMP snapping
    // while the key is held during the drag.
    const snapActive = (options.shapeSnap ?? false) || ctrlKey;
    let next: Hsv | null = null;

    if (shape === "square") {
      // Un-rotate the pointer into the square's local coordinate space.
      const rotation = getShapeRotation(hsv);
      const local = rotatePoint({ x, y }, cx, cy, -rotation);
      const lx = local.x;
      const ly = local.y;
      const side = innerR * Math.SQRT2;
      const half = side / 2;
      const left = cx - half;
      const top = cy - half;
      const s = clamp((lx - left) / side, 0, 1);
      const v = clamp(1 - (ly - top) / side, 0, 1);
      next = { ...hsv, s, v };
    } else if (shape === "disk") {
      // Disk uses the same SV mapping as the square (circumscribing square,
      // side = 2·innerR). Un-rotate the pointer first.
      const rotation = getShapeRotation(hsv);
      const local = rotatePoint({ x, y }, cx, cy, -rotation);
      const lx = local.x;
      const ly = local.y;
      const side = 2 * innerR;
      const left = cx - innerR;
      const top = cy - innerR;
      const s = clamp((lx - left) / side, 0, 1);
      const v = clamp(1 - (ly - top) / side, 0, 1);
      next = { ...hsv, s, v };
    } else if (shape === "triangle") {
      const r = innerR;
      // When rotateShape is enabled, the triangle is drawn rotated. Un-rotate
      // the pointer point into the triangle's local coordinate space before
      // computing barycentric coordinates.
      const rotation = getShapeRotation(hsv);
      const local = rotatePoint({ x, y }, cx, cy, -rotation);
      const lx = local.x;
      const ly = local.y;

      const Ax = cx;
      const Ay = cy - r;
      const Bx = cx + (r * Math.sqrt(3)) / 2;
      const By = cy + r / 2;
      const Cx = cx - (r * Math.sqrt(3)) / 2;
      const Cy = cy + r / 2;

      const det = (By - Cy) * (Ax - Cx) + (Cx - Bx) * (Ay - Cy);
      if (Math.abs(det) < 1e-9) return;
      const invDet = 1 / det;
      const alpha = ((By - Cy) * (lx - Cx) + (Cx - Bx) * (ly - Cy)) * invDet;
      const beta = ((Cy - Ay) * (lx - Cx) + (Ax - Cx) * (ly - Cy)) * invDet;
      const gamma = 1 - alpha - beta;

      // Clamp to the triangle (project to nearest edge if outside).
      let a = alpha < 0 ? 0 : alpha;
      let b = beta < 0 ? 0 : beta;
      let gm = gamma < 0 ? 0 : gamma;
      const sum = a + b + gm;
      if (sum <= 0) return;
      a /= sum;
      b /= sum;
      gm /= sum;

      const v = a + b;
      const s = v > 0 ? b / v : 0;
      next = { ...hsv, s, v };
    }

    if (!next) return;
    if (snapActive) next = { ...next, ...snapShapeSv(geom, next.s, next.v) };
    writeHsv(next);
  };

  // --------------------------------------------------------------------------
  // Keyboard interaction
  // --------------------------------------------------------------------------

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed) return;
    const step = e.shiftKey ? 10 : 1;
    const hasInner = options.shape !== "none";
    let handled = false;

    switch (e.key) {
      case "ArrowLeft":
        if ((e.ctrlKey || e.metaKey) && hasInner) {
          adjustSaturation(-step);
        } else {
          adjustHue(-step);
        }
        handled = true;
        break;
      case "ArrowRight":
        if ((e.ctrlKey || e.metaKey) && hasInner) {
          adjustSaturation(step);
        } else {
          adjustHue(step);
        }
        handled = true;
        break;
      case "ArrowUp":
        if (hasInner) {
          adjustValue(step);
        } else {
          adjustHue(step);
        }
        handled = true;
        break;
      case "ArrowDown":
        if (hasInner) {
          adjustValue(-step);
        } else {
          adjustHue(-step);
        }
        handled = true;
        break;
      case "Home":
        setHue(0);
        handled = true;
        break;
      case "End":
        setHue(360);
        handled = true;
        break;
      default:
        break;
    }

    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  /** Hue ± delta (degrees), S and V kept. Snaps to the grid while the
   *  "always snap to grid" option is on. */
  const adjustHue = (delta: number): void => {
    const hsv = readHsv();
    const next = clampHue(hsv.h + delta);
    writeHsv({ ...hsv, h: options.snap ? snapHue(next, Math.max(1, Math.round(options.ringGridSubdivisions ?? RING_GRID_SUB))) : next });
  };

  /** Absolute hue (Home = 0 / End = 360 — the same red-top position on
   *  the circular hue domain; the write round-trips through the hex
   *  color, which normalizes 360 → 0). */
  const setHue = (hue: number): void => {
    const hsv = readHsv();
    writeHsv({ ...hsv, h: clampHue(options.snap ? snapHue(hue, Math.max(1, Math.round(options.ringGridSubdivisions ?? RING_GRID_SUB))) : hue) });
  };

  /** Saturation ± delta (percentage points), H and V kept. */
  const adjustSaturation = (delta: number): void => {
    const hsv = readHsv();
    writeHsv({ ...hsv, s: clamp(hsv.s + delta / 100, 0, 1) });
  };

  /** Value ± delta (percentage points), H and S kept. */
  const adjustValue = (delta: number): void => {
    const hsv = readHsv();
    writeHsv({ ...hsv, v: clamp(hsv.v + delta / 100, 0, 1) });
  };

  // --------------------------------------------------------------------------
  // ARIA
  // --------------------------------------------------------------------------

  const updateAria = (): void => {
    const hex = ctx.getColor();
    const hsv = readHsv();
    canvas.setAttribute("aria-valuetext", `Hue ${Math.round(hsv.h)}°, ${hex}`);
  };

  // --------------------------------------------------------------------------
  // Options changes (the app's settings, live)
  // --------------------------------------------------------------------------

  const onOptionsChanged = (): void => {
    if (destroyed) return;
    options = readOptions();
    updateCanvasSize(getGeometry(), getDpr());
    invalidateWheelCache();
    invalidateInnerCache();
    scheduleRender();
  };

  // --------------------------------------------------------------------------
  // Mount
  // --------------------------------------------------------------------------

  const unsubscribeColor = ctx.onColorChange(scheduleRender);
  const unsubscribeOptions = ctx.onOptionsChange
    ? ctx.onOptionsChange(onOptionsChanged)
    : null;

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("keydown", onKeyDown);

  const ro = new ResizeObserver(handleResize);
  ro.observe(wrapper);

  updateCanvasSize(getGeometry(), getDpr());
  render();
  updateAria();

  return () => {
    destroyed = true;
    unsubscribeColor();
    if (unsubscribeOptions) unsubscribeOptions();
    ro.disconnect();
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("keydown", onKeyDown);
    if (pointerState) {
      try {
        canvas.releasePointerCapture(pointerState.pointerId);
      } catch {
        /* ignore */
      }
      pointerState = null;
    }
    dragToken = null;
    wheelCache = null;
    wheelCacheCtx = null;
    innerCache = null;
    innerCacheCtx = null;
    host.replaceChildren();
  };
}
