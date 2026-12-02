/**
 * Application Frontend — Color Store (the "current color")
 * ===========================================================
 * The app's CURRENT COLOR as a module-level store (leaf module — imported
 * by the colors panels, the command handlers and the composition's
 * selection wiring): every color editor instance (wheel / circle / ramp /
 * ranges — wherever they are docked) reads + writes the SAME color through
 * this store, which the composition keeps FOLLOWING THE SELECTION (the
 * single selected shape's effective fill — for GRADIENT shapes the ACTIVE
 * STOP's color; the last edited color when nothing is selected) and the
 * board reflects shape-color changes back onto it.
 *
 * PROPS MODEL (the independence contract): the color is canonically a
 * PROPS BUNDLE — hue / saturation / lightness (the PURE color) + CONTRAST
 * (a persistent black↔white mix amount, 50 = neutral) — and the store's
 * `currentColor` is only its composed PROJECTION
 * (mixContrast(hslToHex(h,s,l), contrast)). Every editor dimension owns
 * EXACTLY ONE field: hue/lightness/contrast writes (the ranges' sliders)
 * mutate their own field and re-compose; a full-color editor write (the
 * wheel / circle marker) sets h/s/l from its hex and PRESERVES contrast;
 * the alpha channel lives beside the bundle as its own independent field.
 * Only genuinely EXTERNAL colors (selection changes, swatch / harmony-chip
 * applications, undo restorations — arriving through setCurrentColor)
 * re-derive the bundle, carrying default props (contrast 50).
 *
 * `pureHex` is the exact hex of the pure color the editors last agreed on
 * (never re-quantized from the composed projection) — the wheel/circle
 * read it back so their exact-float caches stay hot (no round-trip drift).
 *
 * The ACTIVE GRADIENT STOP is part of that state: which stop of the
 * selected shape's gradient the system is "processing" (the ramp's active
 * thumb). Editing the color anywhere writes INTO that stop while a
 * gradient shape is selected.
 *
 * Transient view state — NOT domain state, NOT persisted (the shapes own
 * their colors; swatches own the saved ones).
 *
 * Architecture position: application/frontend (application-specific UI
 * coordination).
 * Spec: docs/02-formal-architecture-specification.md §8.2.
 */

import { hexToRgb, hexToHsl, hexToHsv, hslToHex, hslToHsv, hsvToHsl, normalizeHexColor, rgbToHex, type Hsv } from "@shared/domain-foundation";
import { hexToHslMem, hexToHsvMem, rememberHueSat } from "@shared/reusable-ui/vanilla/colors/hue-memory";

let currentColor = "#d9ff66";
const listeners = new Set<() => void>();

/** The current color's ALPHA channel (0–1, independent of any layer's
 *  opacity — the alpha OF THE COLOR itself). Lives with the current color
 *  in this store; the color system's editors (the ranges' alpha slider)
 *  read and write it through the `colors.set-alpha` command. */
let currentAlpha = 1;
const alphaListeners = new Set<() => void>();

// ─── the props bundle (the canonical color) ──────────────────────────────────

/** The color's independent dimensions. `contrast` is the black↔white mix
 *  amount (0–100, 50 = the neutral identity mix). */
export interface ColorProps {
  /** Hue, degrees 0–360. */
  h: number;
  /** Saturation, 0–1. */
  s: number;
  /** Lightness, 0–1. */
  l: number;
  /** Contrast mix amount, 0–100 (50 = neutral). */
  contrast: number;
}

/** The current bundle, derived from the initial color (neutral contrast). */
let props: ColorProps = { ...hexToHsl(currentColor), contrast: 50 };
/** The exact PURE hex (the editors' last agreed base — never re-derived
 *  from the composed projection, so editor caches stay drift-free). */
let pureHex = currentColor;
/** The EXACT HSV floats of the pure color — the wheel's representation,
 *  kept in exact-float sync with `props` (no hex round-trip: 8-bit RGB
 *  quantization wobbles the hue ~1° per write, the classic "shaking
 *  thumb" between the wheel and the ranges). */
