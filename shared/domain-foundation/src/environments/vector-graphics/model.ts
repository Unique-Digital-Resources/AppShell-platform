/**
 * Vector-Graphics Domain Foundation — Model
 * ===========================================
 *
 * Factories, lookup, and clone helpers for the headless vector-effects
 * state, following the same conventions as the sibling environments:
 *   - Effect ids are counter-issued ("ve{n}") and never renumbered.
 *   - The counter is part of the state (normalization keeps it past any
 *     "ve{n}" id kept in the stacks).
 *   - Factories create values; only operations mutate state.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type {
  VectorArrayEffect,
  VectorEffect,
  VectorEffectKind,
  VectorEffectsState,
  VectorFisheyeEffect,
} from "./types";
import { defaultVectorArrayParams, defaultVectorFisheyeParams } from "./types";

/** A fresh empty effects state: no stacks, no baked outlines, counter at 0. */
export function createVectorEffectsState(): VectorEffectsState {
  return { byShape: {}, baked: {}, nextId: 0 };
}

/** Issue the next effect id ("ve{n}") from the state counter. */
export function issueVectorEffectId(state: VectorEffectsState): string {
  state.nextId += 1;
  return `ve${state.nextId}`;
}

/** Build a fresh effect value of `kind` (enabled, expanded, default params). */
export function createVectorEffect(kind: VectorEffectKind, id: string): VectorEffect {
  if (kind === "array") {
    const params = defaultVectorArrayParams();
    const effect: VectorArrayEffect = {
      id,
      kind: "array",
      enabled: true,
      expanded: true,
      count: params.count,
      offsetX: params.offsetX,
      offsetY: params.offsetY,
      rotationStep: params.rotationStep,
      scaleStep: params.scaleStep,
    };
    return effect;
  }
  const params = defaultVectorFisheyeParams();
  const effect: VectorFisheyeEffect = {
    id,
    kind: "fisheye",
    enabled: true,
    expanded: true,
    centerX: params.centerX,
    centerY: params.centerY,
    radius: params.radius,
    strength: params.strength,
  };
  return effect;
}

/** Deep clone the whole state (candidate snapshots / undo). */
export function cloneVectorEffectsState(state: VectorEffectsState): VectorEffectsState {
  return structuredClone(state);
}

/** Find an effect by shape id + effect id. Returns null if not present. */
export function findVectorEffect(
  state: VectorEffectsState,
  shapeId: string,
  effectId: string,
): VectorEffect | null {
  return state.byShape[shapeId]?.find((e) => e.id === effectId) ?? null;
}

/**
 * The effect stack of one shape — the LIVE mutable array (internal use: the
 * operations pipeline works on a cloned state), or [] when the shape has no
 * stack. Callers must NOT mutate the returned array through this accessor
 * outside the operations pipeline.
 */
export function effectsOf(state: VectorEffectsState, shapeId: string): VectorEffect[] {
  return state.byShape[shapeId] ?? [];
}
