/**
 * Application Frontend — Object Properties Panel
 * =================================================
 * The OBJECT PROPERTIES dock: the ACTIVE OBJECT's authoring properties,
 * switching by family — the world-3d family while a 3D object is the active
 * selection (general transform groups: Position / Rotation / Scale, each
 * axis its own input), the vector family while a single shape layer is
 * selected (Position / Rotation / Scale / Opacity groups + the Color group's
 * hue/lightness/contrast/alpha sub-values). Under the general groups come
 * the TYPE-RELATED props (3D meshes: smooth/flat shading + wireframe/solid/
 * both display; 3D cameras: focal length + fisheye strength; vector shapes:
 * the path construction straight/bezier).
 *
 * ANIMATION REGISTRATION (the track editor binding): every numeric input
 * carries a small REGISTER DOT — on = the sub-value's CHANNEL has keyframes
 * on the object's track (only that channel: position.x alone, lightness
 * alone, …). The GROUP HEADER's dot registers/unregisters ALL the group's
 * channels at once. The dots run through the context's OPTIONAL animation
 * hooks; without them (headless/testing) they render dimmed + inert.
 *
 * Rendering model: full DOM rebuild on any relevant change (family/selection/
 * world/layers/props/tracks) — the panel is small and this matches the other
 * app panels' subscription/rebuild rhythm.
 *
 * Architecture position: application/frontend (application-specific UI).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import "./object-properties.css";
import type { SceneObject, ShapeItem, Transform3, Vec3 } from "@shared/domain-foundation";
import {
  gradientAxisOf,
  gradientStopKeyOf,
  gradientStopLocalPositionAt,
  hexToRgb,
  rgbToHex,
  rgbToHsl,
  hslToRgb,
  shapeGradientOf,
  shapeShadingOf,
} from "@shared/domain-foundation";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import type {
  MeshDisplay,
  MeshShading,
  ObjectPropFamily,
  ObjectVisualProps,
  VectorPathType,
} from "../domain-engine/object-props-engine";

/** The minimal layer-visual shape the panel reads (opacity + shape link). */
export interface ObjectPropsLayerVisual {
  opacity: number;
  shapeId: string;
  shapeType: "circle" | "rect" | "triangle";
}

/** The vector family's active subject. */
export interface ActiveVectorShape {
  layerId: string;
  layerName: string;
  visual: ObjectPropsLayerVisual;
  shape: ShapeItem;
}

/**
 * The object-properties panel contract. The composition implements it; the
 * panel only consumes it (dependency inversion — it never reaches into the
 * engines, the application or the layout).
 */
export interface ObjectPropertiesContext {
  /** Which family the panel currently addresses (focus + selection driven). */
  getFamily(): ObjectPropFamily;
  onFamilyChange(cb: () => void): () => void;
  // ---- 3D family ----
  /** The world's ACTIVE object, or null (empty state). */
  getActiveSceneObject(): SceneObject | null;
  onWorldChange(cb: () => void): () => void;
  /** Persist a transform edit (coalesced per input-gesture). */
  setSceneTransform(id: string, transform: Transform3, coalesceKey?: string): void;
  /** Persist a size edit (a camera's FOV lives in size.x). */
  setSceneSize(id: string, size: Vec3, coalesceKey?: string): void;
  /** The object's GLOBAL (world) position — the authored local transform
   *  composed through every ancestor's transform (plus the object's own
   *  animated position override at the playhead). Absent hook = the Global
   * group renders inert. */
  getSceneWorldPosition?(id: string): Vec3 | null;
  /** Write the object's GLOBAL position (resolves the local transform that
   *  lands the object at the given world place — the parent chain's
   * transform is subtracted). Absent hook = inert. */
  setSceneWorldPosition?(id: string, world: Vec3, coalesceKey?: string): void;
  /** The effective object props (kind defaults merged with overrides). */
  getObjectProps(family: ObjectPropFamily, id: string): ObjectVisualProps;
  /** Merge a props patch (undoable). */
  setObjectProps(family: ObjectPropFamily, id: string, patch: ObjectVisualProps, coalesceKey?: string): void;
  onObjectPropsChange(cb: () => void): () => void;
  // ---- vector family ----
  /** The single selected shape layer's subject, or null (empty state). */
  getActiveShape(): ActiveVectorShape | null;
  onLayersChange(cb: () => void): () => void;
  /** Rename the ACTIVE object (the header's click-to-edit name — the vector
   *  family addresses the layer by id; the scene3d family the object). */
  renameObject?(family: ObjectPropFamily, id: string, name: string): void;
  /** Patch authored shape fields (x/y/width/height/rotation/color). */
  updateShape(layerId: string, patch: Partial<ShapeItem>, coalesceKey?: string): void;
  /** Set the layer's opacity 0–100. */
  setLayerOpacity(layerId: string, value: number, coalesceKey?: string): void;
  /** Patch ONE gradient stop of the active vector shape (the Gradient
   *  section's write path): its composed color — the coalesced
   *  gradient-setter route — and/or its LOCAL position (the Local Position
   *  group's x/y — boundary points move the gradient axis endpoint, interior
   *  points slide along the line). The optional `channel` names the
   *  ANIMATION channel that drove the edit ("gradient.{stopId}.{prop}")
   *  and `alpha` carries an ANIMATION-ONLY unit edit (per-stop alpha has
   *  no authored baseline — the edit records onto the animated channel). */
  patchGradientStop?(
    layerId: string,
    stopId: string,
    patch: {
      positionX?: number;
      positionY?: number;
      color?: string;
      alpha?: number;
      channel?: string;
      /** An EXPLICIT channel value to record at the playhead (the units not
       *  recoverable from a color — per-stop CONTRAST; `channel` names it). */
      recordValue?: number;
    },
    coalesceKey?: string,
  ): void;
  /** The gradient POINTS' composed LOCAL positions (the playhead's view —
   *  animated position units merged onto the authored axis), one { id, x, y }
   *  per stop; null when the shape has no gradient. The Local Position
   *  group's inputs read these. Absent = the panel derives the authored
   *  positions from the shape's gradient axis itself. */
  getGradientPointLocals?(layerId: string): Array<{ id: string; x: number; y: number }> | null;
  /** Write ONE gradient point's LOCAL x/y (the Local Position group's
   *  write path). Absent = the rows render inert (headless/testing). */
  moveGradientStopLocal?(
    layerId: string,
    stopId: string,
    axis: "x" | "y",
    value: number,
    coalesceKey?: string,
  ): void;
  // ---- animation registration (OPTIONAL — absent = dimmed inert dots) ----
  /** Is this channel registered (has keyframes) on the object's track? */
  isChannelRegistered?(family: ObjectPropFamily, objectId: string, channel: string): boolean;
  /** Register: record a keyframe for the channel at the playhead. */
  registerChannel?(family: ObjectPropFamily, objectId: string, channel: string): void;
  /** Unregister: remove the channel's keyframes from the object's track. */
  unregisterChannel?(family: ObjectPropFamily, objectId: string, channel: string): void;
  /** The object's CURRENT animated channel values at the playhead — the
   *  values the playhead SHOWS: keyframes interpolated between (and held
   *  outside) their times, graph-driven values composed, keyed by channel
   *  ("position.x", "hue", "alpha", …). Absent channel / absent hook /
   *  null = the channel is not animated — the AUTHORED value applies. The
   *  inputs display these; edits still commit through the regular setters
   *  (animated channels auto-key at the playhead). */
  getChannelValues?(family: ObjectPropFamily, objectId: string): Record<string, number> | null;
  /** Record an EXPLICIT channel value at the playhead — for the units
   *  whose value is NOT recoverable from a board edit (the Color group's
   *  CONTRAST is a relative adjustment: the row's own value IS the record).
   *  Gated on the channel being animated (record-on-edit; the register dot
   *  starts the channel). Absent = inert. */
  recordChannelValue?(
    family: ObjectPropFamily,
    objectId: string,
    channel: string,
    value: number,
    coalesceKey?: string,
  ): void;
  /** The current playhead time (s) — the dots' keyframe-at-playhead state. */
  getPlayheadTime?(): number;
  /** Playhead moves (scrubbing) — re-evaluate every dot's lit state. */
  onPlayheadChange?(cb: () => void): () => void;
  /** Is a keyframe of this channel sitting AT the playhead (±ε)? — the
   *  dot's LIT state; clicking a lit dot removes that keyframe. */
  isChannelAtKeyframe?(family: ObjectPropFamily, objectId: string, channel: string): boolean;
  /** Remove ONLY the keyframe of this channel at the playhead (the lit
   *  dot's click pass — other keyframes of the channel stay). */
  removeKeyframeAtPlayhead?(family: ObjectPropFamily, objectId: string, channel: string): void;
  onTracksChange?(cb: () => void): () => void;
}