let pureHsv: Hsv = hexToHsv(currentColor);
const propsListeners = new Set<() => void>();
const pureListeners = new Set<() => void>();

/** Clamp helpers (values arriving from sliders / commands). */
const clampNum = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;
const clampHueDeg = (v: number): number => ((clampNum(v, 0, 360) % 360) + 360) % 360;

/** mix black ↔ base ↔ white at v (0–100) — the original computeResultColor
 *  (50 = the base itself). */
export function mixContrastColor(base: string, v: number): string {
  const { r, g, b } = hexToRgb(base);
  let rr: number;
  let gg: number;
  let bb: number;
  if (v <= 50) {
    const t = v / 50;
    rr = Math.round(r * t);
    gg = Math.round(g * t);
    bb = Math.round(b * t);
  } else {
    const t = (v - 50) / 50;
    rr = Math.round(r + (255 - r) * t);
    gg = Math.round(g + (255 - g) * t);
    bb = Math.round(b + (255 - b) * t);
  }
  return rgbToHex({ r: rr, g: gg, b: bb });
}

/** The bundle's composed projection — the color the store (and through it
 *  the board / swatches) carry. */
function composeProps(p: ColorProps): string {
  return mixContrastColor(hslToHex({ h: p.h, s: p.s, l: p.l }), p.contrast);
}

/** The current color, canonical "#rrggbb" (the bundle's COMPOSED projection). */
export function getCurrentColor(): string {
  return currentColor;
}

/** Set the current color from OUTSIDE the editing system (selection sync,
 *  swatch / harmony-chip applications, undo restorations). Re-derives the
 *  props bundle from the hex with NEUTRAL contrast — an incoming concrete
 *  color owns all its dimensions. Invalid values are ignored; fires
 *  listeners only on real changes. */
export function setCurrentColor(hex: string): void {
  const next = normalizeHexColor(hex);
  if (next == null || next === currentColor) return;
  currentColor = next;
  // through the SHARED sticky memory: lightening a black selection returns
  // to the previous hue instead of jumping to red
  const { h, s, l } = hexToHslMem(next);
  props = { h, s, l, contrast: 50 };
  pureHex = next;
  pureHsv = hexToHsvMem(next);
  for (const cb of [...listeners]) cb();
  for (const cb of [...propsListeners]) cb();
  for (const cb of [...pureListeners]) cb();
}

/** Subscribe to current-color changes (the composed projection). */
export function onCurrentColorChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

// ─── the props bundle API (the editors' canonical read/write path) ──────────

/** The current color's props bundle (h / s / l / contrast). */
export function getColorProps(): ColorProps {
  return { ...props };
}

/** Subscribe to props changes (any field). */
export function onColorPropsChange(cb: () => void): () => void {
  propsListeners.add(cb);
  return () => {
    propsListeners.delete(cb);
  };
}

/** The PURE color's exact hex (pre-contrast — what the wheel / circle
 *  render and edit). */
export function getPureColor(): string {
  return pureHex;
}

/** The PURE color's EXACT HSV floats (no hex round-trip — the wheel's
 *  read path; keeps the hue marker stable while the ranges drag other
 *  dimensions). */
export function getPureHsv(): Hsv {
  return { ...pureHsv };
}

/** Subscribe to pure-color changes. */
export function onPureColorChange(cb: () => void): () => void {
  pureListeners.add(cb);
  return () => {
    pureListeners.delete(cb);
  };
}

/** Normalize an HSV triple into range (defensive against command data). */
function normalizeHsv(v: Hsv): Hsv {
  return {
    h: ((clampNum(v.h, 0, 360) % 360) + 360) % 360,
    s: clampNum(v.s, 0, 1),
    v: clampNum(v.v, 0, 1),
  };
}

/** True when the value is a finite, plausible HSV triple. */
function isValidHsv(v: unknown): v is Hsv {
  return (
    v != null &&
    typeof v === "object" &&
    Number.isFinite((v as Hsv).h) &&
    Number.isFinite((v as Hsv).s) &&
    Number.isFinite((v as Hsv).v)
  );
}

