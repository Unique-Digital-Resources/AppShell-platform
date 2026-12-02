/**
 * Application Domain Engine — Graphics Document (codec + default)
 * =================================================================
 * The application-specific DOCUMENT FORMAT: a human-readable, compressed,
 * sectioned text that defines the whole editing session — the UI states and
 * the actual processed objects — as the single source of truth for the
 * board, the track editor and the layers editor (a simple graphics app).
 *
 * Built on the App Engine's GENERIC document parsing system
 * (`@shared/app-engine` documents.ts: tokenizer, sectioned parser,
 * builder); this module defines only the app's section codecs:
 *
 *   !graphics v1
 *
 *   [meta]
 *   name "Untitled Artwork"
 *
 *   [layers]
 *   layer "ly5" "Note" shape rect 240 160 140x90 color "#FFD8A8" hidden opacity 60 tags "note"
 *   group "gr1" "Artwork" {
 *     layer "ly2" "Circle" shape circle 60 -60 100x100 color "#B9A0FF" opacity 80
 *     layer "ly3" "Triangle" shape triangle -40 80 110x100 color "#8FE3A5" tags "shape,green" tag "#388e3c"
 *   }
 *   layer "ly1" "Background" shape rect 0 0 800x500 color "#FFFFFF" locked tag "#607d8b"
 *
 *   [board]
 *   view 0 0 0.9
 *   grid dots 40 4
 *   snap off off
 *   transform global
 *   pivot center
 *   resize on on
 *
 *   [timeline]
 *   timeline 10 0 false false 1 0 100 17
 *   track "tr1" "Note" keyframe owner "Note" { … kf … channel … }
 *   track "tr15" "Demo Audio" clip owner "Audio" { clip … kf … volume }
 *
 *   [graph]
 *   view 40 30 0.9
 *   grid dots 40 4
 *   node "nd1" "value" "Value" -280 60 value 1.6
 *   node "nd2" "shape" "Circle" 260 30 shape-id "ly2"
 *   link "nd1:value" "nd2:scale"
 *
 *   [scene3d]
 *   view 45 30 14 0 0 0 50 persp
 *   obj "so1" cube "Cube" parent "so0" pos 0 0 1 color "#8FE3A5"
 *
 *   [docking]
 *   col { row { panel "Layers" layers min:220x0 … } }
 *
 * Semantics:
 *   - [layers] entries are TOP-FIRST (index 0 renders at the stack top);
 *     brace nesting carries the parenting; the layer line embeds BOTH the
 *     foundation structure (id/name) and the app visuals (shape link,
 *     visibility, locking, opacity, blend, labels, color tag) plus the
 *     board geometry + color for the linked shape.
 *   - [board] holds the persisted board UI state (view + settings).
 *   - [timeline] and [docking] embed those environments' own compact
 *     formats verbatim (raw lines).
 *   - Defaults are omitted on write and defaulted on read (hidden / locked /
 *     opacity / blend / tags / tag / rot / shape-id when it equals the id).
 *
 * Architecture position: application/domain-engine (application-specific
 * systems — the app's document codec over the generic engine facility).
 * Spec: docs/02-formal-architecture-specification.md §5.1; §4.1 (App Engine
 * document parsing system); §4.2 (serialization contracts).
 */

import {
  DocumentBuilder,
  parseSectionedDocument,
  type DocToken,
  type DocumentEntry,
} from "@shared/app-engine";
import { canonicalizeSwatchGradient, normalizeHexColor } from "@shared/domain-foundation";
import {
  createGroupNode,
  createLayerNode,
  createLayerTreeState,
  DEFAULT_GRADIENT_AXIS_END,
  DEFAULT_GRADIENT_AXIS_START,
  DEFAULT_GRADIENT_CENTER,
  DEFAULT_GRADIENT_RADIUS,
  normalizeLayerTree,
  parseDockTree,
  timelineFromCompactString,
  timelineToCompactString,
  validateLayerTree,
  world3dFromCompactString,
  world3dToCompactString,
  vectorFxFromCompactString,
  vectorFxToCompactString,
  DEFAULT_BOARD_SETTINGS,
  type BoardSettings,
  type BoardView,
  type ContentType,
  type DockLayout,
  type DockNode,
  type EmbedNode,
  type RowNode,
  type ColNode,
  type TabsNode,
  type ColorPalette,
  type GraphLink,
  type GraphNode,
  type LayerNode,
  type LayerTreeState,
  type NodeGraphState,
  type ShadingType,
  type ShapeGradientStop,
  type ShapeItem,
  type ShapeType,
  type Swatch,
  type TimelineState,
  type Track,
  type VectorEffectsState,
  type World3dState,
} from "@shared/domain-foundation";
import {
  LAYER_BLEND_MODES,
  defaultGroupVisual,
  defaultVisual,
  type GroupVisualData,
  type LayerBlendMode,
  type LayerVisualData,
} from "./layers-engine";
import {
  tagSpaceFromCompactString,
  tagSpaceToCompactString,
  type TagSpace,
} from "@shared/domain-foundation";
import type { AudioObject } from "./audio-engine";
import {
  isMathOp,
  rebuildNodeSockets,
  shapeNodeSockets,
  socketsEqual,
  MATH_OPS,
} from "./node-kinds";
import { builderKindOf } from "../builder-app/builder-kinds";

// The app's animatable property registries (shapes + audio) — re-exported
// here for the existing importers; the definitions live in the leaf
// registry module so the node kinds can share them without cycles.
export {
  ANIM_CHANNEL_ORDER,
  ANIM_PROPERTIES,
  ANIMATABLE_PROPERTIES,
  AUDIO_ANIM_PROPERTIES,
  AUDIO_ANIMATABLE_PROPERTIES,
  SCENE3D_ANIM_CHANNELS,
  animatablePropertyOf,
  audioAnimatablePropertyOf,
  scene3dAnimChannelOf,
} from "./animatable-registry";
export type {
  AnimLink,
  AnimOverride,
  AnimProperty,
  AnimatablePropertyDef,
  AudioAnimOverride,
  AudioAnimProperty,
  AudioAnimatablePropertyDef,
  Scene3dAnimChannel,
  Scene3dAnimOverride,
} from "./animatable-registry";
import type { AnimLink } from "./animatable-registry";
import type { ObjectPropsState, ObjectVisualProps } from "./object-props-engine";
import { ANIM_PROPERTIES } from "./animatable-registry";

// ─── Public shapes ───────────────────────────────────────────────────────────

export const GRAPHICS_DOCUMENT_FORMAT = "graphics";
export const GRAPHICS_DOCUMENT_VERSION = 1;

/** ONE WHOLE ANIMATION as carried by a document: its id + name + its own
 *  complete timeline state + the [anim] track→layer links OF THAT
 *  animation (each animation owns its own tracks, so the links are
 *  per-animation data). */
export interface DocumentAnimation {
  id: string;
  name: string;
  state: TimelineState;
  animLinks: AnimLink[];
}

/** Everything a parsed graphics document carries. */
export interface GraphicsDocumentData {
  name: string;
  layerTree: LayerTreeState;
  visuals: Map<string, LayerVisualData>;
  /** Group color tags / labels, keyed by group node id. */
  groupVisuals: Map<string, GroupVisualData>;
  /** Shape geometry keyed by shape id (board items derive from this). */
  shapes: Map<string, ShapeItem>;
  boardView: BoardView;
  boardSettings: BoardSettings;
  timeline: TimelineState;
  /** Track → layer/property animation links ([anim] section). */
  animLinks: AnimLink[];
  /** EVERY whole animation of the document (>= 1). `timeline` and
   *  `animLinks` above alias the ACTIVE animation's slice (compat with
   *  single-animation consumers). */
  animations: DocumentAnimation[];
  /** The active animation's id (always a member of `animations`). */
  activeAnimationId: string;
  /** Audio processed-objects ([audio] section; each links a clip track). */
  audio: AudioObject[];
  /** The node graph ([graph] section; shape nodes reconciled with layers). */
  graph: NodeGraphState;
  /** Color palettes ([colors] section; panel bindings reconciled live). */
  colors: ColorPalette[];
  /** The 3D world ([scene3d] section — unordered scene tree + camera). */
  scene3d: World3dState;
  /** The per-shape vector effect stacks + baked outlines ([vectorfx]). */
  vectorFx: VectorEffectsState;
  /** The per-object visual/authoring props ([objprops] section). */
  objectProps: ObjectPropsState;
  /** The tag space ([tags] section — the tagging utility's codec). */
  tags: TagSpace;
  /** Raw compact docking text ("" = use the caller's default layout). */
  dockingText: string;
}

export type GraphicsDocumentParseResult =
  | { ok: true; data: GraphicsDocumentData }
  | { ok: false; error: string };

/** Inputs for the writer: live engine states. */
export interface GraphicsDocumentInput {
  name: string;
  layerTree: LayerTreeState;
  visuals: ReadonlyMap<string, LayerVisualData>;
  groupVisuals: ReadonlyMap<string, GroupVisualData>;
  /** Authoritative board state (items carry geometry + colors). */
  boardItems: readonly ShapeItem[];
  boardView: BoardView;
  boardSettings: BoardSettings;
  timeline: TimelineState;
  animLinks: readonly AnimLink[];
  /** EVERY whole animation (id + name + state + its own derived links).
   *  Absent/empty → the legacy single [timeline]/[anim] sections from
   *  `timeline` + `animLinks`. */
  animations?: readonly DocumentAnimation[];
  /** The active animation's id. */
  activeAnimationId?: string;
  /** Audio processed-objects ([audio] section). */
  audio: readonly AudioObject[];
  /** The live node-graph state ([graph] section). */
  graph: NodeGraphState;
  /** The live color palettes ([colors] section). */
  colors: readonly ColorPalette[];
  /** The live 3D world state ([scene3d] section). */
  scene3d: World3dState;
  /** The live vector-effects state ([vectorfx] section). */
  vectorFx: VectorEffectsState;
  /** The live object-props state ([objprops] section). */
  objectProps: ObjectPropsState;
  /** The live tag space ([tags] section). */
  tags: TagSpace;
  /** Compact docking tree text ("" = omit the section). */
  dockingText: string;
}

// ─── Token helpers ───────────────────────────────────────────────────────────

function asWord(t: DocToken | undefined): string | null {
  return t && t.kind === "word" ? t.value : null;
}
function asStr(t: DocToken | undefined): string | null {
  return t && t.kind === "string" ? t.value : null;
}
function asNum(t: DocToken | undefined): number | null {
  return t && t.kind === "number" ? t.value : null;
}
function needNum(t: DocToken | undefined, what: string): number {
  const n = asNum(t);
  if (n == null || !Number.isFinite(n)) throw new Error(`[layers] expected number for ${what}`);
  return n;
}

function isOnOff(word: string, section: string, what: string): boolean {
  if (word === "on") return true;
  if (word === "off") return false;
  throw new Error(`[${section}] expected on/off for ${what}, got "${word}"`);
}

// ─── Parser ──────────────────────────────────────────────────────────────────

/**
 * Parse a graphics document. Section order is free; every section is
 * optional (defaults apply). All layer/tree validation runs through the
 * foundation's import gate; failures reject the whole document.
 */