// ─── small helpers ───────────────────────────────────────────────────────────

const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));
const round = (n: number, digits = 2): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** One numeric field descriptor (label + channel + min/max/step). */
interface NumField {
  label: string;
  channel: string;
  min?: number;
  max?: number;
  step?: number;
  /** Render WITHOUT the animation register dot (derived views — the
   *  Global position group — carry no animatable channel). */
  noDot?: boolean;
}

/** Build ONE labeled numeric input row with its register dot.
 *
 *  REALTIME COMMITS: every valid keystroke commits immediately (the
 *  `input` event — never gated on Enter / focus loss), coalesced per
 *  field so one gesture = one undo entry. Intermediate typing states
 *  ("", "-", ".") are skipped; the deferred-rebuild discipline in the
 *  mount keeps the focused input alive across the value-driven
 *  re-renders (the rebuild applies on the next focusout). */
function numberRow(
  ctx: ObjectPropertiesContext,
  family: ObjectPropFamily,
  objectId: string,
  field: NumField,
  value: number,
  onCommit: (v: number) => void,
  coalesceKey: string,
): HTMLElement {
  const row = el("div", { class: "objp-row" });
  row.appendChild(el("label", { class: "objp-lbl" }, [field.label]));

  const input = el("input", {
    class: "objp-num",
    type: "number",
    value: String(round(value)),
  }) as HTMLInputElement;
  if (field.min != null) input.min = String(field.min);
  if (field.max != null) input.max = String(field.max);
  input.step = String(field.step ?? "any");

  const commit = (live: boolean): void => {
    const raw = input.value.trim();
    // intermediate typing states never commit ("", "-", ".", "1e")
    if (raw === "" || raw === "-" || raw === "." || raw.endsWith("e") || raw.endsWith("E")) {
      if (!live) input.value = String(round(value));
      return;
    }
    const v = Number(raw);
    if (!Number.isFinite(v)) {
      if (!live) input.value = String(round(value));
      return;
    }
    onCommit(clamp(v, field.min ?? -Infinity, field.max ?? Infinity));
  };
  // REALTIME: every valid keystroke applies immediately
  input.addEventListener("input", () => commit(true));
  // Enter/blur only normalize the display (the value is already live)
  input.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      commit(false);
      input.blur();
    }
  });
  input.addEventListener("blur", () => commit(false));

  row.appendChild(input);
  if (!field.noDot) row.appendChild(registerDot(ctx, family, objectId, field.channel));
  else row.appendChild(el("span", { class: "objp-dot objp-dot-ghost" }));
  return row;
}

/** The (optional) keyframe-aware register dot.
 *
 *  LIT (on) — a keyframe of this channel sits AT THE PLAYHEAD: clicking
 *  removes that keyframe (others of the channel stay).
 *  HALF (some) — the channel has keyframes, none at the playhead: clicking
 *  records a NEW keyframe here.
 *  OFF — no keyframes at all: clicking records the first one at the
 *  playhead. Moving the track unlights the dot until it sits on another
 *  keyframe of its prop. */
function registerDot(
  ctx: ObjectPropertiesContext,
  family: ObjectPropFamily,
  objectId: string,
  channel: string,
): HTMLElement {
  const wired =
    ctx.isChannelRegistered != null && ctx.registerChannel != null && ctx.unregisterChannel != null;
  const kfAware =
    ctx.isChannelAtKeyframe != null && ctx.removeKeyframeAtPlayhead != null && wired;
  const atKf =
    kfAware && ctx.isChannelAtKeyframe != null
      ? ctx.isChannelAtKeyframe(family, objectId, channel)
      : false;
  const registered =
    wired && ctx.isChannelRegistered != null
      ? ctx.isChannelRegistered(family, objectId, channel)
      : false;
  const stateCls = atKf ? "on" : registered ? "some" : "";
  const dot = el("button", {
    class: `objp-dot${stateCls ? " " + stateCls : ""}${wired ? "" : " off"}`,
    type: "button",
    title: !wired
      ? "Animation registration is not wired"
      : atKf
        ? `Keyframe at the playhead — click to remove it`
        : registered
          ? `Record a ${channel} keyframe at the playhead (channel already animated)`
          : `Register the ${channel} channel (records a keyframe at the playhead)`,
    "aria-pressed": String(atKf),
    "aria-label": `Toggle ${channel} keyframe at the playhead`,
  });
  if (wired) {
    dot.addEventListener("click", (e: MouseEvent) => {
      e.stopPropagation();
      const at =
        ctx.isChannelAtKeyframe?.(family, objectId, channel) ?? false;
      if (at) ctx.removeKeyframeAtPlayhead?.(family, objectId, channel);
      else ctx.registerChannel?.(family, objectId, channel);
    });
  } else {
    dot.disabled = true;
  }
  return dot;
}

