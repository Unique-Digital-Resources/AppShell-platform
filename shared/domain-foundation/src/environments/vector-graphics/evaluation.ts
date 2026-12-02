/**
 * Vector-Graphics Domain Foundation — Effect Evaluation (the 2D engine)
 * =======================================================================
 *
 * The headless EVALUATION engine of the vector effect stack: pure functions
 * that turn a shape's base outline + its ORDERED effect stack into the list
 * of polygons the app renders (and BakeOutline freezes). Stack order matters
 * — each ENABLED effect consumes the polygon list of the previous one:
 *
 *   base ─→ [ P ] ─→ array(count=3, off) ─→ [ P, P+off, P+2·off ]
 *                ─→ fisheye(c, R, s)      ─→ every poly warped
 *          (a second array multiplies: 3 × 2 = 6 instances → grids/rings)
 *
 * All geometry is in the shape's LOCAL space (origin = shape center,
 * unrotated); the app composes the board transform on top.
 *
 * FISHEYE MATH (verified, and corrected from the naive formula):
 *   For each point p: d = p − c, r = |d|; points with r ≥ radius or r ≤ 1e-9
 *   are unchanged. Otherwise u = r/radius ∈ (0,1) and α = strength·(π/2):
 *
 *     strength ≈ 0 (|sin α| < 1e-6)  →  identity
 *     strength > 0 (bulge)           →  r′ = R · sin(u·α) / sin(α)
 *     strength < 0 (pinch)           →  r′ = R · asin(u · sin β) / β, β = |α|
 *
 *   The bulge row is the spec's spherical-cap projection (disk → cap): sin
 *   is concave on (0, π), so sin(u·α) > u·sin(α) — interior points move
 *   OUTWARD, a dome. The literal formula alone is sign-blind (the ratio is
 *   even in α: strength −1 maps exactly like +1), so the pinch row uses its
 *   compositional inverse (cap → disk): asin is convex, so
 *   asin(u·sin β) < u·β — interior points move INWARD, and pinch exactly
 *   UNDOES bulge at equal |strength|. Both branches fix the boundary
 *   (r = R stays r = R) and the center, and both → identity as strength → 0.
 *
 * ARRAY MATH: instance i = 0..count−1 maps every point
 *   rotate by (rotationStep·i)° around the origin → scale by
 *   (1 + scaleStep·i) around the origin → translate by (offsetX·i, offsetY·i).
 *   Instance 0 is the unmodified input.
 *
 * NO DOM, no canvas — pure math on plain values; the reusable effects panel
 * and the app's painters consume the result.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { VecPt, VectorEffect, VectorEffectsState, VectorFisheyeEffect, VectorPoly, VectorShapeType } from "./types";

/** Degrees → radians. */
const DEG = Math.PI / 180;

/** The sin-α magnitude below which the fisheye is treated as identity
 *  (|strength| ≲ 6.4e-7 — avoids the 0/0 of the spherical ratio). */
const SIN_ALPHA_EPSILON = 1e-6;

/** The |d| below which a point sits ON the fisheye center (no direction). */
const R_EPSILON = 1e-9;

// ─── Base-shape sampling ─────────────────────────────────────────────────────

/**
 * Sample the base outline of a shape in LOCAL space, centered at (0, 0):
 *   - rect     → the 4 corners (±w/2, ±h/2), CCW from bottom-left; each edge
 *                may be SUBDIVIDED (`edgeDiv` points per edge — the fisheye
 *                needs dense points to show its curvature on straight edges);
 *   - triangle → (0, −h/2), (w/2, h/2), (−w/2, h/2) (the board's triangle),
 *                likewise subdividable;
 *   - circle   → `segments` points on the ellipse (w/2, h/2 radii), CCW
 *                starting at angle 0.
 * width/height ≤ 0 fall back to 1 (a degenerate box still has an outline).
 */
