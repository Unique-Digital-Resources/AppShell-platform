/**
 * Application Domain Engine — Animatable Property Registry
 * ==========================================================
 * The app's ANIMATABLE PROPERTY REGISTRIES (shapes + audio) as a LEAF
 * module: every animated property definition (key / label / authored-value
 * reader / override applier) lives here so the graphics-document codec,
 * the node-graph engine (shape-node sockets) and the document engine's
 * animation evaluation all share ONE registry without import cycles
 * (future props plug in here, not in the mediation code).
 *
 * Extracted from graphics-document.ts (which re-exports it — existing
 * importers keep working).
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine).
 */

import {
  hexToRgb,
  hslToRgb,
  rgbToHex,
  rgbToHsl,
  type SceneObject,
  type ShapeItem,
} from "@shared/domain-foundation";
import type { AudioObject } from "./audio-engine";
import type { ObjectVisualProps } from "./object-props-engine";

/** Animated shape properties a timeline track can drive (app domain).
 *  COLOR IS A GROUP, not a unit: its value is formed by the sibling
 *  sub-channels "hue" / "lightness" / "contrast" / "alpha" (they read from
 *  and compose onto the effective fill color — the document engine seeds
 *  the `AnimOverride.color` composition buffer from the authored fill
 *  before applying them); "alpha" is the fill's 0–1 transparency (it
 *  composes onto the layer's 0–100 opacity). There is NO raw composed-fill
 *  "color" channel anymore — the group model owns the color everywhere
 *  (animation system, object-properties dock, track editor). */
export type AnimProperty =
  | "x"
  | "y"
  | "rotation"
  | "scale"
  | "opacity"
  | "hue"
  | "lightness"
  | "contrast"
  | "alpha";

export const ANIM_PROPERTIES: readonly AnimProperty[] = [
  "x",
  "y",
  "rotation",
  "scale",
  "opacity",
  "hue",
  "lightness",
  "contrast",
  "alpha",
];

/** A track → layer animation link (the [anim] section). The animated
 *  PROPERTY lives on each keyframe's `channel` — one item track carries the
 *  keyframes of every animated property of its item. */
export interface AnimLink {
  trackId: string;
  layerId: string;
}

/** Definition of ONE animatable item property. Shapes are the app's
 *  processed objects; every authored property can grow an entry here (the
 *  document engine seeds keyframes from `readValue` and applies animated
 *  values through `applyOverride` — future props plug in without touching
 *  the mediation code). */
export interface AnimatablePropertyDef {
  key: AnimProperty;
  /** Display label (track names, commands, menus, node sockets). */
  label: string;
  /** The property's current AUTHORED value for a layer (keyframe seed). */
  readValue(visual: { opacity: number }, shape: ShapeItem | undefined): number;
  /** Apply an animated value onto a view-level override record. */
  applyOverride(target: AnimOverride, value: number): void;
}

/** View-level animated override for one shape (render + interaction only —
 *  authored geometry stays in the board state; see the board view contract). */
export interface AnimOverride {
  x?: number;
  y?: number;
  rotation?: number;
  /** Uniform size multiplier around the item pivot (1 = authored size). */
  scale?: number;
  /** 0–100 (overrides the layer visual's opacity for rendering). */
  opacity?: number;
  /** Canonical "#rrggbb" — the COLOR GROUP's composition BUFFER: the doc
   *  engine seeds it from the authored fill and the hue/lightness/contrast
   *  units compose onto it (no "color" channel exists; the composed result
   *  overrides the shape's fill for rendering). */
  color?: string;
  /** Per-GRADIENT-STOP animated units keyed by stop id (the
   *  "gradient.{stopId}.{prop}" channels compose here; the authored stops
   *  stay in the board state — {@link shapeGradientAnimOverrideOf} in the
   *  doc engine composes the renderable stop list). */
  gradient?: Record<string, GradientStopOverride>;
}

