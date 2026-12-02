/**
 * Reusable UI (vanilla) — Track Editor View Context
 * ==================================================
 *
 * The UI Integration Contract for the vanilla animation-track editor
 * component (`track-editor-view.ts`). The application (UI Manager /
 * composition root) implements `TrackEditorViewContext` — typically a thin
 * bridge over the application's `AnimationTrackEngine` — and the component
 * consumes only this contract, never reaching into the application or the
 * domain engine directly.
 *
 * Rendering model
 * ---------------
 * - `onStateChange` fires after structural changes (operations, undo/redo,
 *   restore, transient `mutate`) → the editor re-renders (wholesale rebuild,
 *   or a targeted zoom update when only pixelsPerSecond changed).
 * - `onPlayheadChange` fires for playhead/playing/loop/speed changes → the
 *   editor updates the playhead overlay, transport controls and time readout
 *   imperatively WITHOUT a re-render.
 *
 * Selection is deliberately absent from this contract: the timeline domain
 * has no selection — the component keeps it as view-local state (mirrors how
 * the docking domain keeps selection out of its model).
 *
 * Architecture position: shared/reusable-ui/vanilla/track-editor (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2 (UI Manager
 * connects actions to visual surfaces), §14; docs/04 §12 (UI Interaction
 * Lifecycle), §18 (UI Integration Contract).
 */

import type { Clip, Keyframe, TimelineOperation, TimelineState } from "@shared/domain-foundation";

/**
 * Specialized CLIP-content template — the app-injected renderer for clips
 * the application owns (e.g. AUDIO clips whose body displays a waveform
 * instead of a plain label). The reusable component keeps positioning,
 * selection, drag-to-move and keyboard handling; the template decides
 * ownership, renders the clip's CONTENT and can veto resizing (audio
 * duration is fixed by the asset).
 *
 * This mirrors the layers row-template pattern: the component owns the
 * structural boxes, the app owns the specialized content inside them.
 */
export interface TrackLaneTemplate {
  /** Does the app own this clip's content (e.g. the clip's track carries an
   *  audio link)? Owned clips render through `renderClipContent`. */
  ownsClip(trackId: string, clip: Clip): boolean;
  /** Can this clip be edge-resized? (audio clips are move-only). */
  clipResizable(trackId: string, clip: Clip): boolean;
  /** Render the clip's content into the clip element. Called on every full
   *  render and on zoom changes (the width/pps changed — e.g. a waveform
   *  canvas redraws at the new density). */
  renderClipContent(trackId: string, clip: Clip, clipEl: HTMLElement, pps: number): void;
}

/**
 * Specialized KEYFRAME-shape template — the app-injected renderer for
 * keyframe GLYPHS and per-property sub-row labels (the same
 * embedded-specialized-template pattern as the lane template and the
 * layers row template). A track is the timeline row of ONE processed
 * object; its keyframes carry value CHANNELS (one per animated property).
 * The component owns the structure — merged summary lane, expandable
 * per-property sub-rows, positioning, channel tint, tooltip, selection and
 * drag; the app decides the SHAPE DESIGN of each property's keyframes
 * (diamond, triangle, square, …) and what a property's sub-row label
 * shows (display name, actions).
 */
export interface TrackKeyframeTemplate {
  /** Render ONE keyframe's shape design into the marker element (replaces
   *  the default diamond). Called on every render of every keyframe
   *  INSTANCE — the merged summary row and the property's sub-row both
   *  render the same keyframe. The element carries the channel color as
   *  `--ate-kf-chan-color` AND `color`, so `currentColor` glyphs inherit the
   *  property tint. */
  renderKeyframe(trackId: string, kf: Keyframe, markerEl: HTMLElement): void;
  /** Render one PROPERTY sub-row's label content (display name, color dot,
   *  record actions…). Absent → the component renders a channel-colored dot
   *  + the raw channel name. The label element carries `dataset.group` /
   *  `dataset.groupLabel` when the row sits inside a prop GROUP. */
  renderChannelLabel?(trackId: string, channel: string, labelEl: HTMLElement): void;
  /** Render one PROP GROUP header's label content (the group row of a value
   *  formed by child UNIT values — Position / Rotation / Scale / Fill / …).
   *  Absent → the component renders the group name + channel count. */
  renderGroupLabel?(trackId: string, group: TrackChannelGroup, labelEl: HTMLElement): void;
}

