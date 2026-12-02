/**
 * Vector-Graphics Domain Foundation — Type Model
 * =================================================
 *
 * Headless VECTOR EFFECTS state model (the "vector-graphics" environment):
 * the 2D counterpart of world-3d's modifier stack. Shapes are owned by the
 * application (the canvas-2d board, the node-graph viewport, …) — the
 * foundation only stores, per OPAQUE shape id, an ORDERED stack of
 * non-destructive effects (the Blender-modifier / Inkscape-path-effect
 * model: stack order composes, effects toggle off, reorder, remove, or get
 * BAKED into a frozen outline) plus the baked outlines themselves.
 *
 * Conventions (matching the sibling environments):
 *   - Stable, opaque identity: counter-issued "ve{n}" effect ids, never
 *     renumbered on removal; the counter is part of the state.
 *   - byShape keys are the APPLICATION's shape ids (opaque strings — the
 *     foundation never validates shape existence; a stack may outlive its
 *     shape, RemoveShapeEffects is the deletion cleanup).
 *   - Operations are value-type discriminated unions applied through
 *     applyVectorFxOperation (clone → mutate → normalize → validate →
 *     commit); on failure the state is left untouched.
 *   - All effect geometry lives in the shape's LOCAL space (origin = shape
 *     center, unrotated) — the app composes the board transform on top.
 *   - NO DOM, no canvas, no rendering here — the pure effect math lives in
 *     `evaluation.ts`, the reusable stack panel in reusable-ui.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

/** A 2D point (plain value; the effect math lives in `evaluation.ts`). */
export interface VecPt {
  x: number;
  y: number;
}

/**
 * A closed polygon in the shape's LOCAL space (origin = shape center,
 * unrotated). Point order is the outline's winding (CCW for the sampled
 * base shapes — see `sampleShapeOutline`); the last point implicitly
 * connects back to the first.
 */
export interface VectorPoly {
  points: VecPt[];
}

// ─── Effect kinds ────────────────────────────────────────────────────────────

/** Effect kinds the foundation models (extensible union). */
export type VectorEffectKind = "array" | "fisheye";

export const VECTOR_EFFECT_KINDS: readonly VectorEffectKind[] = ["array", "fisheye"];

/** Human labels for the effect kinds (commands, stack panel). */
export const VECTOR_EFFECT_LABELS: Record<VectorEffectKind, string> = {
  array: "Array",
  fisheye: "Fisheye",
};

/**
 * The ARRAY effect (Blender's array modifier, 2D): duplicates the evaluated
 * input `count` times. Instance i (i = 0..count−1) is the input with every
 * point rotated by `rotationStep · i` degrees around the local origin,
 * scaled by `1 + scaleStep · i` around the local origin, then translated by
 * `(offsetX · i, offsetY · i)`. Stacked arrays multiply (array of array =
 * grid); stack order composes.
 */
export interface VectorArrayEffect {
  id: string;
  kind: "array";
  /** Effect enabled? Disabled effects stay in the stack but contribute
   *  nothing to the evaluated outline (the "closed" effect). */
  enabled: boolean;
  /** Stack-panel collapse state (UI affordance, persisted with the effect). */
  expanded: boolean;
  /** Total instances per input (including the input itself): 1..VECTOR_ARRAY_COUNT_MAX. */
  count: number;
  /** Per-instance translation step, local units. */
  offsetX: number;
  offsetY: number;
  /** Per-instance rotation step, DEGREES around the local origin. */
  rotationStep: number;
  /** Per-instance scale step around the local origin (1 + scaleStep·i ≥ 0.05
   *  for every instance — normalization clamps the floor). */
  scaleStep: number;
}

/**
 * The FISHEYE effect: a spherical bulge/pinch of the outline around a local
 * center. `strength` ∈ −1..1 — positive BULGES (interior points push
 * outward, like a dome), negative PINCHES (interior points pull inward);
 * `radius` > 0 bounds the effect (points at or beyond the radius are
 * untouched). All parameters in local units (see `applyFisheyeToPoly` for
 * the exact mapping).
 */
export interface VectorFisheyeEffect {
  id: string;
  kind: "fisheye";
  enabled: boolean;
  expanded: boolean;
  /** Bulge center in local space. */
  centerX: number;
  centerY: number;
  /** Effect radius in local units (≥ VECTOR_FISHEYE_RADIUS_MIN). */
  radius: number;
  /** −1..1: > 0 bulge, < 0 pinch, ≈ 0 identity. */
  strength: number;
}

/** Any effect of the (extensible) vector effect union. */
export type VectorEffect = VectorArrayEffect | VectorFisheyeEffect;

/** Base shape kinds the sampler models (matches the board's shape kinds). */
export type VectorShapeType = "rect" | "circle" | "triangle";

// ─── State ───────────────────────────────────────────────────────────────────

/**
 * The whole vector-effects domain state. Maps are keyed by the application's
 * OPAQUE shape ids — the foundation never validates shape existence.
 */
export interface VectorEffectsState {
  /** The ORDERED effect stack per shape id (index 0 = first evaluated).
   *  A shape with no entry has an empty stack. */
  byShape: Record<string, VectorEffect[]>;
  /** FROZEN evaluated outlines per shape id (the BakeOutline result — the
   *  flattened effect geometry that REPLACES the parametric base shape and
   *  wins over any re-added stack until cleared). */
  baked: Record<string, VectorPoly[]>;
  /** Monotonic effect-id counter ("ve{n}"), part of state (never reset). */
  nextId: number;
}

// ─── Ranges + budgets (validation + normalization share them) ────────────────

/** Array-count clamps. */
export const VECTOR_ARRAY_COUNT_MIN = 1;
export const VECTOR_ARRAY_COUNT_MAX = 64;

/** Fisheye strength clamp (−1 = full pinch, +1 = full bulge). */
export const VECTOR_FISHEYE_STRENGTH_MIN = -1;
export const VECTOR_FISHEYE_STRENGTH_MAX = 1;

/** Fisheye radius floor (a zero-radius bulge is meaningless). */
export const VECTOR_FISHEYE_RADIUS_MIN = 1;

/** Maximum effects per shape stack (validation guard). */
export const MAX_VECTOR_EFFECTS_PER_SHAPE = 16;

/** Maximum EVALUATED instances per shape (stacked arrays multiply; the
 *  validation guard keeps the render budget finite). */
export const MAX_VECTOR_INSTANCES = 512;

/** Maximum total points of one baked outline (the BakeOutline guard). */
export const MAX_BAKED_POINTS = 4096;

/** The smallest allowed per-instance scale (the 1 + scaleStep·(count−1) floor). */
export const MIN_INSTANCE_SCALE = 0.05;

// ─── Fresh-effect defaults ───────────────────────────────────────────────────

/** Default ARRAY params (a fresh 4-copy row, 120 units apart — the panel's
 *  "add array" starting point). */
export function defaultVectorArrayParams(): {
  count: number;
  offsetX: number;
  offsetY: number;
  rotationStep: number;
  scaleStep: number;
} {
  return { count: 4, offsetX: 120, offsetY: 0, rotationStep: 0, scaleStep: 0 };
}

/** Default FISHEYE params (a centered, moderate bulge). */
export function defaultVectorFisheyeParams(): {
  centerX: number;
  centerY: number;
  radius: number;
  strength: number;
} {
  return { centerX: 0, centerY: 0, radius: 160, strength: 0.65 };
}