/** The app's animatable property registry ("every prop in future"). */
export const ANIMATABLE_PROPERTIES: readonly AnimatablePropertyDef[] = [
  { key: "x", label: "X", readValue: (_v, s) => s?.x ?? 0, applyOverride: (t, v) => { t.x = v; } },
  { key: "y", label: "Y", readValue: (_v, s) => s?.y ?? 0, applyOverride: (t, v) => { t.y = v; } },
  { key: "rotation", label: "Rotation", readValue: (_v, s) => s?.rotation ?? 0, applyOverride: (t, v) => { t.rotation = v; } },
  { key: "scale", label: "Scale", readValue: () => 1, applyOverride: (t, v) => { t.scale = v; } },
  { key: "opacity", label: "Opacity", readValue: (v) => v.opacity, applyOverride: (t, x) => { t.opacity = x; } },
  {
    key: "hue",
    label: "Hue",
    // the fill's hue in degrees (0–360), read from the AUTHORED color — a
    // re-record reads the composed override color instead (doc engine)
    readValue: (_v, s) => rgbToHsl(hexToRgb(s?.color ?? "#000000")).h,
    // composes on `t.color` — the doc engine SEEDS it (the authored fill)
    // before hue applies
    applyOverride: (t, v) => {
      const hsl = rgbToHsl(hexToRgb(t.color ?? "#000000"));
      t.color = rgbToHex(hslToRgb({ ...hsl, h: v }));
    },
  },
  {
    key: "lightness",
    label: "Lightness",
    // the fill's lightness in percent (0–100)
    readValue: (_v, s) => rgbToHsl(hexToRgb(s?.color ?? "#000000")).l * 100,
    applyOverride: (t, v) => {
      const hsl = rgbToHsl(hexToRgb(t.color ?? "#000000"));
      t.color = rgbToHex(hslToRgb({ ...hsl, l: Math.max(0, Math.min(1, v / 100)) }));
    },
  },
  {
    key: "contrast",
    label: "Contrast",
    // contrast is a RELATIVE adjustment (not recoverable from a color) —
    // the neutral 50 is its authored/seed value, like the color store
    readValue: () => 50,
    applyOverride: (t, v) => {
      const hsl = rgbToHsl(hexToRgb(t.color ?? "#000000"));
      const c = (v - 50) / 50; // −1..1 around neutral
      const l = c > 0 ? hsl.l + c * (1 - hsl.l) : hsl.l * (1 + c);
      t.color = rgbToHex(hslToRgb({ ...hsl, l: Math.max(0, Math.min(1, l)) }));
    },
  },
  {
    key: "alpha",
    label: "Alpha",
    // the fill's transparency 0–1, read from the layer visual's opacity
    readValue: (v) => v.opacity / 100,
    applyOverride: (t, v) => { t.opacity = v * 100; },
  },
];

/** The CANONICAL channel application order: the Color GROUP's units first
 *  (hue / lightness / contrast compose on the seeded override color), then
 *  the transform/opacity channels. GRADIENT channels (see
 *  {@link parseGradientChannel}) are NOT listed — the document engine sorts
 *  them after these, grouped by stop id in first-seen order, units in the
 *  {@link GRADIENT_STOP_PROPS} order. Channels not in the list keep their
 *  insertion order AFTER these. */
export const ANIM_CHANNEL_ORDER: readonly string[] = [
  "hue",
  "lightness",
  "contrast",
  "alpha",
  "x",
  "y",
  "rotation",
  "scale",
  "opacity",
];

// ─── Gradient channels (per gradient stop: the Color group + Local Position) ─

/** The animatable units of ONE gradient stop. The stop's POSITION is the
 *  known LOCAL POSITION GROUP of units x and y (the point's place in the
 *  shape's local normalized space — exactly where the board's gradient
 *  gizmo renders it; the 0..1 axis parameter the ramp and the painter use
 *  is DERIVED from it by projecting onto the gradient axis); the rest are
 *  the Color GROUP's units composing onto THAT stop's color (alpha stays
 *  a separate 0–1 value — the domain's stops carry no authored alpha, so
 *  1 is the baseline). */
