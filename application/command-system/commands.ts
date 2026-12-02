/**
 * Application Command System — Commands
 * =======================================
 * Command definitions + handlers + registration for the docking application.
 * Every user-facing action is a registered command (spec docs/01 §5: "one
 * command, multiple interfaces" — menu bar, command palette, keyboard
 * shortcuts and the docking surface all execute the same handlers).
 *
 * Handlers capture the engine/domain/registry bundle as closures. Commands
 * are fire-and-forget intents returning a `CommandResult`; docking commands
 * also publish `app.toast` events the UI Manager subscribes to.
 *
 * Architecture position: application/command-system (application-specific
 * commands; docs/02 §5.1 "application-specific command definitions and
 * handlers").
 * Spec: docs/02-formal-architecture-specification.md §8 (Command and Action
 * Architecture), §8.5 (Shortcut Architecture), §9.1 (Commands); docs/04 §5
 * (Command Execution Flow).
 *
 * Ported 1:1 from the reference implementation `src/lib/registries/index.ts`
 * (`createCommandHandlers` / `COMMAND_SPECS` / `registerDefaultCommands`).
 * The BASE docking commands (insert / tab / embed / close / collapse /
 * tabs operations / add-panel) now come from the SHARED module
 * `./docking-commands` — the same handlers both hosted applications
 * register (see that file's header); this module keeps the graphics app's
 * own domain routes and its per-content-type add-dock commands.
 */

import {
  type AppEngine,
  type CommandHandler,
  type CommandInput,
  type CommandResult,
  type ShortcutRegistry,
} from "@shared/app-engine";
import type {
  ContentType,
  DockId,
  DockNode,
  DragMode,
  GraphNode,
} from "@shared/domain-foundation";
import { find } from "@shared/domain-foundation";
import { boardErrorToString, type AlignType, type DistributeType, type JustifyType } from "@shared/domain-foundation";
import { applyThemeToDocument, type ThemeRegistry } from "@shared/reusable-ui/vanilla/docking/themes";
import type { BoardViewActions } from "@shared/reusable-ui/vanilla/board/board-view";
import type { NodeGraphActions } from "@shared/reusable-ui/vanilla/node-graph/node-graph-view";
import type { ShapeType } from "@shared/domain-foundation";
import type { DockingDomainEngine } from "../domain-engine/docking-domain-engine";
import type { AnimationTrackEngine } from "../domain-engine/animation-track-engine";
import type { BoardEngine } from "../domain-engine/board-engine";
import type { LayersEngine } from "../domain-engine/layers-engine";
import type { LayerBlendMode } from "../domain-engine/layers-engine";
import type { AudioEngine } from "../domain-engine/audio-engine";
import type { NodeGraphEngine } from "../domain-engine/node-graph-engine";
import type { ColorsEngine } from "../domain-engine/colors-engine";
import type { World3dEngine } from "../domain-engine/world3d-engine";
import type { VectorEffectsEngine } from "../domain-engine/vector-effects-engine";
import type { ObjectPropsEngine } from "../domain-engine/object-props-engine";
import {
  objectPropsKey,
  type ObjectPropFamily,
  type ObjectVisualProps,
} from "../domain-engine/object-props-engine";
import type { TaggingEngine } from "../domain-engine/tagging-engine";
import type { Viewport3dActions } from "@shared/reusable-ui/vanilla/world-3d/context";
import {
  framingDistance,
  isSceneDescendantOf,
  createSceneArrayModifier,
  lookAtEulerXYZDeg,
  sceneBounds,
  sceneDescendantsOf,
  vec3,
  vec3Add,
  type Camera3dState,
  type SceneObjectKind,
} from "@shared/domain-foundation";
import { encodeHexColor, normalizeHexColor } from "@shared/domain-foundation";
import type { ShadingType } from "@shared/domain-foundation";
import { getActiveGradientStop, getCurrentColor, setColorProps, setCurrentColor, setCurrentColorAlpha, setPureColorHex, setActiveGradientStop, setActiveSwatch } from "../frontend/color-store";
import type { GraphicsDocumentEngine } from "../domain-engine/document-engine";
import type { AnimProperty, AudioAnimProperty } from "../domain-engine/graphics-document";
import {
  createMathGraphNode,
  createValueGraphNode,
  isMathOp,
  MATH_OP_LABELS,
  type MathOp,
} from "../domain-engine/node-kinds";
import { builderKindOf, builderSocketsOf } from "../builder-app/builder-kinds";
import { demoAudioAsset, pickAudioFile } from "../frontend/audio-lane";
import { mountDocumentDialog } from "../frontend/document-dialog";
import type { UndoCoordinator } from "../domain-engine/undo-coordinator";
import type { UIManager } from "../frontend/ui-manager"; // type-only: avoids a module cycle
import { asSettingsReader, type Settings } from "./settings-schema";
import {
  BASE_DOCKING_COMMAND_SPECS,
  createDockingCommandHandlers,
  makeAddDockPanelHandler,
  makeDevTreeToggleHandler,
  registerCommandSpecs,
} from "./docking-commands";

/** Everything the command handlers need (bound as closures). */
export interface CommandDeps {
  engine: AppEngine;
  domain: DockingDomainEngine;
  /** Cooperative multi-resource undo/redo (docking + timeline + board + layers + audio + graph). */
  undo: UndoCoordinator;
  /** The animation-track domain engine. */
  timeline: AnimationTrackEngine;
  /** The 2D-board domain engine. */
  board: BoardEngine;
  /** Live board view actions (null while no Board panel is mounted). */
  boardActions: () => BoardViewActions | null;
  /** The nodes-graph domain engine. */
  graph: NodeGraphEngine;
  /** Live node-graph view actions (null while no Graph panel is mounted). */
  graphActions: () => NodeGraphActions | null;
  /** The colors domain engine (palettes/swatches). */
  colors: ColorsEngine;
  /** The world-3d domain engine (scene objects + viewport camera). */
  world3d: World3dEngine;
  /** The vector-effects domain engine (per-shape effect stacks). */
  vectorFx: VectorEffectsEngine;
  /** The object-props domain engine (per-object visual/authoring props —
   *  the object-properties panel + the [objprops] section). */
  objProps: ObjectPropsEngine;
  /** The tagging engine (the reusable tagging utility's app wrapper). */
  tagging: TaggingEngine;
  /** Live 3D-viewport view actions (null while no viewport is mounted). */
  viewportActions: () => Viewport3dActions | null;
  /** The layer-tree domain engine (structure + app visuals). */
  layers: LayersEngine;
  /** The audio processed-object engine. */
  audio: AudioEngine;
  /** The graphics document engine (source-of-truth coordinator). */
  doc: GraphicsDocumentEngine;
  /** The application UI Manager (type-only import above). */
  ui: UIManager;
  settings: Settings;
  themes: ThemeRegistry;
  shortcuts: ShortcutRegistry;
}

// ---------- command input shapes ----------

export interface ThemeInput {
  themeId: string;
}
/** Target a specific layer node (absent = the current selection). */
export interface LayerNodeInput {
  nodeId?: string;
}
/** Drag & drop reorder (mediated through the document engine). */
export interface LayerMoveInput {
  id: string;
  parentId: string | null;
  beforeId: string | null;
}
export interface LayerRenameInput {
  name: string;
}
export interface LayerOpacityInput {
  value: number;
  /** Continuous-gesture coalescing token (one slider drag = one undo step). */
  coalesce?: string;
}
export interface LayerBlendInput {
  value: string;
}
export interface LayerColorTagInput {
  value: string | null;
}
export interface LayerLabelInput {
  label: string;
}
export interface LayerExpandInput {
  nodeId: string;
  expanded: boolean;
}

function asTheme(data: unknown): ThemeInput {
  return data as ThemeInput;
}
function asLayerNode(data: unknown): LayerNodeInput {
  return (data ?? {}) as LayerNodeInput;
}
function asLayerMove(data: unknown): LayerMoveInput {
  return data as LayerMoveInput;
}
function asLayerRename(data: unknown): LayerRenameInput {
  return (data ?? {}) as LayerRenameInput;
}
function asLayerOpacity(data: unknown): LayerOpacityInput {
  return (data ?? {}) as LayerOpacityInput;
}
function asLayerBlend(data: unknown): LayerBlendInput {
  return (data ?? {}) as LayerBlendInput;
}
function asLayerColorTag(data: unknown): LayerColorTagInput {
  return (data ?? {}) as LayerColorTagInput;
}
function asLayerLabel(data: unknown): LayerLabelInput {
  return (data ?? {}) as LayerLabelInput;
}
function asLayerExpand(data: unknown): LayerExpandInput {
  return (data ?? {}) as LayerExpandInput;
}

// ---------- handler factory ----------

/**
 * Build the full command set bound to an engine/domain/registry bundle.
 * Each handler returns a CommandResult; docking commands also emit a toast
 * event the UI subscribes to. The BASE docking commands come from the
 * shared module (`./docking-commands`); this factory adds the graphics
 * app's own domain routes.
 */
