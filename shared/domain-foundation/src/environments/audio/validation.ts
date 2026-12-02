/**
 * Audio Domain Foundation — Validation (steady-state gate)
 * ==========================================================
 *
 * Mirrors the animation-track validate contract: first-error semantics and a
 * deterministic scan order. Runs AFTER normalization in the operation
 * pipeline (and on import) — a null result means the state is a legal
 * steady state.
 *
 * Rules, in scan order:
 *   1. ids unique; placement handles (trackId) unique — one object per
 *      placement
 *   2. per object: non-empty id/name/trackId; finite duration > 0; volume
 *      and pitch integers in range; peaks finite numbers in [0, 100]
 *   3. nextId a non-negative integer
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  MAX_AUDIO_PITCH,
  MAX_AUDIO_VOLUME,
  MIN_AUDIO_PITCH,
  MIN_AUDIO_VOLUME,
  type AudioObject,
  type AudioState,
} from "./types";
import type { AudioError } from "./error";

function isIntInRange(n: number, min: number, max: number): boolean {
  return Number.isInteger(n) && n >= min && n <= max;
}

/** Validate ONE audio object (shared by the state scan and op inputs). */
export function validateAudioObject(obj: AudioObject): AudioError | null {
  if (!obj.id || typeof obj.id !== "string") {
    return { kind: "InvalidState", message: "audio id must be a non-empty string" };
  }
  if (typeof obj.name !== "string" || obj.name.length === 0) {
    return { kind: "InvalidState", message: `audio #${obj.id} name must be a non-empty string` };
  }
  if (!Number.isFinite(obj.duration) || !(obj.duration > 0)) {
    return { kind: "InvalidState", message: `audio #${obj.id} duration must be > 0` };
  }
  if (!obj.trackId || typeof obj.trackId !== "string") {
    return { kind: "InvalidState", message: `audio #${obj.id} trackId must be a non-empty string` };
  }
  if (!isIntInRange(obj.volume, MIN_AUDIO_VOLUME, MAX_AUDIO_VOLUME)) {
    return {
      kind: "InvalidState",
      message: `audio #${obj.id} volume must be an integer ${MIN_AUDIO_VOLUME}–${MAX_AUDIO_VOLUME}`,
    };
  }
  if (!isIntInRange(obj.pitch, MIN_AUDIO_PITCH, MAX_AUDIO_PITCH)) {
    return {
      kind: "InvalidState",
      message: `audio #${obj.id} pitch must be an integer ${MIN_AUDIO_PITCH}–${MAX_AUDIO_PITCH}`,
    };
  }
  if (!Array.isArray(obj.peaks) || obj.peaks.some((p) => !Number.isFinite(p) || p < 0 || p > 100)) {
    return { kind: "InvalidState", message: `audio #${obj.id} peaks must be numbers 0–100` };
  }
  return null;
}

/** Validate an audio state. Returns the first AudioError or null if valid. */
export function validateAudio(state: AudioState): AudioError | null {
  const seen = new Set<string>();
  const seenTracks = new Set<string>();
  for (const obj of state.objects) {
    if (seen.has(obj.id)) return { kind: "DuplicateId", id: obj.id };
    seen.add(obj.id);
    const e = validateAudioObject(obj);
    if (e) return e;
    if (seenTracks.has(obj.trackId)) {
      return {
        kind: "InvalidState",
        message: `duplicate placement link "${obj.trackId}" (one audio object per placement)`,
      };
    }
    seenTracks.add(obj.trackId);
  }
  if (!Number.isInteger(state.nextId) || state.nextId < 0) {
    return { kind: "InvalidState", message: "nextId must be a non-negative integer" };
  }
  return null;
}
