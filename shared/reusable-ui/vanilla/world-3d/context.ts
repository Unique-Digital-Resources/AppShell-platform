/**
 * Reusable UI (vanilla) — World-3D View Contexts
 * ================================================
 *
 * The UI Integration Contracts for the world-3d reusable components — the
 * three.js 3D VIEWPORT and the SCENE TREE outliner. The application's UI
 * Manager / composition implements them; the components only consume them
 * (they never reach into the domain engine, the application, or the layout —
 * dependency inversion, exactly like the board / track-editor contracts).
 *
 * Both components stay in sync through the APPLICATION's world-3d state
 * (one source of truth); they never talk to each other.
 *
 * Architecture position: shared/reusable-ui/vanilla/world-3d (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14.3, §18.
 */

import type {
  Camera3dState,
  SceneObject,
  TagSpace,
  Transform3,
  World3dState,
} from "@shared/domain-foundation";

/** Live view actions exposed by a mounted 3D viewport (command surface —
 *  e.g. "view front" / "frame selection" commands route through these when
 *  a viewport is on screen; null-safe when no viewport is mounted). */
export interface Viewport3dActions {
  /** Fly the turntable to an axis/preset view (animated). */
  viewPreset(preset: "front" | "back" | "right" | "left" | "top" | "bottom" | "user"): void;
  /** Toggle perspective ⇄ orthographic (framing preserved). */
  toggleProjection(): void;
  /** Frame the given object ids (or the whole scene when omitted). */
  frame(ids?: string[]): void;
  /** The camera the viewport currently renders (its own live mirror). */
  getCamera(): Camera3dState;
  /** Switch the transform gizmo's mode (the G/R/S muscle memory). */
  setGizmoMode(mode: GizmoMode): void;
  /** Switch the transform gizmo's orientation space (world ⇄ local). */
  setGizmoSpace(space: "world" | "local"): void;
  /** Show / hide the transform gizmo entirely. */
  setGizmoVisible(visible: boolean): void;
  /** The gizmo's live state (viewport-local UI state — never domain state). */
  getGizmoState(): { mode: GizmoMode; space: "world" | "local"; visible: boolean };
}

/** The transform gizmo's interaction mode (move / rotate / scale). */
export type GizmoMode = "translate" | "rotate" | "scale";

/** Per-object VISUAL PROPS the app layers on the foundation objects (the
 *  [objprops] application store — shading/display for meshes, fisheye for
 *  cameras). A LOCAL structural type: the application satisfies it without
 *  importing anything from the reusable layer (dependency inversion). */
export interface ViewportObjectProps {
  /** Mesh shading mode ("flat" → three.js flatShading). */
  shading?: "smooth" | "flat";
  /** Mesh viewport display mode ("both" renders the solid mesh + a wireframe
   *  overlay; "wireframe" renders wireframe only). */
  display?: "wireframe" | "solid" | "both";
  /** Camera fisheye strength 0..1 (widens the effective FOV when the
   *  viewport renders FROM the camera). */
  fisheye?: number;
}

/** The playhead's ANIMATION OVERRIDE for one scene object (partial — only
 *  the animated axes/traits are present; the viewport merges them onto the
 *  authored transform). Same structural-typing discipline as above. */
export interface ViewportAnimOverride {
  position?: { x: number; y: number; z: number };
  rotation?: { x: number; y: number; z: number };
  scale?: { x: number; y: number; z: number };
  /** Camera focal length in mm (overrides the size.x-derived FOV). */
  focal?: number;
  /** Camera fisheye strength 0..1 (multiplies the effective FOV). */
  fisheye?: number;
}

/**
 * The 3D viewport contract. The component renders the world state with
 * three.js — the Blender-style grid floor (adaptive scale + zoom-to-cursor
 * + turntable orbit), the EVALUATED modifier instances of the objects on
 * the UNORDERED scene tree, the silhouette selection highlighting, and the
 * move/rotate/scale transform gizmo — and routes user intents back:
 *
 *   - selection clicks → `selectObjects` (transient, like the 2D board);
 *   - navigation (orbit / pan / zoom / view presets) → `setCamera`;
 *   - gizmo drags → `transformObject` (optional, coalesced undo);
 *   - everything else (context-menu commands, add/delete…) → `runCommand`.
 */
export interface Viewport3dContext {
  /** The authoritative world-3d state (render from this). */
  getWorld(): World3dState;
  /** Notified on ANY world change (objects, selection, camera, undo/redo). */
  onWorldChange(cb: () => void): () => void;
  /** Transient selection mutation (no history — board parity). */
  selectObjects(ids: string[], activeId: string | null): void;
  /** Transient camera mutation (persisted by the app's autosave, no history). */
  setCamera(camera: Camera3dState): void;
  /** Execute an application command by id (context menu / shortcuts). */
  runCommand(commandId: string, data?: unknown): void;
  /** Notified when theme/settings changed (re-resolve CSS-variable colors). */
  onThemeChange?(cb: () => void): () => void;
  /** OPTIONAL: persist a gizmo-driven transform change. Called continuously
   *  during a drag with one stable `coalesceKey` per drag session — the app
   *  implements it as a coalesced SetTransform (one drag = one undo step).
   *  The viewport calls it defensively; without the hook, gizmo drags do
   *  not persist (the next world sync restores the authored transform). */
  transformObject?(id: string, transform: Transform3, coalesceKey?: string): void;
  /** OPTIONAL: the object's effective VISUAL PROPS ([objprops]: mesh
   *  shading/display, camera fisheye). Without the hook the viewport
   *  renders the defaults (smooth shading, solid display, no fisheye). */
  getObjectProps?(id: string): ViewportObjectProps | undefined;
  /** Notified when any object's visual props changed. */
  onObjectPropsChange?(cb: () => void): () => void;
  /** OPTIONAL: the playhead's ANIMATION OVERRIDE for one object (partial
   *  transforms + camera focal/fisheye — the timeline's scene3d channels).
   *  The viewport merges the present axes onto the authored transform. */
  getAnimOverride?(id: string): ViewportAnimOverride | undefined;
  /** Notified when the animation overrides were re-evaluated (playhead
   *  moves, keyframe edits, undo/redo). */
  onAnimOverrideChange?(cb: () => void): () => void;
}

/**
 * The scene-tree OUTLINER contract. Renders the unordered scene tree in
 * deterministic display order (name, then id — derived by the relation's
 * sort keys, never array position), with selection / rename / collapse /
 * visibility interactions routed back through the app. DRAG-TO-PARENT:
 * rows are draggable — dropping onto a row parents the dragged object under
 * it (scene3d.reparent), dropping onto the header/list clears the parent
 * (back to the scene root). TAGGING: the optional tag-space surface renders
 * per-row tag chips + a tag editor popover (intents route through commands).
 */
export interface SceneTreeContext {
  /** The authoritative world-3d state (render from this). */
  getWorld(): World3dState;
  /** Notified on ANY world change. */
  onWorldChange(cb: () => void): () => void;
  /** Transient selection mutation (no history). */
  selectObjects(ids: string[], activeId: string | null): void;
  /** Execute an application command by id (rename, visibility, delete…). */
  runCommand(commandId: string, data?: unknown): void;
  /** OPTIONAL: the scene's TAG SPACE (the tagging utility from the
   *  reusable foundations). Without it the outliner hides the tag UI. */
  getTags?(): TagSpace;
  /** Notified when the tag space changed. */
  onTagsChange?(cb: () => void): () => void;
}

/** Outliner row view model (what the component derives for rendering). */
export interface SceneTreeRow {
  object: SceneObject;
  depth: number;
  hasChildren: boolean;
}
