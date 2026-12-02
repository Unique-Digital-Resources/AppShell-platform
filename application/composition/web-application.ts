/**
 * Application Composition — Web Application
 * ===========================================
 * The composition root for the web deployment (docs/02 §5.4). Assembles all
 * required systems into a functioning application — platform adapter, app
 * engine, DOCUMENT (parsed first — it is the source of truth), domain
 * engines, user-modifiable registries, UI manager, command registration,
 * theme application — and owns the teardown path.
 *
 * Assembly order follows the startup sequence (each step annotated below):
 * platform → document load/parse → runtime/engine → domain engines (seeded
 * FROM the document) → document engine (mediation + autosave) → undo
 * coordinator → registries/config → UI → command registration → theme →
 * activation.
 *
 * Application Composition configures and connects systems; it must not
 * become another location for application business logic (docs/02 §5.4).
 *
 * Architecture position: application/composition (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.4 (Application
 * Composition), §6.4 (Platform Independence Rule); docs/04 §3.2 (Startup
 * Sequence), §3.3 (Detailed Startup Stages), §4.4 (Shutdown Sequence).
 */

import { Bootstrap, ConfigStore, ShortcutRegistry, type AppEngine, LogService, NotificationService, PluginRegistry } from "@shared/app-engine";
import {
  cloneBoardState,
  cloneLayerTreeState,
  cloneTimelineState,
  nodeGraphErrorToString,
  parseDockTree,
  timelineErrorToString,
  type BoardOperation,
  type DragMode,
  type ShapeItem,
  type TimelineOperation,
} from "@shared/domain-foundation";
import { applyThemeToDocument, ThemeRegistry } from "@shared/reusable-ui/vanilla/docking/themes";
import { decodeHexColor, gradientStopKeyOf, hexToRgb, rgbToHsl, shapeGradientOf, shapeShadingOf, SCENE_KIND_LABELS } from "@shared/domain-foundation";
import type { PanelContentRegistry } from "@shared/reusable-ui/vanilla/docking/context";
import { mountBoard, type BoardViewActions } from "@shared/reusable-ui/vanilla/board/board-view";
import type { BoardViewContext } from "@shared/reusable-ui/vanilla/board/context";
import { mountTrackEditor } from "@shared/reusable-ui/vanilla/track-editor/track-editor-view";
import type { TrackEditorViewContext } from "@shared/reusable-ui/vanilla/track-editor/context";
import { mountNodeGraph, type NodeGraphActions } from "@shared/reusable-ui/vanilla/node-graph/node-graph-view";
import type { NodeGraphViewContext } from "@shared/reusable-ui/vanilla/node-graph/context";
import type { LayersViewContext } from "@shared/reusable-ui/vanilla/layers/context";
import type { DockNode, DockId } from "@shared/domain-foundation";
import type { LayoutAddition, ContextualRelationsSection } from "@shared/reusable-ui/vanilla/shell/context";
import { registerAppCommands } from "../command-system/commands";
import { SETTINGS_SCHEMA, Settings } from "../command-system/settings-schema";
import { AnimationTrackEngine } from "../domain-engine/animation-track-engine";
import { AudioEngine } from "../domain-engine/audio-engine";
import { BoardEngine } from "../domain-engine/board-engine";
import { DockingDomainEngine } from "../domain-engine/docking-domain-engine";
import { LayersEngine } from "../domain-engine/layers-engine";
import { NodeGraphEngine } from "../domain-engine/node-graph-engine";
import { ColorsEngine } from "../domain-engine/colors-engine";
import { GraphicsDocumentEngine, buildBoardStateFrom, DOCUMENT_STORAGE_KEY, evalKeyframesAt } from "../domain-engine/document-engine";
import {
  DEFAULT_GRAPHICS_DOCUMENT,
  defaultDockLayout,
  migrateDockLayoutForEffects,
  mustParseDefaultDocument,
  parseGraphicsDocument,
  type GraphicsDocumentData,
} from "../domain-engine/graphics-document";
import { UndoCoordinator } from "../domain-engine/undo-coordinator";
import { createAudioLaneTemplate } from "../frontend/audio-lane";
import { createTrackKeyframeTemplate } from "../frontend/track-template";
import { createNodeGraphTemplate } from "../frontend/node-graph-template";
import { mountColorsPanel } from "../frontend/colors-panel";
import { mountBoardToolsPanel } from "../frontend/board-tools-panel";
import {
  createBuilderNodeGraphTemplate,
  mountBuilderGraphPanel,
} from "../builder-app/builder-graph-panel";
import { mountBuilderPalette } from "../builder-app/builder-palette";
import { mountBuilderInspector } from "../builder-app/builder-inspector";
import type { AppSwitcherInfo } from "@shared/reusable-ui/vanilla/shell/context";
import {
  mountColorCirclePanel,
  mountColorFillsPanel,
  mountColorWheelPanel,
  type ColorToolPanelDeps,
} from "../frontend/color-tool-panels";
import {
  getActiveGradientStop,
  setActiveGradientStop,
  setCurrentColor,
  setCurrentColorAlpha,
} from "../frontend/color-store";
import { createBoardItemDrawTemplate, SHAPE_LABELS } from "../frontend/board-graphics";
import {
  getObjectProps as effectiveObjectProps,
  ObjectPropsEngine,
  objectPropsKey,
  type ObjectPropFamily,
  type ObjectVisualProps,
} from "../domain-engine/object-props-engine";
import { mountObjectPropertiesPanel, type ObjectPropertiesContext } from "../frontend/object-properties-panel";
import { createGraphicsUiComponents } from "../frontend/ui-component-gallery";
import { applyPersistedShortcutBindings } from "../command-system/shortcut-persistence";
import { groupAwareOutline, type GroupEffectsDeps } from "../frontend/vector-group-effects";
import { commandInScope, type FocusedAppScope } from "../vector-app/vector-scope";
import { SCENE_MODIFIER_KINDS, VECTOR_EFFECT_KINDS } from "../frontend/effects-kinds";
import { mountLayersPanel } from "../frontend/layers-panel";
import { World3dEngine } from "../domain-engine/world3d-engine";
import { VectorEffectsEngine } from "../domain-engine/vector-effects-engine";
import { TaggingEngine } from "../domain-engine/tagging-engine";
import { mountViewport3D } from "@shared/reusable-ui/vanilla/world-3d/viewport-3d";
import { mountSceneTree } from "@shared/reusable-ui/vanilla/world-3d/scene-tree-view";
import { mountEffectsPanel } from "@shared/reusable-ui/vanilla/effects/effects-panel";
import type { DockTreeAddPreset } from "@shared/reusable-ui/vanilla/docking/dock-tree-editor";
import type { AppShellOptions } from "@shared/reusable-ui/vanilla/shell/app-shell";
import { migrateDockLayoutForFills, stripDockTreePanels } from "../command-system/docking-commands";
import type {
  EffectKindDescriptor,
  EffectsPanelContext,
} from "@shared/reusable-ui/vanilla/effects/context";
import type {
  SceneTreeContext,
  Viewport3dActions,
  Viewport3dContext,
} from "@shared/reusable-ui/vanilla/world-3d/context";
import { UIManager } from "../frontend/ui-manager";
import { WebPlatformAdapter } from "../platform/web/web-platform";
import { attachObservabilityBridge } from "../domain-engine/observability-bridge";
import { UI_ACCESSIBILITY_PLUGIN } from "@shared/reusable-ui/vanilla/plugins/ui-accessibility";

export interface WebApplication {
  engine: AppEngine;
  /** The notification service (the status-bar bell's feed). */
  notifications: NotificationService;
  /** The log service (the notification center's log view). */
  logs: LogService;
  /** The plugin registry (the Plugins settings tab's source). */
  pluginRegistry: PluginRegistry;
  domain: DockingDomainEngine;
  undo: UndoCoordinator;
  timeline: AnimationTrackEngine;
  board: BoardEngine;
  layers: LayersEngine;
  audio: AudioEngine;
  graph: NodeGraphEngine;
  colors: ColorsEngine;
  world3d: World3dEngine;
  vectorFx: VectorEffectsEngine;
  /** The object-props engine (per-object visual/authoring props). */
  objProps: ObjectPropsEngine;
  tagging: TaggingEngine;
  doc: GraphicsDocumentEngine;
  ui: UIManager;
  settings: Settings;
  themes: ThemeRegistry;
  shortcuts: ShortcutRegistry;
  platform: WebPlatformAdapter;
  /** Shell mount options (the FLOATING dev panel's add-panel presets …). */
  shellOptions: AppShellOptions;
  dispose(): void;
}

/** Round to 3 decimals (the Global-position write path's display noise
 *  guard — inverse chains accumulate fp dust). */
function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/**
 * Assemble the docking application for the web platform.
 *
 * @param opts.platform — platform adapter override (tests inject a
 *        memory-backed adapter; default is the real web adapter).
 * @param opts.dockLayout — FOCUSED-APP override: a custom [docking]-section
 *        text seeding FRESH installs (the vector studio's two docks). A
 *        persisted document (per its own storage key) still wins.
 * @param opts.documentKey — per-application document storage key (the
 *        focused vector studio persists separately from the graphics app).
 * @param opts.devPanelPresets — FOCUSED-APP restriction of the floating dev
 *        panel's add-panel grid (the vector studio offers only its docks).
 * @param opts.commandScope — FOCUSED-APP command scope: the app's whole
 *        dock set + the command categories/ids that stay listed on the
 *        user-facing command surfaces (context menu, palette, shortcuts).
 *        The vector studio passes VECTOR_APP_SCOPE (vector-only commands —
 *        the graphics app's 3D/color/timeline/graph families never list).
 * @param opts.defaultDocument — FOCUSED-APP default DOCUMENT override (the
 *        application builder): the app's own seed text booted on FRESH
 *        installs only (a clean builder document + starter graph). After
 *        first use the persisted document under the app's own key wins.
 */
