/**
 * Vector-Graphics Domain Foundation — Validation
 * ==================================================
 *
 * The steady-state gate of the clone → mutate → normalize → validate →
 * commit pipeline: a structurally VALID effects state (post-normalization)
 * or the first problem found. Pure; never mutates.
 *
 * Checks (deterministic scan order): per shape in sorted id order — stack
 * size ≤ MAX_VECTOR_EFFECTS_PER_SHAPE, unique effect ids within the stack,
 * array count in range + the scaleStep instance floor, fisheye radius ≥ 1 +
 * strength in range, every number finite, the evaluated instance budget ≤
 * MAX_VECTOR_INSTANCES — then the baked outlines (≥ 3 points per poly, all
 * coordinates finite, ≤ MAX_BAKED_POINTS total per shape).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { evaluatedVectorInstanceCount } from "./evaluation";
import type { VectorFxError } from "./error";
import type { VectorEffectsState } from "./types";
import {
  MAX_BAKED_POINTS,
  MAX_VECTOR_EFFECTS_PER_SHAPE,
  MAX_VECTOR_INSTANCES,
  MIN_INSTANCE_SCALE,
  VECTOR_ARRAY_COUNT_MAX,
  VECTOR_ARRAY_COUNT_MIN,
  VECTOR_FISHEYE_RADIUS_MIN,
  VECTOR_FISHEYE_STRENGTH_MAX,
  VECTOR_FISHEYE_STRENGTH_MIN,
} from "./types";

/** First structural problem in `state`, or null when valid. */
export function validateVectorEffects(state: VectorEffectsState): VectorFxError | null {
  // stacks — sorted shape-id order keeps the first error deterministic
  for (const shapeId of Object.keys(state.byShape).sort()) {
    const stack = state.byShape[shapeId];
    if (!Array.isArray(stack)) {
      return { kind: "Structural", reason: `effect stack of "${shapeId}" is not an array` };
    }
    if (stack.length > MAX_VECTOR_EFFECTS_PER_SHAPE) {
      return {
        kind: "Structural",
        reason: `more than ${MAX_VECTOR_EFFECTS_PER_SHAPE} effects on "${shapeId}"`,
      };
    }
    const ids = new Set<string>();
    for (const effect of stack) {
      if (ids.has(effect.id)) return { kind: "DuplicateId", id: effect.id };
      ids.add(effect.id);
      if (effect.kind === "array") {
        if (!Number.isFinite(effect.count) || effect.count < VECTOR_ARRAY_COUNT_MIN || effect.count > VECTOR_ARRAY_COUNT_MAX) {
          return {
            kind: "Structural",
            reason: `array count outside ${VECTOR_ARRAY_COUNT_MIN}..${VECTOR_ARRAY_COUNT_MAX} on "${shapeId}"`,
          };
        }
        for (const field of ["offsetX", "offsetY", "rotationStep", "scaleStep"] as const) {
          if (!Number.isFinite(effect[field])) {
            return { kind: "Structural", reason: `array ${field} not finite on "${shapeId}"` };
          }
        }
        const instances = Math.max(1, Math.round(effect.count));
        if (instances > 1 && 1 + effect.scaleStep * (instances - 1) < MIN_INSTANCE_SCALE) {
          return {
            kind: "Structural",
            reason: `array scaleStep collapses an instance of "${shapeId}" below ${MIN_INSTANCE_SCALE}×`,
          };
        }
      } else if (effect.kind === "fisheye") {
        for (const field of ["centerX", "centerY", "radius", "strength"] as const) {
          if (!Number.isFinite(effect[field])) {
            return { kind: "Structural", reason: `fisheye ${field} not finite on "${shapeId}"` };
          }
        }
        if (effect.radius < VECTOR_FISHEYE_RADIUS_MIN) {
          return { kind: "Structural", reason: `fisheye radius below ${VECTOR_FISHEYE_RADIUS_MIN} on "${shapeId}"` };
        }
        if (effect.strength < VECTOR_FISHEYE_STRENGTH_MIN || effect.strength > VECTOR_FISHEYE_STRENGTH_MAX) {
          return { kind: "Structural", reason: `fisheye strength outside -1..1 on "${shapeId}"` };
        }
      } else {
        const kind = (effect as { kind?: unknown }).kind;
        return { kind: "Structural", reason: `unknown effect kind "${String(kind)}"` };
      }
    }
    if (evaluatedVectorInstanceCount(state, shapeId) > MAX_VECTOR_INSTANCES) {
      return {
        kind: "Structural",
        reason: `effect stack on "${shapeId}" evaluates to more than ${MAX_VECTOR_INSTANCES} instances`,
      };
    }
  }

  // baked outlines
  for (const shapeId of Object.keys(state.baked).sort()) {
    const polys = state.baked[shapeId];
    if (!Array.isArray(polys) || polys.length === 0) {
      return { kind: "Structural", reason: `baked outline of "${shapeId}" is empty` };
    }
    let total = 0;
    for (const poly of polys) {
      if (poly == null || !Array.isArray(poly.points) || poly.points.length < 3) {
        return { kind: "Structural", reason: `baked poly with fewer than 3 points on "${shapeId}"` };
      }
      for (const p of poly.points) {
        if (p == null || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
          return { kind: "Structural", reason: `baked outline of "${shapeId}" has non-finite coordinates` };
        }
      }
      total += poly.points.length;
      if (total > MAX_BAKED_POINTS) {
        return {
          kind: "Structural",
          reason: `baked outline of "${shapeId}" exceeds ${MAX_BAKED_POINTS} points`,
        };
      }
    }
  }

  return null;
}