/** A group's inner box: header (label + register-all dot) + rows. */
function groupBox(
  title: string,
  channels: string[],
  buildRows: (box: HTMLElement) => void,
  headerDot?: HTMLElement,
): HTMLElement {
  const box = el("div", { class: "objp-group" });
  const head = el("div", { class: "objp-group-head" });
  head.appendChild(el("span", { class: "objp-group-title" }, [title]));
  if (headerDot) {
    headerDot.classList.add("objp-dot", "objp-dot-group");
    head.appendChild(headerDot);
  } else {
    // spacer keeps the header layout stable without a dot
    head.appendChild(el("span", { class: "objp-dot objp-dot-ghost" }));
  }
  box.appendChild(head);
  buildRows(box);
  return box;
}

/** Build the group-header register-all dot (KEYFRAME-AWARE, like the
 *  per-row dots): lit while EVERY channel has a keyframe at the playhead
 *  (click removes all of those playhead keyframes); half while some do
 *  (click records the missing ones at the playhead); off while none do. */
function groupDot(
  ctx: ObjectPropertiesContext,
  family: ObjectPropFamily,
  objectId: string,
  channels: string[],
): HTMLElement {
  const wired = ctx.isChannelRegistered != null && ctx.registerChannel != null && ctx.unregisterChannel != null;
  const kfAware =
    ctx.isChannelAtKeyframe != null && ctx.removeKeyframeAtPlayhead != null && wired;
  const atCount = kfAware
    ? channels.filter((c) => ctx.isChannelAtKeyframe?.(family, objectId, c) ?? false).length
    : 0;
  const allAt = channels.length > 0 && atCount === channels.length;
  const anyAt = atCount > 0;
  const dot = el("button", {
    class: `objp-dot${allAt ? " on" : anyAt ? " some" : ""}${wired ? "" : " off"}`,
    type: "button",
    title: allAt
      ? "Remove every group keyframe at the playhead"
      : "Record a keyframe for ALL of this group's channels at the playhead",
    "aria-label": `Toggle animation registration for the whole group`,
  }) as HTMLButtonElement;
  if (wired) {
    dot.addEventListener("click", (e: MouseEvent) => {
      e.stopPropagation();
      if (allAt) {
        channels.forEach((c) => ctx.removeKeyframeAtPlayhead?.(family, objectId, c));
      } else {
        channels.forEach((c) => ctx.registerChannel?.(family, objectId, c));
      }
    });
  } else {
    dot.disabled = true;
  }
  return dot;
}

/** A segmented enum control (one button per option; the active one lit). */
function segmented<T extends string>(
  label: string,
  options: readonly { value: T; label: string }[],
  active: T,
  onPick: (v: T) => void,
): HTMLElement {
  const row = el("div", { class: "objp-row objp-seg-row" });
  row.appendChild(el("label", { class: "objp-lbl" }, [label]));
  const seg = el("div", { class: "objp-seg", role: "group", "aria-label": label });
  for (const opt of options) {
    const btn = el("button", {
      class: `objp-seg-btn${opt.value === active ? " on" : ""}`,
      type: "button",
      title: `${label}: ${opt.label}`,
    });
    btn.appendChild(el("span", {}, [opt.label]));
    btn.addEventListener("click", (e: MouseEvent) => {
      e.stopPropagation();
      onPick(opt.value);
    });
    seg.appendChild(btn);
  }
  row.appendChild(seg);
  return row;
}

/** A plain read-only key/value row. */
function staticRow(label: string, value: string): HTMLElement {
  const row = el("div", { class: "objp-row" });
  row.appendChild(el("label", { class: "objp-lbl" }, [label]));
  row.appendChild(el("span", { class: "objp-static" }, [value]));
  return row;
}

/** Section caption ("General" / "Type: Cube"). */
function sectionCaption(text: string): HTMLElement {
  return el("div", { class: "objp-caption" }, [text]);
}

// ─── the panel ───────────────────────────────────────────────────────────────