export function parseGraphicsDocument(text: string): GraphicsDocumentParseResult {
  try {
    const parsed = parseSectionedDocument(text);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const doc = parsed.doc;
    if (doc.header && (doc.header.format !== GRAPHICS_DOCUMENT_FORMAT || doc.header.version > GRAPHICS_DOCUMENT_VERSION)) {
      return {
        ok: false,
        error: `document: expected !${GRAPHICS_DOCUMENT_FORMAT} v<=${GRAPHICS_DOCUMENT_VERSION}, got !${doc.header.format} v${doc.header.version}`,
      };
    }

    // ---- [meta] ----
    let name = "Untitled";
    for (const entry of doc.sections.get("meta") ?? []) {
      if (asWord(entry.tokens[0]) === "name") {
        const v = asStr(entry.tokens[1]);
        if (v == null) throw new Error("[meta] name must be a quoted string");
        name = v;
      }
    }

    // ---- [layers] ----
    const layerTree = createLayerTreeState();
    const visuals = new Map<string, LayerVisualData>();
    const groupVisuals = new Map<string, GroupVisualData>();
    const shapes = new Map<string, ShapeItem>();
    const stack: string[] = []; // open group ids
    // the PERSISTED id counter (never reused after a reload, even when the
    // highest-numbered layer was deleted — absent in legacy documents, where
    // the normalization recomputes it from the surviving nodes)
    let persistedLayerCounter = 0;
    for (const entry of doc.sections.get("layers") ?? []) {
      const tokens = entry.tokens;
      const head = asWord(tokens[0]);
      const raw = entry.raw;

      if (head === "counter") {
        const n = needNum(tokens[1], "counter");
        if (!Number.isInteger(n) || n < 0) {
          throw new Error(`[layers] bad counter: ${raw}`);
        }
        persistedLayerCounter = n;
        continue;
      }

      if (head === "}") {
        if (stack.length === 0) throw new Error(`[layers] unbalanced "}"`);
        stack.pop();
        continue;
      }

      if (head === "layer" || head === "group") {
        const isGroup = head === "group";
        const id = asStr(tokens[1]);
        const nodeName = asStr(tokens[2]);
        if (id == null || nodeName == null) {
          throw new Error(`[layers] malformed ${head} line: ${raw}`);
        }
        const parentId = stack.length > 0 ? stack[stack.length - 1] : null;
        const node: LayerNode = isGroup
          ? createGroupNode(id, nodeName, parentId)
          : createLayerNode(id, nodeName, parentId);

        // app visuals with defaults
        const visual: LayerVisualData = { ...defaultVisual(id) };
        const groupVisual: GroupVisualData = { ...defaultGroupVisual() };
        let rotation = 0;
        let color = "#D9FF66";
        let gradient: ShapeGradientStop[] | null = null;
        let hasShape = false;
        // gradient shading model + axis geometry (absent = derived defaults)
        let shading: ShadingType | null = null;
        let gaxis: { sx: number; sy: number; ex: number; ey: number } | null = null;
        let gradCenter: { x: number; y: number } | null = null;
        let gradRadius: number | null = null;
        let gradRadiusEnd: { x: number; y: number } | null = null;

        let i = 3;
        while (i < tokens.length) {
          const mod = asWord(tokens[i]);
          switch (mod) {
            case "collapsed": {
              if (!isGroup) throw new Error(`[layers] "collapsed" on a layer: ${raw}`);
              node.expanded = false;
              i += 1;
              break;
            }
            case "shape": {
              if (isGroup) throw new Error(`[layers] groups cannot carry shapes: ${raw}`);
              const type = asWord(tokens[i + 1]);
              if (type !== "rect" && type !== "circle" && type !== "triangle") {
                throw new Error(`[layers] unknown shape type "${String(type)}": ${raw}`);
              }
              const x = needNum(tokens[i + 2], "shape x");
              const y = needNum(tokens[i + 3], "shape y");
              // compact "WxH" single token (e.g. 120x90, -40x100)
              const sizeWord = asWord(tokens[i + 4]);
              const sizeMatch = sizeWord ? /^(-?[\d.]+)x(-?[\d.]+)$/.exec(sizeWord) : null;
              let width: number;
              let height: number;
              if (sizeMatch) {
                width = Number(sizeMatch[1]);
                height = Number(sizeMatch[2]);
                if (!Number.isFinite(width) || !Number.isFinite(height)) {
                  throw new Error(`[layers] bad size "${String(sizeWord)}": ${raw}`);
                }
                i += 5;
              } else {
                width = needNum(tokens[i + 4], "shape width");
                height = needNum(tokens[i + 5], "shape height");
                i += 6;
              }
              visual.shapeType = type as ShapeType;
              visual.shapeId = id;
              color = "#D9FF66";
              hasShape = true;
              (visual as VisualGeom).geom = { x, y, width, height };
              break;
            }
            case "rot": {
              rotation = needNum(tokens[i + 1], "rot");
              i += 2;
              break;
            }
            case "color": {
              const c = asStr(tokens[i + 1]);
              if (c == null) throw new Error(`[layers] color must be a quoted string: ${raw}`);
              color = c;
              i += 2;
              break;
            }
            case "grad": {
              // gradient fill — current form (per stop: id word, position,
              // quoted color): grad <count> (<id> <position> <quoted-color>)*
              // LEGACY form (no ids): grad <count> (<position> <quoted-color>)*
              // — a leading WORD token after the count discriminates the two
              // (positions are always NUMBER tokens); legacy stops get
              // index-derived ids "gs{n}".
              const count = needNum(tokens[i + 1], "grad count");
              if (!Number.isInteger(count) || count < 0 || count > 64) {
                throw new Error(`[layers] bad grad count: ${raw}`);
              }
              const stops: ShapeGradientStop[] = [];
              let j = i + 2;
              const withIds = asWord(tokens[j]) != null;
              for (let k = 0; k < count; k++) {
                const id = withIds ? asWord(tokens[j]) : `gs${k}`;
                if (id == null) throw new Error(`[layers] grad stop id must be a word: ${raw}`);
                if (withIds) j += 1;
                const pos = needNum(tokens[j], "grad position");
                const c = asStr(tokens[j + 1]);
                if (c == null) throw new Error(`[layers] grad color must be a quoted string: ${raw}`);
                stops.push({ id, position: pos, color: c });
                j += 2;
              }
              gradient = stops;
              i = j;
              break;
            }
            case "shading": {
              // fill shading model: shading "solid" | "linear" | "radial"
              const s = asStr(tokens[i + 1]);
              if (s !== "solid" && s !== "linear" && s !== "radial") {
                throw new Error(`[layers] unknown shading "${String(s)}": ${raw}`);
              }
              shading = s;
              i += 2;
              break;
            }
            case "gaxis": {
              // linear gradient axis (local normalized coords — UNBOUNDED:
              // Illustrator/Inkscape-style the axis ends may sit anywhere on
              // the board, far outside the shape's own bounds):
              // gaxis <sx> <sy> <ex> <ey>
              const sx = needNum(tokens[i + 1], "gaxis sx");
              const sy = needNum(tokens[i + 2], "gaxis sy");
              const ex = needNum(tokens[i + 3], "gaxis ex");
              const ey = needNum(tokens[i + 4], "gaxis ey");
              gaxis = { sx, sy, ex, ey };
              i += 5;
              break;
            }
            case "grad-center": {
              // radial gradient center (local normalized coords — UNBOUNDED,
              // same free-gizmo rule as the axis):
              // grad-center <cx> <cy>
              const cx = needNum(tokens[i + 1], "grad-center cx");
              const cy = needNum(tokens[i + 2], "grad-center cy");
              gradCenter = { x: cx, y: cy };
              i += 3;
              break;
            }
            case "grad-radius": {
              // radial gradient radius (normalized to the bbox diagonal;
              // >= 0 — unbounded above, the free radius handle may exceed
              // the shape): grad-radius <r>
              const r = needNum(tokens[i + 1], "grad-radius");
              if (r < 0) {
                throw new Error(`[layers] grad-radius must be >= 0: ${raw}`);
              }
              gradRadius = r;
              i += 2;
              break;
            }
            case "grad-radius-end": {
              // radial gradient RADIUS-END handle (local normalized coords
              // — UNBOUNDED, the free Illustrator/Inkscape-style point:
              // drag it anywhere; the radius is the distance from the
              // center and the radius line follows):
              // grad-radius-end <ex> <ey>
              const ex = needNum(tokens[i + 1], "grad-radius-end ex");
              const ey = needNum(tokens[i + 2], "grad-radius-end ey");
              gradRadiusEnd = { x: ex, y: ey };
              i += 3;
              break;
            }
            case "shape-id": {
              const sid = asWord(tokens[i + 1]) ?? asStr(tokens[i + 1]);
              if (sid == null) throw new Error(`[layers] shape-id must be a word: ${raw}`);
              visual.shapeId = sid;
              i += 2;
              break;
            }
            case "visible":
            case "hidden": {
              visual.visible = mod === "visible";
              i += 1;
              break;
            }
            case "locked":
            case "unlocked": {
              visual.locked = mod === "locked";
              i += 1;
              break;
            }
            case "opacity": {
              const n = needNum(tokens[i + 1], "opacity");
              if (n < 0 || n > 100) throw new Error(`[layers] opacity out of range: ${raw}`);
              if (isGroup) groupVisual.opacity = Math.round(n);
              else visual.opacity = Math.round(n);
              i += 2;
              break;
            }
            case "blend": {
              const b = asWord(tokens[i + 1]);
              if (b == null || !(LAYER_BLEND_MODES as readonly string[]).includes(b)) {
                throw new Error(`[layers] unknown blend mode "${String(b)}": ${raw}`);
              }
              if (isGroup) groupVisual.blendMode = b as LayerBlendMode;
              else visual.blendMode = b as LayerBlendMode;
              i += 2;
              break;
            }
            case "tags": {
              const t = asStr(tokens[i + 1]);
              if (t == null) throw new Error(`[layers] tags must be a quoted string: ${raw}`);
              const labels = t.split(",").map((s) => s.trim()).filter((s) => s.length > 0).slice(0, 12);
              if (isGroup) groupVisual.labels = labels;
              else visual.labels = labels;
              i += 2;
              break;
            }
            case "tag": {
              const c = asStr(tokens[i + 1]);
              if (c == null || !/^#[0-9a-fA-F]{3,8}$/.test(c)) {
                throw new Error(`[layers] tag must be a quoted hex color: ${raw}`);
              }
              if (isGroup) groupVisual.colorTag = c;
              else visual.colorTag = c;
              i += 2;
              break;
            }
            case "{": {
              if (!isGroup) throw new Error(`[layers] "{" on a layer line: ${raw}`);
              if (i !== tokens.length - 1) throw new Error(`[layers] "{" must be last: ${raw}`);
              stack.push(id);
              i += 1;
              break;
            }
            default:
              throw new Error(`[layers] unknown modifier "${String(mod)}": ${raw}`);
          }
        }

        layerTree.nodes.push(node);
        if (!isGroup) {
          visuals.set(id, visual);
          if (hasShape) {
            const geom = (visual as VisualGeom).geom!;
            const shape: ShapeItem = {
              id: visual.shapeId,
              type: visual.shapeType,
              x: geom.x,
              y: geom.y,
              width: geom.width,
              height: geom.height,
              rotation,
              color,
              gradient,
              pivotX: 0.5,
              pivotY: 0.5,
              minWidth: 0,
              minHeight: 0,
              maxWidth: 0,
              maxHeight: 0,
            };
            if (shading != null) shape.shading = shading;
            if (gaxis) {
              shape.gradientStart = { x: gaxis.sx, y: gaxis.sy };
              shape.gradientEnd = { x: gaxis.ex, y: gaxis.ey };
            }
            if (gradCenter) shape.gradientCenter = gradCenter;
            if (gradRadius != null) shape.gradientRadius = gradRadius;
            if (gradRadiusEnd) shape.gradientRadiusEnd = gradRadiusEnd;
            shapes.set(visual.shapeId, shape);
          }
        } else if (
          groupVisual.colorTag != null ||
          groupVisual.labels.length > 0 ||
          groupVisual.opacity !== 100 ||
          groupVisual.blendMode !== "source-over"
        ) {
          groupVisuals.set(id, groupVisual);
        }
        continue;
      }

      throw new Error(`[layers] unexpected line: ${raw}`);
    }
    if (stack.length > 0) throw new Error(`[layers] unbalanced braces (a group was never closed)`);

    normalizeLayerTree(layerTree);
    // the persisted counter wins when it is past the recomputed one (ids
    // issued in earlier sessions are never reissued after a reload)
    if (persistedLayerCounter > layerTree.nextId) layerTree.nextId = persistedLayerCounter;
    const treeError = validateLayerTree(layerTree);
    if (treeError) {
      return { ok: false, error: `[layers] ${treeError.kind}` };
    }

    // ---- [board] ----
    let boardView: BoardView = { panX: 0, panY: 0, zoom: 1 };
    const boardSettings: BoardSettings = { ...DEFAULT_BOARD_SETTINGS };
    for (const entry of doc.sections.get("board") ?? []) {
      const tokens = entry.tokens;
      const key = asWord(tokens[0]);
      switch (key) {
        case "view": {
          boardView = {
            panX: needNum(tokens[1], "view panX"),
            panY: needNum(tokens[2], "view panY"),
            zoom: needNum(tokens[3], "view zoom"),
          };
          break;
        }
        case "grid": {
          const mode = asWord(tokens[1]);
          if (mode !== "dots" && mode !== "lines" && mode !== "none") {
            throw new Error(`[board] unknown grid mode "${String(mode)}"`);
          }
          boardSettings.gridMode = mode;
          boardSettings.gridSize = needNum(tokens[2], "grid size");
          boardSettings.subGridDivisions = needNum(tokens[3], "grid subdivisions");
          break;
        }
        case "snap": {
          boardSettings.snapToGrid = isOnOff(asWord(tokens[1]) ?? "", "board", "snap grid");
          boardSettings.snapToItems = isOnOff(asWord(tokens[2]) ?? "", "board", "snap items");
          break;
        }
        case "transform": {
          const mode = asWord(tokens[1]);
          if (mode !== "global" && mode !== "local") throw new Error(`[board] unknown transform mode`);
          boardSettings.transformMode = mode;
          break;
        }
        case "pivot": {
          const pivot = asWord(tokens[1]);
          const valid: string[] = [
            "center", "top-left", "top-center", "top-right", "middle-left", "middle-right",
            "bottom-left", "bottom-center", "bottom-right",
          ];
          if (pivot == null || !valid.includes(pivot)) throw new Error(`[board] unknown pivot "${String(pivot)}"`);
          boardSettings.selectionPivot = pivot as BoardSettings["selectionPivot"];
          break;
        }
        case "resize": {
          boardSettings.allowRotation = isOnOff(asWord(tokens[1]) ?? "", "board", "allowRotation");
          boardSettings.allowResize = isOnOff(asWord(tokens[2]) ?? "", "board", "allowResize");
          break;
        }
        default:
          throw new Error(`[board] unexpected line: ${entry.raw}`);
      }
    }

    // ---- [timeline] + [animations] (WHOLE animations, each with its own
    //      timeline + [anim] links) ----
    let legacyTimeline: TimelineState | null = null;
    const timelineSection = doc.sections.get("timeline");
    if (timelineSection && timelineSection.length > 0) {
      const compact = timelineSection.map((e) => e.raw).join("\n");
      const r = timelineFromCompactString(compact);
      if (!r.ok) return { ok: false, error: `[timeline] ${r.error}` };
      // LEGACY "color" keyframe channels normalize to "hue" (see
      // parseTimelineOf) — the composed-fill unit no longer exists
      for (const track of r.state.tracks) {
        for (const kf of track.keyframes) {
          if (kf.channel === "color") kf.channel = "hue";
        }
      }
      legacyTimeline = r.state;
    }
    const emptyTimeline = (): TimelineState => ({
      tracks: [],
      duration: 10,
      playhead: 0,
      playing: false,
      loop: false,
      speed: 1,
      snapInterval: 0,
      pixelsPerSecond: 100,
      nextId: 0,
    });

    /** Parse ONE [anim…] section into links + legacy channels (validated
     *  against the given track ids / layer ids). */
    const parseAnimSection = (
      entries: readonly DocumentEntry[] | undefined,
      trackIds: ReadonlySet<string>,
      layerIds: ReadonlySet<string>,
      sectionLabel: string,
    ): { links: AnimLink[]; legacyChannels: Map<string, string> } => {
      const links: AnimLink[] = [];
      const legacyChannels = new Map<string, string>();
      for (const entry of entries ?? []) {
        const tokens = entry.tokens;
        if (asWord(tokens[0]) !== "anim") throw new Error(`[${sectionLabel}] unexpected line: ${entry.raw}`);
        const trackId = asStr(tokens[1]);
        const layerId = asStr(tokens[2]);
        if (trackId == null || layerId == null) {
          throw new Error(`[${sectionLabel}] malformed line: ${entry.raw}`);
        }
        if (tokens[3] != null) {
          // legacy format: anim "track" "layer" property
          let property = asWord(tokens[3]) ?? asStr(tokens[3]);
          if (property != null && property === "color") {
            // the composed-fill "color" unit no longer exists — Color is a
            // GROUP (hue / lightness / contrast / alpha). Map the legacy
            // spelling onto the group's primary unit so old documents load.
            property = "hue";
          }
          if (property == null || !(ANIM_PROPERTIES as readonly string[]).includes(property)) {
            throw new Error(`[${sectionLabel}] unknown property "${String(property)}": ${entry.raw}`);
          }
          legacyChannels.set(trackId, property);
        }
        if (!trackIds.has(trackId)) throw new Error(`[${sectionLabel}] unknown track "${trackId}": ${entry.raw}`);
        if (!layerIds.has(layerId)) throw new Error(`[${sectionLabel}] unknown layer "${layerId}": ${entry.raw}`);
        links.push({ trackId, layerId });
      }
      return { links, legacyChannels };
    };

    /** Parse ONE [timeline…] section (absent → the empty 10s default; a
     *  malformed section rejects the document with its section label).
     *  LEGACY "color" keyframe channels normalize to "hue" — the composed
     *  fill unit no longer exists (Color is a GROUP of hue / lightness /
     *  contrast / alpha), and an unnormalized channel would surface in the
     *  track editor as a stray standalone row instead of the group's unit. */
    const parseTimelineOf = (
      entries: readonly DocumentEntry[] | undefined,
      sectionLabel: string,
    ): TimelineState => {
      if (!entries || entries.length === 0) return emptyTimeline();
      const compact = entries.map((e) => e.raw).join("\n");
      const r = timelineFromCompactString(compact);
      if (!r.ok) throw new Error(`[${sectionLabel}] ${r.error}`);
      for (const track of r.state.tracks) {
        for (const kf of track.keyframes) {
          if (kf.channel === "color") kf.channel = "hue";
        }
      }
      return r.state;
    };

    const layerIds = new Set(layerTree.nodes.map((n) => n.id));
    const animations: Array<DocumentAnimation & { legacyChannels: Map<string, string> }> = [];
    let activeAnimationId = "an1";
    const animationsSection = doc.sections.get("animations");
    if (animationsSection && animationsSection.length > 0) {
      // the new multi-animation format: [animations] carries the id/name
      // list (+ the active marker); each animation's timeline + links live
      // in its own dot-namespaced [timeline.{id}] / [anim.{id}] sections
      for (const entry of animationsSection) {
        const tokens = entry.tokens;
        const head = asWord(tokens[0]);
        if (head === "active") {
          const id = asStr(tokens[1]);
          if (id == null) throw new Error(`[animations] active must be a quoted id: ${entry.raw}`);
          activeAnimationId = id;
          continue;
        }
        if (head !== "anim") throw new Error(`[animations] unexpected line: ${entry.raw}`);
        const id = asStr(tokens[1]);
        const animName = asStr(tokens[2]);
        if (id == null || animName == null || !/^[a-z0-9-]+$/i.test(id)) {
          throw new Error(`[animations] malformed line: ${entry.raw}`);
        }
        if (animations.some((a) => a.id === id)) {
          throw new Error(`[animations] duplicate animation "${id}": ${entry.raw}`);
        }
        const state = parseTimelineOf(doc.sections.get(`timeline.${id}`), `timeline.${id}`);
        const trackIds = new Set(state.tracks.map((t) => t.id));
        const { links, legacyChannels } = parseAnimSection(
          doc.sections.get(`anim.${id}`),
          trackIds,
          layerIds,
          `anim.${id}`,
        );
        animations.push({ id, name: animName, state, animLinks: links, legacyChannels });
      }
      if (animations.length === 0) throw new Error("[animations] no animation lines");
      if (!animations.some((a) => a.id === activeAnimationId)) activeAnimationId = animations[0].id;
    } else {
      // LEGACY single-animation format: the plain [timeline] + [anim]
      // sections wrap into one animation ("an1" / "Main")
      const state = legacyTimeline ?? emptyTimeline();
      const trackIds = new Set(state.tracks.map((t) => t.id));
      const { links, legacyChannels } = parseAnimSection(doc.sections.get("anim"), trackIds, layerIds, "anim");
      animations.push({ id: "an1", name: "Main", state, animLinks: links, legacyChannels });
      activeAnimationId = "an1";
    }

    // the ACTIVE animation's slices — the compat aliases of `data.timeline`
    // / `data.animLinks` (single-animation consumers keep working). Both are
    // the SAME objects the per-animation reconciliation below mutates, so
    // they stay in sync with the reconciled state.
    const activeEntry =
      animations.find((a) => a.id === activeAnimationId) ?? animations[0];
    const timeline = activeEntry.state;
    const animLinks = activeEntry.animLinks;

    // ---- [audio] (audio processed-objects, each linked to a clip track) ----
    const audio: AudioObject[] = [];
    const linkedTracks = new Set<string>();
    for (const entry of doc.sections.get("audio") ?? []) {
      const tokens = entry.tokens;
      if (asWord(tokens[0]) !== "audio") throw new Error(`[audio] unexpected line: ${entry.raw}`);
      const id = asStr(tokens[1]);
      const name = asStr(tokens[2]);
      const duration = asNum(tokens[3]);
      if (id == null || name == null || duration == null || !(duration > 0)) {
        throw new Error(`[audio] malformed line: ${entry.raw}`);
      }
      const obj: AudioObject = { id, name, duration, trackId: "", volume: 100, pitch: 100, muted: false, peaks: [] };
      let i = 4;
      while (i < tokens.length) {
        const mod = asWord(tokens[i]);
        switch (mod) {
          case "track": {
            const tid = asWord(tokens[i + 1]) ?? asStr(tokens[i + 1]);
            if (tid == null) throw new Error(`[audio] track must be an id: ${entry.raw}`);
            obj.trackId = tid;
            i += 2;
            break;
          }
          case "volume": {
            const v = asNum(tokens[i + 1]);
            if (v == null || v < 0 || v > 100) throw new Error(`[audio] volume out of range: ${entry.raw}`);
            obj.volume = Math.round(v);
            i += 2;
            break;
          }
          case "pitch": {
            const v = asNum(tokens[i + 1]);
            if (v == null || v < 50 || v > 200) throw new Error(`[audio] pitch out of range (50–200): ${entry.raw}`);
            obj.pitch = Math.round(v);
            i += 2;
            break;
          }
          case "muted": {
            obj.muted = true;
            i += 1;
            break;
          }
          case "peaks": {
            const p = asStr(tokens[i + 1]);
            if (p == null) throw new Error(`[audio] peaks must be a quoted string: ${entry.raw}`);
            obj.peaks = p.split(",").map((s) => s.trim()).filter((s) => s.length > 0).map((s) => {
              const n = Number(s);
              if (!Number.isFinite(n)) throw new Error(`[audio] bad peak "${s}": ${entry.raw}`);
              return Math.max(0, Math.min(100, Math.round(n)));
            });
            i += 2;
            break;
          }
          default:
            throw new Error(`[audio] unknown modifier "${String(mod)}": ${entry.raw}`);
        }
      }
      if (obj.trackId === "") throw new Error(`[audio] missing track link: ${entry.raw}`);
      // an audio clip track may live in ANY animation's timeline (each whole
      // animation owns its own tracks) — validate against the UNION
      const anyTrack = animations.find((a) => a.state.tracks.some((t) => t.id === obj.trackId));
      if (!anyTrack) throw new Error(`[audio] unknown track "${obj.trackId}": ${entry.raw}`);
      const track = anyTrack.state.tracks.find((t) => t.id === obj.trackId);
      if (track && track.type !== "clip") {
        throw new Error(`[audio] track "${obj.trackId}" is not a clip track: ${entry.raw}`);
      }
      if (linkedTracks.has(obj.trackId)) throw new Error(`[audio] duplicate track link "${obj.trackId}": ${entry.raw}`);
      linkedTracks.add(obj.trackId);
      audio.push(obj);
    }

    // ---- [graph] (nodes graph; sockets DERIVE from the kind registry) ----
    const graph = parseGraphSection(doc.sections.get("graph"), layerTree);

    // ---- [colors] (palettes/swatches; panel bindings are advisory) ----
    const colors = parseColorsSection(doc.sections.get("colors"));

    // ---- [scene3d] (the 3D world — unordered scene tree + turntable
    //      camera; the world-3d foundation's own compact codec) ----
    const scene3d = parseScene3dSection(doc.sections.get("scene3d"));

    // ---- [vectorfx] (per-shape effect stacks + baked outlines; the
    //      vector-graphics foundation's own compact codec) ----
    const vectorFx = parseVectorFxSection(doc.sections.get("vectorfx"));

    // ---- [objprops] (per-object visual/authoring props — 3D shading/
    //      display/fisheye, vector path types; absent = empty store) ----
    const objectProps = parseObjectPropsSection(doc.sections.get("objprops"));

    // ---- [tags] (the tagging utility's compact codec; absent = empty) ----
    const tags = parseTagsSection(doc.sections.get("tags"));

    // ---- [docking] ----
    const dockingSection = doc.sections.get("docking");
    const dockingText = dockingSection ? dockingSection.map((e) => e.raw).join("\n") : "";

    // ---- item-track reconciliation (the timeline is DERIVED from items;
    //      EVERY animation reconciles against the same layer tree) ----
    const scene3dNames = new Map(scene3d.objects.map((o) => [o.id, o.name]));
    for (const animation of animations) {
      reconcileItemTracks(
        animation.state,
        animation.animLinks,
        animation.legacyChannels,
        layerTree,
        linkedTracks,
        scene3dNames,
      );
    }

    return {
      ok: true,
      data: {
        name,
        layerTree,
        visuals,
        groupVisuals,
        shapes,
        boardView,
        boardSettings,
        timeline,
        animLinks,
        animations: animations.map((a) => ({
          id: a.id,
          name: a.name,
          state: a.state,
          animLinks: a.animLinks,
        })),
        activeAnimationId,
        audio,
        graph,
        colors,
        scene3d,
        vectorFx,
        objectProps,
        tags,
        dockingText,
      },
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Internal carrier for shape geometry during parsing (stripped before use). */
interface VisualGeom extends LayerVisualData {
  geom?: { x: number; y: number; width: number; height: number };
}

// ─── Item-track reconciliation (migration + import gate) ─────────────────────

/**
 * Bring a parsed timeline into the app's ITEM-TRACK model, in place:
 *
 *   - every SHAPE layer owns exactly ONE keyframe track (named after the
 *     layer, `owner` = layer name, ordered by the layer stack);
 *   - its keyframes carry value CHANNELS (x / y / rotation / scale / …);
 *   - every audio object keeps its linked clip track (after the item tracks);
 *   - anything else — legacy example tracks, orphaned or unlinked tracks —
 *     is DROPPED: tracks only exist as timeline representations of the
 *     processed objects (shapes + audio), never as free-standing examples.
 *
 * Legacy [anim] links (`anim track layer property`) stamp the property as
 * the channel of that track's unchanneled keyframes; multiple legacy tracks
 * bound to one layer merge into the layer's single track. Idempotent: a
 * document already in the model passes through unchanged.
 */
function reconcileItemTracks(
  timeline: TimelineState,
  animLinks: AnimLink[],
  legacyChannels: ReadonlyMap<string, string>,
  layerTree: LayerTreeState,
  audioTrackIds: ReadonlySet<string>,
  scene3dNames: ReadonlyMap<string, string>,
): void {
  // 1. legacy single-property links → stamp the channel onto unchanneled kfs
  for (const track of timeline.tracks) {
    const channel = legacyChannels.get(track.id);
    if (channel == null) continue;
    for (const kf of track.keyframes) {
      if (kf.channel == null) kf.channel = channel;
    }
  }

  // 2. surviving track per layer (the FIRST linked keyframe track wins;
  //    later links merge into it; a track claimed by another layer is never
  //    re-claimed — the duplicate link is dropped instead)
  const layerTracks = new Map<string, Track>();
  const dropTrackIds = new Set<string>();
  for (const link of animLinks) {
    const survivor = layerTracks.get(link.layerId);
    if (survivor) {
      if (survivor.id !== link.trackId) dropTrackIds.add(link.trackId);
      continue;
    }
    const track = timeline.tracks.find((t) => t.id === link.trackId);
    const claimed = [...layerTracks.values()].some((t) => t.id === link.trackId);
    if (track && track.type === "keyframe" && !claimed) {
      layerTracks.set(link.layerId, track);
    } else {
      dropTrackIds.add(link.trackId); // clip track / missing / double-claimed
    }
  }

  // 3. merge keyframes of dropped sibling tracks into each layer's survivor
  for (const trackId of dropTrackIds) {
    const isSurvivorElsewhere = [...layerTracks.values()].some((t) => t.id === trackId);
    if (isSurvivorElsewhere) continue;
    const dropped = timeline.tracks.find((t) => t.id === trackId);
    if (!dropped || dropped.type !== "keyframe") continue;
    const target = animLinks.find(
      (l) => l.trackId === trackId && layerTracks.get(l.layerId)?.id !== trackId,
    );
    const survivor = target ? layerTracks.get(target.layerId) : undefined;
    if (survivor) {
      for (const kf of dropped.keyframes) survivor.keyframes.push(structuredClone(kf));
    }
    // keyframe ids are counter-issued globally unique — merging is id-safe
  }

  // 4. build the desired track list: item tracks in LAYER order, then audio
  //    tracks in their current order; orphan/unlinked tracks are dropped
  let counter = timeline.nextId;
  const desired: Track[] = [];
  for (const node of layerTree.nodes) {
    if (node.kind !== "layer") continue;
    const survivor = layerTracks.get(node.id);
    if (survivor) {
      survivor.name = node.name;
      survivor.owner = node.name;
      desired.push(survivor);
    } else {
      counter += 1;
      desired.push({
        id: `tr${counter}`,
        name: node.name,
        type: "keyframe",
        owner: node.name,
        keyframes: [],
        clips: [],
        visible: true,
        locked: false,
        color: null,
      });
    }
  }
  for (const track of timeline.tracks) {
    if (track.type === "clip" && audioTrackIds.has(track.id)) desired.push(track);
  }
  // scene3d OBJECT tracks (owner "scene3d:{id}" — the owner key IS the
  // link): they follow the layer item tracks, named after their object;
  // tracks whose object no longer exists drop out (the writer pruned them
  // already — this only heals hand-edited documents)
  for (const track of timeline.tracks) {
    if (track.type !== "keyframe") continue;
    const owner = track.owner ?? "";
    if (!owner.startsWith("scene3d:")) continue;
    const objectId = owner.slice("scene3d:".length);
    const name = scene3dNames.get(objectId);
    if (name == null) continue;
    track.name = name;
    desired.push(track);
  }
  timeline.tracks = desired;
  timeline.nextId = counter;

  // 5. sort merged keyframes + rebuild the link list from the FINAL
  //    positional binding (one link per layer — including the tracks that
  //    were just created; dead/merged-away links drop out)
  for (const track of timeline.tracks) {
    if (track.type === "keyframe") {
      track.keyframes.sort((a, b) => a.time - b.time || 0);
    }
  }
  const finalTracks = timeline.tracks.filter(
    (t) => t.type === "keyframe" && !(t.owner ?? "").startsWith("scene3d:"),
  );
  const finalLayers = layerTree.nodes.filter((n) => n.kind === "layer");
  animLinks.length = 0;
  const linkCount = Math.min(finalTracks.length, finalLayers.length);
  for (let i = 0; i < linkCount; i++) {
    animLinks.push({ trackId: finalTracks[i].id, layerId: finalLayers[i].id });
  }
}

// ─── Node-graph codec ([graph] section) ──────────────────────────────────────

/**
 * Parse the [graph] section into a NodeGraphState and RECONCILE it with the
 * layer tree (the graph is DERIVED from the app's objects, like the item
 * tracks):
 *
 *   - every layer owns exactly ONE "shape" node (bound by
 *     `payload.layerId` — the stable identity; the 1:1 layer↔shape link
 *     resolves the shape — named after the layer); missing ones are created
 *     with cascading default positions, dead ones (no layer) and their
 *     links are dropped;
 *   - socket lists are NEVER persisted — they derive from the app's node
 *     KIND registry (a new animatable property appears in old documents
 *     automatically);
 *   - links reference "node:socket" endpoints; dead/type-mismatched links
 *     drop out; ids are re-issued deterministically.
 *
 * Idempotent: a document already in the model passes through unchanged.
 */
function parseGraphSection(
  entries: readonly DocumentEntry[] | undefined,
  layerTree: LayerTreeState,
): NodeGraphState {
  const state: NodeGraphState = {
    nodes: [],
    links: [],
    view: { panX: 0, panY: 0, zoom: 1 },
    settings: { ...DEFAULT_BOARD_SETTINGS },
    nextId: 0,
  };

  let counter = 0;

  if (entries) {
    for (const entry of entries) {
      const tokens = entry.tokens;
      const head = asWord(tokens[0]);
      switch (head) {
        case "view": {
          state.view = {
            panX: needNum(tokens[1], "view panX"),
            panY: needNum(tokens[2], "view panY"),
            zoom: needNum(tokens[3], "view zoom"),
          };
          break;
        }
        case "grid": {
          const mode = asWord(tokens[1]);
          if (mode !== "dots" && mode !== "lines" && mode !== "none") {
            throw new Error(`[graph] unknown grid mode "${String(mode)}"`);
          }
          state.settings.gridMode = mode;
          state.settings.gridSize = needNum(tokens[2], "grid size");
          state.settings.subGridDivisions = needNum(tokens[3], "grid subdivisions");
          break;
        }
        case "node": {
          const id = asStr(tokens[1]);
          const kind = asWord(tokens[2]) ?? asStr(tokens[2]);
          const name = asStr(tokens[3]);
          const x = needNum(tokens[4], "node x");
          const y = needNum(tokens[5], "node y");
          if (id == null || kind == null || name == null) {
            throw new Error(`[graph] malformed node line: ${entry.raw}`);
          }
          if (builderKindOf(kind)) {
            // BUILDER node (the application builder): ONE extra quoted
            // JSON token after name/x/y carries the whole payload — the
            // sockets rebuild from the builder kind registry at parse.
            const node: GraphNode = {
              id,
              kind,
              name,
              x,
              y,
              inputs: [],
              outputs: [],
              payload: {},
            };
            if (tokens.length > 6) {
              const raw = asStr(tokens[6]);
              if (raw == null || !raw.startsWith("{")) {
                throw new Error(`[graph] builder node payload must be a JSON object token: ${entry.raw}`);
              }
              let parsed: unknown;
              try {
                parsed = JSON.parse(raw);
              } catch {
                throw new Error(`[graph] malformed builder node payload: ${entry.raw}`);
              }
              if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
                throw new Error(`[graph] builder node payload must be a JSON object: ${entry.raw}`);
              }
              for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
                if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
                  node.payload[k] = v;
                }
              }
              if (tokens.length > 7) {
                throw new Error(`[graph] unexpected extra tokens on builder node: ${entry.raw}`);
              }
            }
            state.nodes.push(node);
            break;
          }
          if (kind !== "shape" && kind !== "value" && kind !== "math") {
            throw new Error(`[graph] unknown node kind "${kind}": ${entry.raw}`);
          }
          const node: GraphNode = {
            id,
            kind,
            name,
            x,
            y,
            inputs: [],
            outputs: [],
            payload: {},
          };
          let i = 6;
          while (i < tokens.length) {
            const mod = asWord(tokens[i]);
            switch (mod) {
              case "layer-id": {
                const lid = asWord(tokens[i + 1]) ?? asStr(tokens[i + 1]);
                if (lid == null) throw new Error(`[graph] layer-id must be an id: ${entry.raw}`);
                node.payload.layerId = lid;
                i += 2;
                break;
              }
              case "value": {
                const v = asNum(tokens[i + 1]);
                if (v == null) throw new Error(`[graph] value must be a number: ${entry.raw}`);
                node.payload.value = v;
                i += 2;
                break;
              }
              case "op": {
                const op = asWord(tokens[i + 1]);
                if (op == null || !isMathOp(op)) {
                  throw new Error(`[graph] unknown math op "${String(op)}": ${entry.raw}`);
                }
                node.payload.op = op;
                i += 2;
                break;
              }
              default:
                throw new Error(`[graph] unknown node modifier "${String(mod)}": ${entry.raw}`);
            }
          }
          state.nodes.push(node);
          break;
        }
        case "link": {
          // link "fromNode:fromSocket" "toNode:toSocket"
          const from = asStr(tokens[1]);
          const to = asStr(tokens[2]);
          if (from == null || to == null || !from.includes(":") || !to.includes(":")) {
            throw new Error(`[graph] malformed link line: ${entry.raw}`);
          }
          const [fromNodeId, fromSocket] = splitEndpoint(from);
          const [toNodeId, toSocket] = splitEndpoint(to);
          counter += 1;
          state.links.push({ id: `ln${counter}`, fromNodeId, fromSocket, toNodeId, toSocket });
          break;
        }
        default:
          throw new Error(`[graph] unexpected line: ${entry.raw}`);
      }
    }
  }

  // sockets derive from the kind registry (never persisted)
  state.nodes = state.nodes
    .map((n) => rebuildNodeSockets(n))
    .filter((n): n is GraphNode => n != null);

  reconcileGraphNodes(state, layerTree);
  return state;
}

