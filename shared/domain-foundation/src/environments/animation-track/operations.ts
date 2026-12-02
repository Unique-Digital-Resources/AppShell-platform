/**
 * Animation-Track Domain Foundation — Operations & Outcomes
 * ===========================================================
 *
 * Value-type structural operations for the timeline state, mirroring the
 * docking domain's `applyOperation` pipeline:
 *
 *   AddTrack        — append a track at the end (top of the list)
 *   RemoveTrack     — delete a track
 *   SetTrackMeta    — patch name/visible/locked/owner/color
 *   AddKeyframe     — append a keyframe (channeled required on clip tracks;
 *                     normalization sorts/clamps)
 *   MoveKeyframe    — set a keyframe's final time (gesture-commit op)
 *   SetKeyframeValue — set a keyframe's animated value (record op)
 *   RemoveKeyframes — batch removal, idempotent for missing ids
 *   AddClip         — append a clip (normalization clamps)
 *   UpdateClip      — set a clip's final start/end (gesture-commit op)
 *   RemoveClips     — batch removal, idempotent for missing ids
 *   SetDuration     — change timeline length (content clamped/dropped)
 *   SetTracks       — wholesale import (deserialize/reset path)
 *
 * Each operation:
 *   1. clones the state (candidate),
 *   2. mutates the candidate,
 *   3. normalizes (shared pass),
 *   4. validates (steady-state gate),
 *   5. on success commits (swaps the candidate's fields into the passed
 *      state) + returns a TimelineOutcome with UndoData.
 *
 * On failure the original state is untouched (first violated rule returned).
 * Transient state changes (playhead scrubbing, playing, loop, speed, zoom,
 * snap) are NOT operations — the host mutates them directly, mirroring how
 * the docking domain keeps transient view state out of its op union.
 *
 * UndoData captures the previous-state clone plus created ids (docking's
 * UndoData spirit — the DomainEngine wraps this in an ExecutedStep).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { cloneTimelineState, findClip, findKeyframe, findTrack } from "./model";
import type { Clip, Keyframe, TimelineState, Track } from "./types";
import { normalizeTimeline } from "./normalization";
import { validateTimeline } from "./validation";
import type { TimelineError } from "./error";

/** Patchable track metadata (SetTrackMeta). Only listed fields change. */
export interface TrackMetaPatch {
  name?: string;
  visible?: boolean;
  locked?: boolean;
  owner?: string | null;
  color?: string | null;
}

export interface TimelineOperationAddTrack {
  type: "AddTrack";
  track: Track;
}
export interface TimelineOperationRemoveTrack {
  type: "RemoveTrack";
  trackId: string;
}
export interface TimelineOperationSetTrackMeta {
  type: "SetTrackMeta";
  trackId: string;
  patch: TrackMetaPatch;
}
export interface TimelineOperationAddKeyframe {
  type: "AddKeyframe";
  trackId: string;
  keyframe: Keyframe;
}
export interface TimelineOperationMoveKeyframe {
  type: "MoveKeyframe";
  trackId: string;
  keyframeId: string;
  toTime: number;
}
export interface TimelineOperationSetKeyframeValue {
  type: "SetKeyframeValue";
  trackId: string;
  keyframeId: string;
  value: number;
}
export interface TimelineOperationRemoveKeyframes {
  type: "RemoveKeyframes";
  trackId: string;
  keyframeIds: string[];
}
export interface TimelineOperationAddClip {
  type: "AddClip";
  trackId: string;
  clip: Clip;
}
export interface TimelineOperationUpdateClip {
  type: "UpdateClip";
  trackId: string;
  clipId: string;
  start: number;
  end: number;
}
export interface TimelineOperationRemoveClips {
  type: "RemoveClips";
  trackId: string;
  clipIds: string[];
}
export interface TimelineOperationSetDuration {
  type: "SetDuration";
  duration: number;
}
export interface TimelineOperationSetTracks {
  type: "SetTracks";
  tracks: Track[];
}

export type TimelineOperation =
  | TimelineOperationAddTrack
  | TimelineOperationRemoveTrack
  | TimelineOperationSetTrackMeta
  | TimelineOperationAddKeyframe
  | TimelineOperationMoveKeyframe
  | TimelineOperationSetKeyframeValue
  | TimelineOperationRemoveKeyframes
  | TimelineOperationAddClip
  | TimelineOperationUpdateClip
  | TimelineOperationRemoveClips
  | TimelineOperationSetDuration
  | TimelineOperationSetTracks;