/** Mount the Object Properties panel into `host`; returns its disposer. */
export function mountObjectPropertiesPanel(
  ctx: ObjectPropertiesContext,
  host: HTMLElement,
): () => void {
  const root = el("div", { class: "objp-root" });
  host.appendChild(root);

  /** Signature of the last render — the rebuild runs only when the rendered
   *  DATA actually changes. The subscriptions fire constantly for reasons
   *  that don't touch this panel's content (focus + hover notifications,
   *  unrelated layers/world changes); a blind full rebuild on each of them
   *  destroyed the focused input mid-typing and replaced the register dots
   *  between mouseup and click — making the panel impossible to edit or
   *  register with. The KEYFRAME-AWARE dot states (a keyframe at the
   *  playhead per channel + the playhead time itself) are part of the
   *  signature so the dots light/unlight live while the track plays or
   *  scrubs. */
  const renderSignature = (): string => {
    const family = ctx.getFamily();
    const dotState = (id: string, channels: readonly string[]): string => {
      const at = channels
        .map((c) => (ctx.isChannelAtKeyframe?.(family, id, c) ?? false) ? 1 : 0)
        .join("");
      const reg = channels
        .map((c) => (ctx.isChannelRegistered?.(family, id, c) ?? false) ? 1 : 0)
        .join("");
      // the CURRENT animated values round out the signature — the inputs
      // re-render as the playhead scrubs between keyframes (interpolated)
      const vals = ctx.getChannelValues?.(family, id) ?? {};
      const cur = Object.keys(vals)
        .sort()
        .map((k) => `${k}:${Math.round(vals[k] * 100) / 100}`)
        .join(",");
      return `${at}|${reg}|${cur}`;
    };
    const playhead = ctx.getPlayheadTime != null ? Math.round(ctx.getPlayheadTime() * 1000) : 0;
    if (family === "scene3d") {
      const o = ctx.getActiveSceneObject();
      if (!o) return "scene3d|null";
      return JSON.stringify([
        "scene3d",
        o.id,
        o.name,
        o.kind,
        o.transform,
        o.size,
        ctx.getObjectProps("scene3d", o.id),
        playhead,
        dotState(o.id, SCENE_CHANNELS),
      ]);
    }
    const s = ctx.getActiveShape();
    if (!s) return "vector|null";
    return JSON.stringify([
      "vector",
      s.layerId,
      s.layerName,
      s.visual,
      s.shape,
      ctx.getObjectProps("vector", s.shape.id),
      playhead,
      dotState(s.shape.id, [...VECTOR_CHANNELS, ...gradientChannelsOfShape(s.shape)]),
    ]);
  };

  let lastSignature: string | null = null;
  /** A render was deferred because a field was being edited (applied on the
   *  next focusout — replaceChildren would destroy the focused input). */
  let pendingRender = false;

  /** Full rebuild — gated by the signature; deferred while editing. */
  const render = (): void => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      root.contains(active) &&
      active.closest("input, select") != null
    ) {
      pendingRender = true;
      return;
    }
    const sig = renderSignature();
    if (sig === lastSignature) return;
    lastSignature = sig;
    pendingRender = false;
    const family = ctx.getFamily();
    root.replaceChildren(family === "scene3d" ? sceneBody(ctx) : vectorBody(ctx));
  };

  // the edit committed (blur) — apply a deferred rebuild, if any
  root.addEventListener("focusout", () => {
    if (!pendingRender) return;
    requestAnimationFrame(render);
  });

  const unsubs = [
    ctx.onFamilyChange(render),
    ctx.onWorldChange(render),
    ctx.onLayersChange(render),
    ctx.onObjectPropsChange(render),
    ctx.onPlayheadChange ? ctx.onPlayheadChange(render) : null,
    ctx.onTracksChange ? ctx.onTracksChange(render) : null,
  ];
  render();

  return () => {
    for (const u of unsubs) u?.();
    root.remove();
  };
}

/** The scene-3D channels the panel's register dots cover (signature input). */
const SCENE_CHANNELS = [
  "position.x",
  "position.y",
  "position.z",
  "rotation.x",
  "rotation.y",
  "rotation.z",
  "scale.x",
  "scale.y",
  "scale.z",
  "focal",
  "fisheye",
] as const;

/** The vector channels the panel's register dots cover (signature input). */
const VECTOR_CHANNELS = [
  "x",
  "y",
  "rotation",
  "scale",
  "opacity",
  "hue",
  "lightness",
  "contrast",
  "alpha",
] as const;

/** The GRADIENT units of one stop, in the canonical order (mirrors the
 *  app's animatable-registry channel naming — the panel composes the
 *  "gradient.{stopId}.{prop}" channel strings itself). The position is the
 *  LOCAL POSITION GROUP of units x and y. */
const GRADIENT_UNIT_KEYS = ["position.x", "position.y", "hue", "lightness", "contrast", "alpha"] as const;

/** The gradient channel strings of a shape's stops (the signature's + the
 *  Gradient section's channel universe — empty on solid/gradient-less
 *  shapes). */
function gradientChannelsOfShape(shape: ShapeItem): string[] {
  const stops = shapeGradientOf(shape);
  if (stops == null || shapeShadingOf(shape) === "solid") return [];
  const out: string[] = [];
  stops.forEach((stop, index) => {
    const stopId = gradientStopKeyOf(stop, index);
    for (const unit of GRADIENT_UNIT_KEYS) out.push(`gradient.${stopId}.${unit}`);
  });
  return out;
}

// ─── scene-3D body ───────────────────────────────────────────────────────────

/** The 3D mesh kinds that carry shading/display props. */
const MESH_KINDS = new Set(["cube", "sphere", "cylinder", "cone", "torus", "plane"]);

const SCENE_KIND_LABEL: Record<string, string> = {
  empty: "Empty",
  camera: "Camera",
  cube: "Cube",
  sphere: "Sphere",
  cylinder: "Cylinder",
  cone: "Cone",
  torus: "Torus",
  plane: "Plane",
};

/** The header row: the CLICK-TO-RENAME name (an inline input takes its
 *  place) + the original TYPE sub-title beside it ("Cube · scene3d",
 *  "Ellipse · vector" — the object's kind never changes with the name). */
function objectHeader(
  ctx: ObjectPropertiesContext,
  family: ObjectPropFamily,
  objectId: string,
  name: string,
  kindLabel: string,
): HTMLElement {
  const head = el("div", { class: "objp-header" });
  const nameBtn = el("button", {
    type: "button",
    class: "objp-name",
    title: `${name} — click to rename`,
    "aria-label": `Rename ${name}`,
  }, [name]);
  head.appendChild(nameBtn);
  head.appendChild(el("span", { class: "objp-kind" }, [kindLabel]));
  nameBtn.addEventListener("click", () => {
    if (ctx.renameObject == null) return;
    const input = el("input", {
      type: "text",
      class: "objp-name-input",
      value: name,
      "aria-label": `Rename ${name}`,
      maxlength: "120",
    }) as HTMLInputElement;
    nameBtn.replaceWith(input);
    input.focus();
    input.select();
    const commit = (): void => {
      const next = input.value.trim();
      input.replaceWith(nameBtn);
      if (next.length > 0 && next !== name) {
        ctx.renameObject?.(family, objectId, next);
      }
    };
    input.addEventListener("blur", commit, { once: true });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") input.blur();
      if (e.key === "Escape") {
        input.value = name;
        input.blur();
      }
      e.stopPropagation();
    });
  });
  return head;
}

