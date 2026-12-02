/**
 * Color Domain Foundation — Model Helpers
 * ==========================================
 * Pure constructors / finders / cloners over the color state (mirrors the
 * audio environment's model.ts).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { ColorPalette, ColorState, Swatch } from "./types";

/** Create an empty color state. */
export function createColorState(): ColorState {
  return { palettes: [], nextId: 0 };
}

/** Deep clone (JSON-safe model). */
export function cloneColorState(state: ColorState): ColorState {
  return structuredClone(state);
}

/** Find a palette by id. */
export function findPalette(state: ColorState, id: string): ColorPalette | null {
  return state.palettes.find((p) => p.id === id) ?? null;
}

/** Find a swatch inside a palette. */
export function findSwatch(palette: ColorPalette, id: string): Swatch | null {
  return palette.swatches.find((s) => s.id === id) ?? null;
}

/** The first swatch carrying exactly `color` (null when absent) — the
 *  no-duplicate rule's lookup. */
export function swatchOfColor(palette: ColorPalette, color: string): Swatch | null {
  return palette.swatches.find((s) => s.color === color) ?? null;
}

/** Issue the next palette id ("cp{n}") — bumps the counter. */
export function nextPaletteId(state: ColorState): string {
  state.nextId += 1;
  return `cp${state.nextId}`;
}

/** Issue the next swatch id ("sw{n}") — bumps the counter. */
export function nextSwatchId(state: ColorState): string {
  state.nextId += 1;
  return `sw${state.nextId}`;
}

/** Extract the numeric suffix of "cp3"/"sw12" style ids (0 when absent). */
export function colorIdCounter(id: string): number {
  const m = /^[cs][pw](\d+)$/.exec(id);
  return m ? Number(m[1]) : 0;
}
