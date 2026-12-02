/**
 * Color Domain Foundation — Normalization
 * ===========================================
 * Deterministic pass (mirrors the other environments): makes any
 * candidate state well-formed without changing meaning.
 *
 *   - palette/swatch fields coerced (names trimmed + defaulted, hex
 *     colors canonicalized to "#rrggbb" lowercase — unparseable colors
 *     drop the swatch);
 *   - icon ids coerced to short non-empty strings or null;
 *   - duplicate swatch COLORS inside a palette collapse (the FIRST
 *     occurrence wins — the no-duplicate invariant);
 *   - duplicate palette ids drop (first wins);
 *   - nextId raised above every parsed cp/sw id.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { ColorPalette, ColorState, Swatch, SwatchFillAxis, SwatchFillType } from "./types";
import { canonicalizeSwatchGradient, normalizeHexColor, swatchSignature } from "./types";
import { colorIdCounter } from "./model";

/** Normalize one palette in place; returns false when it should drop. */
function normalizePalette(palette: ColorPalette): boolean {
  const id = String(palette?.id ?? "").trim();
  if (id.length === 0 || id.length > 64) return false;
  palette.id = id;
  palette.name = String(palette?.name ?? "").trim().slice(0, 120) || id;
  const panelId = palette.panelId == null ? null : String(palette.panelId).trim();
  palette.panelId = panelId && panelId.length > 0 && panelId.length <= 64 ? panelId : null;

  // duplicate rule = SIGNATURE (solid swatches by color, gradient swatches
  // by their stop list + FILL TYPE — see swatchSignature); first occurrence
  // wins
  const seenSignatures = new Set<string>();
  const swatches: Swatch[] = [];
  for (const swatch of palette.swatches ?? []) {
    const sid = String(swatch?.id ?? "").trim();
    if (sid.length === 0 || sid.length > 64) continue;
    const gradient = canonicalizeSwatchGradient(swatch.gradient ?? null);
    // a gradient swatch's base color IS its first stop's color
    const color = gradient != null ? gradient[0].color : normalizeHexColor(String(swatch?.color ?? ""));
    if (color == null) continue; // unparseable color — drop
    // the FILL TYPE rides along (radial vs linear gradients of the same
    // stops are DIFFERENT swatches — the fill mode the swatch captures);
    // a gradient without an explicit type defaults to "linear" (the Swatch
    // contract), a solid swatch carries no type
    const fillType: SwatchFillType | null =
      swatch.fillType === "radial" || swatch.fillType === "solid"
        ? swatch.fillType
        : swatch.fillType === "linear"
          ? "linear"
          : gradient != null
            ? "linear"
            : null;
    const signature =
      gradient != null
        ? swatchSignature({ color, gradient, fillType })
        : `s:${color}`;
    if (seenSignatures.has(signature)) continue; // duplicate — first wins
    seenSignatures.add(signature);
    const icon = swatch.icon == null ? null : String(swatch.icon).trim();
    // the captured LOCAL gradient geometry (the points' axis) rides along
    // too — applying the swatch restores the points where they were
    const axis = swatch.fillAxis;
    const fillAxis: SwatchFillAxis | null =
      axis != null && typeof axis === "object"
        ? {
            ...(axis.start != null ? { start: { x: axis.start.x, y: axis.start.y } } : {}),
            ...(axis.end != null ? { end: { x: axis.end.x, y: axis.end.y } } : {}),
            ...(axis.center != null ? { center: { x: axis.center.x, y: axis.center.y } } : {}),
            ...(axis.radius != null ? { radius: axis.radius } : {}),
            ...(axis.radiusEnd != null ? { radiusEnd: { x: axis.radiusEnd.x, y: axis.radiusEnd.y } } : {}),
          }
        : null;
    swatches.push({
      id: sid,
      color,
      icon: icon && icon.length > 0 && icon.length <= 32 ? icon : null,
      gradient,
      ...(fillType != null ? { fillType } : {}),
      ...(fillAxis != null ? { fillAxis } : {}),
    });
    if (swatches.length >= 512) break;
  }
  palette.swatches = swatches;
  return true;
}

/** In-place normalization (idempotent by construction). */
export function normalizeColor(state: ColorState): void {
  const seenIds = new Set<string>();
  state.palettes = (state.palettes ?? []).filter((p) => {
    const ok = normalizePalette(p) && !seenIds.has(p.id);
    if (ok) seenIds.add(p.id);
    return ok;
  });

  let maxId = Number.isFinite(state.nextId) ? Math.floor(state.nextId) : 0;
  for (const palette of state.palettes) {
    maxId = Math.max(maxId, colorIdCounter(palette.id));
    for (const swatch of palette.swatches) maxId = Math.max(maxId, colorIdCounter(swatch.id));
  }
  state.nextId = Math.max(0, maxId);
}