/** Split a "node:socket" endpoint token (socket ids never contain ":"). */
function splitEndpoint(endpoint: string): [string, string] {
  const i = endpoint.indexOf(":");
  return [endpoint.slice(0, i), endpoint.slice(i + 1)];
}

/**
 * Bring the graph's SHAPE nodes into the derived-items invariant, in place:
 * one node per LAYER (bound by `payload.layerId` — the stable identity;
 * the 1:1 layer↔shape link resolves the shape), names mirroring their
 * layers, sockets refreshed from the registry. New layers gain a node at
 * a cascading position; dead shape nodes (no layer) and their links are
 * dropped. Dead links (unknown nodes/sockets after reconciliation, type
 * mismatches) drop out. Shared by the parse-time gate and the document
 * engine's ensureShapeNodes (same invariants, live engines).
 */
export function reconcileGraphNodes(state: NodeGraphState, layerTree: LayerTreeState): void {
  const layerNodes = layerTree.nodes.filter((n) => n.kind === "layer");
  const layerIds = new Set(layerNodes.map((n) => n.id));

  // 1. keep non-shape nodes as-is; shape nodes bound to a live layer keep
  //    their POSITION (the only user-authored part), name + sockets refresh
  const byLayerId = new Map<string, GraphNode>();
  const kept: GraphNode[] = [];
  for (const node of state.nodes) {
    if (node.kind !== "shape") {
      kept.push(node);
      continue;
    }
    const layerId = String(node.payload.layerId ?? "");
    if (!layerIds.has(layerId)) continue; // dead shape node — dropped
    if (byLayerId.has(layerId)) continue; // duplicate — first wins
    byLayerId.set(layerId, node);
    const layer = layerNodes.find((n) => n.id === layerId)!;
    const { inputs, outputs } = shapeNodeSockets();
    kept.push({
      ...node,
      name: layer.name,
      inputs,
      outputs,
    });
  }

  // 2. layers without a node gain one at a cascading default position
  //    (below the existing shape nodes)
  let created = 0;
  for (const layer of layerNodes) {
    if (byLayerId.has(layer.id)) continue;
    created += 1;
    const { inputs, outputs } = shapeNodeSockets();
    kept.push({
      id: "", // issued below — counter must stay above every parsed id
      kind: "shape",
      name: layer.name,
      x: 280,
      y: 40 + (byLayerId.size + created) * 150,
      inputs,
      outputs,
      payload: { layerId: layer.id },
    });
  }

  // 3. deterministic ids: keep parsed ids where present; issue the rest
  //    above the highest parsed counter (never renumber existing ids)
  let counter = state.nextId;
  const idOf = (node: GraphNode): string => {
    if (node.id.length > 0) return node.id;
    counter += 1;
    return `nd${counter}`;
  };
  state.nodes = kept.map((n) => ({ ...n, id: idOf(n) }));

  // 4. drop dead links (unknown endpoints after reconciliation)
  const nodeById = new Map(state.nodes.map((n) => [n.id, n]));
  state.links = state.links.filter((l) => {
    const from = nodeById.get(l.fromNodeId);
    const to = nodeById.get(l.toNodeId);
    if (!from || !to) return false;
    const fromSock = from.outputs.find((s) => s.id === l.fromSocket);
    const toSock = to.inputs.find((s) => s.id === l.toSocket);
    return fromSock != null && toSock != null && fromSock.type === toSock.type;
  });

  state.nextId = Math.max(counter, highestGraphId(state));
}

