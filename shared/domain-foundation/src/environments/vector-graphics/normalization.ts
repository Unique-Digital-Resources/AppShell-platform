/**
 * Vector-Graphics Domain Foundation — Normalization
 * ====================================================
 *
 * The deterministic in-place repair pass of the clone → mutate → normalize →
 * validate → commit pipeline. Repairs performed:
 *
 *   - non-object / unknown-kind effects DROP (a document from a future
 *     version degrades gracefully);
 *   - malformed or per-shape DUPLICATE ids re-issue from the "ve{n}"
 *     counter, and the counter advances past every "ve{n}" id kept
 *     (monotonicity — ids are never renumbered, only superseded);
 *   - array params: count rounds + clamps into 1..64; non-finite offsets /
 *     rotationStep / scaleStep repair to 0; scaleStep clamps so that
 *     1 + scaleStep·(count−1) ≥ MIN_INSTANCE_SCALE (no instance may flip
 *     through the origin or collapse to zero);
 *   - fisheye params: non-finite center → 0; radius repairs to the default
 *     when non-finite and clamps to ≥ 1 otherwise; strength clamps into
 *     −1..1 (non-finite → 0);
 *   - baked outlines: degenerate polys (< 3 points or non-finite coords —
 *     a poly must be a real outline) drop individually, an emptied record
 *     drops entirely, and records exceeding MAX_BAKED_POINTS drop (coords
 *     stay RAW — no rounding);
 *   - stacks that repair to empty are removed from byShape (an absent key
 *     and an empty stack are the same state);
 *   - nextId repairs to 0 when not a finite non-negative integer.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type {
  VectorArrayEffect,
  VectorEffect,
  VectorEffectsState,
  VectorFisheyeEffect,
  VectorPoly,
} from "./types";
import {
  MAX_BAKED_POINTS,
  MIN_INSTANCE_SCALE,
  VECTOR_ARRAY_COUNT_MAX,
  VECTOR_ARRAY_COUNT_MIN,
  VECTOR_FISHEYE_RADIUS_MIN,
  VECTOR_FISHEYE_STRENGTH_MAX,
  VECTOR_FISHEYE_STRENGTH_MIN,
  defaultVectorFisheyeParams,
} from "./types";

/** Repair `state` in place (deterministic; see the module header). */
export function normalizeVectorEffects(state: VectorEffectsState): void {
  state.byShape = normalizeByShape(state.byShape ?? {}, state);
  state.baked = normalizeBaked(state.baked ?? {});
  state.nextId = Number.isFinite(state.nextId) && state.nextId >= 0 ? Math.floor(state.nextId) : 0;
}

/** Repair the per-shape stacks: effect repair + counter monotonicity. */
function normalizeByShape(
  byShape: Record<string, VectorEffect[]>,
  state: VectorEffectsState,
): Record<string, VectorEffect[]> {
  const out: Record<string, VectorEffect[]> = {};
  for (const shapeId of Object.keys(byShape)) {
    const stack = byShape[shapeId];
    if (!Array.isArray(stack)) continue;
    const kept: VectorEffect[] = [];
    const seen = new Set<string>();
    for (const raw of stack) {
      if (raw == null || typeof raw !== "object") continue;
      if (raw.kind === "array") {
        kept.push(normalizeArrayEffect(raw as VectorArrayEffect, seen, state));
      } else if (raw.kind === "fisheye") {
        kept.push(normalizeFisheyeEffect(raw as VectorFisheyeEffect, seen, state));
      }
      // unknown kinds degrade away
    }
    if (kept.length > 0) out[shapeId] = kept;
  }
  return out;
}

/** Issue a well-formed, shape-unique id for a kept effect. */
function normalizedEffectId(raw: string | undefined, seen: Set<string>, state: VectorEffectsState): string {
  let id = typeof raw === "string" && raw.length > 0 ? raw : "";
  if (/^ve\d+$/.test(id) === false || seen.has(id)) {
    // malformed / colliding id — re-issue from the counter
    do {
      state.nextId += 1;
      id = `ve${state.nextId}`;
    } while (seen.has(id));
  }
  seen.add(id);
  const n = Number(/^ve(\d+)$/.exec(id)?.[1] ?? NaN);
  if (Number.isFinite(n) && n > state.nextId) state.nextId = n;
  return id;
}

/** Repair an ARRAY effect's numbers (see the module header for the clamps). */
function normalizeArrayEffect(
  raw: VectorArrayEffect,
  seen: Set<string>,
  state: VectorEffectsState,
): VectorArrayEffect {
  const id = normalizedEffectId(raw.id, seen, state);
  const fix = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);
  const count = Math.min(
    VECTOR_ARRAY_COUNT_MAX,
    Math.max(VECTOR_ARRAY_COUNT_MIN, Math.round(fix(raw.count, VECTOR_ARRAY_COUNT_MIN))),
  );
  let scaleStep = fix(raw.scaleStep, 0);
  if (count > 1) {
    // no instance may collapse through the origin: 1 + s·(count−1) ≥ MIN
    const floor = (MIN_INSTANCE_SCALE - 1) / (count - 1);
    scaleStep = Math.max(floor, scaleStep);
  }
  return {
    id,
    kind: "array",
    enabled: raw.enabled !== false,
    expanded: raw.expanded !== false,
    count,
    offsetX: fix(raw.offsetX, 0),
    offsetY: fix(raw.offsetY, 0),
    rotationStep: fix(raw.rotationStep, 0),
    scaleStep,
  };
}

/** Repair a FISHEYE effect's numbers (see the module header for the clamps). */
function normalizeFisheyeEffect(
  raw: VectorFisheyeEffect,
  seen: Set<string>,
  state: VectorEffectsState,
): VectorFisheyeEffect {
  const id = normalizedEffectId(raw.id, seen, state);
  const fix = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);
  const defaults = defaultVectorFisheyeParams();
  const radius = Number.isFinite(raw.radius) ? Math.max(VECTOR_FISHEYE_RADIUS_MIN, raw.radius) : defaults.radius;
  const strength = fix(raw.strength, 0);
  return {
    id,
    kind: "fisheye",
    enabled: raw.enabled !== false,
    expanded: raw.expanded !== false,
    centerX: fix(raw.centerX, 0),
    centerY: fix(raw.centerY, 0),
    radius,
    strength: Math.min(VECTOR_FISHEYE_STRENGTH_MAX, Math.max(VECTOR_FISHEYE_STRENGTH_MIN, strength)),
  };
}

/**
 * Repair the baked outlines: drop degenerate polys (< 3 points or any
 * non-finite coordinate), drop an emptied record, drop a record whose total
 * point count exceeds MAX_BAKED_POINTS. Coordinates stay RAW (no rounding —
 * the baked outline is frozen geometry, not display text).
 */
function normalizeBaked(baked: Record<string, VectorPoly[]>): Record<string, VectorPoly[]> {
  const out: Record<string, VectorPoly[]> = {};
  for (const shapeId of Object.keys(baked)) {
    const polys = baked[shapeId];
    if (!Array.isArray(polys)) continue;
    const kept = polys.filter(
      (poly) =>
        poly != null &&
        Array.isArray(poly.points) &&
        poly.points.length >= 3 &&
        poly.points.every((p) => p != null && Number.isFinite(p.x) && Number.isFinite(p.y)),
    );
    if (kept.length === 0) continue;
    const total = kept.reduce((sum, poly) => sum + poly.points.length, 0);
    if (total > MAX_BAKED_POINTS) continue;
    out[shapeId] = kept;
  }
  return out;
}
