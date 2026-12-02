/**
 * World-3D Domain Foundation — Type Model
 * ========================================
 *
 * Headless 3D WORLD state model (the "world-3d" environment): scene objects
 * parented through the UNORDERED scene-tree relation (`relations/scene-tree.ts`
 * — a parent is a transform/ownership relation only, sibling order carries no
 * meaning, unlike the layers editor's ordered stack), the per-viewport
 * CAMERA state, and the 3D-related calculations the environment owns
 * (`math3d.ts`: vectors, Euler-XYZ rotation matrices, TRS composition, world
 * matrices, world-space AABBs, ray intersections).
 *
 * AXIS CONVENTION (Blender-parity, deliberately): Z is WORLD UP; the ground
 * grid plane is XY. The viewport component renders this convention 1:1
 * (three.js with camera.up = +Z and a ground-plane grid on XY, red X axis,
 * green Y axis — matching Blender's 3D viewport floor).
 *
 * Conventions (matching the sibling environments):
 *   - Stable, opaque identity: counter-issued "so{n}" ids, never renumbered
 *     on removal; the counter is part of the state.
 *   - The scene is ONE flat array with parentId links; because the relation
 *     is UNORDERED there is NO contiguity requirement and NO canonical
 *     layout — array order is storage noise (serialization + the outliner
 *     derive display order through the relation's sort keys).
 *   - Operations are value-type discriminated unions applied through
 *     applyWorld3dOperation (clone → mutate → normalize → validate → commit).
 *   - Outcomes carry the full previous state for undo.
 *   - NO DOM, no WebGL, no three.js here — the foundation is pure math +
 *     state; the reusable viewport component does the rendering.
 *
 * FOUNDATION SCOPE (deliberate — docs/01 §2 "important distinction"): the
 * structural + geometric essentials of a 3D scene — objects (kind, transform,
 * size, base color, visibility), unordered parenting, selection, and the
 * camera/navigation state. Materials beyond a base color, lights, cameras as
 * objects, animation, modifiers … belong to an application's own domain
 * engine keyed by object id.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

/** A 3D vector / point / direction (plain value; math in `math3d.ts`). */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Transform of a scene object: translation + XYZ Euler (degrees) + scale. */
export interface Transform3 {
  position: Vec3;
  /** XYZ Euler angles in DEGREES. Composition order matches three.js Euler
   *  "XYZ" (R = Rx · Ry · Rz applied to column vectors) so the domain math
   *  and the rendered hierarchy agree — see math3d.ts. */
  rotation: Vec3;
  scale: Vec3;
}

/** Object kinds the foundation models geometrically (kind → local AABB in
 *  `math3d.ts`; the viewport maps them to three.js geometries 1:1). */
export type SceneObjectKind =
  | "empty" // transform-only node (Blender "Empty") — renders as axis cross
  | "camera" // a CAMERA object — renders as a line frustum pyramid; the
  //             viewport can render FROM it (view.cameraId). size.x = the
  //             vertical FOV in degrees (the empty-size precedent).
  | "cube"
  | "sphere"
  | "cylinder"
  | "cone"
  | "torus"
  | "plane";

export const SCENE_OBJECT_KINDS: readonly SceneObjectKind[] = [
  "empty",
  "camera",
  "cube",
  "sphere",
  "cylinder",
  "cone",
  "torus",
  "plane",
];

/** Human labels for the kind (commands, outliner). */
export const SCENE_KIND_LABELS: Record<SceneObjectKind, string> = {
  empty: "Empty",
  camera: "Camera",
  cube: "Cube",
  sphere: "Sphere",
  cylinder: "Cylinder",
  cone: "Cone",
  torus: "Torus",
  plane: "Plane",
};

// ─── Modifier stack (the effects system on 3D objects) ───────────────────────

/**
 * Modifier kinds the 3D foundation models. A modifier is a NON-DESTRUCTIVE
 * effect on an object (the Blender-modifier / Inkscape-path-effect model):
 * it lives in an ORDERED stack on the object (stack order affects the
 * result), it can be toggled off, reordered, removed, or APPLIED (flattened
 * into permanent scene state), and it never changes the authored base
 * transform until applied.
 */
export type SceneModifierKind = "array";

export const SCENE_MODIFIER_KINDS: readonly SceneModifierKind[] = ["array"];

/** Human labels for the modifier kinds (commands, stack panel). */
export const SCENE_MODIFIER_LABELS: Record<SceneModifierKind, string> = {
  array: "Array",
};

/**
 * The ARRAY modifier: duplicates the evaluated input `count` times, spacing
 * consecutive instances by `offset` in the INPUT's local frame (Blender's
 * constant-offset array). Stacked arrays multiply (array of array = grid).
 */
export interface SceneArrayModifier {
  id: string;
  type: "array";
  /** Effect enabled? Disabled modifiers stay in the stack but contribute
   *  nothing to the evaluated result (the "closed" modifier). */
  enabled: boolean;
  /** Stack-panel collapse state (UI affordance, persisted with the object). */
  expanded: boolean;
  /** Total instances per input (including the input itself): 1..MAX_ARRAY_COUNT. */
  count: number;
  /** Spacing between consecutive instances, in the input's LOCAL frame. */
  offset: Vec3;
}