/** The highest nd/ln numeric suffix in the state (0 when none). */
function highestGraphId(state: NodeGraphState): number {
  let max = 0;
  for (const n of state.nodes) max = Math.max(max, Number(/^nd(\d+)$/.exec(n.id)?.[1] ?? 0));
  for (const l of state.links) max = Math.max(max, Number(/^ln(\d+)$/.exec(l.id)?.[1] ?? 0));
  return max;
}

// ─── Colors codec ([colors] section) ──────────────────────────────────────────

/**
 * Parse the [colors] section: nested brace blocks like [layers] —
 *
 *   palette "cp1" "Swatches" panel "d11" {
 *     swatch "sw1" "#d9ff66" icon "star"
 *     swatch "sw2" "#ffffff"
 *   }
 *
 * The `panel` ref is ADVISORY (the document engine's ensurePickerBindings
 * reconciles bindings with the live layout); swatch colors canonicalize
 * through the color foundation. The section is optional (absent = no
 * palettes — old documents boot without pickers; users add them).
 */
function parseColorsSection(entries: readonly DocumentEntry[] | undefined): ColorPalette[] {
  const palettes: ColorPalette[] = [];
  if (!entries) return palettes;
  let current: ColorPalette | null = null;

  for (const entry of entries) {
    const tokens = entry.tokens;
    const head = asWord(tokens[0]);
    const raw = entry.raw;

    if (head === "}") {
      if (current == null) throw new Error(`[colors] unbalanced "}": ${raw}`);
      current = null;
      continue;
    }

    if (head === "palette") {
      const id = asStr(tokens[1]);
      const name = asStr(tokens[2]);
      if (id == null || name == null) throw new Error(`[colors] malformed palette line: ${raw}`);
      const palette: ColorPalette = { id, name, swatches: [], panelId: null };
      let i = 3;
      while (i < tokens.length) {
        const mod = asWord(tokens[i]);
        if (mod === "panel") {
          const pid = asWord(tokens[i + 1]) ?? asStr(tokens[i + 1]);
          if (pid == null) throw new Error(`[colors] panel must be an id: ${raw}`);
          palette.panelId = pid;
          i += 2;
        } else if (mod === "{") {
          if (i !== tokens.length - 1) throw new Error(`[colors] "{" must be last: ${raw}`);
          current = palette;
          i += 1;
        } else {
          throw new Error(`[colors] unknown palette modifier "${String(mod)}": ${raw}`);
        }
      }
      palettes.push(palette);
      continue;
    }

    if (head === "swatch") {
      if (current == null) throw new Error(`[colors] swatch outside a palette: ${raw}`);
      const id = asStr(tokens[1]);
      const color = asStr(tokens[2]);
      if (id == null || color == null || normalizeHexColor(color) == null) {
        throw new Error(`[colors] malformed swatch line: ${raw}`);
      }
      const swatch: Swatch = { id, color: normalizeHexColor(color)!, icon: null };
      let i = 3;
      while (i < tokens.length) {
        const mod = asWord(tokens[i]);
        if (mod === "icon") {
          const icon = asWord(tokens[i + 1]) ?? asStr(tokens[i + 1]);
          if (icon == null) throw new Error(`[colors] icon must be an id: ${raw}`);
          swatch.icon = icon;
          i += 2;
        } else if (mod === "grad") {
          // gradient stops as one quoted "pos:hex;pos:hex" string — the
          // color foundation canonicalizes (sorted, clamped, 2–16 stops)
          const spec = asStr(tokens[i + 1]);
          if (spec == null) throw new Error(`[colors] grad must be a quoted stop list: ${raw}`);
          const stops: Array<{ position: number; color: string }> = [];
          for (const part of spec.split(";")) {
            const seg = part.trim();
            if (seg.length === 0) continue;
            const at = seg.lastIndexOf(":");
            if (at <= 0) throw new Error(`[colors] malformed grad stop "${seg}": ${raw}`);
            const position = Number(seg.slice(0, at));
            const hex = normalizeHexColor(seg.slice(at + 1));
            if (!Number.isFinite(position) || hex == null) {
              throw new Error(`[colors] malformed grad stop "${seg}": ${raw}`);
            }
            stops.push({ position, color: hex });
          }
          swatch.gradient = canonicalizeSwatchGradient(stops);
          i += 2;
        } else if (mod === "filltype") {
          // the saved fill MODE (solid / linear / radial) — defaults to
          // "linear" for gradient swatches when absent
          const fillType = asWord(tokens[i + 1]) ?? asStr(tokens[i + 1]);
          if (
            fillType !== "solid" && fillType !== "linear" && fillType !== "radial"
          ) {
            throw new Error(`[colors] unknown filltype "${String(fillType)}": ${raw}`);
          }
          swatch.fillType = fillType as Swatch["fillType"];
          i += 2;
        } else if (mod === "axis") {
          // the captured LOCAL gradient geometry — "s:x,y;e:x,y;c:x,y;r:0.5;re:x,y"
          const spec = asStr(tokens[i + 1]);
          if (spec == null) throw new Error(`[colors] axis must be a quoted geometry: ${raw}`);
          const axis: NonNullable<Swatch["fillAxis"]> = {};
          const point = (seg: string): { x: number; y: number } | null => {
            const [xs, ys] = seg.split(",");
            const x = Number(xs);
            const y = Number(ys);
            return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
          };
          for (const part of spec.split(";")) {
            const seg = part.trim();
            if (seg.length === 0) continue;
            const at = seg.indexOf(":");
            if (at <= 0) throw new Error(`[colors] malformed axis part "${seg}": ${raw}`);
            const k = seg.slice(0, at);
            const v = seg.slice(at + 1);
            if (k === "s") axis.start = point(v);
            else if (k === "e") axis.end = point(v);
            else if (k === "c") axis.center = point(v);
            else if (k === "re") axis.radiusEnd = point(v);
            else if (k === "r") {
              const r = Number(v);
              if (Number.isFinite(r)) axis.radius = r;
            } else {
              throw new Error(`[colors] unknown axis key "${k}": ${raw}`);
            }
          }
          swatch.fillAxis = axis;
          i += 2;
        } else {
          throw new Error(`[colors] unknown swatch modifier "${String(mod)}": ${raw}`);
        }
      }
      current.swatches.push(swatch);
      continue;
    }

    throw new Error(`[colors] unexpected line: ${raw}`);
  }
  if (current != null) throw new Error(`[colors] unbalanced braces (a palette was never closed)`);
  return palettes;
}

