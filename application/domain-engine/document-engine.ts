/**
 * Application Domain Engine — Graphics Document Engine
 * =======================================================
 * The SOURCE-OF-TRUTH coordinator for the simple graphics app. One
 * human-readable, compressed document (see graphics-document.ts) defines
 * the UI states and the actual processed objects for ALL THREE content
 * editors — the layer-tree/layers editor, the 2D board and the animation
 * track editor — plus the docking workspace layout.
 *
 * Responsibilities:
 *   - SEED: the composition parses the persisted (or default) document and
 *     constructs every domain engine from it — no more fixed seeds.
 *   - MEDIATE: board operations and layer-tree operations are routed
 *     through this engine so the layer↔shape 1:1 link, the board z-order
 *     (= reversed layer order) and the "every board shape has a layer"
 *     invariant are maintained inside ONE transaction (single undo group).
 *   - SYNC: deferred microtask diffs self-heal states after undo/redo or
 *     restore (no-ops when consistent — they never fight the coordinator).
 *     SELECTION is synchronized BIDIRECTIONALLY: layer rows are the object
 *     selection (selecting a group selects its whole subtree on the board),
 *     while board selections map back onto their layers — with last-known
 *     snapshots deciding which side changed (no feedback loops).
 *   - ANIMATE: the [anim] links drive the board from the timeline — each
 *     linked keyframe track interpolates its value at the current playhead
 *     and the result is exposed as a VIEW-LEVEL override (transform /
 *     opacity), so the authored geometry in the document stays clean while
 *     scrubbing shows the animation.
 *   - PERSIST: every settled change re-serializes the document and saves
 *     it through the platform storage — the document survives reloads.
 *   - IMPORT/EXPORT/RESET: wholesale document replacement through each
 *     engine's restore gate (markers, not replayable).
 *
 * Layer visibility/locking and the animated overrides are reflected onto
 * the board through the board view's app-driven contracts
 * (`hiddenItemIds` / `lockedItemIds` / `itemRenderProps` /
 * `itemTransformOverride`); geometry itself stays owned by the board
 * engine and is merged into layer lines only when the document is built.
 *
 * Framework-free: no React, no DOM.
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine);
 * §4.1 (App Engine); docs/03 §history (state model).
 */

import {
  treeToCompactString,
  cloneNodeGraphState,
  createBoardState,
  decodeHexColor,
  DEFAULT_GRADIENT_AXIS_END,
  DEFAULT_GRADIENT_AXIS_START,
  DEFAULT_GRADIENT_CENTER,
  DEFAULT_GRADIENT_RADIUS,
  DEFAULT_SHAPE_COLOR,
  encodeHexColor,
  evaluateVectorShape,
  find,
  findGradientStopIndexById,
  gradientAxisOf,
  gradientAxisParameterAt,
  gradientStopKeyOf,
  gradientStopLocalPositionAt,
  hexToRgb,
  hslToHex,
  lerpEncodedColors,
  MAX_GRADIENT_STOPS,
  MIN_GRADIENT_STOPS,
  normalizeHexColor,
  newGradientStopId,
  parseDockTree,
  rgbToHsl,
  boardErrorToString,
  descendantsOf,
  shapeGradientOf,
  shapeShadingOf,
  timelineErrorToString,
  vectorArrayInstanceTransforms,
  type BoardOperation,
  type BoardState,
  type ColorPalette,
  type DockLayout,
  type DockNode,
  type GraphLink,
  type GraphNode,
  type Keyframe,
  type LayerNode,
  type LayerTreeOperation,
  type NodeGraphState,
  type ShadingType,
  type ShapeGradientStop,
  type ShapeItem,
  type ShapeType,
  type Track,
  type DragMode,
  type VectorArrayEffect,
  type VectorEffect,
  type VectorEffectsState,
} from "@shared/domain-foundation";
import {
  groupAwareOutlineWithOverride,
  groupCenter,
  groupMemberItems,
  type GroupEffectsDeps,
} from "../frontend/vector-group-effects";
import type { AppEngine, StorageBackend } from "@shared/app-engine";
import {
  buildGraphicsDocument,
  DEFAULT_GRAPHICS_DOCUMENT,
  parseGraphicsDocument,
  reconcileGraphNodes,
  type AnimLink,
  type AnimOverride,
  type AudioAnimOverride,
  type AudioAnimProperty,
  type DocumentAnimation,
  type GraphicsDocumentData,
} from "./graphics-document";
import {
  ANIM_CHANNEL_ORDER,
  animatablePropertyOf,
  audioAnimatablePropertyOf,
  applyGradientStopOverride,
  GRADIENT_STOP_PROPS,
  isGradientChannel,
  parseGradientChannel,
  scene3dAnimChannelOf,
  type GradientStopOverride,
  type ItemAnimChannel,
  type Scene3dAnimChannel,
  type Scene3dAnimOverride,
} from "./animatable-registry";
import { getObjectProps as effectiveObjectProps, type ObjectPropsEngine } from "./object-props-engine";
import {
  defaultVisual,
  LAYER_BLEND_MODES,
  type GroupVisualData,
  type GroupVisualOperation,
  type LayerBlendMode,
  type LayerVisualData,
  type LayerVisualOperation,
  type LayersEngine,
} from "./layers-engine";
import type { AudioEngine, AudioObject } from "./audio-engine";
import type { AnimationTrackEngine } from "./animation-track-engine";
import type { BoardEngine } from "./board-engine";
import type { DockingDomainEngine } from "./docking-domain-engine";
import type { NodeGraphEngine } from "./node-graph-engine";
import type { ColorsEngine } from "./colors-engine";
import type { World3dEngine } from "./world3d-engine";
import type { VectorEffectsEngine } from "./vector-effects-engine";
import type { TaggingEngine } from "./tagging-engine";
import { applyMathOp, isMathOp, type MathOp } from "./node-kinds";

/** Storage key for the persisted document. */
export const DOCUMENT_STORAGE_KEY = "graphics_document";

/** Trailing debounce for document saves (ms) — see scheduleDocumentSave. */
const DOCUMENT_SAVE_DEBOUNCE_MS = 400;

/** What a mediated execution reports back to view contexts. */
export type MediateResult = { ok: true } | { ok: false; error: string };

/** Shape-type display labels (layer naming parity with the template). */
const SHAPE_LABELS: Record<ShapeType, string> = { rect: "Rect", circle: "Circle", triangle: "Triangle" };

/** Render-level props the board view applies per item (app-driven). */
export interface ItemRenderProps {
  /** 0–1 alpha multiplier. */
  alpha: number;
  /** Canvas globalCompositeOperation blend mode. */
  composite: string;
  /** Fill override ("#rrggbb") — the Color group's composed animated fill. */
  color?: string;
  /** ANIMATED GRADIENT override (the per-stop channels composed at the
   *  playhead — see shapeGradientAnimOverrideOf). Absent = the authored
   *  stops; `color` (above) still wins over the gradient when present. */
  gradient?: Array<{ position: number; color: string; alpha?: number }>;
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** Linear interpolation. */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Interpolate a keyframe track's value at `time` (transitions honored). */
export function evalKeyframesAt(track: Pick<Track, "keyframes">, time: number): number {
  const kfs = track.keyframes;
  if (kfs.length === 0) return 0;
  if (time <= kfs[0].time) return kfs[0].value;
  const last = kfs[kfs.length - 1];
  if (time >= last.time) return last.value;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a: Keyframe = kfs[i];
    const b: Keyframe = kfs[i + 1];
    if (time >= a.time && time <= b.time) {
      const span = b.time - a.time;
      const t = span <= 0 ? 1 : (time - a.time) / span;
      switch (a.transition) {
        case "step":
        case "hold":
          return a.value;
        case "ease":
          return lerp(a.value, b.value, smoothstep(t));
        case "ease-in":
          return lerp(a.value, b.value, t * t);
        case "ease-out":
          return lerp(a.value, b.value, 1 - (1 - t) * (1 - t));
        default:
          return lerp(a.value, b.value, t);
      }
    }
  }
  return last.value;
}

/** Group a track's keyframes by value CHANNEL (each channel = one animated
 *  property; unchanneled keyframes belong to no property lane). Insertion
 *  order = first appearance in time. */
function groupKeyframesByChannel(kfs: readonly Keyframe[]): Map<string, Keyframe[]> {
  const byChannel = new Map<string, Keyframe[]>();
  for (const kf of kfs) {
    if (kf.channel == null) continue;
    const list = byChannel.get(kf.channel);
    if (list) list.push(kf);
    else byChannel.set(kf.channel, [kf]);
  }
  return byChannel;
}

export class GraphicsDocumentEngine {
  private readonly engine: AppEngine;
  private readonly layers: LayersEngine;
  private readonly board: BoardEngine;
  private readonly timeline: AnimationTrackEngine;
  /** The audio processed-object engine (mediated with the timeline). */
  private readonly audio: AudioEngine;
  /** The nodes-graph engine (mediated with the layers + the animation). */
  private readonly graph: NodeGraphEngine;
  /** The colors engine (palettes/swatches; picker-tab bindings mediated). */
  private readonly colors: ColorsEngine;
  /** The world-3d engine (scene objects + viewport camera; persisted in the
   *  [scene3d] section — selection/camera are transient, ops are undoable). */
  private readonly world3d: World3dEngine;
  /** The vector-effects engine (per-shape effect stacks + baked outlines;
   *  persisted in the [vectorfx] section — the board renders the evaluated
   *  outlines through its app painter template). */
  private readonly vectorFx: VectorEffectsEngine;
  /** The object-props engine (per-object visual/authoring props — 3D shading/
   *  display/fisheye, vector path types; persisted in the [objprops]
   *  section). The properties panel edits it; the 3D viewport + the board
   *  painter consume the effective props. */
  private readonly objProps: ObjectPropsEngine;
  private readonly tagging: TaggingEngine;
  private readonly domain: DockingDomainEngine;
  private readonly storage: StorageBackend | null;
  /** The storage key this document persists under — per-application (the
   *  focused vector studio persists under its own key so the two hosted
   *  applications never overwrite each other's documents). */
  private readonly storageKey: string;

  private documentName: string;
  private currentText: string;
  private destroyed = false;

  /** Animated view-level overrides keyed by shape id (x/y/rotation/scale/
   *  opacity — the ANIMATABLE_PROPERTIES registry drives what can appear
   *  here; authored geometry stays in the board state). Item tracks are
   *  POSITIONALLY bound to layers (see itemTrackOfLayer) — no link map to
   *  keep undo-consistent: the timeline restores with the layers inside the
   *  same undo group, so the invariant survives undo/redo by construction. */
  private readonly animOverrides = new Map<string, AnimOverride>();
  private readonly animListeners = new Set<() => void>();

  /** Animated view-level overrides keyed by audio id (volume / pitch / … —
   *  the AUDIO_ANIMATABLE_PROPERTIES registry drives what can appear here;
   *  authored parameters stay in the audio state). An audio object's OWN
   * clip track carries its per-property keyframes (the track is the
   * object's timeline row: clips place it in time, channels animate it). */
  private readonly audioAnimOverrides = new Map<string, AudioAnimOverride>();

  /** Animated view-level overrides keyed by SCENE OBJECT id (position/rotation/
   *  scale axes, camera focal/fisheye — the SCENE3D_ANIM_CHANNELS registry
   *  drives what can appear here; authored transforms stay in the world-3d
   *  state, the viewport merges the present axes at render time). One
   *  keyframe track per object carries the channels; its `owner` is
   *  "scene3d:{objectId}" — the owner key IS the link (persisted through
   *  the [timeline] track serialization, so no [anim] lines are needed). */
  private readonly scene3dAnimOverrides = new Map<string, Scene3dAnimOverride>();
  private readonly scene3dAnimListeners = new Set<() => void>();

  /** Graph-evaluated OUTPUT values keyed "nodeId:socketId" — refreshed by
   *  every applyAnimation (the nodes graph's live values; the UI template
   *  reads them for row content). */
  private readonly graphEvalOutputs = new Map<string, number>();

  // deferred sync bookkeeping (microtask-batched; see queueSync)
  private layersDirty = false;
  private boardDirty = false;
  private syncQueued = false;

  /** Trailing-save debounce handle — continuous gestures (color-editor
   *  drags) change state far faster than serialize + storage can keep up;
   *  bursts coalesce into one save (flushed by imports / export / dispose). */
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  // bidirectional selection sync bookkeeping
  private lastBoardSel: string[] = [];
  private lastLayerSel: string[] = [];
  private syncingSelection = false;

  /** Layers whose ITEM TRACK was explicitly REMOVED in the track editor (the
   *  row's remove button) — `ensureItemTracks` does not recreate the track
   *  until the layer records a NEW keyframe (the register dots / animate
   *  commands clear the tombstone, so the track returns with its recording).
   *  Keyed by layer id; tombstones of deleted layers drop with the layer. */
  private readonly suppressedItemTracks = new Set<string>();

  private readonly disposers: Array<() => void> = [];

  constructor(opts: {
    engine: AppEngine;
    layers: LayersEngine;
    board: BoardEngine;
    timeline: AnimationTrackEngine;
    audio: AudioEngine;
    graph: NodeGraphEngine;
    colors: ColorsEngine;
    world3d: World3dEngine;
    vectorFx: VectorEffectsEngine;
    objProps: ObjectPropsEngine;
    tagging: TaggingEngine;
    domain: DockingDomainEngine;
    storage?: StorageBackend | null;
    documentText: string;
    name: string;
    /** Storage key override (per-application documents). */
    storageKey?: string;
  }) {
    this.engine = opts.engine;
    this.layers = opts.layers;
    this.board = opts.board;
    this.timeline = opts.timeline;
    this.audio = opts.audio;
    this.graph = opts.graph;
    this.colors = opts.colors;
    this.world3d = opts.world3d;
    this.vectorFx = opts.vectorFx;
    this.objProps = opts.objProps;
    this.tagging = opts.tagging;
    this.domain = opts.domain;
    this.storage = opts.storage ?? null;
    this.storageKey = opts.storageKey ?? DOCUMENT_STORAGE_KEY;
    this.documentName = opts.name;
    this.currentText = opts.documentText;

    // subscriptions: state listeners queue deferred diffs; signals queue saves
    this.disposers.push(
      this.layers.onStateChange(() => this.queueSync("layers")),
      this.board.onStateChange(() => this.queueSync("board")),
      // structural timeline changes (keyframe add/move/remove, auto-key,
      // SetTracks) recompute the animation IMMEDIATELY so the board preview
      // follows keyframe edits live, then queue a save
      this.timeline.onStateChange(() => {
        if (this.destroyed) return;
        this.applyAnimation();
        this.queueSync("save");
      }),
      this.audio.onStateChange(() => this.queueSync("save")),
      // graph changes (links driving properties, value edits, node moves)
      // recompute the animation — the driven overrides + the graph's live
      // values refresh with it — then queue a save
      this.graph.onStateChange(() => {
        if (this.destroyed) return;
        this.applyAnimation();
        this.queueSync("save");
      }),
      // color changes (palette/swatch edits, picker renames, bindings)
      // queue a save; the panels re-render through their own subscriptions
      this.colors.onStateChange(() => this.queueSync("save")),
      // TAGGING changes (tag vocabulary + entity↔tag assignments) queue a
      // save — the [tags] section persists with the same discipline as every
      // other engine. Without this, tags added last were only written when
      // some OTHER engine changed (a collapse or a dock move) — anything
      // that reloaded the app before that lost them.
      this.tagging.onStateChange(() => this.queueSync("save")),
      // vector-effects changes (stack ops, params, bakes, undo/redo) queue a
      // save — the [vectorfx] section persists the stacks + baked outlines.
      // Dead shape ids (deleted shapes) are PRUNED BY THE WRITER, not here:
      // keeping them in memory means an undone deletion restores the shape
      // WITH its effect stack intact (undo consistency by construction).
      // The board painter reads the evaluated outlines — nudge a re-render.
      this.vectorFx.onStateChange(() => {
        if (this.destroyed) return;
        this.queueSync("save");
        this.board.mutate(() => {});
      }),
      // OBJECT-PROPS changes (shading/display/fisheye/path-type edits) queue
      // a save ([objprops] section) + nudge a board repaint (the vector path
      // type changes the painted base primitives). The 3D viewport refreshes
      // through its own objProps subscription.
      this.objProps.onStateChange(() => {
        if (this.destroyed) return;
        this.queueSync("save");
        this.board.mutate(() => {});
      }),
      // 3D-world changes reconcile the SCENE3D TRACKS (one per object,
      // owner-keyed) with the object list, then queue a save
      this.world3d.onStateChange(() => {
        if (this.destroyed) return;
        this.ensureScene3dTracks();
        this.queueSync("save");
      }),
      // playhead moves drive the animation IMMEDIATELY (smooth scrubbing);
      // structural timeline changes re-apply in the microtask below
      this.timeline.onPlayheadChange(() => {
        if (this.destroyed) return;
        this.applyAnimation();
      }),
      // WHOLE-ANIMATION changes (switch / add / remove / rename): a switch
      // re-applies through the state/playhead listeners above; every kind
      // queues a save (the [animations] sections persist the whole list +
      // the active id)
      this.timeline.onAnimationsChange(() => {
        if (this.destroyed) return;
        this.queueSync("save");
      }),
    );
    const signalId = this.engine.signalBus.subscribe("docking.changed", () => this.queueSync("save"));
    this.disposers.push(() => this.engine.signalBus.unsubscribe(signalId));

    this.lastBoardSel = [...this.board.state.selectedIds];
    this.lastLayerSel = [...this.layers.state.selectedIds];
    this.applyAnimation();
  }

  dispose(): void {
    // flush any trailing debounced save BEFORE tearing down (a pending
    // gesture save must not be lost when the app unmounts)
    this.flushDocumentSave();
    this.destroyed = true;
    for (const d of this.disposers) d();
    this.disposers.length = 0;
    this.animListeners.clear();
  }

  // ─── read models ────────────────────────────────────────────────────────

  get name(): string {
    return this.documentName;
  }

  /** The current document text (re-serialized on demand). */
  get documentText(): string {
    return this.currentText;
  }

  /** The live item-track bindings ([anim] serialization model): one link per
   *  track, derived from the OWNER-KEYED invariant (track.owner = the layer
   * id — scene3d tracks are NOT layer tracks; their owner key is their
   * link). */
  get animLinks(): AnimLink[] {
    const links: AnimLink[] = [];
    for (const track of this.itemTracks()) {
      const layerId = this.layerOfItemTrack(track.id);
      if (layerId != null) links.push({ trackId: track.id, layerId });
    }
    return links;
  }

  /** EVERY whole animation for the document writer: id + name + state + the
   *  PER-ANIMATION derived [anim] links (track.owner → the owning layer —
   *  id-keyed, with the legacy NAME owners resolved through the current
   *  layer list). The board / 3D viewport / props docks follow the ACTIVE one
   *  at runtime (the timeline engine's `state`); the writer persists them
   *  all. */
  animationRecords(): DocumentAnimation[] {
    const layerIds = new Set(
      this.layers.state.nodes.filter((n) => n.kind === "layer").map((n) => n.id),
    );
    const resolveLayer = (owner: string): string | null => {
      if (layerIds.has(owner)) return owner;
      const node = this.layers.state.nodes.find(
        (n) => n.kind === "layer" && n.name === owner,
      );
      return node?.id ?? null;
    };
    return this.timeline.listAnimations().map((animation) => {
      const links: AnimLink[] = [];
      for (const track of animation.state.tracks) {
        if (track.type !== "keyframe") continue;
        const owner = track.owner ?? "";
        if (owner.startsWith("scene3d:")) continue;
        const layerId = owner.length > 0 ? resolveLayer(owner) : null;
        if (layerId != null) links.push({ trackId: track.id, layerId });
      }
      return { id: animation.id, name: animation.name, state: animation.state, animLinks: links };
    });
  }

  /** Hidden-from-board shape ids (layers whose visual is not visible). */
  hiddenShapeIds(): Set<string> {
    const out = new Set<string>();
    for (const visual of this.layers.visuals.values()) {
      if (!visual.visible) out.add(visual.shapeId);
    }
    return out;
  }

  /** Locked-on-board shape ids (layers whose visual is locked — the board
   *  skips them in hit tests so locked content cannot be grabbed). */
  lockedShapeIds(): Set<string> {
    const out = new Set<string>();
    for (const visual of this.layers.visuals.values()) {
      if (visual.locked) out.add(visual.shapeId);
    }
    return out;
  }

  /** Layer node id owning a board shape ("" when unknown). */
  layerIdOfShape(shapeId: string): string {
    for (const [nodeId, visual] of this.layers.visuals) {
      if (visual.shapeId === shapeId) return nodeId;
    }
    return "";
  }

