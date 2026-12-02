/**
 * World-3D Domain Foundation — Validation
 * ==========================================
 *
 * The steady-state gate of the clone → mutate → normalize → validate →
 * commit pipeline: a structurally VALID world (post-normalization) or the
 * first problem found. Pure; never mutates.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { maxSceneDepth, validateSceneTree } from "../../relations/scene-tree";
import { evaluatedInstanceCount } from "./modifiers";
import type { World3dError } from "./error";
import { isSceneObjectKind } from "./error";
import {
  ARRAY_COUNT_MAX,
  ARRAY_COUNT_MIN,
  CAMERA_LIMITS,
  MAX_EVALUATED_INSTANCES,
  MAX_MODIFIERS_PER_OBJECT,
  MAX_SCENE_DEPTH,
  MAX_SCENE_NAME_LENGTH,
  type World3dState,
} from "./types";

/**
 * First structural problem in `state`, or null when valid. Scan order
 * (deterministic): selection sanity → per-object checks in array order →
 * depth guard → relation validation (unknown parents / cycles — a fully
 * repaired state never trips these) → camera ranges.
 */
export function validateWorld3d(state: World3dState): World3dError | null {
  // selection / active reference live objects; active must be selected
  const live = new Set(state.objects.map((o) => o.id));
  for (const id of state.selectedIds) {
    if (!live.has(id)) return { kind: "UnknownObject", id };
  }
  if (state.selectedIds.length !== new Set(state.selectedIds).size) {
    return { kind: "Structural", reason: "duplicate selection ids" };
  }
  if (state.activeId != null && (!live.has(state.activeId) || !state.selectedIds.includes(state.activeId))) {
    return { kind: "Structural", reason: `active object "${state.activeId}" is not a selected live object` };
  }

  // per-object checks
  for (const object of state.objects) {
    if (!isSceneObjectKind(object.kind)) {
      return { kind: "InvalidKind", reason: String(object.kind) };
    }
    const name = object.name.trim();
    if (name.length === 0 || name.length > MAX_SCENE_NAME_LENGTH) {
      return { kind: "InvalidName", id: object.id };
    }
    for (const axis of ["x", "y", "z"] as const) {
      if (!Number.isFinite(object.transform.position[axis])) {
        return { kind: "InvalidTransform", id: object.id, reason: `position.${axis} is not finite` };
      }
      if (!Number.isFinite(object.transform.rotation[axis])) {
        return { kind: "InvalidTransform", id: object.id, reason: `rotation.${axis} is not finite` };
      }
      if (!Number.isFinite(object.transform.scale[axis]) || object.transform.scale[axis] <= 0) {
        return { kind: "InvalidTransform", id: object.id, reason: `scale.${axis} must be > 0` };
      }
    }
    if (object.kind === "camera") {
      // a camera's size.x is the vertical FOV in DEGREES (y/z unused) — the
      // same clamp range as the turntable fov (normalization clamps first)
      if (
        !Number.isFinite(object.size.x) ||
        object.size.x < CAMERA_LIMITS.minFov ||
        object.size.x > CAMERA_LIMITS.maxFov
      ) {
        return { kind: "InvalidSize", id: object.id, reason: "fov outside the allowed range" };
      }
    } else {
      for (const axis of ["x", "y", "z"] as const) {
        if (!Number.isFinite(object.size[axis]) || object.size[axis] <= 0) {
          return { kind: "InvalidSize", id: object.id, reason: `size.${axis} must be > 0` };
        }
      }
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(object.color)) {
      return { kind: "InvalidColor", id: object.id, value: object.color };
    }
    // modifier stack: shape, ordering budget, evaluated-instance explosion
    if (object.modifiers.length > MAX_MODIFIERS_PER_OBJECT) {
      return { kind: "Structural", reason: `more than ${MAX_MODIFIERS_PER_OBJECT} modifiers on "${object.id}"` };
    }
    const modIds = new Set<string>();
    for (const modifier of object.modifiers) {
      if (modifier.type !== "array") {
        return { kind: "Structural", reason: `unknown modifier type "${String((modifier as { type?: unknown }).type)}"` };
      }
      if (modIds.has(modifier.id)) {
        return { kind: "DuplicateId", id: modifier.id };
      }
      modIds.add(modifier.id);
      if (!Number.isFinite(modifier.count) || modifier.count < ARRAY_COUNT_MIN || modifier.count > ARRAY_COUNT_MAX) {
        return { kind: "Structural", reason: `array count outside ${ARRAY_COUNT_MIN}..${ARRAY_COUNT_MAX} on "${object.id}"` };
      }
      for (const axis of ["x", "y", "z"] as const) {
        if (!Number.isFinite(modifier.offset[axis])) {
          return { kind: "Structural", reason: `array offset.${axis} not finite on "${object.id}"` };
        }
      }
    }
    if (evaluatedInstanceCount(object.modifiers) > MAX_EVALUATED_INSTANCES) {
      return { kind: "Structural", reason: `modifier stack on "${object.id}" evaluates to more than ${MAX_EVALUATED_INSTANCES} instances` };
    }
  }

  // depth guard
  if (maxSceneDepth(state.objects) > MAX_SCENE_DEPTH) {
    return { kind: "Structural", reason: `nesting deeper than ${MAX_SCENE_DEPTH} levels` };
  }

  // relation validation (self-parents / unknown parents / cycles)
  const issue = validateSceneTree(state.objects);
  if (issue) {
    return { kind: "Structural", reason: `${issue.kind} at "${issue.nodeId}"` };
  }

  // camera ranges (mirrors normalizeCamera3d's clamps)
  const view = state.view;
  if (!Number.isFinite(view.roll)) {
    return { kind: "InvalidCamera", reason: "roll is not finite" };
  }
  if (Math.abs(view.elevation) > CAMERA_LIMITS.maxElevation) {
    return { kind: "InvalidCamera", reason: "elevation outside the turntable clamp" };
  }
  if (view.distance < CAMERA_LIMITS.minDistance || view.distance > CAMERA_LIMITS.maxDistance) {
    return { kind: "InvalidCamera", reason: "distance outside the allowed range" };
  }
  if (view.fov < CAMERA_LIMITS.minFov || view.fov > CAMERA_LIMITS.maxFov) {
    return { kind: "InvalidCamera", reason: "fov outside the allowed range" };
  }
  for (const axis of ["x", "y", "z"] as const) {
    if (!Number.isFinite(view.target[axis])) {
      return { kind: "InvalidCamera", reason: `target.${axis} is not finite` };
    }
  }
  // view mode: a non-null cameraId must reference a LIVE camera object (a
  // fully repaired state never trips this — normalization self-heals)
  if (
    view.cameraId != null &&
    !state.objects.some((o) => o.id === view.cameraId && o.kind === "camera")
  ) {
    return { kind: "InvalidCamera", reason: "cameraId does not reference a live camera" };
  }

  return null;
}
