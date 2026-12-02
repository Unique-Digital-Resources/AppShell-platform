/**
 * Reusable UI (vanilla) — Value Slider + Ranged Slider (the neutral tracks)
 * =======================================================================
 * The NEUTRAL 1D sliders: the same geometry, settings and options as the
 * color ranges (thickness, snapping, center markers with lines/dots mode)
 * — but with NO colored body: the track is a themed neutral surface and the
 * thumbs are circular themed knobs. This is the house SLIDER the
 * applications compose wherever a plain numeric value needs dragging
 * (and the base the two-thumbs ranged slider extends).
 *
 * `mountSlider` — ONE thumb over [min..max]: click-to-jump, pointer-capture
 * drag, keyboard (arrows ±step, Shift ×10, Home/End), optional step-marker
 * grid. The optional `onGestureStart` hook fires when a drag begins so the
 * embedding context can open a fresh undo coalescing token (the color
 * ranges' discipline).
 *
 * `mountRangedSlider` — TWO thumbs (low/high) with the interval between
 * them highlighted: each thumb drags independently (clamped against the
 * other), a track click moves the NEARER thumb, and both are keyboard
 * operable. The interval band is the accent-tinted region between the
 * thumbs — the value range the embedding reads.
 *
 * The component owns NO value state: every render reads the context and
 * every gesture writes back through it (the house contract). Styling is
 * pure CSS through `controls.css` — every geometry/color flows through the
 * `--dock-*` theme variables, so token edits re-shape the controls live.
 *
 * Architecture position: shared/reusable-ui/vanilla/controls (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/docking.css";
import "./controls.css";
import { el, trackPointerDrag } from "../docking/dom";

/* ------------------------------------------------------------------ */
/* Contracts                                                          */
/* ------------------------------------------------------------------ */

/** The shared slider settings (the color-ranges option set, 1:1). */
export interface SliderOptions {
  /** Track thickness in px (the short dimension). */
  thickness: number;
  /** Snap the value to the step grid (lines/dots markers reflect it). */
  snapping: boolean;
  /** Render the step-marker grid inside the track. */
  centerMarkers: boolean;
  /** Marker style: ticks across the track or dots on its center line. */
  centerMarkerMode: "lines" | "dots";
}

/** The default settings (the color-ranges demo defaults). */
export const DEFAULT_SLIDER_OPTIONS: SliderOptions = {
  thickness: 16,
  snapping: false,
  centerMarkers: true,
  centerMarkerMode: "lines",
};

/** ONE-thumb slider context — the embedding owns the value. */
export interface SliderContext {
  getMin(): number;
  getMax(): number;
  getStep(): number;
  getValue(): number;
  onValueChange(cb: () => void): () => void;
  setValue(value: number): void;
  getOptions(): SliderOptions;
  /** Fired when a pointer drag begins (open a fresh undo token). */
  onGestureStart?(): void;
}

/** TWO-thumbs ranged slider context — the embedding owns the interval. */
export interface RangedSliderContext {
  getMin(): number;
  getMax(): number;
  getStep(): number;
  getLow(): number;
  getHigh(): number;
  onRangeChange(cb: () => void): () => void;
  setLow(value: number): void;
  setHigh(value: number): void;
  getOptions(): SliderOptions;
  onGestureStart?(): void;
}

/* ------------------------------------------------------------------ */
/* Shared helpers                                                     */
/* ------------------------------------------------------------------ */

const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

/** Snap a value onto the step grid of [min..max] with the given step. */
const snapToStep = (v: number, min: number, max: number, step: number): number => {
  if (step <= 0) return clamp(v, min, max);
  const snapped = min + Math.round((v - min) / step) * step;
  return clamp(snapped, min, max);
};

/** The effective options with defaults filled in. */
const effOptions = (options: SliderOptions | undefined): SliderOptions => ({
  ...DEFAULT_SLIDER_OPTIONS,
  ...(options ?? {}),
});

