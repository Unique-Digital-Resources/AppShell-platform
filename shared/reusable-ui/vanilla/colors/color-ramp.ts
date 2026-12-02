/**
 * Reusable UI (vanilla) — Color Ramp (multi-stop gradient editor)
 * ================================================================
 * The GRADIENT EDITOR: a horizontal or vertical multi-stop gradient bar
 * with draggable thumbs. The VISUAL DESIGN is the color RANGE
 * component's — the subtly rounded-rect gradient track (multi-stop linear
 * gradient + hairline border, corner radius capped at 6px — not a pill)
 * and the UNIFIED circular thumbs drawn ON the canvas (a white halo ring,
 * a dark mid ring, a transparent center — the gradient shows through;
 * the ACTIVE stop's ring thickens and carries an accent ring — the same
 * monochrome emphasis language). The CENTERED SNAP-MARKER GRID sits
 * inside the bar body — a marker at every 0.05 SNAP position with the
 * 0.5 CENTER one emphasized (the same manner as the color wheel's
 * snapping lines/dots); SNAP (the option, or Ctrl held during a stop
 * drag) quantizes positions to 0.05 multiples and magnets to 0.5.
 *
 * State model (the house adaptation — CONSERVED): the component does NOT
 * own the stops. Every render reads them through the ColorRampContext (the
 * app holds the selected shape's gradient, or a working flat pair when
 * solid) and every gesture computes the next stops array and writes it
 * back via `setStops` — ONE coalescing token per gesture, so one
 * gesture = one undo step. The ACTIVE stop is "the current color to
 * process in the system": pressing a thumb activates it
 * (`setActiveIndex`), and the active thumb's color dot renders outlined.
 *
 * Interactions (the original's model — CONSERVED): press a thumb →
 * activate + drag it (pointer capture, live repositions clamped to 0–1);
 * press empty bar space → add a stop with the interpolated color (linear
 * RGB lerp between the neighbors, clamped at the ends), activate it and
 * drag it (hard caps: the ramp keeps 2–16 stops); double-press a thumb →
 * remove it (only while more than 2 remain); keyboard on the focusable
 * canvas → arrows nudge the ACTIVE stop (±0.01, Shift ±0.1), Home/End →
 * 0/1, Delete/Backspace → remove it. The dragged stop is tracked by id
 * across `setStops` round-trips (positions re-sort, indices change) and
 * the active index follows it.
 *
 * Architecture position: shared/reusable-ui/vanilla/colors (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/color.css";
import { hexToRgb, rgbToHex } from "@shared/domain-foundation";
import type { ColorRampContext, RampStop } from "./context";
import { sizeCanvas } from "./context";
import { drawUnifiedThumb, unifiedThumbRadiusForBar } from "./thumb";
import { openPopupMenu, type PopupMenuEntry } from "../shell/popup-menu";
import { applyStyles, el } from "../docking/dom";

// ─── Constants (the color RANGE's design, the ramp's own mechanisms) ────────

/** Minimum padding around the gradient bar (CSS px) — the range's own PAD.
 *  The effective pad grows with the unified thumb's radius so the circular
 *  thumb (centered ON the bar) always fits inside the wrapper. */
const PAD = 8;
/** The bar's corner radius cap (CSS px) — the range's subtle rounded-rect
 *  track (`min(thickness/2, 6)`), NOT a full pill. */
const BAR_RADIUS = 6;
/** Pointer hit radius along the bar axis (the original's findStopAt). */
const GRAB_PX = 14;
/** Two presses on the same thumb within this window + GRAB_PX = remove. */
const DOUBLE_PRESS_MS = 500;
/** The ramp always keeps at least this many stops. */
const MIN_STOPS = 2;
/** Hard cap — adds are refused at this many stops. */
const MAX_STOPS = 16;
/** SNAP grid: positions quantize to this multiple. */
const SNAP_STEP = 0.05;
/** The center (0.5) magnet's pull radius. */
const CENTER_MAGNET = 0.03;

