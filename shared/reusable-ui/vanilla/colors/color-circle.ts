/**
 * Reusable UI (vanilla) — Color Circle (regular one-thumb picker)
 * ================================================================
 * A REGULAR CIRCULAR COLOR PICKER: a hue disk (angle = hue, radius =
 * saturation) with ONE draggable thumb — the current color. The former
 * Adobe Color-style HARMONY PALETTE (rule-derived markers, radial links,
 * locks, index labels) is detached: the harmony engine (./harmony.ts)
 * stays on disk as a delayed feature library but is no longer imported.
 *
 * The context contract:
 *
 *   - The thumb IS the current color: its hue/saturation/lightness
 *     mirror `ctx.getColor()` (the project's Hsl s/l are 0..1 fractions;
 *     the component keeps the original's internal units — saturation
 *     0..1, lightness 0..100 — and converts on the boundary). The hue
 *     comes through the shared sticky-hue memory, so degenerate colors
 *     (black/gray/white) keep the last meaningful hue.
 *   - Dragging the thumb writes the new color through `ctx.setColor`
 *     with ONE coalescing token per gesture (one undo step); the
 *     lightness stays fixed during the drag. The EXACT hsv floats ride
 *     along so the other editors echo without a hex round-trip wobble.
 *   - SNAP GRID: `snapping` locks picks to the grid — MAIN AND SUB alike
 *     (spokes and ring fractions at the full drawn lattice density; a
 *     snapped pick can land on any rendered grid node) — and always shows
 *     it. With snapping off, holding Ctrl during a drag temporarily snaps
 *     to the same lattice. The enhanced grid also draws a lighter SUB grid
 *     between the main lines (gridSubdivisions steps, 0 = none).
 *   - Options (size / snapping / gridMode / gridDivisions /
 *     gridSubdivisions) arrive via `ctx.getOptions()` and re-apply live
 *     through `ctx.onOptionsChange`. The delayed harmony /
 *     showHarmonyLinks options are ignored entirely.
 *
 * Rendering is a DPR-aware canvas (cached conic hue disk) sized
 * dock-aware: the wheel never grows beyond its configured size and scales
 * down when the host is smaller.
 *
 * Architecture position: shared/reusable-ui/vanilla/colors (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/color.css";
import { hslToHex, hslToHsv as hslToHsvExact } from "@shared/domain-foundation";
import { hexToHslMem } from "./hue-memory";
import type { ColorCircleContext, ColorCircleOptions } from "./context";
import { drawUnifiedThumb } from "./thumb";
import { applyStyles, el } from "../docking/dom";

// --------------------------------------------------------------------------
// Internal model (the original's units)
// --------------------------------------------------------------------------

/** The thumb's color state — the CURRENT COLOR mirrored in the circle's
 *  internal units (the original component's representation). */
interface BaseColor {
  /** 0–360 absolute. */
  hue: number;
  /** 0–1 — the radial distance from the center / the disk radius. */
  saturation: number;
  /** 0–100 (HSL L) — lives off the wheel; kept for the write path. */
  lightness: number;
}

/** Marker padding around the hue disk (the original geometry). */
const CIRCLE_PAD = 18;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Normalize a hue to [0, 360) (inlined from the harmony module — the
 *  circle no longer imports the delayed harmony engine). */
function wrapHue(hue: number): number {
  return ((hue % 360) + 360) % 360;
}

/** (original) HSV → RGB for canvas painting — s/v in 0–100. */
function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  h = wrapHue(h);
  s = clamp(s, 0, 100) / 100;
  v = clamp(v, 0, 100) / 100;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

/** Inner snap-ring count for a division setting (the original). */
function ringCountFromDivisions(divisions: number): number {
  return Math.max(1, Math.floor(divisions / 2) - 1);
}

// --------------------------------------------------------------------------
// Component
// --------------------------------------------------------------------------

/**
 * Mount the color circle into `host` (a docking panel body or any block
 * container). Returns a dispose function that removes the listeners, the
 * resize observer and the host children; renders are guarded afterwards.
 */
