/**
 * Reusable UI (vanilla) — Colors View Contexts
 * ===============================================
 *
 * The UI Integration Contracts for the vanilla COLOR components:
 *
 *   - `ColorEditorContext` — the wheel / circle / ramp / ranges editors
 *     all read + write ONE color through this contract (the app bridges it
 *     to its "current color": the selected shape's fill, or the last
 *     edited color when nothing is selected).
 *   - `SwatchGridContext` — the responsive swatch grid (the picker tabs'
 *     content): the component owns the grid structure, drag-to-reorder,
 *     remove buttons + the icon-marker chooser; the app owns the palette
 *     data + what selecting/applying a color does.
 *
 * Both follow the house pattern (board / track-editor / node-graph):
 * reusable components never touch the domain engine or the application —
 * only these contracts.
 *
 * Architecture position: shared/reusable-ui/vanilla/colors (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2 (UI Manager
 * connects actions to visual surfaces), §14; docs/04 §12 (UI Interaction
 * Lifecycle), §18 (UI Integration Contract).
 */

import type { Hsv } from "@shared/domain-foundation";

/** A swatch as the grid renders it (the palette entry, JSON-safe). */
export interface SwatchView {
  id: string;
  /** Canonical "#rrggbb" (a gradient swatch: its first stop's color). */
  color: string;
  /** Icon marker id (from SWATCH_ICONS) or null. */
  icon: string | null;
  /** Gradient stops (sorted by position, 2–16, canonical colors) when the
   *  swatch holds a GRADIENT — the cell paints them as a linear gradient. */
  gradient?: Array<{ position: number; color: string }> | null;
  /** The saved fill MODE ("solid" | "linear" | "radial" — auto-determined
   *  from the fill the swatch was saved from; future modes plug in). A
   *  radial gradient paints its cell radially. */
  fillType?: string | null;
  /** The captured LOCAL gradient geometry (the points' local positions) —
   *  the radial center maps into the cell's paint. */
  fillAxis?: {
    start?: { x: number; y: number } | null;
    end?: { x: number; y: number } | null;
    center?: { x: number; y: number } | null;
    radius?: number | null;
    radiusEnd?: { x: number; y: number } | null;
  } | null;
}

/**
 * The color-editor contract. `setColor` receives an optional COALESCING
 * token — continuous gestures (wheel/ramp/slider drags) mint one per
 * gesture so the app records ONE undo step per gesture (the app-engine
 * history coalescing discipline).
 *
 * EXACT VALUES: an editor that knows its color as EXACT floats (the wheel:
 * HSV from pointer geometry) passes them through `exact` on write, and may
 * expose them back through `getExactHsv`. The app keeps the exact floats
 * alongside the canonical hex so OTHER editors echo the value without a
 * hex round-trip (8-bit RGB quantization wobbles the hue by up to ~1° per
 * frame — the classic "shaking thumb"). Optional: bridges without them
 * fall back to a hex parse.
 */
export interface ColorEditorContext {
  /** The current color, canonical "#rrggbb". */
  getColor(): string;
  /** The color changed (any source — editors, selection, shape edits). */
  onColorChange(cb: () => void): () => void;
  /** Write a new color (the app validates + routes it). `exact` carries the
   *  editor's exact HSV floats for the written hex when it has them. */
  setColor(hex: string, coalesceKey?: string, exact?: { hsv: Hsv }): void;
  /**
   * The EXACT HSV floats of the current pure color (no hex round-trip) —
   * the exact twin of `getColor()`. Null when the bridge keeps no exact
   * representation (the caller then parses the hex).
   */
  getExactHsv?(): Hsv | null;
}

/** Options contract shared by the settings-driven color components: the
 * app exposes the component's ORIGINAL options (shape, size, thickness,
 * snapping, …) as application settings; every mounted instance reads them
 * through this contract and re-renders live when they change. */
export interface ColorOptionsContext<T> {
  /** The component's effective options (already validated/clamped). */
  getOptions(): T;
  /** The options changed (a settings edit) — re-read + re-render. */
  onOptionsChange(cb: () => void): () => void;
}

