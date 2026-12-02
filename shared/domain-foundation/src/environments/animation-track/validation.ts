/**
 * Animation-Track Domain Foundation — Validation (steady-state gate)
 * ==================================================================
 *
 * Mirrors the docking domain's validate contract: first-error semantics and
 * a deterministic scan order. Runs AFTER normalization in the operation
 * pipeline (and on import) — a null result means the state is a legal
 * steady state.
 *
 * Rules, in scan order:
 *   1. state scalars finite and in range (duration, playhead, speed,
 *      pixelsPerSecond, snapInterval)
 *   2. ids globally unique across tracks, keyframes, and clips
 *   3. track types valid; keyframe tracks carry no clips; clip tracks
 *      carry only CHANNELLED keyframes (per-property animations)
 *   4. keyframe times within [0, duration] and sorted ascending (equal ok)
 *   5. clip start >= 0, end <= duration, width >= MIN_CLIP_WIDTH
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  MAX_SPEED,
  MIN_CLIP_WIDTH,
  MIN_DURATION,
  MIN_PPS,
  MIN_SPEED,
  type TimelineState,
} from "./types";
import type { TimelineError } from "./error";

/** Finite and within [min, max] (NaN fails every comparison). */
function inRange(n: number, min: number, max: number): boolean {
  return Number.isFinite(n) && n >= min && n <= max;
}

/**
 * Validate a timeline state. Returns the first TimelineError or null if
 * valid.
 */
export function validateTimeline(state: TimelineState): TimelineError | null {
  // 1. state scalars
  if (!inRange(state.duration, MIN_DURATION, Number.POSITIVE_INFINITY)) {
    return { kind: "InvalidState", message: `duration ${state.duration} out of range (min ${MIN_DURATION})` };
  }
  if (!inRange(state.playhead, 0, state.duration)) {
    return { kind: "InvalidState", message: `playhead ${state.playhead} out of range [0, ${state.duration}]` };
  }
  if (!inRange(state.speed, MIN_SPEED, MAX_SPEED)) {
    return { kind: "InvalidState", message: `speed ${state.speed} out of range [${MIN_SPEED}, ${MAX_SPEED}]` };
  }
  if (!inRange(state.pixelsPerSecond, MIN_PPS, Number.POSITIVE_INFINITY)) {
    return { kind: "InvalidState", message: `pixelsPerSecond ${state.pixelsPerSecond} out of range (min ${MIN_PPS})` };
  }
  if (!inRange(state.snapInterval, 0, Number.POSITIVE_INFINITY)) {
    return { kind: "InvalidState", message: `snapInterval ${state.snapInterval} out of range (min 0)` };
  }

  // 2. global id uniqueness (tracks, then keyframes, then clips — in order)
  const seen = new Set<string>();
  const claim = (id: string): TimelineError | null => {
    if (seen.has(id)) return { kind: "DuplicateId", id };
    seen.add(id);
    return null;
  };
  for (const track of state.tracks) {
    let e = claim(track.id);
    if (e) return e;
    for (const kf of track.keyframes) {
      e = claim(kf.id);
      if (e) return e;
    }
    for (const clip of track.clips) {
      e = claim(clip.id);
      if (e) return e;
    }
  }

  // 3–5. per-track content
  for (const track of state.tracks) {
    if (track.type !== "keyframe" && track.type !== "clip") {
      return { kind: "InvalidState", message: `track #${track.id} has unknown type ${String(track.type)}` };
    }
    if (track.type === "keyframe" && track.clips.length > 0) {
      return { kind: "InvalidState", message: `track #${track.id} is a keyframe track but carries clips` };
    }
    if (track.type === "clip" && track.keyframes.some((k) => k.channel == null)) {
      return {
        kind: "InvalidState",
        message: `track #${track.id} is a clip track but carries an unchanneled keyframe (clip-track keyframes animate object properties — a channel is required)`,
      };
    }
    let prevTime = Number.NEGATIVE_INFINITY;
    for (const kf of track.keyframes) {
      if (!inRange(kf.time, 0, state.duration)) {
        return { kind: "InvalidTime", trackId: track.id, id: kf.id };
      }
      if (kf.time < prevTime) {
        return { kind: "InvalidState", message: `track #${track.id} keyframes not sorted ascending` };
      }
      if (
        kf.channel !== null &&
        (kf.channel === "kf" || kf.channel === "clip" || !/^[A-Za-z][\w.-]{0,31}$/.test(kf.channel))
      ) {
        return {
          kind: "InvalidState",
          message: `track #${track.id} keyframe #${kf.id} has invalid channel "${kf.channel}"`,
        };
      }
      prevTime = kf.time;
    }
    for (const clip of track.clips) {
      const width = clip.end - clip.start;
      if (
        !Number.isFinite(clip.start) ||
        !Number.isFinite(clip.end) ||
        clip.start < 0 ||
        clip.end > state.duration ||
        width < MIN_CLIP_WIDTH
      ) {
        return { kind: "InvalidClipRange", trackId: track.id, id: clip.id };
      }
    }
  }

  return null;
}