export function sampleShapeOutline(
  type: VectorShapeType,
  width: number,
  height: number,
  segments = 48,
  edgeDiv = 1,
): VectorPoly {
  const w = width > 0 ? width : 1;
  const h = height > 0 ? height : 1;
  const div = Math.max(1, Math.round(edgeDiv));
  const subdivide = (corners: VecPt[]): VecPt[] => {
    if (div <= 1) return corners;
    const pts: VecPt[] = [];
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % corners.length];
      for (let s = 0; s < div; s++) {
        const t = s / div;
        pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    return pts;
  };
  switch (type) {
    case "rect":
      return {
        points: subdivide([
          { x: -w / 2, y: -h / 2 },
          { x: w / 2, y: -h / 2 },
          { x: w / 2, y: h / 2 },
          { x: -w / 2, y: h / 2 },
        ]),
      };
    case "triangle":
      return {
        points: subdivide([
          { x: 0, y: -h / 2 },
          { x: w / 2, y: h / 2 },
          { x: -w / 2, y: h / 2 },
        ]),
      };
    case "circle": {
      const n = Math.max(3, Math.round(segments));
      const rx = w / 2;
      const ry = h / 2;
      const points: VecPt[] = [];
      for (let i = 0; i < n; i++) {
        const a = (2 * Math.PI * i) / n;
        points.push({ x: rx * Math.cos(a), y: ry * Math.sin(a) });
      }
      return { points };
    }
  }
}

// ─── Fisheye ─────────────────────────────────────────────────────────────────

/**
 * Apply the spherical fisheye mapping to one polygon (pure — returns a new
 * poly; see the module header for the verified bulge/pinch math). Points at
 * or beyond `radius`, on the center, or under a ≈ 0 strength pass through
 * unchanged.
 */
export function applyFisheyeToPoly(
  poly: VectorPoly,
  params: { centerX: number; centerY: number; radius: number; strength: number },
): VectorPoly {
  const { centerX, centerY, radius, strength } = params;
  const alpha = strength * (Math.PI / 2);
  const identity =
    !Number.isFinite(alpha) ||
    !Number.isFinite(radius) ||
    radius <= 0 ||
    Math.abs(Math.sin(alpha)) < SIN_ALPHA_EPSILON;
  if (identity) {
    return { points: poly.points.map((p) => ({ x: p.x, y: p.y })) };
  }
  const sinAlpha = Math.sin(alpha);
  // pinch runs the spherical projection backwards (β = |α|); see header.
  const beta = alpha < 0 ? -alpha : 0;
  const sinBeta = Math.sin(beta);
  const points = poly.points.map((p): { x: number; y: number } => {
    const dx = p.x - centerX;
    const dy = p.y - centerY;
    const r = Math.hypot(dx, dy);
    if (r >= radius || r <= R_EPSILON) return { x: p.x, y: p.y };
    const u = r / radius;
    let rp: number;
    if (alpha > 0) {
      rp = (radius * Math.sin(u * alpha)) / sinAlpha;
    } else {
      const t = Math.min(1, u * sinBeta); // float guard for asin's domain
      rp = (radius * Math.asin(t)) / beta;
    }
    return { x: centerX + (dx / r) * rp, y: centerY + (dy / r) * rp };
  });
  return { points };
}

// ─── Array ───────────────────────────────────────────────────────────────────

/**
 * Duplicate `polys` into `count` instances. Instance i maps every point of
 * every poly: rotate by (rotationStep·i)° around the origin → scale by
 * (1 + scaleStep·i) around the origin → translate by (offsetX·i, offsetY·i).
 * Returns all instances' polys in instance order (instance 0 = the input).
 * `count` is clamped to ≥ 1 (and repaired when non-finite).
 */
