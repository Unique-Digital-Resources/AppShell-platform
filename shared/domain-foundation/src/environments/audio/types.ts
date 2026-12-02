/**
 * Audio Domain Foundation — Type Model
 * ======================================
 *
 * Headless AUDIO processed-object model (the "audio" environment): media
 * objects that live on a timeline WITHOUT knowing about the timeline. An
 * audio object owns its media data (name, duration, a downsampled waveform
 * peak array for display) and its AUDIBLE parameters — volume, the PITCH
 * filter, mute — while placement in time is delegated to whatever system
 * owns the object (the app links `trackId` to an animation-track clip track;
 * that track may also carry the object's per-property KEYFRAMES on channels
 * such as "volume" / "pitch" — see the animation-track environment).
 *
 * Follows the domain-foundation conventions (mirrors animation-track):
 *   - Stable, opaque counter-issued ids ("au{n}").
 *   - Operations are value-type discriminated unions applied through
 *     `applyAudioOperation` (clone → mutate → normalize → validate).
 *   - Outcomes carry inverse data for undo.
 *   - Whole-state validation + deterministic normalization.
 *   - NO DOM, no Web Audio, no decoding, no playback — display peaks are
 *     plain numbers produced at the app boundary.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

/** One audio processed-object (media data + audible parameters). */
export interface AudioObject {
  /** Stable opaque id, e.g. "au1". */
  id: string;
  name: string;
  /** Source duration in seconds (> 0). */
  duration: number;
  /** The owning system's placement handle (the app links a timeline clip
   *  track — the clip places the object in time). */
  trackId: string;
  /** Volume in percent, [MIN_AUDIO_VOLUME, MAX_AUDIO_VOLUME]. */
  volume: number;
  /** PITCH filter in percent of natural playback (100 = natural;
   *  [MIN_AUDIO_PITCH, MAX_AUDIO_PITCH]). The first of the audio FILTER
   *  parameters — further filters (equalizer, reverb, …) extend this model
   *  the same way: a scalar parameter, animatable as a timeline channel. */
  pitch: number;
  muted: boolean;
  /** Downsampled waveform peaks (0–100) for display. */
  peaks: number[];
}

/** Engine state: the object list + the id counter. */
export interface AudioState {
  objects: AudioObject[];
  /** Monotonic id counter, part of state (like TimelineState.nextId). */
  nextId: number;
}

/** Minimum volume in percent. */
export const MIN_AUDIO_VOLUME = 0;
/** Maximum volume in percent. */
export const MAX_AUDIO_VOLUME = 100;
/** Default volume in percent. */
export const DEFAULT_AUDIO_VOLUME = 100;
/** Minimum pitch filter in percent of natural playback. */
export const MIN_AUDIO_PITCH = 50;
/** Maximum pitch filter in percent of natural playback. */
export const MAX_AUDIO_PITCH = 200;
/** Default pitch filter (natural playback). */
export const DEFAULT_AUDIO_PITCH = 100;
/** Maximum stored display peaks per object (defensive import bound). */
export const MAX_AUDIO_PEAKS = 4096;
