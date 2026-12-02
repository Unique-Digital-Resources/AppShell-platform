/**
 * Application Domain Engine — Animation Track (timeline)
 * ========================================================
 * Mirrors AppShell `DomainEngine` (docs/02 §5.1) for the animation-track
 * environment. Wraps the timeline domain foundation with App Engine
 * history/transactions/events/signals, exposing `execute`, real undo/redo via
 * an id-keyed ExecutedStep registry, transactions, and `restore`.
 *
 * The DomainEngine owns the AUTHORITATIVE `TimelineState`. Every structural
 * mutation flows through `execute` (the canonical pipeline: clone → mutate →
 * normalize → validate → commit, inside `applyTimelineOperation`) and is
 * recorded as an `ExecutedTimelineStep` carrying the full pre-state and
 * post-state, so undo/redo restore real states instead of replaying
 * operations.
 *
 * Transient state is deliberately NOT operations (mirroring how the docking
 * domain keeps transient view state out of its op union) and mutates the
 * authoritative state through two notification channels with NO history
 * entries:
 *   - `mutatePlayhead` — playhead/playing/loop/speed → playhead listeners;
 *   - `mutate`         — pixelsPerSecond/snapInterval/… → state listeners.
 *
 * Listener sets are engine-local (UIManager style): views subscribe via
 * `onStateChange` (structural) and `onPlayheadChange` (transport), each
 * returning an unsubscribe function.
 *
 * Framework-free: no React, no Zustand, no DOM.
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §4.1 (App Engine), §4.2 (Domain Foundation); docs/03 §history (state model).
 *
 * Dependency direction: Domain Engine → Domain Foundation + App Engine.
 */

import {
  applyTimelineOperation,
  cloneTimelineState,
  normalizeTimeline,
  nextClipId as issueClipId,
  nextKeyframeId as issueKeyframeId,
  nextTrackId as issueTrackId,
  validateTimeline,
  type TimelineError,
  type TimelineOperation,
  type TimelineOutcome,
  type TimelineState,
  type Track,
  type TrackType,
} from "@shared/domain-foundation";
import { makeHistoryEntry, type AppEngine, type EngineRef, type HistoryEntry } from "@shared/app-engine";
import type { UndoParticipant } from "./undo-coordinator";

/** A recorded step carrying the full pre-state + post-state for real undo/redo. */
interface ExecutedTimelineStep {
  operation: TimelineOperation;
  outcome: TimelineOutcome;
  /** The animation the step mutated (undo/redo restore INTO it — switching
   *  the active animation when the history group belongs to another one). */
  animationId: string;
  preState: TimelineState;
  postState: TimelineState;
}

/** ONE WHOLE ANIMATION — its own complete timeline state (tracks, keyframes,
 *  clips, transport). The timeline engine owns a LIST of these with ONE
 *  active; the board / 3D viewport / props docks watch the ACTIVE one (the
 *  engine's `state` is the active animation's state, so every existing
 *  consumer follows a switch for free). */
export interface TimelineAnimation {
  id: string;
  name: string;
  state: TimelineState;
}

/** Deterministic deep-equality for timeline states (JSON-safe; used for
 *  NO-OP suppression so unchanged operations record no history). */