// ─── Scene-3D codec ([scene3d] section) ──────────────────────────────────────

/**
 * Parse the [scene3d] section through the world-3d foundation's own compact
 * codec (view + obj lines, order-insensitive). Absent/empty section = an
 * empty world with the default turntable (fresh installs / legacy docs).
 */
function parseScene3dSection(section: DocumentEntry[] | undefined): World3dState {
  const raw = (section ?? []).map((e) => e.raw).join("\n").trim();
  if (raw.length === 0) {
    const fresh = world3dFromCompactString("");
    if (!fresh.ok) throw new Error("[scene3d] internal: empty world failed to parse");
    return fresh.state;
  }
  const r = world3dFromCompactString(raw);
  if (!r.ok) {
    throw new Error(`[scene3d] ${typeof r.error === "string" ? r.error : "invalid world state"}`);
  }
  return r.state;
}

// ─── Vector-effects codec ([vectorfx] section) ──────────────────────────────────

/**
 * Parse the [vectorfx] section through the vector-graphics foundation's own
 * compact codec (fx + baked lines). Absent/empty section = empty stacks
 * (fresh installs / legacy docs). Effect stacks referencing unknown shapes
 * are KEPT — the app drops them when their shape is gone (RemoveShapeEffects).
 */
function parseVectorFxSection(section: DocumentEntry[] | undefined): VectorEffectsState {
  const raw = (section ?? []).map((e) => e.raw).join("\n").trim();
  if (raw.length === 0) {
    const fresh = vectorFxFromCompactString("");
    if (!fresh.ok) throw new Error("[vectorfx] internal: empty state failed to parse");
    return fresh.state;
  }
  const r = vectorFxFromCompactString(raw);
  if (!r.ok) throw new Error(`[vectorfx] ${r.error}`);
  return r.state;
}