/**
 * A FULL-COLOR editor write (the wheel / circle marker): h/s/l come from
 * the color (the EXACT HSV floats when the editor passed them — no hex
 * round-trip, no quantization wobble; else a sticky parse of the hex),
 * CONTRAST IS PRESERVED — a hue drag never resets the contrast slider. The
 * composed projection lands in `currentColor`; `pureHex` keeps the
 * editor's exact hex (drift-free echo).
 */
export function setPureColorHex(hex: string, hsvExact?: Hsv): void {
  const next = normalizeHexColor(hex);
  if (next == null) return;
  let h: number;
  let s: number;
  let l: number;
  let hsv: Hsv;
  if (isValidHsv(hsvExact)) {
    // EXACT path — the editor's own floats are the truth (h passes through
    // hsvToHsl untouched, even for degenerate s/v)
    hsv = normalizeHsv(hsvExact);
    const exact = hsvToHsl(hsv);
    h = exact.h;
    s = exact.s;
    l = exact.l;
  } else {
    // fallback — a sticky parse of the (quantized) hex
    const parsed = hexToHslMem(next);
    h = parsed.h;
    s = parsed.s;
    l = parsed.l;
    hsv = hexToHsvMem(next);
  }
  const propsChanged = h !== props.h || s !== props.s || l !== props.l;
  if (!propsChanged && next === pureHex) return;
  if (s > 0 && l > 0 && l < 1) rememberHueSat(h, s);
  props = { h, s, l, contrast: props.contrast };
  pureHex = next;
  pureHsv = hsv;
  const composed = composeProps(props);
  if (composed !== currentColor) {
    currentColor = composed;
    for (const cb of [...listeners]) cb();
  }
  for (const cb of [...propsListeners]) cb();
  for (const cb of [...pureListeners]) cb();
}

/**
 * A SINGLE-DIMENSION editor write (the ranges' sliders): merge the patch
 * into the bundle — ONLY the patched fields change — then re-compose. The
 * pure color's EXACT HSV twin is re-derived from the exact HSL floats
 * (hue passes through `hslToHsv` untouched — the wheel's hue marker never
 * wobbles while a range drags lightness/saturation).
 */
export function setColorProps(patch: Partial<ColorProps>): void {
  const next: ColorProps = {
    h: patch.h != null ? clampHueDeg(patch.h) : props.h,
    s: patch.s != null ? clampNum(patch.s, 0, 1) : props.s,
    l: patch.l != null ? clampNum(patch.l, 0, 1) : props.l,
    contrast: patch.contrast != null ? clampNum(patch.contrast, 0, 100) : props.contrast,
  };
  const changed =
    next.h !== props.h || next.s !== props.s || next.l !== props.l || next.contrast !== props.contrast;
  if (!changed) return;
  if (next.s > 0 && next.l > 0 && next.l < 1) rememberHueSat(next.h, next.s);
  const pureChanged = next.h !== props.h || next.s !== props.s || next.l !== props.l;
  props = next;
  if (pureChanged) {
    pureHex = hslToHex({ h: next.h, s: next.s, l: next.l });
    pureHsv = hslToHsv({ h: next.h, s: next.s, l: next.l });
  }
  const composed = composeProps(props);
  if (composed !== currentColor) {
    currentColor = composed;
    for (const cb of [...listeners]) cb();
  }
  for (const cb of [...propsListeners]) cb();
  if (pureChanged) {
    for (const cb of [...pureListeners]) cb();
  }
}

/** The current color's alpha (0–1) — a property of the COLOR, never of a
 *  layer (layer opacity stays a separate concept). */
export function getCurrentColorAlpha(): number {
  return currentAlpha;
}

/** Set the color's alpha (clamped 0–1). Fires the alpha listeners on real
 *  changes. */
export function setCurrentColorAlpha(alpha: number): void {
  const next = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 1));
  if (next === currentAlpha) return;
  currentAlpha = next;
  for (const cb of [...alphaListeners]) cb();
}

/** Subscribe to color-alpha changes. */
export function onCurrentColorAlphaChange(cb: () => void): () => void {
  alphaListeners.add(cb);
  return () => {
    alphaListeners.delete(cb);
  };
}