function sceneBody(ctx: ObjectPropertiesContext): HTMLElement {
  const wrap = el("div", { class: "objp-body" });
  const object = ctx.getActiveSceneObject();
  if (!object) {
    wrap.appendChild(
      el("div", { class: "objp-empty" }, ["Select an object in the 3D viewport, scene tree, board or layers"]),
    );
    return wrap;
  }

  // ---- header (the CLICK-TO-RENAME name + the type sub-title) ----
  wrap.appendChild(
    objectHeader(
      ctx,
      "scene3d",
      object.id,
      object.name,
      `${SCENE_KIND_LABEL[object.kind] ?? object.kind} · scene3d`,
    ),
  );

  const t = object.transform;
  // the CURRENT (playhead) animated values — the inputs show what the
  // playhead shows (interpolated between keyframes), falling back to the
  // authored transform wherever a channel is not animated
  const av = ctx.getChannelValues?.("scene3d", object.id) ?? {};
  const setT = (axis: "x" | "y" | "z", group: "position" | "rotation" | "scale", v: number): void => {
    const next: Transform3 = {
      position: { ...t.position },
      rotation: { ...t.rotation },
      scale: { ...t.scale },
    };
    next[group][axis] = v;
    ctx.setSceneTransform(object.id, next, `objprops-3d-${object.id}-${group}-${axis}`);
  };

  // ---- General: transform groups ----
  wrap.appendChild(sectionCaption("General"));
  // POSITION — the two types: LOCAL (origin = the direct parent; the
  // authored transform + the animated channels) and GLOBAL (origin = the
  // root; the world place composed through the ancestors). Same units,
  // naturally different values while a parent transforms.
  const worldPos = ctx.getSceneWorldPosition?.(object.id) ?? null;
  const worldWritable = ctx.setSceneWorldPosition != null;
  const localPos = {
    x: av["position.x"] ?? t.position.x,
    y: av["position.y"] ?? t.position.y,
    z: av["position.z"] ?? t.position.z,
  };
  wrap.appendChild(
    groupBox(
      "Position (Local)",
      ["position.x", "position.y", "position.z"],
      (box) => {
        box.appendChild(numberRow(ctx, "scene3d", object.id, { label: "X", channel: "position.x", step: 0.1 }, localPos.x, (v) => setT("x", "position", v), `objprops-3d-${object.id}-position-x`));
        box.appendChild(numberRow(ctx, "scene3d", object.id, { label: "Y", channel: "position.y", step: 0.1 }, localPos.y, (v) => setT("y", "position", v), `objprops-3d-${object.id}-position-y`));
        box.appendChild(numberRow(ctx, "scene3d", object.id, { label: "Z", channel: "position.z", step: 0.1 }, localPos.z, (v) => setT("z", "position", v), `objprops-3d-${object.id}-position-z`));
      },
      groupDot(ctx, "scene3d", object.id, ["position.x", "position.y", "position.z"]),
    ),
  );
  wrap.appendChild(
    groupBox(
      "Position (Global)",
      [],
      (box) => {
        // the AUTO (derived) group — read-only: the world place composed
        // through the ancestors; editing happens on the LOCAL group (the
        // animated channels live there)
        const worldRow = (axis: "x" | "y" | "z", value: number): void => {
          box.appendChild(staticRow(axis.toUpperCase(), worldPos == null ? "—" : String(round(value))));
        };
        worldRow("x", worldPos?.x ?? 0);
        worldRow("y", worldPos?.y ?? 0);
        worldRow("z", worldPos?.z ?? 0);
      },
      // no header dot — the Global group is a DERIVED view (the animated
      // channels live on the Local group)
    ),
  );
  void worldWritable;
  wrap.appendChild(
    groupBox(
      "Rotation",
      ["rotation.x", "rotation.y", "rotation.z"],
      (box) => {
        box.appendChild(numberRow(ctx, "scene3d", object.id, { label: "X°", channel: "rotation.x", step: 1 }, av["rotation.x"] ?? t.rotation.x, (v) => setT("x", "rotation", v), `objprops-3d-${object.id}-rotation-x`));
        box.appendChild(numberRow(ctx, "scene3d", object.id, { label: "Y°", channel: "rotation.y", step: 1 }, av["rotation.y"] ?? t.rotation.y, (v) => setT("y", "rotation", v), `objprops-3d-${object.id}-rotation-y`));
        box.appendChild(numberRow(ctx, "scene3d", object.id, { label: "Z°", channel: "rotation.z", step: 1 }, av["rotation.z"] ?? t.rotation.z, (v) => setT("z", "rotation", v), `objprops-3d-${object.id}-rotation-z`));
      },
      groupDot(ctx, "scene3d", object.id, ["rotation.x", "rotation.y", "rotation.z"]),
    ),
  );
  wrap.appendChild(
    groupBox(
      "Scale",
      ["scale.x", "scale.y", "scale.z"],
      (box) => {
        box.appendChild(numberRow(ctx, "scene3d", object.id, { label: "X", channel: "scale.x", step: 0.05 }, av["scale.x"] ?? t.scale.x, (v) => setT("x", "scale", v), `objprops-3d-${object.id}-scale-x`));
        box.appendChild(numberRow(ctx, "scene3d", object.id, { label: "Y", channel: "scale.y", step: 0.05 }, av["scale.y"] ?? t.scale.y, (v) => setT("y", "scale", v), `objprops-3d-${object.id}-scale-y`));
        box.appendChild(numberRow(ctx, "scene3d", object.id, { label: "Z", channel: "scale.z", step: 0.05 }, av["scale.z"] ?? t.scale.z, (v) => setT("z", "scale", v), `objprops-3d-${object.id}-scale-z`));
      },
      groupDot(ctx, "scene3d", object.id, ["scale.x", "scale.y", "scale.z"]),
    ),
  );

  // ---- Type-related props ----
  wrap.appendChild(sectionCaption(`Type: ${SCENE_KIND_LABEL[object.kind] ?? object.kind}`));
  const typeBox = el("div", { class: "objp-group" });
  if (MESH_KINDS.has(object.kind)) {
    const props = ctx.getObjectProps("scene3d", object.id);
    typeBox.appendChild(
      segmented<MeshShading>(
        "Shading",
        [
          { value: "smooth", label: "Smooth" },
          { value: "flat", label: "Flat" },
        ],
        props.shading ?? "smooth",
        (v) => ctx.setObjectProps("scene3d", object.id, { shading: v }, `objprops-3d-${object.id}-shading`),
      ),
    );
    typeBox.appendChild(
      segmented<MeshDisplay>(
        "Display",
        [
          { value: "wireframe", label: "Wire" },
          { value: "solid", label: "Solid" },
          { value: "both", label: "Both" },
        ],
        props.display ?? "solid",
        (v) => ctx.setObjectProps("scene3d", object.id, { display: v }, `objprops-3d-${object.id}-display`),
      ),
    );
  } else if (object.kind === "camera") {
    // focal length (mm) ⇄ the authored vertical FOV in size.x:
    // f = 18 / tan(fov/2) on a 36mm sensor — the animated "focal" channel
    // (interpolated at the playhead) overrides the derived authored value
    const fovDeg = clamp(object.size.x, 5, 120);
    const focal = av.focal ?? 18 / Math.tan(((fovDeg * Math.PI) / 180) / 2);
    typeBox.appendChild(
      numberRow(
        ctx,
        "scene3d",
        object.id,
        { label: "Focal (mm)", channel: "focal", min: 5, max: 500, step: 1 },
        focal,
        (v) => {
          const nextFov = clamp((2 * Math.atan(18 / Math.max(5, v)) * 180) / Math.PI, 5, 120);
          ctx.setSceneSize(object.id, { x: nextFov, y: object.size.y, z: object.size.z }, `objprops-3d-${object.id}-focal`);
        },
        `objprops-3d-${object.id}-focal`,
      ),
    );
    const props = ctx.getObjectProps("scene3d", object.id);
    typeBox.appendChild(
      numberRow(
        ctx,
        "scene3d",
        object.id,
        { label: "Fisheye", channel: "fisheye", min: 0, max: 1, step: 0.05 },
        av.fisheye ?? props.fisheye ?? 0,
        (v) => ctx.setObjectProps("scene3d", object.id, { fisheye: v }, `objprops-3d-${object.id}-fisheye`),
        `objprops-3d-${object.id}-fisheye`,
      ),
    );
  } else {
    typeBox.appendChild(el("div", { class: "objp-hint" }, ["Transform-only node — no type properties."]));
  }
  wrap.appendChild(typeBox);

  return wrap;
}

