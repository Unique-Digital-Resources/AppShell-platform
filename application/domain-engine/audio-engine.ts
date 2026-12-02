/**
 * Application Domain Engine — Audio
 * ===================================
 * The app's second processed-object family beside the shapes: AUDIO objects.
 * Each audio object owns media data (name, duration, a downsampled waveform
 * peak array for display) and its AUDIBLE parameters — volume, the PITCH
 * filter, mute — and links to ONE timeline clip track (its `trackId`) that
 * places it in time. Moving that clip moves the audio; the SAME track may
 * also carry the object's per-property KEYFRAMES (channels "volume" /
 * "pitch"), animating the parameters across the playhead.
 *
 * The MODEL lives in the domain foundation (`environments/audio` — types,
 * operations pipeline, validation, normalization, serialization); this
 * engine wraps it with App Engine history/transactions/events/signals
 * (docs/02 §5.1), exactly like the animation-track engine wraps its
 * foundation. Includes the two HISTORY-DISCIPLINE guards every engine
 * carries:
 *   - NO-OP SUPPRESSION: an operation that changes nothing records no entry;
 *   - COALESCING: continuous gestures (e.g. a volume slider) pass a token and
 *     consecutive appends merge into ONE step keeping the original pre-state.
 *
 * Framework-free: no React, no DOM, no Web Audio (decoding happens at the
 * app frontend boundary; this engine stores the resulting peaks).
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §4.1 (App Engine); docs/03 §history (state model).
 *
 * Dependency direction: Domain Engine → Domain Foundation + App Engine.
 */

import { makeHistoryEntry, type AppEngine, type HistoryEntry } from "@shared/app-engine";
import {
  applyAudioOperation,
  audioErrorToString,
  cloneAudioState,
  normalizeAudio,
  validateAudio,
  type AudioObject,
  type AudioOperation,
  type AudioState,
} from "@shared/domain-foundation";
import type { UndoParticipant } from "./undo-coordinator";

export type { AudioObject, AudioOperation, AudioState } from "@shared/domain-foundation";

/** Options for audio-op execution. */
export interface AudioOpOptions {
  /** Continuous-gesture coalescing token (see history.ts). */
  coalesceKey?: string;
}

/** A recorded step carrying full pre/post snapshots. */
interface ExecutedAudioStep {
  operation: AudioOperation;
  pre: AudioState;
  post: AudioState;
}

export class AudioEngine implements UndoParticipant {
  private stateInner: AudioState;
  private engine: AppEngine;
  /** Executed steps keyed by history-entry id (interleaving-safe). */
  private executedSteps = new Map<number, ExecutedAudioStep>();
  private readonly stateListeners = new Set<() => void>();

  constructor(engine: AppEngine, initial?: AudioState) {
    this.engine = engine;
    this.stateInner = initial ? cloneState(initial) : { objects: [], nextId: 0 };
  }

  // ---- read models ----

  /** The AUTHORITATIVE audio state. Views render from clones. */
  get state(): AudioState {
    return this.stateInner;
  }

  /** All audio objects (live reference — treat as read-only). */
  get objects(): readonly AudioObject[] {
    return this.stateInner.objects;
  }

  /** The audio object linked to a timeline track (null when none). */
  audioOfTrack(trackId: string): AudioObject | null {
    return this.stateInner.objects.find((o) => o.trackId === trackId) ?? null;
  }

  get history() {
    return this.engine.historyStore;
  }
  get eventBus() {
    return this.engine.eventBus;
  }
  get signalBus() {
    return this.engine.signalBus;
  }
  get transactionManager() {
    return this.engine.transactionManager;
  }

  // ---- id issuance ----

  /** Issue the next audio id ("au{n}"). Bumps the authoritative counter;
   *  gaps after failed operations are fine — ids are never renumbered. */
  nextAudioId(): string {
    const id = `au${this.stateInner.nextId}`;
    this.stateInner.nextId += 1;
    return id;
  }

  // ---- operations (undoable; model + pipeline from the foundation) ----