/**
 * A PROP GROUP — a value formed by CHILD UNIT values (the prop-group rule:
 * Position is formed by X/Y/Z, the Fill by hue/lightness/contrast/alpha,
 * …). The track editor's sub-rows are organized by these groups exactly
 * like the object-properties dock's groups; the UNITS are where keyframes
 * live and get edited. Shared by the component (rendering) and the app
 * templates (group labels + record-all actions).
 */
export interface TrackChannelGroup {
  /** Stable group key ("position", "fill", "fill.points.p.gs2.color", …). */
  key: string;
  /** Human label. */
  label: string;
  /** The group's FULL member channel set (units), in the canonical group
   *  order — for a group with SUBGROUPS this is the flattened membership of
   *  the whole subtree (the merged summary lane + the record-all button
   *  operate on it). */
  channels: string[];
  /** NESTED child groups (the FILL group's mode-based tree): solid fill →
   *  one "Color" subgroup; gradient fill → a "Gradient Points" subgroup
   *  whose per-point subgroups each carry a "Color" + a "Position (Local)"
   *  subgroup. Absent = a leaf group (its `channels` are its unit rows). */
  subgroups?: TrackChannelGroup[];
}

/** The canonical PROP GROUPS (channel → group membership + order). Channels
 *  of one track never mix families (a track is one object's row), so the
 *  vector (x/y) and scene3d (position.x/y/z) spellings share their group.
 *  COLOR is a GROUP — its value is formed by the UNIT channels hue /
 *  lightness / contrast / alpha (the prop-group rule, mirroring the
 *  object-properties dock's Color group). GRADIENT channels
 *  ("gradient.{stopId}.{prop}") bucket into PER-STOP groups (key
 *  "gradient.{stopId}") — see {@link groupChannels}. Unclaimed channels
 *  fall into "Other". */
const PROP_GROUP_DEFS: { key: string; label: string; channels: readonly string[] }[] = [
  { key: "position", label: "Position", channels: ["position.x", "position.y", "position.z", "x", "y"] },
  { key: "rotation", label: "Rotation", channels: ["rotation.x", "rotation.y", "rotation.z", "rotation"] },
  { key: "scale", label: "Scale", channels: ["scale.x", "scale.y", "scale.z", "scale"] },
  { key: "opacity", label: "Opacity", channels: ["opacity"] },
  { key: "color", label: "Color", channels: ["hue", "lightness", "contrast", "alpha"] },
  { key: "camera", label: "Camera", channels: ["focal", "fisheye"] },
  { key: "audio", label: "Audio", channels: ["volume", "pitch"] },
];

/** The FULL unit membership of one prop group — every unit the group's
 *  value is formed from, ANIMATED OR NOT (the props dock always shows the
 *  whole group; the track editor mirrors it so a group NEVER degrades into
 *  a bare unit row when only one unit carries keyframes — Color stays a
 *  collapsible parent of hue/lightness/contrast/alpha, Position of X/Y
 *  [Z], … exactly like the per-stop gradient groups). Single-unit groups
 *  (shape-family Rotation/Scale/Opacity) return their one channel — they
 *  keep collapsing to the unit row ("the group IS the unit"). */
function fullMembershipOf(key: string, present: readonly string[]): string[] {
  switch (key) {
    case "position":
      // scene3d spelling vs vector spelling — decided by the present family
      return present.some((c) => c.startsWith("position."))
        ? ["position.x", "position.y", "position.z"]
        : ["x", "y"];
    case "rotation":
      return present.some((c) => c.startsWith("rotation."))
        ? ["rotation.x", "rotation.y", "rotation.z"]
        : ["rotation"];
    case "scale":
      return present.some((c) => c.startsWith("scale."))
        ? ["scale.x", "scale.y", "scale.z"]
        : ["scale"];
    case "opacity":
      return ["opacity"];
    case "color":
      return ["hue", "lightness", "contrast", "alpha"];
    case "camera":
      return ["focal", "fisheye"];
    case "audio":
      return ["volume", "pitch"];
    default:
      return [...present];
  }
}

/** The gradient units' canonical order INSIDE one stop's group — mirrors
 *  the application's animatable-registry channel naming
 *  ("gradient.{stopId}.{prop}"); the shared layer keeps its own copy so it
 *  never imports from the application. The stop's position is the LOCAL
 *  POSITION GROUP of units x/y ("position.x"/"position.y") — the point's
 *  place in the shape's local space, exactly where the board's gradient
 *  gizmo renders it. */