/**
 * Parse the [tags] section through the tagging utility's compact codec.
 * Absent/empty section = a fresh empty tag space.
 */
function parseTagsSection(section: DocumentEntry[] | undefined): TagSpace {
  const raw = (section ?? []).map((e) => e.raw).join("\n").trim();
  const r = tagSpaceFromCompactString(raw);
  if (!r.ok) throw new Error(`[tags] ${r.error}`);
  return r.state;
}

/**
 * Parse the [objprops] section — one line per object:
 *   `objprops <family> <id> <key>=<value> …`
 * (family: scene3d | vector; values: shading/display/pathType words, fisheye
 * a number). Unknown keys/VALUES are ignored (forward compatible); a line
 * with no recognized key contributes nothing. Absent section = empty store.
 */
function parseObjectPropsSection(section: DocumentEntry[] | undefined): ObjectPropsState {
  const byObject: Record<string, ObjectVisualProps> = {};
  for (const entry of section ?? []) {
    const tokens = entry.tokens;
    if (asWord(tokens[0]) !== "objprops") throw new Error(`[objprops] unexpected line: ${entry.raw}`);
    const family = asWord(tokens[1]);
    const id = asWord(tokens[2]) ?? asStr(tokens[2]);
    if ((family !== "scene3d" && family !== "vector") || id == null) {
      throw new Error(`[objprops] malformed line: ${entry.raw}`);
    }
    const entry2: ObjectVisualProps = {};
    for (let i = 3; i < tokens.length; i++) {
      const pair = asWord(tokens[i]) ?? asStr(tokens[i]);
      if (pair == null || !pair.includes("=")) {
        throw new Error(`[objprops] expected key=value, got "${String(pair)}": ${entry.raw}`);
      }
      const eq = pair.indexOf("=");
      const key = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      switch (key) {
        case "shading":
          if (value === "smooth" || value === "flat") entry2.shading = value;
          break;
        case "display":
          if (value === "wireframe" || value === "solid" || value === "both") entry2.display = value;
          break;
        case "path":
          if (value === "straight" || value === "bezier") entry2.pathType = value;
          break;
        case "fisheye": {
          const n = Number(value);
          if (Number.isFinite(n)) entry2.fisheye = Math.max(0, Math.min(1, n));
          break;
        }
        default:
          break; // unknown key — ignored (forward compatible)
      }
    }
    if (Object.keys(entry2).length > 0) byObject[`${family}:${id}`] = entry2;
  }
  return { byObject };
}

// ─── Writer ──────────────────────────────────────────────────────────────────

/**
 * Build the canonical document text from live engine states. The board
 * items carry the geometry/colors; layer lines embed them next to the tree
 * structure so the document alone can rebuild every editor.
 */