export type GradientStopProp = "position.x" | "position.y" | "hue" | "lightness" | "contrast" | "alpha";

/** The canonical per-stop unit order (application + display). */
export const GRADIENT_STOP_PROPS: readonly GradientStopProp[] = [
  "position.x",
  "position.y",
  "hue",
  "lightness",
  "contrast",
  "alpha",
];

/** The channel key of one gradient stop's unit:
 *  `gradient.{stopId}.{prop}` (stop ids are the gradient gizmo's stable
 *  stop identities — "gs{n}" or the index-derived fallback keys; the
 *  position units spell "position.x"/"position.y" — the LAST dot still
 *  separates the unit because the suffix match tries the longest unit
 *  spellings first). These channels are DYNAMIC (one per stop of a
 *  gradient shape) — they are not in the static ANIMATABLE_PROPERTIES
 *  registry; the engine, the props dock and the track template resolve
 *  them through {@link isGradientChannel} / {@link parseGradientChannel}. */
export type GradientChannel = `gradient.${string}.${GradientStopProp}`;

/** One gradient stop's animated unit values (the composition inputs —
 *  only the animated units appear; authored values stay on the stop). */
export interface GradientStopOverride {
  /** The point's LOCAL x (the shape's local normalized space) — overrides
   *  the authored point's derived local x. */
  positionX?: number;
  /** The point's LOCAL y. */
  positionY?: number;
  /** Degrees 0–360 (composes onto the stop color's hue). */
  hue?: number;
  /** Percent 0–100 (composes onto the stop color's lightness). */
  lightness?: number;
  /** 0–100, 50 = neutral (the same relative contrast as the fill's). */
  contrast?: number;
  /** 0–1 transparency of the stop (1 = opaque — no authored baseline). */
  alpha?: number;
  /** LEGACY pre-migration scalar position (0–1 along the axis) — kept so
   *  old documents keep evaluating; composed directly as the stop's axis
   *  parameter when present. */
  position?: number;
}

/** Parse a gradient channel key into its stop id + unit (null when the
 *  key is not a gradient channel). The unit matches by LONGEST suffix
 *  ("position.x"/"position.y" before the single-word units), so stop ids
 *  containing dots stay unambiguous. */
export function parseGradientChannel(
  channel: string,
): { stopId: string; prop: GradientStopProp } | null {
  if (!channel.startsWith("gradient.")) return null;
  const rest = channel.slice("gradient.".length);
  for (const prop of GRADIENT_STOP_PROPS) {
    const suffix = `.${prop}`;
    if (rest.endsWith(suffix)) {
      const stopId = rest.slice(0, rest.length - suffix.length);
      if (stopId.length > 0) return { stopId, prop };
    }
  }
  return null;
}

/** Is this channel a per-stop gradient unit? */
export function isGradientChannel(channel: string): channel is GradientChannel {
  return parseGradientChannel(channel) != null;
}

/** Display label of one gradient unit (sub-row labels, tooltips). */
export function gradientChannelLabel(prop: GradientStopProp): string {
  switch (prop) {
    case "position.x":
      return "Position X";
    case "position.y":
      return "Position Y";
    case "hue":
      return "Hue";
    case "lightness":
      return "Lightness";
    case "contrast":
      return "Contrast";
    case "alpha":
      return "Alpha";
  }
}

/** Apply ONE animated gradient unit onto a stop's override record
 *  (mirrors AnimatablePropertyDef.applyOverride for the dynamic channels). */
export function applyGradientStopOverride(
  target: GradientStopOverride,
  prop: GradientStopProp,
  value: number,
): void {
  if (prop === "position.x") target.positionX = value;
  else if (prop === "position.y") target.positionY = value;
  else target[prop] = value;
}

/** Any channel an item-track keyframe can carry: a registry UNIT
 *  (AnimProperty), a per-stop gradient channel — or the LEGACY "color"
 *  spelling (kept in the union only so the old command routes keep
 *  compiling; the recorder REJECTS it at runtime — the Color GROUP has no
 *  composed-fill unit anymore). */