const GRADIENT_UNIT_ORDER: readonly string[] = [
  "position.x",
  "position.y",
  "hue",
  "lightness",
  "contrast",
  "alpha",
];

/** Unit labels of the gradient channels (channelLabel maps
 *  "gradient.{stopId}.{prop}" to these — the FULL unit names; the
 *  in-group unit label shows just the axis letter). */
const GRADIENT_UNIT_LABELS: Record<string, string> = {
  "position.x": "Position X",
  "position.y": "Position Y",
  hue: "Hue",
  lightness: "Lightness",
  contrast: "Contrast",
  alpha: "Alpha",
};

/** The stop id of a per-stop GRADIENT group key ("gradient.{stopId}"),
 *  null when the key is not a gradient group. */
export function gradientGroupStopIdOf(groupKey: string): string | null {
  return groupKey.startsWith("gradient.") && groupKey.length > "gradient.".length
    ? groupKey.slice("gradient.".length)
    : null;
}

/** The FULL unit-channel membership of one gradient stop (its 5 canonical
 *  units, whether or not they carry keyframes yet) — the track editor's
 *  stop groups and the props dock's Gradient section enumerate every unit
 *  so their RECORD affordances can start animations, not only follow them. */
export function gradientStopChannels(stopId: string): string[] {
  return GRADIENT_UNIT_ORDER.map((unit) => `gradient.${stopId}.${unit}`);
}

/** Resolves a gradient stop id to its 1-based index among the OWNING
 *  shape's stops (the "Stop N" group labels). Absent or null = the caller
 *  falls back to the "Gradient point" label. */
export type GradientStopIndexResolver = (stopId: string) => number | null;

/** Group a track's channels (units) into the canonical PROP GROUPS, in
 *  group order; PER-STOP GRADIENT groups follow (every channel matching
 *  "gradient.{stopId}.*" buckets into its stop's group, stops in first-seen
 *  order, units in the canonical gradient order) — their label is "Stop N"
 *  through the optional resolver ("Gradient point" when it is absent or
 *  cannot resolve the stop). Channels no group claims fall into a trailing
 *  "Other" group so nothing is ever lost. EVERY multi-unit group carries
 *  its FULL unit membership (animated or not — the props dock's whole-group
 *  model: Color is always the collapsible parent of
 *  hue/lightness/contrast/alpha, Position of X/Y [Z], Camera of
 *  Focal/Fisheye, Audio of Volume/Pitch), so its header, record-all button
 *  and sub-row set stay complete; a group with exactly ONE unit collapses
 *  to that unit's own row (no redundant header — the unit label already
 *  carries the group's meaning: "Rotation", "Opacity", …) — except
 *  gradient groups, whose header carries the STOP identity. */
/** The options of {@link groupChannels}: the gradient stop-index resolver
 *  ("Stop N" labels) + the owning shape's FILL MODE — when the mode is
 *  known, the color/gradient channels group under the FILL GROUP with its
 *  mode-based sub-tree (solid → one Color group; gradient → Gradient
 *  Points, each point a Color + a Position group). */
export interface GroupChannelsOptions {
  resolveGradientStopIndex?: GradientStopIndexResolver;
  /** The owning shape's shading: "solid" | "linear" | "radial" | null
   *  (null/absent = unknown — the flat legacy grouping). */
  fillMode?: "solid" | "linear" | "radial" | null;
}

/** Flatten a group tree's channels (the merged-lane membership). */
function flattenGroupChannels(groups: readonly TrackChannelGroup[]): string[] {
  const out: string[] = [];
  const walk = (g: TrackChannelGroup): void => {
    for (const c of g.channels) out.push(c);
    for (const sg of g.subgroups ?? []) walk(sg);
  };
  for (const g of groups) walk(g);
  return out;
}

