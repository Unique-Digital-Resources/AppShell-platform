/**
 * Reusable UI (vanilla) — Color Range (the 1D color slider)
 * ============================================================
 * The COLOR RANGE editor: ONE gradient slider over a single dimension of
 * the current color — the original component's four track modes, mounted
 * as one instance per mode by the app's ranges stack:
 *
 *   hue       — 0..360, the full hue spectrum
 *   lightness — 0..100, black → the base color → white
 *   contrast  — 0..100, the base color mixed toward black / white
 *   alpha     — 0..1, transparent → opaque over a checkerboard
 *
 * The component owns NO value state: every render reads the
 * ColorRangeContext (mode, value, base color, result color, options) and
 * user gestures write back through `setValue` — one coalescing token per
 * drag gesture / keypress, so one gesture = one undo step (the house
 * discipline). Rendering is the original's: the cached rounded-rect
 * gradient track (checkerboard under alpha) + the UNIFIED circular thumb
 * (white halo ring, dark mid ring, transparent center — the track's color
 * shows through) centered on the track, plus the CENTERED SNAP-MARKER GRID
 * (a marker at every snap step, the center one emphasized) inside the bar
 * body; horizontal by default, vertical when the host is
 * taller than wide, the track's long dimension filling the host. Pointer
 * drags jump to the click point under pointer capture; SNAP (the option,
 * or Ctrl held during the drag) quantizes to the mode's snap step and
 * magnets to the center. The canvas is a focusable slider (arrows ±step,
 * Shift ×10, Home/End).
 *
 * Architecture position: shared/reusable-ui/vanilla/colors (reusable
 * presentation, framework-free). Rendering + interaction ported 1:1 from
 * the standalone vanilla ColorRange component.
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/color.css";
import { hexToRgb, hsvToRgb } from "@shared/domain-foundation";
import { COLOR_RANGE_SPEC, type ColorRangeContext, type ColorRangeMode } from "./context";
import { drawUnifiedThumb, unifiedThumbRadiusForBar } from "./thumb";
import { applyStyles, el } from "../docking/dom";

/** Track padding (CSS px) — room for the thumb inside the canvas. */
const PAD = 8;
/** Minimum track length (the long dimension, CSS px). */
const MIN_LEN = 40;
/** Minimum track thickness (the short dimension, CSS px). */
const MIN_THICKNESS = 6;

/** SNAP steps per mode (hue 15°, lightness/contrast 10, alpha 0.05). */
const SNAP_STEPS: Record<ColorRangeMode, number> = {
  hue: 15,
  lightness: 10,
  contrast: 10,
  alpha: 0.05,
};
/** The center magnet's pull radius, as a fraction of the value range. */
const CENTER_MAGNET = 0.03;

/** Effective padding for a track thickness — the unified thumb (a circle
 *  of radius `thickness/2 + 4` centered ON the track) must fit INSIDE the
 *  canvas along BOTH axes, so the pad grows with the thumb radius. */
const padFor = (thickness: number): number =>
  Math.max(PAD, Math.ceil(unifiedThumbRadiusForBar(thickness)));

/** The measured geometry of one render (CSS px — the original's Geometry). */
interface Geometry {
  /** Total component width (including padding). */
  totalW: number;
  /** Total component height (including padding). */
  totalH: number;
  /** Track x origin (left). */
  tx: number;
  /** Track y origin (top). */
  ty: number;
  /** Track length (the long dimension). */
  tLen: number;
  /** Track thickness (the short dimension). */
  tThick: number;
  /** Thumb center along the track axis (0..tLen). */
  thumbPos: number;
}

/** A measured layout: the geometry + which way the track runs. */
interface Layout {
  geom: Geometry;
  vertical: boolean;
}

/** Clamp v into [min, max]. */
function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Value → 0..1 fraction along the track (per-mode range from the spec). */
function valueToFraction(value: number, mode: ColorRangeMode): number {
  const r = COLOR_RANGE_SPEC[mode];
  return (value - r.min) / (r.max - r.min);
}

/** 0..1 fraction → value (per-mode range from the spec). */
function fractionToValue(frac: number, mode: ColorRangeMode): number {
  const r = COLOR_RANGE_SPEC[mode];
  return r.min + frac * (r.max - r.min);
}

/**
 * Snap a raw dragged value: a magnet to the range's CENTER (within 3% of
 * the range → exactly the center), else the mode's SNAP step (hue 15°,
 * lightness/contrast 10, alpha 0.05).
 */