// ─── vector body ─────────────────────────────────────────────────────────────

const VECTOR_TYPE_LABEL: Record<string, string> = {
  circle: "Ellipse",
  rect: "Rect",
  triangle: "Triangle",
};

function vectorBody(ctx: ObjectPropertiesContext): HTMLElement {
  const wrap = el("div", { class: "objp-body" });
  const subject = ctx.getActiveShape();
  if (!subject) {
    wrap.appendChild(
      el("div", { class: "objp-empty" }, ["Select an object in the 3D viewport, scene tree, board or layers"]),
    );
    return wrap;
  }

  const { layerId, layerName, visual, shape } = subject;

  // ---- header (the CLICK-TO-RENAME name + the type sub-title) ----
  wrap.appendChild(
    objectHeader(
      ctx,
      "vector",
      layerId,
      layerName,
      `${VECTOR_TYPE_LABEL[shape.type] ?? shape.type} · vector`,
    ),
  );

  const ck = (field: string): string => `objprops-vec-${shape.id}-${field}`;
  const patchShape = (patch: Partial<ShapeItem>): void => ctx.updateShape(layerId, patch, ck("shape"));

  // the CURRENT (playhead) animated values — the inputs show what the
  // playhead shows (interpolated between keyframes), falling back to the
  // authored values wherever a channel is not animated
  const av = ctx.getChannelValues?.("vector", shape.id) ?? {};

  // ---- General ----
  wrap.appendChild(sectionCaption("General"));
  // POSITION — the two types. LOCAL (relative to the parent group) is THE
  //  editable group and carries the animated x/y channels (the authored
  //  coordinates the board edits); GLOBAL (origin = the root) is the AUTO,
  //  read-only twin — derived from the local value composed through the
  //  layer groups (groups carry no transform of their own, so the values
  //  coincide today; the model mirrors the 3D family's two Position
  //  groups).
  wrap.appendChild(
    groupBox(
      "Position (Local)",
      ["x", "y"],
      (box) => {
        box.appendChild(numberRow(ctx, "vector", shape.id, { label: "X", channel: "x", step: 1 }, av.x ?? shape.x, (v) => patchShape({ x: v }), ck("x")));
        box.appendChild(numberRow(ctx, "vector", shape.id, { label: "Y", channel: "y", step: 1 }, av.y ?? shape.y, (v) => patchShape({ y: v }), ck("y")));
      },
      groupDot(ctx, "vector", shape.id, ["x", "y"]),
    ),
  );
  wrap.appendChild(
    groupBox(
      "Position (Global)",
      [],
      (box) => {
        // the AUTO (derived) group — read-only; editing happens on the
        // LOCAL group (the animated channels live there)
        box.appendChild(staticRow("X", String(round(av.x ?? shape.x))));
        box.appendChild(staticRow("Y", String(round(av.y ?? shape.y))));
      },
      // no header dot — the Global group is a DERIVED view
    ),
  );
  wrap.appendChild(
    groupBox(
      "Rotation",
      ["rotation"],
      (box) => {
        box.appendChild(numberRow(ctx, "vector", shape.id, { label: "Angle°", channel: "rotation", step: 1 }, av.rotation ?? shape.rotation, (v) => patchShape({ rotation: v }), ck("rotation")));
      },
      groupDot(ctx, "vector", shape.id, ["rotation"]),
    ),
  );
  wrap.appendChild(
    groupBox(
      "Scale",
      ["scale"],
      (box) => {
        // the uniform multiplier around the current aspect: writing v scales
        // width/height by (v / current) with current tracked per burst —
        // authored base = 1 (the registry's scale channel seeds 1)
        box.appendChild(
          numberRow(
            ctx,
            "vector",
            shape.id,
            { label: "×", channel: "scale", min: 0.05, step: 0.05 },
            av.scale ?? 1,
            (v) => {
              const f = Math.max(0.05, v);
              patchShape({ width: shape.width * f, height: shape.height * f });
            },
            ck("scale"),
          ),
        );
      },
      groupDot(ctx, "vector", shape.id, ["scale"]),
    ),
  );
  wrap.appendChild(
    groupBox(
      "Opacity",
      ["opacity"],
      (box) => {
        box.appendChild(
          numberRow(
            ctx,
            "vector",
            shape.id,
            { label: "Value", channel: "opacity", min: 0, max: 100, step: 1 },
            av.opacity ?? visual.opacity,
            (v) => ctx.setLayerOpacity(layerId, v, ck("opacity")),
            ck("opacity"),
          ),
        );
      },
      groupDot(ctx, "vector", shape.id, ["opacity"]),
    ),
  );
  // Size (authored geometry — no animation dots)
  wrap.appendChild(
    groupBox(
      "Size",
      [],
      (box) => {
        box.appendChild(numberRow(ctx, "vector", shape.id, { label: "W", channel: "width", min: 1, step: 1 }, Math.abs(shape.width), (v) => patchShape({ width: Math.sign(shape.width || 1) * Math.max(1, v) }), ck("width")));
        box.appendChild(numberRow(ctx, "vector", shape.id, { label: "H", channel: "height", min: 1, step: 1 }, Math.abs(shape.height), (v) => patchShape({ height: Math.sign(shape.height || 1) * Math.max(1, v) }), ck("height")));
      },
      // no header dot — geometry is not an animation group
    ),
  );

  // ---- Type-related props ----
  wrap.appendChild(sectionCaption(`Type: ${VECTOR_TYPE_LABEL[shape.type] ?? shape.type}`));
  const typeBox = el("div", { class: "objp-group" });
  typeBox.appendChild(staticRow("Shape", VECTOR_TYPE_LABEL[shape.type] ?? shape.type));
  const props = ctx.getObjectProps("vector", shape.id);
  typeBox.appendChild(
    segmented<VectorPathType>(
      "Path",
      [
        { value: "straight", label: "Straight" },
        { value: "bezier", label: "Bezier" },
      ],
      props.pathType ?? "straight",
      (v) => ctx.setObjectProps("vector", shape.id, { pathType: v }, ck("path")),
    ),
  );
  wrap.appendChild(typeBox);

  // ---- FILL — a GROUP whose sub-groups follow the fill mode (the same
  //  tree the track editor's Fill group and the animation system model):
  //  SOLID → one Color group (the fill IS the color); GRADIENT (linear /
  //  radial) → a Gradient Points group, each POINT carrying a Color group +
  //  a Position (Local) group (the point's place in the shape's local
  //  normalized space — exactly where the board's gradient gizmo renders
  //  it). The inputs show the CURRENT values — the animated units
  //  interpolated at the playhead, the authored values otherwise; edits
  //  auto-key the animated channels at the playhead. ----
  const hsl = rgbToHsl(hexToRgb(shape.color));
  const colorChannels = ["hue", "lightness", "contrast", "alpha"];

  /** The Color group's rows — shared by the solid Fill tree and every
   *  gradient POINT's nested Color group. `baseHsl` is the base the unit
   *  edits compose onto (the playhead's view), `commit` the composed-color
   *  write path, `contrastChannel` the contrast row's record channel (the
   *  RELATIVE unit's own value IS the record — not recoverable from the
   *  composed color), `alphaValue`/`commitAlpha` the transparency row's
   *  display + write. */
  interface ColorRowsConfig {
    baseHsl: { h: number; l: number; s: number };
    baseHue: number;
    baseLight: number;
    baseContrast: number;
    commit: (hex: string) => void;
    contrastChannel: string;
    contrastCoalesce: string;
    alphaValue: number;
    commitAlpha: (v: number) => void;
    alphaCoalesce: string;
    /** The hue/lightness/contrast rows' CHANNEL keys + coalescing keys (the
     *  top-level spellings, or the stop's "gradient.{stopId}.*"). */
    hueChannel: string;
    lightChannel: string;
    contrastRowChannel: string;
    hueCoalesce: string;
    lightCoalesce: string;
  }

  const buildColorRows = (box: HTMLElement, cfg: ColorRowsConfig): void => {
    box.appendChild(
      numberRow(
        ctx,
        "vector",
        shape.id,
        { label: "Hue°", channel: cfg.hueChannel, min: 0, max: 360, step: 1 },
        cfg.baseHue,
        (v) => cfg.commit(rgbToHex(hslToRgb({ ...cfg.baseHsl, h: v }))),
        cfg.hueCoalesce,
      ),
    );
    box.appendChild(
      numberRow(
        ctx,
        "vector",
        shape.id,
        { label: "Light%", channel: cfg.lightChannel, min: 0, max: 100, step: 1 },
        cfg.baseLight,
        (v) => cfg.commit(rgbToHex(hslToRgb({ ...cfg.baseHsl, l: v / 100 }))),
        cfg.lightCoalesce,
      ),
    );
    box.appendChild(
      numberRow(
        ctx,
        "vector",
        shape.id,
        { label: "Contrast%", channel: cfg.contrastRowChannel, min: 0, max: 100, step: 1 },
        cfg.baseContrast,
        (v) => {
          const c = (v - 50) / 50;
          const l = c > 0 ? cfg.baseHsl.l + c * (1 - cfg.baseHsl.l) : cfg.baseHsl.l * (1 + c);
          cfg.commit(rgbToHex(hslToRgb({ ...cfg.baseHsl, l: clamp(l, 0, 1) })));
          // CONTRAST is relative — the row's own value IS the record
          // (animated channels only; the register dot starts the channel)
          ctx.recordChannelValue?.("vector", shape.id, cfg.contrastChannel, v, cfg.contrastCoalesce);
        },
        cfg.contrastCoalesce,
      ),
    );
    box.appendChild(
      numberRow(
        ctx,
        "vector",
        shape.id,
        { label: "Alpha", channel: "alpha", min: 0, max: 1, step: 0.05 },
        cfg.alphaValue,
        cfg.commitAlpha,
        cfg.alphaCoalesce,
      ),
    );
  };

  /** The Color GROUP box (header + dot + the shared rows) — one config:
   *  the base HSL + display values, the composed-color write, the channel
   *  set, the contrast row's RECORD channel (the top-level "contrast" or
   *  the stop's "gradient.{stopId}.contrast") and the transparency row. */
  const colorGroupBox = (cfg: ColorRowsConfig & { channels: string[] }): HTMLElement =>
    groupBox(
      "Color",
      cfg.channels,
      (box) => {
        buildColorRows(box, cfg);
      },
      groupDot(ctx, "vector", shape.id, cfg.channels),
    );

  const gradStops = shapeGradientOf(shape);
  const gradientMode = gradStops != null && shapeShadingOf(shape) !== "solid" && gradStops.length >= 2;
  /** The per-gradient-POINT unit spellings (the animatable-registry's
   *  gradient stop units — the Fill tree's flattened channel set). */
  const GRADIENT_POINT_UNITS: readonly string[] = [
    "position.x",
    "position.y",
    "hue",
    "lightness",
    "contrast",
    "alpha",
  ];

  if (!gradientMode) {
    // ---- SOLID: Fill > Color (the single color group) ----
    // the authored HSL with the CURRENT animated hue/lightness merged in —
    // the base every unit edit composes onto (the playhead's view)
    const curHsl = {
      h: av.hue ?? hsl.h,
      l: av.lightness != null ? clamp(av.lightness / 100, 0, 1) : hsl.l,
      s: hsl.s,
    };
    wrap.appendChild(
      groupBox(
        "Fill",
        colorChannels,
        (box) => {
          box.appendChild(
            colorGroupBox({
              baseHsl: curHsl,
              baseHue: av.hue ?? hsl.h,
              baseLight: av.lightness ?? hsl.l * 100,
              baseContrast: av.contrast ?? 50,
              commit: (hex) => patchShape({ color: hex }),
              channels: colorChannels,
              hueChannel: "hue",
              lightChannel: "lightness",
              contrastRowChannel: "contrast",
              contrastChannel: "contrast",
              contrastCoalesce: ck("contrast"),
              hueCoalesce: ck("hue"),
              lightCoalesce: ck("lightness"),
              alphaValue: av.alpha ?? visual.opacity / 100,
              commitAlpha: (v) => ctx.setLayerOpacity(layerId, v * 100, ck("alpha")),
              alphaCoalesce: ck("alpha"),
            }),
          );
        },
        // no dot on the Fill header — the Color group carries its own
      ),
    );
  } else {
  // ---- GRADIENT: Fill > Gradient Points > Point N > (Color + Position
  //  (Local)) — every point of the (non-solid) gradient with >= 2 stops.
  //  The color commits compose the new part onto the stop's color and
  //  write the whole gradient through the patchGradientStop hook; the
  //  local x/y commits ride moveGradientStopLocal. ----
  const stops = gradStops!; // non-null whenever gradientMode holds
  const pointLocals = ctx.getGradientPointLocals?.(layerId) ?? null;
  const authoredAxis = gradientAxisOf(shape);
  // the whole Fill tree's flattened channel set (the Fill header dot)
  const allFillChannels: string[] = [];
  stops.forEach((stop, stopIndex) => {
    const stopId = gradientStopKeyOf(stop, stopIndex);
    for (const unit of GRADIENT_POINT_UNITS) allFillChannels.push(`gradient.${stopId}.${unit}`);
  });
  allFillChannels.push(...colorChannels);
  wrap.appendChild(
    groupBox(
      "Fill",
      allFillChannels,
      (box) => {
        box.appendChild(
          groupBox(
            "Gradient Points",
            [],
            (pointsBox) => {
              stops.forEach((stop, stopIndex) => {
                const stopId = gradientStopKeyOf(stop, stopIndex);
                const posXChannel = `gradient.${stopId}.position.x`;
                const posYChannel = `gradient.${stopId}.position.y`;
                const hueChannel = `gradient.${stopId}.hue`;
                const lightChannel = `gradient.${stopId}.lightness`;
                const contrastChannel = `gradient.${stopId}.contrast`;
                const alphaChannel = `gradient.${stopId}.alpha`;
                const stopChannels = [posXChannel, posYChannel, hueChannel, lightChannel, contrastChannel, alphaChannel];
                const stopColorChannels = [hueChannel, lightChannel, contrastChannel, alphaChannel];
                const stopPositionChannels = [posXChannel, posYChannel];
                const stopHsl = rgbToHsl(hexToRgb(stop.color));
                const authoredLocal = gradientStopLocalPositionAt(authoredAxis, stop.position);
                const composedLocal = pointLocals?.find((p) => p.id === stopId) ?? null;
                const localX = av[posXChannel] ?? composedLocal?.x ?? authoredLocal.x;
                const localY = av[posYChannel] ?? composedLocal?.y ?? authoredLocal.y;
                const curStopHsl = {
                  h: av[hueChannel] ?? stopHsl.h,
                  l: av[lightChannel] != null ? clamp(av[lightChannel] / 100, 0, 1) : stopHsl.l,
                  s: stopHsl.s,
                };
                const patchStop = (
                  patch: {
                    positionX?: number;
                    positionY?: number;
                    color?: string;
                    alpha?: number;
                    channel?: string;
                    recordValue?: number;
                  },
                  field: string,
                ): void => {
                  if (ctx.patchGradientStop != null) {
                    ctx.patchGradientStop(layerId, stopId, patch, ck(field));
                  }
                  // hook absent (headless/testing) — the gradient edits stay
                  // inert, exactly like the unwired register dots
                };
                /** Write one LOCAL axis of the point (boundary points move
                 *  the gradient axis endpoint, interior points slide). */
                const moveLocal = (axis: "x" | "y", v: number): void => {
                  ctx.moveGradientStopLocal?.(layerId, stopId, axis, v, ck(`grad-${stopId}-position-${axis}`));
                };
                pointsBox.appendChild(
                  groupBox(
                    `Point ${stopIndex + 1}`,
                    stopChannels,
                    (stopBox) => {
                      stopBox.appendChild(
                        groupBox(
                          "Position (Local)",
                          stopPositionChannels,
                          (posBox) => {
                            posBox.appendChild(
                              numberRow(
                                ctx,
                                "vector",
                                shape.id,
                                { label: "X", channel: posXChannel, min: 0, max: 1, step: 0.001 },
                                localX,
                                (v) => moveLocal("x", v),
                                ck(`grad-${stopId}-position-x`),
                              ),
                            );
                            posBox.appendChild(
                              numberRow(
                                ctx,
                                "vector",
                                shape.id,
                                { label: "Y", channel: posYChannel, min: 0, max: 1, step: 0.001 },
                                localY,
                                (v) => moveLocal("y", v),
                                ck(`grad-${stopId}-position-y`),
                              ),
                            );
                          },
                          groupDot(ctx, "vector", shape.id, stopPositionChannels),
                        ),
                      );
                      stopBox.appendChild(
                        colorGroupBox({
                          baseHsl: curStopHsl,
                          baseHue: av[hueChannel] ?? stopHsl.h,
                          baseLight: av[lightChannel] ?? stopHsl.l * 100,
                          baseContrast: av[contrastChannel] ?? 50,
                          commit: (hex) => patchStop({ color: hex }, `grad-${stopId}-color`),
                          channels: stopColorChannels,
                          hueChannel,
                          lightChannel,
                          contrastRowChannel: contrastChannel,
                          contrastChannel,
                          contrastCoalesce: ck(`grad-${stopId}-contrast`),
                          hueCoalesce: ck(`grad-${stopId}-hue`),
                          lightCoalesce: ck(`grad-${stopId}-lightness`),
                          alphaValue: av[alphaChannel] ?? 1,
                          commitAlpha: (v) => patchStop({ alpha: v, channel: alphaChannel }, `grad-${stopId}-alpha`),
                          alphaCoalesce: ck(`grad-${stopId}-alpha`),
                        }),
                      );
                    },
                    groupDot(ctx, "vector", shape.id, stopChannels),
                  ),
                );
              });
            },
            // no dot on the Gradient Points header — the per-point groups
            // and their sub-groups carry their own
          ),
        );
      },
      groupDot(ctx, "vector", shape.id, allFillChannels),
    ),
  );
  } // gradient mode
  return wrap;
}