  /** App-driven render props for a board item. GROUPS CASCADE (non-isolated
   *  compositing, SVG/CSS group semantics): every ancestor group's opacity
   *  multiplies the item's alpha, and a group's blend mode lends itself to
   *  descendants that don't define their own. Animated opacity overrides the
   *  item's static value before the cascade. Null = defaults. */
  itemRenderProps(shapeId: string): ItemRenderProps | null {
    const layerId = this.layerIdOfShape(shapeId);
    const visual = layerId ? this.layers.getVisual(layerId) : null;
    if (!visual) return null;
    const opacity = this.animOverrides.get(shapeId)?.opacity ?? visual.opacity;
    let alpha = opacity / 100;
    let composite: string = visual.blendMode;
    if (layerId) {
      for (const group of this.ancestorGroupsOf(layerId)) {
        alpha *= group.visual.opacity / 100;
        if (composite === "source-over") composite = group.visual.blendMode;
      }
    }
    // the Color GROUP's composed animated fill (render props) rides the
    // same record — EXCEPT on GRADIENT shapes: the gradient IS the fill
    // (the per-stop channels animate it — see the animated gradient below;
    // the solid color stays the non-visual animated base), so a composed
    // fill must not replace it and cut the shape off from the gradient
    // editor
    const shape = this.board.state.items.find((it) => it.id === shapeId);
    // the effective FILL MODE decides: in SOLID shading the gradient is
    // DORMANT (the stops stay for the switch back) — neither the animated
    // gradient nor the color-override suppression may present it
    const hasGradient =
      shape != null &&
      shapeShadingOf(shape) !== "solid" &&
      shape.gradient != null &&
      shape.gradient.length >= 2;
    const color = hasGradient ? null : (this.animOverrides.get(shapeId)?.color ?? null);
    // the ANIMATED GRADIENT (the per-stop channels composed onto the
    // authored stops — what the board paints while the gradient animates)
    const gradient = hasGradient ? this.shapeGradientAnimOverrideOf(shapeId) : null;
    const animGradient =
      gradient != null
        ? gradient.map((s) => ({
            position: s.position,
            color: s.color,
            ...(s.alpha != null ? { alpha: s.alpha } : {}),
          }))
        : undefined;
    if (alpha >= 1 && composite === "source-over" && color == null && animGradient == null) return null;
    return color != null || animGradient != null
      ? { alpha, composite, color: color ?? undefined, gradient: animGradient }
      : { alpha, composite };
  }

  /** Ancestor GROUP chain of a layer (nearest first, with app visuals). */
  private ancestorGroupsOf(layerId: string): Array<{ id: string; visual: GroupVisualData }> {
    const byId = new Map(this.layers.state.nodes.map((n) => [n.id, n]));
    const out: Array<{ id: string; visual: GroupVisualData }> = [];
    let cur = byId.get(layerId);
    while (cur && cur.parentId != null) {
      const parent = byId.get(cur.parentId);
      if (!parent) break;
      if (parent.kind === "group") {
        out.push({ id: parent.id, visual: this.layers.getGroupVisual(parent.id) });
      }
      cur = parent;
    }
    return out;
  }

  /** App-driven transform override for a board item (the animation at the
   *  current playhead — x/y/rotation/scale). Null = authored geometry. */
  itemTransformOverride(shapeId: string): Partial<Pick<ShapeItem, "x" | "y" | "rotation">> & { scale?: number } | null {
    const o = this.animOverrides.get(shapeId);
    if (!o) return null;
    const t: Partial<Pick<ShapeItem, "x" | "y" | "rotation">> & { scale?: number } = {};
    if (o.x != null) t.x = o.x;
    if (o.y != null) t.y = o.y;
    if (o.rotation != null) t.rotation = o.rotation;
    if (o.scale != null && o.scale !== 1) t.scale = o.scale;
    return Object.keys(t).length > 0 ? t : null;
  }

  /** Subscribe to animation-override changes (the board re-renders). */
  onAnimationChange(cb: () => void): () => void {
    this.animListeners.add(cb);
    return () => {
      this.animListeners.delete(cb);
    };
  }

  /** Subscribe to BOARD state changes (the color ramp re-renders when the
   *  selected shape's gradient stops change). */
  onBoardChange(cb: () => void): () => void {
    return this.board.onStateChange(cb);
  }

  /** Subscribe to LAYER state changes (selection moves, opacity edits). */
  onLayersChange(cb: () => void): () => void {
    return this.layers.onStateChange(cb);
  }

  /** One layer's visual opacity (0–100; 100 when unknown — the alpha
   *  range's read path). */
  layerOpacity(layerId: string): number {
    const visual = this.layers.getVisual(layerId);
    return visual ? visual.opacity : 100;
  }

  // ─── mediated execution (used by the app's view contexts) ───────────────

  /** Execute a board operation, then reconcile the layer side inside the
   *  SAME transaction (new shapes gain layers; vanished shapes lose them).
   *  Board edits to items with ANIMATED properties re-record onto keyframes
   *  that already sit at the playhead (update-only — never creating new
   *  keyframes implicitly); item tracks are re-aligned with the layers. */
  executeBoardOp(op: BoardOperation, coalesceKey?: string): MediateResult {
    // pre-op items (for scale auto-key ratios on transforms + color
    // diffing on wholesale SetItems — the color editors' write path)
    const preItems =
      op.type === "TransformShapes" || op.type === "SetItems"
        ? new Map(this.board.state.items.map((it) => [it.id, it]))
        : null;
    this.engine.transactionManager.begin();
    const r = this.board.execute(op, { coalesceKey });
    if (!r.ok) {
      // board.execute already rolled the transaction back on failure
      return { ok: false, error: boardErrorToString(r.error) };
    }
    this.syncLayersFromBoard();
    this.autoKeyAnimatedProperties(op, preItems);
    this.ensureItemTracks();
    this.ensureShapeNodes();
    this.engine.transactionManager.commit();
    return { ok: true };
  }

  /** Execute a layer-tree operation, then reconcile the board side inside
   *  the SAME transaction (z-order follows the layer order; new layers gain
   *  shapes; removed layers drop shapes) and re-align the item tracks. */
  executeLayerTreeOp(op: LayerTreeOperation): MediateResult {
    this.engine.transactionManager.begin();
    const r = this.layers.executeTreeOp(op);
    if (!r.ok) {
      return { ok: false, error: this.layers.errorToString(r.error) };
    }
    this.syncBoardFromLayers();
    this.ensureItemTracks();
    this.ensureShapeNodes();
    this.engine.transactionManager.commit();
    return { ok: true };
  }

  /** Execute a layer-visual operation (app attributes). No board state
   *  change — visibility/opacity/blend are consumed live through the
   *  board view's app-driven contracts. */
  executeLayerVisualOp(op: LayerVisualOperation | GroupVisualOperation): MediateResult {
    const r = this.layers.executeVisualOp(op);
    if (!r.ok) return { ok: false, error: this.layers.errorToString(r.error) };
    return { ok: true };
  }

  // ─── high-level helpers (commands + panel) ──────────────────────────────

  /**
   * The next MONOTONIC name for a new shape layer ("Rect 7" when the stack
   *  already carries Rect 1..6 — deleting "Rect 6" does NOT recycle its
   *  name: the count scans the EXISTING names' numeric suffixes AND the
   *  session high-water, so a removed object never "returns" with the next
   *  add and consecutive adds NEVER mint duplicate names (duplicate layer
   *  names would mis-bind the legacy name-keyed track resolution).
   *  Returns the name AND its sequence number (the caller's cascade).
   */
  /** Session-lifetime naming high-water marks per shape type — a deleted
   *  layer's name is never REISSUED within the session (the scan alone
   *  would recycle "Rect 1" after deleting the only numbered Rect). */
  private readonly shapeNameHighWater = new Map<ShapeType, number>();

  private nextShapeLayerName(shapeType: ShapeType): { name: string; number: number } {
    const label = SHAPE_LABELS[shapeType];
    // NOTE: RegExp from a string — the digit class needs the ESCAPED
    // backslash (a template-literal `\d` would collapse to a literal "d"
    // and the scan would never match "Rect 1").
    const re = new RegExp("^" + label + " ([0-9]+)$");
    let max = this.shapeNameHighWater.get(shapeType) ?? 0;
    for (const node of this.layers.state.nodes) {
      const m = re.exec(node.name);
      if (m) max = Math.max(max, Number(m[1]));
    }
    const number = max + 1;
    // advance the high-water to the ISSUED number (storing `max` re-issued
    // the same number forever — every add minted another "Rect 1")
    this.shapeNameHighWater.set(shapeType, number);
    return { name: `${label} ${number}`, number };
  }

  /**
   * Create a new shape layer at the top of the stack: layer node + visual +
   * board shape, committed as ONE transaction (single undo). Placement
   * cascades from the origin so repeated adds don't stack perfectly.
   * Returns the new layer id ("" on failure).
   */
  addShapeLayer(shapeType: ShapeType): string {
    this.engine.transactionManager.begin();
    let id = "";
    try {
      id = this.layers.nextNodeId("layer");
      const { name, number } = this.nextShapeLayerName(shapeType);
      const add = this.layers.executeTreeOp({
        type: "AddNode",
        node: { id, kind: "layer", name, parentId: null, expanded: true },
        siblingIndex: 0,
      });
      if (!add.ok) {
        this.engine.transactionManager.rollback();
        return "";
      }
      this.layers.setVisual(id, { ...defaultVisual(id), shapeType });
      // board shape (id = layer id → no shape-id qualifier in the document).
      // The cascade keys on the SHAPE'S OWN sequence number (wrapped every
      // 8 so late shapes stay near the origin) — the global layer count
      // recycled the identical spot after a delete, which read as "the
      // removed object returning with the next add".
      const offset = ((number - 1) % 8) * 24;
      const shape: ShapeItem = {
        id,
        type: shapeType,
        x: -40 + offset,
        y: 30 + offset,
        width: 90,
        height: 90,
        rotation: 0,
        color: "#D9FF66",
        pivotX: 0.5,
        pivotY: 0.5,
        minWidth: 0,
        minHeight: 0,
        maxWidth: 0,
        maxHeight: 0,
      };
      const b = this.board.execute({ type: "AddShape", shape });
      if (!b.ok) {
        this.engine.transactionManager.rollback();
        return "";
      }
      this.ensureItemTracks();
      this.ensureShapeNodes();
      this.selectLayer(id);
      this.engine.transactionManager.commit();
      return id;
    } catch {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return "";
    }
  }

  // ─── vector-effects APPLY (the flatten path) ─────────────────────────────

