/**
 * Application Frontend — Track Keyframe Template
 * =================================================
 * The app's specialized KEYFRAME-SHAPE template for the reusable track
 * editor: every animated PROPERTY (value channel) gets its own keyframe
 * glyph DESIGN — position X ▶, position Y ▲, rotation ⟳, scale ■, opacity ◆,
 * volume ●, pitch ▼ — externalized from the reusable component exactly like
 * the layers row template and the audio lane (waveform) template. The
 * component keeps structure (merged summary lane, per-property sub-rows,
 * positioning, channel tint, tooltip, selection, drag); this template owns
 * the visual identity.
 *
 * The sub-row LABELS render through the same template: display name from the
 * app's animatable-property registries (shapes + audio) plus a
 * record-at-playhead button (◆+) that runs the data-driven record commands —
 * starting AND re-recording property animations right where they're shown.
 *
 * Architecture position: application/frontend (application-specific UI
 * coordination; consumes the reusable track-editor keyframe template
 * contract).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import type { Keyframe, ShapeGradientStop } from "@shared/domain-foundation";
import { findGradientStopIndexById } from "@shared/domain-foundation";
import type {
  TrackChannelGroup,
  TrackKeyframeTemplate,
} from "@shared/reusable-ui/vanilla/track-editor/context";
import { channelUnitLabel } from "@shared/reusable-ui/vanilla/track-editor/context";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import type { GraphicsDocumentEngine } from "../domain-engine/document-engine";
import {
  animatablePropertyOf,
  audioAnimatablePropertyOf,
  scene3dAnimChannelOf,
  type AudioAnimProperty,
} from "../domain-engine/graphics-document";
import {
  gradientChannelLabel,
  isGradientChannel,
  parseGradientChannel,
  GRADIENT_STOP_PROPS,
  type ItemAnimChannel,
} from "../domain-engine/animatable-registry";

// ─── Keyframe shape designs (per-property glyphs, 12px, currentColor) ───────

/** The classic keyframe diamond — the default/fallback glyph. */
const GLYPH_DIAMOND = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 2.5L13.5 8 8 13.5 2.5 8z"/></svg>`;
/** Position X: right-pointing triangle (horizontal axis hint). */
const GLYPH_TRI_RIGHT = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5 3.5l6.5 4.5L5 12.5z"/></svg>`;
/** Position Y: up-pointing triangle (vertical axis hint). */
const GLYPH_TRI_UP = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 3l5.5 8h-11z"/></svg>`;
/** Rotation: circular arc with an arrowhead. */
const GLYPH_ROTATE = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M13 8A5 5 0 1 1 8 3"/><path d="M8 0.6L11.4 3 8 5.4z" fill="currentColor" stroke="none"/></svg>`;
/** Scale: filled square. */
const GLYPH_SQUARE = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1"/></svg>`;
/** Volume: filled circle. */
const GLYPH_CIRCLE = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="4.5"/></svg>`;
/** Pitch: down-pointing triangle (pitch-shift hint). */
const GLYPH_TRI_DOWN = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 13L2.5 5h11z"/></svg>`;

/** Record-keyframe-at-playhead button glyph (diamond + plus). */
const GLYPH_RECORD = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M5 3.8L8.2 7 5 10.2 1.8 7z"/><path d="M12.5 5.5v5M10 8h5"/></svg>`;

/** The app's property → glyph design registry. Unknown channels fall back
 *  to the classic diamond (still tinted by the channel color) — there is no
 *  "color" entry: COLOR is a GROUP (its hue/lightness/contrast/alpha units
 *  and the gradient stops' units fall through to the diamond). */
const CHANNEL_GLYPHS: Record<string, string> = {
  x: GLYPH_TRI_RIGHT,
  y: GLYPH_TRI_UP,
  rotation: GLYPH_ROTATE,
  scale: GLYPH_SQUARE,
  opacity: GLYPH_DIAMOND,
  volume: GLYPH_CIRCLE,
  pitch: GLYPH_TRI_DOWN,
};

/** The app's property → display label registry (shapes + audio + the
 *  scene3d channels through their registry; raw keys fall through). */
function channelLabel(channel: string): string {
  return (
    animatablePropertyOf(channel)?.label ??
    audioAnimatablePropertyOf(channel)?.label ??
    scene3dAnimChannelOf(channel)?.label ??
    channel
  );
}