export function applyArrayToPolys(
  polys: VectorPoly[],
  params: { count: number; offsetX: number; offsetY: number; rotationStep: number; scaleStep: number },
): VectorPoly[] {
  const rawCount = Number.isFinite(params.count) ? params.count : 1;
  const count = Math.max(1, Math.round(rawCount));
  if (count === 1 && params.offsetX === 0 && params.offsetY === 0 && params.rotationStep === 0 && params.scaleStep === 0) {
    return polys.map((poly) => ({ points: poly.points.map((p) => ({ x: p.x, y: p.y })) }));
  }
  const out: VectorPoly[] = [];
  for (let i = 0; i < count; i++) {
    const theta = params.rotationStep * i * DEG;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const scale = 1 + params.scaleStep * i;
    const tx = params.offsetX * i;
    const ty = params.offsetY * i;
    for (const poly of polys) {
      out.push({
        points: poly.points.map((p) => {
          const rx = p.x * cos - p.y * sin;
          const ry = p.x * sin + p.y * cos;
          return { x: rx * scale + tx, y: ry * scale + ty };
        }),
      });
    }
  }
  return out;
}

// ─── Whole-stack evaluation ──────────────────────────────────────────────────

/**
 * Evaluate a shape's current outline:
 *
 *   1. If a BAKED outline exists for the shape it ALWAYS wins — baking
 *      FREEZES the shape (the flattened effect result replaces the
 *      parametric base; re-adding effects changes nothing until the baked
 *      outline is cleared). A deep clone is returned so callers can mutate
 *      freely.
 *   2. Otherwise: sample the base outline (rotated around the origin by
 *      base.rotation degrees when nonzero), then fold every ENABLED effect
 *      in stack order — array expands the poly list, fisheye warps each poly.
 */
export function evaluateVectorShape(
  base: { type: VectorShapeType; width: number; height: number; rotation?: number },
  state: VectorEffectsState,
  shapeId: string,
): VectorPoly[] {
  const baked = state.baked[shapeId];
  if (baked != null) return structuredClone(baked);

  // ADAPTIVE SAMPLING: a fisheye anywhere in the (enabled) stack needs a
  // dense base outline — straight rect/triangle edges would otherwise
  // distort into straight lines (the curvature lives between the corners).
  // The budget scales with the shape size relative to the smallest active
  // fisheye radius (≈ one sample per 12% of the radius, clamped).
  const stack = state.byShape[shapeId];
  const activeFisheye = (stack ?? []).filter(
    (e): e is VectorFisheyeEffect =>
      e.enabled && e.kind === "fisheye" && Number.isFinite(e.radius) && e.radius > 0,
  );
  let edgeDiv = 1;
  let circleSegments = 48;
  if (activeFisheye.length > 0) {
    const minRadius = Math.min(...activeFisheye.map((e) => e.radius));
    const maxDim = Math.max(Math.abs(base.width), Math.abs(base.height));
    const step = Math.max(1, Math.min(minRadius, maxDim) * 0.12);
    edgeDiv = Math.min(40, Math.max(6, Math.ceil(maxDim / step)));
    circleSegments = Math.min(240, Math.max(64, edgeDiv * 8));
  }

  let polys: VectorPoly[] = [
    sampleShapeOutline(base.type, base.width, base.height, circleSegments, edgeDiv),
  ];
  const rotation = base.rotation ?? 0;
  if (Number.isFinite(rotation) && rotation !== 0) {
    const theta = rotation * DEG;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    polys = polys.map((poly) => ({
      points: poly.points.map((p) => ({
        x: p.x * cos - p.y * sin,
        y: p.x * sin + p.y * cos,
      })),
    }));
  }

  if (stack == null) return polys;
  for (const effect of stack) {
    if (!effect.enabled) continue;
    if (effect.kind === "array") {
      polys = applyArrayToPolys(polys, {
        count: effect.count,
        offsetX: effect.offsetX,
        offsetY: effect.offsetY,
        rotationStep: effect.rotationStep,
        scaleStep: effect.scaleStep,
      });
    } else if (effect.kind === "fisheye") {
      polys = polys.map((poly) =>
        applyFisheyeToPoly(poly, {
          centerX: effect.centerX,
          centerY: effect.centerY,
          radius: effect.radius,
          strength: effect.strength,
        }),
      );
    }
    // unknown kinds: skipped (normalization drops them from committed state)
  }
  return polys;
}

/**
 * The evaluated instance count of a shape's stack — the product of every
 * ENABLED array count (each ≥ 1). The render-budget guard validation uses;
 * never evaluates the geometry.
 */