  /**
   * APPLY a pure-ARRAY effect prefix of a shape: materialize every evaluated
   * instance (≥ 1) as a REAL shape layer (the base keeps instance 0) and
   * remove the applied prefix from the stack — one transaction, one undo
   * group. Later effects stay on the stack (the reference's apply-modifier-k
   * semantics).
   */
  applyArrayEffectOfShape(shapeId: string, effectId: string): MediateResult {
    const shape = this.board.state.items.find((it) => it.id === shapeId);
    if (!shape) return { ok: false, error: "no such shape" };
    const stack = this.vectorFx.effectsOfShape(shapeId);
    const at = stack.findIndex((e) => e.id === effectId);
    if (at < 0) return { ok: false, error: "no such effect" };
    const prefix = stack
      .slice(0, at + 1)
      .filter((e): e is VectorArrayEffect => e.enabled && e.kind === "array");
    if (prefix.length === 0) {
      // nothing enabled to bake — just strip the prefix
      return this.stripEffectPrefix(shapeId, at);
    }
    const gradient = shapeGradientOf(shape);
    const instances = vectorArrayInstanceTransforms(
      prefix.map((e) => ({
        count: e.count,
        offsetX: e.offsetX,
        offsetY: e.offsetY,
        rotationStep: e.rotationStep,
        scaleStep: e.scaleStep,
      })),
    ).slice(1); // instance 0 IS the base shape

    this.engine.transactionManager.begin();
    try {
      const baseName =
        this.layers.state.nodes.find((n) => n.id === shapeId)?.name ?? SHAPE_LABELS[shape.type];
      let placed = 0;
      for (const t of instances) {
        const id = this.layers.nextNodeId("layer");
        const add = this.layers.executeTreeOp({
          type: "AddNode",
          node: {
            id,
            kind: "layer",
            name: placed === 0 ? `${baseName} copy` : `${baseName} copy ${placed + 1}`,
            parentId: null,
            expanded: true,
          },
          siblingIndex: 0,
        });
        if (!add.ok) throw new Error("add layer failed");
        this.layers.setVisual(id, { ...defaultVisual(id), shapeType: shape.type });
        const copy: ShapeItem = {
          ...structuredClone(shape),
          id,
          x: shape.x + t.dx,
          y: shape.y + t.dy,
          rotation: shape.rotation + t.rot,
          width: shape.width * t.s,
          height: shape.height * t.s,
          gradient: gradient ? structuredClone(gradient) : shape.gradient ?? null,
        };
        const b = this.board.execute({ type: "AddShape", shape: copy });
        if (!b.ok) throw new Error("add shape failed");
        placed += 1;
      }
      const strip = this.stripEffectPrefix(shapeId, at, false);
      if (!strip.ok) throw new Error(strip.error);
      this.ensureItemTracks();
      this.ensureShapeNodes();
      this.engine.transactionManager.commit();
      this.board.eventBus.publish({
        type: "app.toast",
        payload: { label: `applied array — ${placed} real shape${placed === 1 ? "" : "s"}`, mode: "insert" as DragMode },
      });
      return { ok: true };
    } catch (err) {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * APPLY a FISHEYE-bearing effect prefix of a shape: bake the EVALUATED
   * outline (base geometry through the prefix — a distorted outline is not
   * representable as a base primitive, so the flatten freezes it as the
   * shape's baked outline, Inkscape-path-effect style), clear the stack, and
   * re-add the effects AFTER the applied one (they keep evaluating on the
   * baked base). One transaction.
   */
  applyFisheyeEffectOfShape(shapeId: string, effectId: string): MediateResult {
    const shape = this.board.state.items.find((it) => it.id === shapeId);
    if (!shape) return { ok: false, error: "no such shape" };
    const stack = this.vectorFx.effectsOfShape(shapeId);
    const at = stack.findIndex((e) => e.id === effectId);
    if (at < 0) return { ok: false, error: "no such effect" };
    const prefix = stack.slice(0, at + 1);
    const later = stack.slice(at + 1);

    // evaluate the base through the prefix ONLY (a scratch state)
    const scratch: VectorEffectsState = { byShape: { [shapeId]: structuredClone(prefix) }, baked: {}, nextId: 0 };
    const polys = evaluateVectorShape(
      { type: shape.type, width: shape.width, height: shape.height, rotation: shape.rotation },
      scratch,
      shapeId,
    );

    this.engine.transactionManager.begin();
    try {
      const bake = this.vectorFx.execute({ type: "BakeOutline", shapeId, polys: structuredClone(polys) });
      if (!bake.ok) throw new Error(this.vectorFx.errorToString(bake.error));
      for (const effect of later) {
        const r = this.vectorFx.execute({
          type: "AddEffect",
          shapeId,
          effect: structuredClone(effect) as VectorEffect,
        });
        if (!r.ok) throw new Error(this.vectorFx.errorToString(r.error));
      }
      this.engine.transactionManager.commit();
      this.board.eventBus.publish({
        type: "app.toast",
        payload: { label: "applied — outline baked", mode: "insert" as DragMode },
      });
      return { ok: true };
    } catch (err) {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Remove the effect prefix 0..`at` from a shape's stack (inside the
   *  caller's transaction, or its own when `ownTx`). */
  private stripEffectPrefix(shapeId: string, at: number, ownTx = true): MediateResult {
    if (ownTx) this.engine.transactionManager.begin();
    try {
      const stack = this.vectorFx.effectsOfShape(shapeId);
      for (let i = at; i >= 0; i--) {
        const r = this.vectorFx.execute({
          type: "RemoveEffect",
          shapeId,
          effectId: stack[i]?.id ?? "",
        });
        if (!r.ok) throw new Error(this.vectorFx.errorToString(r.error));
      }
      if (ownTx) this.engine.transactionManager.commit();
      return { ok: true };
    } catch (err) {
      if (ownTx && this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }


  // ─── vector-effects APPLY — GROUP subjects ────────────────────────────

  /** The document's group-effects deps bundle (member outlines + centers). */
  private groupFx(): GroupEffectsDeps {
    return { board: this.board, layers: this.layers, vectorFx: this.vectorFx };
  }

  /** True when the id is a layer-tree GROUP (a group effects subject). */
  isLayerGroup(id: string): boolean {
    const node = this.layers.state.nodes.find((n) => n.id === id);
    return node?.kind === "group";
  }

  /**
   * APPLY a pure-ARRAY effect prefix of a GROUP: materialize every evaluated
   * instance as a REAL GROUP COPY (every member layer + shape duplicated,
   * the instance transform applied around the group's content center in
   * BOARD space) and strip the applied prefix from the group's stack — one
   * transaction, one undo group. Later effects stay on the group's stack.
   */
  applyArrayEffectOfGroup(groupId: string, effectId: string): MediateResult {
    const group = this.layers.state.nodes.find((n) => n.id === groupId);
    if (group?.kind !== "group") return { ok: false, error: "no such group" };
    const stack = this.vectorFx.effectsOfShape(groupId);
    const at = stack.findIndex((e) => e.id === effectId);
    if (at < 0) return { ok: false, error: "no such effect" };
    const prefix = stack
      .slice(0, at + 1)
      .filter((e): e is VectorArrayEffect => e.enabled && e.kind === "array");
    if (prefix.length === 0) {
      return this.stripEffectPrefix(groupId, at);
    }
    const members = groupMemberItems(this.groupFx(), groupId);
    if (members.length === 0) return this.stripEffectPrefix(groupId, at);
    const center = groupCenter(this.groupFx(), groupId);
    const instances = vectorArrayInstanceTransforms(
      prefix.map((e) => ({
        count: e.count,
        offsetX: e.offsetX,
        offsetY: e.offsetY,
        rotationStep: e.rotationStep,
        scaleStep: e.scaleStep,
      })),
    ).slice(1); // instance 0 IS the group itself

    const DEG = Math.PI / 180;
    this.engine.transactionManager.begin();
    try {
      let placed = 0;
      for (const t of instances) {
        const gid = this.layers.nextNodeId("group");
        const addGroup = this.layers.executeTreeOp({
          type: "AddNode",
          node: {
            id: gid,
            kind: "group",
            name: placed === 0 ? `${group.name} copy` : `${group.name} copy ${placed + 1}`,
            parentId: null,
            expanded: true,
          },
          siblingIndex: 0,
        });
        if (!addGroup.ok) throw new Error("add group failed");
        const theta = t.rot * DEG;
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);
        for (const member of members) {
          const node = this.layers.state.nodes.find((n) => n.id === member.id);
          if (!node) continue;
          const id = this.layers.nextNodeId("layer");
          const addLayer = this.layers.executeTreeOp({
            type: "AddNode",
            node: {
              id,
              kind: "layer",
              name: node.name,
              parentId: gid,
              expanded: true,
            },
          });
          if (!addLayer.ok) throw new Error("add layer failed");
          const visual = this.layers.getVisual(member.id);
          if (visual) this.layers.setVisual(id, { ...structuredClone(visual), shapeId: id });
          // board-space instance transform around the group center:
          // p' = Gc + t.s·R(t.rot)·(p − Gc) + (t.dx, t.dy)
          const rx = member.x - center.x;
          const ry = member.y - center.y;
          const copy: ShapeItem = {
            ...structuredClone(member),
            id,
            x: center.x + t.s * (cos * rx - sin * ry) + t.dx,
            y: center.y + t.s * (sin * rx + cos * ry) + t.dy,
            rotation: member.rotation + t.rot,
            width: member.width * t.s,
            height: member.height * t.s,
          };
          const b = this.board.execute({ type: "AddShape", shape: copy });
          if (!b.ok) throw new Error("add shape failed");
        }
        placed += 1;
      }
      const strip = this.stripEffectPrefix(groupId, at, false);
      if (!strip.ok) throw new Error(strip.error);
      this.ensureItemTracks();
      this.ensureShapeNodes();
      this.engine.transactionManager.commit();
      this.board.eventBus.publish({
        type: "app.toast",
        payload: { label: `applied group array — ${placed} group cop${placed === 1 ? "y" : "ies"}`, mode: "insert" as DragMode },
      });
      return { ok: true };
    } catch (err) {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * APPLY a FISHEYE-bearing effect prefix of a GROUP: bake every MEMBER's
   * group-aware outline (the member's own evaluation through the group's
   * PREFIX, in group-local space) as the member's frozen baked outline, then
   * strip the prefix from the group's stack. Later group effects stay and
   * keep evaluating over the baked members. One transaction.
   */
  applyFisheyeEffectOfGroup(groupId: string, effectId: string): MediateResult {
    const group = this.layers.state.nodes.find((n) => n.id === groupId);
    if (group?.kind !== "group") return { ok: false, error: "no such group" };
    const stack = this.vectorFx.effectsOfShape(groupId);
    const at = stack.findIndex((e) => e.id === effectId);
    if (at < 0) return { ok: false, error: "no such effect" };
    const prefix = stack.slice(0, at + 1);
    const members = groupMemberItems(this.groupFx(), groupId);
    if (members.length === 0) return this.stripEffectPrefix(groupId, at);

    const overrides = new Map<string, readonly VectorEffect[]>([[groupId, prefix]]);
    this.engine.transactionManager.begin();
    try {
      for (const member of members) {
        const polys = groupAwareOutlineWithOverride(this.groupFx(), member, overrides);
        if (polys == null) continue;
        const bake = this.vectorFx.execute({
          type: "BakeOutline",
          shapeId: member.id,
          polys: structuredClone(polys),
        });
        if (!bake.ok) throw new Error(this.vectorFx.errorToString(bake.error));
      }
      const strip = this.stripEffectPrefix(groupId, at, false);
      if (!strip.ok) throw new Error(strip.error);
      this.engine.transactionManager.commit();
      this.board.eventBus.publish({
        type: "app.toast",
        payload: { label: `applied — ${members.length} member outline${members.length === 1 ? "" : "s"} baked`, mode: "insert" as DragMode },
      });
      return { ok: true };
    } catch (err) {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Delete the selected layers (subtrees included); refuses to remove the
   *  last remaining shape layer (template guard). Board shapes follow via
   *  the mediated layer op. */
  deleteSelectedLayers(): MediateResult {
    const state = this.layers.state;
    const sel = [...state.selectedIds];
    if (sel.length === 0) return { ok: false, error: "select layer(s) to delete" };
    // doomed = selection + every descendant of a selected node
    const doomed = new Set<string>();
    for (const id of sel) {
      const node = state.nodes.find((n) => n.id === id);
      if (!node) continue;
      doomed.add(id);
      for (const d of descendantsOf(state.nodes, id)) doomed.add(d.id);
    }
    const survivors = state.nodes.filter((n) => n.kind === "layer" && !doomed.has(n.id)).length;
    if (survivors === 0) return { ok: false, error: "cannot delete every layer" };
    return this.executeLayerTreeOp({ type: "RemoveNodes", ids: sel });
  }

  /** Set a group's expanded flag (structural — undoable). */
  setExpandedOf(id: string, expanded: boolean): MediateResult {
    return this.executeLayerTreeOp({ type: "SetExpanded", id, expanded });
  }

  /** Reorder the selected nodes by `delta` sibling positions (−1 = up/towards
   *  the stack top, +1 = down). One transaction; board z-order follows. */
  moveSelectedLayersBy(delta: number): MediateResult {
    const sel = new Set(this.layers.state.selectedIds);
    if (sel.size === 0) return { ok: false, error: "select layer(s) first" };
    // top-first order when moving up; bottom-first when moving down
    const nodes = this.layers.state.nodes.filter((n) => sel.has(n.id));
    const ordered = delta < 0 ? nodes : [...nodes].reverse();
    this.engine.transactionManager.begin();
    let moved = false;
    for (const node of ordered) {
      const siblings = this.layers.state.nodes.filter((n) => n.parentId === node.parentId);
      const idx = siblings.findIndex((n) => n.id === node.id);
      const target = idx + delta;
      if (target < 0 || target >= siblings.length) continue;
      const beforeId = delta < 0
        ? (siblings[idx - 1]?.id ?? null)
        : (siblings[idx + 2]?.id ?? null);
      const r = this.layers.executeTreeOp({ type: "MoveNode", id: node.id, parentId: node.parentId, beforeId });
      if (r.ok) moved = true;
    }
    if (!moved) {
      this.engine.transactionManager.rollback();
      return { ok: false, error: delta < 0 ? "already at the top" : "already at the bottom" };
    }
    this.syncBoardFromLayers();
    this.engine.transactionManager.commit();
    return { ok: true };
  }

  /** Toggle visibility of ONE node by id — LAYER nodes toggle themselves;
   *  GROUP nodes toggle their whole subtree (template `toggleVis` parity:
   *  the group's new state applies to every descendant). ONE history entry. */
  toggleVisibilityOf(id: string): MediateResult {
    return this.toggleNodeFlag(id, "visible");
  }

  /** Toggle lock of ONE node by id (groups cascade, like visibility). */
  toggleLockOf(id: string): MediateResult {
    return this.toggleNodeFlag(id, "locked");
  }

  private toggleNodeFlag(id: string, flag: "visible" | "locked"): MediateResult {
    const state = this.layers.state;
    const node = state.nodes.find((n) => n.id === id);
    if (!node) return { ok: false, error: `unknown layer "${id}"` };

    let targets: string[];
    let current: boolean;
    if (node.kind === "group") {
      // cascade: the subtree's layers, toggled away from the AGGREGATE state
      targets = descendantsOf(state.nodes, id)
        .filter((n) => n.kind === "layer")
        .map((n) => n.id);
      const values = targets
        .map((tid) => this.layers.getVisual(tid))
        .filter((v): v is LayerVisualData => v != null)
        .map((v) => (flag === "visible" ? v.visible : v.locked));
      if (values.length === 0) return { ok: false, error: "group has no layer content" };
      // all-on → toggle off; anything else → toggle on (template parity)
      current = values.every(Boolean);
      targets = targets.filter((tid) => {
        const v = this.layers.getVisual(tid);
        return v != null && (flag === "visible" ? v.visible : v.locked) === current;
      });
      if (targets.length === 0) return { ok: true };
    } else {
      const visual = this.layers.getVisual(id);
      if (!visual) return { ok: false, error: `no layer "${id}"` };
      targets = [id];
      current = flag === "visible" ? visual.visible : visual.locked;
    }

    const patch = { [flag]: !current } as Partial<LayerVisualData>;
    const ops: LayerVisualOperation[] = targets.map((tid) => ({ type: "PatchVisual", id: tid, patch }));
    const r = this.layers.executeVisualOps(ops);
    if (!r.ok) return { ok: false, error: this.layers.errorToString(r.error) };
    return { ok: true };
  }

  /** Toggle visibility of the selected nodes (groups cascade). */
  toggleVisibilitySelected(): MediateResult {
    const r = this.patchSelectedWithCascade((visual) => ({ visible: !visual.visible }));
    this.applyAnimation();
    return r;
  }

  /** Toggle lock of the selected nodes (groups cascade). */
  toggleLockSelected(): MediateResult {
    return this.patchSelectedWithCascade((visual) => ({ locked: !visual.locked }));
  }

  /** Set opacity on every selected node — LAYERS patch their own visual;
   *  GROUPS patch their own group visual (the cascade onto descendants is
   *  applied at render time, so the group keeps a single source of truth).
   *  ONE history entry; a coalescing token (one slider gesture) merges the
   *  whole drag into one undo step. */
  setOpacityOnSelected(value: number, coalesceKey?: string): MediateResult {
    const v = Math.max(0, Math.min(100, Math.round(value)));
    this.engine.transactionManager.begin();
    const r = this.patchSelectedNodes(
      (id, node) =>
        node.kind === "group"
          ? { type: "PatchGroupVisual", id, patch: { opacity: v } }
          : { type: "PatchVisual", id, patch: { opacity: v } },
      coalesceKey,
    );
    if (!r.ok) {
      this.engine.transactionManager.rollback();
      return r;
    }
    // AUTO-KEY the animated transparency channels (alpha 0–1 / opacity 0–100
    // — whichever spelling the track animates) at the playhead, inside the
    // SAME undo group as the visual patch: an animated alpha stays editable
    // at any time instead of the keyframed value masking the slider.
    let keyed = false;
    for (const id of this.layers.state.selectedIds) {
      const node = this.layers.state.nodes.find((n) => n.id === id);
      if (node == null || node.kind !== "layer") continue;
      const track = this.itemTrackOfLayer(id);
      if (track == null || track.locked) continue;
      for (const channel of ["alpha", "opacity"] as const) {
        if (!track.keyframes.some((kf) => kf.channel === channel)) continue;
        this.recordOrUpdateKeyframe(
          track,
          channel,
          this.timeline.state.playhead,
          channel === "alpha" ? v / 100 : v,
        );
        keyed = true;
      }
    }
    this.engine.transactionManager.commit();
    if (keyed) this.applyAnimation();
    return { ok: true };
  }

  /** Set the blend mode on every selected node (groups get their own). */
  setBlendModeOnSelected(mode: LayerBlendMode): MediateResult {
    if (!(LAYER_BLEND_MODES as readonly string[]).includes(mode)) {
      return { ok: false, error: `unknown blend mode "${String(mode)}"` };
    }
    return this.patchSelectedNodes((id, node) =>
      node.kind === "group"
        ? { type: "PatchGroupVisual", id, patch: { blendMode: mode } }
        : { type: "PatchVisual", id, patch: { blendMode: mode } },
    );
  }

  /** Set the color tag on the selection — layers AND groups (the manage
   *  colors box + row swatches operate on both). ONE history entry. */
  setColorTagOnSelected(color: string | null): MediateResult {
    const sel = [...this.layers.state.selectedIds];
    if (sel.length === 0) return { ok: false, error: "select layer(s) first" };
    if (color != null && !/^#[0-9a-fA-F]{3,8}$/.test(color)) {
      return { ok: false, error: `invalid color "${color}"` };
    }
    const ops: Array<LayerVisualOperation | GroupVisualOperation> = [];
    for (const id of sel) {
      const node = this.layers.state.nodes.find((n) => n.id === id);
      if (!node) continue;
      if (node.kind === "group") {
        ops.push({ type: "PatchGroupVisual", id, patch: { colorTag: color } });
      } else {
        ops.push({ type: "PatchVisual", id, patch: { colorTag: color } });
      }
    }
    if (ops.length === 0) return { ok: false, error: "select layer(s) first" };
    const r = this.layers.executeVisualOps(ops);
    return r.ok ? { ok: true } : { ok: false, error: this.layers.errorToString(r.error) };
  }

  /** Toggle a label on the selection (template `_selItem('label')` parity:
   *  present on all → remove; otherwise add, max 5 per layer). ONE entry. */
  toggleLabelOnSelected(label: string): MediateResult {
    const sel = [...this.layers.state.selectedIds];
    if (sel.length === 0) return { ok: false, error: "select layer(s) first" };
    const ops: Array<LayerVisualOperation | GroupVisualOperation> = [];
    for (const id of sel) {
      const node = this.layers.state.nodes.find((n) => n.id === id);
      if (!node) continue;
      if (node.kind === "group") {
        const groupVisual = this.layers.getGroupVisual(id);
        const labels = groupVisual.labels.includes(label)
          ? groupVisual.labels.filter((l) => l !== label)
          : (groupVisual.labels.length < 5 ? [...groupVisual.labels, label] : groupVisual.labels);
        ops.push({ type: "PatchGroupVisual", id, patch: { labels } });
      } else {
        const visual = this.layers.getVisual(id);
        if (!visual) continue;
        const labels = visual.labels.includes(label)
          ? visual.labels.filter((l) => l !== label)
          : (visual.labels.length < 5 ? [...visual.labels, label] : visual.labels);
        ops.push({ type: "PatchVisual", id, patch: { labels } });
      }
    }
    if (ops.length === 0) return { ok: false, error: "select layer(s) first" };
    const r = this.layers.executeVisualOps(ops);
    return r.ok ? { ok: true } : { ok: false, error: this.layers.errorToString(r.error) };
  }

  /** Clear every label from the selection. ONE entry. */
  clearLabelsOnSelected(): MediateResult {
    const sel = [...this.layers.state.selectedIds];
    if (sel.length === 0) return { ok: false, error: "select layer(s) first" };
    const ops: Array<LayerVisualOperation | GroupVisualOperation> = [];
    for (const id of sel) {
      const node = this.layers.state.nodes.find((n) => n.id === id);
      if (!node) continue;
      if (node.kind === "group") {
        ops.push({ type: "PatchGroupVisual", id, patch: { labels: [] } });
      } else {
        ops.push({ type: "PatchVisual", id, patch: { labels: [] } });
      }
    }
    if (ops.length === 0) return { ok: false, error: "select layer(s) first" };
    const r = this.layers.executeVisualOps(ops);
    return r.ok ? { ok: true } : { ok: false, error: this.layers.errorToString(r.error) };
  }

  /** Rename the selected node (single target). */
  renameSelected(name: string): MediateResult {
    const active = this.layers.state.activeId;
    if (active == null) return { ok: false, error: "no active layer" };
    return this.executeLayerTreeOp({ type: "RenameNode", id: active, name });
  }

  /** Patch every selected node with an app op — layers AND groups — as ONE
   *  history entry (mixed selections patch each node's own visual kind). */
  private patchSelectedNodes(
    makeOp: (
      id: string,
      node: LayerNode,
    ) => LayerVisualOperation | GroupVisualOperation | null,
    coalesceKey?: string,
  ): MediateResult {
    const sel = [...this.layers.state.selectedIds];
    if (sel.length === 0) return { ok: false, error: "select layer(s) first" };
    const ops: Array<LayerVisualOperation | GroupVisualOperation> = [];
    for (const id of sel) {
      const node = this.layers.state.nodes.find((n) => n.id === id);
      if (!node) continue;
      const op = makeOp(id, node);
      if (op) ops.push(op);
    }
    if (ops.length === 0) return { ok: false, error: "no layer content selected" };
    const r = this.layers.executeVisualOps(ops, { coalesceKey });
    return r.ok ? { ok: true } : { ok: false, error: this.layers.errorToString(r.error) };
  }

  private patchSelectedWithCascade(
    compute: (visual: LayerVisualData) => Partial<LayerVisualData>,
  ): MediateResult {
    const state = this.layers.state;
    const sel = new Set(state.selectedIds);
    if (sel.size === 0) return { ok: false, error: "select layer(s) first" };
    // expand the selection over group subtrees (template parity)
    const targets = new Set<string>();
    for (const node of state.nodes) {
      let marked = false;
      for (const anc of [node, ...ancestorsOfNodes(state, node.id)]) {
        if (sel.has(anc.id)) {
          marked = true;
          break;
        }
      }
      if (marked && node.kind === "layer") targets.add(node.id);
    }
    if (targets.size === 0) return { ok: false, error: "no layer content selected" };
    const ops: LayerVisualOperation[] = [];
    for (const id of targets) {
      const visual = this.layers.getVisual(id);
      if (visual) ops.push({ type: "PatchVisual", id, patch: compute(visual) });
    }
    const r = this.layers.executeVisualOps(ops);
    return r.ok ? { ok: true } : { ok: false, error: this.layers.errorToString(r.error) };
  }

  /** Select one layer (transient) — mirrors onto the board selection. */
  selectLayer(id: string): void {
    this.layers.mutate((s) => {
      s.selectedIds = [id];
      s.activeId = id;
    });
  }

  // ─── animation (item tracks drive the board) ────────────────────────────

  /**
   * The layer's ITEM TRACK. Tracks are positionally bound to layers — the
   * invariant enforced by ensureItemTracks (one keyframe track per layer, in
   * layer-stack order, audio clip tracks after) — so the binding survives
   * undo/redo by construction (both engines restore inside the same group).
   */
  itemTrackOfLayer(layerId: string): Track | null {
    const direct = this.timeline.state.tracks.find(
      (t) => t.type === "keyframe" && t.owner === layerId,
    );
    if (direct != null) return direct;
    const node = this.layers.state.nodes.find((n) => n.id === layerId);
    if (node == null || node.kind !== "layer") return null;
    // legacy name binding (pre-id documents) — a track owned by the layer's NAME
    const byName = this.timeline.state.tracks.find(
      (t) => t.type === "keyframe" && t.owner === node.name,
    );
    return byName ?? null;
  }

  /** The layer owning an item track (inverse of the owner-keyed binding —
   * the track's owner resolves to a layer id, else its legacy NAME, else
   * null: the track is a scene3d row or an orphan). */
  layerOfItemTrack(trackId: string): string | null {
    const track = this.timeline.state.tracks.find((t) => t.id === trackId);
    if (track == null || track.type !== "keyframe") return null;
    const owner = track.owner ?? "";
    if (owner.startsWith("scene3d:") || owner.length === 0) return null;
    const byId = this.layers.state.nodes.find(
      (n) => n.id === owner && n.kind === "layer",
    );
    if (byId != null) return byId.id;
    const byName = this.layers.state.nodes.find(
      (n) => n.kind === "layer" && n.name === owner,
    );
    return byName?.id ?? null;
  }

  /** Keyframe tracks in stack order (the LAYER item tracks — scene3d object
   *  tracks are tracked separately through their owner key, see
   *  {@link scene3dTracks}). */
  private itemTracks(): Track[] {
    return this.timeline.state.tracks.filter(
      (t) => t.type === "keyframe" && !(t.owner ?? "").startsWith("scene3d:"),
    );
  }

  /** The SCENE3D object tracks (keyframe tracks whose owner is the stable
   *  "scene3d:{objectId}" link key — one per object, name = object name). */
  scene3dTracks(): Track[] {
    return this.timeline.state.tracks.filter(
      (t) => t.type === "keyframe" && (t.owner ?? "").startsWith("scene3d:"),
    );
  }

  /** The track of one scene object (owner-keyed lookup, null when absent). */
  scene3dTrackOf(objectId: string): Track | null {
    const key = `scene3d:${objectId}`;
    return this.timeline.state.tracks.find((t) => t.owner === key) ?? null;
  }

  /** The scene OBJECT id a track belongs to (null when not a scene3d track). */
  scene3dObjectOfTrack(trackId: string): string | null {
    const track = this.timeline.state.tracks.find((t) => t.id === trackId);
    const owner = track?.owner;
    if (owner == null || !owner.startsWith("scene3d:")) return null;
    return owner.slice("scene3d:".length);
  }

  /**
   * AUTO-KEY a 3D object's transform edit (the props dock's setSceneTransform
   *  and the viewport gizmo's commit): every ANIMATED TRS channel of the
   *  object's scene3d track is re-recorded — or CREATED — at the playhead
   *  from the NEW transform (record-on-edit; an animated channel stays
   *  editable at any time instead of the keyframed value masking the edit).
   *  Runs inside the caller's transaction when one is open.
   */
  autoKeyScene3dTransform(
    objectId: string,
    transform: { position?: { x: number; y: number; z: number }; rotation?: { x: number; y: number; z: number }; scale?: { x: number; y: number; z: number } },
  ): void {
    const track = this.scene3dTrackOf(objectId);
    if (track == null || track.locked) return;
    const time = this.timeline.state.playhead;
    const animated = new Set(
      track.keyframes.map((kf) => kf.channel).filter((c): c is string => c != null),
    );
    if (animated.size === 0) return;
    const values: Array<{ channel: string; value: number }> = [];
    for (const axis of ["x", "y", "z"] as const) {
      if (transform.position != null) {
        values.push({ channel: `position.${axis}`, value: transform.position[axis] });
      }
      if (transform.rotation != null) {
        values.push({ channel: `rotation.${axis}`, value: transform.rotation[axis] });
      }
      if (transform.scale != null) {
        values.push({ channel: `scale.${axis}`, value: transform.scale[axis] });
      }
    }
    const inTransaction = this.engine.transactionManager.inTransaction();
    if (!inTransaction) this.engine.transactionManager.begin();
    try {
      for (const { channel, value } of values) {
        if (!animated.has(channel)) continue;
        this.recordOrUpdateKeyframe(track, channel, time, value);
      }
      if (!inTransaction) this.engine.transactionManager.commit();
    } catch {
      if (!inTransaction && this.engine.transactionManager.inTransaction()) {
        this.engine.transactionManager.rollback();
      }
    }
  }

  /** Does this track have ANY keyframe on `channel`? (the register dots). */
  trackHasChannel(trackId: string, channel: string): boolean {
    const track = this.timeline.state.tracks.find((t) => t.id === trackId);
    return track != null && track.keyframes.some((kf) => kf.channel === channel);
  }

  /** The owner key of a scene3d track → the object id (null when malformed). */
  private static scene3dIdOfOwner(owner: string): string | null {
    return owner.startsWith("scene3d:") ? owner.slice("scene3d:".length) : null;
  }

  /**
   * RECORD a keyframe for `layerId`'s `property` at the current playhead —
   * the animation-recording flow. The layer's item track already exists
   * (tracks are created with their items); a keyframe already at the
   * playhead for the same channel is RE-RECORDED (value updated), otherwise
   * a new one is appended carrying the channel. Property knowledge comes
   * from the ANIMATABLE_PROPERTIES registry (the static shape units) and
   * the DYNAMIC gradient channels ("gradient.{stopId}.{prop}" — one per
   * unit of one gradient stop; the readValue mirrors the registry's
   * authored-baseline semantics). The legacy composed-fill "color" spelling
   * is REJECTED here — the Color GROUP has no unit for it anymore. ONE
   * transaction (single undo).
   */
  addKeyframeForLayer(layerId: string, property: ItemAnimChannel): MediateResult {
    const node = this.layers.state.nodes.find((n) => n.id === layerId);
    if (!node || node.kind !== "layer") return { ok: false, error: "no layer selected" };
    const visual = this.layers.getVisual(layerId);
    if (!visual) return { ok: false, error: "no layer selected" };

    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    const time = this.timeline.state.playhead;

    this.engine.transactionManager.begin();
    // a track removed in the track editor RETURNS with its recording — the
    // tombstone only suppresses the empty row
    this.suppressedItemTracks.delete(layerId);
    let track = this.itemTrackOfLayer(layerId);
    if (!track) {
      // defensive: the invariant was broken (import mid-flight?) — repair it
      this.ensureItemTracks();
      track = this.itemTrackOfLayer(layerId);
    }
    const target = track;
    if (!target) {
      this.engine.transactionManager.rollback();
      return { ok: false, error: "no item track for the layer" };
    }
    const existing = target.keyframes.find(
      // ±50ms — the same window the register dots use (see
      // removeChannelKeyframeAtPlayhead); recording near an existing
      // keyframe re-records it instead of creating a near-duplicate
      (kf) => kf.channel === property && Math.abs(kf.time - time) <= 0.05,
    );
    // the value being recorded: AUTHORED when CREATING (the property the
    // user just set — a drag/made change wins over the running animation),
    // EFFECTIVE (animated/graph-driven — "what the playhead shows") when
    // RE-RECORDING an existing keyframe at the playhead.
    const o = this.animOverrides.get(visual.shapeId);
    const hsl = () => rgbToHsl(hexToRgb(o?.color ?? shape?.color ?? "#000000"));
    // GRADIENT channels: the stop's authored baseline (the LOCAL POSITION
    // group's x/y -> the point's derived local position on the gradient
    // axis — the COMPOSED local when re-recording; hue/lightness -> the
    // stop color's HSL — the COMPOSED stop color when re-recording;
    // contrast -> the neutral 50, the same not-recoverable authored
    // baseline the registry's contrast unit uses; alpha -> 1, the stop's
    // authored-opaque baseline — the CURRENT animated value when
    // re-recording)
    const grad = parseGradientChannel(property);
    let gradValue: number | null = null;
    if (grad != null) {
      const stops = shape ? shapeGradientOf(shape) : null;
      const stopIndex = stops != null ? findGradientStopIndexById(stops, grad.stopId) : -1;
      if (stopIndex < 0) {
        this.engine.transactionManager.rollback();
        return { ok: false, error: `no gradient stop "${grad.stopId}" on the shape` };
      }
      const stop = stops![stopIndex];
      const stopOverride = o?.gradient?.[grad.stopId];
      const composed = this.composeGradientStop(shape, stop, stopIndex, stopOverride);
      switch (grad.prop) {
        case "position.x":
          gradValue = existing
            ? (stopOverride?.positionX ?? composed.localX)
            : composed.localX;
          break;
        case "position.y":
          gradValue = existing
            ? (stopOverride?.positionY ?? composed.localY)
            : composed.localY;
          break;
        case "hue":
          gradValue = rgbToHsl(hexToRgb(existing ? composed.color : stop.color)).h;
          break;
        case "lightness":
          gradValue = rgbToHsl(hexToRgb(existing ? composed.color : stop.color)).l * 100;
          break;
        case "contrast":
          gradValue = 50;
          break;
        case "alpha":
          gradValue = existing ? (stopOverride?.alpha ?? 1) : 1;
          break;
      }
    }
    const def = animatablePropertyOf(property);
    if (grad == null && !def) {
      this.engine.transactionManager.rollback();
      return { ok: false, error: `unknown animatable property "${String(property)}"` };
    }
    const value =
      gradValue != null ? gradValue
      : property === "x" ? (existing ? (o?.x ?? shape?.x ?? 0) : (shape?.x ?? 0))
      : property === "y" ? (existing ? (o?.y ?? shape?.y ?? 0) : (shape?.y ?? 0))
      : property === "rotation" ? (existing ? (o?.rotation ?? shape?.rotation ?? 0) : (shape?.rotation ?? 0))
      : property === "scale" ? (existing ? (o?.scale ?? 1) : 1)
      : property === "hue" ? (existing ? hsl().h : rgbToHsl(hexToRgb(shape?.color ?? "#000000")).h)
      : property === "lightness" ? (existing ? hsl().l * 100 : rgbToHsl(hexToRgb(shape?.color ?? "#000000")).l * 100)
      : property === "contrast" ? 50
      : property === "alpha" ? (existing ? (o?.opacity ?? visual.opacity) / 100 : visual.opacity / 100)
      : (existing ? (o?.opacity ?? visual.opacity) : visual.opacity);
    const r = existing
      ? this.timeline.execute({
          type: "SetKeyframeValue",
          trackId: target.id,
          keyframeId: existing.id,
          value,
        })
      : this.timeline.execute({
          type: "AddKeyframe",
          trackId: target.id,
          keyframe: {
            id: this.timeline.nextKeyframeId(),
            time,
            value,
            transition: "linear",
            channel: property,
          },
        });
    if (!r.ok) {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: timelineErrorToString(r.error) };
    }
    this.engine.transactionManager.commit();
    this.applyAnimation();
    this.queueSync("save");
    return { ok: true };
  }

  /**
   * RECORD an explicit gradient-channel value at the playhead (the props
   * dock's ANIMATION-ONLY unit — per-stop ALPHA has no authored baseline to
   * diff through a board op, so the edit IS the record). Update-or-create is
   * GATED on the channel being animated (the same After Effects
   * record-on-edit gating as the gradient stop edits below: a keyframe is
   * never created implicitly — the register dot starts the channel). ONE
   * transaction (single undo).
   */
  recordGradientChannelValue(
    layerId: string,
    channel: string,
    value: number,
    coalesceKey?: string,
  ): MediateResult {
    return this.recordChannelValue(layerId, channel, value, coalesceKey);
  }

  /**
   * RECORD an explicit channel value at the playhead (the props dock's
   *  ANIMATION-ONLY units — per-stop ALPHA and the Color group's CONTRAST
   *  have no authored baseline to diff through a board op, so the edit IS
   *  the record). Update-or-create is GATED on the channel being animated
   *  (the same After Effects record-on-edit gating: a keyframe is never
   *  created implicitly — the register dot starts the channel). Accepts
   *  GRADIENT channels ("gradient.{stopId}.{prop}") AND registry units
   *  ("hue" / "lightness" / "contrast" / "alpha" / …). ONE transaction
   *  (single undo).
   */
  recordChannelValue(
    layerId: string,
    channel: string,
    value: number,
    coalesceKey?: string,
  ): MediateResult {
    const grad = parseGradientChannel(channel);
    const def = grad == null ? animatablePropertyOf(channel) : null;
    if (grad == null && !def) {
      return { ok: false, error: `unknown animatable channel "${channel}"` };
    }
    const node = this.layers.state.nodes.find((n) => n.id === layerId);
    if (!node || node.kind !== "layer") return { ok: false, error: "no layer selected" };
    const track = this.itemTrackOfLayer(layerId);
    if (!track || track.locked) return { ok: true };
    if (!track.keyframes.some((kf) => kf.channel === channel)) return { ok: true };
    const time = this.timeline.state.playhead;
    this.engine.transactionManager.begin();
    const existing = track.keyframes.find(
      (kf) => kf.channel === channel && Math.abs(kf.time - time) <= 0.05,
    );
    const r = existing
      ? this.timeline.execute({
          type: "SetKeyframeValue",
          trackId: track.id,
          keyframeId: existing.id,
          value,
        })
      : this.timeline.execute({
          type: "AddKeyframe",
          trackId: track.id,
          keyframe: {
            id: this.timeline.nextKeyframeId(),
            time,
            value,
            transition: "linear",
            channel,
          },
        });
    if (!r.ok) {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: timelineErrorToString(r.error) };
    }
    this.engine.transactionManager.commit();
    this.applyAnimation();
    this.queueSync("save");
    void coalesceKey;
    return { ok: true };
  }

  /**
   * RECORD-OR-CREATE one channel's keyframe at the playhead (the shared
   *  auto-key primitive): a keyframe already within ±50ms re-records
   *  (value updated); otherwise a NEW keyframe is CREATED there (After
   *  Effects record-on-edit — the same semantics the gradient arm below has
   *  always used). Without the creation an edit on an animated channel at a
   *  time where no keyframe sits would only write the authored base UNDER
   *  the animation and the shape would never visibly change ("not editable
   *  until a new value is set"). Runs inside the caller's transaction.
   */
  private recordOrUpdateKeyframe(
    track: Track,
    channel: string,
    time: number,
    value: number,
  ): void {
    const existing = track.keyframes.find(
      (kf) => kf.channel === channel && Math.abs(kf.time - time) <= 0.05,
    );
    if (existing != null) {
      if (existing.value !== value) {
        this.timeline.execute({
          type: "SetKeyframeValue",
          trackId: track.id,
          keyframeId: existing.id,
          value,
        });
      }
      return;
    }
    this.timeline.execute({
      type: "AddKeyframe",
      trackId: track.id,
      keyframe: {
        id: this.timeline.nextKeyframeId(),
        time,
        value,
        transition: "linear",
        channel,
      },
    });
  }

  /**
   * AUTO-KEY (record-on-edit): board edits (moves / transforms / color edits) on
   *  items whose track already animates a property RECORD that property's
   *  keyframe at the current playhead — moving an item with animated
   *  x/y updates the x/y keyframe sitting at the playhead, rotating updates a
   *  rotation keyframe there, resizing updates a scale keyframe there, and
   *  recoloring an item with animated color units updates the
   *  hue/lightness/contrast keyframes there (the Color GROUP's value IS its
   *  units — the composed hex decomposes into them).
   *
   *  A keyframe is NEVER auto-CREATED: new keyframes exist only after the
   *  user records one (the item.animate-* commands / the sub-row ◆+ buttons).
   *  Editing an animated channel at a point where no keyframe sits touches
   *  only the authored geometry (the animation still renders — keyframes
   *  override authored values at playback), exactly like auto-key OFF in
   *  DCC editors. Channels that are not animated stay untouched.
   */
  private autoKeyAnimatedProperties(
    op: BoardOperation,
    preItems: ReadonlyMap<string, ShapeItem> | null,
  ): void {
    // SetItems (the gradient editors' write path): RECORD-ON-EDIT for the
    // GRADIENT channels — the successor of the retired legacy "color"
    // special case. A stop edit re-records the stop's ANIMATED channels: a
    // keyframe at the playhead is re-recorded; when the channel is animated
    // but NO keyframe sits at the playhead, one is CREATED there (After
    // Effects semantics). Without the creation the edit would only write
    // the authored base UNDER the animation and the shape would never
    // visibly change. Channels that are not animated stay untouched
    // (creation is gated on an existing gradient keyframe — never on a
    // plain gradient edit).
    if (op.type === "SetItems" && preItems) {
      const time = this.timeline.state.playhead;
      for (const item of op.items) {
        const before = preItems.get(item.id);
        if (!before) continue;
        // GEOMETRY edits (the obj-props dock's write path — SetItems carrying
        // new x/y/rotation/width/height): RECORD-OR-CREATE the ANIMATED
        // transform channels at the playhead from the NEW values (x/y/
        // rotation directly; width/height changes record the uniform SCALE
        // ratio against the pre-edit size — the same derivation the resize
        // gesture uses). Without this the props-dock edit at a time where no
        // keyframe sits writes the authored base UNDER the animation and the
        // shape appears "not editable" until some other editor writes it.
        {
          const layerId = this.layerIdOfShape(item.id);
          const track = layerId != null ? this.itemTrackOfLayer(layerId) : null;
          if (track && !track.locked) {
            const channels = new Set(
              track.keyframes.map((kf) => kf.channel).filter((c): c is string => c != null),
            );
            const record = (channel: string, value: number): void => {
              if (!channels.has(channel)) return; // never start a channel implicitly
              this.recordOrUpdateKeyframe(track, channel, time, value);
            };
            if (before.x !== item.x) record("x", item.x);
            if (before.y !== item.y) record("y", item.y);
            if (before.rotation !== item.rotation) record("rotation", item.rotation);
            if (before.width !== item.width || before.height !== item.height) {
              const rw = before.width !== 0 ? item.width / before.width : 1;
              const rh = before.height !== 0 ? item.height / before.height : 1;
              record("scale", (rw + rh) / 2);
            }
          }
        }
        // SOLID color edits (the wheel / ranges / props dock write path —
        // SetItems carrying a new fill): re-record the ANIMATED color-unit
        // channels (hue / lightness / contrast) at the playhead,
        // update-only, from the NEW color's HSL (the geometry channels'
        // discipline — contrast is not recoverable from a color and stays
        // untouched; alpha rides the layer visual, not the shape)
        if (before.color !== item.color) {
          const colorLayerId = this.layerIdOfShape(item.id);
          const track = colorLayerId != null ? this.itemTrackOfLayer(colorLayerId) : null;
          if (track && !track.locked) {
            const hsl = rgbToHsl(hexToRgb(item.color));
            for (const channel of ["hue", "lightness"] as const) {
              if (!track.keyframes.some((kf) => kf.channel === channel)) continue;
              const value = channel === "hue" ? hsl.h : hsl.l * 100;
              // RECORD-OR-CREATE at the playhead — an animated color channel
              // becomes editable at ANY time (a keyframe is created there,
              // so the evaluation echoes the edit instead of masking it)
              this.recordOrUpdateKeyframe(track, channel, time, value);
            }
          }
        }
        const beforeStops = before.gradient ?? [];
        const afterStops = item.gradient ?? [];
        if (beforeStops.length === 0 && afterStops.length === 0) continue;
        const layerId = this.layerIdOfShape(item.id);
        if (!layerId) continue;
        const track = this.itemTrackOfLayer(layerId);
        if (!track || track.locked) continue;
        const animated = new Set(
          track.keyframes
            .map((kf) => kf.channel)
            .filter((c): c is string => c != null && isGradientChannel(c)),
        );
        if (animated.size === 0) continue;
        // An AXIS move (the gizmo's endpoint / center / radius-end drag)
        // shifts EVERY point's derived local position — re-record the
        // animated position units for all stops when the geometry changed
        const axisChanged =
          before.gradientStart?.x !== item.gradientStart?.x ||
          before.gradientStart?.y !== item.gradientStart?.y ||
          before.gradientEnd?.x !== item.gradientEnd?.x ||
          before.gradientEnd?.y !== item.gradientEnd?.y ||
          before.gradientCenter?.x !== item.gradientCenter?.x ||
          before.gradientCenter?.y !== item.gradientCenter?.y ||
          before.gradientRadiusEnd?.x !== item.gradientRadiusEnd?.x ||
          before.gradientRadiusEnd?.y !== item.gradientRadiusEnd?.y ||
          before.gradientRadius !== item.gradientRadius;
        // the AFTER item's gradient axis — the local positions derive on it
        const afterAxis = gradientAxisOf(item);
        // INDEX-ALIGNED diff: the board normalization strips the advisory
        // stop ids at commit, so a stop's resolvable identity in the
        // committed state is the INDEX-DERIVED key ("gs{i}" — exactly what
        // findGradientStopIndexById's fallback and every gradient consumer
        // resolve by). The PRE-OP key is the channels' stopId; a position
        // move that crosses a neighbor shifts two slots, and both get
        // re-recorded — correct for positional keys.
        const count = Math.min(beforeStops.length, afterStops.length);
        for (let i = 0; i < count; i++) {
          const was = beforeStops[i];
          const stop = afterStops[i];
          const key = gradientStopKeyOf(was, i);
          const positionChanged = was.position !== stop.position;
          const colorChanged = was.color !== stop.color;
          if (!positionChanged && !colorChanged && !axisChanged) continue;
          const hsl = rgbToHsl(hexToRgb(stop.color));
          for (const channel of animated) {
            const g = parseGradientChannel(channel);
            if (g == null || g.stopId !== key) continue;
            // the value derived from the NEW authored state: the LOCAL
            // POSITION group's x/y from the new position projected onto the
            // (possibly moved) axis, hue/lightness from the new stop color's
            // HSL, contrast the neutral 50 (not recoverable from a color —
            // the registry's contrast baseline; with hue+lightness carrying
            // the new color, a neutral contrast reproduces it exactly)
            let value: number | null = null;
            if (g.prop === "position.x" || g.prop === "position.y") {
              if (positionChanged || axisChanged) {
                const local = gradientStopLocalPositionAt(afterAxis, stop.position);
                value = g.prop === "position.x" ? local.x : local.y;
              }
            } else if (colorChanged) {
              if (g.prop === "hue") value = hsl.h;
              else if (g.prop === "lightness") value = hsl.l * 100;
              else if (g.prop === "contrast") value = 50;
            }
            if (value == null || !Number.isFinite(value)) continue;
            this.recordOrUpdateKeyframe(track, channel, time, value);
          }
        }
      }
      return;
    }
    if (op.type !== "MoveShapes" && op.type !== "TransformShapes") return;
    const ids = op.type === "MoveShapes" ? op.moves.map((m) => m.id) : op.updates.map((u) => u.id);
    const time = this.timeline.state.playhead;
    for (const id of ids) {
      const layerId = this.layerIdOfShape(id);
      if (!layerId) continue;
      const track = this.itemTrackOfLayer(layerId);
      if (!track || track.locked || track.keyframes.length === 0) continue;
      const shape = this.board.state.items.find((it) => it.id === id);
      if (!shape) continue;
      const channels = new Set(
        track.keyframes.map((kf) => kf.channel).filter((c): c is string => c != null),
      );
      for (const channel of channels) {
        let value: number | null = null;
        if (channel === "x") value = shape.x;
        else if (channel === "y") value = shape.y;
        else if (channel === "rotation") value = shape.rotation;
        else if (channel === "scale" && preItems) {
          // uniform size ratio against the pre-gesture item (mean of w/h)
          const before = preItems.get(id);
          const rw = before && before.width !== 0 ? shape.width / before.width : 1;
          const rh = before && before.height !== 0 ? shape.height / before.height : 1;
          value = (rw + rh) / 2;
        }
        if (value == null || !Number.isFinite(value)) continue;
        // RECORD-OR-CREATE at the playhead: an animated channel stays
        // editable at ANY time — the first edit there creates its keyframe
        // (the drag's later moves re-record it), so the animated override
        // echoes the edit instead of masking the authored base.
        this.recordOrUpdateKeyframe(track, channel, time, value);
      }
    }
  }

  /**
   * Reconcile the timeline with the item model: every layer owns exactly ONE
   *  keyframe track — OWNER-KEYED (track.owner = the layer id, named after
   *  it, ordered by the layer stack); scene3d object tracks follow
   *  (owner-keyed, see {@link ensureScene3dTracks}), audio clip tracks after
   *  them. The binding is NOT positional: adding a layer NEVER shifts
   *  another layer's track, and removing a layer DROPS its track with its
   *  keyframes (the track follows its object). A layer whose track was
   *  removed explicitly (the track editor's remove button — the tombstone)
   *  keeps NO track until it records a new keyframe. Runs INSIDE mediated
   *  transactions (layer add/remove/rename/group — one undo group with the
   *  user's action) and again in the deferred sync as self-healing (a no-op
   *  when the invariant already holds).
   */
  private ensureItemTracks(): void {
    const layers = this.layers.state.nodes.filter((n) => n.kind === "layer");
    const audioTrackIds = new Set(this.audio.objects.map((o) => o.trackId));
    const layerIds = new Set(layers.map((n) => n.id));

    // the current non-scene3d keyframe tracks (audio-linked ones excluded —
    // they are the audio objects' own rows)
    const current = this.timeline.state.tracks.filter(
      (t) =>
        t.type === "keyframe" &&
        !(t.owner ?? "").startsWith("scene3d:") &&
        !audioTrackIds.has(t.id),
    );

    // resolve each track to its layer: owner = layer id (the persistent
    // binding), else the LEGACY name binding (the first layer of that name
    // not yet claimed — pre-id documents). Unresolvable tracks are ORPHANS
    // (their object is gone) and DROP with all their keyframes.
    const claimed = new Set<string>();
    const trackOfLayer = new Map<string, Track>();
    for (const track of current) {
      const owner = track.owner ?? "";
      let layerId: string | null = null;
      if (layerIds.has(owner) && !claimed.has(owner)) {
        layerId = owner;
      } else if (owner.length > 0) {
        const byName = layers.find((n) => n.name === owner && !claimed.has(n.id));
        layerId = byName?.id ?? null;
      }
      if (layerId == null) continue; // orphaned — dropped (object removed)
      claimed.add(layerId);
      trackOfLayer.set(layerId, track);
    }

    const desired: Track[] = [];
    let changed = false;
    for (const node of layers) {
      const track = trackOfLayer.get(node.id);
      if (track != null) {
        if (track.name !== node.name || track.owner !== node.id) {
          desired.push({
            ...track,
            name: node.name,
            owner: node.id,
            keyframes: [...track.keyframes],
            clips: [],
          });
          changed = true;
        } else {
          desired.push(track);
        }
        continue;
      }
      // the layer's track was explicitly removed (the track editor's remove
      // button) — it stays removed until a new keyframe is recorded
      if (this.suppressedItemTracks.has(node.id)) continue;
      const id = this.timeline.nextTrackId();
      desired.push({
        id,
        name: node.name,
        type: "keyframe",
        owner: node.id,
        keyframes: [],
        clips: [],
        visible: true,
        locked: false,
        color: null,
      });
      changed = true;
    }
    // tombstones of deleted layers drop with the layer
    for (const id of [...this.suppressedItemTracks]) {
      if (!layerIds.has(id)) this.suppressedItemTracks.delete(id);
    }
    // scene3d object tracks ride between the layer tracks and the audio
    // tracks (reconciled by their own pass — keep them as-is here)
    desired.push(...this.scene3dTracks());
    for (const track of this.timeline.state.tracks) {
      if (track.type === "clip" && audioTrackIds.has(track.id)) desired.push(track);
    }

    if (!changed) {
      // structure aligned — but orphan/ordering drift still needs repair
      const cur = this.timeline.state.tracks;
      if (cur.length === desired.length && cur.every((t, i) => t.id === desired[i].id)) {
        return;
      }
    }

    this.timeline.execute(
      { type: "SetTracks", tracks: structuredClone(desired) },
      { silent: !this.engine.transactionManager.inTransaction() },
    );
  }

  /**
   * REMOVE a layer's item track entirely (the track editor's remove-track
   *  button): the track AND its keyframes leave the timeline, and a
   *  TOMBSTONE keeps `ensureItemTracks` from recreating the empty row until
   *  the layer records a NEW keyframe (the register dots / animate commands
   *  clear the tombstone — the track returns with its recording). ONE
   *  transaction (single undo — an undo restores the track + keyframes).
   */
  removeItemTrackOfLayer(layerId: string): MediateResult {
    const node = this.layers.state.nodes.find((n) => n.id === layerId);
    if (node == null || node.kind !== "layer") {
      return { ok: false, error: "no layer for the track" };
    }
    const track = this.itemTrackOfLayer(layerId);
    this.engine.transactionManager.begin();
    try {
      if (track != null) {
        const r = this.timeline.execute({ type: "RemoveTrack", trackId: track.id });
        if (!r.ok) throw new Error(timelineErrorToString(r.error));
      }
      this.suppressedItemTracks.add(layerId);
      this.engine.transactionManager.commit();
      this.applyAnimation();
      this.queueSync("save");
      return { ok: true };
    } catch (err) {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * Reconcile the SCENE3D OBJECT TRACKS with the world's object list: every
   *  scene object owns exactly ONE keyframe track (owner "scene3d:{id}",
   *  named after the object, in display order after the layer tracks).
   * Tracks of removed objects drop; renames retitle their track; a track
   * with NO keyframes keeps existing (the register dots address it) — the
   * same one-track-per-object invariant the layers follow, keyed by owner
   * instead of position (the 3D relation is UNORDERED — storage order is
   * noise, so a positional binding would not survive undo).
   */
  private ensureScene3dTracks(): void {
    const objects = this.world3d.state.objects;
    const existing = new Map(
      this.scene3dTracks().map((t) => [GraphicsDocumentEngine.scene3dIdOfOwner(t.owner ?? ""), t]),
    );
    const desired: Track[] = [];
    for (const object of objects) {
      const track = existing.get(object.id);
      if (track && track.name !== object.name) {
        desired.push({ ...track, name: object.name, keyframes: [...track.keyframes], clips: [] });
      } else if (track) {
        desired.push(track);
      } else {
        desired.push({
          id: this.timeline.nextTrackId(),
          name: object.name,
          type: "keyframe",
          owner: `scene3d:${object.id}`,
          keyframes: [],
          clips: [],
          visible: true,
          locked: false,
          color: null,
        });
      }
    }
    // current scene3d tracks in timeline order vs the desired object order —
    // a no-op when ids AND order already match (the common case)
    const current = this.scene3dTracks();
    if (
      current.length === desired.length &&
      current.every((t, i) => t.id === desired[i].id && t.name === desired[i].name)
    ) {
      return;
    }
    // splice the desired scene3d tracks into the full track list at the
    // position AFTER the layer item tracks (before audio clip tracks)
    const all = [...this.itemTracks(), ...desired];
    const audioTrackIds = new Set(this.audio.objects.map((o) => o.trackId));
    for (const track of this.timeline.state.tracks) {
      if (track.type === "clip" && audioTrackIds.has(track.id)) all.push(track);
    }
    // SELF-HEAL: silent when this reconciliation fires OUTSIDE a user
    // transaction (the world3d listener / the deferred sync — lazily
    // materializing derived tracks must not append history: an append there
    // truncates the redo stack right after an undo)
    this.timeline.execute(
      { type: "SetTracks", tracks: structuredClone(all) },
      { silent: !this.engine.transactionManager.inTransaction() },
    );
  }

  /**
   * RECORD a keyframe for one SCENE OBJECT's channel at the current playhead
   * (the 3D register dots — mirrors {@link addKeyframeForLayer}): the value
   * seeds from the SCENE3D_ANIM_CHANNELS registry (re-records read the
   * current override), one transaction, then re-evaluate + queue a save.
   */
  addKeyframeForSceneObject(objectId: string, channel: Scene3dAnimChannel): MediateResult {
    const def = scene3dAnimChannelOf(channel);
    if (!def) return { ok: false, error: `unknown scene3d channel "${String(channel)}"` };
    const object = this.world3d.state.objects.find((o) => o.id === objectId);
    if (!object) return { ok: false, error: "no scene object" };

    const time = this.timeline.state.playhead;
    this.engine.transactionManager.begin();
    let track = this.scene3dTrackOf(objectId);
    if (!track) {
      // defensive: the invariant was broken — repair it, then re-look-up
      this.ensureScene3dTracks();
      track = this.scene3dTrackOf(objectId);
    }
    if (!track) {
      this.engine.transactionManager.rollback();
      return { ok: false, error: "no scene3d track for the object" };
    }
    const existing = track.keyframes.find(
      // ±50ms — matches the register dots' at-keyframe window
      (kf) => kf.channel === channel && Math.abs(kf.time - time) <= 0.05,
    );
    const o = this.scene3dAnimOverrides.get(objectId);
    const seedProps = effectiveObjectProps(this.objProps.state, "scene3d", objectId, object.kind);
    const value = existing
      ? def.readValue(
          {
            ...object,
            // re-record from the EFFECTIVE animated state (what the playhead
            // shows) — the override axes win over the authored transform
            transform: {
              position: { ...object.transform.position, ...o?.position },
              rotation: { ...object.transform.rotation, ...o?.rotation },
              scale: { ...object.transform.scale, ...o?.scale },
            },
            size: {
              ...object.size,
              ...(o?.focal != null
                ? { x: (2 * Math.atan(18 / o.focal) * 180) / Math.PI }
                : {}),
            },
          },
          { ...seedProps, ...(o?.fisheye != null ? { fisheye: o.fisheye } : {}) },
        )
      : def.readValue(object, seedProps);
    const r = existing
      ? this.timeline.execute({
          type: "SetKeyframeValue",
          trackId: track.id,
          keyframeId: existing.id,
          value,
        })
      : this.timeline.execute({
          type: "AddKeyframe",
          trackId: track.id,
          keyframe: {
            id: this.timeline.nextKeyframeId(),
            time,
            value,
            transition: "linear",
            channel,
          },
        });
    if (!r.ok) {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: timelineErrorToString(r.error) };
    }
    this.engine.transactionManager.commit();
    this.applyAnimation();
    this.queueSync("save");
    return { ok: true };
  }

  /**
   * UNREGISTER a channel: remove EVERY keyframe of `channel` from the track
   * (the register dots' OFF pass) — one transaction, re-evaluate, save.
   * Works for layer item tracks and scene3d tracks alike.
   */
  removeChannelKeyframes(trackId: string, channel: string): MediateResult {
    const track = this.timeline.state.tracks.find((t) => t.id === trackId);
    if (!track) return { ok: false, error: "no track" };
    const ids = track.keyframes.filter((kf) => kf.channel === channel).map((kf) => kf.id);
    if (ids.length === 0) return { ok: true };
    this.engine.transactionManager.begin();
    const r = this.timeline.execute({ type: "RemoveKeyframes", trackId, keyframeIds: ids });
    if (!r.ok) {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: timelineErrorToString(r.error) };
    }
    this.engine.transactionManager.commit();
    this.applyAnimation();
    this.queueSync("save");
    return { ok: true };
  }

  /**
   * REMOVE the keyframe of `channel` sitting AT the current playhead (±50ms
   * — the same window the object-properties dots use to light, matching the
   * ruler scrub's no-snapping precision) — the register dots' LIT click
   * pass: the dot lights while the playhead sits on a keyframe of its prop
   * and clicking it removes exactly that keyframe (the channel's other
   * keyframes stay, so scrubbing elsewhere and clicking again records a new
   * one). One transaction, re-evaluate, save. Works for layer item tracks
   * and scene3d tracks alike.
   */
  removeChannelKeyframeAtPlayhead(trackId: string, channel: string): MediateResult {
    const track = this.timeline.state.tracks.find((t) => t.id === trackId);
    if (!track) return { ok: false, error: "no track" };
    const time = this.timeline.state.playhead;
    const ids = track.keyframes
      .filter((kf) => kf.channel === channel && Math.abs(kf.time - time) <= 0.05)
      .map((kf) => kf.id);
    if (ids.length === 0) return { ok: true };
    this.engine.transactionManager.begin();
    const r = this.timeline.execute({ type: "RemoveKeyframes", trackId, keyframeIds: ids });
    if (!r.ok) {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: timelineErrorToString(r.error) };
    }
    this.engine.transactionManager.commit();
    this.applyAnimation();
    this.queueSync("save");
    return { ok: true };
  }

  // ─── nodes graph (the third editor, mediated with the layers + the
  //     animation system: shape nodes follow their layers; graph links
  //     DRIVE the animatable properties, overriding keyframes) ─────────────

  /**
   * Reconcile the graph's SHAPE NODES with the layer tree: every layer owns
   * exactly one shape node (bound by `payload.layerId`, named after the
   * layer, sockets refreshed from the kind registry); new layers gain a node
   * at a cascading position; dead nodes (and their links) drop. Runs INSIDE
   * mediated layer/board transactions (single undo group with the user's
   * action) and again in the deferred sync as self-healing — a no-op when
   * the invariant already holds (the parse-time gate uses the SAME
   * reconcile function on the document side).
   */
  private ensureShapeNodes(): void {
    const candidate = cloneNodeGraphState(this.graph.state);
    reconcileGraphNodes(candidate, this.layers.state);
    if (
      JSON.stringify(candidate.nodes) === JSON.stringify(this.graph.state.nodes) &&
      JSON.stringify(candidate.links) === JSON.stringify(this.graph.state.links)
    ) {
      return; // aligned — nothing to do
    }
    this.graph.execute({ type: "SetNodes", nodes: candidate.nodes, links: candidate.links });
  }

  /**
   * The graph node bound to a layer's shape (null when none — the invariant
   * normally guarantees one after ensureShapeNodes).
   */
  shapeNodeOfLayer(layerId: string): GraphNode | null {
    return (
      this.graph.nodes.find(
        (n) => n.kind === "shape" && String(n.payload.layerId ?? "") === layerId,
      ) ?? null
    );
  }

  /** The layer id a shape node is bound to (null when unbound/unknown). */
  layerOfShapeNode(nodeId: string): string | null {
    const node = this.graph.nodes.find((n) => n.id === nodeId);
    if (!node || node.kind !== "shape") return null;
    const layerId = String(node.payload.layerId ?? "");
    return this.layers.state.nodes.some((n) => n.id === layerId) ? layerId : null;
  }

  /** Is the layer's property keyframe-animated on its item track? */
  isPropertyAnimated(layerId: string, property: string): boolean {
    const track = this.itemTrackOfLayer(layerId);
    if (!track) return false;
    return track.keyframes.some((kf) => kf.channel === property);
  }

  /**
   * The EFFECTIVE value of a shape property at the current playhead —
   * graph-driven > keyframe-animated > authored. The node template's
   * property rows read this (the board renders the same value through the
   * override contracts). Null when the layer/property is unknown.
   */
  effectiveShapeValue(layerId: string, property: string): number | null {
    const visual = this.layers.getVisual(layerId);
    if (!visual) return null;
    const o = this.animOverrides.get(visual.shapeId);
    // the LEGACY "color" spelling stays readable (the node template's header
    // chip reads the composed fill) even though the registry carries no
    // color UNIT anymore — the Color GROUP's units compose into the
    // AnimOverride.color buffer
    if (property === "color") {
      if (o?.color != null) return encodeHexColor(o.color);
      const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
      return encodeHexColor(shape?.color ?? "#000000");
    }
    const def = animatablePropertyOf(property);
    if (!def) return null;
    const animated = o ? (o as unknown as Record<string, number | undefined>)[property] : undefined;
    if (animated != null) return animated;
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    return def.readValue(visual, shape);
  }

  /**
   * Set ONE shape's fill color (the color editors' write path): a MEDIATED
   *  board SetItems carrying the coalescing token — one gesture = one undo
   *  step. A color edit on a shape whose track animates the Color GROUP's
   *  units (hue / lightness) RE-RECORDS the keyframes sitting at the
   *  playhead (autoKeyAnimatedProperties' record-on-edit — the animation is
   *  a recording: an edit at a keyframe updates it, values outside stay
   *  untouched); the GRADIENT stop edits keep their own record-on-edit arm
   *  there as well.
   */
  setShapeColorOfLayer(layerId: string, color: string, coalesceKey?: string): MediateResult {
    const hex = normalizeHexColor(color);
    if (hex == null) return { ok: false, error: `invalid color "${color}"` };
    const visual = this.layers.getVisual(layerId);
    if (!visual) return { ok: false, error: "no layer selected" };
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return { ok: false, error: "no shape for the layer" };
    if (shape.color === hex) return { ok: true };
    // fresh array + fresh object for the changed shape only — the operation
    // pipeline shallow-clones every op item into the committed state (and
    // history snapshots deep-clone), so a full-board structuredClone here
    // was pure per-pointermove overhead
    const items = this.board.state.items.map((it) =>
      it.id === shape.id ? { ...it, color: hex } : it,
    );
    const op: BoardOperation = {
      type: "SetItems",
      items,
      selectedIds: [...this.board.state.selectedIds],
    };
    // MEDIATED (executeBoardOp): a color edit on a shape whose track
    // animates hue/lightness RE-RECORDS those keyframes at the playhead
    // (autoKeyAnimatedProperties' record-on-edit — the animation is a
    // recording, edits at a keyframe update it) + the track/node
    // reconciliation rides the same transaction
    return this.executeBoardOp(op, coalesceKey);
  }

  /**
   * The single selected shape's GRADIENT (null = solid) — the color ramp's
   * data source. Null when the selection isn't exactly one shape layer.
   */
  selectedShapeGradient(layerId: string | null): ShapeGradientStop[] | null {
    if (layerId == null) return null;
    const visual = this.layers.getVisual(layerId);
    if (!visual) return null;
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return null;
    return shapeGradientOf(shape);
  }

  /** The layer id of the selection when EXACTLY ONE shape layer is
   *  selected (the gradient editor's write target), else null. */
  singleSelectedLayerId(): string | null {
    const sel = this.layers.state.selectedIds;
    if (sel.length !== 1) return null;
    const node = this.layers.state.nodes.find((n) => n.id === sel[0]);
    return node?.kind === "layer" ? node.id : null;
  }

  /** The layer that OWNS a shape (its visual's shapeId matches) — the
   *  object-properties panel addresses vector objects by SHAPE id; this
   *  resolves the layer (and through it, the item track) that animates it. */
  layerOfShape(shapeId: string): string | null {
    for (const node of this.layers.state.nodes) {
      if (node.kind !== "layer") continue;
      if (this.layers.getVisual(node.id)?.shapeId === shapeId) return node.id;
    }
    return null;
  }

  /**
   * The VALUE NODE driving the layer's shape-color socket (a graph-driven
   * color), when exactly one value node feeds it. The color editors write
   * INTO the driver — the graph output wins over the authored base, so
   * writing the base alone would never reach the rendered fill (the shape
   * would look like it "doesn't interact" with the color system). Null
   * when the color isn't driven (or is driven by something non-editable,
   * like a math node — the caller falls back to the base write).
   */
  colorValueDriverOfLayer(layerId: string): string | null {
    const node = this.shapeNodeOfLayer(layerId);
    if (!node) return null;
    const link = this.graph.state.links.find(
      (l) => l.toNodeId === node.id && l.toSocket === "color",
    );
    if (!link) return null;
    const src = this.graph.state.nodes.find((n) => n.id === link.fromNodeId);
    return src && src.kind === "value" ? src.id : null;
  }

  /**
   * Replace ONE shape's GRADIENT (the color ramp's write path — adding,
   * repositioning or removing stops, converting a solid shape to a
   * gradient, or clearing back to solid with `null`/[]). A MEDIATED board
   * SetItems with the coalescing token: one ramp gesture = one undo step,
   * and the gradient channels' ANIMATED state rides the same transaction —
   * a stop edit re-records the stop's animated "gradient.{stopId}.*"
   * channels at the playhead (autoKeyAnimatedProperties' record-on-edit,
   * the successor of the retired "color" arm).
   *
   * Stops may carry ids (passed through; ids are generated for callers that
   * omit them — the board's normalization treats them as advisory session
   * identities). Applying a gradient to a shape whose shading is ABSENT
   * makes it "linear" (an explicit "radial" is left alone); clearing does
   * not touch the shading flag.
   */
  setShapeGradientOfLayer(
    layerId: string,
    stops: ReadonlyArray<{ id?: string; position: number; color: string }> | null,
    coalesceKey?: string,
  ): MediateResult {
    const visual = this.layers.getVisual(layerId);
    if (!visual) return { ok: false, error: "no layer selected" };
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return { ok: false, error: "no shape for the layer" };
    const nextStops =
      stops == null
        ? null
        : stops.map((s) => ({
            id: s.id ?? newGradientStopId(),
            position: s.position,
            color: s.color,
          }));
    const before = shapeGradientOf(shape);
    const same =
      (before == null && (nextStops == null || nextStops.length === 0)) ||
      (before != null &&
        nextStops != null &&
        before.length === nextStops.length &&
        before.every((s, i) => s.position === nextStops[i].position && s.color === nextStops[i].color));
    // applying a gradient to an ABSENT-shading shape flips it to "linear"
    // (an explicit radial stays radial; nothing to do when clearing)
    const nextShading: ShadingType | undefined =
      nextStops != null && nextStops.length > 0 && shape.shading == null ? "linear" : shape.shading;
    if (same && nextShading === (shape.shading ?? undefined)) return { ok: true };
    // same discipline as setShapeColorOfLayer: fresh array + fresh objects
    // for the changed shape only (the pipeline clones into the commit)
    const items = this.board.state.items.map((it) =>
      it.id === shape.id
        ? {
            ...it,
            gradient: nextStops && nextStops.length > 0 ? nextStops : null,
            ...(nextShading !== shape.shading ? { shading: nextShading } : {}),
          }
        : it,
    );
    const op: BoardOperation = {
      type: "SetItems",
      items,
      selectedIds: [...this.board.state.selectedIds],
    };
    return this.executeBoardOp(op, coalesceKey);
  }

  /**
   * Write the current color into ONE gradient stop (the ACTIVE-stop path:
   * every color editor writes the current color into the active thumb
   * while a gradient shape is selected). Same direct-SetItems discipline
   * as setShapeGradientOfLayer.
   */
  setShapeGradientStopColor(
    layerId: string,
    index: number,
    color: string,
    coalesceKey?: string,
  ): MediateResult {
    const hex = normalizeHexColor(color);
    if (hex == null) return { ok: false, error: `invalid color "${color}"` };
    const visual = this.layers.getVisual(layerId);
    if (!visual) return { ok: false, error: "no layer selected" };
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return { ok: false, error: "no shape for the layer" };
    const stops = shapeGradientOf(shape);
    if (!stops) return { ok: false, error: "no gradient on the shape" };
    const i = Math.max(0, Math.min(stops.length - 1, index));
    if (stops[i].color === hex) return { ok: true };
    const nextStops = stops.map((s, si) => (si === i ? { ...s, color: hex } : { ...s }));
    return this.setShapeGradientOfLayer(layerId, nextStops, coalesceKey);
  }

  /**
   * Write a color into ONE gradient stop BY ID (the gizmo's stop-identity
   * path; the index-based setShapeGradientStopColor above stays for the
   * ramp). Same direct-SetItems discipline.
   */
  setShapeGradientStopColorById(
    layerId: string,
    stopId: string,
    color: string,
    coalesceKey?: string,
  ): MediateResult {
    const visual = this.layers.getVisual(layerId);
    if (!visual) return { ok: false, error: "no layer selected" };
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return { ok: false, error: "no shape for the layer" };
    const stops = shapeGradientOf(shape);
    if (!stops) return { ok: false, error: "no gradient on the shape" };
    const i = findGradientStopIndexById(stops, stopId);
    if (i < 0) return { ok: false, error: `no gradient stop "${stopId}"` };
    return this.setShapeGradientStopColor(layerId, i, color, coalesceKey);
  }

  /**
   * Set ONE shape's fill SHADING model (solid / linear / radial). Switching
   * to a gradient type on a shape with NO gradient seeds a default 2-stop
   * gradient (the current color -> a lightened/darkened companion, stops at
   * 0 and 1 with fresh ids). Switching to "solid" KEEPS the gradient data
   * dormant (it returns when switching back) — clearing the gradient is the
   * color system's set-solid path, not this one. Same direct-SetItems
   * discipline.
   */
  setShapeShading(layerId: string, shading: ShadingType, coalesceKey?: string): MediateResult {
    const visual = this.layers.getVisual(layerId);
    if (!visual) return { ok: false, error: "no layer selected" };
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return { ok: false, error: "no shape for the layer" };
    let seedStops: ShapeGradientStop[] | null = null;
    if (shading !== "solid" && shapeGradientOf(shape) == null) {
      const hex = normalizeHexColor(shape.color) ?? DEFAULT_SHAPE_COLOR;
      seedStops = [
        { id: newGradientStopId(), position: 0, color: hex },
        { id: newGradientStopId(), position: 1, color: gradientSeedCompanionColor(hex) },
      ];
    }
    if (shape.shading === shading && seedStops == null) return { ok: true };
    const items = this.board.state.items.map((it) =>
      it.id === shape.id
        ? { ...it, shading, ...(seedStops != null ? { gradient: seedStops } : {}) }
        : it,
    );
    const op: BoardOperation = {
      type: "SetItems",
      items,
      selectedIds: [...this.board.state.selectedIds],
    };
    // MEDIATED: the fill-mode switch rides the same transaction pipeline as
    // every other fill write (layers/board reconciliation + track/node
    // self-healing + auto-key inside ONE undo group) — a DIRECT board
    // execute left the mediated invariants stale after a mode switch
    return this.executeBoardOp(op, coalesceKey);
  }

  /** The layer's shape effective shading model (null when unresolvable). */
  shapeShadingOfLayer(layerId: string): ShadingType | null {
    const visual = this.layers.getVisual(layerId);
    if (!visual) return null;
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return null;
    return shapeShadingOf(shape);
  }

  /**
   * The selected shape's FULL gradient fill for the SWATCH CAPTURE read:
   * the effective shading model + the authored stops + the LOCAL axis
   * geometry (the gradient points' local positions — the linear axis
   * endpoints, the radial center / radius / radius-end). Null when the
   * layer has no shape or no gradient (a SOLID capture reads just the
   * shape's color through the regular color paths).
   */
  shapeGradientFillOfLayer(
    layerId: string | null,
  ): {
    shading: ShadingType;
    stops: ShapeGradientStop[];
    axis: {
      start?: { x: number; y: number };
      end?: { x: number; y: number };
      center?: { x: number; y: number };
      radius?: number;
      radiusEnd?: { x: number; y: number };
    };
  } | null {
    if (layerId == null) return null;
    const visual = this.layers.getVisual(layerId);
    if (!visual) return null;
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return null;
    const stops = shapeGradientOf(shape);
    if (!stops) return null;
    const radial = shapeShadingOf(shape) === "radial";
    const axis: {
      start?: { x: number; y: number };
      end?: { x: number; y: number };
      center?: { x: number; y: number };
      radius?: number;
      radiusEnd?: { x: number; y: number };
    } = {};
    if (radial) {
      if (shape.gradientCenter != null) axis.center = { ...shape.gradientCenter };
      if (shape.gradientRadius != null) axis.radius = shape.gradientRadius;
      if (shape.gradientRadiusEnd != null) axis.radiusEnd = { ...shape.gradientRadiusEnd };
    } else {
      if (shape.gradientStart != null) axis.start = { ...shape.gradientStart };
      if (shape.gradientEnd != null) axis.end = { ...shape.gradientEnd };
    }
    return {
      shading: shapeShadingOf(shape),
      stops: stops.map((s) => ({ ...s })),
      axis,
    };
  }

  /**
   * Apply a FULL gradient fill (the swatch APPLICATION write path): the
   * shading model + the stops + the LOCAL axis geometry — ONE transaction
   * (shading flip + stops + axis ride one undo group). Runs the fill-mode
   * switch conversion for animated tracks (set-shading's semantics).
   */
  setShapeGradientFill(
    layerId: string,
    fill: {
      shading: ShadingType;
      stops: ReadonlyArray<{ position: number; color: string }>;
      axis?: {
        start?: { x: number; y: number } | null;
        end?: { x: number; y: number } | null;
        center?: { x: number; y: number } | null;
        radius?: number | null;
        radiusEnd?: { x: number; y: number } | null;
      };
    },
    coalesceKey?: string,
  ): MediateResult {
    if (fill.stops.length < MIN_GRADIENT_STOPS) {
      return { ok: false, error: "a gradient needs at least 2 stops" };
    }
    this.engine.transactionManager.begin();
    const rShading = this.setShapeShading(layerId, fill.shading, coalesceKey);
    const rStops = this.setShapeGradientOfLayer(
      layerId,
      fill.stops.map((s) => ({ position: s.position, color: s.color })),
      coalesceKey,
    );
    const rAxis: MediateResult =
      fill.axis != null
        ? this.setShapeGradientAxis(
            layerId,
            {
              ...(fill.axis.start != null ? { start: fill.axis.start } : {}),
              ...(fill.axis.end != null ? { end: fill.axis.end } : {}),
              ...(fill.axis.center != null ? { center: fill.axis.center } : {}),
              ...(fill.axis.radius != null ? { radius: fill.axis.radius } : {}),
              ...(fill.axis.radiusEnd != null ? { radiusEnd: fill.axis.radiusEnd } : {}),
            },
            coalesceKey,
          )
        : { ok: true };
    if (!rShading.ok || !rStops.ok || !rAxis.ok) {
      this.engine.transactionManager.rollback();
      const error = !rShading.ok
        ? rShading.error
        : !rStops.ok
          ? rStops.error
          : rAxis.ok
            ? undefined
            : rAxis.error;
      return { ok: false, error: error ?? "set fill failed" };
    }
    if (fill.shading !== "solid") {
      this.convertSolidKeyframesToGradient(layerId);
    }
    this.engine.transactionManager.commit();
    return { ok: true };
  }

  /**
   * FILL-MODE SWITCH CONVERSION (solid → gradient on an ANIMATED track):
   * every keyframe time recorded while the shape was a SOLID color (its
   * hue/lightness/contrast channels carry keyframes there) is CONVERTED to
   * the gradient model — per-stop keyframes for the track's HIGHEST number
   * of gradient points, every point carrying the solid keyframe's color
   * (the original state's color is conserved: a "flat" gradient that
   * renders exactly the solid color), with the points' LOCAL positions
   * interpolated between the surrounding gradient keyframes (or the nearest
   * one — exactly the user's rule). The solid color-unit keyframes at those
   * times are REPLACED by the synthesized per-stop ones (converted), one
   * timeline op batch; runs inside the caller's transaction.
   *
   * The reverse (gradient → solid) keeps the per-stop channels DORMANT (the
   * authored shading paints the solid fill; the gradient returns when the
   * mode flips back), and any surviving solid color-unit keyframes resume
   * driving the fill.
   */
  convertSolidKeyframesToGradient(layerId: string): void {
    const track = this.itemTrackOfLayer(layerId);
    if (!track || track.locked) return;
    const visual = this.layers.getVisual(layerId);
    const shape = visual ? this.board.state.items.find((it) => it.id === visual.shapeId) : null;
    const stops = shape ? shapeGradientOf(shape) : null;
    if (!shape || !stops) return;

    // the solid color-unit channels (the Color GROUP's hue/lightness/
    // contrast — alpha rides the layer visual, not the shape)
    const colorKfs = track.keyframes.filter(
      (kf) => kf.channel === "hue" || kf.channel === "lightness" || kf.channel === "contrast",
    );
    if (colorKfs.length === 0) return;

    // times carrying solid color-unit keyframes vs. times carrying gradient
    // channels (rounded to ms for stable set membership)
    const key = (t: number): number => Math.round(t * 1000);
    const solidTimes = new Map<number, number>(); // rounded time → raw time
    for (const kf of colorKfs) solidTimes.set(key(kf.time), kf.time);
    const gradientTimes = new Set<number>();
    const stopIdsAtTime = new Map<number, Set<string>>();
    for (const kf of track.keyframes) {
      const g = kf.channel != null ? parseGradientChannel(kf.channel) : null;
      if (g == null) continue;
      gradientTimes.add(key(kf.time));
      const set = stopIdsAtTime.get(key(kf.time)) ?? new Set<string>();
      set.add(g.stopId);
      stopIdsAtTime.set(key(kf.time), set);
    }

    // the target point count: the HIGHEST number of gradient points among
    // the keyframes in the track (the authored gradient's stop count and
    // the per-time stop-id sets), minimum the 2 anchors
    let pointCount = Math.max(2, stops.length);
    for (const set of stopIdsAtTime.values()) pointCount = Math.max(pointCount, set.size);
    // the point identities: the authored gradient's keys, index-aligned;
    // synthesized extras use the index-derived "gs{i}" keys
    const pointKeys: string[] = stops.map((s, i) => gradientStopKeyOf(s, i));
    while (pointKeys.length < pointCount) pointKeys.push(`gs${pointKeys.length}`);

    // the position lookup per point: interpolate between the surrounding
    // gradient keyframes' position.x/.y values (or the nearest single one),
    // falling back to the authored derived local
    const axis = gradientAxisOf(shape);
    const authoredLocal = (i: number): { x: number; y: number } =>
      gradientStopLocalPositionAt(axis, stops[Math.min(i, stops.length - 1)].position);
    const interpolatedLocal = (stopKey: string, i: number, t: number): { x: number; y: number } => {
      for (const prop of ["position.x", "position.y"] as const) {
        const kfs = track.keyframes.filter(
          (kf) => kf.channel === `gradient.${stopKey}.${prop}`,
        );
        if (kfs.length === 0) continue;
        const value = evalKeyframesAt({ keyframes: kfs }, t);
        const local = authoredLocal(i);
        return prop === "position.x" ? { x: value, y: local.y } : { x: local.x, y: value };
      }
      return authoredLocal(i);
    };

    const authoredHsl = rgbToHsl(hexToRgb(shape.color));
    for (const [, t] of solidTimes) {
      if (gradientTimes.has(key(t))) continue; // already gradient-recorded
      // the solid keyframe's color at t: the animated hue/lightness (the
      // value the playhead shows at that keyframe — the recorded solid
      // color), falling back to the authored fill
      const hueKfs = track.keyframes.filter((kf) => kf.channel === "hue");
      const lightKfs = track.keyframes.filter((kf) => kf.channel === "lightness");
      const h = hueKfs.length > 0 ? evalKeyframesAt({ keyframes: hueKfs }, t) : authoredHsl.h;
      const l =
        lightKfs.length > 0 ? evalKeyframesAt({ keyframes: lightKfs }, t) / 100 : authoredHsl.l;

      // REMOVE the solid color-unit keyframes at this time (converted) and
      // ADD the per-stop keyframes (the flat gradient — the recorded solid
      // color carries every point: the same hue/lightness pair + a neutral
      // contrast reproduces it exactly, and a "flat" gradient renders
      // exactly the solid color)
      const removeIds = colorKfs
        .filter((kf) => Math.abs(kf.time - t) <= 0.001)
        .map((kf) => kf.id);
      if (removeIds.length > 0) {
        this.timeline.execute({ type: "RemoveKeyframes", trackId: track.id, keyframeIds: removeIds });
      }
      for (let i = 0; i < pointKeys.length; i++) {
        const stopKey = pointKeys[i];
        const local = interpolatedLocal(stopKey, i, t);
        const add: Array<{ channel: string; value: number }> = [
          { channel: `gradient.${stopKey}.position.x`, value: local.x },
          { channel: `gradient.${stopKey}.position.y`, value: local.y },
          { channel: `gradient.${stopKey}.hue`, value: h },
          { channel: `gradient.${stopKey}.lightness`, value: l * 100 },
          { channel: `gradient.${stopKey}.contrast`, value: 50 },
          { channel: `gradient.${stopKey}.alpha`, value: 1 },
        ];
        for (const { channel, value } of add) {
          if (track.keyframes.some((kf) => kf.channel === channel && Math.abs(kf.time - t) <= 0.001)) {
            continue; // a synthesized slot already carries a keyframe here
          }
          this.timeline.execute({
            type: "AddKeyframe",
            trackId: track.id,
            keyframe: {
              id: this.timeline.nextKeyframeId(),
              time: t,
              value,
              transition: "linear",
              channel,
            },
          });
        }
      }
    }
  }

  /**
   * Patch ONE shape's gradient geometry (the board gizmo's axis write
   * path): the linear axis start/end, the radial center, the radial radius
   * and/or the radial RADIUS-END handle (the free Illustrator/Inkscape-style
   * point — unclamped local normalized coords; the radius is the derived
   * distance when only the end moves). The linear points are clamped to
   * [0,1] in LOCAL normalized coords; the radius-end stays FREE (the board
   * gizmo itself commits unclamped through SetItems).
   * No-op when nothing changes. Same direct-SetItems discipline.
   */
  setShapeGradientAxis(
    layerId: string,
    patch: {
      start?: { x: number; y: number };
      end?: { x: number; y: number };
      center?: { x: number; y: number };
      radius?: number;
      radiusEnd?: { x: number; y: number };
    },
    coalesceKey?: string,
  ): MediateResult {
    const visual = this.layers.getVisual(layerId);
    if (!visual) return { ok: false, error: "no layer selected" };
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return { ok: false, error: "no shape for the layer" };
    const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
    const next: ShapeItem = { ...shape };
    let changed = false;
    if (patch.start != null) {
      const p = { x: clamp01(patch.start.x), y: clamp01(patch.start.y) };
      if (!sameGradientPoint(shape.gradientStart ?? DEFAULT_GRADIENT_AXIS_START, p)) {
        next.gradientStart = p;
        changed = true;
      }
    }
    if (patch.end != null) {
      const p = { x: clamp01(patch.end.x), y: clamp01(patch.end.y) };
      if (!sameGradientPoint(shape.gradientEnd ?? DEFAULT_GRADIENT_AXIS_END, p)) {
        next.gradientEnd = p;
        changed = true;
      }
    }
    if (patch.center != null) {
      const p = { x: clamp01(patch.center.x), y: clamp01(patch.center.y) };
      if (!sameGradientPoint(shape.gradientCenter ?? DEFAULT_GRADIENT_CENTER, p)) {
        next.gradientCenter = p;
        changed = true;
      }
    }
    if (patch.radius != null) {
      const r = clamp01(patch.radius);
      if ((shape.gradientRadius ?? DEFAULT_GRADIENT_RADIUS) !== r) {
        next.gradientRadius = r;
        changed = true;
      }
    }
    if (patch.radiusEnd != null) {
      // the FREE radius-end handle — unclamped local coords; the derived
      // radius follows the distance when the caller passes only the end
      const p = { x: patch.radiusEnd.x, y: patch.radiusEnd.y };
      if (shape.gradientRadiusEnd == null || !sameGradientPoint(shape.gradientRadiusEnd, p)) {
        next.gradientRadiusEnd = p;
        changed = true;
      }
      if (patch.radius == null) {
        const c = next.gradientCenter ?? shape.gradientCenter ?? DEFAULT_GRADIENT_CENTER;
        const dx = (p.x - c.x) * (shape.width || 1);
        const dy = (p.y - c.y) * (shape.height || 1);
        const diag = Math.hypot(Math.abs(shape.width), Math.abs(shape.height)) || 1;
        const r = clamp01(Math.hypot(dx, dy) / diag);
        if ((shape.gradientRadius ?? DEFAULT_GRADIENT_RADIUS) !== r) {
          next.gradientRadius = r;
          changed = true;
        }
      }
    }
    if (!changed) return { ok: true };
    const items = this.board.state.items.map((it) => (it.id === shape.id ? next : it));
    const op: BoardOperation = {
      type: "SetItems",
      items,
      selectedIds: [...this.board.state.selectedIds],
    };
    const r = this.board.execute(op, { coalesceKey });
    return r.ok ? { ok: true } : { ok: false, error: boardErrorToString(r.error) };
  }

  /**
   * Insert ONE gradient stop at `position` (clamped 0..1), keeping the
   * stops sorted — interior inserts never disturb the neighbors. The color
   * defaults to the gradient's interpolated color at that position (else
   * the shape's solid color). Refuses when there is no gradient or the
   * stop cap is reached. Same direct-SetItems discipline.
   */
  addShapeGradientStop(
    layerId: string,
    position: number,
    color?: string,
    coalesceKey?: string,
  ): MediateResult {
    const visual = this.layers.getVisual(layerId);
    if (!visual) return { ok: false, error: "no layer selected" };
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return { ok: false, error: "no shape for the layer" };
    const stops = shapeGradientOf(shape);
    if (!stops) return { ok: false, error: "no gradient on the shape" };
    if (stops.length >= MAX_GRADIENT_STOPS) {
      return { ok: false, error: `a gradient is limited to ${MAX_GRADIENT_STOPS} stops` };
    }
    const pos = Math.max(0, Math.min(1, position));
    let hex: string | null;
    if (color != null) {
      hex = normalizeHexColor(color);
      if (hex == null) return { ok: false, error: `invalid color "${color}"` };
    } else {
      hex = gradientColorAt(stops, pos) ?? normalizeHexColor(shape.color);
    }
    if (hex == null) return { ok: false, error: "no color for the new stop" };
    const nextStops = [
      ...stops.map((s) => ({ ...s })),
      { id: newGradientStopId(), position: pos, color: hex },
    ];
    nextStops.sort((a, b) => a.position - b.position);
    return this.setShapeGradientOfLayer(layerId, nextStops, coalesceKey);
  }

  /**
   * Remove ONE gradient stop by id. Refuses when only 2 stops remain (a
   * gradient needs both anchors) or the id does not resolve. Same
   * direct-SetItems discipline.
   */
  removeShapeGradientStop(layerId: string, stopId: string, coalesceKey?: string): MediateResult {
    const visual = this.layers.getVisual(layerId);
    if (!visual) return { ok: false, error: "no layer selected" };
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return { ok: false, error: "no shape for the layer" };
    const stops = shapeGradientOf(shape);
    if (!stops) return { ok: false, error: "no gradient on the shape" };
    if (stops.length <= MIN_GRADIENT_STOPS) {
      return { ok: false, error: "a gradient needs at least 2 stops" };
    }
    const i = findGradientStopIndexById(stops, stopId);
    if (i < 0) return { ok: false, error: `no gradient stop "${stopId}"` };
    const nextStops = stops.filter((_, si) => si !== i).map((s) => ({ ...s }));
    return this.setShapeGradientOfLayer(layerId, nextStops, coalesceKey);
  }

  /**
   * Move ONE gradient stop by id to `position` (clamped 0..1; the boundary
   * stops pin to exactly 0/1 — interior stops move freely along the axis).
   * Keeps the array sorted. Same direct-SetItems discipline.
   */
  moveShapeGradientStop(
    layerId: string,
    stopId: string,
    position: number,
    coalesceKey?: string,
  ): MediateResult {
    const visual = this.layers.getVisual(layerId);
    if (!visual) return { ok: false, error: "no layer selected" };
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return { ok: false, error: "no shape for the layer" };
    const stops = shapeGradientOf(shape);
    if (!stops) return { ok: false, error: "no gradient on the shape" };
    const i = findGradientStopIndexById(stops, stopId);
    if (i < 0) return { ok: false, error: `no gradient stop "${stopId}"` };
    let pos = Math.max(0, Math.min(1, position));
    if (i === 0) pos = 0;
    else if (i === stops.length - 1) pos = 1;
    if (stops[i].position === pos) return { ok: true };
    const nextStops = stops.map((s, si) => (si === i ? { ...s, position: pos } : { ...s }));
    nextStops.sort((a, b) => a.position - b.position);
    return this.setShapeGradientOfLayer(layerId, nextStops, coalesceKey);
  }

  /**
   * Write ONE gradient POINT's LOCAL position (the Local Position group's
   * x/y write path — the object-properties dock's gradient section). The
   * boundary points ARE the gradient line's start/end (linear) or the
   * center/radius-end (radial): writing them moves the corresponding AXIS
   * endpoint (the whole line follows — the Illustrator/Inkscape
   * "moving the start/end of the line moves the start/end points" rule);
   * interior points slide ALONG the line (the target local position is
   * projected onto the axis — the gizmo's own constraint). ONE undoable op.
   */
  setShapeGradientStopLocal(
    layerId: string,
    stopId: string,
    patch: { x?: number; y?: number },
    coalesceKey?: string,
  ): MediateResult {
    const visual = this.layers.getVisual(layerId);
    if (!visual) return { ok: false, error: "no layer selected" };
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    if (!shape) return { ok: false, error: "no shape for the layer" };
    const stops = shapeGradientOf(shape);
    if (!stops) return { ok: false, error: "no gradient on the shape" };
    const i = findGradientStopIndexById(stops, stopId);
    if (i < 0) return { ok: false, error: `no gradient stop "${stopId}"` };
    const radial = shapeShadingOf(shape) === "radial";
    const axis = gradientAxisOf(shape);
    const local = gradientStopLocalPositionAt(axis, stops[i].position);
    const target = { x: patch.x != null ? patch.x : local.x, y: patch.y != null ? patch.y : local.y };
    const isStart = i === 0;
    const isEnd = i === stops.length - 1;
    if ((isStart && stops[i].position === 0) || (isEnd && stops[i].position === 1)) {
      // the boundary point coincides with its axis endpoint — moving it
      // moves the ENDPOINT (linear start/end; radial center for the first,
      // the FREE radius-end handle for the last, with the derived radius
      // following the distance)
      const axisPatch: Parameters<typeof this.setShapeGradientAxis>[1] = {};
      if (radial) {
        if (isStart) axisPatch.center = target;
        else {
          axisPatch.radiusEnd = target;
          const c = shape.gradientCenter ?? DEFAULT_GRADIENT_CENTER;
          const dx = (target.x - c.x) * (shape.width || 1);
          const dy = (target.y - c.y) * (shape.height || 1);
          const diag = Math.hypot(Math.abs(shape.width), Math.abs(shape.height)) || 1;
          axisPatch.radius = Math.max(0, Math.min(1, Math.hypot(dx, dy) / diag));
        }
      } else if (isStart) {
        axisPatch.start = target;
      } else {
        axisPatch.end = target;
      }
      return this.setShapeGradientAxis(layerId, axisPatch, coalesceKey);
    }
    // an interior point (or a boundary stop dragged off its pin): project
    // the target local position onto the axis — the point slides along the
    // line toward the requested place
    let t = gradientAxisParameterAt(axis, target);
    t = Math.max(0, Math.min(1, t));
    if (i === 0) t = 0;
    else if (i === stops.length - 1) t = 1;
    if (stops[i].position === t) return { ok: true };
    const nextStops = stops.map((s, si) => (si === i ? { ...s, position: t } : { ...s }));
    nextStops.sort((a, b) => a.position - b.position);
    return this.setShapeGradientOfLayer(layerId, nextStops, coalesceKey);
  }

  /**
   * The graph-evaluated OUTPUT value of one socket at the current playhead
   * ("nodeId:socketId" — null when not evaluated). Refreshed by every
   * applyAnimation; the node template reads it for live row content (value
   * sources, math results, shape outputs while scrubbing).
   */
  graphOutputValue(nodeId: string, socketId: string): number | null {
    return this.graphEvalOutputs.get(`${nodeId}:${socketId}`) ?? null;
  }

  /**
   * Evaluate the nodes graph at the current playhead: resolve every node's
   * output sockets (value nodes → payload; math nodes → op(a,b); shape
   * nodes → their effective property values — connected input when driven,
   * else the keyframe/authored base — so KEYFRAMED values flow from the
   * track editor INTO the graph) and merge the DRIVEN shape inputs into the
   * override map. Graph links OVERRIDE keyframes (like Blender drivers);
   * keyframes override authored values. Acyclicity is a domain invariant
   * (the foundation validates it); the resolver keeps a defensive guard.
   */
  private evaluateGraphInto(overrides: Map<string, AnimOverride>): void {
    this.graphEvalOutputs.clear();
    const state = this.graph.state;
    if (state.nodes.length === 0 || state.links.length === 0) return;

    const nodeById = new Map(state.nodes.map((n) => [n.id, n]));
    const linkByInput = new Map<string, GraphLink>();
    for (const link of state.links) {
      linkByInput.set(`${link.toNodeId}:${link.toSocket}`, link);
    }

    /** The PRE-GRAPH effective value of a shape property: the keyframe
     *  override when animated, else the authored value (registry-driven). */
    const baseValue = (layerId: string, property: string): number | null => {
      const visual = this.layers.getVisual(layerId);
      if (!visual) return null;
      const def = animatablePropertyOf(property);
      if (!def) return null;
      const o = overrides.get(visual.shapeId);
      const animated = o ? (o as unknown as Record<string, number | undefined>)[property] : undefined;
      if (animated != null) return animated;
      const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
      return def.readValue(visual, shape);
    };

    const outCache = new Map<string, number>();
    const resolving = new Set<string>();

    const inputValue = (nodeId: string, socketId: string): number | null => {
      const link = linkByInput.get(`${nodeId}:${socketId}`);
      return link ? outputValue(link.fromNodeId, link.fromSocket) : null;
    };

    const outputValue = (nodeId: string, socketId: string): number | null => {
      const key = `${nodeId}:${socketId}`;
      if (outCache.has(key)) return outCache.get(key) ?? null;
      if (resolving.has(key)) return null; // defensive: validation rejects cycles
      const node = nodeById.get(nodeId);
      if (!node) return null;
      resolving.add(key);
      try {
        let value: number | null = null;
        if (node.kind === "value") {
          const v = Number(node.payload.value);
          value = Number.isFinite(v) ? v : 0;
        } else if (node.kind === "math") {
          const op: MathOp = isMathOp(String(node.payload.op)) ? (node.payload.op as MathOp) : "add";
          // unconnected inputs fall back to the op's IDENTITY (multiply → 1,
          // the rest → 0) so a half-wired processor still computes something
          const fallback = op === "multiply" ? 1 : 0;
          const a = inputValue(nodeId, "a") ?? fallback;
          const b = inputValue(nodeId, "b") ?? fallback;
          value = applyMathOp(op, a, b);
        } else if (node.kind === "shape") {
          // effective = the connected source when driven, else the
          // keyframe/authored base (animated values flow INTO the graph)
          const driven = inputValue(nodeId, socketId);
          value = driven ?? baseValue(String(node.payload.layerId ?? ""), socketId);
        }
        if (value == null || !Number.isFinite(value)) return null;
        outCache.set(key, value);
        return value;
      } finally {
        resolving.delete(key);
      }
    };

    // resolve every output socket (memoized) for the template's live rows
    for (const node of state.nodes) {
      for (const sock of node.outputs) {
        const v = outputValue(node.id, sock.id);
        if (v != null) this.graphEvalOutputs.set(`${node.id}:${sock.id}`, v);
      }
    }

    // merge DRIVEN shape inputs onto the overrides (graph wins over
    // keyframes — after the base reads above, so no feedback)
    for (const link of state.links) {
      const to = nodeById.get(link.toNodeId);
      if (!to || to.kind !== "shape") continue;
      const def = animatablePropertyOf(link.toSocket);
      if (!def) continue;
      const value = outCache.get(`${link.fromNodeId}:${link.fromSocket}`);
      if (value == null) continue;
      const layerId = String(to.payload.layerId ?? "");
      const visual = this.layers.getVisual(layerId);
      if (!visual) continue;
      const override = overrides.get(visual.shapeId) ?? {};
      def.applyOverride(override, value);
      overrides.set(visual.shapeId, override);
    }
  }

  /** Recompute the animation overrides at the current playhead. The
   *  ANIMATION IS A RECORDING (the house passive-animation model): while
   *  the timeline is NOT playing, keyframes drive NOTHING — the authored
   *  values are the live ones (the props docks, the board and the 3D
   *  viewport read and edit them freely; edits re-record the keyframe
   *  sitting at the playhead through the auto-key paths). Only while
   *  PLAYING do the keyframes interpolate into the view-level overrides
   *  (below). The NODES GRAPH always evaluates — a driver link is a LIVE
   *  system, not a recording (Blender-driver semantics: links DRIVING a
   *  shape property win over everything).
   *
   *  When playing, every item track's keyframes are grouped by CHANNEL and
   *  each channel interpolates through the ANIMATABLE_PROPERTIES registry
   *  (registry-driven: future props apply themselves), applied in the
   *  CANONICAL channel order (the Color GROUP's units first, then
   *  transforms) with the override's color SEEDED from the authored fill
   *  when any color-unit channel animates (the sub-channels compose on the
   *  seeded color). GRADIENT channels ("gradient.{stopId}.{prop}")
   *  interpolate as plain numbers into the override's per-stop `gradient`
   *  record — AFTER the shape channels, grouped by stop id in first-seen
   *  order, units in the GRADIENT_STOP_PROPS order. AUDIO objects animate
   *  the same way. SCENE OBJECTS follow — their own tracks' channels
   *  interpolate through the SCENE3D registry into the scene3d override map
   *  (the viewport merges it at render time). The NODES GRAPH is evaluated
   *  LAST: links DRIVING a shape property override its keyframes. */
  private applyAnimation(): void {
    const time = this.timeline.state.playhead;
    // SCRUB-AWARE EVALUATION: the keyframes interpolate at the playhead
    // whenever it MOVES — playing OR scrubbed/paused (every animation
    // system's scrub contract: dragging the current time shows the
    // transitioned values in the board / 3D viewport / props docks). The
    // record-on-edit discipline keeps authored edits in sync at the
    // playhead: edits re-record the keyframe there (autoKeyAnimatedProperties),
    // so the evaluation echoes the just-written values instead of fighting
    // them.
    const layers = this.layers.state.nodes.filter((n) => n.kind === "layer");
    this.animOverrides.clear();
    for (const node of layers) {
      const visual = this.layers.getVisual(node.id);
      if (!visual) continue;
      // OWNER-KEYED binding: the layer's own track (never a positional
      // neighbor's — adding/removing layers must not reassign animations)
      const track = this.itemTrackOfLayer(node.id);
      if (track == null || track.keyframes.length === 0) continue;
      // group keyframes by channel (each channel = one animated property).
      // GRADIENT stop ids in FIRST-SEEN order (the insertion order of the
      // unsorted channel map) — the canonical sort keys below use it.
      const byChannel = groupKeyframesByChannel(track.keyframes);
      const stopOrder: string[] = [];
      for (const channel of byChannel.keys()) {
        const g = parseGradientChannel(channel);
        if (g != null && !stopOrder.includes(g.stopId)) stopOrder.push(g.stopId);
      }
      // apply in the CANONICAL order: the registry's shape channels first
      // (color units first so hue/lightness/contrast compose on the seeded
      // color), then the gradient channels (grouped by stop, units in the
      // GRADIENT_STOP_PROPS order), unknown channels last (stable — the
      // insertion order survives)
      const sortKey = (channel: string): number => {
        const i = ANIM_CHANNEL_ORDER.indexOf(channel);
        if (i >= 0) return i;
        const g = parseGradientChannel(channel);
        if (g != null) {
          const si = stopOrder.indexOf(g.stopId);
          const pi = GRADIENT_STOP_PROPS.indexOf(g.prop);
          return ANIM_CHANNEL_ORDER.length + si * GRADIENT_STOP_PROPS.length + pi;
        }
        return ANIM_CHANNEL_ORDER.length + stopOrder.length * GRADIENT_STOP_PROPS.length;
      };
      const groups = [...byChannel].sort((a, b) => sortKey(a[0]) - sortKey(b[0]));
      const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
      // SEED the composed color when any color-unit channel animates — the
      // hue/lightness/contrast appliers read `override.color`
      if (groups.some(([ch]) => ch === "hue" || ch === "lightness" || ch === "contrast")) {
        const override = this.animOverrides.get(visual.shapeId) ?? {};
        override.color = override.color ?? shape?.color ?? "#000000";
        this.animOverrides.set(visual.shapeId, override);
      }
      for (const [channel, kfs] of groups) {
        const override = this.animOverrides.get(visual.shapeId) ?? {};
        // GRADIENT channels: plain-number interpolation into the per-stop
        // override record (the composition onto the authored stops happens
        // in shapeGradientAnimOverrideOf / composeGradientStop)
        const grad = parseGradientChannel(channel);
        if (grad != null) {
          const value = evalKeyframesAt({ keyframes: kfs }, time);
          const stops = override.gradient ?? {};
          const stop = stops[grad.stopId] ?? {};
          applyGradientStopOverride(stop, grad.prop, value);
          stops[grad.stopId] = stop;
          override.gradient = stops;
          this.animOverrides.set(visual.shapeId, override);
          continue;
        }
        const def = animatablePropertyOf(channel);
        if (!def) continue;
        const value = evalKeyframesAt({ keyframes: kfs }, time);
        def.applyOverride(override, value);
        this.animOverrides.set(visual.shapeId, override);
      }
    }
    // audio objects: the same scrub-aware evaluation (their channels'
    // interpolated values ride the audioAnimOverrides map — the badge /
    // playback read the effective values)
    this.audioAnimOverrides.clear();
    for (const obj of this.audio.objects) {
      const track = this.timeline.state.tracks.find((t) => t.id === obj.trackId);
      if (!track || track.keyframes.length === 0) continue;
      for (const [channel, kfs] of groupKeyframesByChannel(track.keyframes)) {
        const def = audioAnimatablePropertyOf(channel);
        if (!def) continue;
        const value = evalKeyframesAt({ keyframes: kfs }, time);
        const override = this.audioAnimOverrides.get(obj.id) ?? {};
        def.applyOverride(override, value);
        this.audioAnimOverrides.set(obj.id, override);
      }
    }
    // scene objects: their own tracks' channels (position/rotation/scale
    // axes, focal, fisheye) interpolate through the SCENE3D registry into
    // the per-object override map — the viewport merges the present axes
    // onto the authored transform at render time (scrub-aware: moving the
    // playhead transitions the 3D viewport too)
    this.scene3dAnimOverrides.clear();
    for (const track of this.scene3dTracks()) {
      if (track.keyframes.length === 0) continue;
      const objectId = GraphicsDocumentEngine.scene3dIdOfOwner(track.owner ?? "");
      if (objectId == null) continue;
      if (!this.world3d.state.objects.some((o) => o.id === objectId)) continue;
      for (const [channel, kfs] of groupKeyframesByChannel(track.keyframes)) {
        const def = scene3dAnimChannelOf(channel);
        if (!def) continue;
        const value = evalKeyframesAt({ keyframes: kfs }, time);
        const override = this.scene3dAnimOverrides.get(objectId) ?? {};
        def.applyOverride(override, value);
        this.scene3dAnimOverrides.set(objectId, override);
      }
    }
    // the nodes graph evaluates LAST (ALWAYS — live drivers, not a
    // recording): links DRIVING a shape property override its keyframes
    // (the board renders the merged result)
    this.evaluateGraphInto(this.animOverrides);
    for (const cb of [...this.animListeners]) cb();
    for (const cb of [...this.scene3dAnimListeners]) cb();
  }

  /** The scene3d anim override of one object (null when nothing animates). */
  scene3dAnimOverrideOf(objectId: string): Scene3dAnimOverride | null {
    return this.scene3dAnimOverrides.get(objectId) ?? null;
  }

  /** The composed SHAPE anim override at the current playhead (keyframes
   *  interpolated — playing OR scrubbed — + graph drivers merged; exactly
   *  what the board renders), or null when nothing drives the shape.
   *  Includes the per-stop `gradient` unit records (the
   *  "gradient.{stopId}.{prop}" channels' interpolated values). */
  shapeAnimOverrideOf(shapeId: string): AnimOverride | null {
    return this.animOverrides.get(shapeId) ?? null;
  }

  /** Compose ONE gradient stop's animated units onto its authored record
   *  (the same composition the main Color GROUP's units apply — hue /
   *  lightness / contrast write onto the stop color, the LOCAL POSITION
   *  group's x/y override the point's derived local position and the
   *  painter's 0..1 axis parameter is re-derived by projecting onto the
   *  gradient axis, alpha stays a separate 0–1 value; null alpha = the
   *  authored opaque stop). Shared by {@link shapeGradientAnimOverrideOf}
   *  and the gradient re-record reads. */
  private composeGradientStop(
    shape: ShapeItem | undefined,
    stop: ShapeGradientStop,
    index: number,
    o?: GradientStopOverride,
  ): { id: string; position: number; color: string; alpha: number | null; localX: number; localY: number } {
    const id = gradientStopKeyOf(stop, index);
    let t = stop.position;
    let color = stop.color;
    let alpha: number | null = null;
    let local: { x: number; y: number } | null = null;
    if (o != null) {
      // the LOCAL POSITION group: animated x/y override the point's
      // derived local position; t (the painter/ramp axis parameter) follows
      // by projecting back onto the gradient axis — the inverse of the
      // board gizmo's placement. The LEGACY scalar position (old documents)
      // overrides t directly.
      if (o.positionX != null || o.positionY != null || o.position != null) {
        const axis = shape != null ? gradientAxisOf(shape) : null;
        if (axis != null) {
          local = gradientStopLocalPositionAt(axis, o.position != null ? o.position : t);
          if (o.positionX != null) local.x = o.positionX;
          if (o.positionY != null) local.y = o.positionY;
          t = Math.max(0, Math.min(1, gradientAxisParameterAt(axis, local)));
        } else if (o.position != null) {
          t = Math.max(0, Math.min(1, o.position));
        }
      }
      // hue → lightness → contrast, in the canonical unit order — each
      // composes onto the stop color the previous one produced
      if (o.hue != null) {
        const hsl = rgbToHsl(hexToRgb(color));
        color = hslToHex({ ...hsl, h: o.hue });
      }
      if (o.lightness != null) {
        const hsl = rgbToHsl(hexToRgb(color));
        color = hslToHex({ ...hsl, l: Math.max(0, Math.min(1, o.lightness / 100)) });
      }
      if (o.contrast != null) {
        const hsl = rgbToHsl(hexToRgb(color));
        const c = (o.contrast - 50) / 50; // −1..1 around neutral
        const l = c > 0 ? hsl.l + c * (1 - hsl.l) : hsl.l * (1 + c);
        color = hslToHex({ ...hsl, l: Math.max(0, Math.min(1, l)) });
      }
      if (o.alpha != null) alpha = Math.max(0, Math.min(1, o.alpha));
    }
    if (local == null && shape != null) {
      local = gradientStopLocalPositionAt(gradientAxisOf(shape), t);
    }
    return {
      id,
      position: t,
      color,
      alpha,
      localX: local?.x ?? t,
      localY: local?.y ?? 0.5,
    };
  }

  /** The composed ANIMATED gradient of a shape at the current playhead:
   *  the AUTHORED stops with each stop's animated units applied (the LOCAL
   *  POSITION group's x/y override the point's local place — the painter's
   *  0..1 axis parameter is re-derived by projection; hue/lightness/
   *  contrast compose onto the stop color, alpha rides along as a separate
   *  0–1 value), sorted by position. Null when the shape has no gradient or
   *  nothing animates it — the board paints the authored stops and the
   *  props dock shows the authored values. */
  shapeGradientAnimOverrideOf(
    shapeId: string,
  ): Array<{ id: string; position: number; color: string; alpha: number | null }> | null {
    const shape = this.board.state.items.find((it) => it.id === shapeId);
    const stops = shape ? shapeGradientOf(shape) : null;
    if (!stops) return null;
    const override = this.animOverrides.get(shapeId)?.gradient;
    if (override == null) return null;
    const composed = stops.map((stop, index) =>
      this.composeGradientStop(shape, stop, index, override[gradientStopKeyOf(stop, index)]),
    );
    composed.sort((a, b) => a.position - b.position);
    return composed.map(({ id, position, color, alpha }) => ({ id, position, color, alpha }));
  }

  /** The gradient POINTS' LOCAL positions of a layer's shape — one
   *  { x, y } per stop in the shape's local normalized space (exactly where
   *  the board's gradient gizmo renders each point), with the CURRENT
   *  animated overrides composed (the playhead's view). Null when the
   *  shape has no gradient. This is the Local Position group's read model
   *  for the object-properties dock and the gradient re-records. */
  shapeGradientPointLocalsOf(
    layerId: string,
  ): Array<{ id: string; x: number; y: number; position: number }> | null {
    const visual = this.layers.getVisual(layerId);
    if (!visual) return null;
    const shape = this.board.state.items.find((it) => it.id === visual.shapeId);
    const stops = shape ? shapeGradientOf(shape) : null;
    if (!shape || !stops) return null;
    const override = this.animOverrides.get(visual.shapeId)?.gradient;
    return stops.map((stop, index) => {
      const composed = this.composeGradientStop(shape, stop, index, override?.[gradientStopKeyOf(stop, index)]);
      return { id: composed.id, x: composed.localX, y: composed.localY, position: composed.position };
    });
  }

  /** Notified whenever the scene3d anim overrides were re-evaluated
   *  (playhead moves, keyframe edits, undo/redo). */
  onScene3dAnimChange(cb: () => void): () => void {
    this.scene3dAnimListeners.add(cb);
    return () => {
      this.scene3dAnimListeners.delete(cb);
    };
  }

  // ─── colors (palettes/swatches; the picker TAB bindings mediated with
  //     the docking layout: a palette IS its tab — no tab, no palette) ───

  /**
   * Reconcile the palette ↔ color-picker-panel bindings: palettes whose
   * panel died are unbound; unbound palettes pair with unbound
   * color-picker panels POSITIONALLY (first palette ⇄ first panel); a
   * palette still unbound after pairing is REMOVED (its tab is gone — the
   * picker no longer exists); a color-picker panel still unbound gains a
   * NEW palette (panel-first creation, e.g. the dev panel's "+ Color
   * Picker"). Runs inside the deferred sync — a no-op when the bindings
   * already hold (the common case). SELF-HEAL DISCIPLINE: the healing ops
   * are SILENT (no history) outside a user transaction — appending there
   * would truncate the redo stack right after an undo; inside a mediated
   * user transaction they record with the group (single-undo intact).
   */
  private ensurePickerBindings(): void {
    // SELF-HEAL: every write below is silent when running OUTSIDE a user
    // transaction — the reconciliation re-pairs palettes with panels after
    // undo/redo/layout changes and must not append history (an append
    // truncates the redo stack right after an undo)
    const selfHeal = { silent: !this.engine.transactionManager.inTransaction() };
    // every color-picker panel in the layout (top-down document order)
    const panels: string[] = [];
    const walk = (node: DockNode): void => {
      if (node.type === "panel") {
        if (node.contentType === "color-picker") panels.push(node.id);
        return;
      }
      if (node.type === "embed") return;
      for (const child of node.children) walk(child);
    };
    walk(this.domain.dockingLayout.root as DockNode);
    const panelSet = new Set(panels);

    // unbind dead refs
    for (const palette of this.colors.state.palettes) {
      if (palette.panelId != null && !panelSet.has(palette.panelId)) {
        this.colors.execute({ type: "BindPalette", id: palette.id, panelId: null }, selfHeal);
      }
    }

    // pair unbound palettes with unbound panels: exact NAME matches first
    // (a palette keeps ITS tab even when orders drift — the default
    // document's palettes are named after their tabs), then positionally
    const bound = new Set(
      this.colors.state.palettes.map((p) => p.panelId).filter((id): id is string => id != null),
    );
    const panelLabel = (id: string): string => {
      const hit = find(this.domain.dockingLayout.root as DockNode, id);
      return hit && hit.node.type === "panel" ? hit.node.label : "";
    };
    const freePalettes = this.colors.state.palettes.filter((p) => p.panelId == null);
    const unclaimed = panels.filter((id) => !bound.has(id));
    const paired: string[] = [];
    // pass 1 — name matches claim their panel
    for (const palette of freePalettes) {
      const match = unclaimed.find((id) => !paired.includes(id) && panelLabel(id) === palette.name);
      if (match != null) {
        this.colors.execute({ type: "BindPalette", id: palette.id, panelId: match }, selfHeal);
        paired.push(match);
      }
    }
    // pass 2 — whatever remains pairs positionally (document order)
    const rest = unclaimed.filter((id) => !paired.includes(id));
    const remaining = freePalettes.filter((p) => p.panelId == null);
    const pairs = Math.min(rest.length, remaining.length);
    for (let i = 0; i < pairs; i++) {
      this.colors.execute({ type: "BindPalette", id: remaining[i].id, panelId: rest[i] }, selfHeal);
    }

    // remove palettes still unbound (their tab is gone)
    for (const palette of this.colors.state.palettes) {
      if (palette.panelId == null) {
        this.colors.execute({ type: "RemovePalette", id: palette.id }, selfHeal);
      }
    }

    // panels still unbound gain a fresh palette (named "Picker N")
    const boundNow = new Set(
      this.colors.state.palettes.map((p) => p.panelId).filter((id): id is string => id != null),
    );
    for (const panelId of panels) {
      if (boundNow.has(panelId)) continue;
      const count = this.colors.state.palettes.length + 1;
      const id = this.colors.nextPaletteId();
      const r = this.colors.execute(
        {
          type: "AddPalette",
          palette: { id, name: `Picker ${count}`, swatches: [], panelId },
        },
        selfHeal,
      );
      if (!r.ok) this.colors.mutate((s) => { s.nextId = Math.max(0, s.nextId - 1); });
    }
  }

  /** The palette bound to a docking panel (null when none). */
  paletteOfPanel(panelId: string): ColorPalette | null {
    return this.colors.paletteOfPanel(panelId);
  }

  // ─── audio (the second processed-object family, mediated with the
  //     timeline: the clip track places the audio in time; the object owns
  //     the media data) ────────────────────────────────────────────────────

  /**
   * Add an audio object: ONE clip track spanning [start, start+duration]
   * plus the audio object linked to it, committed as ONE transaction
   * (single undo). Returns the audio id ("" on failure).
   */
  addAudioObject(opts: {
    name: string;
    duration: number;
    peaks: number[];
    start?: number;
    volume?: number;
  }): string {
    if (!(opts.duration > 0)) return "";
    const start = Math.max(0, Math.min(opts.start ?? 0, Math.max(0, this.timeline.state.duration - opts.duration)));
    const end = start + opts.duration;
    this.engine.transactionManager.begin();
    try {
      const trackId = this.timeline.nextTrackId();
      const clipId = this.timeline.nextClipId();
      const t = this.timeline.execute({
        type: "AddTrack",
        track: {
          id: trackId,
          name: opts.name,
          type: "clip",
          owner: "Audio",
          keyframes: [],
          clips: [{ id: clipId, start, end, label: opts.name, color: "#66D9C2" }],
          visible: true,
          locked: false,
          color: null,
        },
      });
      if (!t.ok) {
        this.engine.transactionManager.rollback();
        return "";
      }
      const audioId = this.audio.nextAudioId();
      const a = this.audio.execute({
        type: "AddAudio",
        audio: {
          id: audioId,
          name: opts.name,
          duration: opts.duration,
          trackId,
          volume: Math.max(0, Math.min(100, Math.round(opts.volume ?? 100))),
          pitch: 100, // natural playback — animatable via its track's channel
          muted: false,
          peaks: [...opts.peaks],
        },
      });
      if (!a.ok) {
        this.engine.transactionManager.rollback();
        return "";
      }
      this.engine.transactionManager.commit();
      return audioId;
    } catch {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return "";
    }
  }

  /** Remove the audio object linked to a track AND its track, in ONE
   *  transaction (single undo). */
  removeAudioOfTrack(trackId: string): MediateResult {
    const audio = this.audio.audioOfTrack(trackId);
    if (!audio) return { ok: false, error: `no audio on track "${trackId}"` };
    this.engine.transactionManager.begin();
    const rTrack = this.timeline.execute({ type: "RemoveTrack", trackId });
    if (!rTrack.ok) {
      this.engine.transactionManager.rollback();
      return { ok: false, error: timelineErrorToString(rTrack.error) };
    }
    const rAudio = this.audio.execute({ type: "RemoveAudio", id: audio.id });
    if (!rAudio.ok) {
      this.engine.transactionManager.rollback();
      return { ok: false, error: rAudio.error.message };
    }
    this.engine.transactionManager.commit();
    return { ok: true };
  }

  /** The audio object linked to a timeline track (null when none). */
  audioOfTrack(trackId: string): AudioObject | null {
    return this.audio.audioOfTrack(trackId);
  }

  /** Set an audio object's volume (0–100); coalescing token supported for
   *  continuous gestures. */
  setAudioVolumeOfTrack(trackId: string, volume: number, coalesceKey?: string): MediateResult {
    const audio = this.audio.audioOfTrack(trackId);
    if (!audio) return { ok: false, error: `no audio on track "${trackId}"` };
    const r = this.audio.execute(
      { type: "PatchAudio", id: audio.id, patch: { volume: Math.max(0, Math.min(100, Math.round(volume))) } },
      { coalesceKey },
    );
    return r.ok ? { ok: true } : { ok: false, error: r.error.message };
  }

  /** Toggle an audio object's mute (the track's eye button mirrors this). */
  toggleAudioMuteOfTrack(trackId: string): MediateResult {
    const audio = this.audio.audioOfTrack(trackId);
    if (!audio) return { ok: false, error: `no audio on track "${trackId}"` };
    const r = this.audio.execute({ type: "PatchAudio", id: audio.id, patch: { muted: !audio.muted } });
    return r.ok ? { ok: true } : { ok: false, error: r.error.message };
  }

  /** Set an audio object's PITCH filter (50–200, 100 = natural); coalescing
   *  token supported for continuous gestures. */
  setAudioPitchOfTrack(trackId: string, pitch: number, coalesceKey?: string): MediateResult {
    const audio = this.audio.audioOfTrack(trackId);
    if (!audio) return { ok: false, error: `no audio on track "${trackId}"` };
    const r = this.audio.execute(
      { type: "PatchAudio", id: audio.id, patch: { pitch: Math.max(50, Math.min(200, Math.round(pitch))) } },
      { coalesceKey },
    );
    return r.ok ? { ok: true } : { ok: false, error: r.error.message };
  }

  /**
   * RECORD a keyframe for the AUDIO object on `trackId`'s `property`
   * (volume / pitch / …) at the current playhead — the audio animation
   * recording flow, mirroring addKeyframeForLayer. The object's OWN clip
   * track carries the channeled keyframes (the track is the object's
   * timeline row); a keyframe already at the playhead for the same channel
   * is RE-RECORDED (value updated). Value = the EFFECTIVE one (the animated
   * override when present, else the authored parameter). Property knowledge
   * comes from the AUDIO_ANIMATABLE_PROPERTIES registry. ONE transaction.
   */
  addKeyframeForAudio(trackId: string, property: AudioAnimProperty): MediateResult {
    const def = audioAnimatablePropertyOf(property);
    if (!def) return { ok: false, error: `unknown animatable audio property "${String(property)}"` };
    const obj = this.audio.audioOfTrack(trackId);
    if (!obj) return { ok: false, error: `no audio on track "${trackId}"` };
    const track = this.timeline.state.tracks.find((t) => t.id === trackId);
    if (!track) return { ok: false, error: "the audio's track is missing" };

    const time = this.timeline.state.playhead;
    const o = this.audioAnimOverrides.get(obj.id);
    const value = o?.[property] ?? def.readValue(obj);

    this.engine.transactionManager.begin();
    const existing = track.keyframes.find(
      (kf) => kf.channel === property && Math.abs(kf.time - time) <= 0.001,
    );
    const r = existing
      ? this.timeline.execute({
          type: "SetKeyframeValue",
          trackId,
          keyframeId: existing.id,
          value,
        })
      : this.timeline.execute({
          type: "AddKeyframe",
          trackId,
          keyframe: {
            id: this.timeline.nextKeyframeId(),
            time,
            value,
            transition: "linear",
            channel: property,
          },
        });
    if (!r.ok) {
      if (this.engine.transactionManager.inTransaction()) this.engine.transactionManager.rollback();
      return { ok: false, error: timelineErrorToString(r.error) };
    }
    this.engine.transactionManager.commit();
    this.applyAnimation();
    this.queueSync("save");
    return { ok: true };
  }

  /** The EFFECTIVE audio parameters at the current playhead (the animated
   *  override when the property carries keyframes, else the authored value)
   *  plus WHICH properties are animated — the waveform badge and future
   *  playback read this; null for an unknown id. */
  audioEffectives(audioId: string): {
    volume: number;
    pitch: number;
    muted: boolean;
    animated: ReadonlySet<string>;
  } | null {
    const obj = this.audio.objects.find((o) => o.id === audioId);
    if (!obj) return null;
    const o = this.audioAnimOverrides.get(audioId);
    return {
      volume: o?.volume ?? obj.volume,
      pitch: o?.pitch ?? obj.pitch,
      muted: obj.muted,
      animated: new Set(o ? (Object.keys(o) as AudioAnimProperty[]) : []),
    };
  }

  /** Drop audio objects whose track no longer exists (self-healing after
   *  unmediated track removals, e.g. document imports). */
  private pruneAudioObjects(): void {
    const trackIds = new Set(this.timeline.state.tracks.map((t) => t.id));
    for (const audio of this.audio.objects) {
      if (!trackIds.has(audio.trackId)) {
        this.audio.execute({ type: "RemoveAudio", id: audio.id });
      }
    }
  }

  // ─── document lifecycle ─────────────────────────────────────────────────

  /** Re-serialize the current engine states into the document text. */
  exportDocument(): string {
    // cancel any trailing debounce — the forced save below is the freshest
    this.flushDocumentSave();
    this.saveDocument(true);
    return this.currentText;
  }

  /** Replace the whole document: every engine restores its section. */
  importDocument(text: string): MediateResult {
    const parsed = parseGraphicsDocument(text);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const data = parsed.data;

    const layerError = this.layers.restore(data.layerTree, data.visuals, data.groupVisuals);
    if (layerError) return { ok: false, error: this.layers.errorToString(layerError) };

    const boardState = buildBoardStateFrom(data);
    const boardError = this.board.restore(boardState);
    if (boardError) return { ok: false, error: boardErrorToString(boardError) };

    const timelineError = this.timeline.restore(data.timeline);
    if (timelineError) return { ok: false, error: timelineErrorToString(timelineError) };
    // the imported document's WHOLE animations replace the list (the plain
    // restore above adopted the ACTIVE one; loadAnimations re-homes it +
    // every sibling animation and selects the imported active id)
    if (data.animations.length > 0) {
      this.timeline.loadAnimations(
        data.animations.map((a) => ({
          id: a.id,
          name: a.name,
          state: structuredClone(a.state),
        })),
        data.activeAnimationId,
      );
    }

    const audioError = this.audio.restore(data.audio);
    if (audioError) return { ok: false, error: `audio: ${audioError.message}` };

    const graphError = this.graph.restore(data.graph);
    if (graphError) return { ok: false, error: `graph: ${graphError.message}` };

    const colorError = this.colors.restore(data.colors);
    if (colorError) return { ok: false, error: `colors: ${colorError.message}` };

    // the 3D world, the vector-effects stacks and the TAG SPACE restore the
    // same way — a document import replaces EVERY section ("Load pasted" /
    // reset round-trip the whole document, [scene3d] + [vectorfx] + [tags]
    // included; dead entity ids are pruned by the writer, kept in memory).
    const worldError = this.world3d.restore(data.scene3d);
    if (worldError) return { ok: false, error: this.world3d.errorToString(worldError) };

    const vectorError = this.vectorFx.restore(data.vectorFx);
    if (vectorError) return { ok: false, error: this.vectorFx.errorToString(vectorError) };

    // per-object visual/authoring props restore the same way ([objprops])
    this.objProps.restore(data.objectProps);

    const tagError = this.tagging.restore(data.tags);
    if (tagError) return { ok: false, error: this.tagging.errorToString(tagError) };

    if (data.dockingText.trim().length > 0) {
      let layout: DockLayout | null = null;
      try {
        layout = parseDockTree(data.dockingText);
      } catch {
        layout = null;
      }
      if (layout) this.domain.restoreDocking(layout);
    }

    // NOTE: the parsed [anim] links are advisory — the parser's
    // reconciliation has already established the positional item-track
    // invariant the engine derives its bindings from.

    this.documentName = data.name;
    this.currentText = text;
    this.lastBoardSel = [...this.board.state.selectedIds];
    this.lastLayerSel = [...this.layers.state.selectedIds];
    this.applyAnimation();
    this.persist();
    this.engine.eventBus.publish({ type: "document.imported", payload: { name: data.name } });
    return { ok: true };
  }

  /** Reset to the default document. */
  resetDocument(): MediateResult {
    return this.importDocument(DEFAULT_GRAPHICS_DOCUMENT);
  }

  // ─── deferred sync (microtask-batched self-healing) ─────────────────────

  private queueSync(kind: "layers" | "board" | "save"): void {
    if (this.destroyed) return;
    if (kind === "layers") this.layersDirty = true;
    else if (kind === "board") this.boardDirty = true;
    if (this.syncQueued) return;
    this.syncQueued = true;
    queueMicrotask(() => {
      this.syncQueued = false;
      if (this.destroyed) return;
      const doBoard = this.boardDirty;
      const doLayers = this.layersDirty;
      this.boardDirty = false;
      this.layersDirty = false;
      // board side first, then layers, then settle; diffs are no-ops when
      // the states are consistent (the common case after undo/redo).
      if (doBoard) this.syncLayersFromBoard();
      if (doLayers) this.syncBoardFromLayers();
      this.ensureItemTracks();
      this.ensureShapeNodes();
      this.ensurePickerBindings();
      this.pruneAudioObjects();
      this.syncSelection();
      this.scheduleDocumentSave();
    });
  }

  /** Debounced save: the microtask reconcile stays immediate (self-healing
   *  must see every change) but the serialize + storage write waits for the
   *  gesture to settle — one save per burst instead of one per pointermove
   *  (the color-editor drags used to re-serialize the whole document on
   *  every move, which visibly lagged large boards). */
  private scheduleDocumentSave(): void {
    if (this.destroyed) return;
    if (this.saveTimer != null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (!this.destroyed) this.saveDocument(false);
    }, DOCUMENT_SAVE_DEBOUNCE_MS);
  }

  /** Run a pending debounced save NOW (imports / export / dispose). */
  private flushDocumentSave(): void {
    if (this.saveTimer != null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.saveDocument(false);
  }

  /**
   * Reconcile the LAYER side after a board change: shapes without layers
   * gain one at the top of the stack; layers whose shape vanished are
   * removed. No-op when the link is consistent.
   */
  private syncLayersFromBoard(): void {
    const shapeIds = new Set(this.board.state.items.map((it) => it.id));

    // 1. dead layers (their shape is gone)
    const dead: string[] = [];
    for (const [nodeId, visual] of this.layers.visuals) {
      if (!shapeIds.has(visual.shapeId)) dead.push(nodeId);
    }
    if (dead.length > 0) {
      this.layers.executeTreeOp({ type: "RemoveNodes", ids: dead });
    }

    // 2. orphan shapes (no layer) → new layers at the top
    const known = new Set([...this.layers.visuals.values()].map((v) => v.shapeId));
    for (const item of this.board.state.items) {
      if (known.has(item.id)) continue;
      const id = this.layers.nextNodeId("layer");
      this.layers.executeTreeOp({
        type: "AddNode",
        node: { id, kind: "layer", name: this.nextShapeLayerName(item.type).name, parentId: null, expanded: true },
        siblingIndex: 0,
      });
      this.layers.setVisual(id, { ...defaultVisual(id), shapeId: item.id, shapeType: item.type });
    }
  }

  /**
   * Reconcile the BOARD side after a layer-tree change: the board items are
   * rebuilt so z-order = reversed layer order, geometry/colors come from the
   * existing items by shape id, and layers without shapes gain a default
   * shape. Committed as ONE undoable SetItems operation (inside the
   * caller's transaction when mediated). No-op when the order already
   * matches.
   */
  private syncBoardFromLayers(): void {
    const layerState = this.layers.state;
    const byId = new Map(this.board.state.items.map((it) => [it.id, it]));
    const current = this.board.state.items;

    const items: ShapeItem[] = [];
    let changed = false;
    // bottom-first = reverse of the canonical top-first tree order
    for (const node of [...layerState.nodes].reverse()) {
      if (node.kind !== "layer") continue;
      const visual = this.layers.getVisual(node.id);
      if (!visual) continue;
      const existing = byId.get(visual.shapeId);
      if (existing) {
        items.push(existing);
      } else {
        // layer without a shape (document import path normally pre-creates
        // them; fallback keeps the invariant)
        items.push({
          id: visual.shapeId,
          type: visual.shapeType,
          x: 0,
          y: 0,
          width: 90,
          height: 90,
          rotation: 0,
          color: "#D9FF66",
          pivotX: 0.5,
          pivotY: 0.5,
          minWidth: 0,
          minHeight: 0,
          maxWidth: 0,
          maxHeight: 0,
        });
        changed = true;
      }
    }
    if (!changed && items.length === current.length && items.every((it, i) => it.id === current[i].id)) {
      return; // already consistent
    }
    const selected = this.board.state.selectedIds.filter((id) => items.some((it) => it.id === id));
    this.board.execute({ type: "SetItems", items: structuredClone(items), selectedIds: selected });
  }

  /**
   * BIDIRECTIONAL selection sync. The layer rows are the object selection;
   * the board mirrors it (selecting a group selects its whole subtree's
   * shapes, so group drags move the children together — "grouping works on
   * the board"). Board-originated selections map back onto their layers so
   * the lattices and the properties panel agree. Last-known snapshots
   * decide which side changed; a re-entrancy guard stops feedback loops.
   */
  private syncSelection(): void {
    if (this.syncingSelection) return;
    this.syncingSelection = true;
    try {
      const boardSel = [...this.board.state.selectedIds];
      const layerSel = [...this.layers.state.selectedIds];
      const boardChanged = !sameIds(boardSel, this.lastBoardSel);
      const layerChanged = !sameIds(layerSel, this.lastLayerSel);

      if (boardChanged && !layerChanged) {
        // board-originated (click / rubber band) → map shapes to layers
        const shapeSet = new Set(boardSel);
        const ids: string[] = [];
        for (const node of this.layers.state.nodes) {
          if (node.kind !== "layer") continue;
          const visual = this.layers.getVisual(node.id);
          if (visual && shapeSet.has(visual.shapeId)) ids.push(node.id);
        }
        if (!sameIds(ids, layerSel)) {
          this.layers.mutate((s) => {
            s.selectedIds = ids;
            s.activeId = ids.length > 0 ? ids[ids.length - 1] : null;
          });
        }
      } else if (layerChanged) {
        // layers-originated (or both changed in one task — layers win, they
        // are the object selection) → groups expand to descendant shapes
        const sel = new Set(layerSel);
        const shapeIds: string[] = [];
        for (const node of this.layers.state.nodes) {
          if (node.kind !== "layer") continue;
          let marked = sel.has(node.id);
          if (!marked) {
            for (const anc of ancestorsOfNodes(this.layers.state, node.id)) {
              if (sel.has(anc.id)) {
                marked = true;
                break;
              }
            }
          }
          if (!marked) continue;
          const visual = this.layers.getVisual(node.id);
          if (visual) shapeIds.push(visual.shapeId);
        }
        if (!sameIds(shapeIds, boardSel)) {
          this.board.mutate((s) => {
            s.selectedIds = shapeIds;
          });
        }
      }

      this.lastBoardSel = [...this.board.state.selectedIds];
      this.lastLayerSel = [...this.layers.state.selectedIds];
    } finally {
      this.syncingSelection = false;
    }
  }

  // ─── persistence ────────────────────────────────────────────────────────

  /** Rebuild the document text from the live engines; persist when changed. */
  private saveDocument(force: boolean): void {
    const text = buildGraphicsDocument({
      name: this.documentName,
      layerTree: this.layers.state,
      visuals: this.layers.visuals,
      groupVisuals: this.layers.groupVisuals,
      boardItems: this.board.state.items,
      boardView: this.board.state.view,
      boardSettings: this.board.state.settings,
      timeline: this.timeline.state,
      animLinks: this.animLinks,
      animations: this.animationRecords(),
      activeAnimationId: this.timeline.activeAnimationId,
      audio: [...this.audio.objects],
      graph: this.graph.state,
      colors: this.colors.state.palettes,
      scene3d: this.world3d.state,
      vectorFx: this.vectorFx.state,
      objectProps: this.objProps.state,
      tags: this.tagging.state,
      dockingText: treeToCompactString(this.domain.dockingLayout.root),
    });
    if (!force && text === this.currentText) return;
    this.currentText = text;
    this.persist();
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.save(this.storageKey, this.currentText);
    } catch {
      // storage unavailable — the document stays in memory only
    }
  }
}

// ─── helpers ──────────────────────────────────────────────────────────────────

/** Exact equality of two gradient geometry points (normalized coords). */
function sameGradientPoint(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  return a.x === b.x && a.y === b.y;
}

/** The gradient's interpolated color at t (0..1): between the neighboring
 *  stops, clamped to the end colors outside the range (null when empty). */
function gradientColorAt(stops: ShapeGradientStop[], t: number): string | null {
  if (stops.length === 0) return null;
  if (t <= stops[0].position) return stops[0].color;
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i].position) {
      const a = stops[i - 1];
      const b = stops[i];
      const span = b.position - a.position;
      const k = span > 0 ? (t - a.position) / span : 0;
      return decodeHexColor(lerpEncodedColors(encodeHexColor(a.color), encodeHexColor(b.color), k));
    }
  }
  return stops[stops.length - 1].color;
}

/** A lightened/darkened companion of `hex` for seeding a 2-stop gradient:
 *  dark colors lighten, light colors darken — a visible ramp either way. */
function gradientSeedCompanionColor(hex: string): string {
  const hsl = rgbToHsl(hexToRgb(hex));
  const l = hsl.l < 0.5 ? Math.min(1, hsl.l + 0.25) : Math.max(0, hsl.l - 0.25);
  return hslToHex({ h: hsl.h, s: hsl.s, l });
}

/** Build a board state from a parsed document (items derive from the tree). */
export function buildBoardStateFrom(data: GraphicsDocumentData): BoardState {
  const state = createBoardState();
  // bottom-first = reverse top-first tree order
  for (const node of [...data.layerTree.nodes].reverse()) {
    if (node.kind !== "layer") continue;
    const visual = data.visuals.get(node.id);
    if (!visual) continue;
    const shape = data.shapes.get(visual.shapeId);
    if (shape) state.items.push(structuredClone(shape));
  }
  state.view = { ...data.boardView };
  state.settings = { ...data.boardSettings };
  state.selectedIds = [];
  return state;
}

/** Ancestor chain of a node (nearest first, self included at index 0). */
function ancestorsOfNodes(state: { nodes: Array<{ id: string; parentId: string | null }> }, id: string): Array<{ id: string; parentId: string | null }> {
  const byId = new Map(state.nodes.map((n) => [n.id, n]));
  const chain: Array<{ id: string; parentId: string | null }> = [];
  let cur = byId.get(id);
  while (cur && cur.parentId != null) {
    const parent = byId.get(cur.parentId);
    if (!parent) break;
    chain.push(parent);
    cur = parent;
  }
  return chain;
}