// ─── Color wheel (multi-shape picker) ─────────────────────────────────────────

/** The inner selection shape of the wheel (the original component's modes). */
export type ColorWheelShape = "triangle" | "square" | "disk" | "none";

/** The wheel's polar snap-grid style (rendered over the hue ring). */
export type ColorWheelGridStyle = "dots" | "lines";

export interface ColorWheelOptions {
  /** Inner selection shape. */
  shape: ColorWheelShape;
  /** Inner shape diameter in CSS px. */
  size: number;
  /** Hue wheel radial thickness in px. */
  wheelThickness: number;
  /** Gap between the inner shape and the wheel in px. */
  wheelSpacing: number;
  /** The inner triangle/square/disk rotates so its pure-hue feature tracks
   *  the wheel hue. */
  rotateShape: boolean;
  /** ALWAYS SNAP TO GRID: hue picks (ring drags + keyboard hue steps) lock
   *  to the polar grid, and the grid is drawn over the hue ring. */
  snap: boolean;
  /** The snap grid's style (radial lines or dots at every division). */
  gridStyle: ColorWheelGridStyle;
  /** ALWAYS SNAP the inner-shape saturation/value pick to the SHAPE's grid
   *  (square → rectangular grid, disk → polar grid, triangle → barycentric
   *  grid). Optional for backward compatibility. */
  shapeSnap?: boolean;
  /** The inner-shape snap grid's style. Optional for backward
   *  compatibility. */
  shapeGridStyle?: ColorWheelGridStyle;
  /** SUB grid steps between the shape grid's MAIN lines (0 = no sub grid —
   *  main outlines only). The shape grid is the CONCENTRIC REPETITION of
   *  the shape's own outline; the sub grid adds intermediate outlines
   *  between the main ones (disk also gains sub spokes, square sub axes),
   *  lighter and thinner exactly like the color circle's / the board's sub
   *  grids. The sub members are SNAP TARGETS TOO — snapping locks onto the
   *  full drawn lattice.
   *  Optional for backward compatibility. */
  shapeGridSubdivisions?: number;
  /** SUB grid steps between the hue RING's main grid ticks (0 = none).
   *  The ring's snap grid is SNAP_DIVISIONS main ticks; the sub grid adds
   *  lighter ticks between them — and they are SNAP TARGETS TOO (hue
   * snapping locks onto the full drawn lattice). Optional for backward
   *  compatibility. */
  ringGridSubdivisions?: number;
}

export interface ColorWheelContext extends ColorEditorContext, ColorOptionsContext<ColorWheelOptions> {}

// ─── Color circle (harmony palette) ──────────────────────────────────────────

/** The built-in harmony rules (the original component's set). */
export type CircleHarmony =
  | "custom"
  | "analogous"
  | "complementary"
  | "split-complementary"
  | "triad"
  | "square"
  | "compound"
  | "shades"
  | "monochromatic";

export interface ColorCircleOptions {
  harmony: CircleHarmony;
  /** Hue-disk diameter in px (excluding the marker padding). */
  size: number;
  snapping: boolean;
  gridMode: "dots" | "lines";
  /** MAIN grid divisions around the circle. */
  gridDivisions: number;
  /** SUB grid steps between the main grid lines (0 = no sub grid) — the
   *  enhanced grid draws a MAIN grid (stronger) plus SUB grids (lighter)
   *  between its lines. Optional for backward compatibility. */
  gridSubdivisions?: number;
  showHarmonyLinks: boolean;
}

/**
 * The color-circle contract. The BASE color IS the current color: dragging
 * the base marker (hue + saturation) writes the current color; the harmony
 * palette entries around it are component-local exploration state (rebuilt
 * from the rule, movable, lockable — never persisted).
 */
export interface ColorCircleContext extends ColorEditorContext, ColorOptionsContext<ColorCircleOptions> {}

// ─── Color ramp (multi-stop gradient editor) ─────────────────────────────────

/** One gradient stop as the ramp renders it (ids are component-local). */
export interface RampStop {
  id: string;
  /** Position along the ramp, 0–1. */
  position: number;
  /** "#rrggbb". */
  color: string;
}