/** Effective padding for a bar thickness — the unified thumb (a circle of
 *  radius `thickness/2 + 4` centered ON the bar) must fit INSIDE the
 *  wrapper along BOTH axes, so the pad grows with the thumb radius. */
const padFor = (thickness: number): number =>
  Math.max(PAD, Math.ceil(unifiedThumbRadiusForBar(thickness)));

/** Module-local stop-id counter (new stops mint "rs" + n). */
let stopIdSeq = 0;
const mintStopId = (): string => `rs${++stopIdSeq}`;

const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

/** Snap a raw dragged position: a magnet to the 0.5 center (within 0.03),
 *  else the 0.05 SNAP grid. */
const snapPosition = (p: number): number => {
  if (Math.abs(p - 0.5) <= CENTER_MAGNET) return 0.5;
  return clamp(Math.round(p / SNAP_STEP) * SNAP_STEP, 0, 1);
};

const byPosition = (a: RampStop, b: RampStop): number => a.position - b.position;

/**
 * The original's interpolateColor: the color at `position` (0–1), linearly
 * RGB-lerped between the neighboring stops and clamped at the ends.
 */
function interpolateColor(stops: RampStop[], position: number): string {
  if (stops.length === 0) return "#000000";
  if (stops.length === 1) return stops[0].color;
  const sorted = [...stops].sort(byPosition);
  if (position <= sorted[0].position) return sorted[0].color;
  if (position >= sorted[sorted.length - 1].position) return sorted[sorted.length - 1].color;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (position >= a.position && position <= b.position) {
      const t = (position - a.position) / (b.position - a.position || 1);
      const ca = hexToRgb(a.color);
      const cb = hexToRgb(b.color);
      return rgbToHex({
        r: ca.r + (cb.r - ca.r) * t,
        g: ca.g + (cb.g - ca.g) * t,
        b: ca.b + (cb.b - ca.b) * t,
      });
    }
  }
  return sorted[sorted.length - 1].color;
}

/** The original's roundRect (arcTo capsule path; caller begins the path). */
function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  g.moveTo(x + radius, y);
  g.arcTo(x + w, y, x + w, y + h, radius);
  g.arcTo(x + w, y + h, x, y + h, radius);
  g.arcTo(x, y + h, x, y, radius);
  g.arcTo(x, y, x + w, y, radius);
  g.closePath();
}

// ─── Mount ───────────────────────────────────────────────────────────────────

