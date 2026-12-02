/**
 * Vector-Graphics Domain Foundation — Operations & Outcomes
 * ===========================================================
 *
 * Value-type operations for the vector-effects model, following the sibling
 * environments' applyOperation pattern exactly:
 *
 *   1. clone the state into a candidate,
 *   2. mutate the candidate,
 *   3. normalize (deterministic repair),
 *   4. validate (steady-state gate),
 *   5. on success commit (swap the candidate's fields into the live state)
 *      and return an Outcome; on failure return a VectorFxError and leave
 *      the original state untouched.
 *
 * Shape identity is OPAQUE (the app's board ids) — operations never check
 * that a shape "exists"; addressing a stack that is not there is either an
 * UnknownEffect error (effect-targeted ops) or a tolerant no-op
 * (RemoveShapeEffects / ClearBaked, the deletion cleanups).
 *
 * Baking (BakeOutline) is the "apply permanently" flatten: the app computes
 * the evaluated outline (evaluateVectorShape) and freezes it as the shape's
 * new base geometry while the effect stack is cleared — from then on the
 * baked outline ALWAYS wins over re-added effects until ClearBaked.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { VectorFxError } from "./error";
import { isVectorEffectKind } from "./error";
import { cloneVectorEffectsState } from "./model";
import { normalizeVectorEffects } from "./normalization";
import type { VectorEffect, VectorEffectsState, VectorPoly } from "./types";
import {
  MAX_BAKED_POINTS,
  MAX_VECTOR_EFFECTS_PER_SHAPE,
  VECTOR_ARRAY_COUNT_MAX,
  VECTOR_ARRAY_COUNT_MIN,
  VECTOR_EFFECT_LABELS,
  VECTOR_FISHEYE_RADIUS_MIN,
  VECTOR_FISHEYE_STRENGTH_MAX,
  VECTOR_FISHEYE_STRENGTH_MIN,
} from "./types";
import { validateVectorEffects } from "./validation";

// ─── Operation payloads ──────────────────────────────────────────────────────

/** Append an effect to a shape's (ordered) stack. */
export interface VectorFxOperationAddEffect {
  type: "AddEffect";
  shapeId: string;
  effect: VectorEffect;
}

/** Remove one effect from a shape's stack. */
export interface VectorFxOperationRemoveEffect {
  type: "RemoveEffect";
  shapeId: string;
  effectId: string;
}

/**
 * Move one effect to a new stack INDEX (0 = first evaluated). The stack is
 * ORDERED — the position decides how the effect composes.
 */
export interface VectorFxOperationReorderEffect {
  type: "ReorderEffect";
  shapeId: string;
  effectId: string;
  toIndex: number;
}

/**
 * Merge partial params into one effect (per kind: array takes count /
 * offsets / steps, fisheye takes center / radius / strength — keys of the
 * other kind are ignored). count / strength / radius clamp into range.
 */
export interface VectorFxOperationSetEffectParams {
  type: "SetEffectParams";
  shapeId: string;
  effectId: string;
  params: Partial<{
    count: number;
    offsetX: number;
    offsetY: number;
    rotationStep: number;
    scaleStep: number;
    centerX: number;
    centerY: number;
    radius: number;
    strength: number;
  }>;
}

/** Enable / disable one effect (the "closed" effect stays in the stack). */
export interface VectorFxOperationSetEffectEnabled {
  type: "SetEffectEnabled";
  shapeId: string;
  effectId: string;
  enabled: boolean;
}

/** Collapse / expand one effect's stack-panel card. */
export interface VectorFxOperationSetEffectExpanded {
  type: "SetEffectExpanded";
  shapeId: string;
  effectId: string;
  expanded: boolean;
}

/**
 * Drop a shape's whole stack + baked outline (the shape-deletion cleanup;
 * tolerant of unknown shapes).
 */
export interface VectorFxOperationRemoveShapeEffects {
  type: "RemoveShapeEffects";
  shapeId: string;
}

/**
 * BAKE (flatten): store the frozen evaluated outline as the shape's new base
 * geometry AND clear the shape's effect stack — the "apply permanently"
 * operation (the app computes `polys` via evaluateVectorShape first).
 */
export interface VectorFxOperationBakeOutline {
  type: "BakeOutline";
  shapeId: string;
  polys: VectorPoly[];
}