export interface ColorRampOptions {
  /** Gradient bar thickness (the short dimension) in px. */
  thickness: number;
  orientation: "horizontal" | "vertical";
  /** SNAP stop positions while active: 0.05 multiples + a magnet to the
   *  0.5 center (within 0.03). Also live while Ctrl is held during a stop
   *  drag, regardless of this option. */
  snapping?: boolean;
  /** Draw the CENTER (0.5) snapping marker inside the bar (default true).
   *  While snapping is active during a drag the marker renders even when
   *  this is off (the temporary grid/marker behavior). */
  centerMarkers?: boolean;
  /** The center marker's style (default "lines"). */
  centerMarkerMode?: "dots" | "lines";
}

/**
 * The color-ramp contract — the GRADIENT EDITOR. The stops come from the
 * app (the selected shape's gradient, or a working flat pair when solid);
 * the ACTIVE stop is "the current color to process in the system": every
 * other editor writes its color INTO the active stop, and activating a
 * stop sets the current color.
 */
export interface ColorRampContext extends ColorOptionsContext<ColorRampOptions> {
  /** The stops in ramp order (fresh clone per read). */
  getStops(): RampStop[];
  /** The stops changed (edits, undo/redo, selection changes). */
  onStopsChange(cb: () => void): () => void;
  /** Replace all stops (a drag reposition / add / remove — coalesced per
   *  gesture so one gesture = one undo step). */
  setStops(stops: RampStop[], coalesceKey?: string): void;
  /** The ACTIVE stop index (-1 = none). */
  getActiveIndex(): number;
  /** The user activated a stop (it becomes the current color). */
  setActiveIndex(index: number): void;
  /** The active stop changed (activation, selection changes, undo/redo). */
  onActiveIndexChange(cb: () => void): () => void;
}

// ─── Color range (1D color slider) ──────────────────────────────────────────

/** The original component's track modes. */
export type ColorRangeMode = "hue" | "lightness" | "contrast" | "alpha";

/** The value range + step + default per mode (the original component's). */
export const COLOR_RANGE_SPEC: Record<ColorRangeMode, { min: number; max: number; step: number; def: number; label: string }> = {
  hue: { min: 0, max: 360, step: 1, def: 210, label: "Hue" },
  lightness: { min: 0, max: 100, step: 1, def: 50, label: "Lightness" },
  contrast: { min: 0, max: 100, step: 1, def: 50, label: "Contrast" },
  alpha: { min: 0, max: 1, step: 0.01, def: 1, label: "Alpha" },
};

export interface ColorRangeOptions {
  /** Track thickness (the short dimension) in px. */
  thickness: number;
  /** SNAP the value while active: the mode's SNAP step (hue 15, lightness
   *  10, contrast 10, alpha 0.05) + a magnet to the range's CENTER value
   *  (within 3% of the range). Also live while Ctrl is held during a drag,
   *  regardless of this option. */
  snapping?: boolean;
  /** Draw the CENTER snapping marker inside the track (default true).
   *  While snapping is active during a drag the marker renders even when
   *  this is off (the temporary grid/marker behavior). */
  centerMarkers?: boolean;
  /** The center marker's style (default "lines"). */
  centerMarkerMode?: "dots" | "lines";
}

/**
 * The color-range contract — ONE 1D slider over the current color. The
 * app derives the value from the current color (hue → the color's hue,
 * lightness/contrast → its lightness, alpha → the selected shape's alpha
 * source) and applies `setValue` by computing the result color exactly
 * like the original component (hue replaces hue; lightness/contrast mix
 * black ↔ base ↔ white; alpha carries the alpha channel).
 */
export interface ColorRangeContext extends ColorOptionsContext<ColorRangeOptions> {
  /** This slider's mode (fixed per instance — the app mounts one per mode). */
  getMode(): ColorRangeMode;
  /** The current value for this mode (derived from the current color). */
  getValue(): number;
  onValueChange(cb: () => void): () => void;
  /** The BASE color the track's gradient is built from (lightness / contrast
   *  / alpha modes; ignored by the hue spectrum). */
  getBaseColor(): string;
  /** A CSS color string for the thumb's center dot (the mode's RESULT
   *  color — e.g. an rgba() string for alpha over the checkerboard). */
  getResultColor(): string;
  /** The user moved the slider (coalesced per gesture). */
  setValue(value: number, coalesceKey?: string): void;
}

