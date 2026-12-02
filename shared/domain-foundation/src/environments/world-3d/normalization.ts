/**
 * World-3D Domain Foundation — Normalization
 * ============================================
 *
 * The deterministic in-place repair pass of the clone → mutate → normalize →
 * validate → commit pipeline. UNLIKE the ordered layer tree there is NO
 * layout flattening here — the scene-tree relation is unordered, array order
 * is storage noise, and reparenting only ever rewrote one parentId field.
 *
 * Repairs performed:
 *   - relation repair (normalizeSceneTree): self-parents / unknown parents /
 *     cycles detach to root;
 *   - ids missing from the selection / activeId are dropped;
 *   - nextId is advanced past every "so{n}" id found (counter monotonicity);
 *   - non-finite transform/size numbers → the identity defaults; negative
 *     scale components → absolute value (mirrored geometry keeps its box);
 *   - invalid colors → the default color;
 *   - NaN camera fields → the defaults; elevation/distance/fov clamped into
 *     the documented ranges; azimuth wrapped into (-180, 180].
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { normalizeSceneTree } from "../../relations/scene-tree";
import { defaultCamera3d, DEFAULT_CAMERA_FOV, defaultSceneColor, findSceneObject, identityTransform } from "./model";
import {
  ARRAY_COUNT_MAX,
  ARRAY_COUNT_MIN,
  CAMERA_LIMITS,
  type Camera3dState,
  type SceneModifier,
  type World3dState,
} from "./types";

/** Repair `state` in place (deterministic; see the module header). */
export function normalizeWorld3d(state: World3dState): void {
  normalizeSceneTree(state.objects);

  // selection / active keep only live ids (active prefers a selected node)
  const live = new Set(state.objects.map((o) => o.id));
  state.selectedIds = state.selectedIds.filter((id) => live.has(id));
  if (state.activeId != null && !state.selectedIds.includes(state.activeId)) {
    state.activeId = state.selectedIds.length > 0 ? state.selectedIds[0] : null;
  }
  if (state.selectedIds.length === 0) state.activeId = null;

  // counter monotonicity: past every "so{n}"
  for (const object of state.objects) {
    const n = Number(/^so(\d+)$/.exec(object.id)?.[1] ?? NaN);
    if (Number.isFinite(n) && n > state.nextId) state.nextId = n;
  }

  // numeric + color repair
  for (const object of state.objects) {
    const t = object.transform;
    const fix = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);
    t.position = { x: fix(t.position.x, 0), y: fix(t.position.y, 0), z: fix(t.position.z, 0) };
    t.rotation = { x: fix(t.rotation.x, 0), y: fix(t.rotation.y, 0), z: fix(t.rotation.z, 0) };
    t.scale = {
      x: Math.abs(fix(t.scale.x, 1)) || 1,
      y: Math.abs(fix(t.scale.y, 1)) || 1,
      z: Math.abs(fix(t.scale.z, 1)) || 1,
    };
    object.size = {
      x: Math.abs(fix(object.size.x, 1)) || 0.01,
      y: Math.abs(fix(object.size.y, 1)) || 0.01,
      z: Math.abs(fix(object.size.z, 1)) || 0.01,
    };
    if (object.kind === "camera") {
      // a camera's size.x is the vertical FOV in DEGREES (y/z unused) — clamp
      // into the same range as the turntable's fov, keep y/z at 0
      object.size = {
        x: Math.min(
          CAMERA_LIMITS.maxFov,
          Math.max(CAMERA_LIMITS.minFov, fix(object.size.x, DEFAULT_CAMERA_FOV)),
        ),
        y: 0,
        z: 0,
      };
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(object.color)) object.color = defaultSceneColor();
    object.modifiers = normalizeModifiers(object.modifiers, state);
  }

  // camera repair + clamps
  state.view = normalizeCamera3d(state.view);
  // view-mode self-heal: a view.cameraId that no longer references a LIVE
  // camera object (deleted, or a document from a future version) falls back
  // to the turntable viewport — the preserved turntable fields take over
  if (
    state.view.cameraId != null &&
    !state.objects.some((o) => o.id === state.view.cameraId && o.kind === "camera")
  ) {
    state.view.cameraId = null;
  }
}