export function createWebApplication(
  opts?: {
    platform?: WebPlatformAdapter;
    appSwitcher?: AppSwitcherInfo;
    dockLayout?: string;
    documentKey?: string;
    devPanelPresets?: DockTreeAddPreset[];
    commandScope?: FocusedAppScope;
    defaultDocument?: string;
  },
): WebApplication {
  // Step 1 — Platform adapter (web): storage + capability detection.
  // (docs/04 §3.2 steps 5–6: initialize platform adapter, register available
  // capabilities — docs/02 §6.4: the core never touches browser APIs itself.)
  const platform = opts?.platform ?? new WebPlatformAdapter();

  // Step 2 — App Engine runtime: commands, tasks, config, history, events,
  // signals. The engine's config (saved history position) persists through
  // the platform storage backend.
  // (docs/04 §3.2 steps 1–2: create runtime, initialize app engine.)
  const engine = Bootstrap.create({ backend: platform.storage });

  // Step 2a — The OBSERVABILITY services (notifications + logs) and the
  // PLUGIN system: notifications keep every published record for the shell's
  // status-bar bell / notification center; logs carry the developer-facing
  // trace; the plugin registry hosts installable plugins (enable state +
  // settings persist through the platform storage) and activates the BUILT-IN
  // UI accessibility plugin (contrast watching → notifications).
  const notifications = new NotificationService();
  const logs = new LogService();
  const pluginRegistry = new PluginRegistry({
    notifications,
    logs,
    events: engine.eventBus,
    storage: platform.storage,
  });
  const detachObservability = attachObservabilityBridge(engine, notifications, logs);
  pluginRegistry.register(UI_ACCESSIBILITY_PLUGIN);

  // Step 2b — Load the DOCUMENT (the source of truth). The persisted
  // document wins; a fresh install boots from the default document. Parse
  // failures fall back to the default (never a broken boot).
  let data: GraphicsDocumentData;
  let documentText: string;
  const documentKey = opts?.documentKey ?? DOCUMENT_STORAGE_KEY;
  const persisted = platform.storage.load(documentKey);
  if (persisted != null) {
    const parsed = parseGraphicsDocument(persisted);
    if (parsed.ok) {
      data = parsed.data;
      documentText = persisted;
    } else {
      console.warn("[document] persisted document failed to parse — falling back to the default:", parsed.error);
      data = mustParseDefaultDocument();
      documentText = DEFAULT_GRAPHICS_DOCUMENT;
    }
  } else if (opts?.defaultDocument != null) {
    // FOCUSED-APP default DOCUMENT override (the application builder): the
    // app's own seed text — a clean builder document with the starter
    // graph. Parse failures fall back to the graphics default (never a
    // broken boot).
    const seedText = opts.defaultDocument;
    const parsed = parseGraphicsDocument(seedText);
    if (parsed.ok) {
      data = parsed.data;
      documentText = seedText;
    } else {
      console.warn("[document] focused-app default document failed to parse — falling back to the default:", parsed.error);
      data = mustParseDefaultDocument();
      documentText = DEFAULT_GRAPHICS_DOCUMENT;
    }
  } else {
    data = mustParseDefaultDocument();
    documentText = DEFAULT_GRAPHICS_DOCUMENT;
  }

  // Step 3 — Domain Engines, seeded FROM the document. Docking layout first
  // (the [docking] section; fallback to the default layout), then the mark
  // position-as-saved dance (a fresh application is not dirty).
  // (docs/04 §3.2 steps 7–8: initialize domain foundation + domain engine.)
  let layout = defaultDockLayout();
  if (data.dockingText.trim().length > 0) {
    try {
      layout = parseDockTree(data.dockingText);
    } catch {
      console.warn("[document] docking section failed to parse — using the default layout");
    }
  }
  // One-time layout migration: documents saved before the effects panels
  // existed get "3D Modifiers" / "Vector Effects" docked beside Layers / Board
  // (idempotent — layouts that already carry the panels pass through).
  // and documents saved with the STANDALONE color-ramp / color-ranges docks
  // (retired — the COMBINED fills dock owns both components) get those
  // panels converted to "Color Fills" (idempotent as well)
  // and documents saved while the dev panel was a DOCK lose that panel —
  // the dev panel is a floating window now, never a node in its own tree.
  stripDockTreePanels(layout);
  if (opts?.dockLayout != null) {
    // FOCUSED-APP OVERRIDE (the vector studio): the custom dock layout seeds
    // FRESH installs — exactly two docks, never the legacy migrations (a
    // focused app has no pre-effects documents to migrate; running them
    // would re-add panels beyond its two docks). This app's own persisted
    // document (loaded above under its own storage key) wins after first
    // use — its [docking] section is authoritative.
    if (persisted == null) {
      try {
        layout = parseDockTree(opts.dockLayout);
      } catch {
        /* keep the default — never a broken boot */
      }
    }
  } else {
    migrateDockLayoutForEffects(layout);
    migrateDockLayoutForFills(layout);
  }
  const domain = new DockingDomainEngine(engine, layout);
  domain.markSaved();

  // Step 3b — Undo coordinator over the shared history store. Every domain
  // engine (docking + timeline + board + layers) registers as a participant;
  // app.undo / app.redo dispatch to whoever owns the undone entries.
  const undo = new UndoCoordinator(engine);
  undo.addParticipant(domain);

  // Step 3c — Content domain engines, all seeded from the document:
  // layers (tree + app visuals + group visuals), board (items derived from
  // the layer tree + the [board] view/settings), timeline (the [timeline]
  // section).
  const layers = new LayersEngine(
    engine,
    cloneLayerTreeState(data.layerTree),
    new Map(data.visuals),
    new Map(data.groupVisuals),
  );
  layers.markSaved();
  undo.addParticipant(layers);

  const board = new BoardEngine(engine, buildBoardStateFrom(data));
  board.markSaved();
  undo.addParticipant(board);

  const timeline = new AnimationTrackEngine(engine, cloneTimelineState(data.timeline));
  // the document's WHOLE animations (each its own timeline + [anim] links):
  // the constructor's state is the first one; the parsed list (when richer)
  // replaces it and the ACTIVE id selects the one every dock watches
  if (data.animations.length > 0) {
    timeline.loadAnimations(
      data.animations.map((a) => ({
        id: a.id,
        name: a.name,
        state: cloneTimelineState(a.state),
      })),
      data.activeAnimationId,
    );
  }
  timeline.markSaved();
  undo.addParticipant(timeline);

  // Step 3c-b — The audio processed-object engine (the app's second object
  // family beside the shapes), seeded from the document's [audio] section.
  const audio = new AudioEngine(engine, {
    objects: structuredClone([...data.audio]),
    nextId: Math.max(0, ...data.audio.map((o) => Number(/^au(\d+)$/.exec(o.id)?.[1] ?? 0))) + 1,
  });
  audio.markSaved();
  undo.addParticipant(audio);

  // Step 3c-c — The nodes-graph engine (the third editor), seeded from the
  // document's [graph] section (shape nodes already reconciled with the
  // layers at parse time; ensureShapeNodes keeps them aligned live).
  const graph = new NodeGraphEngine(engine, structuredClone(data.graph));
  graph.markSaved();
  undo.addParticipant(graph);

  // Step 3c-d — The colors engine (palettes/swatches — the picker tabs),
  // seeded from the document's [colors] section.
  const colors = new ColorsEngine(engine, { palettes: structuredClone([...data.colors]), nextId: 0 });
  colors.markSaved();
  undo.addParticipant(colors);

  // Step 3c-e — The world-3d engine (the 3D WORLD: unordered scene tree +
  // turntable camera), seeded from the document's [scene3d] section.
  const world3d = new World3dEngine(engine, structuredClone(data.scene3d));
  world3d.markSaved();
  undo.addParticipant(world3d);

  // Step 3c-f — The vector-effects engine (the 2D VECTOR-GRAPHICS effects:
  // per-shape ordered effect stacks + baked outlines), seeded from the
  // document's [vectorfx] section. The board renders the evaluated
  // outlines through its app-side painter template (the reusable board
  // foundation stays untouched).
  const vectorFx = new VectorEffectsEngine(engine, structuredClone(data.vectorFx));
  vectorFx.markSaved();
  undo.addParticipant(vectorFx);

  // Step 3c-f' — The OBJECT-PROPS engine (the per-object visual/authoring
  // props: 3D mesh shading/display, 3D camera fisheye, vector path types),
  // seeded from the document's [objprops] section (empty on fresh
  // installs). The object-properties panel edits it through the
  // objprops.set command; the board painter reads the vector path type; the
  // 3D viewport reads shading/display/fisheye through its context hooks.
  const objProps = new ObjectPropsEngine(engine, structuredClone(data.objectProps));
  undo.addParticipant(objProps);

  // Step 3c-g — The TAGGING engine (the reusable tagging utility from the
  // domain foundations): the tag vocabulary + entity↔tag relation for the
  // scene objects (the outliner's tag chips / popovers consume it through
  // the scene-tree context; commands route through scene3d.tag.*).
  const tagging = new TaggingEngine(engine, structuredClone(data.tags));
  undo.addParticipant(tagging);

  // Step 3d — The graphics document engine: mediation (layer↔board single-
  // undo transactions), deferred self-healing syncs, BIDIRECTIONAL selection
  // mirroring, the [anim] links that drive the board from the timeline, the
  // audio↔timeline mediation, the graph↔layers↔animation mediation (shape
  // nodes follow their layers; graph links drive the animatable properties)
  // and autosave through the platform storage.
  const doc = new GraphicsDocumentEngine({
    engine,
    layers,
    board,
    timeline,
    audio,
    graph,
    colors,
    world3d,
    vectorFx,
    objProps,
    tagging,
    domain,
    storage: platform.storage,
    documentText,
    name: data.name,
    // per-application documents persist under their own key (the focused
    // vector studio never touches the graphics app's document)
    storageKey: opts?.documentKey,
  });

  // Step 4 — User-modifiable registries + configuration: settings live in
  // their own ConfigStore over the platform storage; the theme registry
  // syncs its active theme from the persisted `ui.theme_id`; the shortcut
  // registry starts empty (defaults bound at command registration).
  // (docs/04 §3.2 steps 11–12: register commands/queries, load user config.)
  const settings = new Settings(new ConfigStore(SETTINGS_SCHEMA, platform.storage));
  const themes = new ThemeRegistry();
  themes.set_active(settings.get("ui.theme_id", "midnight"));
  // restore the persisted appearance mode — the registry validates the id
  // against the active theme's modes (builtin dark/light and the USER-DEFINED
  // modes it loads itself from its own store) and falls back to the base
  // mode when the persisted id is stale
  themes.setMode(settings.get("ui.theme_mode", "dark"));
  const shortcuts = new ShortcutRegistry();

  // Step 5 — UI Manager: wires the engine/domain/registries into the
  // DockingViewContext + ShellContext contracts and subscribes to the
  // docking.change signal and app.* events. The panel-content registry maps
  // the live content components (track editor, board, layers) to their
  // docking content types — docks with those types mount the real component
  // instead of the generic placeholder.
  // (docs/04 §3.2 step 13: initialize UI.)

  /** Mediated timeline execution: the track set is DERIVED from the item
   *  model — keyframe tracks belong to items (one per layer, created with
   *  their item), clip tracks belong to audio objects. Free-standing track
   *  creation is redirected ("add clip track" imports audio; "add keyframe
   *  track" explains the model); removing an item track clears its
   *  keyframes (the track itself follows its item). Ops that would orphan
   *  or desync AUDIO objects route through the document engine (single-undo
   *  transactions that maintain the audio↔track link). */
  const executeMediatedTimelineOp = (op: TimelineOperation): { ok: true } | { ok: false; error: string } => {
    switch (op.type) {
      case "AddTrack": {
        if (op.track.type === "clip") {
          // clip tracks ARE audio objects in this app → create one. The
          // INSTANT demo variant (synthesized asset + waveform, no file
          // picker) — the track editor's "create new track" button and the
          // old add-clip button land a usable track immediately; importing
          // a real audio FILE stays on the "Add Audio Track" command (the
          // track-editor context menu / command palette).
          const handler = engine.commandRegistry.getHandler("audio.add-demo");
          if (handler) {
            handler.execute({ data: undefined }, { executionId: "exec-track-editor" }, engine.engineRef());
          }
          return { ok: true }; // the demo flow toasts on completion
        }
        return {
          ok: false,
          error: "keyframe tracks are created with their items — select an item and use an Animate command to record keyframes",
        };
      }
      case "RemoveTrack": {
        const layerId = doc.layerOfItemTrack(op.trackId);
        if (layerId != null) {
          // item track: remove the WHOLE track (keyframes included) — the
          // engine's tombstone keeps the empty row from reappearing until
          // the layer records a new keyframe (its recording resurrects it)
          const r = doc.removeItemTrackOfLayer(layerId);
          if (!r.ok) return { ok: false, error: r.error };
          engine.eventBus.publish({
            type: "app.toast",
            payload: { label: "removed track (records again on the next keyframe)", mode: "insert" },
          });
          return { ok: true };
        }
        if (doc.audioOfTrack(op.trackId)) {
          const r = doc.removeAudioOfTrack(op.trackId);
          return r.ok ? { ok: true } : { ok: false, error: r.error };
        }
        break;
      }
      case "RemoveClips": {
        // deleting an audio clip deletes the audio (object + track) — the
        // clip IS the audio's placement on the timeline
        const audioObj = doc.audioOfTrack(op.trackId);
        if (audioObj) {
          const track = timeline.state.tracks.find((t) => t.id === op.trackId);
          if (track?.type === "clip" && track.clips.some((c) => op.clipIds.includes(c.id))) {
            const r = doc.removeAudioOfTrack(op.trackId);
            return r.ok ? { ok: true } : { ok: false, error: r.error };
          }
        }
        break;
      }
      case "SetTrackMeta": {
        // On AUDIO tracks the eye button means MUTE (visible ⇄ unmuted): a
        // visibility patch toggles the audio object's mute instead — the
        // track's own visible flag stays untouched (the waveform dims via
        // .al-muted instead of the whole row double-dimming). Lock patches
        // ride through as plain timeline ops.
        if (doc.audioOfTrack(op.trackId) && op.patch.visible != null) {
          const r = doc.toggleAudioMuteOfTrack(op.trackId);
          if (!r.ok) return { ok: false, error: r.error };
          if (op.patch.locked == null) return { ok: true }; // mute-only toggle
        }
        break;
      }
    }
    const r = timeline.execute(op);
    if (r.ok) return { ok: true };
    return { ok: false, error: timelineErrorToString(r.error) };
  };

  /** Command runner used by the app's view-context adapters + templates
   *  (layers rows, drag & drop, track sub-row record buttons, audio animate
   *  buttons) — the same registry the palette / menus / shortcuts use. */
  const runCommand = (id: string, commandData?: unknown): boolean => {
    const handler = engine.commandRegistry.getHandler(id);
    if (!handler) return false;
    const result = handler.execute(
      { data: commandData },
      { executionId: "exec-view-context" },
      engine.engineRef(),
    );
    return result.success;
  };

  /** Composition-level unsubscribe bag (torn down in dispose). */
  const disposablesSync: Array<() => void> = [];

  /** The CURRENT COLOR follows the selection: for a GRADIENT shape the
   *  ACTIVE STOP's color is the current color (the ramp's active thumb is
   *  "the current color to process in the system" — the stop index rides
   *  the color store); for solid shapes the single selected shape's
   *  AUTHORING fill; the last edited color when nothing is selected.
   *  Shape-color changes + scrubbing reflect back onto every editor.
   *
   *  THE AUTHORING COLOR, NEVER THE EVALUATED ONE (the props-group
   *  discipline): the editors must never "see" the FINAL composed color —
   *  each owns exactly its own props (hue / lightness / contrast / alpha)
   *  in the store, and only genuinely EXTERNAL authoring changes (a
   *  selection switch, an undo, a direct board edit) re-derive the bundle.
   *  Reading the ANIMATED / graph-evaluated override here would feed the
   *  render evaluation back into the editors mid-edit — the classic
   *  "shaking thumb" feedback loop on animated or graph-driven shapes
   *  (the write lands on the authored base, the evaluation re-reads the
   *  keyframed/driver value, the echo re-derives the bundle from it, the
   *  next pointer move re-writes …). Graph-driven fills therefore read
   *  the DRIVER VALUE NODE (their authoring source of truth — the color
   *  system writes into the driver), everything else reads shape.color. */
  {
    const authoredColorOf = (layerId: string, shape: { color: string }): string => {
      const driver = doc.colorValueDriverOfLayer(layerId);
      if (driver != null) {
        const node = graph.state.nodes.find((n) => n.id === driver);
        if (node && node.kind === "value") {
          const value = (node.payload as { value?: unknown }).value;
          if (typeof value === "number" && Number.isFinite(value)) return decodeHexColor(value);
        }
      }
      return shape.color;
    };
    const syncCurrentColor = (): void => {
      const sel = layers.state.selectedIds;
      if (sel.length !== 1) return; // 0 or multi: keep the working color
      const node = layers.state.nodes.find((n) => n.id === sel[0]);
      if (!node || node.kind !== "layer") return;
      const visual = layers.getVisual(node.id);
      if (!visual) return;
      const shape = board.state.items.find((it) => it.id === visual.shapeId);
      if (!shape) return;
      // the color's ALPHA follows the layer visual's opacity too — the
      // alpha range reads back what the selection paints (they share the
      // same channel; colors.set-alpha writes it)
      setCurrentColorAlpha(visual.opacity / 100);
      const gradient = shapeGradientOf(shape);
      if (gradient) {
        const active = getActiveGradientStop();
        const index =
          active && active.layerId === node.id
            ? Math.max(0, Math.min(active.index, gradient.length - 1))
            : 0;
        setActiveGradientStop({ layerId: node.id, index }, gradient[index].color);
        return;
      }
      if (getActiveGradientStop() != null) setActiveGradientStop(null);
      setCurrentColor(authoredColorOf(node.id, shape));
    };
    disposablesSync.push(layers.onStateChange(syncCurrentColor));
    disposablesSync.push(board.onStateChange(syncCurrentColor));
    disposablesSync.push(doc.onAnimationChange(syncCurrentColor));
    syncCurrentColor();
  }

  /** Per-track sub-row EXPANSION, persisted at the composition level: dock
   *  re-renders (undo/redo rebuild panel content) remount the track editor
   *  fresh — the component routes its expansion reads/writes through these
   *  hooks so the collapsed/expanded state survives those remounts. */
  const expandedTrackRows = new Set<string>();

  /** View-context adapter for the track editor — MEDIATED through the
   *  document engine: timeline ops that touch AUDIO-linked tracks keep the
   *  audio side consistent inside one undo group. The AUDIO clip content
   *  (waveform) renders through the app's lane template; the KEYFRAME shape
   *  designs + per-property sub-row labels render through the app's
   *  keyframe template; audio state changes re-render the editor like
   *  timeline ones. */
  const trackEditorContext: TrackEditorViewContext = {
    getState: () => cloneTimelineState(timeline.state),
    onStateChange: (cb) => {
      const u1 = timeline.onStateChange(cb);
      const u2 = audio.onStateChange(cb); // volume / mute → waveform re-render
      // BOARD changes re-render too — the FILL GROUP tree follows the
      // owning layer's fill mode (a solid ⇄ gradient switch re-presents the
      // track's Fill sub-groups)
      const u3 = board.onStateChange(cb);
      return () => {
        u1();
        u2();
        u3();
      };
    },
    onPlayheadChange: (cb) => timeline.onPlayheadChange(cb),
    execute: (op: TimelineOperation) => {
      const r = executeMediatedTimelineOp(op);
      if (r.ok) return { ok: true };
      const error = r.error;
      engine.eventBus.publish({ type: "app.toast", payload: { label: error, mode: "insert" } });
      return { ok: false, error };
    },
    // The track's FILL MODE (the owning layer's shape shading): the Fill
    // group's sub-groups follow it — solid → one Color group; linear /
    // radial → the Gradient Points tree (per point: Color + Position).
    // null = unknown / non-vector track (the flat legacy grouping).
    fillModeOfTrack: (trackId) => {
      const layerId = doc.layerOfItemTrack(trackId);
      if (layerId == null) return null;
      return doc.shapeShadingOfLayer(layerId);
    },
    mutatePlayhead: (fn) => timeline.mutatePlayhead(fn),
    mutate: (fn) => timeline.mutate(fn),
    nextTrackId: () => timeline.nextTrackId(),
    nextKeyframeId: () => timeline.nextKeyframeId(),
    nextClipId: () => timeline.nextClipId(),
    laneTemplate: createAudioLaneTemplate({ audio, doc, runCommand }),
    keyframeTemplate: createTrackKeyframeTemplate({ doc, runCommand }),
    isTrackExpanded: (trackId) => expandedTrackRows.has(trackId),
    setTrackExpanded: (trackId, expanded) => {
      if (expanded) expandedTrackRows.add(trackId);
      else expandedTrackRows.delete(trackId);
    },
    // GRADIENT group labels: resolve a stop id to its 1-based index among
    // the OWNING shape's stops ("Stop N"). Stop ids are session-globally
    // unique ("gs{n}" — monotonic, never reissued), and the index-derived
    // fallback keys "gs{n}" EMBED their index, so scanning the board for
    // the stop whose gradientStopKeyOf matches yields the right index
    // regardless of which shape answers; null when nothing resolves (the
    // component falls back to the "Gradient point" label)
    resolveGradientStopIndex: (stopId) => {
      for (const item of board.state.items) {
        const stops = shapeGradientOf(item);
        if (stops == null) continue;
        for (let i = 0; i < stops.length; i++) {
          if (gradientStopKeyOf(stops[i], i) === stopId) return i + 1;
        }
      }
      return null;
    },
    // WHOLE-ANIMATION management (the toolbar's selection menu + create /
    // remove): the timeline engine owns the list; the board / 3D viewport /
    // props docks follow the ACTIVE animation through its state/playhead
    // listeners (a switch re-evaluates every animated value)
    animations: {
      list: () =>
        timeline.listAnimations().map((a) => ({ id: a.id, name: a.name })),
      activeId: () => timeline.activeAnimationId,
      select: (id) => {
        if (!timeline.switchAnimation(id)) return;
        engine.eventBus.publish({
          type: "app.toast",
          payload: {
            label: `animation: ${timeline.activeAnimation().name}`,
            mode: "insert" as DragMode,
          },
        });
      },
      create: () => {
        timeline.addAnimation();
        engine.eventBus.publish({
          type: "app.toast",
          payload: {
            label: `animation: ${timeline.activeAnimation().name}`,
            mode: "insert" as DragMode,
          },
        });
      },
      remove: (id) => {
        if (!timeline.removeAnimation(id)) return;
        engine.eventBus.publish({
          type: "app.toast",
          payload: { label: "animation removed", mode: "insert" as DragMode },
        });
      },
      rename: (id, name) => timeline.renameAnimation(id, name),
      onChange: (cb) => timeline.onAnimationsChange(cb),
    },
  };

  /** Live view actions — MULTIPLE panels may be mounted at once (the Layout
   *  menu can add Board / Nodes Graph docks freely); every mount owns a SLOT
   *  and the live actions always come from the newest still-mounted view, so
   *  closing one of several instances never leaves a stale/disposed handle. */
  const boardViewSlots: { actions: BoardViewActions | null }[] = [];
  let liveBoardActions: BoardViewActions | null = null;
  /** Live-actions listeners — the board TOOLS dock refreshes its disabled
   *  state when a board view mounts/unmounts (the registry changes). */
  const boardActionsListeners = new Set<() => void>();
  const refreshLiveBoardActions = (): void => {
    liveBoardActions = null;
    for (let i = boardViewSlots.length - 1; i >= 0; i--) {
      if (boardViewSlots[i].actions) {
        liveBoardActions = boardViewSlots[i].actions;
        break;
      }
    }
    for (const cb of [...boardActionsListeners]) cb();
  };
  const graphViewSlots: { actions: NodeGraphActions | null }[] = [];
  let liveGraphActions: NodeGraphActions | null = null;
  const refreshLiveGraphActions = (): void => {
    liveGraphActions = null;
    for (let i = graphViewSlots.length - 1; i >= 0; i--) {
      if (graphViewSlots[i].actions) {
        liveGraphActions = graphViewSlots[i].actions;
        break;
      }
    }
  };
  /** Live BUILDER graph view actions — the Application Graph dock's own
   *  registry (the Node Inspector reads its SELECTION feed from it). The
   *  builder-graph dock ALSO registers into graphViewSlots above so the
   *  shared graph placement (graphPlace / graph.fit) works in the builder
   *  app, whose only graph dock is a builder-graph one. */
  const builderViewSlots: { actions: NodeGraphActions | null }[] = [];
  let liveBuilderGraphActions: NodeGraphActions | null = null;
  /** Builder live-actions listeners — the Node Inspector re-renders (and
   *  re-wires its selection subscription) when the registry changes. */
  const builderActionsListeners = new Set<() => void>();
  const refreshLiveBuilderGraphActions = (): void => {
    liveBuilderGraphActions = null;
    for (let i = builderViewSlots.length - 1; i >= 0; i--) {
      if (builderViewSlots[i].actions) {
        liveBuilderGraphActions = builderViewSlots[i].actions;
        break;
      }
    }
    for (const cb of [...builderActionsListeners]) cb();
  };

  /** View-context adapter for the node graph — MEDIATED: removing SHAPE
   *  nodes is redirected (they follow their layers, like item tracks);
   *  every other operation goes straight to the graph engine, whose state
   *  changes re-apply the animation (links drive the animatable
   *  properties) and re-save the document. The component itself wraps a
   *  BOARD view (grid/pan/zoom environment) and renders nodes/links on
   *  top; the app template renders each node kind's rows (shape props /
   *  value editor / math ops). */
  const nodeGraphContext: NodeGraphViewContext = {
    getState: () => structuredClone(graph.state),
    onStateChange: (cb) => graph.onStateChange(cb),
    execute: (op) => {
      if (op.type === "RemoveNodes") {
        const shapeIds = op.ids.filter((id) =>
          graph.state.nodes.some((n) => n.id === id && n.kind === "shape"),
        );
        if (shapeIds.length === op.ids.length) {
          const error = "shape nodes follow their layers — delete the layer instead";
          engine.eventBus.publish({ type: "app.toast", payload: { label: error, mode: "insert" } });
          return { ok: false, error };
        }
        if (shapeIds.length > 0) {
          const rest = op.ids.filter((id) => !shapeIds.includes(id));
          engine.eventBus.publish({
            type: "app.toast",
            payload: { label: "shape nodes follow their layers — removed the authorable nodes only", mode: "insert" },
          });
          const r = graph.execute({ type: "RemoveNodes", ids: rest });
          return r.ok ? { ok: true } : { ok: false, error: "remove failed" };
        }
      }
      const r = graph.execute(op);
      if (r.ok) return { ok: true };
      const error = "message" in r.error ? r.error.message : nodeGraphErrorToString(r.error);
      engine.eventBus.publish({ type: "app.toast", payload: { label: error, mode: "insert" } });
      return { ok: false, error };
    },
    mutate: (fn) => graph.mutate(fn),
    nextNodeId: () => graph.nextGraphNodeId(),
    nextLinkId: () => graph.nextGraphLinkId(),
    nodeTemplate: createNodeGraphTemplate({ doc, board, layers, runCommand }),
  };

  /** View-context adapter for the BUILDER graph (the Application Graph
   *  dock): the same engine wiring as nodeGraphContext minus the graphics
   *  app's SHAPE-node removal mediation (the builder's graph carries no
   *  shape nodes — every builder node is authorable) and with the BUILDER's
   *  node template (kind registry rows / connection cells / category chips). */
  const builderGraphContext: NodeGraphViewContext = {
    getState: () => structuredClone(graph.state),
    onStateChange: (cb) => graph.onStateChange(cb),
    execute: (op) => {
      const r = graph.execute(op);
      if (r.ok) return { ok: true };
      const error = "message" in r.error ? r.error.message : nodeGraphErrorToString(r.error);
      engine.eventBus.publish({ type: "app.toast", payload: { label: error, mode: "insert" } });
      return { ok: false, error };
    },
    mutate: (fn) => graph.mutate(fn),
    nextNodeId: () => graph.nextGraphNodeId(),
    nextLinkId: () => graph.nextGraphLinkId(),
    nodeTemplate: createBuilderNodeGraphTemplate({ getState: () => graph.state }),
  };

  /** View-context adapter for the board — MEDIATED through the document
   *  engine (every shape op keeps the layer side in sync within one undo
   *  group); layer visibility/locking and the playhead animation are
   *  consumed live through the app-driven contracts (hiddenItemIds /
   *  lockedItemIds / itemRenderProps / itemTransformOverride) and the
   *  composed subscription re-renders on engine or animation changes.
   *  SETTINGS changes repaint too: the canvas resolves its themed colors
   *  per render and the minimap overlay's visibility is the
   *  `board.minimap_visible` app setting (the toggle must be live). */
  const boardContext: BoardViewContext = {
    getState: () => cloneBoardState(board.state),
    onStateChange: (cb) => {
      const u1 = board.onStateChange(cb);
      const u2 = layers.onStateChange(cb); // hidden/locked/opacity changes → redraw
      const u3 = doc.onAnimationChange(cb); // playhead animation → redraw
      // settings changes → redraw (the minimap visibility + themed canvas
      // colors are resolved per render; lazy ref — ui is constructed after
      // this adapter, the board only ever mounts post-init)
      const u4 = uiRef != null ? uiRef.onSettingsChange(cb) : null;
      return () => {
        u1();
        u2();
        u3();
        u4?.();
      };
    },
    execute: (op: BoardOperation) => {
      const r = doc.executeBoardOp(op);
      if (r.ok) return { ok: true };
      const error = r.error;
      engine.eventBus.publish({ type: "app.toast", payload: { label: error, mode: "insert" } });
      return { ok: false, error };
    },
    mutate: (fn) => board.mutate(fn),
    nextShapeId: () => board.nextShapeId(),
    hiddenItemIds: () => doc.hiddenShapeIds(),
    lockedItemIds: () => doc.lockedShapeIds(),
    itemRenderProps: (id) => doc.itemRenderProps(id),
    itemTransformOverride: (id) => doc.itemTransformOverride(id),
    itemDrawTemplate: createBoardItemDrawTemplate((itemId) => {
      // the app's effects-aware painter: shapes carrying vector effects —
      // their OWN stack or any ancestor GROUP's stack (group subjects are
      // fully recognized: the group's stack folds over every member in the
      // group's local space) — render their EVALUATED outlines (the
      // reusable board foundation is untouched — a pure Template concern)
      const item = board.state.items.find((it) => it.id === itemId);
      if (!item) return null;
      const polys = groupAwareOutline(groupEffectsDeps, item);
      if (polys != null && polys.length > 0) return polys;
      return null;
    }, (itemId) => {
      // the authored PATH CONSTRUCTION ([objprops] vector family): a
      // "bezier" path paints the rounded-corner base primitives
      const entry = objProps.state.byObject[objectPropsKey("vector", itemId)];
      return entry?.pathType ?? null;
    }),
    // ---- gradient gizmo integration (the color store's active stop) ----
    /** The color system's ACTIVE gradient stop as a board item + stop id
     *  (null when the selection isn't shading a gradient — solid shapes
     *  process their own fill). The stop id prefers the stop's authored id
     *  and falls back to the index-derived key "gs{n}" — the same key the
     *  gizmo resolves stops by. */
    getActiveGradientStop: (): { itemId: string; stopId: string } | null => {
      const active = getActiveGradientStop();
      if (active == null) return null;
      const visual = layers.getVisual(active.layerId);
      if (!visual) return null;
      const shape = board.state.items.find((it) => it.id === visual.shapeId);
      if (!shape || shapeShadingOf(shape) === "solid") return null;
      const stops = shapeGradientOf(shape);
      if (!stops || active.index < 0 || active.index >= stops.length) return null;
      return { itemId: shape.id, stopId: stops[active.index].id ?? `gs${active.index}` };
    },
    /** The user clicked a gradient stop handle on the board — resolve the
     *  owning layer + the stop's INDEX (exact id match first, then the
     *  index-derived "gs{n}" key) and make it the color store's active
     *  stop, applying its color as the current color (the same path the
     *  composition's selection sync uses). */
    onGradientStopSelect: (itemId: string, stopId: string): void => {
      const layerId = doc.layerOfShape(itemId);
      if (layerId == null) return;
      const visual = layers.getVisual(layerId);
      if (!visual) return;
      const shape = board.state.items.find((it) => it.id === visual.shapeId);
      if (!shape) return;
      const stops = shapeGradientOf(shape);
      if (!stops) return;
      let index = stops.findIndex((s) => s.id === stopId);
      if (index < 0) {
        const m = /^gs(\d+)$/.exec(stopId);
        if (m) {
          const i = Number(m[1]);
          if (i >= 0 && i < stops.length) index = i;
        }
      }
      if (index < 0) return;
      setActiveGradientStop({ layerId, index }, stops[index].color);
    },
  };

  /** View-context adapter for the layers list — structural gestures are
   *  MEDIATED through the document engine so board z-order follows
   *  reorders/groups inside the same undo transaction, and they run as
   *  COMMANDS (layers.move / layers.toggle-expanded) so every mutation is
   *  command-driven. */
  const layersViewContext: LayersViewContext = {
    getState: () => cloneLayerTreeState(layers.state),
    onStateChange: (cb) => layers.onStateChange(cb),
    execute: (op) => {
      if (op.type === "MoveNode") {
        const ok = runCommand("layers.move", { id: op.id, parentId: op.parentId, beforeId: op.beforeId });
        return ok ? { ok: true } : { ok: false, error: "move failed" };
      }
      if (op.type === "SetExpanded") {
        const ok = runCommand("layers.toggle-expanded", { nodeId: op.id, expanded: op.expanded });
        return ok ? { ok: true } : { ok: false, error: "expand failed" };
      }
      const r = doc.executeLayerTreeOp(op);
      if (r.ok) return { ok: true };
      engine.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" } });
      return { ok: false, error: r.error };
    },
    mutate: (fn) => layers.mutate(fn),
  };

  /** Shared deps for the color EDITOR docks (wheel / circle / ramp /
   *  ranges): the settings-driven options + the settings-change feed. The
   *  lazy indirection exists because `ui` is constructed after the
   *  registry — the factories only ever run once docks mount (post-init). */
  const colorToolDeps = (): ColorToolPanelDeps => ({
    doc,
    runCommand,
    settings,
    onSettingsChange: (cb) => ui.onSettingsChange(cb),
    writeSetting: (key, value) => ui.settingsWriter().set(key, value),
  });

  /** Live 3D-viewport slots (multi-instance safe — same discipline as the
   *  board/graph slots): the newest still-mounted viewport provides the
   *  live view actions the scene3d view commands route through. */
  const viewportSlots: { actions: Viewport3dActions | null }[] = [];
  let liveViewportActions: Viewport3dActions | null = null;
  const refreshLiveViewportActions = (): void => {
    liveViewportActions = null;
    for (let i = viewportSlots.length - 1; i >= 0; i--) {
      if (viewportSlots[i].actions) {
        liveViewportActions = viewportSlots[i].actions;
        break;
      }
    }
  };

  /** View-context adapter for the 3D VIEWPORT: the world-3d engine is the
   *  single source of truth; selection + camera are transient mutations,
   *  structural intents go through the command registry. The theme feed is
   *  lazily resolved (ui is constructed after this adapter). */
  const viewport3dContext: Viewport3dContext = {
    getWorld: () => world3d.state,
    onWorldChange: (cb) => world3d.onStateChange(cb),
    selectObjects: (ids, activeId) => world3d.setSelection(ids, activeId),
    setCamera: (camera) =>
      world3d.mutate((s) => {
        s.view = camera;
      }),
    // gizmo drags: one COALESCED SetTransform per drag (one undo step) +
    // AUTO-KEY the object's animated TRS channels at the playhead (an
    // animated channel stays editable at any time — record-on-edit, the
    // same semantics the board's vector auto-key follows)
    transformObject: (id, transform, coalesceKey) => {
      engine.transactionManager.begin();
      world3d.execute({ type: "SetTransform", id, transform }, { coalesceKey });
      doc.autoKeyScene3dTransform(id, transform);
      engine.transactionManager.commit();
    },
    runCommand: (id, commandData) => {
      runCommand(id, commandData);
    },
    onThemeChange: (cb) => ui.onSettingsChange(cb),
    // per-object VISUAL PROPS ([objprops]: mesh shading/display, camera
    // fisheye) — the viewport applies them when building materials
    getObjectProps: (id) => {
      const object = world3d.state.objects.find((o) => o.id === id);
      if (!object) return undefined;
      return effectiveObjectProps(objProps.state, "scene3d", id, object.kind);
    },
    onObjectPropsChange: (cb) => objProps.onStateChange(cb),
    // the playhead's ANIMATION OVERRIDES (partial transforms + camera
    // focal/fisheye) — the viewport merges them onto the authored state
    getAnimOverride: (id) => doc.scene3dAnimOverrideOf(id) ?? undefined,
    onAnimOverrideChange: (cb) => doc.onScene3dAnimChange(cb),
  };

  /** View-context adapter for the SCENE TREE outliner (same discipline —
   *  plus the TAG SPACE surface: the outliner renders tag chips and its
   *  tag popovers route through scene3d.tag.* commands). */
  const sceneTreeContext: SceneTreeContext = {
    getWorld: () => world3d.state,
    onWorldChange: (cb) => world3d.onStateChange(cb),
    selectObjects: (ids, activeId) => world3d.setSelection(ids, activeId),
    runCommand: (id, commandData) => {
      runCommand(id, commandData);
    },
    getTags: () => tagging.state,
    onTagsChange: (cb) => tagging.onStateChange(cb),
  };

  /** The 3D MODIFIER stack as an effects-panel context: the subject is the
   *  ACTIVE scene object; the stack is its ordered modifier list; every
   *  intent routes through the scene3d.modifier.* commands. */
  const sceneModifiersContext: EffectsPanelContext = {
    title: "3D Modifiers",
    commandPrefix: "scene3d.modifier",
    kinds: SCENE_MODIFIER_KINDS,
    getSubject: () => {
      const state = world3d.state;
      if (state.activeId == null) return null;
      const object = state.objects.find((o) => o.id === state.activeId);
      if (!object) return null;
      return { id: object.id, label: object.name, typeLabel: SCENE_KIND_LABELS[object.kind] };
    },
    onSubjectChange: (cb) => world3d.onStateChange(cb),
    getEffects: () => {
      const state = world3d.state;
      if (state.activeId == null) return [];
      const object = state.objects.find((o) => o.id === state.activeId);
      if (!object) return [];
      return object.modifiers.map((m, index) => ({
        id: m.id,
        kind: m.type,
        enabled: m.enabled,
        expanded: m.expanded,
        index,
        params:
          m.type === "array"
            ? ({ count: m.count, offsetX: m.offset.x, offsetY: m.offset.y, offsetZ: m.offset.z } as Record<string, number>)
            : ({} as Record<string, number>),
      }));
    },
    onEffectsChange: (cb) => world3d.onStateChange(cb),
    runCommand: (id, commandData) => {
      runCommand(id, commandData);
    },
  };

  /** The board's active subject (the effects subject): the LAST selected
   *  node of the LAYERS selection (the object selection — groups keep their
   *  own id there; the board mirrors them as their member shapes): a GROUP
   *  is a fully-recognized effects subject, a LAYER the plain shape. */
  const groupEffectsDeps: GroupEffectsDeps = { board, layers, vectorFx };
  const activeBoardShape = (): { id: string; label: string; typeLabel: string } | null => {
    const sel = layers.state.selectedIds;
    for (let i = sel.length - 1; i >= 0; i--) {
      const node = layers.state.nodes.find((n) => n.id === sel[i]);
      if (!node) continue;
      if (node.kind === "group") {
        return { id: node.id, label: node.name, typeLabel: "Group" };
      }
      const item = board.state.items.find((it) => it.id === node.id);
      if (!item) continue;
      return { id: node.id, label: node.name, typeLabel: SHAPE_LABELS[item.type] };
    }
    return null;
  };

  /** The VECTOR-EFFECT stack as an effects-panel context: the subject is the
   *  selected board shape; intents route through vector.effect.* commands. */
  const vectorEffectsContext: EffectsPanelContext = {
    title: "Vector Effects",
    commandPrefix: "vector.effect",
    kinds: VECTOR_EFFECT_KINDS,
    getSubject: () => activeBoardShape(),
    onSubjectChange: (cb) => {
      const u1 = board.onStateChange(cb);
      const u2 = layers.onStateChange(cb);
      return () => {
        u1();
        u2();
      };
    },
    getEffects: () => {
      const subject = activeBoardShape();
      if (!subject) return [];
      const stack = vectorFx.effectsOfShape(subject.id);
      return stack.map((e, index) => ({
        id: e.id,
        kind: e.kind,
        enabled: e.enabled,
        expanded: e.expanded,
        index,
        params:
          e.kind === "array"
            ? ({
                count: e.count,
                offsetX: e.offsetX,
                offsetY: e.offsetY,
                rotationStep: e.rotationStep,
                scaleStep: e.scaleStep,
              } as Record<string, number>)
            : ({
                centerX: e.centerX,
                centerY: e.centerY,
                radius: e.radius,
                strength: e.strength,
              } as Record<string, number>),
      }));
    },
    onEffectsChange: (cb) => vectorFx.onStateChange(cb),
    runCommand: (id, commandData) => {
      runCommand(id, commandData);
    },
  };

  /** The OBJECT PROPERTIES panel's context: the ACTIVE OBJECT's authoring
   *  properties, switching by family — the LAST SELECTION decides (the
   *  selectionFamily rule: a fresh selection in the 3D viewport / scene
   *  tree makes the scene3d family active, a fresh layers/board selection
   *  makes the vector family active; when both selections coexist — they
   *  are separate engines' state and neither clears the other — whichever
   *  was made LAST wins, so the panel always reflects what the user just
   *  selected, from whichever surface). 3D transforms/sizes go straight to
   *  the world-3d engine (coalesced gizmo-parity ops); vector shape patches
   *  run as mediated board SetItems (single-undo, auto-key aware); layer
   *  opacity patches the layers engine's visual op; object-props patches
   *  route through the objprops.set COMMAND (the pipeline discipline). The
   *  ANIMATION hooks (register dots) route through the item.animate-keyframe
   *  / scene3d.animate-keyframe commands. */
  let lastObjectFamily: "scene3d" | "vector" = "vector";
  /** The family of the MOST RECENT selection change (see the rule above),
   *  tracked by diffing both engines' selection state on every change. */
  let lastSelectionFamily: "scene3d" | "vector" = "vector";
  {
    let prev3dSel = world3d.state.selectedIds.join(",");
    let prevLayerSel = layers.state.selectedIds.join(",");
    world3d.onStateChange(() => {
      const cur = world3d.state.selectedIds.join(",");
      if (cur !== prev3dSel) {
        prev3dSel = cur;
        if (world3d.state.selectedIds.length > 0) lastSelectionFamily = "scene3d";
      }
    });
    layers.onStateChange(() => {
      const cur = layers.state.selectedIds.join(",");
      if (cur !== prevLayerSel) {
        prevLayerSel = cur;
        if (layers.state.selectedIds.length > 0) lastSelectionFamily = "vector";
      }
    });
  }
  const objectPropertiesContext: ObjectPropertiesContext = {
    getFamily: () => {
      const has3dSel = world3d.state.selectedIds.length > 0;
      const hasLayerSel = doc.singleSelectedLayerId() != null;
      // nothing selected anywhere — keep addressing the last family (the
      // panel keeps its content instead of blanking on a deselect)
      if (!has3dSel && !hasLayerSel) return lastObjectFamily;
      if (has3dSel && !hasLayerSel) lastObjectFamily = "scene3d";
      else if (!has3dSel && hasLayerSel) lastObjectFamily = "vector";
      // both selections exist — the MOST RECENT selection wins (selecting a
      // vector shape after a 3D object, or vice versa, flips the panel)
      else lastObjectFamily = lastSelectionFamily;
      return lastObjectFamily;
    },
    onFamilyChange: (cb) => {
      // the family flips with the focused dock (ui state) and with either
      // family's selection — subscribe to every feed
      const u1 = world3d.onStateChange(cb);
      const u2 = layers.onStateChange(cb);
      const u3 = uiRef != null ? uiRef.onStateChange(cb) : null;
      return () => {
        u1();
        u2();
        u3?.();
      };
    },
    getActiveSceneObject: () => {
      const state = world3d.state;
      if (state.activeId == null) return null;
      return state.objects.find((o) => o.id === state.activeId) ?? null;
    },
    onWorldChange: (cb) => world3d.onStateChange(cb),
    // one COALESCED SetTransform per field-edit burst (one undo step) +
    // AUTO-KEY the animated TRS channels at the playhead (record-on-edit)
    setSceneTransform: (id, transform, coalesceKey) => {
      engine.transactionManager.begin();
      world3d.execute({ type: "SetTransform", id, transform }, { coalesceKey });
      doc.autoKeyScene3dTransform(id, transform);
      engine.transactionManager.commit();
    },
    setSceneSize: (id, size, coalesceKey) => {
      world3d.execute({ type: "SetSize", id, size }, { coalesceKey });
    },
    // the object's GLOBAL (world) position: the local transform composed
    // through every ancestor's TRS (the object's own animated position
    // override at the playhead merged in — what the viewport shows)
    getSceneWorldPosition: (id) => {
      const byId = new Map(world3d.state.objects.map((o) => [o.id, o]));
      const object = byId.get(id);
      if (!object) return null;
      const override = doc.scene3dAnimOverrideOf(id);
      const local = { ...object.transform.position, ...(override?.position ?? {}) };
      // compose the ancestor chain (nearest first): p = parent.rotation ∘
      // (parent.scale ⊙ p) + parent.position — a plain TRS walk
      let p = { ...local };
      let cur = object;
      const guard = new Set<string>([id]);
      while (cur.parentId != null && !guard.has(cur.parentId)) {
        guard.add(cur.parentId);
        const parent = byId.get(cur.parentId);
        if (!parent) break;
        cur = parent;
        const t = parent.transform;
        // scale
        p = { x: p.x * t.scale.x, y: p.y * t.scale.y, z: p.z * t.scale.z };
        // rotate (XYZ euler, radians — matches the viewport's application
        // order closely enough for the dock's derived view)
        const { x: rx, y: ry, z: rz } = {
          x: (t.rotation.x * Math.PI) / 180,
          y: (t.rotation.y * Math.PI) / 180,
          z: (t.rotation.z * Math.PI) / 180,
        };
        const cosX = Math.cos(rx), sinX = Math.sin(rx);
        const cosY = Math.cos(ry), sinY = Math.sin(ry);
        const cosZ = Math.cos(rz), sinZ = Math.sin(rz);
        // R = Rz * Ry * Rx (three.js default 'XYZ' order)
        let x = p.x, y = p.y, z = p.z;
        // Rx
        let y1 = y * cosX - z * sinX;
        let z1 = y * sinX + z * cosX;
        // Ry
        let x2 = x * cosY + z1 * sinY;
        let z2 = -x * sinY + z1 * cosY;
        // Rz
        const x3 = x2 * cosZ - y1 * sinZ;
        const y3 = x2 * sinZ + y1 * cosZ;
        p = { x: x3 + t.position.x, y: y3 + t.position.y, z: z2 + t.position.z };
      }
      return p;
    },
    // the Global write: resolve the local transform that lands the object
    // at the world place (walk the parent chain INVERSELY)
    setSceneWorldPosition: (id, world, coalesceKey) => {
      const byId = new Map(world3d.state.objects.map((o) => [o.id, o]));
      const object = byId.get(id);
      if (!object) return;
      // build the parent chain (nearest first), then unwind
      const chain: Array<typeof object> = [];
      let cur = object;
      const guard = new Set<string>([id]);
      while (cur.parentId != null && !guard.has(cur.parentId)) {
        guard.add(cur.parentId);
        const parent = byId.get(cur.parentId);
        if (!parent) break;
        chain.push(parent);
        cur = parent;
      }
      let p = { ...world };
      for (const parent of chain) {
        const t = parent.transform;
        // translate
        p = { x: p.x - t.position.x, y: p.y - t.position.y, z: p.z - t.position.z };
        // rotate back: R⁻¹ = Rx(-x) * Ry(-y) * Rz(-z)
        const { x: rx, y: ry, z: rz } = {
          x: (-t.rotation.x * Math.PI) / 180,
          y: (-t.rotation.y * Math.PI) / 180,
          z: (-t.rotation.z * Math.PI) / 180,
        };
        const cosX = Math.cos(rx), sinX = Math.sin(rx);
        const cosY = Math.cos(ry), sinY = Math.sin(ry);
        const cosZ = Math.cos(rz), sinZ = Math.sin(rz);
        let x = p.x, y = p.y, z = p.z;
        // Rz(-z)
        const x1 = x * cosZ - y * sinZ;
        const y1 = x * sinZ + y * cosZ;
        // Ry(-y)
        const x2 = x1 * cosY - z * sinY;
        const z2 = x1 * sinY + z * cosY;
        // Rx(-x)
        const y3 = y1 * cosX - z2 * sinX;
        const z3 = y1 * sinX + z2 * cosX;
        // scale back
        p = {
          x: t.scale.x !== 0 ? x2 / t.scale.x : x2,
          y: t.scale.y !== 0 ? y3 / t.scale.y : y3,
          z: t.scale.z !== 0 ? z3 / t.scale.z : z3,
        };
      }
      const transform = {
        position: { ...object.transform.position },
        rotation: { ...object.transform.rotation },
        scale: { ...object.transform.scale },
      };
      transform.position = { x: round3(p.x), y: round3(p.y), z: round3(p.z) };
      world3d.execute({ type: "SetTransform", id, transform }, { coalesceKey });
    },
    getObjectProps: (family, id) => {
      // the kind refines the family defaults (mesh vs camera vs empty)
      const kind =
        family === "scene3d"
          ? (world3d.state.objects.find((o) => o.id === id)?.kind ?? "")
          : (board.state.items.find((it) => it.id === id)?.type ?? "");
      return effectiveObjectProps(objProps.state, family, id, kind);
    },
    setObjectProps: (family, id, patch, coalesceKey) => {
      runCommand("objprops.set", { family, id, patch, coalesce: coalesceKey });
    },
    onObjectPropsChange: (cb) => objProps.onStateChange(cb),
    // rename the ACTIVE object (the obj-props header's click-to-edit name):
    // the vector family addresses the LAYER (the layers.rename command —
    // the selection IS this layer), the scene3d family the OBJECT directly
    renameObject: (family, id, name) => {
      if (name.trim().length === 0) return;
      if (family === "scene3d") {
        runCommand("scene3d.rename", { id, name: name.trim() });
        return;
      }
      runCommand("layers.rename", { name: name.trim() });
    },
    getActiveShape: () => {
      const layerId = doc.singleSelectedLayerId();
      if (layerId == null) return null;
      const node = layers.state.nodes.find((n) => n.id === layerId);
      if (!node || node.kind !== "layer") return null;
      const visual = layers.getVisual(layerId);
      if (!visual) return null;
      const shape = board.state.items.find((it) => it.id === visual.shapeId);
      if (!shape) return null;
      return {
        layerId,
        layerName: node.name,
        visual: { opacity: visual.opacity, shapeId: visual.shapeId, shapeType: visual.shapeType },
        shape,
      };
    },
    // the panel re-renders on LAYERS changes (selection/structure) AND on
    // BOARD changes — the Gradient section's data (the shape's stops + the
    // Local Position group's derived values) lives in the board state, so a
    // fill-mode switch or a gradient edit must refresh it too
    onLayersChange: (cb) => {
      const u1 = layers.onStateChange(cb);
      const u2 = board.onStateChange(cb);
      const u3 = doc.onAnimationChange(cb);
      return () => {
        u1();
        u2();
        u3();
      };
    },
    // mediated board SetItems (fresh array + fresh object for the changed
    // shape only — the setShapeColorOfLayer discipline): the layer side
    // stays consistent and animated properties auto-key at the playhead
    updateShape: (layerId, patch, coalesceKey) => {
      const visual = layers.getVisual(layerId);
      if (!visual) return;
      const shape = board.state.items.find((it) => it.id === visual.shapeId);
      if (!shape) return;
      const clean: Partial<ShapeItem> = {};
      for (const [k, v] of Object.entries(patch)) {
        if (v !== undefined) (clean as Record<string, unknown>)[k] = v;
      }
      if (Object.keys(clean).length === 0) return;
      const items = board.state.items.map((it) => (it.id === shape.id ? { ...it, ...clean } : it));
      const r = doc.executeBoardOp(
        { type: "SetItems", items, selectedIds: [...board.state.selectedIds] },
        coalesceKey,
      );
      if (!r.ok) {
        engine.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" } });
      }
    },
    setLayerOpacity: (layerId, value, coalesceKey) => {
      const node = layers.state.nodes.find((n) => n.id === layerId);
      if (!node) return;
      const v = Math.max(0, Math.min(100, Math.round(value)));
      const r = layers.executeVisualOps(
        [
          node.kind === "group"
            ? { type: "PatchGroupVisual", id: layerId, patch: { opacity: v } }
            : { type: "PatchVisual", id: layerId, patch: { opacity: v } },
        ],
        { coalesceKey },
      );
      if (!r.ok) {
        layers.eventBus.publish({
          type: "app.toast",
          payload: { label: layers.errorToString(r.error), mode: "insert" },
        });
      }
    },
    // the Gradient section's write path: ONE stop's composed color / LOCAL
    // position through the doc engine's coalesced gradient setters (the
    // edits auto-key the animated gradient channels at the playhead inside
    // the same undo group), and the ANIMATION-ONLY alpha unit through the
    // explicit gradient-channel record
    patchGradientStop: (layerId, stopId, patch, coalesceKey) => {
      if (patch.positionX != null || patch.positionY != null) {
        const r = doc.setShapeGradientStopLocal(
          layerId,
          stopId,
          { x: patch.positionX, y: patch.positionY },
          coalesceKey,
        );
        if (!r.ok) {
          engine.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" } });
        }
      }
      if (patch.color != null) {
        const r = doc.setShapeGradientStopColorById(layerId, stopId, patch.color, coalesceKey);
        if (!r.ok) {
          engine.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" } });
        }
      }
      if (patch.channel != null && (patch.alpha != null || patch.recordValue != null)) {
        // an EXPLICIT channel record (the units not recoverable from a
        // color: per-stop ALPHA — no authored baseline — and per-stop
        // CONTRAST — a relative adjustment whose own value IS the record)
        const value = patch.alpha ?? patch.recordValue;
        const r = doc.recordChannelValue(layerId, patch.channel, value as number, coalesceKey);
        if (!r.ok) {
          engine.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" } });
        }
      }
    },
    // the gradient POINTS' composed local positions (the playhead's view —
    // animated position units merged onto the authored axis)
    getGradientPointLocals: (layerId) => doc.shapeGradientPointLocalsOf(layerId),
    // the Local Position group's unit write path: ONE axis of ONE point
    moveGradientStopLocal: (layerId, stopId, axis, value, coalesceKey) => {
      const r = doc.setShapeGradientStopLocal(
        layerId,
        stopId,
        axis === "x" ? { x: value } : { y: value },
        coalesceKey,
      );
      if (!r.ok) {
        engine.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" } });
      }
    },
    // ---- animation registration (the register dots) ----
    isChannelRegistered: (family, objectId, channel) => {
      if (family === "scene3d") {
        const track = doc.scene3dTrackOf(objectId);
        return track != null && track.keyframes.some((kf) => kf.channel === channel);
      }
      // vector: the panel addresses the SHAPE id — resolve its layer's track
      const layerId = doc.layerOfShape(objectId);
      if (layerId == null) return false;
      const track = doc.itemTrackOfLayer(layerId);
      return track != null && track.keyframes.some((kf) => kf.channel === channel);
    },
    registerChannel: (family, objectId, channel) => {
      if (family === "scene3d") {
        runCommand("scene3d.animate-keyframe", { objectId, channel });
        return;
      }
      const layerId = doc.layerOfShape(objectId);
      if (layerId == null) return;
      runCommand("item.animate-keyframe", { layerId, property: channel });
    },
    unregisterChannel: (family, objectId, channel) => {
      if (family === "scene3d") {
        const track = doc.scene3dTrackOf(objectId);
        if (track != null) runCommand("scene3d.unregister-channel", { trackId: track.id, channel });
        return;
      }
      const layerId = doc.layerOfShape(objectId);
      if (layerId == null) return;
      const track = doc.itemTrackOfLayer(layerId);
      if (track != null) runCommand("item.unregister-channel", { trackId: track.id, channel });
    },
    // ---- the CURRENT (playhead) animated values — the inputs display
    // these (interpolated between keyframes; the authored values apply
    // wherever a channel carries no keyframes) ----
    getChannelValues: (family, objectId) => {
      const out: Record<string, number> = {};
      if (family === "scene3d") {
        const o = doc.scene3dAnimOverrideOf(objectId);
        if (o) {
          if (o.position) {
            out["position.x"] = o.position.x;
            out["position.y"] = o.position.y;
            out["position.z"] = o.position.z;
          }
          if (o.rotation) {
            out["rotation.x"] = o.rotation.x;
            out["rotation.y"] = o.rotation.y;
            out["rotation.z"] = o.rotation.z;
          }
          if (o.scale) {
            out["scale.x"] = o.scale.x;
            out["scale.y"] = o.scale.y;
            out["scale.z"] = o.scale.z;
          }
          if (o.focal != null) out.focal = o.focal;
          if (o.fisheye != null) out.fisheye = o.fisheye;
        }
        return Object.keys(out).length > 0 ? out : null;
      }
      // vector — the panel addresses the SHAPE id: the composed anim
      // override (keyframes interpolated + graph drivers) carries the
      // current x/y/rotation/scale/opacity and the composed fill color,
      // from which the current hue/lightness derive
      const o = doc.shapeAnimOverrideOf(objectId);
      if (o) {
        if (o.x != null) out.x = o.x;
        if (o.y != null) out.y = o.y;
        if (o.rotation != null) out.rotation = o.rotation;
        if (o.scale != null) out.scale = o.scale;
        if (o.opacity != null) {
          out.opacity = o.opacity;
          out.alpha = o.opacity / 100;
        }
        if (o.color != null) {
          const hsl = rgbToHsl(hexToRgb(o.color));
          out.hue = hsl.h;
          out.lightness = hsl.l * 100;
        }
        // the per-stop GRADIENT units flatten into
        // "gradient.{stopId}.{prop}" keys — the Gradient section's inputs
        // read the interpolated values straight from them (the position
        // units are the LOCAL x/y of the point)
        if (o.gradient) {
          for (const [stopId, stop] of Object.entries(o.gradient)) {
            if (stop.positionX != null) out[`gradient.${stopId}.position.x`] = stop.positionX;
            if (stop.positionY != null) out[`gradient.${stopId}.position.y`] = stop.positionY;
            if (stop.hue != null) out[`gradient.${stopId}.hue`] = stop.hue;
            if (stop.lightness != null) out[`gradient.${stopId}.lightness`] = stop.lightness;
            if (stop.contrast != null) out[`gradient.${stopId}.contrast`] = stop.contrast;
            if (stop.alpha != null) out[`gradient.${stopId}.alpha`] = stop.alpha;
          }
        }
      }
      // contrast is RELATIVE (not recoverable from the composed color) —
      // read it straight from the channel's keyframes, interpolated at the
      // playhead
      const layerId = doc.layerOfShape(objectId);
      const track = layerId != null ? doc.itemTrackOfLayer(layerId) : null;
      const contrastKfs = track?.keyframes.filter((kf) => kf.channel === "contrast") ?? [];
      if (contrastKfs.length > 0) {
        out.contrast = evalKeyframesAt({ keyframes: contrastKfs }, timeline.state.playhead);
      }
      return Object.keys(out).length > 0 ? out : null;
    },
    // ---- explicit channel recording (animation-only units) ----
    // the props dock's rows whose value is NOT recoverable from a board
    // edit (the Color group's CONTRAST — a relative adjustment) record
    // their own channel value directly at the playhead
    recordChannelValue: (family, objectId, channel, value, coalesceKey) => {
      if (family !== "vector") return;
      const layerId = doc.layerOfShape(objectId);
      if (layerId == null) return;
      const r = doc.recordChannelValue(layerId, channel, value, coalesceKey);
      if (!r.ok) {
        engine.eventBus.publish({ type: "app.toast", payload: { label: r.error, mode: "insert" } });
      }
    },
    // ---- keyframe-aware dot states (the playhead) ----
    getPlayheadTime: () => timeline.state.playhead,
    // scrubbing/transport notifies the PLAYHEAD listeners only (structural
    // changes go to onStateChange) — subscribe to the right channel
    onPlayheadChange: (cb) => timeline.onPlayheadChange(cb),
    isChannelAtKeyframe: (family, objectId, channel) => {
      const time = timeline.state.playhead;
      // ±50ms — the ruler scrub has NO snapping, so "the track is at this
      // keyframe" must tolerate human click precision (a 1ms window would
      // make the dots practically never light while scrubbing back)
      const at = (kfs: readonly { channel: string | null; time: number }[]): boolean =>
        kfs.some((kf) => kf.channel === channel && Math.abs(kf.time - time) <= 0.05);
      if (family === "scene3d") {
        const track = doc.scene3dTrackOf(objectId);
        return track != null && at(track.keyframes);
      }
      const layerId = doc.layerOfShape(objectId);
      if (layerId == null) return false;
      const track = doc.itemTrackOfLayer(layerId);
      return track != null && at(track.keyframes);
    },
    removeKeyframeAtPlayhead: (family, objectId, channel) => {
      if (family === "scene3d") {
        const track = doc.scene3dTrackOf(objectId);
        if (track != null) runCommand("scene3d.remove-keyframe", { trackId: track.id, channel });
        return;
      }
      const layerId = doc.layerOfShape(objectId);
      if (layerId == null) return;
      const track = doc.itemTrackOfLayer(layerId);
      if (track != null) runCommand("item.remove-keyframe", { trackId: track.id, channel });
    },
    onTracksChange: (cb) => timeline.onStateChange(cb),
  };

  /** Content-type → live component factory ("app registers content types →
   *  component mapping"). Mounted by the docking surface, disposed on
   *  re-render/unmount. */
  let graphAutoFitted = false;
  /** The builder graph dock's own once-per-session fit flag. */
  let builderGraphAutoFitted = false;
  const panelContent: PanelContentRegistry = {
    "track-editor": (host) => mountTrackEditor(trackEditorContext, host),
    board: (host) => {
      // one slot per mounted Board panel (multi-instance safe — see above)
      const slot: { actions: BoardViewActions | null } = { actions: null };
      boardViewSlots.push(slot);
      const dispose = mountBoard(
        boardContext,
        host,
        (actions) => {
          slot.actions = actions;
          refreshLiveBoardActions();
        },
        {
          // the minimap overlay's visibility — the `board.minimap_visible`
          // app setting, resolved per render (the settings feed wired onto
          // boardContext.onStateChange re-renders the board on every change)
          minimapVisible: () => settings.get("board.minimap_visible", "true" as string) !== "false",
        },
      );
      return () => {
        dispose();
        const at = boardViewSlots.indexOf(slot);
        if (at >= 0) boardViewSlots.splice(at, 1);
        refreshLiveBoardActions();
      };
    },
    "node-graph": (host) => {
      const slot: { actions: NodeGraphActions | null } = { actions: null };
      graphViewSlots.push(slot);
      const dispose = mountNodeGraph(nodeGraphContext, host, (actions) => {
        slot.actions = actions;
        refreshLiveGraphActions();
        // fit ONCE per application session: dock re-renders (undo/redo) remount
        // the component fresh — the user's pan/zoom lives in the domain state
        // and must survive those remounts untouched
        if (!graphAutoFitted && actions) {
          graphAutoFitted = true;
          actions.zoomToFit();
        }
      });
      return () => {
        dispose();
        const at = graphViewSlots.indexOf(slot);
        if (at >= 0) graphViewSlots.splice(at, 1);
        refreshLiveGraphActions();
      };
    },
    // ---- the APPLICATION BUILDER's three docks ----
    // the Application Graph: the reusable node-graph component over the
    // SAME graph engine, with the builder's own node template; its slot
    // registers into BOTH registries (graphViewSlots — graphPlace/graph.fit
    // placement; builderViewSlots — the inspector's selection feed)
    "builder-graph": (host) => {
      const slot: { actions: NodeGraphActions | null } = { actions: null };
      graphViewSlots.push(slot);
      builderViewSlots.push(slot);
      const dispose = mountBuilderGraphPanel(builderGraphContext, host, (actions) => {
        slot.actions = actions;
        refreshLiveGraphActions();
        refreshLiveBuilderGraphActions();
        if (!builderGraphAutoFitted && actions) {
          builderGraphAutoFitted = true;
          actions.zoomToFit();
        }
      });
      return () => {
        dispose();
        let at = graphViewSlots.indexOf(slot);
        if (at >= 0) graphViewSlots.splice(at, 1);
        at = builderViewSlots.indexOf(slot);
        if (at >= 0) builderViewSlots.splice(at, 1);
        refreshLiveGraphActions();
        refreshLiveBuilderGraphActions();
      };
    },
    // the Node Palette: every builder kind by category, one command per button
    "builder-palette": (host) => mountBuilderPalette({ runCommand }, host),
    // the Node Inspector: the selected builder node's live editor
    "builder-inspector": (host) =>
      mountBuilderInspector(
        {
          graph: builderGraphContext,
          builderActions: () => liveBuilderGraphActions,
          onLiveViewsChange: (cb) => {
            builderActionsListeners.add(cb);
            return () => {
              builderActionsListeners.delete(cb);
            };
          },
        },
        host,
      ),
    layers: (host) => mountLayersPanel({ engine, layers, doc, view: layersViewContext }, host),
    "color-picker": (host, panelId) => mountColorsPanel({ colors, doc, runCommand }, panelId, host),
    // the board zoom & fit controls dock (responsive content layout)
    "board-tools": (host) =>
      mountBoardToolsPanel(
        {
          board,
          boardActions: () => liveBoardActions,
          onLiveViewsChange: (cb) => {
            boardActionsListeners.add(cb);
            return () => {
              boardActionsListeners.delete(cb);
            };
          },
          runCommand,
          // the minimap toggle's pressed state mirrors the app setting (the
          // color docks' own settings wiring — live re-render on change)
          settings,
          onSettingsChange: (cb) => ui.onSettingsChange(cb),
        },
        host,
      ),
    // the color EDITORS — options from the app SETTINGS. The standalone
    // color-ramp / color-ranges docks are GONE (their components live on in
    // the COMBINED fills dock: the 4 ranges + the ramp behind the fill-type
    // toggle — solid / gradient linear / gradient radial, the ramp hidden
    // in solid mode)
    "color-wheel": (host) => mountColorWheelPanel(colorToolDeps(), host),
    "color-circle": (host) => mountColorCirclePanel(colorToolDeps(), host),
    "color-fills": (host) => mountColorFillsPanel(colorToolDeps(), host),
    // the 3D WORLD docks — the three.js viewport (Blender-style grid floor)
    // and the unordered scene-tree outliner; both stay in sync through the
    // world-3d engine (one source of truth, never talking to each other)
    "scene-3d": (host) => {
      const slot: { actions: Viewport3dActions | null } = { actions: null };
      viewportSlots.push(slot);
      const dispose = mountViewport3D(viewport3dContext, host, (actions) => {
        slot.actions = actions;
        refreshLiveViewportActions();
      });
      return () => {
        dispose();
        const at = viewportSlots.indexOf(slot);
        if (at >= 0) viewportSlots.splice(at, 1);
        refreshLiveViewportActions();
      };
    },
    "scene-tree": (host) => mountSceneTree(sceneTreeContext, host),
    // the 3D MODIFIER stack panel (the active scene object's modifier stack —
    // the world-3d engine is the single source of truth, commands carry the
    // intents: add/remove/move/toggle/apply/set-params)
    "scene-modifiers": (host) => mountEffectsPanel(sceneModifiersContext, host),
    // the VECTOR EFFECTS stack panel (the selected board shape's effect
    // stack — the vector-effects engine is the single source of truth; the
    // board renders the evaluated outlines through its painter template)
    "vector-effects": (host) => mountEffectsPanel(vectorEffectsContext, host),
    // the OBJECT PROPERTIES dock (the active 3D object / vector shape's
    // general transform groups + type-related props + the animation
    // register dots)
    "object-properties": (host) => mountObjectPropertiesPanel(objectPropertiesContext, host),
  };
  // (the DEV PANEL is not a dock — it is the FLOATING dock-tree editor the
  //  shell mounts through DockingRootOptions.devPanel; see shellOptions)

  /** The UI Manager — lazily referenced by the contextual-section providers
   *  below (they are constructed BEFORE `ui` exists; the closures only ever
   *  run once the shell is live, post-init). */
  let uiRef: UIManager | null = null;

  /** The selection FAMILY the context menu should address: the FOCUSED
   *  dock's domain decides it — the world-3d family while a scene-3d /
   *  scene-tree dock is focused, the layer⇄board family otherwise. This is
   *  the universal contextual-commands rule: what the selected DOCK is +
   *  what is selected IN it drives the categories. */
  const selectionFamily = (): "scene3d" | "layers" => {
    const context = uiRef?.activeContext() ?? null;
    if (context === "scene-3d" || context === "scene-tree") {
      return world3d.state.selectedIds.length > 0 ? "scene3d" : "layers";
    }
    return "layers";
  };

  /** The app's SELECTION command section (cross-environment contextual
   *  commands): whenever the document's object selection (layer rows ⇄ board
   *  items mirror) is non-empty, the context menu offers the app-defined
   *  property commands for the selected item(s) — visibility, lock, the
   *  animatable properties, grouping and deletion — regardless of which
   *  environment (board / layers / any dock) the right-click happened in.
   *  The 3D family mirrors the same contract for scene objects (focused
   *  3D dock + world-3d selection → the scene3d command set). A FOCUSED
   *  app's command scope filters the listed commands (the vector studio
   *  drops the animation family; its scene3d branch empties out entirely). */
  const commandScope = opts?.commandScope;
  /** The registered command's category (for the scope filter). */
  const categoryOf = (commandId: string): string => {
    const def = engine.commandRegistry.getDefinition(commandId);
    return def?.category ?? "uncategorized";
  };
  /** Scope-filter a command-id list (focused apps list only in-scope
   *  commands; unscoped compositions keep everything). */
  const scopedIds = (ids: string[]): string[] =>
    commandScope == null ? ids : ids.filter((id) => commandInScope(commandScope, { id, category: categoryOf(id) }));

  const selectionSection = (): { header: string; commandIds: string[] } | null => {
    if (selectionFamily() === "scene3d") {
      const state = world3d.state;
      const sel = state.selectedIds;
      if (sel.length === 0) return null;
      const objects = state.objects.filter((o) => sel.includes(o.id));
      if (objects.length === 0) return null;
      const active = objects.find((o) => o.id === state.activeId) ?? objects[0];
      const header =
        objects.length === 1 ? `Selected: ${active.name}` : `Selection (${objects.length} objects)`;
      const commandIds = scopedIds([
        "scene3d.duplicate-selected",
        "scene3d.toggle-visibility",
        "scene3d.parent-to-active",
        "scene3d.clear-parent",
        "scene3d.modifier.add-array",
        "scene3d.frame-selected",
        "scene3d.delete-selected",
      ]);
      if (commandIds.length === 0) return null; // out of the focused app's scope
      return { header, commandIds };
    }
    const state = layers.state;
    const sel = state.selectedIds;
    if (sel.length === 0) return null;
    const nodes = state.nodes.filter((n) => sel.includes(n.id));
    if (nodes.length === 0) return null;
    const header = nodes.length === 1 ? `Selected: ${nodes[0].name}` : `Selection (${nodes.length} items)`;
    const commandIds = scopedIds([
      "item.toggle-visibility",
      "item.toggle-lock",
      "vector.effect.add-array",
      "vector.effect.add-fisheye",
      "item.animate-x",
      "item.animate-y",
      "item.animate-rotation",
      "item.animate-scale",
      "item.animate-opacity",
      "item.animate-color",
      "layers.group-selected",
      "layers.ungroup-selected",
      "layers.delete-selected",
    ]);
    if (commandIds.length === 0) return null;
    return { header, commandIds };
  };

  /** The app's CROSS-DOCK RELATIONS section — the context menu's third main
   *  category: the selected shape/layer as a PROCESSING item in the app's
   *  other docks (reveal in the layers editor / color wheel / node graph;
   *  the entry for the dock the menu opened on is redundant and omitted). */
  const findDockOfType = (
    contentType: string,
  ): { dockId: DockId; groupId: DockId | null; tabIndex: number | null } | null => {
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
  };
  const relationsSection = (dockId: DockId | null): ContextualRelationsSection | null => {
    // the dock the menu opened on (its content type) — its own entry is omitted
    let ownType: string | null = null;
    if (dockId != null) {
      const walkType = (n: DockNode): string | null => {
        switch (n.type) {
          case "panel":
          case "embed":
            return n.id === dockId ? n.contentType : null;
          case "tabs":
          case "row":
          case "col":
            for (const child of n.children) {
              const found = walkType(child);
              if (found != null) return found;
            }
            return null;
          default:
            return null;
        }
      };
      ownType = walkType(domain.dockingLayout.root);
    }

    // the 3D-selection family: the selected SCENE OBJECT as a processing
    // item in its docks (viewport / outliner — the focused dock's own entry
    // is redundant and omitted). A FOCUSED app's scope (the vector studio)
    // drops the whole family — its content types are out of the app's dock
    // set, so the section returns nothing.
    if (selectionFamily() === "scene3d") {
      const state = world3d.state;
      const sel = state.selectedIds;
      const object = state.activeId != null
        ? state.objects.find((o) => o.id === state.activeId)
        : undefined;
      if (sel.length === 0 || !object) return null;
      const entries = [
        { contentType: "scene-3d", label: "Reveal & Frame in 3D Viewport", commandId: "reveal.in-3d-viewport" },
        { contentType: "scene-tree", label: "Reveal in Scene Tree", commandId: "reveal.in-scene-tree" },
        { contentType: "scene-modifiers", label: "Edit Modifiers", commandId: "reveal.in-scene-modifiers" },
      ]
        .filter((target) => target.contentType !== ownType)
        .filter((target) => commandScope?.contentTypes.includes(target.contentType) ?? true)
        .map((target) => ({
          label: target.label,
          commandId: target.commandId,
          disabled: findDockOfType(target.contentType) == null,
        }));
      if (entries.length === 0) return null;
      return { header: `Process "${object.name}" in`, entries };
    }

    const state = layers.state;
    if (state.selectedIds.length !== 1) return null;
    const node = state.nodes.find((n) => n.id === state.selectedIds[0]);
    if (!node) return null;
    const entries = [
      { contentType: "layers", label: "Reveal in Layers", commandId: "reveal.in-layers" },
      { contentType: "color-wheel", label: "Edit Color in Wheel", commandId: "reveal.in-color-wheel" },
      { contentType: "node-graph", label: "Show in Node Graph", commandId: "reveal.in-node-graph" },
      { contentType: "vector-effects", label: "Edit Vector Effects", commandId: "reveal.in-vector-effects" },
    ]
      .filter((target) => target.contentType !== ownType)
      // focused-app scope: only the app's own dock set reveals (the vector
      // studio keeps Layers + Vector Effects — never the wheel or the graph)
      .filter((target) => commandScope?.contentTypes.includes(target.contentType) ?? true)
      .map((target) => ({
        label: target.label,
        commandId: target.commandId,
        disabled: findDockOfType(target.contentType) == null,
      }));
    if (entries.length === 0) return null;
    return { header: `Process "${node.name}" in`, entries };
  };

  /** The app's "add dock" entries for the context menu's Layout submenu: one
   *  per LIVE panel content type the composition can mount, plus the color
   *  picker (a picker palette IS its tab — colors.add-picker docks + binds it
   *  in one transaction). The right-clicked dock rides along as the insert
   *  target so the new panel lands beside it. A FOCUSED app's scope filters
   *  the additions to its own dock set (the vector studio lists exactly its
   *  four docks — nothing else). */
  /** The dock content type each addition lands (scope filter input). */
  const ADDITION_CONTENT_TYPES: Record<string, string> = {
    "docking.add-color-wheel": "color-wheel",
    "docking.add-color-circle": "color-circle",
    "docking.add-color-fills": "color-fills",
    "colors.add-picker": "color-picker",
    "docking.add-node-graph": "node-graph",
    "docking.add-layers": "layers",
    "docking.add-track-editor": "track-editor",
    "docking.add-object-properties": "object-properties",
    "docking.add-scene-3d": "scene-3d",
    "docking.add-scene-tree": "scene-tree",
    "docking.add-scene-modifiers": "scene-modifiers",
    "docking.add-board": "board",
    "docking.add-vector-effects": "vector-effects",
    "docking.add-board-tools": "board-tools",
    "docking.add-dev-tree": "dev-tree",
  };
  const layoutAdditions = (dockId: DockId | null): LayoutAddition[] => {
    const target = dockId != null ? { targetId: dockId } : undefined;
    const all: LayoutAddition[] = [
      // colors — the color picking / gradient docks (the standalone ramp +
      // ranges docks are gone — the COMBINED fills dock owns both components)
      { label: "Add Color Wheel Panel", commandId: "docking.add-color-wheel", data: target, group: "Colors" },
      { label: "Add Color Circle Panel", commandId: "docking.add-color-circle", data: target, group: "Colors" },
      { label: "Add Color Fills Panel", commandId: "docking.add-color-fills", data: target, group: "Colors" },
      { label: "Add Swatches Group Tab", commandId: "colors.add-picker", group: "Colors" },
      // props management — the per-object property / animation docks
      { label: "Add Nodes Graph Panel", commandId: "docking.add-node-graph", data: target, group: "Properties & Animation" },
      { label: "Add Layers Panel", commandId: "docking.add-layers", data: target, group: "Properties & Animation" },
      { label: "Add Track Editor Panel", commandId: "docking.add-track-editor", data: target, group: "Properties & Animation" },
      { label: "Add Object Properties Panel", commandId: "docking.add-object-properties", data: target, group: "Properties & Animation" },
      // 3d — the world viewports
      { label: "Add 3D Viewport Panel", commandId: "docking.add-scene-3d", data: target, group: "3D" },
      { label: "Add Scene Tree Panel", commandId: "docking.add-scene-tree", data: target, group: "3D" },
      { label: "Add 3D Modifiers Panel", commandId: "docking.add-scene-modifiers", data: target, group: "3D" },
      // vector — the 2D board editors
      { label: "Add Board Panel", commandId: "docking.add-board", data: target, group: "Vector" },
      { label: "Add Vector Effects Panel", commandId: "docking.add-vector-effects", data: target, group: "Vector" },
      { label: "Add Board Tools Panel", commandId: "docking.add-board-tools", data: target, group: "Vector" },
      // ungrouped — docking-level tooling
      { label: "Add Dock Tree Panel", commandId: "docking.add-dev-tree", data: target },
    ];
    if (commandScope == null) return all;
    // FOCUSED-APP SCOPE: only the app's own dock set lands in the menu, and
    // they all read as the app's own family (the vector studio's Layout
    // submenu shows ONE "Vector" group: Layers, Board, Vector Effects,
    // Board Tools — no graphics-app group labels survive the scope)
    return all
      .filter((addition) => commandScope.contentTypes.includes(ADDITION_CONTENT_TYPES[addition.commandId] ?? ""))
      .map((addition) => ({ ...addition, group: "Vector" }));
  };

  const ui = new UIManager({
    engine,
    domain,
    settings,
    themes,
    shortcuts,
    panelContent,
    selectionSection,
    relationsSection,
    layoutAdditions,
    appSwitcher: opts?.appSwitcher,
    // FOCUSED-APP command scope: the vector studio's command listings (the
    // context menu's command rows, the palette, the shortcut display) keep
    // only the four vector docks' related commands
    commandFilter: commandScope == null ? undefined : (info) => commandInScope(commandScope, info),
    // FOCUSED-APP default layout: Reset Layout restores THIS app's own dock
    // seed (the vector studio's four docks), never the graphics default
    defaultLayout:
      opts?.dockLayout != null
        ? () => {
            try {
              return parseDockTree(opts.dockLayout!);
            } catch {
              return defaultDockLayout();
            }
          }
        : undefined,
    // the settings panel's UI Components tab: this app's reusable UI
    // component registry (icon + subtitle + preview + owned settings)
    uiComponents: () => createGraphicsUiComponents(settings),
    // the observability surfaces: the status-bar bell's feed + the Plugins
    // settings tab's collapsible boxes
    notifications,
    logs,
    pluginRegistry,
  });
  // the contextual-section providers can now resolve the focused dock's
  // content type through the live UI Manager (lazy ref — see selectionFamily)
  uiRef = ui;

  // Step 6 — Register all application commands + default shortcuts.
  // (docs/04 §3.2 step 11: register commands and queries; docs/02 §8.5.)
  registerAppCommands({
    engine,
    domain,
    undo,
    timeline,
    board,
    boardActions: () => liveBoardActions,
    graph,
    graphActions: () => liveGraphActions,
    colors,
    world3d,
    vectorFx,
    objProps,
    tagging,
    viewportActions: () => liveViewportActions,
    layers,
    audio,
    doc,
    ui,
    settings,
    themes,
    shortcuts,
  });

  // user-rebound shortcuts (the Shortcuts settings tab) persist under
  // `shortcuts.bindings` — apply them now, AFTER the defaults were bound.
  applyPersistedShortcutBindings(shortcuts, settings);

  // Step 7 — Apply the effective theme tokens to the document (no-op when
  // headless — the theme service guards `document`).
  // (docs/04 §3.2 step 14: activate application.)
  applyThemeToDocument(themes, ui.getSettings());

  const application: WebApplication = {
    engine,
    notifications,
    logs,
    pluginRegistry,
    domain,
    undo,
    timeline,
    board,
    layers,
    audio,
    graph,
    colors,
    world3d,
    vectorFx,
    objProps,
    tagging,
    doc,
    ui,
    settings,
    themes,
    shortcuts,
    platform,
    // the FLOATING dev panel (dock-tree editor) rides the shell's docking
    // options: its "add panel" grid gets the graphics app's live editors
    // (a FOCUSED app — the vector studio — restricts the grid to its docks)
    shellOptions: {
      docking: {
        devPanel: {
          addPanelPresets:
            opts?.devPanelPresets ??
            ([
              { label: "Board", contentType: "board", minW: 260, minH: 200 },
              { label: "3D Viewport", contentType: "scene-3d", minW: 280, minH: 260 },
              { label: "Track Editor", contentType: "track-editor", minW: 300, minH: 160 },
              { label: "Layers", contentType: "layers", minW: 240, minH: 220 },
              { label: "Nodes Graph", contentType: "node-graph", minW: 280, minH: 200 },
              { label: "Scene Tree", contentType: "scene-tree", minW: 200, minH: 200 },
              { label: "Object Properties", contentType: "object-properties", minW: 240, minH: 220 },
              { label: "Chart", contentType: "chart" },
              { label: "Text", contentType: "text" },
            ] satisfies DockTreeAddPreset[]),
        },
      },
    },
    dispose: () => {
      // Shutdown sequence: unsubscribe UI first, then the document engine,
      // then dispose the runtime; remove the debug hook (docs/04 §4.4).
      for (const d of disposablesSync) d();
      pluginRegistry.deactivateAll();
      detachObservability();
      ui.dispose();
      doc.dispose();
      engine.dispose();
      if (typeof window !== "undefined") {
        delete (window as unknown as { __appshell?: unknown }).__appshell;
      }
    },
  };

  // Step 8 — Development/verification hook (guarded; never part of the
  // dependency graph). `window.__appshell` exposes the assembled application
  // for console inspection and automated verification.
  if (typeof window !== "undefined") {
    (window as unknown as {
      __appshell?: {
        application: WebApplication;
        engine: AppEngine;
        domain: DockingDomainEngine;
        timeline: AnimationTrackEngine;
        board: BoardEngine;
        layers: LayersEngine;
        audio: AudioEngine;
        graph: NodeGraphEngine;
        colors: ColorsEngine;
        world3d: World3dEngine;
        vectorFx: VectorEffectsEngine;
        objProps: ObjectPropsEngine;
        tagging: TaggingEngine;
        doc: GraphicsDocumentEngine;
        ui: UIManager;
      };
    }).__appshell = { application, engine, domain, timeline, board, layers, audio, graph, colors, world3d, vectorFx, objProps, tagging, doc, ui };
  }

  return application;
}