/** Inverse payload. `previousState` is a deep clone taken before apply. */
export interface TimelineUndoData {
  previousState: TimelineState;
  createdIds: string[];
}

export interface TimelineOutcome {
  /** Name for history entries, e.g. "timeline.AddTrack". */
  name: string;
  /** Human label for toast/feedback. */
  label: string;
  undo: TimelineUndoData;
  /** Number of items actually removed (RemoveKeyframes / RemoveClips only). */
  removedCount?: number;
}

/** Commit a candidate state into `target` by replacing every field. */
function commitTimeline(target: TimelineState, candidate: TimelineState): void {
  target.tracks = candidate.tracks;
  target.duration = candidate.duration;
  target.playhead = candidate.playhead;
  target.playing = candidate.playing;
  target.loop = candidate.loop;
  target.speed = candidate.speed;
  target.snapInterval = candidate.snapInterval;
  target.pixelsPerSecond = candidate.pixelsPerSecond;
  target.nextId = candidate.nextId;
}

/**
 * Apply an operation to `state` in place.
 * On success returns a TimelineOutcome with UndoData; on failure returns a
 * TimelineError and leaves `state` untouched (because we operate on a
 * candidate clone).
 */
export function applyTimelineOperation(
  state: TimelineState,
  op: TimelineOperation,
): { ok: true; outcome: TimelineOutcome } | { ok: false; error: TimelineError } {
  // Snapshot BEFORE mutation (for undo). Independent of `state`.
  const previousState = cloneTimelineState(state);

  // Operate on a candidate clone so failures leave the original untouched.
  const candidate = cloneTimelineState(state);

  const created: string[] = [];
  let removedCount: number | undefined;
  let name = "";
  let label = "";
  let error: TimelineError | null = null;

  switch (op.type) {
    case "AddTrack": {
      const track = structuredClone(op.track);
      // the track's kind must match its arrays: keyframe tracks carry no
      // clips; clip tracks may carry CHANNELLED keyframes only (their
      // object's per-property animations)
      if (track.type === "keyframe" && track.clips.length > 0) {
        error = { kind: "InvalidState", message: `track #${track.id} is a keyframe track but carries clips` };
      } else if (track.type === "clip" && track.keyframes.some((k) => k.channel == null)) {
        error = {
          kind: "InvalidState",
          message: `track #${track.id} is a clip track but carries an unchanneled keyframe (clip-track keyframes animate object properties — a channel is required)`,
        };
      } else {
        candidate.tracks.push(track);
        created.push(track.id);
        name = "timeline.AddTrack";
        label = `add track ${track.name}`;
      }
      break;
    }
    case "RemoveTrack": {
      const idx = candidate.tracks.findIndex((t) => t.id === op.trackId);
      if (idx < 0) {
        error = { kind: "TrackNotFound", id: op.trackId };
      } else {
        const [removed] = candidate.tracks.splice(idx, 1);
        name = "timeline.RemoveTrack";
        label = `remove track ${removed.name}`;
      }
      break;
    }
    case "SetTrackMeta": {
      const track = findTrack(candidate, op.trackId);
      if (!track) {
        error = { kind: "TrackNotFound", id: op.trackId };
      } else {
        if (op.patch.name !== undefined) track.name = op.patch.name;
        if (op.patch.visible !== undefined) track.visible = op.patch.visible;
        if (op.patch.locked !== undefined) track.locked = op.patch.locked;
        if (op.patch.owner !== undefined) track.owner = op.patch.owner;
        if (op.patch.color !== undefined) track.color = op.patch.color;
        name = "timeline.SetTrackMeta";
        label = `update track ${track.name}`;
      }
      break;
    }
    case "AddKeyframe": {
      const track = findTrack(candidate, op.trackId);
      if (!track) {
        error = { kind: "TrackNotFound", id: op.trackId };
      } else if (track.type === "clip" && op.keyframe.channel == null) {
        // clip-track keyframes animate object properties — a channel is required
        error = {
          kind: "InvalidState",
          message: `track #${track.id} is a clip track — its keyframes need a value channel`,
        };
      } else {
        const kf = structuredClone(op.keyframe);
        track.keyframes.push(kf);
        created.push(kf.id);
        name = "timeline.AddKeyframe";
        label = `add keyframe at ${kf.time}s`;
      }
      break;
    }
    case "MoveKeyframe": {
      const track = findTrack(candidate, op.trackId);
      if (!track) {
        error = { kind: "TrackNotFound", id: op.trackId };
      } else {
        const kf = findKeyframe(candidate, op.trackId, op.keyframeId);
        if (!kf) {
          error = { kind: "KeyframeNotFound", trackId: op.trackId, id: op.keyframeId };
        } else {
          // gesture-commit op: set the final value; normalization clamps + re-sorts
          kf.time = op.toTime;
          name = "timeline.MoveKeyframe";
          label = `move keyframe to ${op.toTime}s`;
        }
      }
      break;
    }
    case "SetKeyframeValue": {
      const track = findTrack(candidate, op.trackId);
      if (!track) {
        error = { kind: "TrackNotFound", id: op.trackId };
      } else {
        const kf = findKeyframe(candidate, op.trackId, op.keyframeId);
        if (!kf) {
          error = { kind: "KeyframeNotFound", trackId: op.trackId, id: op.keyframeId };
        } else {
          // set the keyframe's animated value (recording flow)
          kf.value = op.value;
          name = "timeline.SetKeyframeValue";
          label = `set keyframe value to ${op.value}`;
        }
      }
      break;
    }
    case "RemoveKeyframes": {
      const track = findTrack(candidate, op.trackId);
      if (!track) {
        error = { kind: "TrackNotFound", id: op.trackId };
      } else {
        // tolerant of already-missing ids (idempotent)
        const ids = new Set(op.keyframeIds);
        const before = track.keyframes.length;
        track.keyframes = track.keyframes.filter((k) => !ids.has(k.id));
        removedCount = before - track.keyframes.length;
        name = "timeline.RemoveKeyframes";
        label = `remove ${removedCount} keyframes`;
      }
      break;
    }
    case "AddClip": {
      const track = findTrack(candidate, op.trackId);
      if (!track) {
        error = { kind: "TrackNotFound", id: op.trackId };
      } else if (track.type !== "clip") {
        error = { kind: "InvalidState", message: `track #${track.id} is not a clip track` };
      } else {
        const clip = structuredClone(op.clip);
        track.clips.push(clip);
        created.push(clip.id);
        name = "timeline.AddClip";
        label = `add clip ${clip.label}`;
      }
      break;
    }
    case "UpdateClip": {
      const track = findTrack(candidate, op.trackId);
      if (!track) {
        error = { kind: "TrackNotFound", id: op.trackId };
      } else if (track.type !== "clip") {
        error = { kind: "InvalidState", message: `track #${track.id} is not a clip track` };
      } else {
        const clip = findClip(candidate, op.trackId, op.clipId);
        if (!clip) {
          error = { kind: "ClipNotFound", trackId: op.trackId, id: op.clipId };
        } else {
          // gesture-commit op: set the final values; normalization clamps
          clip.start = op.start;
          clip.end = op.end;
          name = "timeline.UpdateClip";
          label = `set clip ${op.clipId} to ${op.start}s-${op.end}s`;
        }
      }
      break;
    }
    case "RemoveClips": {
      const track = findTrack(candidate, op.trackId);
      if (!track) {
        error = { kind: "TrackNotFound", id: op.trackId };
      } else if (track.type !== "clip") {
        error = { kind: "InvalidState", message: `track #${track.id} is not a clip track` };
      } else {
        // tolerant of already-missing ids (idempotent)
        const ids = new Set(op.clipIds);
        const before = track.clips.length;
        track.clips = track.clips.filter((c) => !ids.has(c.id));
        removedCount = before - track.clips.length;
        name = "timeline.RemoveClips";
        label = `remove ${removedCount} clips`;
      }
      break;
    }
    case "SetDuration": {
      // min clamp via normalization; out-of-range content clamped/dropped
      candidate.duration = op.duration;
      name = "timeline.SetDuration";
      label = `set duration ${op.duration}s`;
      break;
    }
    case "SetTracks": {
      // wholesale import (deserialize/reset path); normalization cleans up
      candidate.tracks = op.tracks.map((t) => structuredClone(t));
      name = "timeline.SetTracks";
      label = `import ${candidate.tracks.length} tracks`;
      break;
    }
  }

  if (error) {
    return { ok: false, error };
  }

  // normalize then validate (the canonical pipeline)
  normalizeTimeline(candidate);
  const verr = validateTimeline(candidate);
  if (verr) {
    return { ok: false, error: verr };
  }

  // commit: swap candidate contents into state
  commitTimeline(state, candidate);

  const outcome: TimelineOutcome = { name, label, undo: { previousState, createdIds: created } };
  if (removedCount !== undefined) outcome.removedCount = removedCount;
  return { ok: true, outcome };
}