/** The active gradient stop: which layer + which stop index the system is
 *  processing (null = no gradient shape is being edited). */
let activeStop: { layerId: string; index: number } | null = null;
const activeStopListeners = new Set<() => void>();

/** The ACTIVE SWATCH — the exact swatch the user last applied (palette +
 *  swatch identity). The grid's selection ring follows THIS first (exact
 *  identity, never a coincidental color match); when null the ring falls
 *  back to color equality. */
let activeSwatch: { paletteId: string; swatchId: string } | null = null;
const activeSwatchListeners = new Set<() => void>();

/** The active gradient stop (null when the selection isn't a gradient
 *  shape — solid shapes process their own fill). */
export function getActiveGradientStop(): { layerId: string; index: number } | null {
  return activeStop;
}

/** Set the active gradient stop + the current color in one step (the
 *  composition's selection sync and the ramp's thumb activation). Passing
 *  null clears the active-stop tracking. An invalid hex is ignored but the
 *  stop still updates. */
export function setActiveGradientStop(
  stop: { layerId: string; index: number } | null,
  hex?: string,
): void {
  const changed =
    (stop == null) !== (activeStop == null) ||
    (stop != null && activeStop != null && (stop.layerId !== activeStop.layerId || stop.index !== activeStop.index));
  activeStop = stop;
  if (hex != null) setCurrentColor(hex);
  if (changed) {
    for (const cb of [...activeStopListeners]) cb();
  }
}

/** Subscribe to active-gradient-stop changes (the ramp re-renders its
 *  accent). */
export function onActiveGradientStopChange(cb: () => void): () => void {
  activeStopListeners.add(cb);
  return () => {
    activeStopListeners.delete(cb);
  };
}

/** The active swatch identity (null = none — the grid falls back to color
 *  matching). */
export function getActiveSwatch(): { paletteId: string; swatchId: string } | null {
  return activeSwatch;
}

/** Set/clear the active swatch (a swatch click sets it; other color writes
 *  clear it so the ring follows color equality again). */
export function setActiveSwatch(s: { paletteId: string; swatchId: string } | null): void {
  const changed =
    (s == null) !== (activeSwatch == null) ||
    (s != null && activeSwatch != null && (s.paletteId !== activeSwatch.paletteId || s.swatchId !== activeSwatch.swatchId));
  if (!changed) return;
  activeSwatch = s;
  for (const cb of [...activeSwatchListeners]) cb();
}

/** Subscribe to active-swatch changes (the grids re-render their rings). */
export function onActiveSwatchChange(cb: () => void): () => void {
  activeSwatchListeners.add(cb);
  return () => {
    activeSwatchListeners.delete(cb);
  };
}

// ─── rAF-coalesced runs for continuous gestures ──────────────────────────────

/** One pending gesture run (only one pointer gestures at a time). */
let pendingGesture: { flush: () => void } | null = null;
let gestureScheduled = false;

/** rAF with a headless fallback (the composition's smoke test runs without
 *  a renderer). */
const nextFrame = (cb: () => void): void => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(cb);
  else setTimeout(cb, 16);
};

/**
 * Run a continuous-gesture write — IMMEDIATELY for discrete edits (no
 * coalescing token), COALESCED TO ONE PER ANIMATION FRAME for gestures
 * (wheel / slider / ramp drags fire per pointermove, which can outpace
 * frames; the latest write of the burst is the one that lands). Keeps the
 * whole command pipeline (history append + reconcile + re-render) at
 * ≤ once per frame during drags.
 */
export function runCoalescedGesture(key: string | undefined, flush: () => void): void {
  if (key == null) {
    // discrete run — flush a pending gesture write first so ordering holds
    if (pendingGesture != null) {
      const p = pendingGesture;
      pendingGesture = null;
      p.flush();
    }
    flush();
    return;
  }
  pendingGesture = { flush };
  if (gestureScheduled) return;
  gestureScheduled = true;
  nextFrame(() => {
    gestureScheduled = false;
    const p = pendingGesture;
    pendingGesture = null;
    if (p) p.flush();
  });
}
