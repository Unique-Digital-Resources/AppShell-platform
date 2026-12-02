/**
 * Audio Domain Foundation — Audio Model
 * =======================================
 *
 * Factories, id issuers, clone, and lookup helpers. Mirrors the
 * animation-track model conventions:
 *   - Ids are counter-issued ("au{n}") and never renumbered on removal.
 *   - The counter (`nextId`) is part of the state.
 *   - Structural mutations go through operations; model helpers only
 *     construct and locate.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  DEFAULT_AUDIO_PITCH,
  DEFAULT_AUDIO_VOLUME,
  type AudioObject,
  type AudioState,
} from "./types";

/** Fresh empty audio state (no objects, counter at 0). */
export function createAudioState(): AudioState {
  return { objects: [], nextId: 0 };
}

/** Issue the next audio id ("au{n}"). Bumps the shared counter. */
export function nextAudioId(state: AudioState): string {
  state.nextId += 1;
  return `au${state.nextId}`;
}

/** Build an audio object with a counter-issued id and default parameters. */
export function createAudio(
  state: AudioState,
  name: string,
  duration: number,
  trackId: string,
): AudioObject {
  return {
    id: nextAudioId(state),
    name,
    duration,
    trackId,
    volume: DEFAULT_AUDIO_VOLUME,
    pitch: DEFAULT_AUDIO_PITCH,
    muted: false,
    peaks: [],
  };
}

/** Deep clone the whole state. */
export function cloneAudioState(state: AudioState): AudioState {
  return structuredClone(state);
}

/** Find an audio object by id. Returns the live reference or null. */
export function findAudio(state: AudioState, id: string): AudioObject | null {
  return state.objects.find((o) => o.id === id) ?? null;
}

/** The audio object linked to a placement handle (e.g. a timeline track
 *  id), or null when none. */
export function audioOfTrack(state: AudioState, trackId: string): AudioObject | null {
  return state.objects.find((o) => o.trackId === trackId) ?? null;
}