/** The gradient stops of an ITEM TRACK's shape (null when the track's layer
 *  has no gradient) — the per-stop labels + record entries resolve stop
 *  identities through it. */
function gradientStopsOfTrack(
  doc: GraphicsDocumentEngine,
  trackId: string,
): ShapeGradientStop[] | null {
  const layerId = doc.layerOfItemTrack(trackId);
  return layerId == null ? null : doc.selectedShapeGradient(layerId);
}

/** The FULL label of one channel on one track: registry labels for the
 *  static channels; "Stop N · {Unit}" (or "Gradient point · {Unit}" when
 *  the stop no longer resolves) for the per-stop gradient channels. */
function trackChannelLabel(doc: GraphicsDocumentEngine, trackId: string, channel: string): string {
  const grad = parseGradientChannel(channel);
  if (grad == null) return channelLabel(channel);
  const stops = gradientStopsOfTrack(doc, trackId);
  const index = stops != null ? findGradientStopIndexById(stops, grad.stopId) : -1;
  const who = index >= 0 ? `Stop ${index + 1}` : "Gradient point";
  return `${who} · ${gradientChannelLabel(grad.prop)}`;
}

/** The gradient channels of one stop of an ITEM TRACK's shape, in the
 *  canonical unit order — EMPTY when the track's layer has no gradient (or
 *  the shape is solid). The group header's RECORD-ALL button and the label
 *  resolution enumerate the stop's full unit membership. */
function gradientChannelsOfGroup(
  doc: GraphicsDocumentEngine,
  trackId: string,
  stopId: string,
): string[] {
  const stops = gradientStopsOfTrack(doc, trackId);
  if (stops == null || findGradientStopIndexById(stops, stopId) < 0) return [];
  return GRADIENT_STOP_PROPS.map((prop) => `gradient.${stopId}.${prop}`);
}

// ─── The template ───────────────────────────────────────────────────────────

export interface TrackKeyframeTemplateDeps {
  /** The document engine: track → item/audio mappings + effective values. */
  doc: GraphicsDocumentEngine;
  /** Command runner (the same registry the palette/menus use). */
  runCommand: (id: string, data?: unknown) => boolean;
}

/**
 * Create the app's keyframe-shape template. `renderKeyframe` runs for every
 * keyframe INSTANCE (the merged summary row + the property sub-row), so one
 * glyph design consistently identifies a property everywhere it appears.
 */