export function groupChannels(
  channels: readonly string[],
  optionsOrResolver?: GroupChannelsOptions | GradientStopIndexResolver,
): TrackChannelGroup[] {
  // back-compat: a bare resolver function is still accepted
  const opts: GroupChannelsOptions =
    typeof optionsOrResolver === "function"
      ? { resolveGradientStopIndex: optionsOrResolver }
      : (optionsOrResolver ?? {});
  const resolveGradientStopIndex = opts.resolveGradientStopIndex;
  const fillMode = opts.fillMode ?? null;
  const gradientRe =
    /^gradient\.(.+)\.(?:position\.x|position\.y|hue|lightness|contrast|alpha)$/;
  const isGradient = (c: string): boolean => gradientRe.test(c);
  const isColorUnit = (c: string): boolean =>
    c === "hue" || c === "lightness" || c === "contrast" || c === "alpha";

  // ── FILL-MODE-AWARE path (the Fill GROUP with its sub-tree) ──────────
  if (fillMode != null) {
    const solid = fillMode === "solid";
    // solid mode: the dormant gradient channels are NOT presented; the
    // color units group as Fill > Color. gradient mode: the gradient
    // channels group as Fill > Gradient Points > Point N > (Color +
    // Position (Local)); leftover color units stay as Fill > Color.
    const colorUnits = channels.filter(isColorUnit);
    const gradientChannels = channels.filter((c) => isGradient(c));
    const groups: TrackChannelGroup[] = [];
    const claimed = new Set<string>([...colorUnits, ...gradientChannels]);

    const fillSubgroups: TrackChannelGroup[] = [];
    if (colorUnits.length > 0) {
      fillSubgroups.push({
        key: "fill.color",
        label: "Color",
        channels: ["hue", "lightness", "contrast", "alpha"].filter((c) =>
          colorUnits.includes(c),
        ),
      });
    }
    if (!solid && gradientChannels.length > 0) {
      // per-point subgroups (first-seen stop order, canonical unit order)
      const stopIds: string[] = [];
      for (const channel of gradientChannels) {
        const m = gradientRe.exec(channel);
        if (m == null) continue;
        if (!stopIds.includes(m[1])) stopIds.push(m[1]);
      }
      const points: TrackChannelGroup[] = stopIds.map((stopId) => {
        const unit = (u: string): string => `gradient.${stopId}.${u}`;
        const index = resolveGradientStopIndex?.(stopId) ?? null;
        // EVERY point carries its FULL unit membership (the props dock's
        // Gradient section model: Color = hue/lightness/contrast/alpha,
        // Position (Local) = x/y — keyframed or not, so the per-unit record
        // buttons can START animations)
        const pointSubgroups: TrackChannelGroup[] = [
          {
            key: `fill.points.p.${stopId}.color`,
            label: "Color",
            channels: ["hue", "lightness", "contrast", "alpha"].map(unit),
          },
          {
            key: `fill.points.p.${stopId}.position`,
            label: "Position (Local)",
            channels: ["position.x", "position.y"].map(unit),
          },
        ];
        return {
          key: `fill.points.p.${stopId}`,
          label: index != null ? `Point ${index}` : "Gradient point",
          channels: flattenGroupChannels(pointSubgroups),
          subgroups: pointSubgroups,
        };
      });
      fillSubgroups.push({
        key: "fill.points",
        label: "Gradient Points",
        channels: flattenGroupChannels(points),
        subgroups: points,
      });
    }
    if (fillSubgroups.length > 0) {
      groups.push({
        key: "fill",
        label: "Fill",
        channels: flattenGroupChannels(fillSubgroups),
        subgroups: fillSubgroups,
      });
    }
    // the non-fill groups follow (transform/opacity/…)
    for (const def of PROP_GROUP_DEFS) {
      if (def.key === "color") continue; // claimed by the Fill tree above
      const present = def.channels.filter((c) => channels.includes(c));
      if (present.length > 0) {
        groups.push({ key: def.key, label: def.label, channels: fullMembershipOf(def.key, present) });
        for (const c of present) claimed.add(c);
      }
    }
    const other = channels.filter((c) => !claimed.has(c));
    if (other.length > 0) groups.push({ key: "other", label: "Other", channels: other });
    return groups;
  }

  // ── LEGACY flat path (unknown fill mode — scene3d/audio/unresolved) ──
  const groups: TrackChannelGroup[] = [];
  const claimed = new Set<string>();
  for (const def of PROP_GROUP_DEFS) {
    const present = def.channels.filter((c) => channels.includes(c));
    if (present.length > 0) {
      groups.push({ key: def.key, label: def.label, channels: fullMembershipOf(def.key, present) });
      for (const c of present) claimed.add(c);
    }
  }
  // per-stop gradient groups (first-seen stop order, canonical unit order)
  const rest = channels.filter((c) => !claimed.has(c));
  const stopIds: string[] = [];
  for (const channel of rest) {
    const m = gradientRe.exec(channel);
    if (m == null) continue;
    if (!stopIds.includes(m[1])) stopIds.push(m[1]);
  }
  for (const stopId of stopIds) {
    const units = GRADIENT_UNIT_ORDER.map((unit) => `gradient.${stopId}.${unit}`);
    const present = units.filter((c) => channels.includes(c));
    if (present.length === 0) continue;
    for (const c of present) claimed.add(c);
    const index = resolveGradientStopIndex?.(stopId) ?? null;
    groups.push({
      key: `gradient.${stopId}`,
      label: index != null ? `Stop ${index}` : "Gradient point",
      channels: present,
    });
  }
  const other = channels.filter((c) => !claimed.has(c));
  if (other.length > 0) groups.push({ key: "other", label: "Other", channels: other });
  return groups;
}