export function mountColorRamp(ctx: ColorRampContext, host: HTMLElement): () => void {
  let destroyed = false;
  /** The active gesture's coalescing token (one per gesture — the house
   *  undo discipline; null outside a gesture). */
  let dragToken: string | null = null;
  /** The dragged stop, tracked by id across setStops round-trips
   *  (positions re-sort, indices change). */
  let dragState: { pointerId: number; stopId: string } | null = null;
  /** The previous thumb press (double-press = remove). */
  let lastPress: { stopId: string; x: number; y: number; at: number } | null = null;
  let rafId: number | null = null;
  // Ctrl (or the snapping option) held during the CURRENT stop drag —
  // renders the center marker live even when centerMarkers is off (the
  // temporary grid/marker behavior; updated per move, cleared on drag end).
  let liveCenterMarker = false;

  const wrapper = el("div", { class: "col-ramp" });
  const canvas = el("canvas", {
    class: "col-ramp-canvas",
    tabindex: "0",
    role: "application",
    "aria-label":
      "Color ramp. Drag stops to reposition. Click empty space to add a stop. Double-click a stop to remove it. Arrow keys move the active stop.",
  });
  applyStyles(canvas, { width: "100%", height: "100%" });
  wrapper.appendChild(canvas);
  host.replaceChildren(wrapper);

  const g = canvas.getContext("2d");
  if (!g) throw new Error("color-ramp: 2D context unavailable");

  /** Effective options (thickness clamped to the original's >= 8). */
  const opts = (): { thickness: number; horizontal: boolean } => {
    const o = ctx.getOptions();
    return {
      thickness: Math.max(8, Math.round(o.thickness)),
      horizontal: o.orientation !== "vertical",
    };
  };

  /** The wrapper fills the host along the orientation axis and sizes the
   *  short axis to thickness + pad*2 (the range's own sizing — the unified
   *  circular thumb overhangs the bar by 4px per side, well inside the
   *  pad, and the grown pad keeps it fully inside along the axis too). */
  const applyWrapperSize = (): void => {
    const { thickness, horizontal } = opts();
    const short = `${thickness + padFor(thickness) * 2}px`;
    if (horizontal) {
      applyStyles(wrapper, { width: "100%", height: short });
    } else {
      applyStyles(wrapper, { width: short, height: "100%" });
    }
  };

  /** The measured geometry (CSS px). The bar's LONG dimension fills the
   *  host along the orientation axis (clamped >= 40) and is centered in
   *  the short dimension (thumbs overhang it symmetrically). */
  interface Geom {
    totalW: number;
    totalH: number;
    barX: number;
    barY: number;
    barW: number;
    barH: number;
  }

  const geom = (): Geom => {
    const { thickness, horizontal } = opts();
    const pad = padFor(thickness);
    const totalW = wrapper.clientWidth;
    const totalH = wrapper.clientHeight;
    if (horizontal) {
      return {
        totalW,
        totalH,
        barX: pad,
        barY: (totalH - thickness) / 2,
        barW: Math.max(40, totalW - pad * 2),
        barH: thickness,
      };
    }
    return {
      totalW,
      totalH,
      barX: (totalW - thickness) / 2,
      barY: pad,
      barW: thickness,
      barH: Math.max(40, totalH - pad * 2),
    };
  };

  // ---- rendering (the color RANGE's design: subtle rounded-rect track +
  //      unified circular thumbs + the center snap marker; the ramp's own
  //      multi-stop mechanisms) ----

  const renderGradient = (stops: RampStop[], gm: Geom): void => {
    const { barX, barY, barW, barH } = gm;
    const horizontal = opts().horizontal;
    // the range's track corner radius — capped at 6px, not a pill
    const r = Math.min(Math.min(barW, barH) / 2, BAR_RADIUS);
    const grad = horizontal
      ? g.createLinearGradient(barX, 0, barX + barW, 0)
      : g.createLinearGradient(0, barY, 0, barY + barH);
    for (const stop of stops) {
      grad.addColorStop(clamp(stop.position, 0, 1), stop.color);
    }
    // rounded-rect clip + gradient fill
    g.save();
    g.beginPath();
    roundRect(g, barX, barY, barW, barH, r);
    g.clip();
    g.fillStyle = grad;
    g.fillRect(barX, barY, barW, barH);
    g.restore();
    // hairline border
    g.save();
    g.beginPath();
    roundRect(g, barX, barY, barW, barH, r);
    g.strokeStyle = "rgba(0,0,0,0.35)";
    g.lineWidth = 1;
    g.stroke();
    g.restore();
  };

  /** The CENTERED SNAP-MARKER GRID inside the bar body — the same manner
   *  as the color wheel's snapping lines/dots: a marker at every 0.05 SNAP
   *  position (exactly the positions a snapped stop can land on), with the
   *  0.5 CENTER marker emphasized (the magnet target). "lines" — ticks
   *  across the bar's short dimension (the center tick carries a 1px light
   *  core; the step ticks are hairlines); "dots" — dots at the bar's
   *  center line (the center dot bigger, with the dual-color treatment).
   *  Readable over any gradient. Controlled by the centerMarkers setting
   *  + the centerMarkerMode mode; a snapped stop drag (the option, or
   *  Ctrl held) reveals the grid LIVE even when off. */
  const renderSnapMarkers = (gm: Geom): void => {
    const { barX, barY, barW, barH } = gm;
    const horizontal = opts().horizontal;
    const dots = ctx.getOptions().centerMarkerMode === "dots";
    const count = Math.round(1 / SNAP_STEP);
    const r = Math.min(Math.min(barW, barH) / 2, BAR_RADIUS);
    g.save();
    // clip to the bar's rounded rect — the markers live INSIDE the bar
    g.beginPath();
    roundRect(g, barX, barY, barW, barH, r);
    g.clip();
    for (let k = 0; k <= count; k++) {
      const frac = k / count;
      const isCenter = k === count / 2;
      // the end ticks (0/1) would just retrace the bar's border — skip them
      if (k === 0 || k === count) continue;
      if (dots) {
        const cx = horizontal ? barX + frac * barW : barX + barW / 2;
        const cy = horizontal ? barY + barH / 2 : barY + frac * barH;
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
      } else if (horizontal) {
        const x = barX + frac * barW;
        if (isCenter) {
          g.fillStyle = "rgba(255,255,255,0.55)";
          g.fillRect(x - 1, barY, 2, barH);
          g.fillStyle = "rgba(255,255,255,0.5)";
          g.fillRect(x - 0.5, barY, 1, barH);
        } else {
          g.fillStyle = "rgba(255,255,255,0.4)";
          g.fillRect(x - 0.5, barY, 1, barH);
        }
      } else {
        const y = barY + frac * barH;
        if (isCenter) {
          g.fillStyle = "rgba(255,255,255,0.55)";
          g.fillRect(barX, y - 1, barW, 2);
          g.fillStyle = "rgba(255,255,255,0.5)";
          g.fillRect(barX, y - 0.5, barW, 1);
        } else {
          g.fillStyle = "rgba(255,255,255,0.4)";
          g.fillRect(barX, y - 0.5, barW, 1);
        }
      }
    }
    g.restore();
  };

  const renderThumbs = (stops: RampStop[], activeIndex: number, gm: Geom): void => {
    const { barX, barY, barW, barH } = gm;
    const { thickness, horizontal } = opts();
    const radius = unifiedThumbRadiusForBar(thickness);
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i];
      const active = i === activeIndex;
      const stopPx = horizontal ? barX + stop.position * barW : barY + stop.position * barH;
      const cx = horizontal ? stopPx : barX + barW / 2;
      const cy = horizontal ? barY + barH / 2 : stopPx;
      // the UNIFIED circular thumb — white halo ring + dark mid ring +
      // transparent center (the gradient shows through); the ACTIVE stop
      // gets the thickened ring + accent ring emphasis
      drawUnifiedThumb(g, { x: cx, y: cy, radius, active });
    }
  };

  const render = (): void => {
    if (destroyed) return;
    sizeCanvas(canvas, wrapper);
    const gm = geom();
    if (gm.totalW < 4 || gm.totalH < 4) return; // dock not laid out yet
    const stops = ctx.getStops();
    const activeIndex = ctx.getActiveIndex();
    g.clearRect(0, 0, gm.totalW, gm.totalH);
    renderGradient(stops, gm);
    // the snap-marker grid: always when centerMarkers is on, live while a
    // snapped stop drag is in progress even when it is off
    if (ctx.getOptions().centerMarkers !== false || liveCenterMarker) {
      renderSnapMarkers(gm);
    }
    renderThumbs(stops, activeIndex, gm);
  };

  /** rAF-scheduled render — one gesture step may land several context
   *  writes (setStops + the active-index glue) which coalesce here. */
  const scheduleRender = (): void => {
    if (destroyed || rafId != null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      render();
    });
  };

  // ---- geometry / hit-testing helpers (the original's) ----

  /** Canvas-space point of a MOUSE event (the context menu's geometry —
   *  the same scaling discipline as the pointer path). */
  const canvasPointOf = (e: MouseEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    const { totalW, totalH } = geom();
    const scaleX = totalW / (rect.width || totalW);
    const scaleY = totalH / (rect.height || totalH);
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY };
  };

  /** Canvas-space point of a pointer event (the original's scaling —
   *  guards against any CSS/backing size drift). */
  const getCanvasPoint = (e: PointerEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    const { totalW, totalH } = geom();
    const scaleX = totalW / (rect.width || totalW);
    const scaleY = totalH / (rect.height || totalH);
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY };
  };

  /** Position (0–1, clamped) along the bar for a canvas-space point. */
  const pixelToPosition = (x: number, y: number): number => {
    const { barX, barY, barW, barH } = geom();
    return opts().horizontal
      ? clamp((x - barX) / barW, 0, 1)
      : clamp((y - barY) / barH, 0, 1);
  };

  /** The stop index at a canvas point — within GRAB_PX of its position
   *  ALONG the bar axis (the original's findStopAt). */
  const findStopAt = (stops: RampStop[], x: number, y: number): number => {
    const { barX, barY, barW, barH } = geom();
    const horizontal = opts().horizontal;
    for (let i = 0; i < stops.length; i++) {
      const stopPx = horizontal ? barX + stops[i].position * barW : barY + stops[i].position * barH;
      const dx = horizontal ? x - stopPx : 0;
      const dy = horizontal ? 0 : y - stopPx;
      if (Math.sqrt(dx * dx + dy * dy) <= GRAB_PX) return i;
    }
    return -1;
  };

  // ---- state writes (every mutation goes through the context) ----

  /** One stop's position replaced (kept by id, not index). */
  const moveStop = (stops: RampStop[], id: string, position: number): RampStop[] =>
    stops.map((s) => (s.id === id ? { ...s, position } : s));

  /**
   * Sort `stops` into ramp order, push them through the context with the
   * active gesture's coalescing token, and keep the active stop glued to
   * `keepActiveId`: positions re-sort, so the active INDEX may change
   * while the active STOP (the current color) must not.
   */
  const commitStops = (stops: RampStop[], keepActiveId: string): void => {
    const sorted = [...stops].sort(byPosition);
    ctx.setStops(sorted, dragToken ?? undefined);
    const idx = sorted.findIndex((s) => s.id === keepActiveId);
    if (idx >= 0 && idx !== ctx.getActiveIndex()) ctx.setActiveIndex(idx);
  };

  /**
   * Remove the stop at `index` — discrete (no coalescing token). The ramp
   * always keeps >= 2 stops; the active index is clamped after removal.
   */
  const removeStop = (index: number): void => {
    const stops = ctx.getStops();
    if (stops.length <= MIN_STOPS) return;
    if (index < 0 || index >= stops.length) return;
    const next = stops.filter((_, i) => i !== index);
    const active = ctx.getActiveIndex();
    ctx.setStops(next);
    ctx.setActiveIndex(Math.max(0, Math.min(active, next.length - 1)));
  };

  // ---- pointer interaction (the original's capture model) ----

  /** Is snapping active for a gesture event? The option, or Ctrl held. */
  const snapActiveOn = (e: PointerEvent): boolean =>
    ctx.getOptions().snapping === true || e.ctrlKey;

  const onPointerDown = (e: PointerEvent): void => {
    if (destroyed || dragState != null) return;
    if (e.button !== 0) return;
    const { x, y } = getCanvasPoint(e);
    const stops = ctx.getStops();
    const hit = findStopAt(stops, x, y);
    // double-press on the same thumb (the double-click removal)
    if (
      hit >= 0 &&
      lastPress != null &&
      lastPress.stopId === stops[hit].id &&
      Date.now() - lastPress.at <= DOUBLE_PRESS_MS &&
      Math.hypot(x - lastPress.x, y - lastPress.y) <= GRAB_PX
    ) {
      lastPress = null;
      removeStop(hit);
      return;
    }
    lastPress = hit >= 0 ? { stopId: stops[hit].id, x, y, at: Date.now() } : null;
    const wasLive = liveCenterMarker;
    liveCenterMarker = snapActiveOn(e);
    dragToken = `col-ramp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (hit >= 0) {
      // activation: this stop becomes the current color to process
      ctx.setActiveIndex(hit);
      dragState = { pointerId: e.pointerId, stopId: stops[hit].id };
    } else {
      // empty bar space: add a stop (interpolated color), activate + drag
      if (stops.length >= MAX_STOPS) {
        dragToken = null;
        if (liveCenterMarker) {
          liveCenterMarker = false; // no drag follows — no temporary marker
          scheduleRender();
        }
        return;
      }
      let pos = pixelToPosition(x, y);
      if (liveCenterMarker) pos = snapPosition(pos);
      const stop: RampStop = { id: mintStopId(), position: pos, color: interpolateColor(stops, pos) };
      const next = [...stops, stop].sort(byPosition);
      ctx.setStops(next, dragToken);
      ctx.setActiveIndex(next.findIndex((s) => s.id === stop.id));
      dragState = { pointerId: e.pointerId, stopId: stop.id };
    }
    if (wasLive !== liveCenterMarker) scheduleRender();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // pointer no longer active — the drag simply won't capture
    }
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (destroyed || dragState == null) return;
    if (e.pointerId !== dragState.pointerId) return; // only the captured pointer drags
    const dragId = dragState.stopId;
    const wasLive = liveCenterMarker;
    liveCenterMarker = snapActiveOn(e);
    const { x, y } = getCanvasPoint(e);
    const stops = ctx.getStops();
    const idx = stops.findIndex((s) => s.id === dragId);
    if (idx >= 0) {
      let pos = pixelToPosition(x, y);
      if (liveCenterMarker) pos = snapPosition(pos);
      if (stops[idx].position !== pos) {
        commitStops(moveStop(stops, dragId, pos), dragId);
      }
    }
    if (wasLive !== liveCenterMarker) scheduleRender();
    e.preventDefault();
  };

  const onPointerUp = (e: PointerEvent): void => {
    if (dragState == null || dragState.pointerId !== e.pointerId) return;
    try {
      canvas.releasePointerCapture(dragState.pointerId);
    } catch {
      // capture already released (pointercancel auto-releases)
    }
    dragState = null;
    dragToken = null; // gesture over — the next gesture mints a fresh token
    if (liveCenterMarker) {
      liveCenterMarker = false; // the temporary marker goes with the drag
      scheduleRender();
    }
  };

  /** Add a stop BETWEEN the stop at `index` and its neighbor on the
   *  `dir` side (midpoint position, interpolated color) — the context
   *  menu's "add point" commands. Refuses at the stop cap. */
  const addStopBeside = (index: number, dir: -1 | 1): void => {
    const stops = ctx.getStops();
    if (stops.length >= MAX_STOPS || stops.length === 0) return;
    const at = stops[Math.max(0, Math.min(stops.length - 1, index))];
    const neighbor = stops[Math.max(0, Math.min(stops.length - 1, index + dir))];
    const position = clamp((at.position + neighbor.position) / 2, 0, 1);
    const color = interpolateColor(stops, position);
    const stop: RampStop = { id: mintStopId(), position, color };
    const next = [...stops, stop].sort(byPosition);
    ctx.setActiveIndex(next.findIndex((s) => s.id === stop.id));
    ctx.setStops(next);
  };

  /** RIGHT-CLICK: the pressed thumb becomes the ACTIVE one (selectable)
   *  and a CONTEXT MENU of the gradient point's commands opens — activate
   *  (when not active), add a point before/after, and REMOVE (the same
   *  rules as the double-press/keyboard removals: the ramp keeps its 2
   *  anchor stops). Empty bar space offers "add a point here". */
  const onContextMenu = (e: MouseEvent): void => {
    if (destroyed) return;
    e.preventDefault();
    e.stopPropagation();
    const { x, y } = canvasPointOf(e);
    const stops = ctx.getStops();
    const hit = findStopAt(stops, x, y);
    if (hit < 0) {
      if (stops.length >= MAX_STOPS) return;
      const entries: PopupMenuEntry[] = [
        {
          label: `Add point here`,
          hint: `${Math.round(pixelToPosition(x, y) * 100)}%`,
          disabled: stops.length >= MAX_STOPS,
          run: () => {
            const pos = pixelToPosition(x, y);
            const stop: RampStop = {
              id: mintStopId(),
              position: pos,
              color: interpolateColor(stops, pos),
            };
            const next = [...stops, stop].sort(byPosition);
            ctx.setStops(next);
            ctx.setActiveIndex(next.findIndex((s) => s.id === stop.id));
          },
        },
      ];
      openPopupMenu(e.clientX, e.clientY, entries);
      return;
    }
    const activeIndex = ctx.getActiveIndex();
    ctx.setActiveIndex(hit); // the right-pressed thumb is SELECTABLE too
    const removable = stops.length > MIN_STOPS;
    const entries: PopupMenuEntry[] = [
      ...(hit !== activeIndex
        ? ([
            {
              label: "Make active",
              hint: "the color editors process this point",
              run: () => ctx.setActiveIndex(hit),
            },
          ] as PopupMenuEntry[])
        : []),
      {
        label: "Add point before",
        hint: "midpoint toward the previous point",
        disabled: stops.length >= MAX_STOPS,
        run: () => addStopBeside(hit, -1),
      },
      {
        label: "Add point after",
        hint: "midpoint toward the next point",
        disabled: stops.length >= MAX_STOPS,
        run: () => addStopBeside(hit, 1),
      },
      { kind: "sep" },
      {
        label: "Remove point",
        hint: removable ? undefined : "a gradient keeps at least 2 points",
        danger: true,
        disabled: !removable,
        run: () => removeStop(hit),
      },
    ];
    openPopupMenu(e.clientX, e.clientY, entries);
  };

  // ---- keyboard (the ACTIVE stop; discrete edits, no token) ----

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed) return;
    const stops = ctx.getStops();
    if (stops.length === 0) return;
    const activeIndex = ctx.getActiveIndex();
    if (activeIndex < 0 || activeIndex >= stops.length) return; // no active stop
    const stop = stops[activeIndex];
    const step = e.shiftKey ? 0.1 : 0.01;
    let next: RampStop[] | null = null;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        next = moveStop(stops, stop.id, clamp(stop.position - step, 0, 1));
        break;
      case "ArrowRight":
      case "ArrowUp":
        next = moveStop(stops, stop.id, clamp(stop.position + step, 0, 1));
        break;
      case "Home":
        next = moveStop(stops, stop.id, 0);
        break;
      case "End":
        next = moveStop(stops, stop.id, 1);
        break;
      case "Delete":
      case "Backspace":
        removeStop(activeIndex);
        e.preventDefault();
        return;
      default:
        return; // not ours — let the key bubble
    }
    e.preventDefault();
    if (next != null) commitStops(next, stop.id);
  };

  // ---- wiring ----

  const unsubscribeStops = ctx.onStopsChange(scheduleRender);
  const unsubscribeActive = ctx.onActiveIndexChange(scheduleRender);
  const unsubscribeOptions = ctx.onOptionsChange(() => {
    applyWrapperSize();
    scheduleRender();
  });

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("keydown", onKeyDown);
  canvas.addEventListener("contextmenu", onContextMenu);

  const ro = new ResizeObserver(scheduleRender);
  ro.observe(wrapper);

  applyWrapperSize();
  render();

  return () => {
    destroyed = true;
    if (rafId != null) cancelAnimationFrame(rafId);
    unsubscribeStops();
    unsubscribeActive();
    unsubscribeOptions();
    ro.disconnect();
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("keydown", onKeyDown);
    canvas.removeEventListener("contextmenu", onContextMenu);
    if (dragState != null) {
      try {
        canvas.releasePointerCapture(dragState.pointerId);
      } catch {
        // capture already gone
      }
      dragState = null;
    }
    dragToken = null;
    lastPress = null;
    liveCenterMarker = false;
    host.replaceChildren();
  };
}