function snapValue(value: number, mode: ColorRangeMode): number {
  const spec = COLOR_RANGE_SPEC[mode];
  if (Math.abs(valueToFraction(value, mode) - 0.5) <= CENTER_MAGNET) {
    return fractionToValue(0.5, mode);
  }
  const step = SNAP_STEPS[mode];
  return clamp(Math.round(value / step) * step, spec.min, spec.max);
}

/**
 * Format a range value the way the original component labels it (hue →
 * `210°`, alpha → `0.80`, lightness/contrast → `50%`) — the app's ranges
 * stack uses this to render the value label beside each slider.
 */
export function formatRangeValue(mode: ColorRangeMode, value: number): string {
  if (mode === "hue") return `${Math.round(value)}°`;
  if (mode === "alpha") return value.toFixed(2);
  return `${Math.round(value)}%`;
}

/** Rounded-rectangle path helper (the original's —
 * CanvasRenderingContext2D.roundRect may not exist in older browsers). */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function mountColorRange(ctx: ColorRangeContext, host: HTMLElement): () => void {
  let destroyed = false;
  /** ONE coalescing token per drag gesture (null between gestures). */
  let dragToken: string | null = null;
  /** The active pointer capture (the original's pointerState). */
  let pointerState: { pointerId: number } | null = null;
  /** The last rendered layout — pointer handlers map clicks through it. */
  let lastLayout: Layout | null = null;
  // Ctrl (or the snapping option) held during the CURRENT drag — renders
  // the center marker live even when centerMarkers is off (the temporary
  // grid/marker behavior; updated per move, cleared on drag end).
  let liveCenterMarker = false;

  /** Effective track thickness (clamped, same as measure). */
  const effThickness = (): number =>
    Math.max(MIN_THICKNESS, Math.round(ctx.getOptions().thickness));

  const wrapper = el("div", { class: "col-range" });
  const canvas = el("canvas", { class: "col-range-canvas", role: "slider", tabindex: "0" });
  wrapper.appendChild(canvas);
  host.replaceChildren(wrapper);

  const g = canvas.getContext("2d");
  if (!g) throw new Error("color-range: 2D context unavailable");

  /** The cached gradient track, keyed by mode + orientation + geometry +
   *  dpr + base color (the original's trackCache). */
  const trackCache = document.createElement("canvas");
  const trackCacheCtx = trackCache.getContext("2d");
  if (!trackCacheCtx) throw new Error("color-range: track cache 2D context unavailable");
  let trackCacheKey = "";

  /**
   * Measure the host + context → the current layout. The track's LONG
   * dimension fills the host along its axis (horizontal unless the host is
   * taller than wide, then vertical); the wrapper fills the host across the
   * axis and flex-centers the canvas. Returns null while the host is
   * 0-sized (not laid out yet).
   */
  const measure = (): Layout | null => {
    const hw = host.clientWidth;
    const hh = host.clientHeight;
    if (hw <= 0 && hh <= 0) return null; // host 0-sized — skip rendering
    const thickness = effThickness();
    const vertical = hh > hw;
    const pad = padFor(thickness);
    if (vertical) {
      applyStyles(wrapper, { width: `${thickness + pad * 2}px`, height: "100%" });
    } else {
      applyStyles(wrapper, { width: "100%", height: `${thickness + pad * 2}px` });
    }
    const along = vertical ? wrapper.clientHeight : wrapper.clientWidth;
    const tLen = Math.max(MIN_LEN, along - pad * 2);
    const thumbPos = valueToFraction(ctx.getValue(), ctx.getMode()) * tLen;
    const geom: Geometry = vertical
      ? {
          totalW: thickness + pad * 2,
          totalH: tLen + pad * 2,
          tx: pad,
          ty: pad,
          tLen,
          tThick: thickness,
          thumbPos,
        }
      : {
          totalW: tLen + pad * 2,
          totalH: thickness + pad * 2,
          tx: pad,
          ty: pad,
          tLen,
          tThick: thickness,
          thumbPos,
        };
    return { geom, vertical };
  };

  /** Keep the slider semantics in sync with the context (the original's
   *  updateAria — label/min/max/now/text from the mode + value). */
  const updateAria = (): void => {
    const mode = ctx.getMode();
    const value = ctx.getValue();
    const spec = COLOR_RANGE_SPEC[mode];
    canvas.setAttribute("aria-label", `${mode} color range`);
    canvas.setAttribute("aria-valuenow", String(value));
    canvas.setAttribute("aria-valuemin", String(spec.min));
    canvas.setAttribute("aria-valuemax", String(spec.max));
    canvas.setAttribute("aria-valuetext", `${mode} ${formatRangeValue(mode, value)}`);
  };

  /** The 6px checkerboard under the alpha gradient (#ffffff/#cccccc). */
  const drawCheckerboard = (
    target: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void => {
    const cell = 6;
    target.save();
    for (let py = 0; py < h; py += cell) {
      for (let px = 0; px < w; px += cell) {
        const odd = (Math.floor(px / cell) + Math.floor(py / cell)) % 2 === 1;
        target.fillStyle = odd ? "#cccccc" : "#ffffff";
        target.fillRect(x + px, y + py, cell, cell);
      }
    }
    target.restore();
  };

  /** Draw the gradient track + border into a target context (the original's
   *  drawTrackTo — gradient stops 1:1 per mode). */
  const drawTrackTo = (
    target: CanvasRenderingContext2D,
    geom: Geometry,
    vertical: boolean,
    mode: ColorRangeMode,
    baseColor: string,
  ): void => {
    const { tx, ty, tLen, tThick } = geom;
    const horizontal = !vertical;
    const trackW = horizontal ? tLen : tThick;
    const trackH = horizontal ? tThick : tLen;

    // Rounded-rect clip for the track.
    const r = Math.min(tThick / 2, 6);
    target.save();
    target.beginPath();
    roundRect(target, tx, ty, trackW, trackH, r);
    target.clip();

    if (mode === "alpha") {
      // Checkerboard first, then the alpha gradient.
      drawCheckerboard(target, tx, ty, trackW, trackH);
    }

    // The gradient along the track axis.
    let grad: CanvasGradient;
    if (horizontal) {
      grad = target.createLinearGradient(tx, 0, tx + tLen, 0);
    } else {
      grad = target.createLinearGradient(0, ty, 0, ty + tLen);
    }

    const base = hexToRgb(baseColor);
    if (mode === "hue") {
      // 15°-step spectrum stops 0..360 (the base color is ignored).
      for (let h = 0; h <= 360; h += 15) {
        const rgb = hsvToRgb({ h, s: 1, v: 1 });
        grad.addColorStop(h / 360, `rgb(${rgb.r},${rgb.g},${rgb.b})`);
      }
    } else if (mode === "lightness" || mode === "contrast") {
      // Black → the base color → white (stops 0 / 0.5 / 1).
      grad.addColorStop(0, "#000000");
      grad.addColorStop(0.5, `rgb(${base.r},${base.g},${base.b})`);
      grad.addColorStop(1, "#ffffff");
    } else {
      // alpha: transparent → opaque.
      grad.addColorStop(0, `rgba(${base.r},${base.g},${base.b},0)`);
      grad.addColorStop(1, `rgba(${base.r},${base.g},${base.b},1)`);
    }

    target.fillStyle = grad;
    target.fillRect(tx, ty, trackW, trackH);
    target.restore();

    // Track border.
    target.save();
    target.beginPath();
    roundRect(target, tx, ty, trackW, trackH, r);
    target.strokeStyle = "rgba(255,255,255,0.55)";
    target.lineWidth = 1;
    target.stroke();
    target.restore();
  };

  /** Blit the (cached) gradient track onto the main canvas (the original's
   *  renderTrack). */
  const renderTrack = (
    geom: Geometry,
    vertical: boolean,
    mode: ColorRangeMode,
    baseColor: string,
    dpr: number,
  ): void => {
    const key = `track-${mode}-${vertical ? "vertical" : "horizontal"}-${geom.tLen}-${geom.tThick}-${dpr}-${baseColor}`;
    if (key !== trackCacheKey) {
      const bw = Math.round(geom.totalW * dpr);
      const bh = Math.round(geom.totalH * dpr);
      if (trackCache.width !== bw || trackCache.height !== bh) {
        trackCache.width = bw;
        trackCache.height = bh;
      }
      trackCacheCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      trackCacheCtx.clearRect(0, 0, geom.totalW, geom.totalH);
      drawTrackTo(trackCacheCtx, geom, vertical, mode, baseColor);
      trackCacheKey = key;
    }
    g.drawImage(trackCache, 0, 0, geom.totalW, geom.totalH);
  };

  /** The UNIFIED circular thumb (white halo ring + dark mid ring +
   *  transparent center — the track's gradient shows through it), centered
   *  ON the track at the value's fraction. */
  const renderThumb = (geom: Geometry, vertical: boolean): void => {
    const { tx, ty, tThick, thumbPos } = geom;
    const horizontal = !vertical;
    const cx = horizontal ? tx + thumbPos : tx + tThick / 2;
    const cy = horizontal ? ty + tThick / 2 : ty + thumbPos;
    drawUnifiedThumb(g, {
      x: cx,
      y: cy,
      radius: unifiedThumbRadiusForBar(effThickness()),
    });
  };

  /** The CENTERED SNAP-MARKER GRID inside the bar body — the same manner as
   *  the color wheel's snapping lines/dots: a marker at EVERY snap step of
   *  the mode's SNAP grid (hue 15°, lightness/contrast 10, alpha 0.05 —
   *  exactly the positions a snapped pick can land on), with the range's
   *  CENTER marker emphasized (the original's magnet target). "lines" —
   *  ticks across the bar's short dimension (the center tick carries a
   *  1px light core; the step ticks are hairlines); "dots" — dots along
   *  the bar's center line (the center dot bigger, with the dual-color
   *  treatment). Readable over any gradient. Controlled by the
   *  centerMarkers setting + the centerMarkerMode mode; a snapped drag
   *  (the option, or Ctrl held) reveals the grid LIVE even when off. */
  const renderSnapMarkers = (geom: Geometry, vertical: boolean): void => {
    const { tx, ty, tLen, tThick } = geom;
    const mode = ctx.getMode();
    const spec = COLOR_RANGE_SPEC[mode];
    const dots = ctx.getOptions().centerMarkerMode === "dots";
    const step = SNAP_STEPS[mode];
    const count = Math.max(1, Math.round((spec.max - spec.min) / step));
    g.save();
    // clip to the track's rounded rect — the markers live INSIDE the bar
    g.beginPath();
    roundRect(
      g,
      tx,
      ty,
      vertical ? tThick : tLen,
      vertical ? tLen : tThick,
      Math.min(tThick / 2, 6),
    );
    g.clip();
    for (let k = 0; k <= count; k++) {
      const frac = k / count;
      const isCenter = Math.abs(frac - 0.5) < 1e-6;
      // the end ticks (0/1) would just retrace the bar's border — skip them
      if (k === 0 || k === count) continue;
      if (dots) {
        const cx = vertical ? tx + tThick / 2 : tx + frac * tLen;
        const cy = vertical ? ty + frac * tLen : ty + tThick / 2;
        g.beginPath();
        g.arc(cx, cy, isCenter ? 2.5 : 1.6, 0, Math.PI * 2);
        g.fillStyle = isCenter ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.4)";
        g.fill();
        if (isCenter) {
          g.beginPath();
          g.arc(cx, cy, 1.2, 0, Math.PI * 2);
          g.fillStyle = "rgba(255,255,255,0.5)";
          g.fill();
        }
      } else if (vertical) {
        const y = ty + frac * tLen;
        if (isCenter) {
          g.fillStyle = "rgba(255,255,255,0.55)";
          g.fillRect(tx, y - 1, tThick, 2);
          g.fillStyle = "rgba(255,255,255,0.5)";
          g.fillRect(tx, y - 0.5, tThick, 1);
        } else {
          g.fillStyle = "rgba(255,255,255,0.4)";
          g.fillRect(tx, y - 0.5, tThick, 1);
        }
      } else {
        const x = tx + frac * tLen;
        if (isCenter) {
          g.fillStyle = "rgba(255,255,255,0.55)";
          g.fillRect(x - 1, ty, 2, tThick);
          g.fillStyle = "rgba(255,255,255,0.5)";
          g.fillRect(x - 0.5, ty, 1, tThick);
        } else {
          g.fillStyle = "rgba(255,255,255,0.4)";
          g.fillRect(x - 0.5, ty, 1, tThick);
        }
      }
    }
    g.restore();
  };

  const render = (): void => {
    if (destroyed) return;
    updateAria();
    const lay = measure();
    lastLayout = lay;
    if (!lay) return; // host 0-sized — nothing to paint yet
    const { geom, vertical } = lay;
    const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;

    const bw = Math.round(geom.totalW * dpr);
    const bh = Math.round(geom.totalH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    applyStyles(canvas, { width: `${geom.totalW}px`, height: `${geom.totalH}px` });

    g.clearRect(0, 0, geom.totalW, geom.totalH);
    renderTrack(geom, vertical, ctx.getMode(), ctx.getBaseColor(), dpr);
    // the snap-marker grid: always when centerMarkers is on, live while a
    // snapped drag is in progress even when it is off
    if (ctx.getOptions().centerMarkers !== false || liveCenterMarker) {
      renderSnapMarkers(geom, vertical);
    }
    renderThumb(geom, vertical);
  };

  // ---- Pointer interaction (the original's, 1:1) ----

  /** Pointer event → canvas CSS-px coordinates, scaled through the on-screen
   *  rect (the original's getCanvasPoint). */
  const canvasPoint = (e: PointerEvent, geom: Geometry): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = geom.totalW / (rect.width || geom.totalW);
    const scaleY = geom.totalH / (rect.height || geom.totalH);
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY };
  };

  /** Jump/drag the value to a canvas point's fraction (the original's
   *  updateValueFromPoint — writes through the context; `snapActive`
   *  quantizes to the snap step + center magnet). */
  const applyAt = (x: number, y: number, lay: Layout, snapActive: boolean): void => {
    const frac = lay.vertical
      ? clamp((y - lay.geom.ty) / lay.geom.tLen, 0, 1)
      : clamp((x - lay.geom.tx) / lay.geom.tLen, 0, 1);
    const mode = ctx.getMode();
    const raw = fractionToValue(frac, mode);
    ctx.setValue(snapActive ? snapValue(raw, mode) : raw, dragToken ?? undefined);
  };

  /** Is snapping active for a gesture event? The option, or Ctrl held. */
  const snapActiveOn = (e: PointerEvent): boolean =>
    ctx.getOptions().snapping === true || e.ctrlKey;

  const onPointerDown = (e: PointerEvent): void => {
    if (destroyed || !lastLayout) return;
    pointerState = { pointerId: e.pointerId };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore — capture is best-effort */
    }
    dragToken = `col-range-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const wasLive = liveCenterMarker;
    liveCenterMarker = snapActiveOn(e);
    const { x, y } = canvasPoint(e, lastLayout.geom);
    applyAt(x, y, lastLayout, liveCenterMarker);
    if (wasLive !== liveCenterMarker) render();
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (!pointerState || !lastLayout) return;
    const wasLive = liveCenterMarker;
    liveCenterMarker = snapActiveOn(e);
    const { x, y } = canvasPoint(e, lastLayout.geom);
    applyAt(x, y, lastLayout, liveCenterMarker);
    if (wasLive !== liveCenterMarker) render();
    e.preventDefault();
  };

  const onPointerUp = (): void => {
    if (!pointerState) return;
    try {
      canvas.releasePointerCapture(pointerState.pointerId);
    } catch {
      /* ignore — the pointer may already be released */
    }
    pointerState = null;
    dragToken = null; // gesture end — clear the coalescing token
    if (liveCenterMarker) {
      liveCenterMarker = false; // the temporary marker goes with the drag
      render();
    }
  };

  // ---- Keyboard (the original's, 1:1 — steps from COLOR_RANGE_SPEC) ----

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed) return;
    const step = e.shiftKey ? 10 : 1;
    const mode = ctx.getMode();
    const value = ctx.getValue();
    const spec = COLOR_RANGE_SPEC[mode];
    let next = value;
    let handled = false;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        next = value - step * spec.step;
        handled = true;
        break;
      case "ArrowRight":
      case "ArrowUp":
        next = value + step * spec.step;
        handled = true;
        break;
      case "Home":
        next = spec.min;
        handled = true;
        break;
      case "End":
        next = spec.max;
        handled = true;
        break;
    }
    if (!handled) return;
    e.preventDefault();
    // One discrete keypress = one gesture (one undo step).
    const token = `col-range-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    ctx.setValue(clamp(next, spec.min, spec.max), token);
  };

  const unsubscribeValue = ctx.onValueChange(render);
  const unsubscribeOptions = ctx.onOptionsChange(render);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("keydown", onKeyDown);
  // Observe the HOST (not the wrapper): the wrapper's own size never
  // changes when only the host's cross dimension does — which is exactly
  // what flips the orientation — and the host 0-sized → laid-out
  // transition must trigger the first real render.
  const ro = new ResizeObserver(render);
  ro.observe(host);
  render();

  return () => {
    destroyed = true;
    unsubscribeValue();
    unsubscribeOptions();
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
    host.replaceChildren();
  };
}