/** Deterministic channel color (string hash → hue). Keyframes on one track
 *  may transition different value channels (a track per processed object,
 *  keyframes per property) — the tint keeps properties distinguishable on
 *  the merged lane, in sub-rows and in app templates. */
export function channelColor(channel: string): string {
  let h = 0;
  for (let i = 0; i < channel.length; i++) {
    h = (h * 31 + channel.charCodeAt(i)) % 360;
  }
  return `hsl(${h} 70% 60%)`;
}

/** Friendly channel labels (sub-rows, tooltips). Raw keys fall through
 *  unchanged — future channels stay readable without touching this map.
 *  There is no "color" entry: COLOR is a GROUP (its hue/lightness/
 *  contrast/alpha units carry the entries). */
const CHANNEL_LABELS: Record<string, string> = {
  x: "X",
  y: "Y",
  rotation: "Rotation",
  scale: "Scale",
  opacity: "Opacity",
  hue: "Hue",
  lightness: "Lightness",
  contrast: "Contrast",
  alpha: "Alpha",
  "position.x": "Position X",
  "position.y": "Position Y",
  "position.z": "Position Z",
  "rotation.x": "Rotation X",
  "rotation.y": "Rotation Y",
  "rotation.z": "Rotation Z",
  "scale.x": "Scale X",
  "scale.y": "Scale Y",
  "scale.z": "Scale Z",
  focal: "Focal",
  fisheye: "Fisheye",
  volume: "Volume",
  pitch: "Pitch",
};

/** The display label of a channel key (the raw key when unknown). Gradient
 *  channels ("gradient.{stopId}.{prop}") label with their UNIT ("X", "Y",
 *  "Hue", …) — the owning stop's identity lives in the group header; the
 *  position units match by LONGEST suffix so stop ids with dots stay
 *  unambiguous. */
export function channelLabel(channel: string): string {
  if (channel.startsWith("gradient.")) {
    for (const unit of GRADIENT_UNIT_ORDER) {
      if (channel.endsWith(`.${unit}`)) {
        return GRADIENT_UNIT_LABELS[unit] ?? channel;
      }
    }
  }
  return CHANNEL_LABELS[channel] ?? channel;
}

/** The UNIT label of a channel inside its prop group — the group header
 *  already carries the composite's name ("Position", "Stop 2"), so its
 *  units show their axis/trait only ("position.x" → "X", "rotation.y" →
 *  "Y", "gradient.gs3.hue" → "Hue", "gradient.gs3.position.x" → "X");
 *  ungrouped spellings keep their full label. */
export function channelUnitLabel(channel: string): string {
  const axis = /^(?:position|rotation|scale)\.([xyz])$/.exec(channel);
  if (axis) return axis[1].toUpperCase();
  if (channel.startsWith("gradient.")) {
    if (channel.endsWith(".position.x")) return "X";
    if (channel.endsWith(".position.y")) return "Y";
  }
  return channelLabel(channel);
}

/** The ANIMATION MANAGEMENT surface — whole animations (each its own
 *  complete timeline), NOT per-track. The track editor's toolbar renders
 *  the selection menu (one entry per animation — the active one marked) +
 *  a create button + a remove button (with its own verify popup) from this
 *  contract; the board / 3D viewport / props docks follow the ACTIVE
 *  animation through the underlying engine (a switch changes every
 *  evaluated value). Absent = the toolbar hides the cluster (single-
 *  animation consumers keep the plain transport bar). */
