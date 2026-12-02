/**
 * Reusable UI (vanilla) — Unified color thumb
 * ============================================
 *
 * ONE thumb design for every color component (ranges, ramp, wheel + its
 * inner shapes, color circle): a CIRCULAR thumb with an inner, relatively
 * mid-thickness INNER BORDER and a circular GAP / EMPTY center — the value
 * color always shows THROUGH the thumb from the track beneath it (the range
 * gradient, the ramp stops, the wheel's hue ring / SV shape, the circle's
 * saturation disk), never as a filled dot inside the thumb.
 *
 * Layered anatomy (outside → inside):
 *
 *   1. WHITE HALO RING — the thin outer ring that keeps the thumb readable
 *      over any track color (light or dark).
 *   2. INNER BORDER RING — the thumb's main visible element, a mid-
 *      thickness dark ring.
 *   3. CIRCULAR GAP — the transparent center; the track color beneath the
 *      thumb is what the user sees "in" the thumb.
 *
 * The optional `active` state thickens the border ring and adds an accent
 * ring outside the halo (the accent defaults to a neutral dark stroke that
 * reads on both light and dark tracks).
 *
 * Architecture position: shared/reusable-ui/vanilla/colors (pure canvas
 * helper — no DOM, no state; consumed by the canvas color components).
 */

/** Clamp helper (local — keep this module dependency-free). */
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Options for {@link drawUnifiedThumb}. */
export interface UnifiedThumbOptions {
  /** Thumb center x (canvas coordinates, already dpr-scaled). */
  x: number;
  /** Thumb center y (canvas coordinates, already dpr-scaled). */
  y: number;
  /** Outer radius of the thumb in canvas px (>= 4.5 recommended). */
  radius: number;
  /** ACTIVE / hover emphasis — thickens the border ring + accent ring. */
  active?: boolean;
  /** Accent color for the active emphasis ring (defaults to near-black). */
  accent?: string;
}

/**
 * Draw the unified circular thumb. Call inside the component's render pass
 * (between its own save/restore if the context carries transforms).
 *
 * The geometry scales with `radius` so the same design serves the big
 * circle/wheel markers and the small range/ramp capsules:
 *
 *   - halo ring thickness   ~22% of r  (clamped 1.2–3)
 *   - border ring thickness ~32% of r  (clamped 2–3.5) — "relatively mid"
 *   - everything inside     transparent (the circular gap)
 */
export function drawUnifiedThumb(g: CanvasRenderingContext2D, opts: UnifiedThumbOptions): void {
  const { x, y } = opts;
  const r = Math.max(4.5, opts.radius);
  const active = opts.active === true;
  const accent = opts.accent ?? "rgba(0,0,0,0.85)";

  const haloW = clamp(r * 0.22, 1.2, 3);
  const borderW = clamp(r * 0.32, 2, 3.5) + (active ? 1.1 : 0);

  // 1 — white halo ring (outer edge, readable over any track color)
  g.beginPath();
  g.arc(x, y, r - haloW / 2, 0, Math.PI * 2);
  g.strokeStyle = "rgba(255,255,255,0.95)";
  g.lineWidth = haloW;
  g.stroke();

  // 1b — hairline dark outline around the halo's OUTER edge so the white
  // ring keeps its silhouette over near-white tracks (the disk center, a
  // light range end, …) — without it the halo vanishes on white
  g.beginPath();
  g.arc(x, y, r - 0.4, 0, Math.PI * 2);
  g.strokeStyle = "rgba(0,0,0,0.55)";
  g.lineWidth = 0.9;
  g.stroke();

  // 2 — the inner border ring (the thumb's main visible element, a
  // relatively mid-thickness near-black ring)
  g.beginPath();
  g.arc(x, y, r - haloW - borderW / 2, 0, Math.PI * 2);
  g.strokeStyle = active ? accent : "rgba(0,0,0,0.85)";
  g.lineWidth = borderW;
  g.stroke();

  // 3 — the circular gap: nothing is drawn inside the border ring; the
  // track color beneath the thumb shows through.

  // active emphasis — a hairline accent ring just OUTSIDE the halo
  if (active) {
    g.beginPath();
    g.arc(x, y, r + 1.2, 0, Math.PI * 2);
    g.strokeStyle = accent;
    g.lineWidth = 1.4;
    g.stroke();
  }
}

/** Recommended outer radius for a thumb riding a bar/track of the given
 * thickness — the thumb slightly overhangs the bar like the old capsule
 * design did (perpendicular growth ≈ 4px per side). */
export function unifiedThumbRadiusForBar(thickness: number): number {
  return Math.max(5.5, thickness / 2 + 4);
}
