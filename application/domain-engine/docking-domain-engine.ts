/**
 * Application Domain Engine — Docking
 * =====================================
 * Mirrors AppShell `DomainEngine` (docs/02 §5.1). Wraps the docking domain
 * foundation with App Engine history/transactions/events/signals, exposing
 * `executeDocking`, real undo/redo via a position-indexed ExecutedStep
 * registry, transactions, compound ops, and `restoreDocking`.
 *
 * The DomainEngine owns the AUTHORITATIVE `DockLayout`. Every structural
 * mutation flows through `executeDocking` (the canonical pipeline:
 * clone → mutate → normalize → validate → commit) and is recorded as an
 * `ExecutedDockingStep` carrying the pre-tree and post-tree, so undo/redo
 * restore real trees instead of replaying operations.
 *
 * Framework-free: no React, no Zustand, no DOM.
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §4.1 (App Engine), §4.2 (Domain Foundation); docs/03 §history (state model).
 *
 * Ported 1:1 from the reference implementation `src/lib/domain-engine/index.ts`
 * with snake_case members renamed to camelCase:
 *   execute_docking → executeDocking, restore_docking → restoreDocking,
 *   mark_saved → markSaved, is_dirty → isDirty.
 *
 * Dependency direction: Domain Engine → Domain Foundation + App Engine.
 */

import {
  applyOperation,
  cloneLayout,
  cloneNode,
  normalize,
  validate,
  type DockingError,
  type DockingOperation,
  type DockingOutcome,
  type DockLayout,
  type DockNode,
} from "@shared/domain-foundation";
import { makeHistoryEntry, type AppEngine, type EngineRef, type HistoryEntry, type HistoryError } from "@shared/app-engine";
import type { UndoParticipant } from "./undo-coordinator";

/** A recorded step carrying the pre-tree + post-tree for real undo/redo. */
interface ExecutedDockingStep {
  operation: DockingOperation;
  outcome: DockingOutcome;
  preTree: DockNode;
  preNextId: number;
  postTree: DockNode;
  postNextId: number;
}

export type DomainError =
  | { kind: "Docking"; error: DockingError }
  | { kind: "History"; error: HistoryError };

export class DockingDomainEngine implements UndoParticipant {
  private docking: DockLayout;
  private engine: AppEngine;
  /** Executed steps keyed by history-entry id — immune to position shifts
   *  when OTHER domain engines append to the shared history store. */
  private executedSteps = new Map<number, ExecutedDockingStep>();

  constructor(engine: AppEngine, initial: DockLayout) {
    this.engine = engine;
    this.docking = initial;
  }

  get dockingLayout(): DockLayout {
    return this.docking;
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

  /** Execute a docking operation through the canonical pipeline. */
  executeDocking(
    op: DockingOperation,
  ): { ok: true; outcome: DockingOutcome } | { ok: false; error: DomainError } {
    const preTree = cloneNode(this.docking.root);
    const preNextId = this.docking.nextId;

    const result = applyOperation(this.docking, op);
    if (!result.ok) {
      if (this.transactionManager.inTransaction()) {
        this.transactionManager.rollback();
      }
      return { ok: false, error: { kind: "Docking", error: result.error } };
    }

    const postTree = cloneNode(this.docking.root);
    const postNextId = this.docking.nextId;

    const txId = this.transactionManager.activeTransaction();
    const entry = makeHistoryEntry(result.outcome.name, {
      undoable: true,
      transactionId: txId,
      payload: op,
    });
    this.engine.historyStore.append(entry);
    this.executedSteps.set(entry.id, {
      operation: op,
      outcome: result.outcome,
      preTree,
      preNextId,
      postTree,
      postNextId,
    });
    this.pruneStaleSteps();

    this.engine.eventBus.publish({ type: result.outcome.name, payload: op });
    this.engine.signalBus.emit({ type: "docking.changed", payload: op });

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
   * earliest). Restoring the pre-tree of this engine's EARLIEST undone entry
   * rewinds the whole group atomically.
   */
  applyUndoEntries(undone: HistoryEntry[]): void {
    for (let i = undone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(undone[i].id);
      if (step) {
        this.docking.root = cloneNode(step.preTree);
        this.docking.nextId = step.preNextId;
        break;
      }
    }
    this.engine.signalBus.emit({ type: "docking.changed", payload: { action: "undo" } });
  }

  /** Cooperative redo (UndoParticipant) — restore the post-tree of this
   *  engine's LATEST redone entry (redone arrives in forward order). */
  applyRedoEntries(redone: HistoryEntry[]): void {
    for (let i = redone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(redone[i].id);
      if (step) {
        this.docking.root = cloneNode(step.postTree);
        this.docking.nextId = step.postNextId;
        break;
      }
    }
    this.engine.signalBus.emit({ type: "docking.changed", payload: { action: "redo" } });
  }

  /** Undo the last history group, dispatching ONLY to this engine (used by
   *  transaction rollback, which rewinds a failed docking transaction).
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
  /** Restore a docking layout (validates before adopting; never repairs). */
  restoreDocking(layout: DockLayout): DomainError | null {
    const candidate = cloneLayout(layout);
    normalize(candidate);
    const err = validate(candidate.root);
    if (err) return { kind: "Docking", error: err };
    this.docking = candidate;
    // non-replayable marker entry (no executed step — undo skips over it)
    this.engine.historyStore.append(
      makeHistoryEntry("docking.restored", { undoable: false }),
    );
    this.pruneStaleSteps();
    this.engine.eventBus.publish({ type: "docking.restored", payload: layout });
    this.engine.signalBus.emit({ type: "docking.changed", payload: { action: "restore" } });
    return null;
  }

  markSaved(): void {
    this.engine.configStore.set(
      "__saved_history_position__",
      String(this.engine.historyStore.currentPosition),
    );
  }

  isDirty(): boolean {
    const saved = Number(this.engine.configStore.get("__saved_history_position__") ?? "0");
    return this.engine.historyStore.currentPosition !== saved;
  }
}