export function mountColorCircle(ctx: ColorCircleContext, host: HTMLElement): () => void {
  // ---- lifecycle ----
  let destroyed = false;
  let renderScheduled = false;
  let rafId: number | null = null;

  // ---- options (the app delivers the full set; clamped like the original) ----
  const readOptions = (): ColorCircleOptions => {
    const o = ctx.getOptions();
    return {
      harmony: o.harmony,
      size: Math.max(80, Math.round(o.size)),
      snapping: o.snapping,
      gridMode: o.gridMode,
      gridDivisions: Math.max(2, Math.round(o.gridDivisions)),
      // SUB grid steps between the main grid lines (0 = none; fallback 4)
      gridSubdivisions: clamp(Math.round(o.gridSubdivisions ?? 4), 0, 12),
      // the delayed harmony options pass through untouched (ignored here)
      showHarmonyLinks: o.showHarmonyLinks,
    };
  };
  let options = readOptions();

  // ---- thumb state (the current color mirrored in circle units) ----
  // Filled by syncBaseFromColor() below — through the SHARED sticky-hue
  // memory, so a black/gray current color keeps the last meaningful hue.
  const base: BaseColor = { hue: 0, saturation: 1, lightness: 50 };

  // ---- gesture state ----
  let pointerState: { pointerId: number } | null = null;
  let dragToken: string | null = null;
  /** Ctrl temporary snap: once any event of the current drag was
   *  Ctrl-held (with snapping off), the grid stays visible until the
   *  drag ends. */
  let dragShowsGrid = false;
  let keyToken: string | null = null;
  let keyTokenAt = 0;

  // ---- hue-disk cache ----
  let diskCache: HTMLCanvasElement | null = null;
  let diskCacheCtx: CanvasRenderingContext2D | null = null;
  let diskCacheKey = "";

  // ---- DOM ----
  const wrapper = el("div", { class: "col-circle" });
  const canvas = el("canvas", {
    class: "col-circle-canvas",
    role: "application",
    "aria-label": "Color circle. Drag the thumb to pick hue and saturation; hold Ctrl to snap to the grid.",
    tabindex: "0",
  });
  wrapper.appendChild(canvas);
  host.replaceChildren(wrapper);

  const g = canvas.getContext("2d");
  if (!g) throw new Error("color-circle: 2D context unavailable");

  // --------------------------------------------------------------------
  // Geometry + layout (original `geom` + the house dock-aware sizing)
  // --------------------------------------------------------------------

  /** The original geometry: pad = 18, total = size + pad*2, center/radius
   *  in the wheel's logical (unshrunken) space. */
  const geom = (): { size: number; r: number; cx: number; cy: number; pad: number } => {
    const size = options.size + CIRCLE_PAD * 2;
    const r = options.size / 2;
    return { size, r, cx: size / 2, cy: size / 2, pad: CIRCLE_PAD };
  };

  /** Dock-aware layout: the wrapper fills the host (flex center); the
   *  wheel displays at min(total, host size) — never larger than the
   *  configured size, scaled down when the dock is smaller. null while
   *  the dock is 0-sized (render is skipped). */
  const layout = (): { display: number; scale: number } | null => {
    const w = wrapper.clientWidth;
    const h = wrapper.clientHeight;
    if (w <= 0 || h <= 0) return null;
    const total = geom().size;
    const display = Math.min(total, w, h);
    return { display, scale: display / total };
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

  // --------------------------------------------------------------------
  // The binding model (thumb ⇄ current color)
  // --------------------------------------------------------------------

  /** The thumb mirrors the current color: hue/saturation/lightness from
   *  `ctx.getColor()` (Hsl s/l 0..1 → the circle's internal saturation
   *  0..1 + lightness 0..100). The hue comes through the shared sticky-hue
   *  memory so degenerate colors (black/gray/white) keep the last
   *  meaningful hue. */
  const syncBaseFromColor = (): void => {
    const hsl = hexToHslMem(ctx.getColor());
    base.hue = hsl.h;
    base.saturation = hsl.s;
    base.lightness = hsl.l * 100;
  };
  syncBaseFromColor(); // mount: the thumb = the current color

  const updateAria = (): void => {
    canvas.setAttribute("aria-valuenow", String(Math.round(base.hue)));
    canvas.setAttribute(
      "aria-valuetext",
      `Hue ${Math.round(base.hue)} degrees, saturation ${Math.round(base.saturation * 100)} percent`,
    );
  };

  // --------------------------------------------------------------------
  // Rendering (1:1 port; all drawing in the wheel's logical space under
  // the dock scale)
  // --------------------------------------------------------------------

  const render = (): void => {
    if (destroyed) return;
    const lo = layout();
    if (!lo) return; // dock not laid out yet
    const { size: total } = geom();
    const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    const backing = Math.round(lo.display * dpr);
    if (canvas.width !== backing || canvas.height !== backing) {
      canvas.width = backing;
      canvas.height = backing;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const wpx = `${lo.display}px`;
    if (canvas.style.width !== wpx) {
      applyStyles(canvas, { width: wpx, height: wpx });
    }

    g.clearRect(0, 0, lo.display, lo.display);
    g.save();
    g.scale(lo.scale, lo.scale);
    renderDisk(lo.display, lo.scale, dpr);
    // the grid shows when snapping is ON, or for the rest of a drag that
    // has used the Ctrl temporary snap (dragShowsGrid)
    if (options.snapping || dragShowsGrid) renderGrid();
    renderThumb();
    g.restore();
  };

  /** Cached conic hue disk (start -PI/2, 15° stops) + radial
   *  white→transparent saturation overlay + rgba(0,0,0,0.35) border — the
   *  original renderDisk; the cache keys on display size × DPR. */
  const renderDisk = (display: number, scale: number, dpr: number): void => {
    const { size: total, cx, cy, r } = geom();
    const key = `disk-${display}-${dpr}`;
    if (key !== diskCacheKey || !diskCache || !diskCacheCtx) {
      if (!diskCache) {
        diskCache = document.createElement("canvas");
        diskCacheCtx = diskCache.getContext("2d");
      }
      const cache = diskCache;
      const cctx = diskCacheCtx;
      if (!cache || !cctx) return; // 2D context unavailable — skip the disk
      const backing = Math.round(display * dpr);
      if (cache.width !== backing) {
        cache.width = backing;
        cache.height = backing;
      }
      cctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
      cctx.clearRect(0, 0, total, total);
      if (typeof cctx.createConicGradient === "function") {
        const grad = cctx.createConicGradient(-Math.PI / 2, cx, cy);
        for (let h = 0; h <= 360; h += 15) {
          const rgb = hsvToRgb(h % 360, 100, 100);
          grad.addColorStop(h / 360, `rgb(${rgb.r},${rgb.g},${rgb.b})`);
        }
        grad.addColorStop(1, "rgb(255,0,0)");
        cctx.beginPath();
        cctx.arc(cx, cy, r, 0, Math.PI * 2);
        cctx.fillStyle = grad;
        cctx.fill();
      }
      const satGrad = cctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      satGrad.addColorStop(0, "rgba(255,255,255,1)");
      satGrad.addColorStop(1, "rgba(255,255,255,0)");
      cctx.beginPath();
      cctx.arc(cx, cy, r, 0, Math.PI * 2);
      cctx.fillStyle = satGrad;
      cctx.fill();
      cctx.beginPath();
      cctx.arc(cx, cy, r, 0, Math.PI * 2);
      cctx.strokeStyle = "rgba(255,255,255,0.6)";
      cctx.lineWidth = 1;
      cctx.stroke();
      diskCacheKey = key;
    }
    if (diskCache) g.drawImage(diskCache, 0, 0, total, total);
  };

  /** The polar snap grid — MAIN + SUB, the board's grid-and-sub-grid design
   *  translated to polar coordinates. ONE COMPLETE LATTICE: the spokes
   *  (main at i/divisions, sub between them) cross the rings (main at
   *  i/(ringCount+1), sub subdividing every main band — including the
   *  center band and the rim band) and the RIM.
   *
   *  LINES mode draws the full lines/rings (main strong — the original
   *  dark-then-white double stroke; sub lighter/thinner). DOTS mode places
   *  a dot at EVERY lattice intersection exactly like the board's dot
   *  grid (a dot on every sub crossing, the main crossings bigger and
   *  brighter): MAIN dots (ring-or-rim × main spoke) at the original
   *  weights, SUB dots smaller at every other crossing ((main ring ∪ sub
   *  ring ∪ rim) × sub spoke AND (sub ring) × main spoke — a complete
   *  rectangular-in-polar lattice; nothing is skipped, so the distribution
   *  reads as even concentric "rows" and radial "columns"). Each dot
   *  carries a dark halo so it stays visible over the brightest hues, and
   *  a density guard shrinks the innermost rings' sub dots (a ring only
   *  carries the dots that FIT — the inner rings would otherwise fuse
   *  into a glow). */
  const renderGrid = (): void => {
    const { cx, cy, r } = geom();
    const { gridMode, gridDivisions } = options;
    const sub = clamp(Math.round(options.gridSubdivisions ?? 4), 0, 12);
    const ringCount = ringCountFromDivisions(gridDivisions);
    const mainRingRadii: number[] = [];
    for (let i = 1; i <= ringCount; i++) mainRingRadii.push((r * i) / (ringCount + 1));
    const subRingRadii: number[] = [];
    if (sub > 1) {
      const steps = (ringCount + 1) * sub;
      for (let j = 1; j < steps; j++) {
        if (j % sub !== 0) subRingRadii.push((r * j) / steps);
      }
    }
    const mainSpokeRad = (i: number): number => ((i * (360 / gridDivisions) - 90) * Math.PI) / 180;
    const subSpokeRad = (i: number, s: number): number =>
      ((360 * (i / gridDivisions + s / (gridDivisions * sub)) - 90) * Math.PI) / 180;
    /** One dot with a dark halo — the halo keeps it readable over the
     *  brightest hues (the yellow band washed pure-white dots out). */
    const dot = (rr: number, rad: number, radius: number): void => {
      const x = cx + rr * Math.cos(rad);
      const y = cy + rr * Math.sin(rad);
      g.beginPath();
      g.arc(x, y, radius + 0.9, 0, Math.PI * 2);
      g.fillStyle = "rgba(255,255,255,0.72)";
      g.fill();
      g.beginPath();
      g.arc(x, y, radius, 0, Math.PI * 2);
      g.fillStyle = "rgba(255,255,255,0.9)";
      g.fill();
    };
    /** The arc spacing between `count` evenly spread dots on a ring of
     *  radius `rr` — the DENSITY GUARD: a ring only carries dots while the
     *  spacing leaves each dot its own room (>= ~2.2 dot radii). */
    const hasRoom = (rr: number, count: number, dotRadius: number): boolean =>
      rr <= 0 ? false : ((2 * Math.PI * rr) / Math.max(1, count)) >= dotRadius * 2.2;
    g.save();
    if (gridMode === "dots") {
      // MAIN dots (original weights): center, ring×spoke, rim×spoke — the
      // halo makes the old translucent fills unnecessary
      const dotR = 2.2;
      const mainCount = gridDivisions;
      const centerDot = 2.6;
      g.beginPath();
      g.arc(cx, cy, centerDot + 0.9, 0, Math.PI * 2);
      g.fillStyle = "rgba(255,255,255,0.72)";
      g.fill();
      g.beginPath();
      g.arc(cx, cy, centerDot, 0, Math.PI * 2);
      g.fillStyle = "rgba(255,255,255,0.9)";
      g.fill();
      for (const rr of mainRingRadii) {
        if (!hasRoom(rr, mainCount, dotR)) continue;
        for (let i = 0; i < mainCount; i++) dot(rr, mainSpokeRad(i), dotR);
      }
      for (let i = 0; i < mainCount; i++) dot(r, mainSpokeRad(i), dotR);
      // SUB dots (smaller) — the COMPLETE lattice: every crossing that is
      // not a main×main one carries a sub dot, on the main rings, the sub
      // rings AND the rim, on both the sub spokes and the main spokes (a
      // ring skips its sub dots entirely only when they cannot FIT — the
      // innermost rings would fuse into a glow)
      if (sub > 1) {
        const subDotR = 1.4;
        const subCount = gridDivisions * sub;
        const ringFitsSub = (rr: number): boolean => hasRoom(rr, subCount, subDotR);
        // (main ring | sub ring | rim) × SUB spoke
        for (const rr of mainRingRadii) {
          if (!ringFitsSub(rr)) continue;
          for (let i = 0; i < gridDivisions; i++) {
            for (let s = 1; s < sub; s++) dot(rr, subSpokeRad(i, s), subDotR);
          }
        }
        for (const rr of subRingRadii) {
          if (!ringFitsSub(rr)) continue;
          for (let i = 0; i < gridDivisions; i++) {
            for (let s = 1; s < sub; s++) dot(rr, subSpokeRad(i, s), subDotR);
          }
        }
        for (let i = 0; i < gridDivisions; i++) {
          for (let s = 1; s < sub; s++) dot(r, subSpokeRad(i, s), subDotR);
        }
        // SUB ring × MAIN spoke (the missing lattice column — sub rings
        // carry main-spoke dots too, so the radial "rows" read complete)
        for (const rr of subRingRadii) {
          if (!hasRoom(rr, gridDivisions, subDotR)) continue;
          for (let i = 0; i < gridDivisions; i++) dot(rr, mainSpokeRad(i), subDotR);
        }
      }
    } else {
      // MAIN rings (original dark-then-white double stroke).
      for (const rr of mainRingRadii) {
        g.beginPath();
        g.arc(cx, cy, rr, 0, Math.PI * 2);
        g.strokeStyle = "rgba(255,255,255,0.6)";
        g.lineWidth = 3;
        g.stroke();
        g.beginPath();
        g.arc(cx, cy, rr, 0, Math.PI * 2);
        g.strokeStyle = "rgba(255,255,255,0.85)";
        g.lineWidth = 1.5;
        g.stroke();
      }
      // MAIN spokes (original weights).
      for (let i = 0; i < gridDivisions; i++) {
        const rad = mainSpokeRad(i);
        const ex = cx + r * Math.cos(rad);
        const ey = cy + r * Math.sin(rad);
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(ex, ey);
        g.strokeStyle = "rgba(255,255,255,0.55)";
        g.lineWidth = 2.5;
        g.stroke();
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(ex, ey);
        g.strokeStyle = "rgba(255,255,255,0.7)";
        g.lineWidth = 1;
        g.stroke();
      }
      // SUB grid (lighter/thinner strokes on both rings and spokes).
      if (sub > 1) {
        for (const rr of subRingRadii) {
          g.beginPath();
          g.arc(cx, cy, rr, 0, Math.PI * 2);
          g.strokeStyle = "rgba(255,255,255,0.34)";
          g.lineWidth = 1.5;
          g.stroke();
          g.beginPath();
          g.arc(cx, cy, rr, 0, Math.PI * 2);
          g.strokeStyle = "rgba(255,255,255,0.4)";
          g.lineWidth = 0.75;
          g.stroke();
        }
        for (let i = 0; i < gridDivisions; i++) {
          for (let s = 1; s < sub; s++) {
            const rad = subSpokeRad(i, s);
            const ex = cx + r * Math.cos(rad);
            const ey = cy + r * Math.sin(rad);
            g.beginPath();
            g.moveTo(cx, cy);
            g.lineTo(ex, ey);
            g.strokeStyle = "rgba(255,255,255,0.34)";
            g.lineWidth = 1.5;
            g.stroke();
            g.beginPath();
            g.moveTo(cx, cy);
            g.lineTo(ex, ey);
            g.strokeStyle = "rgba(255,255,255,0.4)";
            g.lineWidth = 0.75;
            g.stroke();
          }
        }
      }
    }
    g.restore();
  };

  /** The thumb position (angle = hue − 90°, radius = saturation × r). */
  const getThumbPosition = (): { x: number; y: number } => {
    const { cx, cy, r } = geom();
    const rad = ((base.hue - 90) * Math.PI) / 180;
    const rr = base.saturation * r;
    return { x: cx + rr * Math.cos(rad), y: cy + rr * Math.sin(rad) };
  };

  /** The ONE thumb — the shared unified design (white halo ring + dark
   *  inner border ring + transparent circular center: the disk shows
   *  through). The active emphasis rides on the drag state. */
  const renderThumb = (): void => {
    const { x, y } = getThumbPosition();
    drawUnifiedThumb(g, { x, y, radius: 7.5, active: pointerState != null });
  };

  // --------------------------------------------------------------------
  // Pointer interaction (drag + pointer capture)
  // --------------------------------------------------------------------

  /** Pointer → wheel-space coordinates (original getCanvasPoint: the
   *  rect-based scale maps the displayed size back to logical space). */
  const getCanvasPoint = (e: PointerEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    const { size } = geom();
    const scale = size / (rect.width || size);
    return { x: (e.clientX - rect.left) * scale, y: (e.clientY - rect.top) * scale };
  };

  /** Snap a hue (degrees) to the nearest spoke — MAIN or SUB: with a sub
   *  grid configured the snap targets include every SUB spoke between the
   *  main ones (the full drawn lattice), so a snapped pick can land on any
   *  rendered grid node, main or sub. */
  const snapToGrid = (hue: number): number => {
    const sub = clamp(Math.round(options.gridSubdivisions ?? 4), 0, 12);
    const divisions = sub > 1 ? options.gridDivisions * sub : options.gridDivisions;
    const step = 360 / divisions;
    return Math.round(hue / step) * step;
  };

  /**
   * Move the thumb to a pointer position: hue = the angle, saturation =
   * the radial distance (clamped to the disk). `snapActive` — the
   * options.snapping setting, or Ctrl held during a drag — locks the hue
   * to the grid spokes and the saturation to the ring fractions — MAIN
   * and SUB alike (the snap targets are the full drawn lattice, so a
   * snapped pick can land on any rendered grid node).
   * The new color is written through `ctx.setColor` with the gesture's
   * coalescing token (lightness kept; the EXACT hsv floats ride along —
   * h/s from the pointer geometry, l kept — so the other editors echo
   * without a hex round-trip wobble).
   */
  const updateColorFromPoint = (x: number, y: number, snapActive: boolean): void => {
    const { cx, cy, r } = geom();
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    let theta = (Math.atan2(dx, -dy) * 180) / Math.PI;
    if (theta < 0) theta += 360;
    let hue = wrapHue(theta);
    let sat = clamp(dist / r, 0, 1);
    if (snapActive) {
      hue = snapToGrid(hue);
      // the radial lattice: (ringCount + 1) * sub steps — the sub rings
      // subdivide every main band INCLUDING the center band and the rim
      // band, so the fractions cover main rings, sub rings and the rim
      const sub = clamp(Math.round(options.gridSubdivisions ?? 4), 0, 12);
      const ringCount = ringCountFromDivisions(options.gridDivisions);
      const steps = sub > 1 ? (ringCount + 1) * sub : ringCount + 1;
      const ringFrac = 1 / steps;
      sat = Math.round(sat / ringFrac) * ringFrac;
    }
    base.hue = hue;
    base.saturation = sat;
    const baseHsl = { h: base.hue, s: base.saturation, l: base.lightness / 100 };
    ctx.setColor(hslToHex(baseHsl), dragToken ?? undefined, { hsv: hslToHsvExact(baseHsl) });
    scheduleRender();
    updateAria();
  };

  const onPointerDown = (e: PointerEvent): void => {
    if (destroyed) return;
    pointerState = { pointerId: e.pointerId };
    dragToken = `col-circle-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (e.ctrlKey) dragShowsGrid = true;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // capture is best-effort (the drag still tracks via move events)
    }
    const { x, y } = getCanvasPoint(e);
    updateColorFromPoint(x, y, options.snapping || e.ctrlKey);
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (!pointerState) return;
    // Ctrl = temporary snap for THIS move (per-event decision); once used,
    // the grid stays visible until the drag ends.
    if (e.ctrlKey) dragShowsGrid = true;
    const { x, y } = getCanvasPoint(e);
    updateColorFromPoint(x, y, options.snapping || e.ctrlKey);
    e.preventDefault();
  };

  const onPointerUp = (e: PointerEvent): void => {
    if (!pointerState) return;
    try {
      canvas.releasePointerCapture(pointerState.pointerId);
    } catch {
      // already released (pointercancel path)
    }
    pointerState = null;
    dragToken = null;
    dragShowsGrid = false;
    scheduleRender(); // drop the Ctrl temporary grid reveal
  };

  // --------------------------------------------------------------------
  // Keyboard (hue steps; snapping follows the options setting only)
  // --------------------------------------------------------------------

  /** One coalescing token per keyboard burst (600 ms window — the house
   *  gesture discipline, like the color ranges). */
  const keyBurstToken = (): string => {
    const now = Date.now();
    if (keyToken == null || now - keyTokenAt > 600) {
      keyToken = `col-circle-${now}-${Math.random().toString(36).slice(2, 8)}`;
    }
    keyTokenAt = now;
    return keyToken;
  };

  /** Left/Down = hue −step, Right/Up = +step (Shift = 15° steps), Home = 0,
   *  End = 360. Snapping follows the OPTIONS setting only (Ctrl has no
   *  meaning outside a drag): when on, the resulting hue locks to the
   *  MAIN grid like the wheel's keyboard. Writes are burst-coalesced
   *  through the context. */
  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed) return;
    const step = e.shiftKey ? 15 : 1;
    let delta = 0;
    let handled = false;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        delta = -step;
        handled = true;
        break;
      case "ArrowRight":
      case "ArrowUp":
        delta = step;
        handled = true;
        break;
      case "Home":
        delta = -base.hue;
        handled = true;
        break;
      case "End":
        delta = 360 - base.hue;
        handled = true;
        break;
    }
    if (!handled) return;
    e.preventDefault();
    let hue = wrapHue(base.hue + delta);
    if (options.snapping) hue = snapToGrid(hue);
    if (hue !== base.hue) {
      base.hue = hue;
      ctx.setColor(
        hslToHex({ h: base.hue, s: base.saturation, l: base.lightness / 100 }),
        keyBurstToken(),
      );
    }
    scheduleRender();
    updateAria();
  };

  // --------------------------------------------------------------------
  // Context subscriptions
  // --------------------------------------------------------------------

  /** The current color changed (any source): the thumb mirrors it. */
  const onExternalColor = (): void => {
    if (destroyed) return;
    syncBaseFromColor();
    updateAria();
    scheduleRender();
  };

  /** Settings changed: re-read + re-render (size / grid / snapping
   *  edits; size changes re-key the disk cache automatically through the
   *  next layout). The harmony option is ignored entirely. */
  const onOptionsChanged = (): void => {
    if (destroyed) return;
    options = readOptions();
    scheduleRender();
  };

  // --------------------------------------------------------------------
  // Wire up + first render
  // --------------------------------------------------------------------

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("keydown", onKeyDown);

  const unsubColor = ctx.onColorChange(onExternalColor);
  const unsubOptions = ctx.onOptionsChange(onOptionsChanged);
  const ro = new ResizeObserver(scheduleRender);
  ro.observe(wrapper);

  render();
  updateAria();

  return () => {
    if (destroyed) return;
    destroyed = true;
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("keydown", onKeyDown);
    if (pointerState) {
      try {
        canvas.releasePointerCapture(pointerState.pointerId);
      } catch {
        // best-effort release
      }
      pointerState = null;
    }
    unsubColor();
    unsubOptions();
    ro.disconnect();
    if (rafId != null) cancelAnimationFrame(rafId);
    diskCache = null;
    diskCacheCtx = null;
    host.replaceChildren();
  };
}