  execute(
    op: AudioOperation,
    opts?: AudioOpOptions,
  ): { ok: true } | { ok: false; error: { message: string } } {
    const pre = cloneState(this.stateInner);

    // the foundation's canonical pipeline: candidate clone → mutate →
    // normalize → validate → commit (in place on failure the state is
    // untouched)
    const result = applyAudioOperation(this.stateInner, op);
    if (!result.ok) {
      return { ok: false, error: { message: audioErrorToString(result.error) } };
    }

    const post = cloneState(this.stateInner);

    // NO-OP SUPPRESSION — a patch that changed no value records no history.
    if (JSON.stringify(pre) === JSON.stringify(post)) {
      return { ok: true };
    }

    const txId = this.engine.transactionManager.activeTransaction();
    const entry = makeHistoryEntry(result.outcome.name, {
      undoable: true,
      transactionId: txId,
      payload: op,
      coalesceKey: opts?.coalesceKey,
    });
    const { displaced } = this.engine.historyStore.append(entry);
    if (displaced) {
      const prior = this.executedSteps.get(displaced.id);
      this.executedSteps.delete(displaced.id);
      this.executedSteps.set(entry.id, { operation: op, pre: prior ? prior.pre : pre, post });
    } else {
      this.executedSteps.set(entry.id, { operation: op, pre, post });
    }
    this.pruneStaleSteps();

    this.engine.eventBus.publish({ type: result.outcome.name, payload: op });
    this.engine.signalBus.emit({ type: "audio.changed", payload: op });
    this.notifyState();
    return { ok: true };
  }

  // ---- cooperative undo/redo (full snapshot restore) ----

  private pruneStaleSteps(): void {
    if (this.executedSteps.size <= this.engine.historyStore.entryCount) return;
    const live = new Set(this.engine.historyStore.list().map((e) => e.id));
    for (const id of this.executedSteps.keys()) {
      if (!live.has(id)) this.executedSteps.delete(id);
    }
  }

  applyUndoEntries(undone: HistoryEntry[]): void {
    for (let i = undone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(undone[i].id);
      if (step) {
        this.stateInner = cloneState(step.pre);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "audio.changed", payload: { action: "undo" } });
    this.notifyState();
  }

  applyRedoEntries(redone: HistoryEntry[]): void {
    for (let i = redone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(redone[i].id);
      if (step) {
        this.stateInner = cloneState(step.post);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "audio.changed", payload: { action: "redo" } });
    this.notifyState();
  }

  // ---- subscriptions / persistence ----

  onStateChange(cb: () => void): () => void {
    this.stateListeners.add(cb);
    return () => {
      this.stateListeners.delete(cb);
    };
  }

  private notifyState(): void {
    for (const cb of [...this.stateListeners]) cb();
  }

  /** Restore an audio state (validates before adopting; marker entry only). */
  restore(objects: readonly AudioObject[]): { message: string } | null {
    const candidate: AudioState = {
      objects: structuredClone([...objects]),
      nextId: 0,
    };
    let maxId = 0;
    for (const o of candidate.objects) {
      const n = Number(/^au(\d+)$/.exec(o.id)?.[1] ?? 0);
      if (n > maxId) maxId = n;
    }
    // counter semantics: `au{nextId}` then increment — seed one PAST the
    // highest existing suffix so restore never collides (normalization only
    // ever bumps the counter further up, never down)
    candidate.nextId = maxId + 1;
    normalizeAudio(candidate);
    const err = validateAudio(candidate);
    if (err) return { message: audioErrorToString(err) };
    this.stateInner = candidate;
    this.engine.historyStore.append(makeHistoryEntry("audio.restored", { undoable: false }));
    this.pruneStaleSteps();
    this.engine.eventBus.publish({ type: "audio.restored", payload: null });
    this.engine.signalBus.emit({ type: "audio.changed", payload: { action: "restore" } });
    this.notifyState();
    return null;
  }

  markSaved(): void {
    this.engine.configStore.set(
      "__audio_saved_history_position__",
      String(this.engine.historyStore.currentPosition),
    );
  }
}

function cloneState(s: AudioState): AudioState {
  return structuredClone(s);
}