/** Remove the baked outline only (back to the parametric base shape). */
export interface VectorFxOperationClearBaked {
  type: "ClearBaked";
  shapeId: string;
}

export type VectorFxOperation =
  | VectorFxOperationAddEffect
  | VectorFxOperationRemoveEffect
  | VectorFxOperationReorderEffect
  | VectorFxOperationSetEffectParams
  | VectorFxOperationSetEffectEnabled
  | VectorFxOperationSetEffectExpanded
  | VectorFxOperationRemoveShapeEffects
  | VectorFxOperationBakeOutline
  | VectorFxOperationClearBaked;

// ─── Outcomes ────────────────────────────────────────────────────────────────

export interface VectorFxOutcome {
  /** Name for history entries, e.g. "vectorfx.AddEffect". */
  name: string;
  /** Human label for toast/feedback. */
  label: string;
}

// ─── Entry point ─────────────────────────────────────────────────────────────

/**
 * Apply an operation to `state`.
 * On success returns a VectorFxOutcome and commits the change; on failure
 * returns a VectorFxError and leaves `state` untouched (all mutation
 * happened on a candidate clone).
 */
export function applyVectorFxOperation(
  state: VectorEffectsState,
  op: VectorFxOperation,
): { ok: true; outcome: VectorFxOutcome } | { ok: false; error: VectorFxError } {
  const candidate = cloneVectorEffectsState(state);
  let name = "";
  let label = "";

  switch (op.type) {
    case "AddEffect": {
      if (!isVectorEffectKind(op.effect.kind)) {
        return { ok: false, error: { kind: "InvalidParams", reason: `unknown effect kind "${String(op.effect.kind)}"` } };
      }
      const stack = candidate.byShape[op.shapeId] ?? (candidate.byShape[op.shapeId] = []);
      if (stack.some((e) => e.id === op.effect.id)) {
        return { ok: false, error: { kind: "DuplicateId", id: op.effect.id } };
      }
      if (stack.length >= MAX_VECTOR_EFFECTS_PER_SHAPE) {
        return {
          ok: false,
          error: { kind: "Structural", reason: `more than ${MAX_VECTOR_EFFECTS_PER_SHAPE} effects on one shape` },
        };
      }
      stack.push(structuredClone(op.effect));
      name = "vectorfx.AddEffect";
      label = `add ${VECTOR_EFFECT_LABELS[op.effect.kind]} effect to "${op.shapeId}"`;
      break;
    }

    case "RemoveEffect": {
      const stack = candidate.byShape[op.shapeId];
      const at = stack?.findIndex((e) => e.id === op.effectId) ?? -1;
      if (stack == null || at < 0) return { ok: false, error: { kind: "UnknownEffect", id: op.effectId } };
      const [removed] = stack.splice(at, 1);
      if (stack.length === 0) delete candidate.byShape[op.shapeId];
      name = "vectorfx.RemoveEffect";
      label = `remove ${VECTOR_EFFECT_LABELS[removed.kind]} effect "${removed.id}"`;
      break;
    }

    case "ReorderEffect": {
      const stack = candidate.byShape[op.shapeId];
      const from = stack?.findIndex((e) => e.id === op.effectId) ?? -1;
      if (stack == null || from < 0) return { ok: false, error: { kind: "UnknownEffect", id: op.effectId } };
      const to = Math.min(stack.length - 1, Math.max(0, Math.round(op.toIndex)));
      if (to !== from) {
        const [moved] = stack.splice(from, 1);
        stack.splice(to, 0, moved);
      }
      name = "vectorfx.ReorderEffect";
      label = `reorder effects on "${op.shapeId}"`;
      break;
    }

    case "SetEffectParams": {
      const effect = candidate.byShape[op.shapeId]?.find((e) => e.id === op.effectId);
      if (!effect) return { ok: false, error: { kind: "UnknownEffect", id: op.effectId } };
      for (const value of Object.values(op.params)) {
        if (value != null && !Number.isFinite(value)) {
          return { ok: false, error: { kind: "InvalidParams", reason: "params must be finite numbers" } };
        }
      }
      if (effect.kind === "array") {
        const p = op.params;
        if (p.count != null) {
          effect.count = Math.min(VECTOR_ARRAY_COUNT_MAX, Math.max(VECTOR_ARRAY_COUNT_MIN, Math.round(p.count)));
        }
        if (p.offsetX != null) effect.offsetX = p.offsetX;
        if (p.offsetY != null) effect.offsetY = p.offsetY;
        if (p.rotationStep != null) effect.rotationStep = p.rotationStep;
        if (p.scaleStep != null) effect.scaleStep = p.scaleStep;
      } else if (effect.kind === "fisheye") {
        const p = op.params;
        if (p.centerX != null) effect.centerX = p.centerX;
        if (p.centerY != null) effect.centerY = p.centerY;
        if (p.radius != null) effect.radius = Math.max(VECTOR_FISHEYE_RADIUS_MIN, p.radius);
        if (p.strength != null) {
          effect.strength = Math.min(VECTOR_FISHEYE_STRENGTH_MAX, Math.max(VECTOR_FISHEYE_STRENGTH_MIN, p.strength));
        }
      }
      name = "vectorfx.SetEffectParams";
      label = `edit ${VECTOR_EFFECT_LABELS[effect.kind]} effect "${effect.id}"`;
      break;
    }

    case "SetEffectEnabled": {
      const effect = candidate.byShape[op.shapeId]?.find((e) => e.id === op.effectId);
      if (!effect) return { ok: false, error: { kind: "UnknownEffect", id: op.effectId } };
      effect.enabled = op.enabled;
      name = "vectorfx.SetEffectEnabled";
      label = `${op.enabled ? "enable" : "disable"} ${VECTOR_EFFECT_LABELS[effect.kind]} effect "${effect.id}"`;
      break;
    }

    case "SetEffectExpanded": {
      const effect = candidate.byShape[op.shapeId]?.find((e) => e.id === op.effectId);
      if (!effect) return { ok: false, error: { kind: "UnknownEffect", id: op.effectId } };
      effect.expanded = op.expanded;
      name = "vectorfx.SetEffectExpanded";
      label = `${op.expanded ? "expand" : "collapse"} effect card "${effect.id}"`;
      break;
    }

    case "RemoveShapeEffects": {
      const removed = candidate.byShape[op.shapeId]?.length ?? 0;
      delete candidate.byShape[op.shapeId];
      delete candidate.baked[op.shapeId];
      name = "vectorfx.RemoveShapeEffects";
      label =
        removed > 0
          ? `remove ${removed} effect${removed === 1 ? "" : "s"} from "${op.shapeId}"`
          : `clear effects of "${op.shapeId}"`;
      break;
    }

    case "BakeOutline": {
      const issue = bakedOutlineIssue(op.polys);
      if (issue) return { ok: false, error: { kind: "Structural", reason: issue } };
      const total = op.polys.reduce((sum, poly) => sum + poly.points.length, 0);
      candidate.baked[op.shapeId] = structuredClone(op.polys);
      delete candidate.byShape[op.shapeId];
      name = "vectorfx.BakeOutline";
      label = `bake outline of "${op.shapeId}" (${op.polys.length} poly${op.polys.length === 1 ? "" : "s"}, ${total} points)`;
      break;
    }

    case "ClearBaked": {
      delete candidate.baked[op.shapeId];
      name = "vectorfx.ClearBaked";
      label = `clear baked outline of "${op.shapeId}"`;
      break;
    }
  }

  // normalize then validate (the canonical pipeline)
  normalizeVectorEffects(candidate);
  const verr = validateVectorEffects(candidate);
  if (verr) {
    return { ok: false, error: verr };
  }

  // commit: swap the candidate's fields into the live state
  state.byShape = candidate.byShape;
  state.baked = candidate.baked;
  state.nextId = candidate.nextId;

  return { ok: true, outcome: { name, label } };
}

/** The BakeOutline input contract: non-empty, real polys, within budget. */
function bakedOutlineIssue(polys: VectorPoly[]): string | null {
  if (!Array.isArray(polys) || polys.length === 0) return "the baked outline is empty";
  let total = 0;
  for (const poly of polys) {
    if (poly == null || !Array.isArray(poly.points) || poly.points.length < 3) {
      return "a baked poly needs at least 3 points";
    }
    for (const p of poly.points) {
      if (p == null || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
        return "a baked poly has non-finite coordinates";
      }
    }
    total += poly.points.length;
    if (total > MAX_BAKED_POINTS) {
      return `the baked outline exceeds ${MAX_BAKED_POINTS} points`;
    }
  }
  return null;
}