/**
 * The swatch-grid contract (one grid = one palette = one picker tab).
 */
export interface SwatchGridContext {
  /** The palette's swatches in grid order (fresh clone per render). */
  getState(): { swatches: SwatchView[] };
  /** The palette changed (adds/removes/moves/icons + undo/redo) or the
   *  current color / active swatch changed (the selection ring follows). */
  onStateChange(cb: () => void): () => void;
  /** Does this color match the editors' current color? (selection ring
   *  fallback) */
  isCurrentColor(color: string): boolean;
  /** Does this EXACT swatch carry the active selection (the last applied
   *  swatch)? When provided it WINS over isCurrentColor — the ring tracks
   *  identity, never a coincidental color match. Optional for backwards
   *  compatibility. */
  isActiveSwatch?(id: string): boolean;
  /** The user clicked a swatch — apply its color / gradient. */
  selectSwatch(id: string): void;
  /** The user hit the swatch's remove button. */
  removeSwatch(id: string): void;
  /** The user dropped `id` before `beforeId` (null = end). */
  moveSwatch(id: string, beforeId: string | null): void;
  /** The user chose an icon marker (null = clear). */
  setSwatchIcon(id: string, icon: string | null): void;
}

/** The fixed icon-marker set rendered at a swatch's center (a curated,
 * themeable glyph registry — ids persist in swatches; unknown ids render
 * the fallback dot). */
export const SWATCH_ICONS: ReadonlyArray<{ id: string; label: string; svg: string }> = [
  {
    id: "star",
    label: "Star",
    svg: `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.5l1.9 4 4.4.5-3.3 3 1 4.3L8 11.1 4 13.3l1-4.3-3.3-3 4.4-.5z"/></svg>`,
  },
  {
    id: "heart",
    label: "Heart",
    svg: `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 14S1.5 9.8 1.5 5.6C1.5 3.4 3.2 2 5 2c1.2 0 2.3.6 3 1.7C8.7 2.6 9.8 2 11 2c1.8 0 3.5 1.4 3.5 3.6C14.5 9.8 8 14 8 14z"/></svg>`,
  },
  {
    id: "check",
    label: "Check",
    svg: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 8.5l3.5 3.5 7.5-8"/></svg>`,
  },
  {
    id: "cross",
    label: "Cross",
    svg: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg>`,
  },
  {
    id: "flag",
    label: "Flag",
    svg: `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M3 1.5h1.6v13H3zM5.6 2.2c3.6-1.3 5.4.9 8-.2v6.4c-2.6 1.1-4.4-1.1-8 .2z"/></svg>`,
  },
  {
    id: "bolt",
    label: "Bolt",
    svg: `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M9.5 1L3 9h3.5L6 15l6.5-8H9z"/></svg>`,
  },
  {
    id: "dot",
    label: "Dot",
    svg: `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="3.4"/></svg>`,
  },
  {
    id: "note",
    label: "Note",
    svg: `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M12 1.5v9.2a2.6 2.6 0 1 1-1.6-2.4V4.6L6.6 5.8v7.4a2.6 2.6 0 1 1-1.6-2.4V4.2z"/></svg>`,
  },
];

/** Look up an icon's svg (null for unknown ids). */
export function swatchIconSvg(id: string): string | null {
  return SWATCH_ICONS.find((i) => i.id === id)?.svg ?? null;
}

/** Shared canvas helpers (DPR-aware sizing like the board view). */
export function sizeCanvas(canvas: HTMLCanvasElement, wrapper: HTMLElement): boolean {
  const w = wrapper.clientWidth;
  const h = wrapper.clientHeight;
  if (w <= 0 || h <= 0) return false;
  const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (canvas.width === bw && canvas.height === bh) return false;
  canvas.width = bw;
  canvas.height = bh;
  const g = canvas.getContext("2d");
  g?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return true;
}