/** Build one circular themed thumb knob (a focusable slider handle). */
const buildThumb = (className: string, label: string): HTMLDivElement =>
  el("div", {
    class: className,
    role: "slider",
    tabindex: "0",
    "aria-label": label,
  }) as HTMLDivElement;

/* ------------------------------------------------------------------ */
/* ONE-thumb slider                                                   */
/* ------------------------------------------------------------------ */

/**
 * Mount the value slider into `host` (already sized). Returns a dispose
 * function that removes every listener and clears the host.
 */
export function mountSlider(ctx: SliderContext, host: HTMLElement): () => void {
  let destroyed = false;
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, fn: (event: Event) => void): void => {
    target.addEventListener(type, fn);
    cleanups.push(() => target.removeEventListener(type, fn));
  };

  const options = (): SliderOptions => effOptions(ctx.getOptions() as SliderOptions);

  const root = el("div", { class: "ctl-slider", role: "group" });
  const track = el("div", { class: "ctl-slider-track" });
  const fill = el("div", { class: "ctl-slider-fill" });
  const markers = el("div", { class: "ctl-slider-markers" });
  const thumb = buildThumb("ctl-slider-thumb", "Value slider");
  track.append(fill, markers);
  root.append(track, thumb);
  host.replaceChildren(root);

  /** value → 0..1 fraction of the span. */
  const fractionOf = (value: number): number => {
    const min = ctx.getMin();
    const max = ctx.getMax();
    return max > min ? (value - min) / (max - min) : 0;
  };
  /** 0..1 fraction → value (snapped when the option is on). */
  const valueAt = (fraction: number): number => {
    const min = ctx.getMin();
    const max = ctx.getMax();
    const raw = min + fraction * (max - min);
    return options().snapping ? snapToStep(raw, min, max, ctx.getStep()) : clamp(raw, min, max);
  };

  /** Position the thumb (percent of the track span) + the fill width. */
  const paint = (): void => {
    const frac = fractionOf(ctx.getValue());
    thumb.style.left = `${frac * 100}%`;
    fill.style.width = `${frac * 100}%`;
    thumb.setAttribute("aria-valuenow", String(ctx.getValue()));
    thumb.setAttribute("aria-valuemin", String(ctx.getMin()));
    thumb.setAttribute("aria-valuemax", String(ctx.getMax()));
  };

  /** Render the step-marker grid (lines or dots) when enabled. */
  const paintMarkers = (): void => {
    const opts = options();
    markers.replaceChildren();
    if (!opts.centerMarkers) return;
    const min = ctx.getMin();
    const max = ctx.getMax();
    const step = ctx.getStep();
    if (step <= 0 || max <= min) return;
    const count = Math.round((max - min) / step);
    if (count < 2 || count > 61) return; // absurd grids render nothing
    const dots = opts.centerMarkerMode === "dots";
    markers.dataset.mode = dots ? "dots" : "lines";
    for (let k = 0; k <= count; k++) {
      const frac = k / count;
      if (k === 0 || k === count) continue; // the ends are the track's own edge
      markers.append(
        el(dots ? "span" : "i", {
          class: "ctl-slider-marker",
          "data-center": Math.abs(frac - 0.5) < 1e-6 ? "true" : undefined,
          style: `left:${frac * 100}%`,
        }),
      );
    }
  };

  const render = (): void => {
    if (destroyed) return;
    paint();
    paintMarkers();
  };

  /* ---- pointer interaction (click-to-jump + capture drag) ---- */

  const applyFromPointer = (event: PointerEvent): void => {
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const frac = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    ctx.setValue(valueAt(frac));
  };

  const startDrag = (event: PointerEvent): void => {
    if (destroyed) return;
    event.preventDefault();
    ctx.onGestureStart?.();
    applyFromPointer(event);
    const session = trackPointerDrag({
      move: (ev) => applyFromPointer(ev),
      end: () => undefined,
    });
    cleanups.push(() => session.cancel());
  };

  listen(root, "pointerdown", (event) => startDrag(event as PointerEvent));

  /* ---- keyboard (the thumb is the focusable slider) ---- */

  const onKeyDown = (event: Event): void => {
    const e = event as KeyboardEvent;
    if (destroyed) return;
    const min = ctx.getMin();
    const max = ctx.getMax();
    const step = ctx.getStep() || 1;
    const multiplier = e.shiftKey ? 10 : 1;
    let next: number | null = null;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        next = ctx.getValue() - step * multiplier;
        break;
      case "ArrowRight":
      case "ArrowUp":
        next = ctx.getValue() + step * multiplier;
        break;
      case "Home":
        next = min;
        break;
      case "End":
        next = max;
        break;
      default:
        return;
    }
    e.preventDefault();
    ctx.setValue(clamp(next, min, max));
  };
  listen(thumb, "keydown", onKeyDown);

  const ro = new ResizeObserver(() => render());
  ro.observe(host);
  const unsubscribe = ctx.onValueChange(() => render());
  render();

  return () => {
    destroyed = true;
    unsubscribe();
    ro.disconnect();
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    host.replaceChildren();
  };
}