export type ItemAnimChannel = AnimProperty | GradientChannel | "color";

/** Registry lookup (null for unknown keys). */
export function animatablePropertyOf(key: string): AnimatablePropertyDef | null {
  return ANIMATABLE_PROPERTIES.find((p) => p.key === key) ?? null;
}

// ─── Scene-3D animatable channels (the world objects' channels) ─────────────

/** Animated 3D-scene channels (app domain): the TRS axes (degrees for
 *  rotation), a camera's FOCAL LENGTH (mm) and FISHEYE strength. Carried as
 *  keyframe CHANNELS on the object's scene3d timeline track (owner
 *  "scene3d:{objectId}"). */
export type Scene3dAnimChannel =
  | "position.x"
  | "position.y"
  | "position.z"
  | "rotation.x"
  | "rotation.y"
  | "rotation.z"
  | "scale.x"
  | "scale.y"
  | "scale.z"
  | "focal"
  | "fisheye";

/** View-level animated override for one scene object (render only — the
 *  authored transform stays in the world-3d state; the viewport merges the
 *  present axes onto the authored TRS). */
export interface Scene3dAnimOverride {
  position?: { x: number; y: number; z: number };
  rotation?: { x: number; y: number; z: number };
  scale?: { x: number; y: number; z: number };
  /** Camera focal length in mm (overrides size.x-derived FOV). */
  focal?: number;
  /** Camera fisheye strength 0..1 (multiplies the effective FOV). */
  fisheye?: number;
}

/** Definition of ONE animatable scene-3D channel (mirrors the shape
 *  registry — future 3D props plug in here, not in the mediation code). */
export interface Scene3dAnimChannelDef {
  key: Scene3dAnimChannel;
  /** Display label (sub-row labels, commands, tooltips). */
  label: string;
  /** The channel's current AUTHORED value for an object (keyframe seed —
   *  `props` supplies the effective fisheye from the [objprops] state). */
  readValue(object: SceneObject, props?: ObjectVisualProps): number;
  /** Apply an animated value onto a view-level override record (partial —
   *  only the channel's own axis/trait is written). */
  applyOverride(target: Scene3dAnimOverride, value: number): void;
}

/** The camera's 35mm-equivalent half-frame constant (mm) used by the focal
 *  length ⇄ vertical-FOV conversion (f = 18 / tan(fov/2); a camera's size.x
 *  IS its vertical FOV in degrees). */
export const SCENE3D_FOCAL_PLANE_MM = 18;

/** Merge ONE axis onto an (optional) override triple — the axis defaults
 *  come from the authored transform's zero/one bases so a partial override
 *  always stays a complete {x,y,z} record. */
function setAxis(
  triple: { x: number; y: number; z: number } | undefined,
  axis: "x" | "y" | "z",
  value: number,
  base: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  const cur = triple ?? { ...base };
  return { ...cur, [axis]: value } as { x: number; y: number; z: number };
}