export function evaluatedVectorInstanceCount(state: VectorEffectsState, shapeId: string): number {
  const stack = state.byShape[shapeId];
  if (stack == null) return 1;
  let n = 1;
  for (const effect of stack) {
    if (!effect.enabled || effect.kind !== "array") continue;
    const count = Number.isFinite(effect.count) ? effect.count : 1;
    n *= Math.max(1, Math.round(count));
    if (n > 1e6) return n; // hard guard — callers clamp/validate anyway
  }
  return n;
}

// ─── Arbitrary-outline stack folding (GROUP subjects) ──────────────────────

/**
 * Fold an ENABLED effect stack over ARBITRARY outline polygons (not a base
 * shape) — the GROUP-subject path of the evaluation engine. A layer-group
 * carries its own effect stack (keyed by the group's id in the effects
 * state); every member shape maps its effective outline into the GROUP's
 * local space (origin = the group's content-bounds center), folds the
 * group's stack through this function, and maps back — so an ARRAY on the
 * group duplicates every member (the whole group arrayed) and a FISHEYE
 * bulges the group's content around the group center. Stack order composes
 * exactly as {@link evaluateVectorShape}: array expands the poly list,
 * fisheye warps each poly.
 */
export function evaluateVectorPolysThrough(
  polys: readonly VectorPoly[],
  stack: readonly VectorEffect[],
): VectorPoly[] {
  let out: VectorPoly[] = polys.map((p) => ({ points: p.points.map((q) => ({ x: q.x, y: q.y })) }));
  for (const effect of stack) {
    if (!effect.enabled) continue;
    if (effect.kind === "array") {
      out = applyArrayToPolys(out, {
        count: effect.count,
        offsetX: effect.offsetX,
        offsetY: effect.offsetY,
        rotationStep: effect.rotationStep,
        scaleStep: effect.scaleStep,
      });
    } else if (effect.kind === "fisheye") {
      out = out.map((poly) =>
        applyFisheyeToPoly(poly, {
          centerX: effect.centerX,
          centerY: effect.centerY,
          radius: effect.radius,
          strength: effect.strength,
        }),
      );
    }
  }
  return out;
}

// ─── Instance transforms (the APPLY path) ─────────────────────────────────────

/** One instance's similarity transform relative to the base shape:
 *  rotation in degrees, uniform scale, translation (all in local space). */
export interface VectorInstanceTransform {
  dx: number;
  dy: number;
  rot: number;
  s: number;
}

/**
 * The PER-INSTANCE transforms of a pure-ARRAY effect prefix — the affine
 * composition behind {@link applyArrayToPolys}, factored so the APPLY path
 * can materialize REAL shapes (the same math, one transform per instance
 * instead of baked points): instance 0 is always the identity (the base).
 *
 * Composition: each array instance maps p → s₂·R(θ₂)·p + d₂, so stacking
 * modifiers composes similarities — rot adds, scales multiply, translations
 * rotate+scale by the OUTER instance (exactly how the point math nests).
 */
export function vectorArrayInstanceTransforms(
  params: Array<{ count: number; offsetX: number; offsetY: number; rotationStep: number; scaleStep: number }>,
): VectorInstanceTransform[] {
  let instances: VectorInstanceTransform[] = [{ dx: 0, dy: 0, rot: 0, s: 1 }];
  for (const m of params) {
    const count = Math.max(1, Math.round(Number.isFinite(m.count) ? m.count : 1));
    const next: VectorInstanceTransform[] = [];
    for (const t of instances) {
      for (let i = 0; i < count; i++) {
        const theta = m.rotationStep * i * DEG;
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);
        const s2 = 1 + m.scaleStep * i;
        next.push({
          rot: t.rot + m.rotationStep * i,
          s: t.s * s2,
          dx: s2 * (cos * t.dx - sin * t.dy) + m.offsetX * i,
          dy: s2 * (sin * t.dx + cos * t.dy) + m.offsetY * i,
        });
      }
    }
    instances = next;
  }
  return instances;
}
