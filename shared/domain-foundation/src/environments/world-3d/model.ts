/**
 * World-3D Domain Foundation — Model
 * ====================================
 *
 * Factories, lookup, and clone helpers for the headless world-3d state,
 * following the same conventions as the layer-tree / board environments:
 *   - Ids are counter-issued ("so{n}") and never renumbered on removal.
 *   - The counter is part of the state (normalization keeps it past any
 *     "so{n}" id found in objects).
 *   - Factories create values; only operations mutate state.
 *
 * Tree walks delegate to the foundation's UNORDERED scene-tree relation
 * (`relations/scene-tree.ts`) — display order derives from sort keys
 * (name, then id), never from array position.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  byNameThenId,
  orderedSceneChildrenOf,
  orderedSceneRootsOf,
  sceneChildrenOf,
  sceneDescendantsOf,
} from "../../relations/scene-tree";
import type {
  Camera3dState,
  SceneArrayModifier,
  SceneObject,
  SceneObjectKind,
  Transform3,
  Vec3,
  World3dState,
} from "./types";
import { defaultArrayModifierParams } from "./types";

/** A fresh empty 3D world: no objects, no selection, the default turntable. */
export function createWorld3dState(): World3dState {
  return {
    objects: [],
    selectedIds: [],
    activeId: null,
    nextId: 0,
    nextModifierId: 0,
    view: defaultCamera3d(),
  };
}

/** The default turntable rig (Blender-like "User Perspective" start view). */
export function defaultCamera3d(): Camera3dState {
  return {
    target: { x: 0, y: 0, z: 0 },
    azimuth: 45,
    elevation: 30,
    distance: 14,
    fov: 50,
    ortho: false,
    roll: 0,
    cameraId: null,
  };
}

/** Issue the next object id ("so{n}") from the state counter. */
export function issueSceneObjectId(state: World3dState): string {
  state.nextId += 1;
  return `so${state.nextId}`;
}

/** Issue the next modifier id ("sm{n}") from the state counter. */
export function issueSceneModifierId(state: World3dState): string {
  state.nextModifierId += 1;
  return `sm${state.nextModifierId}`;
}

/** Identity transform at the origin. */
export function identityTransform(): Transform3 {
  return {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  };
}

/** The default vertical FOV of a fresh camera object in DEGREES (the
 *  reference application's default focal length equivalent). */
export const DEFAULT_CAMERA_FOV = 39.6;

/** Default per-kind base size + base color for freshly created objects. */
export function defaultKindSize(kind: SceneObjectKind): Vec3 {
  switch (kind) {
    case "camera":
      // size.x = the vertical FOV in degrees; y/z are unused (kept at 0 —
      // normalization + validation treat the camera kind specially)
      return { x: DEFAULT_CAMERA_FOV, y: 0, z: 0 };
    case "cube":
      return { x: 2, y: 2, z: 2 };
    case "sphere":
      return { x: 2, y: 2, z: 2 };
    case "cylinder":
      return { x: 2, y: 2, z: 2 };
    case "cone":
      return { x: 2, y: 2, z: 2 };
    case "torus":
      return { x: 2, y: 2, z: 0.8 };
    case "plane":
      return { x: 4, y: 4, z: 0 };
    case "empty":
      return { x: 1, y: 1, z: 1 };
  }
}

/** The default creation color (a neutral light gray, like the reference
 *  application's default object material). */
export function defaultSceneColor(): string {
  return "#b8bcc4";
}

/** Build a scene object value (not attached — commit via the AddObject operation). */
export function createSceneObject(
  id: string,
  kind: SceneObjectKind,
  name: string,
  parentId: string | null,
): SceneObject {
  return {
    id,
    kind,
    name,
    parentId,
    visible: true,
    transform: identityTransform(),
    size: defaultKindSize(kind),
    color: defaultSceneColor(),
    expanded: true,
    modifiers: [],
  };
}

/** Build a fresh ARRAY modifier value (enabled, expanded, default params). */
export function createSceneArrayModifier(id: string): SceneArrayModifier {
  const params = defaultArrayModifierParams();
  return {
    id,
    type: "array",
    enabled: true,
    expanded: true,
    count: params.count,
    offset: { ...params.offset },
  };
}

/** Unique name suggestion for a materialized array instance ("Cube.001",
 *  "Cube.002", … — the reference's baked-copy naming). */
export function suggestInstanceName(state: World3dState, baseName: string): string {
  const taken = new Set(state.objects.map((o) => o.name));
  let n = 1;
  while (n < 10000) {
    const candidate = `${baseName}.${String(n).padStart(3, "0")}`;
    if (!taken.has(candidate)) return candidate;
    n += 1;
  }
  return `${baseName}.${Date.now()}`;
}

/** Deep clone the whole world state (candidate snapshots / undo). */
export function cloneWorld3dState(state: World3dState): World3dState {
  return structuredClone(state);
}

/** Find an object by id. Returns null if not present. */
export function findSceneObject(state: World3dState, id: string): SceneObject | null {
  return state.objects.find((o) => o.id === id) ?? null;
}

/** Direct children of a parent (null = roots) in deterministic DISPLAY order
 *  (name, then id — the unordered relation derives order from sort keys). */
export function sceneChildrenInOrder(state: World3dState, parentId: string | null): SceneObject[] {
  return orderedSceneChildrenOf(state.objects, parentId, byNameThenId);
}

/** Scene roots in deterministic display order. */
export function sceneRootsInOrder(state: World3dState): SceneObject[] {
  return orderedSceneRootsOf(state.objects, byNameThenId);
}

/** All descendants of a node (pre-order over the sorted tree). */
export function sceneDescendantsInOrder(state: World3dState, id: string): SceneObject[] {
  return sceneDescendantsOf(state.objects, id, byNameThenId);
}

/** Raw (storage-order) children — internal/serialization use only. */
export function rawSceneChildrenOf(state: World3dState, parentId: string | null): SceneObject[] {
  return sceneChildrenOf(state.objects, parentId);
}

/** The currently selected objects, in storage order. */
export function selectedSceneObjects(state: World3dState): SceneObject[] {
  const sel = new Set(state.selectedIds);
  return state.objects.filter((o) => sel.has(o.id));
}

/** The active object, or null. */
export function activeSceneObject(state: World3dState): SceneObject | null {
  return state.activeId == null ? null : findSceneObject(state, state.activeId);
}

/**
 * The outliner's visible rows: depth-first walk honoring collapse state —
 * collapsed objects contribute only their own row (subtree hidden).
 */
export function visibleSceneRows(state: World3dState): Array<{ object: SceneObject; depth: number }> {
  const out: Array<{ object: SceneObject; depth: number }> = [];
  const walk = (parentId: string | null, depth: number): void => {
    for (const object of orderedSceneChildrenOf(state.objects, parentId, byNameThenId)) {
      out.push({ object, depth });
      if (object.expanded) walk(object.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** Unique name suggestion for a new object of `kind` ("Cube", "Cube 2", …). */
export function suggestSceneName(state: World3dState, kind: SceneObjectKind): string {
  const base = kind.charAt(0).toUpperCase() + kind.slice(1);
  const taken = new Set(state.objects.map((o) => o.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}
