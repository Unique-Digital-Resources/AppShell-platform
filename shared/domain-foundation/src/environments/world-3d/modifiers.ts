/**
 * World-3D Domain Foundation — Modifier Evaluation (the effect engine)
 * ====================================================================
 *
 * The headless EVALUATION engine of the 3D modifier stack: pure functions
 * that turn an object's authored base transform + its ORDERED modifier stack
 * into the list of instance transforms the viewport renders (and the
 * scene-bounds math includes). Stack order matters — each enabled modifier
 * consumes the instance list of the previous one:
 *
 *   base ─→ [ T ] ─→ array(count=3, off) ─→ [ T, T+off, T+2·off ]
 *          (a second array multiplies: 3 × 2 = 6 instances, the second
 *           offset applied in each input's LOCAL frame → grids/rings)
 *
 * The ARRAY modifier is Blender's constant-offset array re-derived from its
 * public documented behavior: instance i sits at the input transform
 * translated by `offset · i` in the input's own local frame — i.e.
 * M_i = M_input · T(offset · i): the translation is post-multiplied, so the
 * input's rotation orients the offset (a rotated object arrays along its own
 * local axis, exactly like the reference) and the input's scale magnifies it.
 *
 * NO DOM, no WebGL — pure math on plain values; the reusable viewport
 * component renders the result.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  mat4FromTRS,
  mat4TransformPoint,
} from "./math3d";
import type { SceneModifier, Transform3 } from "./types";

/**
 * Evaluate an object's modifier stack: the base transform plus every ENABLED
 * modifier in stack order. Returns the instance transforms (instance 0 is
 * always the authored base — an object with no enabled modifiers evaluates
 * to exactly [base]).
 */
export function evaluateSceneInstances(
  base: Transform3,
  modifiers: readonly SceneModifier[],
): Transform3[] {
  let instances: Transform3[] = [base];
  for (const modifier of modifiers) {
    if (!modifier.enabled) continue;
    switch (modifier.type) {
      case "array": {
        const count = Math.max(1, Math.round(modifier.count));
        const next: Transform3[] = [];
        for (const t of instances) {
          // M_input · T(offset · i): the offset lives in the input's local
          // frame (rotated + scaled by the input, like the reference).
          const m = mat4FromTRS(t.position, t.rotation, t.scale);
          for (let i = 0; i < count; i++) {
            if (i === 0) {
              next.push(t); // instance 0 IS the input, unmodified
              continue;
            }
            const d = {
              x: modifier.offset.x * i,
              y: modifier.offset.y * i,
              z: modifier.offset.z * i,
            };
            const p = mat4TransformPoint(m, d);
            next.push({
              position: p,
              rotation: { ...t.rotation },
              scale: { ...t.scale },
            });
          }
        }
        instances = next;
        break;
      }
      // future modifier kinds evaluate here (the union is extensible)
    }
  }
  return instances;
}

/**
 * The evaluated instance count of a modifier stack (the render/LOD budget:
 * the viewport and validation use it to cap explosion sizes without
 * evaluating transforms).
 */
export function evaluatedInstanceCount(modifiers: readonly SceneModifier[]): number {
  let n = 1;
  for (const modifier of modifiers) {
    if (!modifier.enabled || modifier.type !== "array") continue;
    n *= Math.max(1, Math.round(modifier.count));
    if (n > 100000) return n; // hard guard — callers clamp/validate anyway
  }
  return n;
}
