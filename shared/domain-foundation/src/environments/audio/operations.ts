/**
 * Audio Domain Foundation — Operations & Outcomes
 * =================================================
 *
 * Value-type structural operations for the audio state, mirroring the
 * animation-track `applyTimelineOperation` pipeline:
 *
 *   AddAudio    — append an audio object
 *   RemoveAudio — delete an audio object
 *   PatchAudio  — patch name / volume / pitch / muted
 *
 * Each operation:
 *   1. clones the state (candidate),
 *   2. mutates the candidate,
 *   3. normalizes (shared pass),
 *   4. validates (steady-state gate),
 *   5. on success commits (swaps the candidate's fields into the passed
 *      state) + returns an AudioOutcome with UndoData.
 *
 * On failure the original state is untouched. Transient changes (playback,
 * scrubbing) do not exist in this environment — the object list is fully
 * structural.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { cloneAudioState, findAudio } from "./model";
import type { AudioObject, AudioState } from "./types";
import { normalizeAudio } from "./normalization";
import { validateAudio, validateAudioObject } from "./validation";
import type { AudioError } from "./error";

/** Patchable audio fields (PatchAudio). Only listed fields change. */
export interface AudioPatch {
  name?: string;
  volume?: number;
  pitch?: number;
  muted?: boolean;
}

export interface AudioOperationAdd {
  type: "AddAudio";
  audio: AudioObject;
}
export interface AudioOperationRemove {
  type: "RemoveAudio";
  id: string;
}
export interface AudioOperationPatch {
  type: "PatchAudio";
  id: string;
  patch: AudioPatch;
}

export type AudioOperation =
  | AudioOperationAdd
  | AudioOperationRemove
  | AudioOperationPatch;

/** Inverse payload. `previousState` is a deep clone taken before apply. */
export interface AudioUndoData {
  previousState: AudioState;
  createdIds: string[];
}

export interface AudioOutcome {
  /** Name for history entries, e.g. "audio.AddAudio". */
  name: string;
  /** Human label for toast/feedback. */
  label: string;
  undo: AudioUndoData;
  /** True when an object was actually removed (RemoveAudio only). */
  removed: boolean;
}

/** Commit a candidate state into `target` by replacing every field. */
function commitAudio(target: AudioState, candidate: AudioState): void {
  target.objects = candidate.objects;
  target.nextId = candidate.nextId;
}

/**
 * Apply an operation to `state` in place.
 * On success returns an AudioOutcome with UndoData; on failure returns an
 * AudioError and leaves `state` untouched.
 */
export function applyAudioOperation(
  state: AudioState,
  op: AudioOperation,
): { ok: true; outcome: AudioOutcome } | { ok: false; error: AudioError } {
  // Snapshot BEFORE mutation (for undo). Independent of `state`.
  const previousState = cloneAudioState(state);

  // Operate on a candidate clone so failures leave the original untouched.
  const candidate = cloneAudioState(state);

  const created: string[] = [];
  let removed = false;
  let name = "";
  let label = "";
  let error: AudioError | null = null;

  switch (op.type) {
    case "AddAudio": {
      const problem = validateAudioObject(op.audio);
      if (problem) {
        error = problem;
      } else if (candidate.objects.some((o) => o.id === op.audio.id)) {
        error = { kind: "DuplicateId", id: op.audio.id };
      } else if (candidate.objects.some((o) => o.trackId === op.audio.trackId)) {
        error = {
          kind: "InvalidState",
          message: `placement "${op.audio.trackId}" already carries an audio object`,
        };
      } else {
        candidate.objects.push(structuredClone(op.audio));
        created.push(op.audio.id);
        name = "audio.AddAudio";
        label = `add audio ${op.audio.name}`;
      }
      break;
    }
    case "RemoveAudio": {
      const idx = candidate.objects.findIndex((o) => o.id === op.id);
      if (idx < 0) {
        error = { kind: "AudioNotFound", id: op.id };
      } else {
        const [gone] = candidate.objects.splice(idx, 1);
        removed = true;
        name = "audio.RemoveAudio";
        label = `remove audio ${gone.name}`;
      }
      break;
    }
    case "PatchAudio": {
      const current = findAudio(candidate, op.id);
      if (!current) {
        error = { kind: "AudioNotFound", id: op.id };
      } else {
        const next: AudioObject = { ...current, ...op.patch };
        const problem = validateAudioObject(next);
        if (problem) {
          error = problem;
        } else {
          candidate.objects.splice(candidate.objects.indexOf(current), 1, next);
          name = "audio.PatchAudio";
          label = `update audio ${next.name}`;
        }
      }
      break;
    }
  }

  if (error) {
    return { ok: false, error };
  }

  // normalize then validate (the canonical pipeline)
  normalizeAudio(candidate);
  const verr = validateAudio(candidate);
  if (verr) {
    return { ok: false, error: verr };
  }

  // commit: swap candidate contents into state
  commitAudio(state, candidate);

  return { ok: true, outcome: { name, label, undo: { previousState, createdIds: created }, removed } };
}
