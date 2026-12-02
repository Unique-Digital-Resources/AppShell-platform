/**
 * Animation-Track Domain Foundation — Type Model
 * ================================================
 *
 * Headless timeline / animation-track state model (the "timeline"
 * environment). Ported from the `animation-track-editor` UI component
 * (vanilla TS) and reshaped to follow AppShell's domain-foundation
 * conventions:
 *   - Stable, opaque identity (counter-issued tr/kf/cl ids).
 *   - Operations are value-type discriminated unions applied through
 *     `applyTimelineOperation` (clone → mutate → normalize → validate).
 *   - Outcomes carry inverse data for undo.
 *   - Whole-state validation + deterministic normalization.
 *   - NO DOM, canvas, pointer input, playback clocks, or rendering here.
 *
 * Deliberate differences from the source component:
 *   - No `selected` flags anywhere — selection is view state owned by the
 *     UI (mirrors how the docking domain keeps selection out of its model).
 *   - Optional fields became required-with-null so every Track/Keyframe/Clip
 *     has a total, JSON-safe shape.
 *   - Ids are counter-issued ("tr{n}"/"kf{n}"/"cl{n}") instead of random
 *     uid()s so serialization round-trips losslessly.
 *   - pixelsPerSecond (zoom) is persisted view state, like flexGrow in
 *     docking — it lives in the state, not in the renderer.
 *
 * JS reference: ui-components animation-track-editor (Track/Keyframe/Clip).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type TrackType = "keyframe" | "clip";

/** Transition curve from a keyframe to the NEXT keyframe. */
export type KeyframeTransition =
  | "linear"
  | "ease"
  | "ease-in"
  | "ease-out"
  | "step"
  | "hold";

/** Runtime list of valid `KeyframeTransition` values (for import checks). */
export const KEYFRAME_TRANSITIONS: readonly string[] = [
  "linear",
  "ease",
  "ease-in",
  "ease-out",
  "step",
  "hold",
];

export interface Keyframe {
  /** Stable opaque id, e.g. "kf7". */
  id: string;
  /** Seconds, within [0, duration] (normalization clamps). */
  time: number;
  value: number;
  /** Transition curve to the NEXT keyframe. */
  transition: KeyframeTransition;
  /** Value channel this keyframe transitions (e.g. "x", "rotation",
   *  "opacity", "volume", "pitch") — the host app's property name.
   *  Keyframes on ONE track may carry different channels (a track per
   *  processed object, keyframes per property); null = unchanneled (the
   *  track drives a single plain value — keyframe tracks only). */
  channel: string | null;
}

export interface Clip {
  /** Stable opaque id, e.g. "cl3". */
  id: string;
  /** Seconds, >= 0 (normalization clamps). */
  start: number;
  /** Seconds, <= duration, end - start >= MIN_CLIP_WIDTH. */
  end: number;
  label: string;
  /** CSS color or null (theme default). */
  color: string | null;
}

export interface Track {
  /** Stable opaque id, e.g. "tr1". */
  id: string;
  name: string;
  type: TrackType;
  /** Grouping owner label or null. */
  owner: string | null;
  /** Sorted ascending by time. Clip tracks carry CHANNELLED property
   *  keyframes only (a clip track is the timeline representation of ONE
   *  media object — its clips place it in time, its channeled keyframes
   *  animate its properties; unchanneled keyframes are meaningless there). */
  keyframes: Keyframe[];
  /** Clip tracks only. Keyframe tracks: always []. */
  clips: Clip[];
  visible: boolean;
  locked: boolean;
  /** CSS color or null (theme default). */
  color: string | null;
}

export interface TimelineState {
  tracks: Track[];
  /** Seconds, >= MIN_DURATION. */
  duration: number;
  /** Seconds, clamped to [0, duration]. */
  playhead: number;
  playing: boolean;
  loop: boolean;
  /** [MIN_SPEED, MAX_SPEED]. */
  speed: number;
  /** Seconds; 0 = snapping off. */
  snapInterval: number;
  /** Zoom — persisted view state (like flexGrow in docking), >= MIN_PPS. */
  pixelsPerSecond: number;
  /** Monotonic id counter, part of state (like DockLayout.nextId). */
  nextId: number;
}

/** Minimum clip width in seconds (the source's 0.05s resize floor). */
export const MIN_CLIP_WIDTH = 0.05;
/** Minimum timeline duration in seconds. */
export const MIN_DURATION = 1;
/** Minimum playback speed multiplier. */
export const MIN_SPEED = 0.1;
/** Maximum playback speed multiplier. */
export const MAX_SPEED = 10;
/** Minimum zoom (pixels per second). */
export const MIN_PPS = 10;
/** Default timeline duration in seconds. */
export const DEFAULT_DURATION = 10;
/** Default zoom (pixels per second). */
export const DEFAULT_PPS = 100;