export function createCommandHandlers(deps: CommandDeps): Record<string, CommandHandler> {
  const { domain, undo, timeline, board, boardActions, layers, doc, settings, themes, ui } = deps;
  const world3d = deps.world3d;
  const vectorFx = deps.vectorFx;
  const tagging = deps.tagging;
  const viewportActions = deps.viewportActions;
  const settingsReader = asSettingsReader(settings);

  /** The last non-"none" grid mode the grid toggle hid — what toggling back
   *  restores ("dots" until a visible mode is first hidden). Declared
   *  BEFORE the handlers record below: the record's factory calls capture
   *  it (gridToggleCommand / gridModeCommand), so it must already be
   *  initialized when they close over it. */
  let rememberedGridMode: "dots" | "lines" = "dots";

  /** Graph node placement: the live view center (graph panel actions) with
   *  a small cascade so repeated adds don't stack perfectly. */
  const graphPlace = (): { x: number; y: number } => {
    const actions = deps.graphActions();
    const center = actions ? actions.viewCenter() : { x: 0, y: 0 };
    const count = deps.graph.state.nodes.filter((n) => n.kind !== "shape").length;
    const offset = (count % 5) * 26;
    return { x: Math.round(center.x - 90 + offset), y: Math.round(center.y - 40 + offset) };
  };

  /** Add-dock command factory (the shared placement + uniquifying helper):
   *  inserts a NEW panel of a live content type beside the resolved target
   *  dock, label auto-uniquified ("Board", "Board 2", …). */
  const addDockPanel = (spec: {
    label: string;
    contentType: ContentType;
    minW?: number;
    minH?: number;
  }): CommandHandler => makeAddDockPanelHandler(domain, deps.ui, spec);

  /** Close MEDIATION for the shared docking.close: closing a color-picker
   *  panel removes its palette in the SAME transaction — a picker IS its
   *  tab (one undo restores both, so the binding self-healing never fights
   *  an orphan). Returns null for every other panel (plain close). */
  const mediateClose = (dockId: DockId): CommandResult | null => {
    const found = find(domain.dockingLayout.root, dockId);
    if (found?.node.type !== "panel" || found.node.contentType !== "color-picker") return null;
    const palette = deps.colors.paletteOfPanel(dockId);
    if (!palette) return null;
    deps.engine.transactionManager.begin();
    const rClose = domain.executeDocking({ type: "Close", dock: dockId });
    const rPalette = deps.colors.execute({ type: "RemovePalette", id: palette.id });
    if (!rClose.ok || !rPalette.ok) {
      deps.engine.transactionManager.rollback();
      return { success: false, error: "close failed" };
    }
    deps.engine.transactionManager.commit();
    return { success: true };
  };

  /**
   * Apply the current (composed) color to the selection — the shared tail
   * of every color-write command (set-current / set-pure / set-props):
   * GRADIENT shapes process the ACTIVE STOP (the ramp's active thumb is
   * "the current color to process in the system"); solid shapes recolor
   * EVERY selected layer; graph-driven colors write INTO the value node
   * driving the color socket (the graph output wins over the authored
   * base).
   */
  const applyCurrentColorToShapes = (hex: string, coalesce?: string): CommandResult => {
    const active = getActiveGradientStop();
    if (active) {
      const r = doc.setShapeGradientStopColor(active.layerId, active.index, hex, coalesce);
      if (!r.ok) return { success: false, error: r.error };
      return { success: true };
    }
    const sel = layers.state.selectedIds;
    const selectedLayers = layers.state.nodes.filter(
      (n) => sel.includes(n.id) && n.kind === "layer",
    );
    for (const node of selectedLayers) {
      // GRAPH-DRIVEN color: the graph output wins over the authored base,
      // so writing the base would never reach the rendered fill — write
      // INTO the value node driving the color socket instead
      const driver = doc.colorValueDriverOfLayer(node.id);
      if (driver != null) {
        const driverNode = deps.graph.state.nodes.find((n) => n.id === driver);
        if (driverNode) {
          const r = deps.graph.execute(
            {
              type: "PatchNode",
              id: driver,
              patch: { payload: { ...driverNode.payload, value: encodeHexColor(hex) } },
            },
            { coalesceKey: coalesce },
          );
          if (!r.ok) return { success: false, error: "update color driver failed" };
          continue;
        }
      }
      const r = doc.setShapeColorOfLayer(node.id, hex, coalesce);
      if (!r.ok) return { success: false, error: r.error };
    }
    return { success: true };
  };

  // the BASE docking command set (insert / tab / embed / close / collapse /
  // tabs operations / add-panel) — shared with the team application
  const dockingHandlers = createDockingCommandHandlers({
    engine: deps.engine,
    domain,
    ui: deps.ui,
    mediateClose,
  });

  return {
    ...dockingHandlers,

    // ---- add-dock commands (context menu Layout options + palette) ----
    // Each inserts a NEW panel of a LIVE content type beside the resolved
    // target dock; the app registers the component factory, so the panel
    // mounts the real editor (not a placeholder).
    "docking.add-board": addDockPanel({ label: "Board", contentType: "board", minW: 260, minH: 200 }),
    "docking.add-track-editor": addDockPanel({ label: "Track Editor", contentType: "track-editor", minW: 300, minH: 160 }),
    "docking.add-layers": addDockPanel({ label: "Layers", contentType: "layers", minW: 240, minH: 220 }),
    "docking.add-node-graph": addDockPanel({ label: "Nodes Graph", contentType: "node-graph", minW: 280, minH: 200 }),
    "docking.add-color-wheel": addDockPanel({ label: "Color Wheel", contentType: "color-wheel", minW: 200, minH: 220 }),
    "docking.add-color-circle": addDockPanel({ label: "Color Circle", contentType: "color-circle", minW: 260, minH: 280 }),
    "docking.add-color-fills": addDockPanel({ label: "Color Fills", contentType: "color-fills", minW: 260, minH: 220 }),
    "docking.add-board-tools": addDockPanel({ label: "Board Tools", contentType: "board-tools", minW: 220, minH: 160 }),
    "docking.add-scene-3d": addDockPanel({ label: "3D Viewport", contentType: "scene-3d", minW: 280, minH: 260 }),
    "docking.add-scene-tree": addDockPanel({ label: "Scene Tree", contentType: "scene-tree", minW: 200, minH: 200 }),
    "docking.add-scene-modifiers": addDockPanel({ label: "3D Modifiers", contentType: "scene-modifiers", minW: 230, minH: 200 }),
    "docking.add-vector-effects": addDockPanel({ label: "Vector Effects", contentType: "vector-effects", minW: 230, minH: 200 }),
    "docking.add-object-properties": addDockPanel({ label: "Object Properties", contentType: "object-properties", minW: 240, minH: 220 }),

    // ---- scene-3d (world) commands ----
    "scene3d.add-empty": addSceneObjectCommand("empty"),
    "scene3d.add-cube": addSceneObjectCommand("cube"),
    "scene3d.add-sphere": addSceneObjectCommand("sphere"),
    "scene3d.add-cylinder": addSceneObjectCommand("cylinder"),
    "scene3d.add-cone": addSceneObjectCommand("cone"),
    "scene3d.add-torus": addSceneObjectCommand("torus"),
    "scene3d.add-plane": addSceneObjectCommand("plane"),
    "scene3d.delete-selected": {
      execute(): CommandResult {
        const sel = world3d.state.selectedIds;
        if (sel.length === 0) {
          sceneToast("no scene objects selected");
          return { success: false, error: "no scene objects selected" };
        }
        const r = world3d.execute({ type: "RemoveObjects", ids: [...sel] });
        if (!r.ok) {
          sceneToast(world3d.errorToString(r.error));
          return { success: false, error: world3d.errorToString(r.error) };
        }
        sceneToast(r.outcome.label);
        return { success: true };
      },
    },
    "scene3d.duplicate-selected": {
      execute(): CommandResult {
        return duplicateSceneSelection();
      },
    },
    "scene3d.rename": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { id?: string; name?: string } | undefined;
        const id = sceneTargetId(data);
        const name = typeof data?.name === "string" ? data.name : "";
        if (id == null || name.trim().length === 0) {
          return { success: false, error: "no object / name" };
        }
        const r = world3d.execute({ type: "RenameObject", id, name });
        if (!r.ok) {
          sceneToast(world3d.errorToString(r.error));
          return { success: false, error: world3d.errorToString(r.error) };
        }
        return { success: true };
      },
    },
    "scene3d.toggle-visibility": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { id?: string } | undefined;
        const explicit = sceneTargetId(data);
        const ids = explicit != null ? [explicit] : [...world3d.state.selectedIds];
        if (ids.length === 0) {
          sceneToast("no scene objects selected");
          return { success: false, error: "no scene objects selected" };
        }
        const object = world3d.state.objects.find((o) => o.id === ids[0]);
        const visible = object ? !object.visible : true;
        let ok = true;
        for (const id of ids) {
          const r = world3d.execute({ type: "SetVisible", id, visible });
          if (!r.ok) ok = false;
        }
        return { success: ok };
      },
    },
    "scene3d.set-expanded": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { id?: string; expanded?: boolean } | undefined;
        const id = sceneTargetId(data);
        if (id == null || typeof data?.expanded !== "boolean") {
          return { success: false, error: "no object / expanded flag" };
        }
        // TRANSIENT by design (Blender parity): outliner expansion is view
        // state — never an undo step, but still re-rendered + persisted
        world3d.setExpanded(id, data.expanded);
        return { success: true };
      },
    },
    "scene3d.parent-to-active": {
      execute(): CommandResult {
        const state = world3d.state;
        const active = state.activeId;
        if (active == null) {
          sceneToast("no active object to parent under");
          return { success: false, error: "no active object" };
        }
        const objects = state.objects;
        const ids = state.selectedIds.filter(
          (id) => id !== active && !isSceneDescendantOf(objects, active, id),
        );
        if (ids.length === 0) {
          sceneToast("select objects plus the parent-to-be (active) first");
          return { success: false, error: "nothing to parent" };
        }
        const r = world3d.execute({ type: "ReparentObjects", ids, parentId: active });
        if (!r.ok) {
          sceneToast(world3d.errorToString(r.error));
          return { success: false, error: world3d.errorToString(r.error) };
        }
        sceneToast(r.outcome.label);
        return { success: true };
      },
    },
    "scene3d.clear-parent": {
      execute(): CommandResult {
        const ids = [...world3d.state.selectedIds];
        if (ids.length === 0) {
          sceneToast("no scene objects selected");
          return { success: false, error: "no scene objects selected" };
        }
        const r = world3d.execute({ type: "ReparentObjects", ids, parentId: null });
        if (!r.ok) {
          sceneToast(world3d.errorToString(r.error));
          return { success: false, error: world3d.errorToString(r.error) };
        }
        sceneToast(r.outcome.label);
        return { success: true };
      },
    },
    "scene3d.select-all": {
      execute(): CommandResult {
        const ids = world3d.state.objects.map((o) => o.id);
        world3d.setSelection(ids, ids[0] ?? null);
        return { success: true };
      },
    },
    "scene3d.deselect-all": {
      execute(): CommandResult {
        world3d.setSelection([], null);
        return { success: true };
      },
    },
    "scene3d.reparent": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { objectId?: string; parentId?: string | null } | undefined;
        if (data?.objectId == null) {
          sceneToast("no object to reparent");
          return { success: false, error: "no object" };
        }
        // cycle guard: never parent under the object's own subtree
        const parentId = data.parentId ?? null;
        if (parentId != null && isSceneDescendantOf(world3d.state.objects, parentId, data.objectId)) {
          sceneToast("cannot parent under the object's own subtree");
          return { success: false, error: "cycle" };
        }
        const r = world3d.execute({ type: "ReparentObjects", ids: [data.objectId], parentId });
        if (!r.ok) {
          sceneToast(world3d.errorToString(r.error));
          return { success: false, error: world3d.errorToString(r.error) };
        }
        sceneToast(r.outcome.label);
        return { success: true };
      },
    },
    // ---- scene-3d TAGS (the reusable tagging utility through the app's
    //      tagging engine; the outliner's chips + popovers route here) ----
    "scene3d.tag.add": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { name?: string; objectId?: string } | undefined;
        const name = (data?.name ?? "").trim();
        if (name.length === 0) return { success: false, error: "empty tag name" };
        const id = tagging.nextTagId();
        let r = tagging.execute({ type: "AddTag", id, name });
        if (!r.ok) {
          sceneToast(tagging.errorToString(r.error));
          return { success: false, error: tagging.errorToString(r.error) };
        }
        if (data?.objectId != null) {
          const t = tagging.execute({ type: "TagEntity", entity: data.objectId, tag: id });
          if (!t.ok) {
            sceneToast(tagging.errorToString(t.error));
            return { success: false, error: tagging.errorToString(t.error) };
          }
        }
        return { success: true };
      },
    },
    "scene3d.tag.rename": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { tagId?: string; name?: string } | undefined;
        if (data?.tagId == null || data.name == null) return { success: false, error: "no tag / name" };
        const r = tagging.execute({ type: "RenameTag", id: data.tagId, name: data.name });
        if (!r.ok) {
          sceneToast(tagging.errorToString(r.error));
          return { success: false, error: tagging.errorToString(r.error) };
        }
        return { success: true };
      },
    },
    "scene3d.tag.remove": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { tagId?: string } | undefined;
        if (data?.tagId == null) return { success: false, error: "no tag" };
        const r = tagging.execute({ type: "RemoveTag", id: data.tagId });
        if (!r.ok) {
          sceneToast(tagging.errorToString(r.error));
          return { success: false, error: tagging.errorToString(r.error) };
        }
        return { success: true };
      },
    },
    "scene3d.tag.set-color": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { tagId?: string; color?: string | null } | undefined;
        if (data?.tagId == null) return { success: false, error: "no tag" };
        const r = tagging.execute({ type: "SetTagColor", id: data.tagId, color: data.color ?? null });
        if (!r.ok) {
          sceneToast(tagging.errorToString(r.error));
          return { success: false, error: tagging.errorToString(r.error) };
        }
        return { success: true };
      },
    },
    "scene3d.tag.toggle": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { objectId?: string; tagId?: string } | undefined;
        if (data?.objectId == null || data.tagId == null) {
          return { success: false, error: "no object / tag" };
        }
        const has = tagging.tagsOf(data.objectId).includes(data.tagId);
        const r = tagging.execute(
          has
            ? { type: "UntagEntity", entity: data.objectId, tag: data.tagId }
            : { type: "TagEntity", entity: data.objectId, tag: data.tagId },
        );
        if (!r.ok) {
          sceneToast(tagging.errorToString(r.error));
          return { success: false, error: tagging.errorToString(r.error) };
        }
        return { success: true };
      },
    },
    "scene3d.tag.clear": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { objectId?: string } | undefined;
        if (data?.objectId == null) return { success: false, error: "no object" };
        const r = tagging.execute({ type: "ClearEntityTags", entity: data.objectId });
        if (!r.ok) {
          sceneToast(tagging.errorToString(r.error));
          return { success: false, error: tagging.errorToString(r.error) };
        }
        return { success: true };
      },
    },
    "scene3d.view-front": sceneViewPresetCommand("front"),
    "scene3d.view-right": sceneViewPresetCommand("right"),
    "scene3d.view-top": sceneViewPresetCommand("top"),
    "scene3d.view-user": sceneViewPresetCommand("user"),
    // Add a CAMERA OBJECT — spawned at eye height, framed at the scene
    // origin (the reference's fresh-camera placement) and selected, so the
    // toggle-camera-view / gizmo can act on it immediately.
    "scene3d.add-camera": {
      execute(): CommandResult {
        const draft = world3d.draftObject("camera", null);
        const pos = { x: 7.2, y: -7.2, z: 4.6 };
        draft.transform.position = pos;
        draft.transform.rotation = lookAtEulerXYZDeg(pos, { x: 0, y: 0, z: 1.2 });
        const r = world3d.execute({ type: "AddObject", object: draft, select: true });
        if (!r.ok) {
          sceneToast(world3d.errorToString(r.error));
          return { success: false, error: world3d.errorToString(r.error) };
        }
        sceneToast(r.outcome.label);
        return { success: true };
      },
    },
    // VIEW MODE SWITCH: the turntable viewport ⇄ the camera view. The camera
    // policy: the ACTIVE object when it is a camera, else the FIRST camera
    // in the scene (the "active camera"); toggling back restores the
    // preserved turntable state exactly.
    "scene3d.toggle-camera-view": {
      execute(): CommandResult {
        const view = world3d.state.view;
        if (view.cameraId != null) {
          world3d.mutate((s) => {
            s.view = { ...s.view, cameraId: null };
          });
          sceneToast("viewport view");
          return { success: true };
        }
        const active = world3d.state.activeId;
        let cam = world3d.state.objects.find((o) => o.id === active && o.kind === "camera");
        if (!cam) cam = world3d.state.objects.find((o) => o.kind === "camera");
        if (!cam) {
          sceneToast("no camera — add one first (Add Camera)");
          return { success: false, error: "no camera in the scene" };
        }
        const camera = cam;
        world3d.mutate((s) => {
          s.view = { ...s.view, cameraId: camera.id };
        });
        sceneToast(`camera view · ${camera.name}`);
        return { success: true };
      },
    },
    "scene3d.toggle-projection": {
      execute(): CommandResult {
        const actions = viewportActions();
        if (actions) {
          actions.toggleProjection();
          return { success: true };
        }
        world3d.mutate((s) => {
          s.view = { ...s.view, ortho: !s.view.ortho };
        });
        return { success: true };
      },
    },
    "scene3d.frame-selected": sceneFrameCommand("selected"),
    "scene3d.frame-all": sceneFrameCommand("all"),

    // ---- scene-3d GIZMO commands (the viewport's move/rotate/scale system;
    //      they route through the live viewport actions when one is mounted) ----
    "scene3d.gizmo-move": gizmoModeCommand("translate"),
    "scene3d.gizmo-rotate": gizmoModeCommand("rotate"),
    "scene3d.gizmo-scale": gizmoModeCommand("scale"),
    "scene3d.gizmo-toggle-space": {
      execute(): CommandResult {
        const actions = viewportActions();
        if (!actions) return { success: false, error: "no 3D viewport mounted" };
        const state = actions.getGizmoState();
        actions.setGizmoSpace(state.space === "world" ? "local" : "world");
        sceneToast(`gizmo space: ${state.space === "world" ? "local" : "world"}`);
        return { success: true };
      },
    },
    "scene3d.gizmo-toggle-visible": {
      execute(): CommandResult {
        const actions = viewportActions();
        if (!actions) return { success: false, error: "no 3D viewport mounted" };
        const state = actions.getGizmoState();
        actions.setGizmoVisible(!state.visible);
        return { success: true };
      },
    },

    // ---- scene-3d MODIFIER commands (the 3D effects system — the effects
    //      panel + context menu route through these) ----
    "scene3d.modifier.add": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { kind?: string; objectId?: string } | undefined;
        const kind = data?.kind ?? "array";
        const objectId = data?.objectId ?? world3d.state.activeId;
        if (objectId == null) {
          sceneToast("select an object first");
          return { success: false, error: "no active object" };
        }
        if (kind !== "array") return { success: false, error: `unknown modifier kind "${kind}"` };
        const modifier = createSceneArrayModifier(`sm${Date.now().toString(36)}`);
        const r = world3d.execute({ type: "AddModifier", objectId, modifier });
        if (!r.ok) {
          sceneToast(world3d.errorToString(r.error));
          return { success: false, error: world3d.errorToString(r.error) };
        }
        sceneToast(r.outcome.label);
        return { success: true };
      },
    },
    "scene3d.modifier.add-array": {
      execute(input: CommandInput): CommandResult {
        return deps.engine.commandRegistry.getHandler("scene3d.modifier.add")!.execute(
          { data: { ...(input.data as object | undefined), kind: "array" } },
          { executionId: "exec-modifier-add" },
          deps.engine.engineRef(),
        );
      },
    },
    "scene3d.modifier.remove": modifierObjectCommand((objectId, modifierId) =>
      world3d.execute({ type: "RemoveModifier", objectId, modifierId })),
    "scene3d.modifier.move": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as {
          objectId?: string;
          subjectId?: string;
          modifierId?: string;
          effectId?: string;
          toIndex?: number;
        } | undefined;
        const objectId = data?.objectId ?? data?.subjectId ?? world3d.state.activeId;
        const modifierId = data?.modifierId ?? data?.effectId;
        if (objectId == null || modifierId == null || typeof data?.toIndex !== "number") {
          return { success: false, error: "no object / modifier / index" };
        }
        const r = world3d.execute({
          type: "ReorderModifier",
          objectId,
          modifierId,
          toIndex: data.toIndex,
        });
        if (!r.ok) {
          sceneToast(world3d.errorToString(r.error));
          return { success: false, error: world3d.errorToString(r.error) };
        }
        return { success: true };
      },
    },
    "scene3d.modifier.set-params": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as {
          objectId?: string;
          subjectId?: string;
          modifierId?: string;
          effectId?: string;
          params?: { count?: number; offsetX?: number; offsetY?: number; offsetZ?: number };
        } | undefined;
        const objectId = data?.objectId ?? data?.subjectId ?? world3d.state.activeId;
        const modifierId = data?.modifierId ?? data?.effectId;
        if (objectId == null || modifierId == null || !data?.params) {
          return { success: false, error: "no object / modifier / params" };
        }
        const p = data.params;
        const offset =
          p.offsetX != null || p.offsetY != null || p.offsetZ != null
            ? {
                x: p.offsetX ?? 0,
                y: p.offsetY ?? 0,
                z: p.offsetZ ?? 0,
              }
            : undefined;
        const r = world3d.execute(
          {
            type: "SetModifierParams",
            objectId,
            modifierId,
            params: { count: p.count, offset },
          },
          { coalesceKey: `sm-params:${modifierId}` },
        );
        if (!r.ok) {
          sceneToast(world3d.errorToString(r.error));
          return { success: false, error: world3d.errorToString(r.error) };
        }
        return { success: true };
      },
    },
    "scene3d.modifier.toggle": modifierObjectCommand((objectId, modifierId) => {
      const object = world3d.state.objects.find((o) => o.id === objectId);
      const modifier = object?.modifiers.find((m) => m.id === modifierId);
      if (!modifier) return { ok: false, error: { kind: "UnknownModifier", id: modifierId } };
      return world3d.execute({ type: "SetModifierEnabled", objectId, modifierId, enabled: !modifier.enabled });
    }),
    "scene3d.modifier.set-expanded": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as {
          objectId?: string;
          subjectId?: string;
          modifierId?: string;
          effectId?: string;
          expanded?: boolean;
        } | undefined;
        const objectId = data?.objectId ?? data?.subjectId ?? world3d.state.activeId;
        const modifierId = data?.modifierId ?? data?.effectId;
        if (objectId == null || modifierId == null || typeof data?.expanded !== "boolean") {
          return { success: false, error: "no object / modifier / flag" };
        }
        const r = world3d.execute({
          type: "SetModifierExpanded",
          objectId,
          modifierId,
          expanded: data.expanded,
        });
        if (!r.ok) {
          sceneToast(world3d.errorToString(r.error));
          return { success: false, error: world3d.errorToString(r.error) };
        }
        return { success: true };
      },
    },
    "scene3d.modifier.apply": modifierObjectCommand((objectId, modifierId) =>
      world3d.execute({ type: "ApplyModifier", objectId, modifierId })),

    // ---- VECTOR-EFFECT commands (the 2D effects system over the shapes
    //      board — the effects panel + context menu route through these) ----
    "vector.effect.add": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { kind?: string; shapeId?: string; subjectId?: string } | undefined;
        const kind = data?.kind ?? "array";
        if (kind !== "array" && kind !== "fisheye") {
          return { success: false, error: `unknown effect kind "${kind}"` };
        }
        const shapeId = data?.shapeId ?? data?.subjectId ?? vectorShapeTarget();
        if (shapeId == null) {
          board.eventBus.publish({
            type: "app.toast",
            payload: { label: "select a shape on the board first", mode: "insert" as DragMode },
          });
          return { success: false, error: "no shape selected" };
        }
        const effect = vectorFx.draftEffect(kind);
        const r = vectorFx.execute({ type: "AddEffect", shapeId, effect });
        if (!r.ok) {
          board.eventBus.publish({
            type: "app.toast",
            payload: { label: vectorFx.errorToString(r.error), mode: "insert" as DragMode },
          });
          return { success: false, error: vectorFx.errorToString(r.error) };
        }
        return { success: true };
      },
    },
    "vector.effect.add-array": {
      execute(): CommandResult {
        return deps.engine.commandRegistry.getHandler("vector.effect.add")!.execute(
          { data: { kind: "array" } },
          { executionId: "exec-effect-add" },
          deps.engine.engineRef(),
        );
      },
    },
    "vector.effect.add-fisheye": {
      execute(): CommandResult {
        return deps.engine.commandRegistry.getHandler("vector.effect.add")!.execute(
          { data: { kind: "fisheye" } },
          { executionId: "exec-effect-add" },
          deps.engine.engineRef(),
        );
      },
    },
    "vector.effect.remove": effectShapeCommand((shapeId, effectId) =>
      vectorFx.execute({ type: "RemoveEffect", shapeId, effectId })),
    "vector.effect.move": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { shapeId?: string; subjectId?: string; effectId?: string; toIndex?: number } | undefined;
        const shapeId = data?.shapeId ?? data?.subjectId ?? vectorShapeTarget();
        if (shapeId == null || data?.effectId == null || typeof data.toIndex !== "number") {
          return { success: false, error: "no shape / effect / index" };
        }
        const r = vectorFx.execute({
          type: "ReorderEffect",
          shapeId,
          effectId: data.effectId,
          toIndex: data.toIndex,
        });
        return r.ok ? { success: true } : { success: false, error: vectorFx.errorToString(r.error) };
      },
    },
    "vector.effect.set-params": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as {
          shapeId?: string;
          subjectId?: string;
          effectId?: string;
          params?: Record<string, number>;
        } | undefined;
        const shapeId = data?.shapeId ?? data?.subjectId ?? vectorShapeTarget();
        if (shapeId == null || data?.effectId == null || !data.params) {
          return { success: false, error: "no shape / effect / params" };
        }
        const r = vectorFx.execute(
          { type: "SetEffectParams", shapeId, effectId: data.effectId, params: data.params },
          { coalesceKey: `ve-params:${data.effectId}` },
        );
        return r.ok ? { success: true } : { success: false, error: vectorFx.errorToString(r.error) };
      },
    },
    "vector.effect.toggle": effectShapeCommand((shapeId, effectId) => {
      const stack = vectorFx.effectsOfShape(shapeId);
      const effect = stack.find((e) => e.id === effectId);
      if (!effect) return { ok: false, error: { kind: "UnknownEffect", id: effectId } };
      return vectorFx.execute({ type: "SetEffectEnabled", shapeId, effectId, enabled: !effect.enabled });
    }),
    "vector.effect.set-expanded": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { shapeId?: string; subjectId?: string; effectId?: string; expanded?: boolean } | undefined;
        const shapeId = data?.shapeId ?? data?.subjectId ?? vectorShapeTarget();
        if (shapeId == null || data?.effectId == null || typeof data?.expanded !== "boolean") {
          return { success: false, error: "no shape / effect / flag" };
        }
        const r = vectorFx.execute({
          type: "SetEffectExpanded",
          shapeId,
          effectId: data.effectId,
          expanded: data.expanded,
        });
        return r.ok ? { success: true } : { success: false, error: vectorFx.errorToString(r.error) };
      },
    },
    "vector.effect.apply": {
      execute(input: CommandInput): CommandResult {
        const data = input.data as { shapeId?: string; subjectId?: string; effectId?: string } | undefined;
        const shapeId = data?.shapeId ?? data?.subjectId ?? vectorShapeTarget();
        if (shapeId == null || data?.effectId == null) {
          return { success: false, error: "no shape / effect" };
        }
        const stack = vectorFx.effectsOfShape(shapeId);
        const at = stack.findIndex((e) => e.id === data.effectId);
        if (at < 0) return { success: false, error: "no such effect" };
        const hasFisheye = stack
          .slice(0, at + 1)
          .some((e) => e.enabled && e.kind === "fisheye");
        // GROUP subjects route to the group apply paths (real group copies
        // for arrays; per-member baked outlines for fisheye)
        const r = doc.isLayerGroup(shapeId)
          ? hasFisheye
            ? doc.applyFisheyeEffectOfGroup(shapeId, data.effectId)
            : doc.applyArrayEffectOfGroup(shapeId, data.effectId)
          : hasFisheye
            ? doc.applyFisheyeEffectOfShape(shapeId, data.effectId)
            : doc.applyArrayEffectOfShape(shapeId, data.effectId);
        return r.ok ? { success: true } : { success: false, error: r.error };
      },
    },

    // ---- app / shell commands ----
    "app.undo": {
      execute(): CommandResult {
        if (!undo.canUndo()) return { success: false, error: "nothing to undo" };
        undo.undo();
        return { success: true };
      },
    },
    "app.redo": {
      execute(): CommandResult {
        if (!undo.canRedo()) return { success: false, error: "nothing to redo" };
        undo.redo();
        return { success: true };
      },
    },
    "app.command-palette.open": {
      execute(): CommandResult {
        domain.eventBus.publish({ type: "app.command-palette.open" });
        return { success: true };
      },
    },
    "app.settings.open": {
      execute(): CommandResult {
        domain.eventBus.publish({ type: "app.settings.open" });
        return { success: true };
      },
    },
    // the DEV PANEL: a FLOATING dock-tree editor window outside the docking
    // tree — the toggle flips the ui.show_dev_panel setting and the docking
    // surface's dev-panel reconciler applies the visibility
    "app.toggle-dev-panel": makeDevTreeToggleHandler(domain, deps.ui, {
      get: (key, fallback) => String(settings.get(key, fallback) ?? fallback),
      set: (key, value) => settings.set(key, value),
    }),
    "app.toggle-theme": {
      execute(): CommandResult {
        const all = themes.all();
        const idx = all.findIndex((t) => t.id === themes.activeId);
        const next = all[(idx + 1) % all.length];
        themes.set_active(next.id);
        settings.set("ui.theme_id", next.id);
        applyThemeToDocument(themes, settingsReader);
        domain.eventBus.publish({ type: "app.toast", payload: { label: `theme: ${next.name}`, mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "app.set-theme": {
      execute(input: CommandInput): CommandResult {
        const { themeId } = asTheme(input.data);
        if (!themes.set_active(themeId)) return { success: false, error: "unknown theme" };
        settings.set("ui.theme_id", themeId);
        applyThemeToDocument(themes, settingsReader);
        domain.eventBus.publish({ type: "app.toast", payload: { label: `theme: ${themes.activeTheme.name}`, mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "app.reset-layout": {
      execute(): CommandResult {
        domain.eventBus.publish({ type: "app.reset-layout" });
        return { success: true };
      },
    },

    // ---- timeline (animation track editor) commands ----
    "timeline.toggle-play": {
      execute(): CommandResult {
        timeline.togglePlay();
        return { success: true };
      },
    },
    "timeline.next-key": {
      execute(): CommandResult {
        timeline.nextKey();
        return { success: true };
      },
    },
    "timeline.prev-key": {
      execute(): CommandResult {
        timeline.prevKey();
        return { success: true };
      },
    },
    "timeline.add-keyframe-track": {
      execute(): CommandResult {
        // keyframe tracks are created with their items (one per layer) —
        // the app redirects free-standing creation to the recording flow
        timeline.eventBus.publish({
          type: "app.toast",
          payload: {
            label: "keyframe tracks are created with their items — select an item and use an Animate command",
            mode: "insert" as DragMode,
          },
        });
        return { success: true };
      },
    },
    "timeline.add-clip-track": {
      execute(): CommandResult {
        // clip tracks ARE audio objects in this app → import one
        return importAudio();
      },
    },

    // ---- whole-ANIMATION management (each animation = its own complete
    // timeline; the board / 3D viewport / props docks watch the ACTIVE one) ----
    "timeline.select-animation": {
      execute(input: CommandInput): CommandResult {
        const { id } = (input.data ?? {}) as { id?: string };
        if (!id) return { success: false, error: "animation id required" };
        if (!timeline.switchAnimation(id)) {
          return { success: false, error: `unknown animation "${id}"` };
        }
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: `animation: ${timeline.activeAnimation().name}`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    "timeline.add-animation": {
      execute(input: CommandInput): CommandResult {
        const { name } = (input.data ?? {}) as { name?: string };
        timeline.addAnimation(name);
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: `animation: ${timeline.activeAnimation().name}`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    "timeline.remove-animation": {
      execute(input: CommandInput): CommandResult {
        const { id } = (input.data ?? {}) as { id?: string };
        const target = id ?? timeline.activeAnimationId;
        if (!timeline.removeAnimation(target)) {
          return { success: false, error: "the last animation cannot be removed" };
        }
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: "animation removed", mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    "timeline.rename-animation": {
      execute(input: CommandInput): CommandResult {
        const { id, name } = (input.data ?? {}) as { id?: string; name?: string };
        if (!id || !name) return { success: false, error: "id and name required" };
        timeline.renameAnimation(id, name);
        return { success: true };
      },
    },

    // ---- timeline → board animation links (the [anim] section) ----
    // Selection-driven, cross-environment: the command targets the ACTIVE
    // layer wherever the selection was made (board, layers editor, palette).
    "item.animate-x": animateCommand("x"),
    "item.animate-y": animateCommand("y"),
    "item.animate-rotation": animateCommand("rotation"),
    "item.animate-scale": animateCommand("scale"),
    "item.animate-opacity": animateCommand("opacity"),
    // Data-driven record route used by the track editor's per-property
    // sub-row buttons (targets the EXACT item that owns the track — the
    // selection-driven item.animate-* above remain for menus/palette).
    "item.animate-keyframe": {
      execute(input: CommandInput): CommandResult {
        const { layerId, property } = (input.data ?? {}) as { layerId?: string; property?: AnimProperty };
        if (!layerId || !property) return { success: false, error: "layerId and property required" };
        const r = doc.addKeyframeForLayer(layerId, property);
        if (!r.ok) return { success: false, error: r.error };
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: `recorded ${property} keyframe at ${timeline.state.playhead.toFixed(2)}s`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    // UNREGISTER a vector channel (the object-properties register dots' OFF
    // pass): remove every keyframe of one channel from the layer's item track
    "item.unregister-channel": {
      execute(input: CommandInput): CommandResult {
        const { trackId, channel } = (input.data ?? {}) as { trackId?: string; channel?: string };
        if (!trackId || !channel) return { success: false, error: "trackId and channel required" };
        const r = doc.removeChannelKeyframes(trackId, channel);
        if (!r.ok) return { success: false, error: r.error };
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: `unregistered the ${channel} channel`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    // REMOVE the keyframe of a channel AT THE PLAYHEAD (the register dots'
    // LIT click pass — the channel's other keyframes stay)
    "item.remove-keyframe": {
      execute(input: CommandInput): CommandResult {
        const { trackId, channel } = (input.data ?? {}) as { trackId?: string; channel?: string };
        if (!trackId || !channel) return { success: false, error: "trackId and channel required" };
        const r = doc.removeChannelKeyframeAtPlayhead(trackId, channel);
        if (!r.ok) return { success: false, error: r.error };
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: `removed ${channel} keyframe at ${timeline.state.playhead.toFixed(2)}s`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    // RECORD a keyframe for one SCENE OBJECT's channel (the 3D register
    // dots): position/rotation/scale axes + camera focal/fisheye — the
    // object's own scene3d track (owner "scene3d:{id}") carries it
    "scene3d.animate-keyframe": {
      execute(input: CommandInput): CommandResult {
        const { objectId, channel } = (input.data ?? {}) as { objectId?: string; channel?: string };
        if (!objectId || !channel) return { success: false, error: "objectId and channel required" };
        const r = doc.addKeyframeForSceneObject(objectId, channel as Parameters<typeof doc.addKeyframeForSceneObject>[1]);
        if (!r.ok) return { success: false, error: r.error };
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: `recorded ${channel} keyframe at ${timeline.state.playhead.toFixed(2)}s`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    "scene3d.unregister-channel": {
      execute(input: CommandInput): CommandResult {
        const { trackId, channel } = (input.data ?? {}) as { trackId?: string; channel?: string };
        if (!trackId || !channel) return { success: false, error: "trackId and channel required" };
        const r = doc.removeChannelKeyframes(trackId, channel);
        if (!r.ok) return { success: false, error: r.error };
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: `unregistered the ${channel} channel`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    // REMOVE the scene-object keyframe of a channel AT THE PLAYHEAD (the 3D
    // register dots' LIT click pass — the channel's other keyframes stay)
    "scene3d.remove-keyframe": {
      execute(input: CommandInput): CommandResult {
        const { trackId, channel } = (input.data ?? {}) as { trackId?: string; channel?: string };
        if (!trackId || !channel) return { success: false, error: "trackId and channel required" };
        const r = doc.removeChannelKeyframeAtPlayhead(trackId, channel);
        if (!r.ok) return { success: false, error: r.error };
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: `removed ${channel} keyframe at ${timeline.state.playhead.toFixed(2)}s`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    // ---- object properties ([objprops]) — the object-properties panel's
    // write path through the command pipeline ----
    "objprops.set": {
      execute(input: CommandInput): CommandResult {
        const { family, id, patch, coalesce } = (input.data ?? {}) as {
          family?: ObjectPropFamily;
          id?: string;
          patch?: ObjectVisualProps;
          coalesce?: string;
        };
        if (family !== "scene3d" && family !== "vector") {
          return { success: false, error: 'objprops.set: family must be "scene3d" or "vector"' };
        }
        if (id == null || id === "" || patch == null || typeof patch !== "object") {
          return { success: false, error: "objprops.set: no object id / patch" };
        }
        // validate the patch's keys (unknown keys are stripped, not fatal)
        const clean: ObjectVisualProps = {};
        if (patch.shading === "smooth" || patch.shading === "flat") clean.shading = patch.shading;
        if (patch.display === "wireframe" || patch.display === "solid" || patch.display === "both") {
          clean.display = patch.display;
        }
        if (patch.pathType === "straight" || patch.pathType === "bezier") clean.pathType = patch.pathType;
        if (typeof patch.fisheye === "number" && Number.isFinite(patch.fisheye)) {
          clean.fisheye = Math.max(0, Math.min(1, patch.fisheye));
        }
        // removing every key of the entry = the patch with undefined values
        const keys = Object.keys(clean) as (keyof ObjectVisualProps)[];
        if (keys.length === 0) {
          return { success: true }; // nothing valid to apply — a no-op
        }
        const r = deps.objProps.execute(
          { type: "SetProps", key: objectPropsKey(family, id), patch: clean },
          { coalesceKey: coalesce },
        );
        if (!r.ok) return { success: false, error: r.error };
        return { success: true };
      },
    },
    "item.animate-color": {
      execute(): CommandResult {
        const active = layers.state.activeId ?? layers.state.selectedIds[0] ?? null;
        if (active == null) return { success: false, error: "no item selected" };
        // Color is a GROUP (units hue / lightness / contrast / alpha) — the
        // command records the WHOLE group at the playhead, like the props
        // dock's group dot (there is no composed-fill "color" unit anymore).
        let ok = true;
        let lastError = "";
        for (const channel of ["hue", "lightness", "contrast", "alpha"] as const) {
          const r = doc.addKeyframeForLayer(active, channel);
          if (!r.ok) {
            ok = false;
            lastError = r.error ?? "";
          }
        }
        if (!ok) return { success: false, error: lastError };
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: `recorded color keyframe at ${timeline.state.playhead.toFixed(2)}s`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },

    // ---- item property commands (app-defined, cross-environment) ----
    // The SELECTION's property commands: they operate on the document's
    // object selection (layers ⇄ board mirror) regardless of which
    // environment invokes them — board right-click, layers right-click,
    // palette or shortcuts all run these handlers.
    "item.toggle-visibility": {
      execute(): CommandResult {
        const r = doc.toggleVisibilitySelected();
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },
    "item.toggle-lock": {
      execute(): CommandResult {
        const r = doc.toggleLockSelected();
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },

    // ---- audio processed-objects ----
    "audio.add": {
      execute(): CommandResult {
        return importAudio();
      },
    },
    "audio.add-demo": {
      execute(): CommandResult {
        // the INSTANT variant: a synthesized demo asset, no file picker —
        // one click restores an audio track (waveform included)
        const asset = demoAudioAsset("Demo Audio");
        const id = doc.addAudioObject({
          name: asset.name,
          duration: asset.duration,
          peaks: asset.peaks,
          start: timeline.state.playhead,
        });
        if (!id) {
          timeline.eventBus.publish({ type: "app.toast", payload: { label: "could not add audio", mode: "insert" as DragMode } });
          return { success: false, error: "add audio failed" };
        }
        timeline.eventBus.publish({ type: "app.toast", payload: { label: `audio "${asset.name}" added`, mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "audio.toggle-mute": {
      execute(input: CommandInput): CommandResult {
        const { trackId } = (input.data ?? {}) as { trackId?: string };
        if (!trackId) return { success: false, error: "no audio track" };
        const r = doc.toggleAudioMuteOfTrack(trackId);
        if (!r.ok) return { success: false, error: r.error };
        return { success: true };
      },
    },
    "audio.set-volume": {
      execute(input: CommandInput): CommandResult {
        const { trackId, value, coalesce } = (input.data ?? {}) as { trackId?: string; value?: number; coalesce?: string };
        if (!trackId || typeof value !== "number") return { success: false, error: "trackId and value required" };
        const r = doc.setAudioVolumeOfTrack(trackId, value, coalesce);
        if (!r.ok) return { success: false, error: r.error };
        return { success: true };
      },
    },
    "audio.set-pitch": {
      execute(input: CommandInput): CommandResult {
        const { trackId, value, coalesce } = (input.data ?? {}) as { trackId?: string; value?: number; coalesce?: string };
        if (!trackId || typeof value !== "number") return { success: false, error: "trackId and value required" };
        const r = doc.setAudioPitchOfTrack(trackId, value, coalesce);
        if (!r.ok) return { success: false, error: r.error };
        return { success: true };
      },
    },
    "audio.animate-keyframe": {
      execute(input: CommandInput): CommandResult {
        const { trackId, property } = (input.data ?? {}) as { trackId?: string; property?: AudioAnimProperty };
        if (!trackId || !property) return { success: false, error: "trackId and property required" };
        const r = doc.addKeyframeForAudio(trackId, property);
        if (!r.ok) return { success: false, error: r.error };
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: `recorded ${property} keyframe at ${timeline.state.playhead.toFixed(2)}s`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    "audio.remove": {
      execute(input: CommandInput): CommandResult {
        const { trackId } = (input.data ?? {}) as { trackId?: string };
        if (!trackId) return { success: false, error: "no audio track" };
        const r = doc.removeAudioOfTrack(trackId);
        if (!r.ok) return { success: false, error: r.error };
        timeline.eventBus.publish({ type: "app.toast", payload: { label: "audio removed", mode: "insert" as DragMode } });
        return { success: true };
      },
    },

    // ---- graph (nodes graph) commands ----
    "graph.add-value": {
      execute(): CommandResult {
        const p = graphPlace();
        const node = createValueGraphNode(deps.graph.nextGraphNodeId(), p.x, p.y, 1);
        const r = deps.graph.execute({ type: "AddNode", node });
        if (!r.ok) return { success: false, error: "add failed" };
        deps.engine.eventBus.publish({ type: "app.toast", payload: { label: "value node added — connect its output to drive a property", mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "graph.add-math": {
      execute(input: CommandInput): CommandResult {
        const op = (input.data as { op?: string } | undefined)?.op;
        const mathOp: MathOp = op != null && isMathOp(op) ? op : "add";
        const p = graphPlace();
        const node = createMathGraphNode(deps.graph.nextGraphNodeId(), p.x, p.y, mathOp);
        const r = deps.graph.execute({ type: "AddNode", node });
        if (!r.ok) return { success: false, error: "add failed" };
        deps.engine.eventBus.publish({ type: "app.toast", payload: { label: `${MATH_OP_LABELS[mathOp]} node added`, mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "graph.fit": {
      execute(): CommandResult {
        const actions = deps.graphActions();
        if (!actions) return { success: false, error: "no graph panel mounted" };
        actions.zoomToFit();
        return { success: true };
      },
    },
    "graph.set-value": {
      execute(input: CommandInput): CommandResult {
        const { nodeId, value, coalesce } = (input.data ?? {}) as { nodeId?: string; value?: number; coalesce?: string };
        if (!nodeId || typeof value !== "number") return { success: false, error: "nodeId and value required" };
        const node = deps.graph.state.nodes.find((n) => n.id === nodeId);
        if (!node || node.kind !== "value") return { success: false, error: "no value node" };
        const r = deps.graph.execute(
          { type: "PatchNode", id: nodeId, patch: { payload: { ...node.payload, value } } },
          { coalesceKey: coalesce },
        );
        if (!r.ok) return { success: false, error: "update failed" };
        return { success: true };
      },
    },
    "graph.set-op": {
      execute(input: CommandInput): CommandResult {
        const { nodeId, op } = (input.data ?? {}) as { nodeId?: string; op?: string };
        if (!nodeId || op == null || !isMathOp(op)) return { success: false, error: "nodeId and a valid op required" };
        const node = deps.graph.state.nodes.find((n) => n.id === nodeId);
        if (!node || node.kind !== "math") return { success: false, error: "no math node" };
        const r = deps.graph.execute(
          { type: "PatchNode", id: nodeId, patch: { name: MATH_OP_LABELS[op as MathOp], payload: { ...node.payload, op } } },
        );
        if (!r.ok) return { success: false, error: "update failed" };
        return { success: true };
      },
    },

    // ---- builder (the application builder's node palette) commands ----
    "builder.add-node": {
      execute(input: CommandInput): CommandResult {
        const kind = (input.data as { kind?: string } | undefined)?.kind;
        const def = kind != null ? builderKindOf(kind) : undefined;
        if (!def) return { success: false, error: "unknown builder node kind" };
        const p = graphPlace();
        const { inputs, outputs } = builderSocketsOf(def);
        const node: GraphNode = {
          id: deps.graph.nextGraphNodeId(),
          kind: def.kind,
          name: def.label,
          x: p.x,
          y: p.y,
          inputs,
          outputs,
          payload: { ...def.payload },
        };
        const r = deps.graph.execute({ type: "AddNode", node });
        if (!r.ok) return { success: false, error: "add failed" };
        deps.engine.eventBus.publish({
          type: "app.toast",
          payload: { label: `builder: ${def.label} node added`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },

    // ---- colors (palettes/swatches/pickers) commands ----
    // Every picker mutation is a command; palette ↔ panel (tab) bindings
    // are kept consistent inside single transactions (mediated).
    "colors.add-picker": {
      execute(): CommandResult {
        const count = deps.colors.state.palettes.length + 1;
        const paletteId = deps.colors.nextPaletteId();
        deps.engine.transactionManager.begin();
        try {
          const rPalette = deps.colors.execute({
            type: "AddPalette",
            palette: { id: paletteId, name: `Picker ${count}`, swatches: [], panelId: null },
          });
          if (!rPalette.ok) throw new Error("add failed");
          // dock the new tab: into the picker TABS GROUP when one exists,
          // beside a picker panel otherwise, at the root's end as fallback
          let tabsId: string | null = null;
          let panelId: string | null = null;
          const walk = (node: import("@shared/domain-foundation").DockNode): void => {
            if (node.type === "panel") {
              if (node.contentType === "color-picker" && panelId == null) panelId = node.id;
              return;
            }
            if (node.type === "tabs" && node.children.some((c) => c.type === "panel" && c.contentType === "color-picker")) {
              tabsId = node.id;
            }
            if (node.type === "embed") return;
            for (const child of node.children) walk(child);
          };
          walk(domain.dockingLayout.root);
          const target = tabsId ?? panelId ?? null;
          let rDock: { ok: boolean };
          if (target != null) {
            rDock = domain.executeDocking({
              type: "Tab",
              source: { kind: "new-panel", label: `Picker ${count}`, contentType: "color-picker", minW: 220, minH: 200 },
              target,
              zone: "center",
            });
          } else {
            const root = domain.dockingLayout.root;
            const last = root.type === "row" || root.type === "col"
              ? root.children[root.children.length - 1]?.id ?? root.id
              : root.id;
            rDock = domain.executeDocking({
              type: "Insert",
              source: { kind: "new-panel", label: `Picker ${count}`, contentType: "color-picker", minW: 220, minH: 200 },
              target: last,
              zone: "right",
            });
          }
          if (!rDock.ok) throw new Error("dock failed");
          // bind the palette to the new (unbound) color-picker panel
          const bound = new Set(
            deps.colors.state.palettes.map((p) => p.panelId).filter((id): id is string => id != null),
          );
          const fresh: string[] = [];
          const scan = (node: import("@shared/domain-foundation").DockNode): void => {
            if (node.type === "panel") {
              if (node.contentType === "color-picker" && !bound.has(node.id)) fresh.push(node.id);
              return;
            }
            if (node.type === "embed") return;
            for (const child of node.children) scan(child);
          };
          scan(domain.dockingLayout.root);
          if (fresh.length > 0) {
            deps.colors.execute({ type: "BindPalette", id: paletteId, panelId: fresh[fresh.length - 1] });
          }
          deps.engine.transactionManager.commit();
          return { success: true };
        } catch (err) {
          if (deps.engine.transactionManager.inTransaction()) deps.engine.transactionManager.rollback();
          return { success: false, error: err instanceof Error ? err.message : "add picker failed" };
        }
      },
    },
    "colors.remove-picker": {
      execute(input: CommandInput): CommandResult {
        const { paletteId } = (input.data ?? {}) as { paletteId?: string };
        if (!paletteId) return { success: false, error: "paletteId required" };
        const palette = deps.colors.paletteOf(paletteId);
        if (!palette) return { success: false, error: "no palette" };
        deps.engine.transactionManager.begin();
        let ok = true;
        if (palette.panelId != null) {
          const rDock = domain.executeDocking({ type: "Close", dock: palette.panelId });
          if (!rDock.ok) ok = false;
        }
        const rPalette = deps.colors.execute({ type: "RemovePalette", id: paletteId });
        if (!ok || !rPalette.ok) {
          deps.engine.transactionManager.rollback();
          return { success: false, error: "remove picker failed" };
        }
        deps.engine.transactionManager.commit();
        return { success: true };
      },
    },
    "colors.rename-picker": {
      execute(input: CommandInput): CommandResult {
        const { paletteId, name } = (input.data ?? {}) as { paletteId?: string; name?: string };
        if (!paletteId || typeof name !== "string" || name.trim().length === 0) {
          return { success: false, error: "paletteId and name required" };
        }
        const palette = deps.colors.paletteOf(paletteId);
        if (!palette) return { success: false, error: "no palette" };
        deps.engine.transactionManager.begin();
        const rName = deps.colors.execute({ type: "RenamePalette", id: paletteId, name: name.trim() });
        let rDock: { ok: boolean } = { ok: true };
        if (palette.panelId != null) {
          rDock = domain.executeDocking({ type: "SetLabel", dock: palette.panelId, label: name.trim() });
        }
        if (!rName.ok || !rDock.ok) {
          deps.engine.transactionManager.rollback();
          return { success: false, error: "rename failed" };
        }
        deps.engine.transactionManager.commit();
        return { success: true };
      },
    },
    "colors.add-swatch": {
      execute(input: CommandInput): CommandResult {
        const { paletteId, color, icon, gradient, fillType, fillAxis } = (input.data ?? {}) as {
          paletteId?: string;
          color?: string;
          icon?: string | null;
          gradient?: Array<{ position: number; color: string }> | null;
          fillType?: "solid" | "linear" | "radial" | null;
          fillAxis?: {
            start?: { x: number; y: number } | null;
            end?: { x: number; y: number } | null;
            center?: { x: number; y: number } | null;
            radius?: number | null;
            radiusEnd?: { x: number; y: number } | null;
          } | null;
        };
        if (!paletteId || typeof color !== "string") {
          return { success: false, error: "paletteId and color required" };
        }
        const hex = normalizeHexColor(color);
        if (hex == null) return { success: false, error: `invalid color "${color}"` };
        const id = deps.colors.nextSwatchId();
        const r = deps.colors.execute({
          type: "AddSwatch",
          paletteId,
          swatch: {
            id,
            color: hex,
            icon: icon ?? null,
            gradient: gradient ?? null,
            // the AUTO-DETERMINED fill type (solid / linear / radial — what
            // the fill was when saved) + the captured LOCAL geometry
            fillType: fillType ?? null,
            fillAxis: fillAxis ?? null,
          },
        });
        if (!r.ok) return { success: false, error: "add swatch failed" };
        deps.engine.eventBus.publish({
          type: "app.toast",
          payload: { label: r.outcome.label, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    "colors.remove-swatch": {
      execute(input: CommandInput): CommandResult {
        const { paletteId, swatchId } = (input.data ?? {}) as { paletteId?: string; swatchId?: string };
        if (!paletteId || !swatchId) return { success: false, error: "paletteId and swatchId required" };
        const r = deps.colors.execute({ type: "RemoveSwatch", paletteId, swatchId });
        return r.ok ? { success: true } : { success: false, error: "remove swatch failed" };
      },
    },
    "colors.move-swatch": {
      execute(input: CommandInput): CommandResult {
        const { paletteId, id, beforeId } = (input.data ?? {}) as { paletteId?: string; id?: string; beforeId?: string | null };
        if (!paletteId || !id) return { success: false, error: "paletteId and id required" };
        const r = deps.colors.execute({ type: "MoveSwatch", paletteId, swatchId: id, beforeId: beforeId ?? null });
        return r.ok ? { success: true } : { success: false, error: "move swatch failed" };
      },
    },
    "colors.set-swatch-icon": {
      execute(input: CommandInput): CommandResult {
        const { paletteId, swatchId, icon } = (input.data ?? {}) as { paletteId?: string; swatchId?: string; icon?: string | null };
        if (!paletteId || !swatchId) return { success: false, error: "paletteId and swatchId required" };
        const r = deps.colors.execute({ type: "SetSwatchIcon", paletteId, swatchId, icon: icon ?? null });
        return r.ok ? { success: true } : { success: false, error: "set icon failed" };
      },
    },
    "colors.set-current": {
      execute(input: CommandInput): CommandResult {
        const { color, coalesce } = (input.data ?? {}) as { color?: string; coalesce?: string };
        if (typeof color !== "string") return { success: false, error: "color required" };
        const hex = normalizeHexColor(color);
        if (hex == null) return { success: false, error: `invalid color "${color}"` };
        setCurrentColor(hex);
        // a non-swatch color source clears the active-swatch identity ring
        // (a swatch click re-sets it AFTER its write — see colors-panel)
        setActiveSwatch(null);
        return applyCurrentColorToShapes(hex, coalesce);
      },
    },
    // A FULL-COLOR editor write (the wheel / circle marker): h/s/l come from
    // the given PURE hex — or, when the editor attached its EXACT HSV floats
    // (the wheel's pointer geometry), from those (no hex round-trip → no
    // quantization wobble between editors) — CONTRAST IS PRESERVED (the
    // independence contract — a hue drag never resets the contrast slider);
    // the composed projection lands on the selection.
    "colors.set-pure": {
      execute(input: CommandInput): CommandResult {
        const { color, coalesce, hsv } = (input.data ?? {}) as {
          color?: string;
          coalesce?: string;
          hsv?: { h: number; s: number; v: number };
        };
        if (typeof color !== "string") return { success: false, error: "color required" };
        const hex = normalizeHexColor(color);
        if (hex == null) return { success: false, error: `invalid color "${color}"` };
        setPureColorHex(hex, hsv);
        setActiveSwatch(null);
        return applyCurrentColorToShapes(getCurrentColor(), coalesce);
      },
    },
    // A SINGLE-DIMENSION editor write (the ranges' sliders): ONLY the
    // patched prop fields change; the composed projection lands on the
    // selection.
    "colors.set-props": {
      execute(input: CommandInput): CommandResult {
        const { patch, coalesce } = (input.data ?? {}) as {
          patch?: { h?: number; s?: number; l?: number; contrast?: number };
          coalesce?: string;
        };
        if (patch == null || typeof patch !== "object") {
          return { success: false, error: "patch required" };
        }
        setColorProps(patch);
        return applyCurrentColorToShapes(getCurrentColor(), coalesce);
      },
    },
    "colors.set-alpha": {
      execute(input: CommandInput): CommandResult {
        const { alpha, coalesce } = (input.data ?? {}) as { alpha?: number; coalesce?: string };
        if (typeof alpha !== "number" || !Number.isFinite(alpha)) {
          return { success: false, error: "alpha required (0–1)" };
        }
        // the alpha is COLOR-SYSTEM state (like the current color itself —
        // transient, not persisted, no history entry; the shapes own their
        // colors, the swatches own the saved ones)
        setCurrentColorAlpha(alpha);
        // ...AND it APPLIES to the selection: the fill's transparency rides
        // the layer visual's opacity (the registry's alpha unit composes
        // onto the very same channel) — so dragging the alpha range visibly
        // fades the selected shapes, undoable + coalesced per gesture.
        // Nothing selected → the color-system state alone changes (the
        // store keeps the alpha for the next selection).
        if (layers.state.selectedIds.length > 0) {
          const applied = doc.setOpacityOnSelected(alpha * 100, coalesce);
          if (!applied.ok) return { success: false, error: applied.error };
        }
        return { success: true };
      },
    },
    "colors.set-gradient": {
      execute(input: CommandInput): CommandResult {
        const { stops, coalesce, shading, axis } = (input.data ?? {}) as {
          stops?: Array<{ id?: string; position: number; color: string }> | null;
          coalesce?: string;
          shading?: ShadingType;
          axis?: {
            start?: { x: number; y: number } | null;
            end?: { x: number; y: number } | null;
            center?: { x: number; y: number } | null;
            radius?: number | null;
            radiusEnd?: { x: number; y: number } | null;
          };
        };
        const layerId = doc.singleSelectedLayerId();
        if (layerId == null) return { success: false, error: "no shape selected" };
        // the FULL fill application (a saved gradient SWATCH — the shading
        // model + stops + the captured LOCAL axis geometry ride ONE
        // transaction; the fill-mode switch conversion runs with it)
        const validShading = shading === "linear" || shading === "radial" || shading === "solid";
        if (shading != null && validShading && Array.isArray(stops) && stops.length >= 2) {
          const r = doc.setShapeGradientFill(
            layerId,
            {
              shading,
              stops: stops.map((s) => ({ position: Number(s.position), color: String(s.color) })),
              axis,
            },
            coalesce,
          );
          if (!r.ok) return { success: false, error: r.error };
          return { success: true };
        }
        const applying = Array.isArray(stops) && stops.length > 0;
        // applying a gradient makes the shading LINEAR unless the user chose
        // radial explicitly (an explicit "solid" from set-solid is unwound —
        // a gradient + solid shading is contradictory); the engine's
        // absent-shading rule covers the common conversion already
        if (applying && doc.shapeShadingOfLayer(layerId) === "solid") {
          deps.engine.transactionManager.begin();
          const rShading = doc.setShapeShading(layerId, "linear");
          const r = doc.setShapeGradientOfLayer(
            layerId,
            Array.isArray(stops)
              ? stops.map((s) => ({ id: s.id, position: Number(s.position), color: String(s.color) }))
              : null,
            coalesce,
          );
          if (!rShading.ok || !r.ok) {
            deps.engine.transactionManager.rollback();
            return { success: false, error: "set gradient failed" };
          }
          deps.engine.transactionManager.commit();
          return { success: true };
        }
        const r = doc.setShapeGradientOfLayer(
          layerId,
          Array.isArray(stops)
            ? stops.map((s) => ({ id: s.id, position: Number(s.position), color: String(s.color) }))
            : null,
          coalesce,
        );
        return r.ok ? { success: true } : { success: false, error: r.error };
      },
    },
    "colors.set-shading": {
      execute(input: CommandInput): CommandResult {
        const { shading } = (input.data ?? {}) as { shading?: ShadingType };
        if (shading !== "solid" && shading !== "linear" && shading !== "radial") {
          return { success: false, error: "shading must be solid, linear or radial" };
        }
        // applies to EVERY selected layer (like the other fill writes)
        const sel = layers.state.selectedIds;
        const selectedLayers = layers.state.nodes.filter(
          (n) => sel.includes(n.id) && n.kind === "layer",
        );
        if (selectedLayers.length === 0) return { success: false, error: "no shape selected" };
        deps.engine.transactionManager.begin();
        for (const node of selectedLayers) {
          // GRADIENT → SOLID: the ACTIVE (highlighted) ramp thumb / gradient
          // point's color is the color to switch to — the solid fill becomes
          // COMPLETELY that color (the ramp keeps pointing at it while the
          // gradient goes dormant)
          if (shading === "solid") {
            const gradient = doc.selectedShapeGradient(node.id);
            if (gradient != null && gradient.length >= 2) {
              const active = getActiveGradientStop();
              const index =
                active && active.layerId === node.id
                  ? Math.max(0, Math.min(active.index, gradient.length - 1))
                  : 0;
              const r = doc.setShapeColorOfLayer(node.id, gradient[index].color);
              if (!r.ok) {
                deps.engine.transactionManager.rollback();
                return { success: false, error: r.error };
              }
              setCurrentColor(gradient[index].color);
            }
          }
          const r = doc.setShapeShading(node.id, shading);
          if (!r.ok) {
            deps.engine.transactionManager.rollback();
            return { success: false, error: r.error };
          }
          // SOLID → GRADIENT on an ANIMATED track: convert the recorded
          // solid-color keyframes to the gradient model (the fill-mode
          // switch must switch in the animation system too — keyframes
          // saved as a solid color become flat-gradient keyframes with the
          // highest point count and interpolated local positions)
          if (shading !== "solid") {
            doc.convertSolidKeyframesToGradient(node.id);
          }
        }
        // a solid shading processes the shape's own fill — no gradient stop
        // is active (switching back re-activates stop 0 through the
        // composition's selection sync)
        if (shading === "solid") setActiveGradientStop(null);
        deps.engine.transactionManager.commit();
        layers.eventBus.publish({
          type: "app.toast",
          payload: { label: `${shading} shading`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    },
    "colors.activate-stop": {
      execute(input: CommandInput): CommandResult {
        const { index } = (input.data ?? {}) as { index?: number };
        if (typeof index !== "number" || !Number.isInteger(index) || index < 0) {
          return { success: false, error: "index required" };
        }
        const layerId = doc.singleSelectedLayerId();
        const stops = doc.selectedShapeGradient(layerId);
        if (layerId == null || stops == null) return { success: true };
        const i = Math.min(index, stops.length - 1);
        setActiveGradientStop({ layerId, index: i }, stops[i].color);
        return { success: true };
      },
    },
    "colors.set-solid": {
      execute(): CommandResult {
        const layerId = doc.singleSelectedLayerId();
        if (layerId == null) return { success: false, error: "no shape selected" };
        const color = getCurrentColor();
        deps.engine.transactionManager.begin();
        const rShading = doc.setShapeShading(layerId, "solid");
        const rClear = doc.setShapeGradientOfLayer(layerId, null);
        const rColor = doc.setShapeColorOfLayer(layerId, color);
        if (!rShading.ok || !rClear.ok || !rColor.ok) {
          deps.engine.transactionManager.rollback();
          return { success: false, error: "set solid failed" };
        }
        deps.engine.transactionManager.commit();
        setActiveGradientStop(null);
        layers.eventBus.publish({ type: "app.toast", payload: { label: "solid fill", mode: "insert" as DragMode } });
        return { success: true };
      },
    },

    // ---- board (2D canvas) commands ----
    "board.add-circle": addShapeCommand("circle"),
    "board.add-rect": addShapeCommand("rect"),
    "board.add-triangle": addShapeCommand("triangle"),
    "board.delete-selected": {
      execute(): CommandResult {
        const ids = [...board.state.selectedIds];
        if (ids.length === 0) return { success: false, error: "no shapes selected" };
        const r = board.execute({ type: "RemoveShapes", ids });
        if (!r.ok) return { success: false, error: "remove failed" };
        board.eventBus.publish({ type: "app.toast", payload: { label: `${ids.length} shape(s) removed`, mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "board.fit-all": fitCommand("all"),
    "board.fit-selection": fitCommand("selection"),
    "board.clear-selection": {
      execute(): CommandResult {
        board.mutate((s) => {
          s.selectedIds = [];
        });
        return { success: true };
      },
    },

    // ---- board ALIGNMENT / DISTRIBUTION / JUSTIFY commands (the board
    // foundation's layout mechanisms — alignment, space distribution and the
    // justify row/column layout, all over the current selection) ----
    "board.align-left": alignCommand("left", "aligned left"),
    "board.align-h-center": alignCommand("center-h", "aligned horizontally centered"),
    "board.align-right": alignCommand("right", "aligned right"),
    "board.align-top": alignCommand("top", "aligned top"),
    "board.align-v-center": alignCommand("center-v", "aligned vertically centered"),
    "board.align-bottom": alignCommand("bottom", "aligned bottom"),
    "board.distribute-h": distributeCommand("horizontal", "distributed horizontally"),
    "board.distribute-v": distributeCommand("vertical", "distributed vertically"),
    "board.justify-row": justifyCommand("row", "justified as a row"),
    "board.justify-column": justifyCommand("column", "justified as a column"),

    // ---- board SELECTION / GRID / MINIMAP toggles (the tools dock's icon
    // command groups; transient domain mutations through board.mutate —
    // NO history entries, the same channel the board's own view/selection
    // writes use) ----
    "board.select-all": {
      execute(): CommandResult {
        const ids = board.state.items.map((it) => it.id);
        board.mutate((s) => {
          s.selectedIds = ids;
        });
        board.eventBus.publish({ type: "app.toast", payload: { label: `${ids.length} shape(s) selected`, mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "board.invert-selection": {
      execute(): CommandResult {
        const selected = new Set(board.state.selectedIds);
        const ids = board.state.items.filter((it) => !selected.has(it.id)).map((it) => it.id);
        board.mutate((s) => {
          s.selectedIds = ids;
        });
        board.eventBus.publish({ type: "app.toast", payload: { label: `${ids.length} shape(s) selected`, mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "board.toggle-grid": gridToggleCommand(),
    "board.grid-dots": gridModeCommand("dots", "grid: dots"),
    "board.grid-lines": gridModeCommand("lines", "grid: lines"),
    "board.toggle-minimap": {
      execute(): CommandResult {
        // flips the `board.minimap_visible` app setting through the SAME
        // writer the settings panel uses — the write publishes
        // app.settings.changed, so the live board views re-render and the
        // overlay appears/disappears immediately (no reload)
        const show = settings.get("board.minimap_visible", "true" as string) === "false";
        ui.settingsWriter().set("board.minimap_visible", show ? "true" : "false");
        board.eventBus.publish({ type: "app.toast", payload: { label: show ? "minimap shown" : "minimap hidden", mode: "insert" as DragMode } });
        return { success: true };
      },
    },

    // ---- layers (layer-tree editor) commands ----
    // EVERY layer mutation is a command (layers are objects); the panel,
    // the palette, the context menu and shortcuts all run these handlers.
    "layers.add": {
      execute(input: CommandInput): CommandResult {
        const type = (input.data as { shapeType?: string } | undefined)?.shapeType;
        const shapeType: ShapeType = type === "circle" || type === "triangle" ? type : "rect";
        const id = doc.addShapeLayer(shapeType);
        if (!id) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: "could not add layer", mode: "insert" as DragMode } });
          return { success: false, error: "add layer failed" };
        }
        return { success: true };
      },
    },
    "layers.add-rect": addLayerCommand("rect"),
    "layers.add-circle": addLayerCommand("circle"),
    "layers.add-triangle": addLayerCommand("triangle"),
    "layers.group-selected": {
      execute(): CommandResult {
        const r = layers.groupSelection();
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        layers.eventBus.publish({ type: "app.toast", payload: { label: "grouped", mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "layers.ungroup-selected": {
      execute(): CommandResult {
        const r = layers.ungroupSelection();
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        layers.eventBus.publish({ type: "app.toast", payload: { label: "ungrouped", mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "layers.delete-selected": {
      execute(): CommandResult {
        const r = doc.deleteSelectedLayers();
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        layers.eventBus.publish({ type: "app.toast", payload: { label: "layers deleted", mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "layers.move": {
      execute(input: CommandInput): CommandResult {
        const { id, parentId, beforeId } = asLayerMove(input.data);
        if (!id) return { success: false, error: "no layer to move" };
        const r = doc.executeLayerTreeOp({ type: "MoveNode", id, parentId, beforeId });
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },
    "layers.move-up": {
      execute(): CommandResult {
        const r = doc.moveSelectedLayersBy(-1);
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },
    "layers.move-down": {
      execute(): CommandResult {
        const r = doc.moveSelectedLayersBy(1);
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },
    "layers.toggle-expanded": {
      execute(input: CommandInput): CommandResult {
        const { nodeId, expanded } = asLayerExpand(input.data);
        if (!nodeId) return { success: false, error: "no group" };
        const r = doc.setExpandedOf(nodeId, expanded);
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },
    "layers.toggle-visibility": {
      execute(input: CommandInput): CommandResult {
        const { nodeId } = asLayerNode(input.data);
        const r = nodeId ? doc.toggleVisibilityOf(nodeId) : doc.toggleVisibilitySelected();
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },
    "layers.toggle-lock": {
      execute(input: CommandInput): CommandResult {
        const { nodeId } = asLayerNode(input.data);
        const r = nodeId ? doc.toggleLockOf(nodeId) : doc.toggleLockSelected();
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },
    "layers.rename": {
      execute(input: CommandInput): CommandResult {
        const { name } = asLayerRename(input.data);
        const r = doc.renameSelected(name);
        if (!r.ok) return { success: false, error: r.error };
        return { success: true };
      },
    },
    "layers.set-opacity": {
      execute(input: CommandInput): CommandResult {
        const { value, coalesce } = asLayerOpacity(input.data);
        const r = doc.setOpacityOnSelected(value, coalesce);
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },
    "layers.set-blend": {
      execute(input: CommandInput): CommandResult {
        const { value } = asLayerBlend(input.data);
        const r = doc.setBlendModeOnSelected(value as LayerBlendMode);
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },
    "layers.set-color-tag": {
      execute(input: CommandInput): CommandResult {
        const { value } = asLayerColorTag(input.data);
        const r = doc.setColorTagOnSelected(value ?? null);
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },
    "layers.toggle-label": {
      execute(input: CommandInput): CommandResult {
        const { label } = asLayerLabel(input.data);
        if (!label) return { success: false, error: "no label" };
        const r = doc.toggleLabelOnSelected(label);
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },
    "layers.clear-labels": {
      execute(): CommandResult {
        const r = doc.clearLabelsOnSelected();
        if (!r.ok) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        return { success: true };
      },
    },

    // ---- document (source of truth) commands ----
    "document.export": {
      execute(): CommandResult {
        mountDocumentDialog({
          mode: "export",
          text: doc.exportDocument(),
          onClose: () => undefined,
        });
        return { success: true };
      },
    },
    "document.import": {
      execute(): CommandResult {
        mountDocumentDialog({
          mode: "import",
          text: doc.documentText,
          onImport: (text) => {
            const r = doc.importDocument(text);
            if (r.ok) {
              domain.eventBus.publish({ type: "app.toast", payload: { label: "document imported", mode: "insert" as DragMode } });
            }
            return r;
          },
          onClose: () => undefined,
        });
        return { success: true };
      },
    },
    "document.reset": {
      execute(): CommandResult {
        const r = doc.resetDocument();
        if (!r.ok) return { success: false, error: r.error };
        domain.eventBus.publish({ type: "app.toast", payload: { label: "document reset", mode: "insert" as DragMode } });
        return { success: true };
      },
    },

    // ---- CROSS-DOCK REVEAL commands (the context menu's relations
    //      category): the selected shape/layer as a processing item in its
    //      other docks ----
    ...revealCommand("reveal.in-layers", "layers", "Layers"),
    ...revealCommand("reveal.in-color-wheel", "color-wheel", "Color Wheel"),
    ...revealCommand("reveal.in-node-graph", "node-graph", "Node Graph"),
    // …and the 3D-selection family: the selected scene object as a
    // processing item in ITS docks (viewport / outliner)
    ...revealSceneCommand("reveal.in-3d-viewport", "scene-3d", "3D Viewport"),
    ...revealSceneCommand("reveal.in-scene-tree", "scene-tree", "Scene Tree"),
    ...revealSceneCommand("reveal.in-scene-modifiers", "scene-modifiers", "3D Modifiers"),
    ...revealCommand("reveal.in-vector-effects", "vector-effects", "Vector Effects"),
  };

  /** Find the first dock of a content type in the CURRENT layout (looking
   *  through tab groups — remembering the owning group + tab index so the
   *  reveal can ACTIVATE the tab before focusing). */
  function findDockOfType(
    contentType: ContentType,
  ): { dockId: DockId; groupId: DockId | null; tabIndex: number | null } | null {
    const walk = (
      node: DockNode,
      group: { groupId: DockId; tabIndex: number } | null,
    ): { dockId: DockId; groupId: DockId | null; tabIndex: number | null } | null => {
      switch (node.type) {
        case "panel":
        case "embed":
          return node.contentType === contentType
            ? { dockId: node.id, groupId: group?.groupId ?? null, tabIndex: group?.tabIndex ?? null }
            : null;
        case "tabs": {
          for (let i = 0; i < node.children.length; i++) {
            const found = walk(node.children[i], { groupId: node.id, tabIndex: i });
            if (found) return found;
          }
          return null;
        }
        case "row":
        case "col": {
          for (const child of node.children) {
            const found = walk(child, null);
            if (found) return found;
          }
          return null;
        }
        default:
          return null;
      }
    };
    return walk(domain.dockingLayout.root, null);
  }

  // ---- scene-3d (world) command factories ----

  /** Toast helper through the shared event bus. */
  function sceneToast(label: string): void {
    world3d.eventBus.publish({ type: "app.toast", payload: { label, mode: "insert" as DragMode } });
  }

  /** The vector-effects subject: the last selected board shape that still
   *  exists (the effects panel shows the same subject). */
  function vectorShapeTarget(): string | null {
    // the OBJECT selection (layers) — a selected GROUP is a fully-recognized
    // effects subject (its stack folds over every member shape)
    const sel = layers.state.selectedIds;
    for (let i = sel.length - 1; i >= 0; i--) {
      const node = layers.state.nodes.find((n) => n.id === sel[i]);
      if (!node) continue;
      if (node.kind === "group") return node.id;
      if (board.state.items.some((it) => it.id === node.id)) return node.id;
    }
    return null;
  }

  /** Gizmo-mode command factory (needs a live viewport). */
  function gizmoModeCommand(mode: "translate" | "rotate" | "scale"): CommandHandler {
    return {
      execute(): CommandResult {
        const actions = viewportActions();
        if (!actions) return { success: false, error: "no 3D viewport mounted" };
        actions.setGizmoMode(mode);
        return { success: true };
      },
    };
  }

  /** Modifier-object command factory: resolves the target from the input
   *  (the effects panel sends {subjectId, effectId}; direct callers send
   *  {objectId, modifierId}; both fall back to the ACTIVE object). */
  function modifierObjectCommand(
    run: (objectId: string, modifierId: string) =>
      | { ok: true; outcome: { label: string } }
      | { ok: false; error: { kind: string } & Record<string, unknown> },
  ): CommandHandler {
    return {
      execute(input: CommandInput): CommandResult {
        const data = input.data as
          | { objectId?: string; subjectId?: string; modifierId?: string; effectId?: string }
          | undefined;
        const objectId = data?.objectId ?? data?.subjectId ?? world3d.state.activeId;
        const modifierId = data?.modifierId ?? data?.effectId;
        if (objectId == null || modifierId == null) {
          return { success: false, error: "no object / modifier" };
        }
        const r = run(objectId, modifierId);
        if (!r.ok) {
          const message = world3d.errorToString(r.error as never);
          sceneToast(message);
          return { success: false, error: message };
        }
        sceneToast(r.outcome.label);
        return { success: true };
      },
    };
  }

  /** Vector-effect command factory: resolves the target from the input
   *  (the effects panel sends {subjectId, effectId}; direct callers may send
   *  {shapeId, effectId}; both fall back to the selected board shape). */
  function effectShapeCommand(
    run: (shapeId: string, effectId: string) =>
      | { ok: true; outcome: { label: string } }
      | { ok: false; error: { kind: string } & Record<string, unknown> },
  ): CommandHandler {
    return {
      execute(input: CommandInput): CommandResult {
        const data = input.data as
          | { shapeId?: string; subjectId?: string; effectId?: string }
          | undefined;
        const shapeId = data?.shapeId ?? data?.subjectId ?? vectorShapeTarget();
        if (shapeId == null || data?.effectId == null) {
          return { success: false, error: "no shape / effect" };
        }
        const r = run(shapeId, data.effectId);
        if (!r.ok) {
          const message = vectorFx.errorToString(r.error as never);
          board.eventBus.publish({ type: "app.toast", payload: { label: message, mode: "insert" as DragMode } });
          return { success: false, error: message };
        }
        return { success: true };
      },
    };
  }

  /** Floor-sitting spawn Z for a kind (objects rest on the grid). */
  function spawnZ(kind: SceneObjectKind, sizeZ: number): number {
    switch (kind) {
      case "plane":
        return 0.01;
      case "empty":
        return 0;
      default:
        return sizeZ / 2;
    }
  }

  /** Add-object command factory: creates the object at the world origin
   *  (resting on the floor), selects it, parents it under the ACTIVE object
   *  when exactly one is selected (outliner-driven parenting), else at the
   *  scene root. */
  function addSceneObjectCommand(kind: SceneObjectKind): CommandHandler {
    return {
      execute(): CommandResult {
        const sel = world3d.state.selectedIds;
        const active = world3d.state.activeId;
        const parent = sel.length === 1 && active != null ? active : null;
        const draft = world3d.draftObject(kind, parent);
        draft.transform.position = {
          x: 0,
          y: 0,
          z: spawnZ(kind, draft.size.z),
        };
        const r = world3d.execute({ type: "AddObject", object: draft, select: true });
        if (!r.ok) {
          sceneToast(world3d.errorToString(r.error));
          return { success: false, error: world3d.errorToString(r.error) };
        }
        sceneToast(r.outcome.label);
        return { success: true };
      },
    };
  }

  /** Duplicate the selection (whole subtrees, new ids, offset on +X) in ONE
   *  transaction; selects the new roots. */
  function duplicateSceneSelection(): CommandResult {
    const objects = world3d.state.objects;
    const sel = world3d.state.selectedIds;
    if (sel.length === 0) return { success: false, error: "no scene objects selected" };
    // topmost selected ids (skip descendants of other selected ids)
    const tops = sel.filter((id) => !sel.some((other) => other !== id && isSceneDescendantOf(objects, id, other)));
    const clones: Array<{ id: string; parentId: string | null }> = [];
    world3d.beginTransaction();
    try {
      for (const top of tops) {
        const source = objects.find((o) => o.id === top);
        if (!source) continue;
        const idMap = new Map<string, string>();
        const rootId = world3d.nextObjectId();
        idMap.set(top, rootId);
        const subtree = sceneDescendantsOf(objects, top);
        for (const desc of subtree) idMap.set(desc.id, world3d.nextObjectId());
        const emit = (id: string, isRoot: boolean): void => {
          const object = objects.find((o) => o.id === id);
          if (!object) return;
          const clone = structuredClone(object);
          clone.id = idMap.get(id)!;
          clone.name = isRoot ? `${object.name} copy` : object.name;
          clone.parentId = isRoot ? object.parentId : idMap.get(object.parentId ?? "") ?? null;
          if (isRoot) {
            clone.transform.position = vec3Add(clone.transform.position, vec3(0.75, 0.75, 0));
          }
          const r = world3d.execute({ type: "AddObject", object: clone });
          if (!r.ok) throw new Error(world3d.errorToString(r.error));
          if (isRoot) clones.push({ id: clone.id, parentId: clone.parentId });
        };
        emit(top, true);
        for (const desc of subtree) emit(desc.id, false);
      }
    } catch (err) {
      world3d.rollbackTransaction();
      const message = err instanceof Error ? err.message : String(err);
      sceneToast(message);
      return { success: false, error: message };
    }
    world3d.commitTransaction();
    world3d.setSelection(clones.map((c) => c.id), clones[0]?.id ?? null);
    sceneToast(`duplicated ${clones.length} object(s)`);
    return { success: true };
  }

  /** Resolve a command input's target object id (input id or the active
   *  selection). */
  function sceneTargetId(data: unknown): string | null {
    if (data != null && typeof data === "object" && "id" in data) {
      const id = (data as { id?: unknown }).id;
      if (typeof id === "string" && world3d.state.objects.some((o) => o.id === id)) return id;
    }
    return world3d.state.activeId;
  }

  /** View-preset command factory (front / right / top / user …). */
  function sceneViewPresetCommand(preset: "front" | "right" | "top" | "user"): CommandHandler {
    return {
      execute(): CommandResult {
        const actions = viewportActions();
        if (actions) {
          actions.viewPreset(preset);
          return { success: true };
        }
        // no viewport mounted: mutate the persisted camera directly
        const table: Record<typeof preset, { azimuth: number; elevation: number }> = {
          front: { azimuth: -90, elevation: 0 },
          right: { azimuth: 0, elevation: 0 },
          top: { azimuth: -90, elevation: 89.9 },
          user: { azimuth: 45, elevation: 30 },
        };
        const { azimuth, elevation } = table[preset];
        world3d.mutate((s) => {
          s.view = { ...s.view, azimuth, elevation };
        });
        return { success: true };
      },
    };
  }

  /** Frame command factory (selected / all) — computes through the domain
   *  bounds math when no live viewport exists. */
  function sceneFrameCommand(which: "selected" | "all"): CommandHandler {
    return {
      execute(): CommandResult {
        const ids = which === "selected" ? world3d.state.selectedIds : undefined;
        if (ids != null && ids.length === 0) {
          sceneToast("no scene objects selected");
          return { success: false, error: "no scene objects selected" };
        }
        const actions = viewportActions();
        if (actions) {
          actions.frame(ids);
          return { success: true };
        }
        const box = sceneBounds(world3d.state.objects, ids);
        if (!box) {
          world3d.mutate((s) => {
            s.view = { ...s.view, target: vec3(0, 0, 0), distance: 14 };
          });
          return { success: true };
        }
        const center = vec3Add(box.min, vec3((box.max.x - box.min.x) / 2, (box.max.y - box.min.y) / 2, (box.max.z - box.min.z) / 2));
        const distance = framingDistance(box, world3d.state.view.fov);
        world3d.mutate((s) => {
          s.view = { ...s.view, target: center, distance };
        });
        return { success: true };
      },
    };
  }

  /** One 3D-selection reveal command: focus (and tab-activate) the first
   *  dock of the content type, then frame the selection when the target is
   *  the viewport. */
  function revealSceneCommand(
    commandId: string,
    contentType: ContentType,
    label: string,
  ): Record<string, CommandHandler> {
    return {
      [commandId]: {
        execute(): CommandResult {
          const active = world3d.state.activeId;
          if (active == null) return { success: false, error: "no scene object selected" };
          const found = findDockOfType(contentType);
          if (!found) return { success: false, error: `no ${label} dock open` };
          if (found.groupId != null && found.tabIndex != null) {
            ui.setActiveTab(found.groupId, found.tabIndex);
          }
          ui.setFocused(found.dockId);
          if (contentType === "scene-3d") {
            const actions = viewportActions();
            actions?.frame(world3d.state.selectedIds);
          }
          return { success: true };
        },
      },
    };
  }

  /** One reveal command: focus (and tab-activate) the first dock of the
   *  content type; the mirrored layer⇄board selection drives what it shows. */
  function revealCommand(
    commandId: string,
    contentType: ContentType,
    label: string,
  ): Record<string, CommandHandler> {
    return {
      [commandId]: {
        execute(): CommandResult {
          const active = layers.state.activeId;
          if (active == null) return { success: false, error: "no layer selected" };
          const found = findDockOfType(contentType);
          if (!found) return { success: false, error: `no ${label} dock open` };
          if (found.groupId != null && found.tabIndex != null) {
            ui.setActiveTab(found.groupId, found.tabIndex);
          }
          ui.setFocused(found.dockId);
          return { success: true };
        },
      },
    };
  }

  /** Add-shape command factory — needs a mounted board view for placement. */
  function addShapeCommand(type: ShapeType): CommandHandler {
    return {
      execute(): CommandResult {
        const actions = boardActions();
        if (!actions) {
          board.eventBus.publish({ type: "app.toast", payload: { label: "open a Board panel first", mode: "insert" as DragMode } });
          return { success: false, error: "no board view mounted" };
        }
        actions.addShapeAtCenter(type);
        return { success: true };
      },
    };
  }

  /** Add-layer command factory — creates a shape layer through the document
   *  engine (single transaction: layer + visual + board shape). */
  function addLayerCommand(type: ShapeType): CommandHandler {
    return {
      execute(): CommandResult {
        const id = doc.addShapeLayer(type);
        if (!id) {
          layers.eventBus.publish({ type: "app.toast", payload: { label: "could not add layer", mode: "insert" as DragMode } });
          return { success: false, error: "add layer failed" };
        }
        return { success: true };
      },
    };
  }

  /** Animate-command factory — RECORDS a keyframe for the ACTIVE layer's
   *  property at the current playhead on the layer's item track
   *  (selection-driven; works from any environment — the board, the layers
   *  editor, the palette or the context menu). An existing keyframe at the
   *  playhead is re-recorded; scrubbing then moves the board item through
   *  that property's keyframes. */
  function animateCommand(property: AnimProperty): CommandHandler {
    return {
      execute(): CommandResult {
        const active = layers.state.activeId;
        if (active == null) {
          timeline.eventBus.publish({ type: "app.toast", payload: { label: "select a layer first", mode: "insert" as DragMode } });
          return { success: false, error: "no active layer" };
        }
        const r = doc.addKeyframeForLayer(active, property);
        if (!r.ok) {
          timeline.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" as DragMode } });
          return { success: false, error: r.error };
        }
        timeline.eventBus.publish({
          type: "app.toast",
          payload: { label: `recorded ${property} keyframe at ${timeline.state.playhead.toFixed(2)}s`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    };
  }

  /** Audio import command body — the async file-picker boundary; the
   *  mediated creation then runs as its own command-shaped transaction
   *  (single undo group). */
  function importAudio(): CommandResult {
    void pickAudioFile().then((asset) => {
      if (!asset) return;
      const id = doc.addAudioObject({
        name: asset.name,
        duration: asset.duration,
        peaks: asset.peaks,
        start: timeline.state.playhead,
      });
      if (id) {
        timeline.eventBus.publish({ type: "app.toast", payload: { label: `audio "${asset.name}" added`, mode: "insert" as DragMode } });
      } else {
        timeline.eventBus.publish({ type: "app.toast", payload: { label: "could not add audio", mode: "insert" as DragMode } });
      }
    });
    return { success: true };
  }

  /** Zoom-to-fit command factory — needs a mounted board view. */
  function fitCommand(which: "all" | "selection"): CommandHandler {
    return {
      execute(): CommandResult {
        const actions = boardActions();
        if (!actions) {
          board.eventBus.publish({ type: "app.toast", payload: { label: "open a Board panel first", mode: "insert" as DragMode } });
          return { success: false, error: "no board view mounted" };
        }
        if (which === "all") actions.zoomToFit();
        else actions.zoomToFitSelection();
        return { success: true };
      },
    };
  }

  /** One board-layout command: runs a selection layout operation (align /
   *  distribute / justify — the board foundation's mechanisms), toasts the
   *  outcome and surfaces the typed error when the selection is too small. */
  function boardLayoutCommand(
    run: () => { ok: true } | { ok: false; error: unknown },
    toastLabel: string,
  ): CommandHandler {
    return {
      execute(): CommandResult {
        const r = run();
        if (!r.ok) {
          const error = boardErrorToString(r.error as Parameters<typeof boardErrorToString>[0]);
          board.eventBus.publish({ type: "app.toast", payload: { label: error, mode: "insert" as DragMode } });
          return { success: false, error };
        }
        board.eventBus.publish({ type: "app.toast", payload: { label: toastLabel, mode: "insert" as DragMode } });
        return { success: true };
      },
    };
  }

  /** Alignment command factory (the board foundation's Align operation). */
  function alignCommand(alignType: AlignType, toastLabel: string): CommandHandler {
    return boardLayoutCommand(() => board.alignSelection(alignType), toastLabel);
  }

  /** Space-distribution command factory (the Distribute operation). */
  function distributeCommand(distributeType: DistributeType, toastLabel: string): CommandHandler {
    return boardLayoutCommand(() => board.distributeSelection(distributeType), toastLabel);
  }

  /** Justify command factory (the row / column layout mechanism). */
  function justifyCommand(justifyType: JustifyType, toastLabel: string): CommandHandler {
    return boardLayoutCommand(() => board.justifySelection(justifyType), toastLabel);
  }

  /** Grid ON/OFF toggle: "none" ↔ the remembered mode (a visible mode
   *  becomes the memory before it hides). Transient — no history entry. */
  function gridToggleCommand(): CommandHandler {
    return {
      execute(): CommandResult {
        const current = board.state.settings.gridMode;
        const next: "dots" | "lines" | "none" = current === "none" ? rememberedGridMode : "none";
        if (current === "dots" || current === "lines") rememberedGridMode = current;
        board.mutate((s) => {
          s.settings = { ...s.settings, gridMode: next };
        });
        board.eventBus.publish({
          type: "app.toast",
          payload: { label: next === "none" ? "grid hidden" : `grid: ${next}`, mode: "insert" as DragMode },
        });
        return { success: true };
      },
    };
  }

  /** Grid MODE set (dots / lines — implies visible; a visible mode becomes
   *  the toggle's restore memory). Transient — no history entry. */
  function gridModeCommand(mode: "dots" | "lines", toastLabel: string): CommandHandler {
    return {
      execute(): CommandResult {
        rememberedGridMode = mode;
        board.mutate((s) => {
          s.settings = { ...s.settings, gridMode: mode };
        });
        board.eventBus.publish({ type: "app.toast", payload: { label: toastLabel, mode: "insert" as DragMode } });
        return { success: true };
      },
    };
  }
}

// ---------- definitions ----------

export interface CommandSpec {
  id: string;
  name: string;
  description: string;
  category: string;
  defaultShortcut?: string;
  icon?: string;
  /** Content context (a docking ContentType, e.g. "board" / "track-editor")
   *  the command requires. Contextual commands and their shortcuts are only
   *  available while a dock of that content type is focused; undefined =
   *  always available. */
  context?: "board" | "track-editor" | "layers" | "node-graph" | "builder-graph" | "scene-3d" | "scene-tree";
  /** Optional SUB-CATEGORY for hierarchical menu surfaces: contextual
   *  commands sharing a menuGroup render as a NESTED submenu inside the
   *  context flyout (e.g. the 3D context's "Objects · Add" / "Views" /
   *  "Gizmo" groups). */
  menuGroup?: string;
  /** Data-driven route (argument carried in the command input) — registered
   *  for surfaces that pass data (the layers panel), hidden from the palette
   *  and the context menu. */
  hidden?: boolean;
}

export const COMMAND_SPECS: CommandSpec[] = [
  // docking — the graphics app's per-content-type add-dock commands (the
  // BASE docking command specs live in ./docking-commands and are
  // registered alongside these by registerAppCommands)
  { id: "docking.add-board", name: "Add Board Panel", description: "Dock a new 2D board panel beside the target dock", category: "Docking", icon: "square" },
  { id: "docking.add-track-editor", name: "Add Track Editor Panel", description: "Dock a new animation track editor panel beside the target dock", category: "Docking", icon: "plus" },
  { id: "docking.add-layers", name: "Add Layers Panel", description: "Dock a new layers editor panel beside the target dock", category: "Docking", icon: "layers" },
  { id: "docking.add-node-graph", name: "Add Nodes Graph Panel", description: "Dock a new nodes graph panel beside the target dock", category: "Docking", icon: "plus" },
  { id: "docking.add-color-wheel", name: "Add Color Wheel Panel", description: "Dock a new color wheel panel beside the target dock", category: "Docking", icon: "plus" },
  { id: "docking.add-color-circle", name: "Add Color Circle Panel", description: "Dock a new color circle (harmony) panel beside the target dock", category: "Docking", icon: "plus" },
  { id: "docking.add-color-fills", name: "Add Color Fills Panel", description: "Dock a new combined color ranges + ramp fills panel (solid / linear / radial) beside the target dock", category: "Docking", icon: "plus" },
  { id: "docking.add-board-tools", name: "Add Board Tools Panel", description: "Dock a board zoom & fit controls panel beside the target dock", category: "Docking", icon: "plus" },
  // app
  { id: "app.undo", name: "Undo", description: "Undo the last change (any workspace)", category: "App", defaultShortcut: "Ctrl+Z", icon: "undo" },
  { id: "app.redo", name: "Redo", description: "Redo the next change (any workspace)", category: "App", defaultShortcut: "Ctrl+Shift+Z", icon: "redo" },
  { id: "app.command-palette.open", name: "Open Command Palette", description: "Open the command palette", category: "App", defaultShortcut: "Ctrl+K", icon: "search" },
  { id: "app.settings.open", name: "Open Settings", description: "Open the settings dialog", category: "App", defaultShortcut: "Ctrl+,", icon: "settings" },
  { id: "app.toggle-dev-panel", name: "Toggle Dev Panel", description: "Show or hide the tree-view dev panel", category: "App", icon: "panel-right" },
  { id: "app.toggle-theme", name: "Toggle Theme", description: "Cycle to the next theme", category: "App", icon: "palette" },
  { id: "app.set-theme", name: "Set Theme", description: "Switch to a specific theme", category: "App" },
  { id: "app.reset-layout", name: "Reset Layout", description: "Restore the default docking layout", category: "App", icon: "rotate-ccw" },
  // timeline (animation track editor) — contextual: only while a
  // track-editor dock is focused
  { id: "timeline.toggle-play", name: "Toggle Play/Pause", description: "Start or pause timeline playback", category: "Timeline", defaultShortcut: "Ctrl+Enter", icon: "play", context: "track-editor" },
  { id: "timeline.next-key", name: "Jump to Next Keyframe", description: "Move the playhead to the next keyframe", category: "Timeline", icon: "skip-forward", context: "track-editor" },
  { id: "timeline.prev-key", name: "Jump to Previous Keyframe", description: "Move the playhead to the previous keyframe", category: "Timeline", icon: "skip-back", context: "track-editor" },
  { id: "timeline.add-keyframe-track", name: "Add Keyframe Track", description: "Keyframe tracks are created with their items — explains the model", category: "Timeline", defaultShortcut: "Ctrl+Shift+K", icon: "plus", context: "track-editor" },
  { id: "timeline.add-clip-track", name: "Add Audio Clip Track", description: "Import an audio file as a clip track with a waveform", category: "Timeline", defaultShortcut: "Ctrl+Shift+L", icon: "plus", context: "track-editor" },
  // whole animations (each its own complete timeline — the board / 3D
  // viewport / property docks watch the ACTIVE one)
  { id: "timeline.select-animation", name: "Select Animation", description: "Switch the active animation (the board and 3D viewport follow it)", category: "Timeline", icon: "list", context: "track-editor" },
  { id: "timeline.add-animation", name: "Create Animation", description: "Create a new empty animation and make it active", category: "Timeline", icon: "plus", context: "track-editor" },
  { id: "timeline.remove-animation", name: "Remove Animation", description: "Remove the current whole animation (every track, keyframe and clip of it)", category: "Timeline", icon: "trash-2", context: "track-editor" },
  { id: "timeline.rename-animation", name: "Rename Animation", description: "Rename a whole animation", category: "Timeline", icon: "pen-line", context: "track-editor" },
  // item animation — SELECTION-driven and cross-environment: the commands
  // record keyframes on the selected item's track wherever the selection was
  // made (board, layers editor, palette, context menu)
  { id: "item.animate-x", name: "Record Item Keyframe: X", description: "Record an x-position keyframe for the selected item at the playhead", category: "Animation", icon: "plus" },
  { id: "item.animate-y", name: "Record Item Keyframe: Y", description: "Record a y-position keyframe for the selected item at the playhead", category: "Animation", icon: "plus" },
  { id: "item.animate-rotation", name: "Record Item Keyframe: Rotation", description: "Record a rotation keyframe for the selected item at the playhead", category: "Animation", icon: "plus" },
  { id: "item.animate-scale", name: "Record Item Keyframe: Scale", description: "Record a scale keyframe for the selected item at the playhead (1 = authored size)", category: "Animation", icon: "plus" },
  { id: "item.animate-opacity", name: "Record Item Keyframe: Opacity", description: "Record an opacity keyframe for the selected item at the playhead", category: "Animation", icon: "plus" },
  { id: "item.animate-keyframe", name: "Record Item Keyframe", description: "Record a property keyframe for a specific item at the playhead (sub-row record buttons)", category: "Animation", icon: "plus", hidden: true },
  { id: "item.unregister-channel", name: "Unregister Item Channel", description: "Remove one animated property channel's keyframes from the item's track (the register dots' off pass)", category: "Animation", icon: "minus", hidden: true },
  { id: "item.remove-keyframe", name: "Remove Item Keyframe at Playhead", description: "Remove the keyframe of one channel sitting at the playhead (the register dot's lit click pass)", category: "Animation", icon: "minus", hidden: true },
  { id: "scene3d.animate-keyframe", name: "Record Scene Object Keyframe", description: "Record a channel keyframe (position/rotation/scale axes, camera focal/fisheye) for a scene object at the playhead", category: "Animation", icon: "plus", hidden: true },
  { id: "scene3d.unregister-channel", name: "Unregister Scene Object Channel", description: "Remove one animated channel's keyframes from the scene object's track", category: "Animation", icon: "minus", hidden: true },
  { id: "scene3d.remove-keyframe", name: "Remove Scene Object Keyframe at Playhead", description: "Remove the keyframe of one scene-object channel sitting at the playhead (the register dot's lit click pass)", category: "Animation", icon: "minus", hidden: true },
  { id: "objprops.set", name: "Set Object Props", description: "Merge a visual/authoring props patch into one object (shading / display / fisheye / path type)", category: "Object Properties", hidden: true },
  { id: "item.animate-color", name: "Record Item Keyframe: Color", description: "Record the color group keyframes (hue, lightness, contrast, alpha) for the selected item at the playhead", category: "Animation", icon: "plus" },
  // item property commands (app-defined; cross-environment selection)
  { id: "item.toggle-visibility", name: "Toggle Item Visibility", description: "Show/hide the selected items (board + layers, groups cascade)", category: "Item", icon: "eye" },
  { id: "item.toggle-lock", name: "Toggle Item Lock", description: "Lock/unlock the selected items (board + layers, groups cascade)", category: "Item", icon: "lock" },
  // audio processed-objects
  { id: "audio.add", name: "Add Audio Track", description: "Import an audio file as a timeline track with a waveform", category: "Audio", icon: "plus", context: "track-editor" },
  { id: "audio.add-demo", name: "Add Demo Audio Track", description: "Add a synthesized demo audio track instantly (no file needed)", category: "Audio", icon: "plus", context: "track-editor" },
  { id: "audio.toggle-mute", name: "Toggle Audio Mute", description: "Mute/unmute an audio object (its timeline track)", category: "Audio", hidden: true },
  { id: "audio.set-volume", name: "Set Audio Volume", description: "Set an audio object's volume (0–100)", category: "Audio", hidden: true },
  { id: "audio.set-pitch", name: "Set Audio Pitch", description: "Set an audio object's pitch filter (50–200, 100 = natural)", category: "Audio", hidden: true },
  { id: "audio.animate-keyframe", name: "Record Audio Keyframe", description: "Record a property keyframe (volume/pitch) for an audio object at the playhead", category: "Audio", icon: "plus", hidden: true },
  { id: "audio.remove", name: "Remove Audio", description: "Remove an audio object and its timeline track", category: "Audio", hidden: true },
  // graph (nodes graph) — contextual: only while a node-graph dock is focused
  { id: "graph.add-value", name: "Add Value Node", description: "Add a constant number source node at the graph view center", category: "Graph", icon: "plus", context: "node-graph" },
  { id: "graph.add-math", name: "Add Math Node", description: "Add an arithmetic processor node (add/subtract/multiply/divide/min/max)", category: "Graph", icon: "plus", context: "node-graph" },
  { id: "graph.fit", name: "Zoom Graph to Fit", description: "Fit every graph node in view", category: "Graph", defaultShortcut: "Ctrl+Shift+G", icon: "maximize", context: "node-graph" },
  // colors (palettes/swatches/pickers)
  { id: "colors.add-picker", name: "Add Swatches Group Tab", description: "Add a new swatches group as a tab in the pickers group", category: "Colors", icon: "plus" },
  { id: "colors.remove-picker", name: "Remove Swatches Group", description: "Remove a swatches group and close its tab", category: "Colors", hidden: true },
  { id: "colors.rename-picker", name: "Rename Swatches Group", description: "Rename a swatches group (its tab label follows)", category: "Colors", hidden: true },
  { id: "colors.add-swatch", name: "Add Swatch", description: "Save a color as a swatch (duplicates jump to the front)", category: "Colors", hidden: true },
  { id: "colors.remove-swatch", name: "Remove Swatch", description: "Remove a swatch from a picker", category: "Colors", hidden: true },
  { id: "colors.move-swatch", name: "Move Swatch", description: "Reposition a swatch inside its picker grid", category: "Colors", hidden: true },
  { id: "colors.set-swatch-icon", name: "Set Swatch Icon", description: "Mark a swatch with a center icon (or clear it)", category: "Colors", hidden: true },
  { id: "colors.set-current", name: "Set Current Color", description: "Set the current color (applies to the selected shape)", category: "Colors", hidden: true },
  { id: "colors.set-pure", name: "Set Pure Color", description: "A full-color editor write: hue/sat/lightness from the hex, contrast preserved (applies the composed color to the selection)", category: "Colors", hidden: true },
  { id: "colors.set-props", name: "Set Color Props", description: "Patch one color dimension (hue / saturation / lightness / contrast) — the other props are untouched", category: "Colors", hidden: true },
  { id: "colors.set-alpha", name: "Set Color Alpha", description: "Set the current color's alpha channel (0–1) — a property of the color, not of any layer", category: "Colors", hidden: true },
  { id: "colors.set-gradient", name: "Set Shape Gradient", description: "Replace the selected shape's gradient stops (the color ramp's write path)", category: "Colors", hidden: true },
  { id: "colors.set-shading", name: "Set Fill Shading", description: "Set the selected shapes' fill shading model (solid, linear or radial gradient)", category: "Colors", hidden: true },
  { id: "colors.activate-stop", name: "Activate Gradient Stop", description: "Make a gradient stop the active one (the current color to process)", category: "Colors", hidden: true },
  { id: "colors.set-solid", name: "Make Selected Shape Solid", description: "Clear the selected shape's gradient back to a solid fill of the current color", category: "Colors", icon: "plus" },
  // data-driven graph routes — the node template passes arguments in the
  // command input; hidden from the palette / context menu
  { id: "graph.set-value", name: "Set Value Node", description: "Set a value node's constant (inline editor)", category: "Graph", hidden: true },
  { id: "graph.set-op", name: "Set Math Node Op", description: "Set a math node's operation (op picker)", category: "Graph", hidden: true },
  // builder (the application builder) — data-driven route: the node
  // palette passes the kind in the command input; hidden from the palette /
  // context menu; context-gated on a focused builder-graph dock
  { id: "builder.add-node", name: "Add Builder Node", description: "Add one application-builder node of the given kind at the graph view center", category: "Builder", icon: "plus", context: "builder-graph", hidden: true },
  // board (2D canvas) — contextual: only while a board dock is focused
  { id: "board.add-circle", name: "Add Circle", description: "Add a circle at the board view center", category: "Board", defaultShortcut: "Ctrl+Shift+O", icon: "circle", context: "board", menuGroup: "Add Shape" },
  { id: "board.add-rect", name: "Add Rectangle", description: "Add a rectangle at the board view center", category: "Board", defaultShortcut: "Ctrl+Shift+R", icon: "square", context: "board", menuGroup: "Add Shape" },
  { id: "board.add-triangle", name: "Add Triangle", description: "Add a triangle at the board view center", category: "Board", icon: "triangle", context: "board", menuGroup: "Add Shape" },
  { id: "board.delete-selected", name: "Delete Selected Shapes", description: "Remove all selected board shapes", category: "Board", icon: "x", context: "board", menuGroup: "Selection" },
  { id: "board.fit-all", name: "Zoom to Fit All", description: "Fit every board shape in view", category: "Board", defaultShortcut: "Ctrl+Shift+F", icon: "maximize", context: "board", menuGroup: "View" },
  { id: "board.fit-selection", name: "Zoom to Fit Selection", description: "Fit the selected shapes in view", category: "Board", defaultShortcut: "Ctrl+Shift+S", icon: "maximize", context: "board", menuGroup: "View" },
  { id: "board.clear-selection", name: "Clear Board Selection", description: "Deselect all board shapes", category: "Board", context: "board", menuGroup: "Selection" },
  // board alignment / distribution / justify (the board foundation's layout mechanisms)
  { id: "board.align-left", name: "Align Left", description: "Align the selected shapes' left edges", category: "Board", icon: "align-left", context: "board", menuGroup: "Align" },
  { id: "board.align-h-center", name: "Align Horizontal Centers", description: "Align the selected shapes' horizontal centers", category: "Board", icon: "align-center-h", context: "board", menuGroup: "Align" },
  { id: "board.align-right", name: "Align Right", description: "Align the selected shapes' right edges", category: "Board", icon: "align-right", context: "board", menuGroup: "Align" },
  { id: "board.align-top", name: "Align Top", description: "Align the selected shapes' top edges", category: "Board", icon: "align-top", context: "board", menuGroup: "Align" },
  { id: "board.align-v-center", name: "Align Vertical Centers", description: "Align the selected shapes' vertical centers", category: "Board", icon: "align-center-v", context: "board", menuGroup: "Align" },
  { id: "board.align-bottom", name: "Align Bottom", description: "Align the selected shapes' bottom edges", category: "Board", icon: "align-bottom", context: "board", menuGroup: "Align" },
  { id: "board.distribute-h", name: "Distribute Horizontally", description: "Equalize the horizontal gaps between 3+ selected shapes", category: "Board", icon: "distribute-h", context: "board", menuGroup: "Distribute" },
  { id: "board.distribute-v", name: "Distribute Vertically", description: "Equalize the vertical gaps between 3+ selected shapes", category: "Board", icon: "distribute-v", context: "board", menuGroup: "Distribute" },
  { id: "board.justify-row", name: "Justify Row", description: "Arrange the selection as an evenly-spaced row spanning its bounds", category: "Board", icon: "justify-row", context: "board", menuGroup: "Justify" },
  { id: "board.justify-column", name: "Justify Column", description: "Arrange the selection as an evenly-spaced column spanning its bounds", category: "Board", icon: "justify-column", context: "board", menuGroup: "Justify" },
  // board selection / grid / minimap toggles (the tools dock's icon groups)
  { id: "board.select-all", name: "Select All", description: "Select every board shape", category: "Board", icon: "select-all", context: "board", menuGroup: "Selection" },
  { id: "board.invert-selection", name: "Invert Selection", description: "Select the unselected board shapes and deselect the selected ones", category: "Board", icon: "invert", context: "board", menuGroup: "Selection" },
  { id: "board.toggle-grid", name: "Toggle Grid", description: "Show or hide the board grid (restores the last shown mode)", category: "Board", icon: "grid", context: "board", menuGroup: "View" },
  { id: "board.grid-dots", name: "Grid: Dots", description: "Show the board grid as dots", category: "Board", icon: "dots", context: "board", menuGroup: "View" },
  { id: "board.grid-lines", name: "Grid: Lines", description: "Show the board grid as lines", category: "Board", icon: "lines", context: "board", menuGroup: "View" },
  { id: "board.toggle-minimap", name: "Toggle Minimap", description: "Show or hide the board minimap overlay (the board.minimap_visible setting)", category: "Board", icon: "map", context: "board", menuGroup: "View" },
  // layers (layer-tree editor)
  { id: "layers.add-rect", name: "Add Rect Layer", description: "Create a rectangle shape layer (top of the stack)", category: "Layers", icon: "square", context: "layers", menuGroup: "Add Layer" },
  { id: "layers.add-circle", name: "Add Circle Layer", description: "Create a circle shape layer (top of the stack)", category: "Layers", icon: "circle", context: "layers", menuGroup: "Add Layer" },
  { id: "layers.add-triangle", name: "Add Triangle Layer", description: "Create a triangle shape layer (top of the stack)", category: "Layers", icon: "triangle", context: "layers", menuGroup: "Add Layer" },
  { id: "layers.group-selected", name: "Group Selected Layers", description: "Wrap the selected sibling layers in a group", category: "Layers", defaultShortcut: "Ctrl+G", icon: "layers", context: "layers", menuGroup: "Edit" },
  { id: "layers.ungroup-selected", name: "Ungroup Selected Groups", description: "Dissolve the selected groups", category: "Layers", icon: "ungroup", context: "layers", menuGroup: "Edit" },
  { id: "layers.delete-selected", name: "Delete Selected Layers", description: "Remove the selected layers and their board shapes", category: "Layers", icon: "x", context: "layers", menuGroup: "Edit" },
  { id: "layers.move-up", name: "Move Layer Up", description: "Reorder the selected layers one step towards the stack top", category: "Layers", icon: "arrow-up", context: "layers", menuGroup: "Order" },
  { id: "layers.move-down", name: "Move Layer Down", description: "Reorder the selected layers one step towards the stack bottom", category: "Layers", icon: "arrow-down", context: "layers", menuGroup: "Order" },
  { id: "layers.toggle-visibility", name: "Toggle Layer Visibility", description: "Show/hide the selected layers (groups cascade)", category: "Layers", icon: "eye", context: "layers", menuGroup: "Edit" },
  { id: "layers.toggle-lock", name: "Toggle Layer Lock", description: "Lock/unlock the selected layers (groups cascade)", category: "Layers", icon: "lock", context: "layers", menuGroup: "Edit" },
  // data-driven layer routes — the layers panel passes the argument in the
  // command input; hidden from the palette / context menu
  { id: "layers.add", name: "Add Layer", description: "Create a shape layer of the given type", category: "Layers", hidden: true },
  { id: "layers.move", name: "Move Layer", description: "Reorder a layer (drag & drop route)", category: "Layers", hidden: true },
  { id: "layers.toggle-expanded", name: "Toggle Group Expanded", description: "Expand/collapse a group", category: "Layers", hidden: true },
  { id: "layers.rename", name: "Rename Active Layer", description: "Apply the given name to the active layer", category: "Layers", hidden: true },
  { id: "layers.set-opacity", name: "Set Layer Opacity", description: "Apply an opacity (0–100) to the selected layers", category: "Layers", hidden: true },
  { id: "layers.set-blend", name: "Set Layer Blend Mode", description: "Apply a blend mode to the selected layers", category: "Layers", hidden: true },
  { id: "layers.set-color-tag", name: "Set Layer Color Tag", description: "Tag the selected layers/groups with a color (null clears)", category: "Layers", hidden: true },
  { id: "layers.toggle-label", name: "Toggle Layer Label", description: "Toggle a label on the selected layers/groups", category: "Layers", hidden: true },
  { id: "layers.clear-labels", name: "Clear Layer Labels", description: "Remove every label from the selected layers/groups", category: "Layers", hidden: true },
  // document (source of truth)
  { id: "document.export", name: "Export Document", description: "View and copy the human-readable document", category: "Document", icon: "download" },
  { id: "document.import", name: "Import Document", description: "Restore every editor from a pasted document", category: "Document", icon: "upload" },
  { id: "document.reset", name: "Reset Document", description: "Restore the default document (layers, board, timeline, docking)", category: "Document", icon: "rotate-ccw" },
  // cross-dock reveal commands (the context menu's relations category)
  { id: "reveal.in-layers", name: "Reveal Selection in Layers", description: "Focus the layers editor on the selected shape", category: "Selection", icon: "layers" },
  { id: "reveal.in-color-wheel", name: "Edit Selection Color in Wheel", description: "Focus a color wheel dock on the selected shape's color", category: "Selection", icon: "palette" },
  { id: "reveal.in-node-graph", name: "Show Selection in Node Graph", description: "Focus the node graph dock of the selected shape", category: "Selection", icon: "plus" },
  // scene-3d (world) — the 3D viewport + outliner docks
  { id: "docking.add-scene-3d", name: "Add 3D Viewport Panel", description: "Dock a three.js 3D viewport (Blender-style grid floor, orbit/pan/zoom-to-cursor) beside the target dock", category: "Docking", icon: "plus" },
  { id: "docking.add-scene-tree", name: "Add Scene Tree Panel", description: "Dock a 3D scene outliner (unordered scene tree) beside the target dock", category: "Docking", icon: "plus" },
  { id: "scene3d.add-cube", name: "Add Cube", description: "Add a cube resting on the grid floor (under the active object when one is selected)", category: "Scene 3D", icon: "square", context: "scene-3d", menuGroup: "Objects · Add" },
  { id: "scene3d.add-sphere", name: "Add Sphere", description: "Add a sphere resting on the grid floor", category: "Scene 3D", icon: "circle", context: "scene-3d", menuGroup: "Objects · Add" },
  { id: "scene3d.add-cylinder", name: "Add Cylinder", description: "Add a cylinder resting on the grid floor", category: "Scene 3D", context: "scene-3d", menuGroup: "Objects · Add" },
  { id: "scene3d.add-cone", name: "Add Cone", description: "Add a cone resting on the grid floor", category: "Scene 3D", context: "scene-3d", menuGroup: "Objects · Add" },
  { id: "scene3d.add-torus", name: "Add Torus", description: "Add a torus resting on the grid floor", category: "Scene 3D", context: "scene-3d", menuGroup: "Objects · Add" },
  { id: "scene3d.add-plane", name: "Add Plane", description: "Add a flat plane patch on the grid floor", category: "Scene 3D", context: "scene-3d", menuGroup: "Objects · Add" },
  { id: "scene3d.add-empty", name: "Add Empty", description: "Add a transform-only empty (plain-axes cross) — the parenting anchor", category: "Scene 3D", context: "scene-3d", menuGroup: "Objects · Add" },
  { id: "scene3d.add-camera", name: "Add Camera", description: "Add a camera object (a line frustum) framed at the scene — switch the viewport to it with Numpad 0", category: "Scene 3D", icon: "camera", context: "scene-3d", menuGroup: "Objects · Add" },
  { id: "scene3d.duplicate-selected", name: "Duplicate Selected Objects", description: "Duplicate the selected scene objects with their subtrees (Shift+D-like)", category: "Scene 3D", defaultShortcut: "Ctrl+Shift+D", icon: "copy", context: "scene-3d", menuGroup: "Objects · Edit" },
  { id: "scene3d.delete-selected", name: "Delete Selected Objects", description: "Remove the selected scene objects and their subtrees", category: "Scene 3D", icon: "x", context: "scene-3d", menuGroup: "Objects · Edit" },
  { id: "scene3d.select-all", name: "Select All Scene Objects", description: "Select every object in the scene", category: "Scene 3D", context: "scene-3d", menuGroup: "Objects · Edit" },
  { id: "scene3d.deselect-all", name: "Deselect Scene Objects", description: "Clear the 3D selection", category: "Scene 3D", context: "scene-3d", menuGroup: "Objects · Edit" },
  { id: "scene3d.parent-to-active", name: "Parent to Active Object", description: "Parent the other selected objects under the active one (unordered relation — order never matters)", category: "Scene 3D", context: "scene-3d", menuGroup: "Hierarchy" },
  { id: "scene3d.clear-parent", name: "Clear Parent", description: "Move the selected objects back to the scene root", category: "Scene 3D", context: "scene-3d", menuGroup: "Hierarchy" },
  { id: "scene3d.view-front", name: "View Front", description: "Orbit the 3D viewport to the front view (numpad 1)", category: "Scene 3D", context: "scene-3d", menuGroup: "Views" },
  { id: "scene3d.view-right", name: "View Right", description: "Orbit the 3D viewport to the right view (numpad 3)", category: "Scene 3D", context: "scene-3d", menuGroup: "Views" },
  { id: "scene3d.view-top", name: "View Top", description: "Orbit the 3D viewport to the top view (numpad 7)", category: "Scene 3D", context: "scene-3d", menuGroup: "Views" },
  { id: "scene3d.view-user", name: "View User Perspective", description: "Orbit back to the default user perspective", category: "Scene 3D", context: "scene-3d", menuGroup: "Views" },
  { id: "scene3d.toggle-camera-view", name: "Toggle Camera View", description: "Switch the viewport between the turntable view and the camera view (Numpad 0) — the selected camera, else the first one in the scene", category: "Scene 3D", defaultShortcut: "Numpad0", icon: "camera", context: "scene-3d", menuGroup: "Views" },
  { id: "scene3d.toggle-projection", name: "Toggle Perspective/Orthographic", description: "Switch the 3D viewport projection (numpad 5), framing preserved", category: "Scene 3D", context: "scene-3d", menuGroup: "Views" },
  { id: "scene3d.frame-selected", name: "Frame Selected Objects", description: "Fly the camera to fit the selected objects (numpad .)", category: "Scene 3D", defaultShortcut: "Ctrl+Shift+P", context: "scene-3d", menuGroup: "Views" },
  { id: "scene3d.frame-all", name: "Frame Whole Scene", description: "Fly the camera to fit every scene object (Home)", category: "Scene 3D", context: "scene-3d", menuGroup: "Views" },
  // gizmo system (the viewport's move/rotate/scale modes)
  { id: "scene3d.gizmo-move", name: "Gizmo: Move Mode", description: "Switch the 3D gizmo to translate mode (G)", category: "Scene 3D", context: "scene-3d", menuGroup: "Gizmo" },
  { id: "scene3d.gizmo-rotate", name: "Gizmo: Rotate Mode", description: "Switch the 3D gizmo to rotate mode (R)", category: "Scene 3D", context: "scene-3d", menuGroup: "Gizmo" },
  { id: "scene3d.gizmo-scale", name: "Gizmo: Scale Mode", description: "Switch the 3D gizmo to scale mode (S)", category: "Scene 3D", context: "scene-3d", menuGroup: "Gizmo" },
  { id: "scene3d.gizmo-toggle-space", name: "Gizmo: Toggle Global/Local", description: "Switch the 3D gizmo between world and local transform space", category: "Scene 3D", context: "scene-3d", menuGroup: "Gizmo" },
  { id: "scene3d.gizmo-toggle-visible", name: "Gizmo: Show/Hide", description: "Toggle the 3D transform gizmo visibility", category: "Scene 3D", context: "scene-3d", menuGroup: "Gizmo" },
  // 3D modifier stack (the effects system)
  { id: "scene3d.modifier.add", name: "Add Modifier", description: "Add a modifier of the given kind to a scene object (data-driven route)", category: "Scene 3D", hidden: true },
  { id: "scene3d.modifier.add-array", name: "Add Array Modifier", description: "Add an array modifier to the active scene object (non-destructive duplicates)", category: "Scene 3D", context: "scene-3d", menuGroup: "Modifiers" },
  { id: "scene3d.modifier.remove", name: "Remove Modifier", description: "Remove one modifier from the active object's stack (effects panel)", category: "Scene 3D", hidden: true },
  { id: "scene3d.modifier.move", name: "Reorder Modifier", description: "Move one modifier to a new stack position (order affects the result)", category: "Scene 3D", hidden: true },
  { id: "scene3d.modifier.set-params", name: "Edit Modifier Params", description: "Merge numeric params into one modifier (effects panel fields)", category: "Scene 3D", hidden: true },
  { id: "scene3d.modifier.toggle", name: "Toggle Modifier", description: "Enable/disable one modifier (the closed modifier stays in the stack)", category: "Scene 3D", hidden: true },
  { id: "scene3d.modifier.set-expanded", name: "Toggle Modifier Card", description: "Expand/collapse one modifier's panel card", category: "Scene 3D", hidden: true },
  { id: "scene3d.modifier.apply", name: "Apply Modifier", description: "Flatten one modifier permanently (array instances become real objects)", category: "Scene 3D", context: "scene-3d", menuGroup: "Modifiers" },
  // vector effects (the shapes board's 2D effects system)
  { id: "vector.effect.add", name: "Add Effect", description: "Add an effect of the given kind to a shape (data-driven route)", category: "Vector Effects", hidden: true },
  { id: "vector.effect.add-array", name: "Add Vector Array Effect", description: "Add an array effect to the selected shape (non-destructive copies)", category: "Vector Effects", context: "board", menuGroup: "Effects" },
  { id: "vector.effect.add-fisheye", name: "Add Fisheye Effect", description: "Add a fisheye distortion effect to the selected shape (bulge/pinch)", category: "Vector Effects", context: "board", menuGroup: "Effects" },
  { id: "vector.effect.remove", name: "Remove Effect", description: "Remove one effect from the shape's stack (effects panel)", category: "Vector Effects", hidden: true },
  { id: "vector.effect.move", name: "Reorder Effect", description: "Move one effect to a new stack position (order affects the result)", category: "Vector Effects", hidden: true },
  { id: "vector.effect.set-params", name: "Edit Effect Params", description: "Merge numeric params into one effect (effects panel fields)", category: "Vector Effects", hidden: true },
  { id: "vector.effect.toggle", name: "Toggle Effect", description: "Enable/disable one effect (the closed effect stays in the stack)", category: "Vector Effects", hidden: true },
  { id: "vector.effect.set-expanded", name: "Toggle Effect Card", description: "Expand/collapse one effect's panel card", category: "Vector Effects", hidden: true },
  { id: "vector.effect.apply", name: "Apply Effect", description: "Flatten one effect permanently (array → real shapes; fisheye → baked outline)", category: "Vector Effects", context: "board", menuGroup: "Effects" },
  // data-driven scene-3d routes — the outliner passes arguments in the
  // command input; hidden from the palette / context menu
  { id: "scene3d.rename", name: "Rename Scene Object", description: "Apply the given name to a scene object (outliner inline rename)", category: "Scene 3D", hidden: true },
  { id: "scene3d.toggle-visibility", name: "Toggle Scene Object Visibility", description: "Show/hide a scene object (outliner eye)", category: "Scene 3D", hidden: true },
  { id: "scene3d.set-expanded", name: "Toggle Scene Row Expanded", description: "Expand/collapse an outliner row (twisty)", category: "Scene 3D", hidden: true },
  { id: "scene3d.reparent", name: "Reparent Scene Object", description: "Parent a scene object under another (or the scene root)", category: "Scene 3D", hidden: true },
  { id: "scene3d.tag.add", name: "Add Tag", description: "Create a tag (and optionally tag an object with it)", category: "Scene 3D", hidden: true },
  { id: "scene3d.tag.rename", name: "Rename Tag", description: "Rename a tag", category: "Scene 3D", hidden: true },
  { id: "scene3d.tag.remove", name: "Remove Tag", description: "Remove a tag from the vocabulary (and every object)", category: "Scene 3D", hidden: true },
  { id: "scene3d.tag.set-color", name: "Set Tag Color", description: "Recolor a tag chip", category: "Scene 3D", hidden: true },
  { id: "scene3d.tag.toggle", name: "Toggle Object Tag", description: "Add or remove a tag on a scene object", category: "Scene 3D", hidden: true },
  { id: "scene3d.tag.clear", name: "Clear Object Tags", description: "Remove every tag from a scene object", category: "Scene 3D", hidden: true },
  // 3D-selection reveal commands (the context menu's relations category)
  { id: "reveal.in-3d-viewport", name: "Reveal Selection in 3D Viewport", description: "Focus the 3D viewport and frame the selected scene object", category: "Selection", icon: "layers" },
  { id: "reveal.in-scene-tree", name: "Reveal Selection in Scene Tree", description: "Focus the scene outliner on the selected scene object", category: "Selection", icon: "layers" },
  { id: "reveal.in-scene-modifiers", name: "Edit Selection Modifiers", description: "Focus the 3D modifiers panel on the selected scene object", category: "Selection", icon: "layers" },
  { id: "reveal.in-vector-effects", name: "Edit Selection Vector Effects", description: "Focus the vector effects panel on the selected shape", category: "Selection", icon: "layers" },
  // effects docks (the add-panel routes mirror the layout menu)
  { id: "docking.add-scene-modifiers", name: "Add 3D Modifiers Panel", description: "Dock a 3D modifier stack editor beside the target dock", category: "Docking", icon: "plus" },
  { id: "docking.add-vector-effects", name: "Add Vector Effects Panel", description: "Dock a vector effects stack editor beside the target dock", category: "Docking", icon: "plus" },
  { id: "docking.add-object-properties", name: "Add Object Properties Panel", description: "Dock an object properties editor (active object transforms, type props and color) beside the target dock", category: "Docking", icon: "plus" },
];

/** Register all application commands + bind their default shortcuts: the
 *  SHARED base docking commands (./docking-commands) plus the graphics
 *  app's own spec table — one loop, one registration discipline. */
export function registerAppCommands(deps: CommandDeps): void {
  const handlers = createCommandHandlers(deps);
  registerCommandSpecs(deps.engine, deps.shortcuts, [...BASE_DOCKING_COMMAND_SPECS, ...COMMAND_SPECS], handlers);
}
