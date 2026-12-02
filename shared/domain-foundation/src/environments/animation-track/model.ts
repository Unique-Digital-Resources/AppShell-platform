/**
 * Animation-Track Domain Foundation — Timeline Model
 * ====================================================
 *
 * Factories, id issuers, clone, and lookup helpers. Mirrors the docking
 * domain's model conventions:
 *   - Ids are counter-issued and never renumbered on removal (gaps are fine).
 *   - The counter (`nextId`) is part of the state and shared by all id kinds
 *     (like docking's single d-counter).
 *   - Structural mutations go through operations; model helpers only
 *     construct and locate.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  DEFAULT_DURATION,
  DEFAULT_PPS,
  type Clip,
  type Keyframe,
  type TimelineState,
  type Track,
  type TrackType,
} from "./types";

/** Fresh empty timeline with sane defaults (no tracks, playhead 0, zoom default). */
export function createTimelineState(): TimelineState {
  return {
    tracks: [],
    duration: DEFAULT_DURATION,
    playhead: 0,
    playing: false,
    loop: false,
    speed: 1,
    snapInterval: 0,
    pixelsPerSecond: DEFAULT_PPS,
    nextId: 0,
  };
}

/** Issue the next track id ("tr{n}"). Bumps the shared counter. */
export function nextTrackId(state: TimelineState): string {
  state.nextId += 1;
  return `tr${state.nextId}`;
}

/** Issue the next keyframe id ("kf{n}"). Bumps the shared counter. */
export function nextKeyframeId(state: TimelineState): string {
  state.nextId += 1;
  return `kf${state.nextId}`;
}

/** Issue the next clip id ("cl{n}"). Bumps the shared counter. */
export function nextClipId(state: TimelineState): string {
  state.nextId += 1;
  return `cl${state.nextId}`;
}

/** Build a track with a counter-issued id. Both arrays start empty. */
export function createTrack(state: TimelineState, type: TrackType, name: string): Track {
  return {
    id: nextTrackId(state),
    name,
    type,
    owner: null,
    keyframes: [],
    clips: [],
    visible: true,
    locked: false,
    color: null,
  };
}

/** Build a keyframe with a counter-issued id (default linear transition). */
export function createKeyframe(
  state: TimelineState,
  time: number,
  value: number,
  channel: string | null = null,
): Keyframe {
  return { id: nextKeyframeId(state), time, value, transition: "linear", channel };
}

/** Build a clip with a counter-issued id (theme-default color). */
export function createClip(state: TimelineState, start: number, end: number, label: string): Clip {
  return { id: nextClipId(state), start, end, label, color: null };
}

/** Deep clone the whole state (tracks, keyframes, clips). */
export function cloneTimelineState(state: TimelineState): TimelineState {
  return structuredClone(state);
}

/** Find a track by id. Returns the live object reference or null. */
export function findTrack(state: TimelineState, id: string): Track | null {
  return state.tracks.find((t) => t.id === id) ?? null;
}

/** Find a keyframe by id within a track. Returns the live reference or null. */
export function findKeyframe(state: TimelineState, trackId: string, kfId: string): Keyframe | null {
  const track = findTrack(state, trackId);
  if (!track) return null;
  return track.keyframes.find((k) => k.id === kfId) ?? null;
}

/** Find a clip by id within a track. Returns the live reference or null. */
export function findClip(state: TimelineState, trackId: string, clipId: string): Clip | null {
  const track = findTrack(state, trackId);
  if (!track) return null;
  return track.clips.find((c) => c.id === clipId) ?? null;
}