export function buildGraphicsDocument(input: GraphicsDocumentInput): string {
  const b = new DocumentBuilder(GRAPHICS_DOCUMENT_FORMAT, GRAPHICS_DOCUMENT_VERSION);

  // ---- [meta] ----
  // the name is ALWAYS explicitly quoted — the builder's auto-quote leaves
  // single safe words bare, but the [meta] parser requires a quoted string
  b.section("meta");
  b.rawLine(`name ${q(input.name)}`);

  // ---- [layers] ----
  emitLayers(b, input);

  // ---- [board] ----
  b.section("board");
  b.line("view", round(input.boardView.panX), round(input.boardView.panY), round(input.boardView.zoom, 4));
  b.line(
    "grid", input.boardSettings.gridMode, input.boardSettings.gridSize, input.boardSettings.subGridDivisions,
  );
  b.line("snap", input.boardSettings.snapToGrid ? "on" : "off", input.boardSettings.snapToItems ? "on" : "off");
  b.line("transform", input.boardSettings.transformMode);
  b.line("pivot", input.boardSettings.selectionPivot);
  b.line("resize", input.boardSettings.allowRotation ? "on" : "off", input.boardSettings.allowResize ? "on" : "off");

  // ---- [animations] + per-animation [timeline.{id}] / [anim.{id}] ----
  // The MULTI-ANIMATION format: the [animations] section lists every whole
  // animation (id + name) and marks the ACTIVE one; each animation's own
  // timeline + track→layer links live in dot-namespaced sections. A document
  // with exactly one unnamed animation keeps the LEGACY [timeline]/[anim]
  // sections (older builds round-trip it) — anything more (or a custom name)
  // upgrades to the new format.
  const anims = input.animations ?? [
    { id: "an1", name: "Main", state: input.timeline, animLinks: [...input.animLinks] },
  ];
  const activeId = input.activeAnimationId ?? anims[0].id;
  const legacyShape =
    anims.length === 1 && anims[0].id === "an1" && anims[0].name === "Main";
  const layerIdsOut = new Set(input.layerTree.nodes.map((n) => n.id));
  if (legacyShape) {
    b.section("timeline");
    for (const line of timelineToCompactString(anims[0].state).trimEnd().split("\n")) {
      b.rawLine(line);
    }
    const trackIdsOut = new Set(anims[0].state.tracks.map((t) => t.id));
    const liveLinks = anims[0].animLinks.filter(
      (l) => trackIdsOut.has(l.trackId) && layerIdsOut.has(l.layerId),
    );
    if (liveLinks.length > 0) {
      b.section("anim");
      for (const link of liveLinks) {
        b.rawLine(`anim ${q(link.trackId)} ${q(link.layerId)}`);
      }
    }
  } else {
    b.section("animations");
    for (const animation of anims) {
      b.rawLine(`anim ${q(animation.id)} ${q(animation.name)}`);
    }
    b.rawLine(`active ${q(activeId)}`);
    for (const animation of anims) {
      b.section(`timeline.${animation.id}`);
      for (const line of timelineToCompactString(animation.state).trimEnd().split("\n")) {
        b.rawLine(line);
      }
      const trackIdsOut = new Set(animation.state.tracks.map((t) => t.id));
      const liveLinks = animation.animLinks.filter(
        (l) => trackIdsOut.has(l.trackId) && layerIdsOut.has(l.layerId),
      );
      if (liveLinks.length > 0) {
        b.section(`anim.${animation.id}`);
        for (const link of liveLinks) {
          b.rawLine(`anim ${q(link.trackId)} ${q(link.layerId)}`);
        }
      }
    }
  }

  // ---- [audio] (audio processed-objects; dead track links are skipped) ----
  // the track ids of EVERY animation form the validation union (an audio
  // clip track lives in whichever animation placed it)
  const trackIds = new Set<string>();
  for (const animation of anims) {
    for (const track of animation.state.tracks) trackIds.add(track.id);
  }
  const liveAudio = input.audio.filter((o) => trackIds.has(o.trackId));
  if (liveAudio.length > 0) {
    b.section("audio");
    for (const o of liveAudio) {
      const mods: string[] = ["track", o.trackId];
      if (o.volume !== 100) mods.push("volume", String(o.volume));
      if (o.pitch !== 100) mods.push("pitch", String(o.pitch));
      if (o.muted) mods.push("muted");
      if (o.peaks.length > 0) mods.push("peaks", q(o.peaks.join(",")));
      b.rawLine(`audio ${q(o.id)} ${q(o.name)} ${round(o.duration, 2)} ${mods.join(" ")}`);
    }
  }

  // ---- [graph] (nodes graph; sockets derive from the kind registry on
  //      parse, so only kinds/names/positions/payloads/links persist) ----
  const nodeIds = new Set(input.graph.nodes.map((n) => n.id));
  const liveGraphLinks = input.graph.links.filter(
    (l) => nodeIds.has(l.fromNodeId) && nodeIds.has(l.toNodeId),
  );
  if (input.graph.nodes.length > 0 || liveGraphLinks.length > 0) {
    b.section("graph");
    b.rawLine(
      `view ${round(input.graph.view.panX)} ${round(input.graph.view.panY)} ${round(input.graph.view.zoom, 4)}`,
    );
    b.rawLine(
      `grid ${input.graph.settings.gridMode} ${input.graph.settings.gridSize} ${input.graph.settings.subGridDivisions}`,
    );
    for (const node of input.graph.nodes) {
      const mods: string[] = [];
      if (node.kind === "shape" && node.payload.layerId != null) {
        mods.push("layer-id", q(String(node.payload.layerId)));
      } else if (node.kind === "value" && node.payload.value != null) {
        mods.push("value", String(round(Number(node.payload.value), 4)));
      } else if (node.kind === "math" && node.payload.op != null) {
        mods.push("op", String(node.payload.op));
      } else if (builderKindOf(node.kind) && Object.keys(node.payload).length > 0) {
        // BUILDER node payload: ONE quoted JSON token (compact — a single
        // tokenizer token; sockets rebuild from the kind registry on parse)
        mods.push(q(JSON.stringify(node.payload)));
      }
      b.rawLine(
        `node ${q(node.id)} ${node.kind} ${q(node.name)} ${round(node.x)} ${round(node.y)}${mods.length ? " " + mods.join(" ") : ""}`,
      );
    }
    for (const link of liveGraphLinks) {
      b.rawLine(`link ${q(`${link.fromNodeId}:${link.fromSocket}`)} ${q(`${link.toNodeId}:${link.toSocket}`)}`);
    }
  }

  // ---- [colors] (palettes/swatches; dead panel refs are skipped) ----
  if (input.colors.length > 0) {
    b.section("colors");
    for (const palette of input.colors) {
      const mods: string[] = [];
      if (palette.panelId != null) mods.push("panel", q(palette.panelId));
      b.rawLine(`palette ${q(palette.id)} ${q(palette.name)}${mods.length ? " " + mods.join(" ") : ""} {`);
      for (const swatch of palette.swatches) {
        let smods = swatch.icon != null ? ` icon ${q(swatch.icon)}` : "";
        if (swatch.gradient != null && swatch.gradient.length >= 2) {
          const stops = swatch.gradient.map((s) => `${s.position}:${s.color}`).join(";");
          smods += ` grad ${q(stops)}`;
          // the saved fill MODE (solid / linear / radial — auto-determined
          // from the fill the swatch was saved from; future modes plug in)
          const fillType = swatch.fillType ?? "linear";
          if (fillType !== "linear") smods += ` filltype ${q(fillType)}`;
          // the captured LOCAL geometry — the gradient points' local
          // positions (linear axis endpoints / radial center+radius end)
          const ax = swatch.fillAxis;
          if (ax != null) {
            const parts: string[] = [];
            if (ax.start != null) parts.push(`s:${ax.start.x},${ax.start.y}`);
            if (ax.end != null) parts.push(`e:${ax.end.x},${ax.end.y}`);
            if (ax.center != null) parts.push(`c:${ax.center.x},${ax.center.y}`);
            if (ax.radius != null) parts.push(`r:${ax.radius}`);
            if (ax.radiusEnd != null) parts.push(`re:${ax.radiusEnd.x},${ax.radiusEnd.y}`);
            if (parts.length > 0) smods += ` axis ${q(parts.join(";"))}`;
          }
        }
        b.rawLine(`  swatch ${q(swatch.id)} ${q(swatch.color)}${smods}`);
      }
      b.rawLine(`}`);
    }
  }

  // ---- [scene3d] (the 3D world: unordered scene tree + turntable camera;
  //      the world-3d foundation's own compact codec, emitted in
  //      deterministic name order for stable diffs) ----
  if (input.scene3d.objects.length > 0 || input.scene3d.view.ortho) {
    b.section("scene3d");
    for (const line of world3dToCompactString(input.scene3d).trimEnd().split("\n")) {
      b.rawLine(line);
    }
  }

  // ---- [vectorfx] (per-shape effect stacks + baked outlines; the
  //      vector-graphics foundation's own compact codec; dead shape ids
  //      are skipped so deleted shapes drop out of the document) ----
  const liveShapeIds = new Set(input.boardItems.map((item) => item.id));
  const hasLiveFx = Object.entries(input.vectorFx.byShape).some(
    ([shapeId, stack]) => stack.length > 0 && liveShapeIds.has(shapeId),
  );
  const hasLiveBaked = Object.entries(input.vectorFx.baked).some(
    ([shapeId, polys]) => polys.length > 0 && liveShapeIds.has(shapeId),
  );
  if (hasLiveFx || hasLiveBaked) {
    const filtered: VectorEffectsState = {
      byShape: Object.fromEntries(
        Object.entries(input.vectorFx.byShape).filter(([id, stack]) => stack.length > 0 && liveShapeIds.has(id)),
      ),
      baked: Object.fromEntries(
        Object.entries(input.vectorFx.baked).filter(([id, polys]) => polys.length > 0 && liveShapeIds.has(id)),
      ),
      nextId: input.vectorFx.nextId,
    };
    b.section("vectorfx");
    for (const line of vectorFxToCompactString(filtered).trimEnd().split("\n")) {
      b.rawLine(line);
    }
  }

  // ---- [objprops] (per-object visual/authoring props; entries whose object
  //      no longer exists are dropped so deleted objects fall out) ----
  const liveObjPropIds = new Set<string>([
    ...input.scene3d.objects.map((o) => `scene3d:${o.id}`),
    ...input.boardItems.map((item) => `vector:${item.id}`),
  ]);
  const liveObjProps = Object.fromEntries(
    Object.entries(input.objectProps.byObject).filter(
      ([key, entry]) => Object.keys(entry).length > 0 && liveObjPropIds.has(key),
    ),
  );
  if (Object.keys(liveObjProps).length > 0) {
    b.section("objprops");
    for (const [key, entry] of Object.entries(liveObjProps)) {
      const at = key.indexOf(":");
      const mods: string[] = [];
      if (entry.shading != null) mods.push(`shading=${entry.shading}`);
      if (entry.display != null) mods.push(`display=${entry.display}`);
      if (entry.pathType != null) mods.push(`path=${entry.pathType}`);
      if (entry.fisheye != null) mods.push(`fisheye=${round(entry.fisheye, 3)}`);
      b.rawLine(`objprops ${key.slice(0, at)} ${q(key.slice(at + 1))}${mods.length ? " " + mods.join(" ") : ""}`);
    }
  }

  // ---- [tags] (the tagging utility's compact codec; entity ids that no
  //      longer exist are dropped so deleted objects fall out) ----
  const liveEntityIds = new Set<string>([
    ...input.boardItems.map((item) => item.id),
    ...input.layerTree.nodes.map((n) => n.id),
    ...input.scene3d.objects.map((o) => o.id),
  ]);
  const filteredTags: TagSpace = {
    tags: input.tags.tags,
    byEntity: Object.fromEntries(
      Object.entries(input.tags.byEntity).filter(([entity, tags]) => tags.length > 0 && liveEntityIds.has(entity)),
    ),
    nextId: input.tags.nextId,
  };
  if (filteredTags.tags.length > 0 || Object.keys(filteredTags.byEntity).length > 0) {
    b.section("tags");
    for (const line of tagSpaceToCompactString(filteredTags).trimEnd().split("\n")) {
      b.rawLine(line);
    }
  }

  // ---- [docking] ----
  const docking = input.dockingText.trim();
  if (docking.length > 0) {
    b.section("docking");
    for (const line of docking.split("\n")) {
      b.rawLine(line);
    }
  }

  return b.toString();
}

