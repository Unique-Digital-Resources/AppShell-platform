/**
 * Color Domain Foundation — Validation
 * =======================================
 * Steady-state gate after normalization (mirrors the other environments).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { ColorState, Swatch } from "./types";
import { isValidHexColor, MAX_SWATCH_GRADIENT_STOPS, swatchSignature } from "./types";
import type { ColorError } from "./error";

/** Validate one (normalized) swatch's gradient stops: 2..16, positions
 *  non-decreasing within [0,1], canonical colors. */
function validateSwatchGradient(swatch: Swatch): ColorError | null {
  const gradient = swatch.gradient;
  if (gradient == null) return null;
  if (gradient.length < 2 || gradient.length > MAX_SWATCH_GRADIENT_STOPS) {
    return { kind: "InvalidState", message: `swatch "${swatch.id}" gradient needs 2–${MAX_SWATCH_GRADIENT_STOPS} stops` };
  }
  let prev = -1;
  for (const stop of gradient) {
    if (!(stop.position >= 0 && stop.position <= 1)) {
      return { kind: "InvalidState", message: `swatch "${swatch.id}" gradient stop position out of range` };
    }
    if (stop.position < prev) {
      return { kind: "InvalidState", message: `swatch "${swatch.id}" gradient stops not sorted` };
    }
    prev = stop.position;
    if (!isValidHexColor(stop.color)) {
      return { kind: "InvalidColor", value: stop.color };
    }
  }
  return null;
}

/** Validate a NORMALIZED color state. Returns the first error or null. */
export function validateColor(state: ColorState): ColorError | null {
  const paletteIds = new Set<string>();
  for (const palette of state.palettes) {
    if (paletteIds.has(palette.id)) return { kind: "DuplicateId", id: palette.id };
    paletteIds.add(palette.id);
    if (palette.name.length === 0 || palette.name.length > 120) {
      return { kind: "InvalidName", reason: `palette "${palette.id}" name must be 1–120 chars` };
    }
    if (palette.panelId != null && palette.panelId.length === 0) {
      return { kind: "InvalidState", message: `palette "${palette.id}" has an empty panelId` };
    }
    const swatchIds = new Set<string>();
    const signatures = new Set<string>();
    for (const swatch of palette.swatches) {
      if (swatchIds.has(swatch.id)) return { kind: "DuplicateId", id: swatch.id };
      swatchIds.add(swatch.id);
      if (!isValidHexColor(swatch.color)) {
        return { kind: "InvalidColor", value: swatch.color };
      }
      const gradientError = validateSwatchGradient(swatch);
      if (gradientError) return gradientError;
      // the no-duplicate invariant matches SIGNATURES (a solid color and a
      // gradient starting at that color are different swatches)
      const signature = swatchSignature(swatch);
      if (signatures.has(signature)) {
        return { kind: "InvalidState", message: `duplicate swatch ${signature} in "${palette.id}"` };
      }
      signatures.add(signature);
    }
  }
  if (!Number.isFinite(state.nextId) || state.nextId < 0) {
    return { kind: "InvalidState", message: "nextId must be a non-negative integer" };
  }
  return null;
}