export function createTrackKeyframeTemplate(deps: TrackKeyframeTemplateDeps): TrackKeyframeTemplate {
  const { doc, runCommand } = deps;

  return {
    renderKeyframe(_trackId: string, kf: Keyframe, markerEl: HTMLElement): void {
      const channel = kf.channel;
      markerEl.innerHTML = channel != null
        ? (CHANNEL_GLYPHS[channel] ?? GLYPH_DIAMOND)
        : GLYPH_DIAMOND;
    },

    renderChannelLabel(trackId: string, channel: string, labelEl: HTMLElement): void {
      // inside a prop GROUP the row shows the UNIT label ("X" under
      // Position, "Hue" under Stop 2); standalone rows keep the full
      // channel label ("Stop 2 · Hue" for gradient channels)
      const inGroup = labelEl.dataset.group != null;
      const label = inGroup ? channelUnitLabel(channel) : trackChannelLabel(doc, trackId, channel);
      labelEl.appendChild(el("span", { class: "ate-chan-dot" }));
      labelEl.appendChild(el("span", { class: "ate-chan-name" }, [label]));

      // Record-at-playhead button — only for channels the app's registries
      // know (the static registries + the DYNAMIC gradient channels) and
      // only when the owning item/audio/scene object resolves (Godot-style
      // key button on the property track)
      const audioObj = doc.audioOfTrack(trackId);
      const layerId = audioObj == null ? doc.layerOfItemTrack(trackId) : null;
      const scene3dObject = audioObj == null && layerId == null ? doc.scene3dObjectOfTrack(trackId) : null;
      if (audioObj == null && layerId == null && scene3dObject == null) return;
      if (
        animatablePropertyOf(channel) == null &&
        audioAnimatablePropertyOf(channel) == null &&
        scene3dAnimChannelOf(channel) == null &&
        !isGradientChannel(channel)
      ) {
        return;
      }

      const btn = el("button", {
        type: "button",
        class: "ate-track-btn tk-record",
        "aria-label": `Record ${label} keyframe at playhead`,
        title: `Record ${label} keyframe at playhead`,
      });
      btn.innerHTML = GLYPH_RECORD;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (audioObj != null) {
          runCommand("audio.animate-keyframe", { trackId, property: channel as AudioAnimProperty });
        } else if (scene3dObject != null) {
          runCommand("scene3d.animate-keyframe", { objectId: scene3dObject, channel });
        } else if (layerId != null) {
          runCommand("item.animate-keyframe", { layerId, property: channel as ItemAnimChannel });
        }
      });
      labelEl.appendChild(btn);
    },

    renderGroupLabel(trackId: string, group: TrackChannelGroup, labelEl: HTMLElement): void {
      // the GROUP header (a value formed by child UNIT values — Position,
      // Fill, Stop 2, …): name + unit count + a RECORD-ALL button that
      // records a keyframe for EVERY unit of the group at the playhead (the
      // object-properties dock's group register-all dot, mirrored here).
      // GRADIENT stop groups enumerate the stop's FULL unit membership —
      // the button can START the not-yet-animated units, exactly like the
      // props dock's per-stop group dot.
      // The POSITION group is the LOCAL one: the vector spelling (x/y) is
      // the animated LOCAL position (the Global group is a derived,
      // read-only view the object-properties dock shows); the scene3d
      // spelling (position.*) is local to the parent — both label Local.
      let groupLabel = group.label;
      if (group.key === "position") groupLabel = "Position (Local)";
      const audioObj = doc.audioOfTrack(trackId);
      const layerId = audioObj == null ? doc.layerOfItemTrack(trackId) : null;
      const scene3dObject =
        audioObj == null && layerId == null ? doc.scene3dObjectOfTrack(trackId) : null;
      // GRADIENT point groups — the legacy flat key ("gradient.{stopId}")
      // and the FILL tree's nested key ("fill.points.p.{stopId}" [ +
      // ".color" / ".position"]): resolve the stop against the shape's
      // gradient, then record the group's OWN channel set (the nested
      // Color/Position subgroups carry exactly their units; the point
      // group's channels are the full 6-unit membership).
      let gradientStopId: string | null = null;
      if (group.key.startsWith("gradient.")) {
        gradientStopId = group.key.slice("gradient.".length);
      } else if (group.key.startsWith("fill.points.p.")) {
        const rest = group.key.slice("fill.points.p.".length);
        gradientStopId = rest.endsWith(".color") || rest.endsWith(".position")
          ? rest.slice(0, rest.lastIndexOf("."))
          : rest;
      }
      const gradientValid =
        gradientStopId != null && layerId != null
          ? gradientChannelsOfGroup(doc, trackId, gradientStopId).length > 0
          : false;
      const channels = gradientValid || gradientStopId == null ? group.channels : [];
      labelEl.appendChild(el("span", { class: "ate-group-name" }, [groupLabel]));
      labelEl.appendChild(
        el("span", { class: "ate-group-count" }, [String(channels.length)]),
      );
      if (audioObj == null && layerId == null && scene3dObject == null) return;
      const known = channels.every(
        (c) =>
          animatablePropertyOf(c) != null ||
          audioAnimatablePropertyOf(c) != null ||
          scene3dAnimChannelOf(c) != null ||
          isGradientChannel(c),
      );
      if (!known) return;

      const btn = el("button", {
        type: "button",
        class: "ate-track-btn tk-record",
        "aria-label": `Record ${group.label} keyframes (all channels) at playhead`,
        title: `Record a keyframe for every ${group.label} channel at the playhead`,
      });
      btn.innerHTML = GLYPH_RECORD;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        for (const channel of channels) {
          if (audioObj != null) {
            runCommand("audio.animate-keyframe", { trackId, property: channel as AudioAnimProperty });
          } else if (scene3dObject != null) {
            runCommand("scene3d.animate-keyframe", { objectId: scene3dObject, channel });
          } else if (layerId != null) {
            runCommand("item.animate-keyframe", { layerId, property: channel as ItemAnimChannel });
          }
        }
      });
      labelEl.appendChild(btn);
    },
  };
}
