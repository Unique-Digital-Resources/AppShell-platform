/**
 * Reusable UI (vanilla) — Sticky Hue/Saturation Memory
 * ===========================================
 * A module-level memory of the last MEANINGFUL hue + saturation (a color
 * with saturation > 0 and value/lightness off the extremes). Degenerate
 * colors carry NO hue in 8-bit RGB — black/white parse as h=0 = RED with
 * s=0 — so every color editor that round-trips through hex needs a
 * fallback: lightening black must return toward the previous color instead
 * of jumping to red/gray.
 *
 * The distinction that keeps deliberate grays honest:
 *   - BLACK / WHITE (v=0 / l∈{0,1}): hue AND saturation are both undefined
 *     → both restore from the memory (any s yields the same color there).
 *   - MID-GRAYS (s=0, 0<l<1 in HSL / v>0 in HSV): the saturation is a REAL
 *     user choice → only the hue falls back; s=0 stays.
 *
 * The memory is MODULE-level (not per component instance) on purpose: dock
 * panels are unmounted and remounted wholesale on every layout change
 * (tab switches, drags, tree re-renders) — an instance-local memory would
 * reset exactly then. All color components in this process share one
 * memory, which is also what keeps the wheel, the ranges and the circle
 * agreeing on "the" hue of a black current color.
 *
 * Architecture position: shared/reusable-ui/vanilla/colors (reusable
 * presentation support, framework-free).
 */

import { hexToHsl, hexToHsv, type Hsl, type Hsv } from "@shared/domain-foundation";

/** The remembered hue (degrees 0–360). */
let stickyHue = 0;
/** The remembered saturation (0–1) of the last meaningful color. */
let stickySat = 1;

/** The last meaningful hue (0 when nothing meaningful was seen yet). */
export function rememberedHue(): number {
  return stickyHue;
}

/** The last meaningful saturation (0–1). */
export function rememberedSaturation(): number {
  return stickySat;
}

/** Remember a meaningful hue + saturation pair. */
export function rememberHueSat(hue: number, sat: number): void {
  stickyHue = ((hue % 360) + 360) % 360;
  stickySat = Math.max(0, Math.min(1, sat));
}

/** Back-compat alias — remembering a hue keeps the current sat memory. */
export function rememberHue(hue: number): void {
  stickyHue = ((hue % 360) + 360) % 360;
}

/**
 * Sticky-aware HSV parse:
 *   - meaningful (s>0, v>0) → update the memory, return as-is
 *   - black (v=0) → hue AND saturation from the memory
 *   - gray (s=0, v>0) → hue from the memory, s=0 kept (a real choice)
 */
export function hexToHsvMem(hex: string): Hsv {
  const raw = hexToHsv(hex);
  if (raw.s > 0 && raw.v > 0) {
    stickyHue = raw.h;
    stickySat = raw.s;
    return raw;
  }
  if (raw.v <= 0) return { h: stickyHue, s: stickySat, v: raw.v };
  return { ...raw, h: stickyHue };
}

/**
 * Sticky-aware HSL parse:
 *   - meaningful (s>0, 0<l<1) → update the memory, return as-is
 *   - black/white (l≤0 / l≥1) → hue AND saturation from the memory
 *   - gray (s=0, 0<l<1) → hue from the memory, s=0 kept (a real choice)
 */
export function hexToHslMem(hex: string): Hsl {
  const raw = hexToHsl(hex);
  if (raw.s > 0 && raw.l > 0 && raw.l < 1) {
    stickyHue = raw.h;
    stickySat = raw.s;
    return raw;
  }
  if (raw.l <= 0 || raw.l >= 1) return { h: stickyHue, s: stickySat, l: raw.l };
  return { ...raw, h: stickyHue };
}