/** The app's scene-3D animatable channel registry. */
export const SCENE3D_ANIM_CHANNELS: readonly Scene3dAnimChannelDef[] = [
  {
    key: "position.x",
    label: "Position X",
    readValue: (o) => o.transform.position.x,
    applyOverride: (t, v) => { t.position = setAxis(t.position, "x", v, { x: 0, y: 0, z: 0 }); },
  },
  {
    key: "position.y",
    label: "Position Y",
    readValue: (o) => o.transform.position.y,
    applyOverride: (t, v) => { t.position = setAxis(t.position, "y", v, { x: 0, y: 0, z: 0 }); },
  },
  {
    key: "position.z",
    label: "Position Z",
    readValue: (o) => o.transform.position.z,
    applyOverride: (t, v) => { t.position = setAxis(t.position, "z", v, { x: 0, y: 0, z: 0 }); },
  },
  {
    key: "rotation.x",
    label: "Rotation X",
    readValue: (o) => o.transform.rotation.x,
    applyOverride: (t, v) => { t.rotation = setAxis(t.rotation, "x", v, { x: 0, y: 0, z: 0 }); },
  },
  {
    key: "rotation.y",
    label: "Rotation Y",
    readValue: (o) => o.transform.rotation.y,
    applyOverride: (t, v) => { t.rotation = setAxis(t.rotation, "y", v, { x: 0, y: 0, z: 0 }); },
  },
  {
    key: "rotation.z",
    label: "Rotation Z",
    readValue: (o) => o.transform.rotation.z,
    applyOverride: (t, v) => { t.rotation = setAxis(t.rotation, "z", v, { x: 0, y: 0, z: 0 }); },
  },
  {
    key: "scale.x",
    label: "Scale X",
    readValue: (o) => o.transform.scale.x,
    applyOverride: (t, v) => { t.scale = setAxis(t.scale, "x", v, { x: 1, y: 1, z: 1 }); },
  },
  {
    key: "scale.y",
    label: "Scale Y",
    readValue: (o) => o.transform.scale.y,
    applyOverride: (t, v) => { t.scale = setAxis(t.scale, "y", v, { x: 1, y: 1, z: 1 }); },
  },
  {
    key: "scale.z",
    label: "Scale Z",
    readValue: (o) => o.transform.scale.z,
    applyOverride: (t, v) => { t.scale = setAxis(t.scale, "z", v, { x: 1, y: 1, z: 1 }); },
  },
  {
    key: "focal",
    label: "Focal",
    // size.x is the camera's vertical FOV in degrees; 36mm sensor →
    // f = 18 / tan(fov/2)
    readValue: (o) => SCENE3D_FOCAL_PLANE_MM / Math.tan(((o.size.x * Math.PI) / 180) / 2),
    applyOverride: (t, v) => { t.focal = v; },
  },
  {
    key: "fisheye",
    label: "Fisheye",
    readValue: (_o, props) => props?.fisheye ?? 0,
    applyOverride: (t, v) => { t.fisheye = v; },
  },
];

/** Scene-3D registry lookup (null for unknown keys). */
export function scene3dAnimChannelOf(key: string): Scene3dAnimChannelDef | null {
  return SCENE3D_ANIM_CHANNELS.find((c) => c.key === key) ?? null;
}

// ─── Audio animatable properties (the audio object's channels) ─────────────

/** Animated audio property keys (app domain): the audible parameters and
 *  FILTERS a timeline channel can drive on an audio object's own track. */
export type AudioAnimProperty = "volume" | "pitch";

export const AUDIO_ANIM_PROPERTIES: readonly AudioAnimProperty[] = ["volume", "pitch"];

/** View-level animated override for one audio object (the badge/playback
 *  read the EFFECTIVE value; authored parameters stay in the audio state). */
export interface AudioAnimOverride {
  /** 0–100. */
  volume?: number;
  /** 50–200 percent of natural playback (100 = natural). */
  pitch?: number;
}

/** Definition of ONE animatable audio property (mirrors the shape registry
 *  — future audio filters plug in here, not in the mediation code). */
export interface AudioAnimatablePropertyDef {
  key: AudioAnimProperty;
  /** Display label (sub-row labels, commands, menus). */
  label: string;
  /** The property's current AUTHORED value for an audio object (keyframe
   *  seed). */
  readValue(obj: AudioObject): number;
  /** Apply an animated value onto a view-level override record. */
  applyOverride(target: AudioAnimOverride, value: number): void;
}

/** The app's animatable audio property registry. */
export const AUDIO_ANIMATABLE_PROPERTIES: readonly AudioAnimatablePropertyDef[] = [
  { key: "volume", label: "Volume", readValue: (o) => o.volume, applyOverride: (t, v) => { t.volume = v; } },
  { key: "pitch", label: "Pitch", readValue: (o) => o.pitch, applyOverride: (t, v) => { t.pitch = v; } },
];

/** Audio registry lookup (null for unknown keys). */
export function audioAnimatablePropertyOf(key: string): AudioAnimatablePropertyDef | null {
  return AUDIO_ANIMATABLE_PROPERTIES.find((p) => p.key === key) ?? null;
}
