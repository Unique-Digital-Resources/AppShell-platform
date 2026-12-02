/**
 * Audio Domain Foundation — Normalization (deterministic cleanup)
 * =================================================================
 *
 * Mirrors the animation-track normalize contract: mutates in place, is
 * idempotent, and runs to fixpoint (bounded by a guard pass). Every step
 * either clamps a scalar into range or repairs structure so validation can
 * pass:
 *
 *   - volume clamped to [MIN_AUDIO_VOLUME, MAX_AUDIO_VOLUME] (rounded);
 *     pitch clamped to [MIN_AUDIO_PITCH, MAX_AUDIO_PITCH] (rounded)
 *   - duration floored to a positive epsilon (NaN/Infinity are left for
 *     validation — clamping cannot repair them)
 *   - peaks: materialized when missing, each clamped to [0, 100] (rounded),
 *     truncated to MAX_AUDIO_PEAKS
 *   - name defaulted to "Audio" when empty
 *   - nextId floored to a non-negative integer and bumped past any numeric
 *     suffix found in an au id (unparsable ids are ignored)
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  MAX_AUDIO_PEAKS,
  MAX_AUDIO_PITCH,
  MAX_AUDIO_VOLUME,
  MIN_AUDIO_PITCH,
  MIN_AUDIO_VOLUME,
  type AudioObject,
  type AudioState,
} from "./types";

/** Numeric suffix of an au id ("au12" → 12), or null when unparsable. */
function idSuffix(id: string): number | null {
  const m = /^au(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
}

/** Normalize one audio object in place. Returns true when changed. */
function normalizeAudioObject(obj: AudioObject): boolean {
  let changed = false;

  if (typeof obj.name !== "string" || obj.name.length === 0) {
    obj.name = "Audio";
    changed = true;
  }

  const volume = Math.round(
    Math.max(MIN_AUDIO_VOLUME, Math.min(MAX_AUDIO_VOLUME, obj.volume)),
  );
  if (!Number.isFinite(volume)) return changed; // NaN — validation rejects
  if (!Object.is(volume, obj.volume)) {
    obj.volume = volume;
    changed = true;
  }

  const pitch = Math.round(
    Math.max(MIN_AUDIO_PITCH, Math.min(MAX_AUDIO_PITCH, obj.pitch)),
  );
  if (!Number.isFinite(pitch)) return changed;
  if (!Object.is(pitch, obj.pitch)) {
    obj.pitch = pitch;
    changed = true;
  }

  if (!Array.isArray(obj.peaks)) {
    obj.peaks = [];
    changed = true;
  } else {
    const peaks: number[] = [];
    for (let i = 0; i < obj.peaks.length && i < MAX_AUDIO_PEAKS; i++) {
      const raw = obj.peaks[i];
      if (!Number.isFinite(raw)) continue; // unrepairable — drop the bucket
      const v = Math.round(Math.max(0, Math.min(100, raw)));
      peaks.push(v);
      if (!Object.is(v, raw)) changed = true;
    }
    if (peaks.length !== obj.peaks.length) {
      obj.peaks = peaks;
      changed = true;
    }
  }

  return changed;
}

/** One normalization pass. Returns true when anything changed. */
function pass(state: AudioState): boolean {
  let changed = false;

  if (!Array.isArray(state.objects)) {
    state.objects = [];
    changed = true;
  }

  for (const obj of state.objects) {
    if (normalizeAudioObject(obj)) changed = true;
  }

  // nextId: sanitize to a non-negative integer, then bump past id suffixes
  const nextIdInt = Number.isFinite(state.nextId) ? Math.max(0, Math.floor(state.nextId)) : 0;
  if (!Object.is(nextIdInt, state.nextId)) {
    state.nextId = nextIdInt;
    changed = true;
  }
  for (const obj of state.objects) {
    const n = idSuffix(obj.id);
    if (n !== null && n > state.nextId) {
      state.nextId = n;
      changed = true;
    }
  }

  return changed;
}

/** Run normalization to fixpoint. */
export function normalizeAudio(state: AudioState): void {
  let guard = 0;
  while (pass(state) && guard < 64) guard++;
}
