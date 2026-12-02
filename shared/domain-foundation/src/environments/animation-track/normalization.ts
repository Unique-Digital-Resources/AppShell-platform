/**
 * Animation-Track Domain Foundation — Normalization (deterministic cleanup)
 * ==========================================================================
 *
 * Mirrors the docking domain's normalize contract: mutates in place, is
 * idempotent, and runs to fixpoint (bounded by a guard pass). Every step
 * either clamps a scalar into range or repairs structure so validation can
 * pass:
 *
 *   - duration >= MIN_DURATION; speed in [MIN_SPEED, MAX_SPEED];
 *     snapInterval >= 0; pixelsPerSecond >= MIN_PPS; playhead in
 *     [0, duration]
 *   - per track: wrong-kind arrays stripped (keyframe track ⇒ clips = [];
 *     clip track ⇒ unchanneled keyframes dropped — a clip track is one media
 *     object's timeline row, its keyframes are per-PROPERTY animations and
 *     therefore always carry a channel); arrays materialized when missing
 *   - keyframes: times clamped to [0, duration], sorted ascending by time,
 *     unknown transition values coerced to "linear"
 *   - clips: start/end clamped to [0, duration]; when the width falls below
 *     MIN_CLIP_WIDTH the clip is nudged back to the minimum (end anchored to
 *     start first, then start anchored to end); a clip that cannot fit the
 *     timeline at all is dropped
 *   - nextId floored to a non-negative integer and bumped past any numeric
 *     suffix found in a tr/kf/cl id (unparsable ids are ignored)
 *
 * Non-finite scalars (NaN/Infinity) are deliberately left untouched —
 * clamping cannot repair them — so validation rejects them. `nextId` is the
 * one exception: it has no validation rule, so it is always sanitized here.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  KEYFRAME_TRANSITIONS,
  MAX_SPEED,
  MIN_CLIP_WIDTH,
  MIN_DURATION,
  MIN_PPS,
  MIN_SPEED,
  type Clip,
  type TimelineState,
  type Track,
} from "./types";

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** Numeric suffix of a tr/kf/cl id ("kf12" → 12), or null when unparsable. */
function idSuffix(id: string): number | null {
  const m = /^(?:tr|kf|cl)(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
}

function isSortedAscending(times: number[]): boolean {
  for (let i = 1; i < times.length; i++) {
    if (times[i - 1] > times[i]) return false;
  }
  return true;
}

/** Clamp a numeric field on `state` in place. Returns true when changed. */
function clampField(
  state: TimelineState,
  key: "duration" | "playhead" | "speed" | "snapInterval" | "pixelsPerSecond",
  min: number,
  max: number,
): boolean {
  const v = state[key];
  const nv = clamp(v, min, max);
  if (Object.is(nv, v)) return false;
  state[key] = nv;
  return true;
}

/** Normalize one track against the (already clamped) duration. */
function normalizeTrack(track: Track, duration: number): boolean {
  let changed = false;

  // materialize arrays (defensive for imported data)
  if (!Array.isArray(track.keyframes)) {
    track.keyframes = [];
    changed = true;
  }
  if (!Array.isArray(track.clips)) {
    track.clips = [];
    changed = true;
  }

  // strip wrong-kind arrays. Keyframe tracks never carry clips. Clip tracks
  // keep their CHANNELLED keyframes (one media object's per-property
  // animations) but unchanneled ones are meaningless there — dropped.
  if (track.type === "keyframe" && track.clips.length > 0) {
    track.clips = [];
    changed = true;
  }
  if (track.type === "clip") {
    const channeled = track.keyframes.filter((k) => k.channel != null);
    if (channeled.length !== track.keyframes.length) {
      track.keyframes = channeled;
      changed = true;
    }
  }

  // keyframes: coerce transitions, clamp times, sort ascending
  for (const kf of track.keyframes) {
    if (!KEYFRAME_TRANSITIONS.includes(kf.transition)) {
      kf.transition = "linear";
      changed = true;
    }
    const nt = clamp(kf.time, 0, duration);
    if (!Object.is(nt, kf.time)) {
      kf.time = nt;
      changed = true;
    }
  }
  if (!isSortedAscending(track.keyframes.map((k) => k.time))) {
    track.keyframes.sort((a, b) => a.time - b.time || 0);
    changed = true;
  }

  // clips: clamp + nudge to MIN_CLIP_WIDTH; drop impossible clips
  const kept: Clip[] = [];
  for (const clip of track.clips) {
    let start = clamp(clip.start, 0, duration);
    let end = clamp(clip.end, 0, duration);
    if (end - start < MIN_CLIP_WIDTH) {
      let ns = start;
      let ne = end;
      if (start + MIN_CLIP_WIDTH <= duration) {
        ne = start + MIN_CLIP_WIDTH; // keep the start anchor
      } else if (end - MIN_CLIP_WIDTH >= 0) {
        ns = end - MIN_CLIP_WIDTH; // keep the end anchor
      } else {
        continue; // cannot fit the timeline at all — drop
      }
      if (!Object.is(ns, start) || !Object.is(ne, end)) changed = true;
      start = ns;
      end = ne;
    }
    if (!Object.is(start, clip.start)) {
      clip.start = start;
      changed = true;
    }
    if (!Object.is(end, clip.end)) {
      clip.end = end;
      changed = true;
    }
    kept.push(clip);
  }
  if (kept.length !== track.clips.length) {
    track.clips = kept;
    changed = true;
  }

  return changed;
}

/** One normalization pass. Returns true when anything changed. */
function pass(state: TimelineState): boolean {
  let changed = false;

  if (clampField(state, "duration", MIN_DURATION, Number.POSITIVE_INFINITY)) changed = true;
  if (clampField(state, "speed", MIN_SPEED, MAX_SPEED)) changed = true;
  if (clampField(state, "snapInterval", 0, Number.POSITIVE_INFINITY)) changed = true;
  if (clampField(state, "pixelsPerSecond", MIN_PPS, Number.POSITIVE_INFINITY)) changed = true;
  if (clampField(state, "playhead", 0, state.duration)) changed = true;

  for (const track of state.tracks) {
    if (normalizeTrack(track, state.duration)) changed = true;
  }

  // nextId: sanitize to a non-negative integer, then bump past id suffixes
  const nextIdInt = Number.isFinite(state.nextId) ? Math.max(0, Math.floor(state.nextId)) : 0;
  if (!Object.is(nextIdInt, state.nextId)) {
    state.nextId = nextIdInt;
    changed = true;
  }
  const bump = (id: string): void => {
    const n = idSuffix(id);
    if (n !== null && n > state.nextId) {
      state.nextId = n;
      changed = true;
    }
  };
  for (const track of state.tracks) {
    bump(track.id);
    track.keyframes.forEach((k) => bump(k.id));
    track.clips.forEach((c) => bump(c.id));
  }

  return changed;
}

/** Run normalization to fixpoint. */
export function normalizeTimeline(state: TimelineState): void {
  let guard = 0;
  while (pass(state) && guard < 64) guard++;
}