function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** Quote helper matching the builder's auto-quote (always explicit here). */
function q(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Write the [layers] section with proper indentation. */
function emitLayers(b: DocumentBuilder, input: GraphicsDocumentInput): void {
  b.section("layers");
  // the id counter rides the section head — a reload never reissues an id
  // even when the highest-numbered layer was deleted before the save
  b.rawLine(`counter ${input.layerTree.nextId}`);
  const write = (node: LayerNode, depth: number): void => {
    const pad = "  ".repeat(depth);
    if (node.kind === "group") {
      const groupVisual = input.groupVisuals.get(node.id);
      const mods: string[] = [];
      if (!node.expanded) mods.push("collapsed");
      if (groupVisual && groupVisual.opacity !== 100) mods.push("opacity", String(groupVisual.opacity));
      if (groupVisual && groupVisual.blendMode !== "source-over") mods.push("blend", groupVisual.blendMode);
      if (groupVisual?.labels.length) mods.push("tags", q(groupVisual.labels.join(",")));
      if (groupVisual?.colorTag) mods.push("tag", q(groupVisual.colorTag));
      b.rawLine(`${pad}group ${q(node.id)} ${q(node.name)}${mods.length ? " " + mods.join(" ") : ""} {`);
      for (const child of input.layerTree.nodes.filter((n) => n.parentId === node.id)) {
        write(child, depth + 1);
      }
      b.rawLine(`${pad}}`);
      return;
    }
    const visual = input.visuals.get(node.id);
    const parts: string[] = [`${pad}layer ${q(node.id)} ${q(node.name)}`];
    if (visual) {
      const shape = input.boardItems.find((it) => it.id === visual.shapeId) ?? null;
      parts.push(`shape ${visual.shapeType}`);
      parts.push(String(shape ? round(shape.x) : 0), String(shape ? round(shape.y) : 0));
      // compact "WxH" single token (matches the documented format)
      const w = shape ? round(shape.width) : 90;
      const h = shape ? round(shape.height) : 90;
      parts.push(`${w}x${h}`);
      if (shape && shape.rotation !== 0) parts.push("rot", String(round(shape.rotation)));
      parts.push("color", q(shape ? shape.color : "#D9FF66"));
      if (shape?.gradient && shape.gradient.length > 0) {
        parts.push("grad", String(shape.gradient.length));
        for (let gi = 0; gi < shape.gradient.length; gi++) {
          const stop = shape.gradient[gi];
          parts.push(stop.id ?? `gs${gi}`, String(round(stop.position)), q(stop.color));
        }
      }
      // shading + gradient geometry — only when they differ from the
      // defaults (absent derives: >= 2 stops -> linear, else solid)
      if (shape) {
        const derivedShading = shape.gradient && shape.gradient.length >= 2 ? "linear" : "solid";
        if (shape.shading != null && shape.shading !== derivedShading) {
          parts.push("shading", q(shape.shading));
        }
        const gs = shape.gradientStart ?? DEFAULT_GRADIENT_AXIS_START;
        const ge = shape.gradientEnd ?? DEFAULT_GRADIENT_AXIS_END;
        if (
          gs.x !== DEFAULT_GRADIENT_AXIS_START.x || gs.y !== DEFAULT_GRADIENT_AXIS_START.y ||
          ge.x !== DEFAULT_GRADIENT_AXIS_END.x || ge.y !== DEFAULT_GRADIENT_AXIS_END.y
        ) {
          parts.push(
            "gaxis",
            String(round(gs.x, 3)), String(round(gs.y, 3)),
            String(round(ge.x, 3)), String(round(ge.y, 3)),
          );
        }
        const gc = shape.gradientCenter ?? DEFAULT_GRADIENT_CENTER;
        if (gc.x !== DEFAULT_GRADIENT_CENTER.x || gc.y !== DEFAULT_GRADIENT_CENTER.y) {
          parts.push("grad-center", String(round(gc.x, 3)), String(round(gc.y, 3)));
        }
        if ((shape.gradientRadius ?? DEFAULT_GRADIENT_RADIUS) !== DEFAULT_GRADIENT_RADIUS) {
          parts.push("grad-radius", String(round(shape.gradientRadius ?? DEFAULT_GRADIENT_RADIUS, 3)));
        }
        // the FREE radius-end handle (stored with the derived radius by
        // every free drag — the radius line follows this point)
        if (shape.gradientRadiusEnd != null) {
          parts.push(
            "grad-radius-end",
            String(round(shape.gradientRadiusEnd.x, 3)),
            String(round(shape.gradientRadiusEnd.y, 3)),
          );
        }
      }
      if (visual.shapeId !== node.id) parts.push("shape-id", visual.shapeId);
      if (!visual.visible) parts.push("hidden");
      if (visual.locked) parts.push("locked");
      if (visual.opacity !== 100) parts.push("opacity", String(visual.opacity));
      if (visual.blendMode !== "source-over") parts.push("blend", visual.blendMode);
      if (visual.labels.length > 0) parts.push("tags", q(visual.labels.join(",")));
      if (visual.colorTag) parts.push("tag", q(visual.colorTag));
    }
    b.rawLine(parts.join(" "));
  };
  for (const root of input.layerTree.nodes.filter((n) => n.parentId === null)) {
    write(root, 0);
  }
}

// ─── The default document ────────────────────────────────────────────────────

/**
 * The document a fresh application boots from — the single seed that
 * replaces the former fixed board/timeline/layout seeds. Everything the
 * app edits is defined here: the layer stack (with the demo artwork), the
 * board view state, the timeline and the docking layout.
 */
export const DEFAULT_GRAPHICS_DOCUMENT = `!graphics v1

[meta]
name "Untitled Artwork"

[layers]
layer "ly5" "Note" shape rect 180 100 140x90 color "#FFD8A8" opacity 60 tags "note" tag "#fbc02d"
group "gr1" "Artwork" tag "#7b1fa2" opacity 90 {
  layer "ly2" "Circle" shape circle 60 -60 100x100 color "#B9A0FF" opacity 80
  layer "ly3" "Triangle" shape triangle -40 80 110x100 color "#8FE3A5" tags "shape,green" tag "#388e3c"
  layer "ly4" "Rect" shape rect -120 -40 120x90 color "#D9FF66" tags "shape" tag "#fbc02d"
}
layer "ly1" "Background" shape rect 0 0 560x330 color "#FFFFFF" locked tag "#607d8b"

[board]
view 350 210 1
grid dots 40 4
snap off off
transform global
pivot center
resize on on

[timeline]
timeline 10 0 false false 1 0 100 20
track "tr1" "Note" keyframe owner "Note" {
  kf "kf2" 0 180 linear x
  kf "kf3" 4 260 ease x
  kf "kf4" 8 180 linear x
}
track "tr5" "Circle" keyframe owner "Circle" {
  kf "kf6" 0 80 linear opacity
  kf "kf7" 5 20 linear opacity
  kf "kf8" 10 80 linear opacity
}
track "tr9" "Triangle" keyframe owner "Triangle" {
  kf "kf10" 0 0 linear rotation
  kf "kf11" 5 90 ease-in rotation
  kf "kf12" 10 0 ease-out rotation
}
track "tr13" "Rect" keyframe owner "Rect" {
}
track "tr14" "Background" keyframe owner "Background" {
}
track "tr15" "Demo Audio" clip owner "Audio" {
  clip "cl16" 1 8.5 "Demo Audio" color "#66D9C2"
  kf "kf17" 1 100 linear volume
  kf "kf18" 4.5 55 ease volume
  kf "kf19" 8.4 90 ease-out volume
}

[anim]
anim "tr1" "ly5"
anim "tr5" "ly2"
anim "tr9" "ly3"
anim "tr13" "ly4"
anim "tr14" "ly1"

[audio]
audio "au1" "Demo Audio" 7.5 track "tr15" volume 80 peaks "0,8,22,41,38,25,12,5,9,30,52,66,58,40,22,10,4,7,18,44,61,70,63,47,28,14,6,3,8,26,49,64,59,44,26,12,5,2,6,20,42,58,66,60,48,30,16,7,3,1,5,16,38,55,62,57,45,29,15,6,2,4,12,32,50,60,54,42,26,13,5,2,6,14,28,40,36,24,12"

[graph]
view 0 0 1
grid dots 40 4
node "nd1" "value" "Scale 1.6" -220 150 value 1.6
node "nd2" "shape" "Background" 60 20 layer-id "ly1"
node "nd3" "shape" "Rect" 60 220 layer-id "ly4"
node "nd4" "shape" "Triangle" 60 420 layer-id "ly3"
node "nd5" "shape" "Circle" 300 120 layer-id "ly2"
node "nd6" "shape" "Note" 300 320 layer-id "ly5"
link "nd1:value" "nd5:scale"

[colors]
palette "cp1" "Swatches" panel "d10" {
  swatch "sw1" "#d9ff66" icon "star"
  swatch "sw2" "#b9a0ff" icon "heart"
  swatch "sw3" "#ff858b"
  swatch "sw4" "#8fe3a5" icon "check"
  swatch "sw5" "#ffd36b"
  swatch "sw6" "#ffd8a8"
  swatch "sw7" "#66d9c2" icon "bolt"
  swatch "sw8" "#ffffff"
  swatch "sw9" "#101014"
}
palette "cp2" "Palette" panel "d11" {
  swatch "sw10" "#ff4d4d"
  swatch "sw11" "#ff9a4d"
  swatch "sw12" "#ffd24d"
  swatch "sw13" "#8bd94d"
  swatch "sw14" "#4dd9a0"
  swatch "sw15" "#4dc7ff"
  swatch "sw16" "#4d6bff"
  swatch "sw17" "#9a4dff"
  swatch "sw18" "#ff4dd2"
}

[scene3d]
view 45 30 14 0 0 0 50 persp
obj "so1" empty "Stage" pos 0 0 0 size 1.4 1.4 1.4
obj "so2" cube "Cube" parent "so1" pos -2.2 0.8 1 color "#B9A0FF" rot 0 18 0 array "sm1" 3 2.6 0 0
obj "so3" torus "Torus" parent "so2" pos 0 0 1.4 size 1.2 1.2 0.44 color "#D9FF66" rot 42 0 0
obj "so4" sphere "Sphere" parent "so1" pos 1.9 -1.1 1.1 size 2.2 2.2 2.2 color "#8FE3A5"
obj "so5" cylinder "Column" parent "so1" pos 2.4 2.6 1.5 size 1.2 1.2 3 color "#FFD8A8"
obj "so6" cone "Cone" parent "so1" pos -1.2 -2.4 1 color "#FF858B"
obj "so7" plane "Ground Patch" parent "so1" pos 0 0 0.002 size 9 7 0.01 color "#4A5160"

[vectorfx]
fx "ly2" "ve1" array 4 150 0 12 0
fx "ly4" "ve2" fisheye 0 0 150 0.7

[docking]
col {
  row {
    tabs {
      panel "Layers" layers min:220x0
      panel "3D Modifiers" scene-modifiers min:230x0
    }
    tabs {
      panel "Board" board min:280x240
      panel "Vector Effects" vector-effects min:230x0
    }
  }
  row {
    panel "Scene Tree" scene-tree min:200x0
    panel "3D Viewport" scene-3d min:280x260
  }
  row {
    panel "Animation" track-editor min:320x240
    panel "Graph" node-graph min:280x240
  }
  row {
    tabs {
      panel "Swatches" color-picker min:220x200
      panel "Palette" color-picker min:220x200
    }
    tabs {
      panel "Color Wheel" color-wheel min:220x240
      panel "Color Fills" color-fills min:260x220
      panel "Color Circle" color-circle min:260x260
    }
  }
}
`;

/** The default docking layout (the [docking] section of the default document). */
export function defaultDockLayout(): DockLayout {
  const r = parseGraphicsDocument(DEFAULT_GRAPHICS_DOCUMENT);
  if (r.ok && r.data.dockingText.trim().length > 0) {
    try {
      return parseDockTree(r.data.dockingText);
    } catch {
      /* fall through to the minimal fallback below */
    }
  }
  return parseDockTree('col { panel "Board" board }');
}

/**
 * One-time LAYOUT MIGRATION for the effects-feature release: documents saved
 * before the 3D-modifiers / vector-effects panels existed carry no dock for
 * them. The migration ensures both panels are reachable — the first "layers"
 * panel becomes a tabs group shared with "3D Modifiers", and the first
 * "board" panel becomes a tabs group shared with "Vector Effects" (the
 * user's own layout is otherwise preserved verbatim). Idempotent: layouts
 * that already contain the panels pass through unchanged.
 */
export function migrateDockLayoutForEffects(layout: DockLayout): { layout: DockLayout; changed: boolean } {
  const findPanels = (node: DockNode, out: DockNode[]): void => {
    if (node.type === "panel") out.push(node);
    else if (node.type === "row" || node.type === "col" || node.type === "tabs") {
      for (const child of node.children) findPanels(child, out);
    } else if (node.type === "embed") {
      if (node.centerNode) findPanels(node.centerNode, out);
      for (const zone of [node.zones.top, node.zones.bottom, node.zones.left, node.zones.right]) {
        if (zone) findPanels(zone, out);
      }
    }
  };
  const panels: DockNode[] = [];
  findPanels(layout.root, panels);
  const hasModifiers = panels.some((p) => p.type === "panel" && p.contentType === "scene-modifiers");
  const hasVector = panels.some((p) => p.type === "panel" && p.contentType === "vector-effects");

  const wrapWithTab = (contentType: ContentType, newLabel: string, newContentType: string): boolean => {
    // find the container holding the first panel of `contentType`
    const containers: Array<RowNode | ColNode | TabsNode | EmbedNode> = [];
    const collect = (node: DockNode): void => {
      if (node.type === "row" || node.type === "col" || node.type === "tabs") {
        containers.push(node);
        for (const child of node.children) collect(child);
      } else if (node.type === "embed") {
        if (node.centerNode) collect(node.centerNode);
        for (const zone of [node.zones.top, node.zones.bottom, node.zones.left, node.zones.right]) {
          if (zone) collect(zone);
        }
      }
    };
    collect(layout.root);
    for (const container of containers) {
      const children = container.type === "embed"
        ? null // embed zones hold ONE node each — handled by the zone recursion
        : container.children;
      if (!children) continue;
      const at = children.findIndex(
        (c) => c.type === "panel" && c.contentType === contentType,
      );
      if (at < 0) continue;
      const original = children[at];
      layout.nextId += 1;
      const tabs: TabsNode = {
        id: `d${layout.nextId}`,
        type: "tabs",
        flexGrow: original.flexGrow,
        minW: original.minW,
        minH: original.minH,
        collapsed: false,
        children: [
          original,
          {
            id: `d${++layout.nextId}`,
            type: "panel",
            flexGrow: 1,
            minW: 230,
            minH: 0,
            collapsed: false,
            label: newLabel,
            contentType: newContentType as ContentType,
          },
        ],
        activeTab: 0,
        barSide: "top",
        label: newLabel,
        contentType: "group",
      };
      children[at] = tabs;
      return true;
    }
    return false;
  };

  let changed = false;
  if (!hasModifiers) changed = wrapWithTab("layers", "3D Modifiers", "scene-modifiers") || changed;
  if (!hasVector) changed = wrapWithTab("board", "Vector Effects", "vector-effects") || changed;
  return { layout, changed };
}

/** Parse the (fixed) default document — throws only if the default itself
 *  is corrupt (a programming error, caught by the module's own checks). */
export function mustParseDefaultDocument(): GraphicsDocumentData {
  const r = parseGraphicsDocument(DEFAULT_GRAPHICS_DOCUMENT);
  if (!r.ok) throw new Error(`default document failed to parse: ${r.error}`);
  return r.data;
}