/**
 * Deterministic modifier-stack repair: unknown modifier types DROP (a
 * document from a future version degrades gracefully), ids stay unique
 * (duplicates are re-issued), counts clamp into range, non-finite offsets
 * repair to the defaults, and the "sm{n}" counter advances past every id
 * kept.
 */
function normalizeModifiers(modifiers: SceneModifier[] | undefined, state: World3dState): SceneModifier[] {
  if (!Array.isArray(modifiers)) return [];
  const kept: SceneModifier[] = [];
  const seen = new Set<string>();
  for (const raw of modifiers) {
    if (raw == null || typeof raw !== "object") continue;
    if (raw.type !== "array") continue; // unknown kinds degrade away
    let id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : `sm${++state.nextModifierId}`;
    while (seen.has(id) || /^sm\d+$/.test(id) === false) {
      // malformed / colliding id — re-issue
      state.nextModifierId += 1;
      id = `sm${state.nextModifierId}`;
    }
    seen.add(id);
    const n = Number(/^sm(\d+)$/.exec(id)?.[1] ?? NaN);
    if (Number.isFinite(n) && n > state.nextModifierId) state.nextModifierId = n;
    const fix = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);
    kept.push({
      id,
      type: "array",
      enabled: raw.enabled !== false,
      expanded: raw.expanded !== false,
      count: Math.min(ARRAY_COUNT_MAX, Math.max(ARRAY_COUNT_MIN, Math.round(fix(raw.count, 3)))),
      offset: {
        x: fix(raw.offset?.x, 0),
        y: fix(raw.offset?.y, 0),
        z: fix(raw.offset?.z, 0),
      },
    });
  }
  return kept;
}

/** Repair + clamp a camera value into the documented ranges. */
export function normalizeCamera3d(camera: Camera3dState): Camera3dState {
  const fallback = defaultCamera3d();
  const fix = (v: number, fb: number): number => (Number.isFinite(v) ? v : fb);
  const elevation = Math.min(
    CAMERA_LIMITS.maxElevation,
    Math.max(-CAMERA_LIMITS.maxElevation, fix(camera.elevation, fallback.elevation)),
  );
  let azimuth = fix(camera.azimuth, fallback.azimuth) % 360;
  if (azimuth <= -180) azimuth += 360;
  if (azimuth > 180) azimuth -= 360;
  // view roll wraps to (−180, 180] (non-finite repairs to 0 — no roll)
  let roll = fix(camera.roll, 0) % 360;
  if (roll <= -180) roll += 360;
  if (roll > 180) roll -= 360;
  const distance = Math.min(
    CAMERA_LIMITS.maxDistance,
    Math.max(CAMERA_LIMITS.minDistance, fix(camera.distance, fallback.distance)),
  );
  const fov = Math.min(
    CAMERA_LIMITS.maxFov,
    Math.max(CAMERA_LIMITS.minFov, fix(camera.fov, fallback.fov)),
  );
  return {
    target: {
      x: fix(camera.target.x, 0),
      y: fix(camera.target.y, 0),
      z: fix(camera.target.z, 0),
    },
    azimuth,
    elevation,
    distance,
    roll,
    fov,
    ortho: camera.ortho === true,
    // the view-mode pointer passes through (non-strings repair to null;
    // normalizeWorld3d clears ids that dangle — see the caller)
    cameraId: typeof camera.cameraId === "string" && camera.cameraId.length > 0
      ? camera.cameraId
      : null,
  };
}

/** Hook re-exported for the document codec (parse adopts through it). */
export function repairedWorld3d(state: World3dState): World3dState {
  normalizeWorld3d(state);
  // keep a well-formed active object after repairs
  if (state.activeId != null && findSceneObject(state, state.activeId) == null) {
    state.activeId = null;
  }
  return state;
}