/** Any modifier of the (extensible) 3D modifier union. */
export type SceneModifier = SceneArrayModifier;

/** Type guard: any value shaped like a SceneModifier of known type. */
export function isSceneModifier(value: unknown): value is SceneModifier {
  if (typeof value !== "object" || value == null) return false;
  const v = value as { type?: unknown };
  return v.type === "array";
}

/** Default ARRAY-modifier params (Blender's fresh array: 3 copies, 1 unit X). */
export function defaultArrayModifierParams(): { count: number; offset: Vec3 } {
  return { count: 3, offset: { x: 2.2, y: 0, z: 0 } };
}

/** Array-count clamps (validation + normalization share them). */
export const ARRAY_COUNT_MIN = 1;
export const ARRAY_COUNT_MAX = 500;

/** Maximum modifiers per object (validation guard). */
export const MAX_MODIFIERS_PER_OBJECT = 16;

/** Maximum EVALUATED instances per object (stacked arrays multiply; the
 *  validation guard keeps the render budget finite). */
export const MAX_EVALUATED_INSTANCES = 2000;

/**
 * One node of the 3D scene. EVERY kind may carry children (unlike layer
 * trees where only groups nest) — a scene graph is a transform hierarchy.
 */
export interface SceneObject {
  /** Stable opaque id, e.g. "so3". */
  id: string;
  kind: SceneObjectKind;
  name: string;
  /** Owning object id, or null for a scene root. UNORDERED relation. */
  parentId: string | null;
  visible: boolean;
  /** Local transform relative to the parent. */
  transform: Transform3;
  /** Kind-specific base size (cube/plane: full extents; sphere/cylinder/
   *  cone/torus: diameter extents; empty: the axis-cross draw size; camera:
   *  size.x is the vertical FOV in DEGREES, y/z unused). */
  size: Vec3;
  /** Base surface color, normalized "#rrggbb". */
  color: string;
  /** Outliner collapse state (any kind with children may collapse). */
  expanded: boolean;
  /** The ORDERED modifier stack (stack order affects the evaluated result).
   *  Empty = a plain object. */
  modifiers: SceneModifier[];
}

/**
 * The 3D viewport camera/navigation state — a TURNTABLE orbit rig exactly
 * like the reference 3D application: an azimuth/elevation pair around an
 * orbit TARGET at a DISTANCE, with perspective/orthographic projection.
 * Stored in the document ([scene3d] view line) like the 2D board view.
 */
export interface Camera3dState {
  /** Orbit pivot (world space). */
  target: Vec3;
  /** Turntable azimuth in DEGREES around world +Z (0° places the camera on
   *  the +X side looking toward -X; 90° on the +Y side). */
  azimuth: number;
  /** Elevation in DEGREES above the XY ground plane (clamped to ±89.9° by
   *  validation — the turntable never crosses the poles). */
  elevation: number;
  /** Distance from the target (always > 0). */
  distance: number;
  /** Vertical field of view in DEGREES (perspective; the orthographic
   *  frustum derives from distance + fov so toggling keeps the framing). */
  fov: number;
  /** Orthographic projection when true (perspective otherwise). */
  ortho: boolean;
  /** VIEW ROLL in DEGREES around the view axis (the screen normal through
   *  the orbit target) — the view-cube compass ring's perpendicular
   *  rotation. Normalized to (−180, 180]; 0 = Z up on screen. */
  roll: number;
  /** VIEW MODE: null = the TURNTABLE viewport (the fields above drive it);
   *  a camera OBJECT id = render FROM that camera object's world transform
   *  (its local −Z is the look direction, local +Y up; its size.x is the
   *  vertical FOV). The turntable fields are PRESERVED while in camera
   *  mode, so toggling back restores the view exactly. Normalization
   *  clears ids that no longer reference a live camera object. */
  cameraId: string | null;
}

/** The whole world-3d domain state. */
export interface World3dState {
  /** Scene objects — storage order carries NO meaning (unordered relation). */
  objects: SceneObject[];
  /** Selection is domain state here (contextual commands consume it). */
  selectedIds: string[];
  /** The active (last-clicked) selected object, or null. */
  activeId: string | null;
  /** Monotonic id counter, part of state (never reset by removals). */
  nextId: number;
  /** Monotonic MODIFIER id counter ("sm{n}"), part of state. */
  nextModifierId: number;
  /** Persisted viewport camera (the 2D-board "view" analogue). */
  view: Camera3dState;
}

/** Maximum nesting depth (validation guard). */
export const MAX_SCENE_DEPTH = 24;

/** Maximum object name length (validation guard). */
export const MAX_SCENE_NAME_LENGTH = 200;

/** Camera clamps (validation guard). */
export const CAMERA_LIMITS = {
  minDistance: 0.05,
  maxDistance: 5000,
  minFov: 5,
  maxFov: 120,
  /** Turntable elevation clamp — the poles themselves are unreachable. */
  maxElevation: 89.9,
} as const;