/* ------------------------------------------------------------------ */
/* TWO-thumbs ranged slider                                           */
/* ------------------------------------------------------------------ */

/** Minimum fraction gap kept between the two thumbs (they never collide). */
const THUMB_GAP = 0.015;

/**
 * Mount the ranged slider (two thumbs + the highlighted interval between
 * them) into `host`. Returns a dispose function.
 */
export function mountRangedSlider(ctx: RangedSliderContext, host: HTMLElement): () => void {
  let destroyed = false;
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, fn: (event: Event) => void): void => {
    target.addEventListener(type, fn);
    cleanups.push(() => target.removeEventListener(type, fn));
  };

  const options = (): SliderOptions => effOptions(ctx.getOptions() as SliderOptions);

  const root = el("div", { class: "ctl-slider ctl-slider--ranged", role: "group" });
  const track = el("div", { class: "ctl-slider-track" });
  const interval = el("div", { class: "ctl-slider-interval" });
  const markers = el("div", { class: "ctl-slider-markers" });
  const lowThumb = buildThumb("ctl-slider-thumb ctl-slider-thumb--low", "Range low value");
  const highThumb = buildThumb("ctl-slider-thumb ctl-slider-thumb--high", "Range high value");
  track.append(interval, markers);
  root.append(track, lowThumb, highThumb);
  host.replaceChildren(root);

  const fractionOf = (value: number): number => {
    const min = ctx.getMin();
    const max = ctx.getMax();
    return max > min ? (value - min) / (max - min) : 0;
  };
  const valueAt = (fraction: number): number => {
    const min = ctx.getMin();
    const max = ctx.getMax();
    const raw = min + fraction * (max - min);
    return options().snapping ? snapToStep(raw, min, max, ctx.getStep()) : clamp(raw, min, max);
  };
  /** The minimum value gap between the thumbs (from the step/fraction gap). */
  const minGap = (): number => Math.max(THUMB_GAP * (ctx.getMax() - ctx.getMin()), ctx.getStep());

  const paint = (): void => {
    const lowFrac = fractionOf(ctx.getLow());
    const highFrac = fractionOf(ctx.getHigh());
    lowThumb.style.left = `${lowFrac * 100}%`;
    highThumb.style.left = `${highFrac * 100}%`;
    interval.style.left = `${lowFrac * 100}%`;
    interval.style.width = `${Math.max(0, highFrac - lowFrac) * 100}%`;
    for (const [thumb, value] of [
      [lowThumb, ctx.getLow()],
      [highThumb, ctx.getHigh()],
    ] as const) {
      thumb.setAttribute("aria-valuenow", String(value));
      thumb.setAttribute("aria-valuemin", String(ctx.getMin()));
      thumb.setAttribute("aria-valuemax", String(ctx.getMax()));
    }
  };

  const paintMarkers = (): void => {
    const opts = options();
    markers.replaceChildren();
    if (!opts.centerMarkers) return;
    const min = ctx.getMin();
    const max = ctx.getMax();
    const step = ctx.getStep();
    if (step <= 0 || max <= min) return;
    const count = Math.round((max - min) / step);
    if (count < 2 || count > 61) return;
    const dots = opts.centerMarkerMode === "dots";
    markers.dataset.mode = dots ? "dots" : "lines";
    for (let k = 0; k <= count; k++) {
      const frac = k / count;
      if (k === 0 || k === count) continue;
      markers.append(
        el(dots ? "span" : "i", {
          class: "ctl-slider-marker",
          "data-center": Math.abs(frac - 0.5) < 1e-6 ? "true" : undefined,
          style: `left:${frac * 100}%`,
        }),
      );
    }
  };

  const render = (): void => {
    if (destroyed) return;
    paint();
    paintMarkers();
  };

  /* ---- dragging one thumb (clamped against the other) ---- */

  const dragThumb = (thumb: HTMLElement, isLow: boolean): void => {
    listen(thumb, "pointerdown", (event) => {
      if (destroyed || !(event instanceof PointerEvent)) return;
      event.preventDefault();
      event.stopPropagation();
      ctx.onGestureStart?.();
      const session = trackPointerDrag({
        move: (ev) => {
          const rect = track.getBoundingClientRect();
          if (rect.width <= 0) return;
          const frac = clamp((ev.clientX - rect.left) / rect.width, 0, 1);
          const raw = valueAt(frac);
          if (isLow) ctx.setLow(clamp(Math.min(raw, ctx.getHigh() - minGap()), ctx.getMin(), ctx.getMax()));
          else ctx.setHigh(clamp(Math.max(raw, ctx.getLow() + minGap()), ctx.getMin(), ctx.getMax()));
        },
        end: () => undefined,
      });
      cleanups.push(() => session.cancel());
    });
  };
  dragThumb(lowThumb, true);
  dragThumb(highThumb, false);

  /* ---- track clicks move the NEARER thumb ---- */

  listen(track, "pointerdown", (event) => {
    if (destroyed || !(event instanceof PointerEvent)) return;
    event.preventDefault();
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const frac = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const raw = valueAt(frac);
    ctx.onGestureStart?.();
    if (Math.abs(raw - ctx.getLow()) <= Math.abs(raw - ctx.getHigh())) {
      ctx.setLow(clamp(Math.min(raw, ctx.getHigh() - minGap()), ctx.getMin(), ctx.getMax()));
    } else {
      ctx.setHigh(clamp(Math.max(raw, ctx.getLow() + minGap()), ctx.getMin(), ctx.getMax()));
    }
  });

  /* ---- keyboard on either thumb ---- */

  const keyFor = (
    event: Event,
    read: () => number,
    write: (v: number) => void,
    lower: number,
    upper: number,
  ): void => {
    const e = event as KeyboardEvent;
    if (destroyed) return;
    const step = ctx.getStep() || 1;
    const multiplier = e.shiftKey ? 10 : 1;
    let next: number | null = null;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        next = read() - step * multiplier;
        break;
      case "ArrowRight":
      case "ArrowUp":
        next = read() + step * multiplier;
        break;
      case "Home":
        next = lower;
        break;
      case "End":
        next = upper;
        break;
      default:
        return;
    }
    e.preventDefault();
    write(clamp(next, lower, upper));
  };
  listen(lowThumb, "keydown", (event) =>
    keyFor(event, () => ctx.getLow(), (v) => ctx.setLow(v), ctx.getMin(), ctx.getHigh() - minGap()),
  );
  listen(highThumb, "keydown", (event) =>
    keyFor(event, () => ctx.getHigh(), (v) => ctx.setHigh(v), ctx.getLow() + minGap(), ctx.getMax()),
  );

  const ro = new ResizeObserver(() => render());
  ro.observe(host);
  const unsubscribe = ctx.onRangeChange(() => render());
  render();

  return () => {
    destroyed = true;
    unsubscribe();
    ro.disconnect();
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    host.replaceChildren();
  };
}