function timelineStatesEqual(a: TimelineState, b: TimelineState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export class AnimationTrackEngine implements UndoParticipant {
  private stateInner: TimelineState;
  private engine: AppEngine;
  /** Every animation of the document (>= 1; the list itself is never empty —
   *  removing the last animation is refused). `stateInner` IS the ACTIVE
   *  entry's state object (same reference), so in-place mutations (execute /
   *  mutate / mutatePlayhead) land in the right animation. */
  private animationsInner: TimelineAnimation[] = [];
  private activeAnimationIdInner = "";
  /** Animation-list listeners (switch / add / remove / rename) — the toolbar's
   *  selector + every animation-aware surface re-render through these. */
  private readonly animationListeners = new Set<() => void>();
  /** Monotonic animation id counter ("an1", "an2", … — never reissued). */
  private nextAnimationNum = 1;
  /** Executed steps keyed by history-entry id — immune to position shifts
   *  when OTHER domain engines append to the shared history store. */
  private executedSteps = new Map<number, ExecutedTimelineStep>();

  // ---- listener sets (UIManager style; each unsubscribes via the returned fn) ----
  private readonly stateListeners = new Set<() => void>();
  private readonly playheadListeners = new Set<() => void>();

  constructor(engine: AppEngine, initial: TimelineState, initialName = "Main") {
    this.engine = engine;
    this.stateInner = initial;
    // the constructor state IS the first animation ("an1") — further ones
    // load through loadAnimations (the document parse path)
    this.animationsInner = [{ id: "an1", name: initialName, state: initial }];
    this.activeAnimationIdInner = "an1";
    this.nextAnimationNum = 2;
  }

  /** The AUTHORITATIVE timeline state — of the ACTIVE animation. Views
   *  render from clones. */
  get state(): TimelineState {
    return this.stateInner;
  }

  // ---- whole-animation management ----

  /** Every animation (id + name + its own timeline state), list order. */
  listAnimations(): readonly TimelineAnimation[] {
    return this.animationsInner;
  }

  /** The active animation (never null — the list is never empty). */
  activeAnimation(): TimelineAnimation {
    return this.animationsInner.find((a) => a.id === this.activeAnimationIdInner) ?? this.animationsInner[0];
  }

  /** The active animation's id. */
  get activeAnimationId(): string {
    return this.activeAnimationIdInner;
  }

  /** Load the FULL animation list (the document parse path). The active id
   *  falls back to the first entry when absent/unknown; an empty list keeps
   *  the constructor's single animation. */
  loadAnimations(animations: readonly TimelineAnimation[], activeId?: string): void {
    if (animations.length === 0) return;
    this.animationsInner = animations.map((a) => ({ id: a.id, name: a.name, state: a.state }));
    for (const a of this.animationsInner) {
      const n = /^an(\d+)$/.exec(a.id);
      if (n) this.nextAnimationNum = Math.max(this.nextAnimationNum, Number(n[1]) + 1);
    }
    this.activeAnimationIdInner = animations.some((a) => a.id === activeId)
      ? (activeId as string)
      : this.animationsInner[0].id;
    this.stateInner = this.activeAnimation().state;
    this.notifyAnimations();
    this.notifyState();
    this.notifyPlayhead();
  }

  /** Switch the ACTIVE animation (the board / 3D viewport / props docks follow
   *  through the state + playhead notifications — their evaluated values
   *  change to the new animation's). No history entry (a view-level choice,
   *  like the playhead); the document persists the active id. */
  switchAnimation(id: string): boolean {
    const entry = this.animationsInner.find((a) => a.id === id);
    if (!entry || id === this.activeAnimationIdInner) return entry != null;
    // stop playback of the outgoing animation (each animation carries its own
    // transport; a playing hand-off would keep ticking into the new one)
    this.stateInner.playing = false;
    this.activeAnimationIdInner = id;
    this.stateInner = entry.state;
    this.notifyAnimations();
    this.notifyState();
    this.notifyPlayhead();
    return true;
  }

  /** Create a NEW empty animation and make it active. Returns its id. */
  addAnimation(name?: string): string {
    const id = `an${this.nextAnimationNum}`;
    this.nextAnimationNum += 1;
    const count = this.animationsInner.length + 1;
    const state: TimelineState = {
      tracks: [],
      duration: 10,
      playhead: 0,
      playing: false,
      loop: false,
      speed: 1,
      snapInterval: 0,
      pixelsPerSecond: 100,
      nextId: 0,
    };
    const entry: TimelineAnimation = {
      id,
      name: name ?? `Animation ${count}`,
      state,
    };
    this.animationsInner.push(entry);
    this.stateInner.playing = false;
    this.activeAnimationIdInner = id;
    this.stateInner = state;
    this.notifyAnimations();
    this.notifyState();
    this.notifyPlayhead();
    return id;
  }

  /** Remove ONE animation. The last remaining animation is refused (a
   *  document always carries >= 1). The active removal switches to the
   *  neighbor that takes its index, else the last. Returns false when
   *  refused. */
  removeAnimation(id: string): boolean {
    if (this.animationsInner.length <= 1) return false;
    const index = this.animationsInner.findIndex((a) => a.id === id);
    if (index < 0) return false;
    this.animationsInner.splice(index, 1);
    if (this.activeAnimationIdInner === id) {
      const next =
        this.animationsInner[index] ?? this.animationsInner[this.animationsInner.length - 1];
      this.activeAnimationIdInner = next.id;
      this.stateInner = next.state;
    }
    // history steps of the removed animation become inert (their ids no
    // longer resolve — applyUndoEntries skips unknown animation ids)
    this.notifyAnimations();
    this.notifyState();
    this.notifyPlayhead();
    return true;
  }

  /** Rename ONE animation (toolbar double-click / commands). */
  renameAnimation(id: string, name: string): void {
    const entry = this.animationsInner.find((a) => a.id === id);
    if (!entry || name.trim() === "") return;
    entry.name = name.trim();
    this.notifyAnimations();
  }

  /** Animation-list changes (switch / add / remove / rename). */
  onAnimationsChange(cb: () => void): () => void {
    this.animationListeners.add(cb);
    return () => {
      this.animationListeners.delete(cb);
    };
  }

  private notifyAnimations(): void {
    for (const cb of [...this.animationListeners]) cb();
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
  get engineRef(): EngineRef {
    return this.engine.engineRef();
  }

  /** Execute a timeline operation through the canonical pipeline (undoable).
   *
   * `opts.silent` — apply + notify WITHOUT recording a history entry: the
   * RECONCILIATION self-heals (ensureItemTracks / ensureScene3dTracks —
   * derived, lazily-materialized bookkeeping) must never append history of
   * their own when they run OUTSIDE a user transaction; an append there
   * truncates the redo stack right after an undo (the "redo available after
   * undo" breakage). Inside a user transaction the caller keeps the default
   * (recording) so mediated groups stay single-undo. */
  execute(
    op: TimelineOperation,
    opts?: { silent?: boolean },
  ): { ok: true; outcome: TimelineOutcome } | { ok: false; error: TimelineError } {
    // Snapshot BEFORE applying (for undo) — independent of `stateInner`.
    const preState = cloneTimelineState(this.stateInner);

    const result = applyTimelineOperation(this.stateInner, op);
    if (!result.ok) {
      if (this.engine.transactionManager.inTransaction()) {
        this.engine.transactionManager.rollback();
      }
      return { ok: false, error: result.error };
    }

    const postState = cloneTimelineState(this.stateInner);

    // NO-OP SUPPRESSION: an operation that changed nothing (e.g. a keyframe
    // dragged while fully clamped, a clip moved onto its own start/end)
    // records no history — undo steps must always rewind a REAL change.
    if (timelineStatesEqual(preState, postState)) {
      return { ok: true, outcome: result.outcome };
    }

    if (!opts?.silent) {
      const txId = this.engine.transactionManager.activeTransaction();
      const entry = makeHistoryEntry(result.outcome.name, {
        undoable: true,
        transactionId: txId,
        payload: op,
      });
      this.engine.historyStore.append(entry);
      this.executedSteps.set(entry.id, {
        operation: op,
        outcome: result.outcome,
        animationId: this.activeAnimationIdInner,
        preState,
        postState,
      });
      this.pruneStaleSteps();
    }

    this.engine.eventBus.publish({ type: result.outcome.name, payload: op });
    this.engine.signalBus.emit({ type: "timeline.changed", payload: op });
    this.notifyState();

    return { ok: true, outcome: result.outcome };
  }

  /** Drop step records whose history entries no longer exist (the store
   *  truncated a redo tail). Size-guarded so the common path stays O(1). */
  private pruneStaleSteps(): void {
    if (this.executedSteps.size <= this.engine.historyStore.entryCount) return;
    const live = new Set(this.engine.historyStore.list().map((e) => e.id));
    for (const id of this.executedSteps.keys()) {
      if (!live.has(id)) this.executedSteps.delete(id);
    }
  }

  /**
   * Cooperative undo (UndoParticipant). The coordinator already moved the
   * global cursor; `undone` arrives in reverse-time order (last element =
   * earliest). Restoring the pre-state of this engine's EARLIEST undone entry
   * rewinds the whole group atomically — INTO THE STEP'S ANIMATION (the
   * active animation switches to it when the history group belongs to
   * another one, so a restored state never lands in the wrong timeline).
   * Playhead-channel fields can change too, so BOTH listener channels are
   * notified.
   */
  applyUndoEntries(undone: HistoryEntry[]): void {
    for (let i = undone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(undone[i].id);
      if (step) {
        const entry = this.animationsInner.find((a) => a.id === step.animationId);
        if (entry) {
          entry.state = cloneTimelineState(step.preState);
          if (this.activeAnimationIdInner === entry.id) this.stateInner = entry.state;
        } else {
          // the step's animation was removed — restore into the active one
          this.stateInner = cloneTimelineState(step.preState);
          this.activeAnimation().state = this.stateInner;
        }
        break;
      }
    }
    this.engine.signalBus.emit({ type: "timeline.changed", payload: { action: "undo" } });
    this.notifyState();
    this.notifyPlayhead();
  }

  /** Cooperative redo (UndoParticipant) — restore the post-state of this
   *  engine's LATEST redone entry (redone arrives in forward order), into
   *  the step's animation (switching the active one when it differs). */
  applyRedoEntries(redone: HistoryEntry[]): void {
    for (let i = redone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(redone[i].id);
      if (step) {
        const entry = this.animationsInner.find((a) => a.id === step.animationId);
        if (entry) {
          entry.state = cloneTimelineState(step.postState);
          if (this.activeAnimationIdInner === entry.id) this.stateInner = entry.state;
        } else {
          this.stateInner = cloneTimelineState(step.postState);
          this.activeAnimation().state = this.stateInner;
        }
        break;
      }
    }
    this.engine.signalBus.emit({ type: "timeline.changed", payload: { action: "redo" } });
    this.notifyState();
    this.notifyPlayhead();
  }

  /** Undo the last history group, dispatching ONLY to this engine (used by
   *  transaction rollback, which rewinds a failed timeline transaction).
   *  SAFE: rewinds only when the top history entry actually belongs to the
   *  rolled-back transaction — a transaction that appended nothing (all ops
   *  failed or were suppressed as no-ops) must NOT eat an earlier action. */
  private rewindLastGroup(txId: number | null): void {
    if (txId == null) return;
    const top = this.engine.historyStore.current();
    if (!top || top.transactionId !== txId) return;
    const result = this.engine.historyStore.undo();
    if (!("entries" in result)) return;
    this.applyUndoEntries(result.entries);
  }

  canUndo(): boolean {
    return this.engine.historyStore.canUndo();
  }
  canRedo(): boolean {
    return this.engine.historyStore.canRedo();
  }

  // ---- transient mutations (NO history entries) ----

  /** Mutate playhead-channel fields (playhead/playing/loop/speed) in place.
   *  Notifies playhead listeners ONLY — no history entry, no signals. */
  mutatePlayhead(fn: (s: TimelineState) => void): void {
    fn(this.stateInner);
    this.notifyPlayhead();
  }

  /** Mutate other transient fields (pixelsPerSecond/snapInterval/…) in place.
   *  Notifies state listeners — no history entry, no signals. */
  mutate(fn: (s: TimelineState) => void): void {
    fn(this.stateInner);
    this.notifyState();
  }

  // ---- id issuance (bumps the authoritative counter; gaps after failed
  //      operations are fine — ids are never renumbered) ----

  /** Issue the next track id ("tr{n}"). */
  nextTrackId(): string {
    return issueTrackId(this.stateInner);
  }
  /** Issue the next keyframe id ("kf{n}"). */
  nextKeyframeId(): string {
    return issueKeyframeId(this.stateInner);
  }
  /** Issue the next clip id ("cl{n}"). */
  nextClipId(): string {
    return issueClipId(this.stateInner);
  }

  // ---- subscriptions (engine-local listener sets, UIManager style) ----

  /** Structural changes (execute / undo / redo / restore / mutate). */
  onStateChange(cb: () => void): () => void {
    this.stateListeners.add(cb);
    return () => {
      this.stateListeners.delete(cb);
    };
  }

  /** Playhead-channel changes (mutatePlayhead / undo / redo). */
  onPlayheadChange(cb: () => void): () => void {
    this.playheadListeners.add(cb);
    return () => {
      this.playheadListeners.delete(cb);
    };
  }

  private notifyState(): void {
    for (const cb of [...this.stateListeners]) cb();
  }
  private notifyPlayhead(): void {
    for (const cb of [...this.playheadListeners]) cb();
  }

  // ---- transactions / compound ops ----
  beginTransaction(): number {
    return this.transactionManager.begin();
  }
  commitTransaction(): number | null {
    return this.transactionManager.commit();
  }
  rollbackTransaction(): number | null {
    const t = this.transactionManager.rollback();
    // rewind only when the transaction CLOSED (depth hit 0)
    if (t != null && !this.transactionManager.inTransaction()) this.rewindLastGroup(t);
    return t;
  }
  inTransaction(): boolean {
    return this.transactionManager.inTransaction();
  }

  beginCompound(): number {
    return this.transactionManager.begin();
  }
  commitCompound(): number | null {
    return this.transactionManager.commit();
  }
  rollbackCompound(): number | null {
    return this.transactionManager.rollback();
  }

  // ---- persistence ----

  /** Restore a timeline state (validates before adopting; never repairs).
   *  Adopts a clone — the caller's object is not retained. The state lands
   *  in the ACTIVE animation (its entry keeps the same reference). */
  restore(state: TimelineState): TimelineError | null {
    const candidate = cloneTimelineState(state);
    normalizeTimeline(candidate);
    const err = validateTimeline(candidate);
    if (err) return err;
    this.stateInner = candidate;
    this.activeAnimation().state = candidate;
    // non-replayable marker entry (no executed step — undo skips over it)
    this.engine.historyStore.append(
      makeHistoryEntry("timeline.restored", { undoable: false }),
    );
    this.pruneStaleSteps();
    this.engine.eventBus.publish({ type: "timeline.restored", payload: state });
    this.engine.signalBus.emit({ type: "timeline.changed", payload: { action: "restore" } });
    this.notifyState();
    return null;
  }

  markSaved(): void {
    this.engine.configStore.set(
      "__timeline_saved_history_position__",
      String(this.engine.historyStore.currentPosition),
    );
  }

  isDirty(): boolean {
    const saved = Number(this.engine.configStore.get("__timeline_saved_history_position__") ?? "0");
    return this.engine.historyStore.currentPosition !== saved;
  }

  // ---- high-level command helpers (used by app commands later) ----

  /** Toggle playback (playhead channel — no history entry). */
  togglePlay(): void {
    this.mutatePlayhead((s) => {
      s.playing = !s.playing;
    });
  }

  /** Jump to the smallest keyframe time > playhead + 0.001, else to the
   *  timeline end (clamped to [0, duration]). */
  nextKey(): void {
    this.mutatePlayhead((s) => {
      let next = s.duration;
      for (const track of s.tracks) {
        if (track.type !== "keyframe") continue;
        for (const kf of track.keyframes) {
          if (kf.time > s.playhead + 0.001 && kf.time < next) next = kf.time;
        }
      }
      s.playhead = Math.max(0, Math.min(s.duration, next));
    });
  }

  /** Jump to the largest keyframe time < playhead - 0.001, else to 0. */
  prevKey(): void {
    this.mutatePlayhead((s) => {
      let prev = -1;
      for (const track of s.tracks) {
        if (track.type !== "keyframe") continue;
        for (const kf of track.keyframes) {
          if (kf.time < s.playhead - 0.001 && kf.time > prev) prev = kf.time;
        }
      }
      s.playhead = prev >= 0 ? prev : 0;
    });
  }

  /** Add an empty track of `type` (issues the id first, then executes the
   *  AddTrack operation). Returns the new id, or "" when the operation
   *  failed (the issued id is then simply a gap in the counter).
   *  Default names mirror the reference component. */
  addTrack(type: TrackType): string {
    const id = this.nextTrackId();
    const count = this.stateInner.tracks.length + 1;
    const track: Track = {
      id,
      name: type === "keyframe" ? `Property ${count}` : `Clip ${count}`,
      type,
      owner: null,
      keyframes: [],
      clips: [],
      visible: true,
      locked: false,
      color: null,
    };
    const result = this.execute({ type: "AddTrack", track });
    return result.ok ? id : "";
  }
}
