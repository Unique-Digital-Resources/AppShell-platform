/**
 * Team Application — Foundation Engine (generic)
 * =================================================
 * A GENERIC domain engine over any of the three domain-foundation
 * environments the team app consumes (team-task / table-grid / geo).
 * Mirrors AppShell `DomainEngine` (docs/02 §5.1) exactly like the graphics
 * app's ColorsEngine, but parameterized in both the STATE and the OPERATION
 * type: `execute` with coalesce keys (continuous gestures), no-op
 * suppression, history append with displacement-aware step records,
 * transaction rollback on failure, cooperative undo/redo via an id-keyed
 * ExecutedStep registry carrying FULL pre/post snapshots (the foundations'
 * outcomes already carry `undo.previousState`, but the engine snapshots
 * independently so the step records stay authoritative), `restore`,
 * `markSaved` and transient `mutate`.
 *
 * One class, three instantiations — the app-specific behavior lives in the
 * hooks (apply/clone/errorToString/signal), everything else is the shared
 * engine machinery (docs/02 §5.1: "application-specific systems wrap the
 * domain foundation with App Engine history/transactions/events/signals").
 *
 * Architecture position: application/team-app (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §4.1 (App Engine), §4.2 (Domain Foundation); docs/03 §history (state model).
 *
 * Dependency direction: Domain Engine → Domain Foundation + App Engine.
 */

import { makeHistoryEntry, type AppEngine, type EngineRef, type HistoryEntry } from "@shared/app-engine";
import type { UndoParticipant } from "../domain-engine/undo-coordinator";

/** The per-environment adapter: everything engine-agnostic code needs to
 *  drive one foundation through the shared machinery. */
export interface FoundationEngineHooks<S, Op> {
  /** Apply one operation to the state IN PLACE through the foundation's
   *  canonical pipeline (clone → mutate → normalize → validate → commit);
   *  on failure the state must be left untouched. */
  apply: (state: S, op: Op) => { ok: true; outcome: { name: string; label: string } } | { ok: false; error: unknown };
  /** Deep clone (JSON-safe states). */
  clone: (state: S) => S;
  /** Human-readable rendering of a foundation error. */
  errorToString: (error: unknown) => string;
  /** Signal type emitted on every committed change (e.g. "team-task.changed"). */
  signal: string;
}

/** Options for execute (coalescing token for continuous gestures). */
export interface FoundationOpOptions {
  coalesceKey?: string;
}

/** A recorded step carrying the full pre-state + post-state for real undo/redo. */
export interface ExecutedFoundationStep<S, Op> {
  operation: Op;
  preState: S;
  postState: S;
}

/** Deterministic deep-equality (JSON-safe; NO-OP suppression). */
function foundationStatesEqual<S>(a: S, b: S): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export class FoundationEngine<S, Op> implements UndoParticipant {
  private stateInner: S;
  private readonly engine: AppEngine;
  private readonly hooks: FoundationEngineHooks<S, Op>;
  /** Executed steps keyed by history-entry id (interleaving-safe). */
  private executedSteps = new Map<number, ExecutedFoundationStep<S, Op>>();
  private readonly stateListeners = new Set<() => void>();
  private readonly restoredEventName: string;

  constructor(engine: AppEngine, initial: S, hooks: FoundationEngineHooks<S, Op>) {
    this.engine = engine;
    this.hooks = hooks;
    this.stateInner = hooks.clone(initial);
    // "team-task.changed" → "team-task.restored" (marker-entry event name)
    this.restoredEventName = `${hooks.signal.replace(/\.changed$/, "")}.restored`;
  }

  // ---- read models ----

  /** The AUTHORITATIVE state. Views render from clones. */
  get state(): S {
    return this.stateInner;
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

  // ---- operations (undoable; model + pipeline from the foundation) ----

  execute(
    op: Op,
    opts?: FoundationOpOptions,
  ): { ok: true; outcome: { name: string; label: string } } | { ok: false; error: { message: string } } {
    const pre = this.hooks.clone(this.stateInner);

    const result = this.hooks.apply(this.stateInner, op);
    if (!result.ok) {
      // a failed op inside an open transaction poisons the whole group —
      // roll it back so no half-applied transaction survives (the docking
      // engine's discipline; the foundation itself already left the state
      // untouched)
      if (this.engine.transactionManager.inTransaction()) {
        this.engine.transactionManager.rollback();
      }
      return { ok: false, error: { message: this.hooks.errorToString(result.error) } };
    }

    const post = this.hooks.clone(this.stateInner);

    // NO-OP SUPPRESSION — an operation that changed nothing records no history.
    if (foundationStatesEqual(pre, post)) {
      return { ok: true, outcome: result.outcome };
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
      // coalesced onto an existing top entry — keep the ORIGINAL pre-state
      // (the whole gesture rewinds as one step), refresh the post-state
      const prior = this.executedSteps.get(displaced.id);
      this.executedSteps.delete(displaced.id);
      this.executedSteps.set(entry.id, {
        operation: op,
        preState: prior ? prior.preState : pre,
        postState: post,
      });
    } else {
      this.executedSteps.set(entry.id, { operation: op, preState: pre, postState: post });
    }
    this.compactHistory();

    this.engine.eventBus.publish({ type: result.outcome.name, payload: op });
    this.engine.signalBus.emit({ type: this.hooks.signal, payload: op });
    this.notifyState();
    return { ok: true, outcome: result.outcome };
  }

  // ---- cooperative undo/redo (full snapshot restore) ----

  /** Drop step records whose history entries no longer exist (the store
   *  truncated a redo tail). Size-guarded so the common path stays O(1).
   *  Public as `compactHistory` — the persisted-undo bookkeeping hook. */
  compactHistory(): void {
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
        this.stateInner = this.hooks.clone(step.preState);
        break;
      }
    }
    this.engine.signalBus.emit({ type: this.hooks.signal, payload: { action: "undo" } });
    this.notifyState();
  }

  applyRedoEntries(redone: HistoryEntry[]): void {
    for (let i = redone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(redone[i].id);
      if (step) {
        this.stateInner = this.hooks.clone(step.postState);
        break;
      }
    }
    this.engine.signalBus.emit({ type: this.hooks.signal, payload: { action: "redo" } });
    this.notifyState();
  }

  canUndo(): boolean {
    return this.engine.historyStore.canUndo();
  }
  canRedo(): boolean {
    return this.engine.historyStore.canRedo();
  }

  // ---- transient mutations (NO history entries) ----

  /** Mutate in place (view-level writes that must never enter history;
   *  structural changes go through `execute`). */
  mutate(fn: (s: S) => void): void {
    fn(this.stateInner);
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

  /** Restore a state wholesale (marker entry only — never replayable).
   *  Callers validate before restoring (the document codec runs each
   *  foundation's normalization + validation at parse time). */
  restore(next: S): { message: string } | null {
    this.stateInner = this.hooks.clone(next);
    this.engine.historyStore.append(makeHistoryEntry(this.restoredEventName, { undoable: false }));
    this.compactHistory();
    this.engine.eventBus.publish({ type: this.restoredEventName, payload: null });
    this.engine.signalBus.emit({ type: this.hooks.signal, payload: { action: "restore" } });
    this.notifyState();
    return null;
  }

  markSaved(): void {
    // key the saved position by the signal so several foundation engines
    // over one app engine never overwrite each other's marker
    this.engine.configStore.set(
      `__${this.hooks.signal.replace(/[^a-z0-9]+/gi, "_")}_saved_history_position__`,
      String(this.engine.historyStore.currentPosition),
    );
  }
}