export interface TrackEditorAnimations {
  /** Every animation (id + display name), list order. */
  list(): { id: string; name: string }[];
  /** The ACTIVE animation's id (the one every dock watches). */
  activeId(): string;
  /** Make ONE animation active (the board/viewport/props follow). */
  select(id: string): void;
  /** Create a NEW empty animation and make it active. */
  create(): void;
  /** Remove ONE animation (refuses the last remaining one — the call is a
   *  no-op then). The toolbar's verify popup guards this call. */
  remove(id: string): void;
  /** Rename ONE animation (empty names are refused by the impl). */
  rename(id: string, name: string): void;
  /** Animation-list changes (switch / add / remove / rename). */
  onChange(cb: () => void): () => void;
}

/**
 * The track-editor view contract. Implemented by the application.
 *
 * Structural mutations go through `execute` (undoable operations routed
 * through the canonical pipeline); continuous/transient state changes go
 * through `mutatePlayhead` / `mutate` (no history entries).
 */
export interface TrackEditorViewContext {
  // ---- read models ----
  /** Fresh clone of the authoritative timeline state (safe to read for rendering). */
  getState(): TimelineState;

  // ---- subscriptions (each returns an unsubscribe function) ----
  /** Structural changes → full re-render (zoom-only changes get a targeted update). */
  onStateChange(cb: () => void): () => void;
  /** Playhead/playing/loop/speed changes → targeted imperative update. */
  onPlayheadChange(cb: () => void): () => void;

  // ---- structural mutations (undoable) ----
  /** Execute a timeline operation. `error` is a human-readable message. */
  execute(op: TimelineOperation): { ok: true } | { ok: false; error: string };

  // ---- direct domain mutations (continuous gestures, NO history entries) ----
  /** Mutate playhead-channel fields: playhead/playing/loop/speed. */
  mutatePlayhead(fn: (s: TimelineState) => void): void;
  /** Mutate other transient fields: pixelsPerSecond/snapInterval/…. */
  mutate(fn: (s: TimelineState) => void): void;

  // ---- id issuance (bumps the authoritative counter) ----
  nextTrackId(): string;
  nextKeyframeId(): string;
  nextClipId(): string;

  // ---- optional sub-row expansion persistence ----
  /** The component keeps sub-row expansion as VIEW-LOCAL state, but a dock
   *  re-render (undo/redo rebuilds panel content) remounts it fresh. The app
   *  may persist the per-track expansion through these hooks so the
   *  collapsed/expanded state survives remounts. Absent = component-local. */
  isTrackExpanded?(trackId: string): boolean;
  /** Persist an expansion change (called on every chevron toggle). */
  setTrackExpanded?(trackId: string, expanded: boolean): void;

  // ---- optional gradient group labels ----
  /** Resolve a gradient stop id to its 1-based index among the OWNING
   *  shape's stops — the per-stop GRADIENT groups ("gradient.{stopId}")
   *  label as "Stop N" through this resolver. Absent, or null for an
   *  unresolvable stop → the fallback "Gradient point" label. */
  resolveGradientStopIndex?(stopId: string): number | null;

  // ---- optional fill-mode grouping ----
  /** The track's FILL MODE (the owning layer's shape shading): "solid" →
   *  the Fill group shows ONE Color subgroup; "linear" / "radial" → the
   *  Gradient Points tree (per point: Color + Position (Local)); the
   *  dormant gradient channels are hidden in solid mode. Absent or null →
   *  the flat legacy grouping. A fill-mode switch re-renders the tree
   *  (through `onStateChange` — the app feeds board changes into it). */
  fillModeOfTrack?(trackId: string): "solid" | "linear" | "radial" | null;

  // ---- optional integrations ----
  /** App-injected clip-content template (e.g. audio waveforms). Absent =
   *  every clip renders the generic label body. */
  laneTemplate?: TrackLaneTemplate;
  /** App-injected keyframe-shape template (per-property glyph designs +
   *  sub-row labels). Absent = every keyframe renders the generic diamond
   *  and sub-rows label with the raw channel name. */
  keyframeTemplate?: TrackKeyframeTemplate;
  /** App-provided WHOLE-ANIMATION management (selection menu + create /
   *  remove in the toolbar). Absent = the toolbar hides the cluster. */
  animations?: TrackEditorAnimations;
}
