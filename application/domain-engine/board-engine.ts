/**
 * Application Domain Engine — Canvas-2D Board
 * =============================================
 * Mirrors AppShell `DomainEngine` (docs/02 §5.1) for the canvas-2d board
 * environment. Wraps the board domain foundation with App Engine
 * history/transactions/events/signals, exposing `execute`, real undo/redo via
 * an id-keyed ExecutedStep registry, transactions, and `restore`.
 *
 * The DomainEngine owns the AUTHORITATIVE `BoardState`. Every structural
 * mutation flows through `execute` (the canonical pipeline: clone → mutate →
 * normalize → validate → commit, inside `applyBoardOperation`) and is
 * recorded as an `ExecutedBoardStep` carrying the full pre-state and
 * post-state, so undo/redo restore real states instead of replaying
 * operations.
 *
 * Transient state is deliberately NOT operations (mirroring how the source
 * component never emitted undoable commits for selection/view/settings
 * changes) and mutates the authoritative state through a single notification
 * channel with NO history entries:
 *   - `mutate` — selection / view / settings → state listeners.
 *
 * Listener sets are engine-local (UIManager style): views subscribe via
 * `onStateChange`, which returns an unsubscribe function.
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
  applyBoardOperation,
  cloneBoardState,
  DEFAULT_SHAPE_COLOR,
  normalizeBoard,
  nextShapeId as issueShapeId,
  validateBoard,
  type AlignType,
  type BoardError,
  type BoardOperation,
  type BoardOutcome,
  type BoardState,
  type DistributeType,
  type JustifyType,
  type ShapeItem,
  type ShapeType,
} from "@shared/domain-foundation";
import { makeHistoryEntry, type AppEngine, type EngineRef, type HistoryEntry } from "@shared/app-engine";
import type { UndoParticipant } from "./undo-coordinator";

/** A recorded step carrying the full pre-state + post-state for real undo/redo. */
interface ExecutedBoardStep {
  operation: BoardOperation;
  outcome: BoardOutcome;
  preState: BoardState;
  postState: BoardState;
}

/** Deterministic deep-equality for board states (JSON-safe; used for NO-OP
 *  suppression so unchanged operations record no history). */
function boardStatesEqual(a: BoardState, b: BoardState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export class BoardEngine implements UndoParticipant {
  private stateInner: BoardState;
  private engine: AppEngine;
  /** Executed steps keyed by history-entry id — immune to position shifts
   *  when OTHER domain engines append to the shared history store. */
  private executedSteps = new Map<number, ExecutedBoardStep>();

  // ---- listener sets (UIManager style; each unsubscribes via the returned fn) ----
  private readonly stateListeners = new Set<() => void>();

  constructor(engine: AppEngine, initial: BoardState) {
    this.engine = engine;
    this.stateInner = initial;
  }

  /** The AUTHORITATIVE board state. Views render from clones. */
  get state(): BoardState {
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

  /** Execute a board operation through the canonical pipeline (undoable).
   *  A coalescing token merges one continuous gesture (e.g. a color-editor
   *  drag writing many SetItems) into ONE undo step. */
  execute(
    op: BoardOperation,
    opts?: { coalesceKey?: string },
  ): { ok: true; outcome: BoardOutcome } | { ok: false; error: BoardError } {
    // Snapshot BEFORE applying (for undo) — independent of `stateInner`.
    const preState = cloneBoardState(this.stateInner);

    const result = applyBoardOperation(this.stateInner, op);
    if (!result.ok) {
      if (this.engine.transactionManager.inTransaction()) {
        this.engine.transactionManager.rollback();
      }
      return { ok: false, error: result.error };
    }

    const postState = cloneBoardState(this.stateInner);

    // NO-OP SUPPRESSION: an operation that changed nothing (e.g. a fully
    // clamped drag committing identical geometry) records no history —
    // undo steps must always rewind a REAL change.
    if (boardStatesEqual(preState, postState)) {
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
      const prior = this.executedSteps.get(displaced.id);
      this.executedSteps.delete(displaced.id);
      this.executedSteps.set(entry.id, {
        operation: op,
        outcome: result.outcome,
        preState: prior ? prior.preState : preState,
        postState,
      });
    } else {
      this.executedSteps.set(entry.id, {
        operation: op,
        outcome: result.outcome,
        preState,
        postState,
      });
    }
    this.pruneStaleSteps();

    this.engine.eventBus.publish({ type: result.outcome.name, payload: op });
    this.engine.signalBus.emit({ type: "board.changed", payload: op });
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
   * rewinds the whole group atomically. Selection/view/settings can change
   * too (they ride along in the full-state snapshots), so state listeners
   * are notified.
   */
  applyUndoEntries(undone: HistoryEntry[]): void {
    for (let i = undone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(undone[i].id);
      if (step) {
        this.stateInner = cloneBoardState(step.preState);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "board.changed", payload: { action: "undo" } });
    this.notifyState();
  }

  /** Cooperative redo (UndoParticipant) — restore the post-state of this
   *  engine's LATEST redone entry (redone arrives in forward order). */
  applyRedoEntries(redone: HistoryEntry[]): void {
    for (let i = redone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(redone[i].id);
      if (step) {
        this.stateInner = cloneBoardState(step.postState);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "board.changed", payload: { action: "redo" } });
    this.notifyState();
  }

  /** Undo the last history group, dispatching ONLY to this engine (used by
   *  transaction rollback, which rewinds a failed board transaction).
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

  /** Mutate transient fields (selectedIds / view / settings) in place.
   *  Notifies state listeners — no history entry, no signals. */
  mutate(fn: (s: BoardState) => void): void {
    fn(this.stateInner);
    this.notifyState();
  }

  // ---- id issuance (bumps the authoritative counter; gaps after failed
  //      operations are fine — ids are never renumbered) ----

  /** Issue the next shape id ("sh{n}"). */
  nextShapeId(): string {
    return issueShapeId(this.stateInner);
  }

  // ---- subscriptions (engine-local listener sets, UIManager style) ----

  /** Any change (execute / undo / redo / restore / mutate). */
  onStateChange(cb: () => void): () => void {
    this.stateListeners.add(cb);
    return () => {
      this.stateListeners.delete(cb);
    };
  }

  private notifyState(): void {
    for (const cb of [...this.stateListeners]) cb();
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

  /** Restore a board state (validates before adopting; never repairs).
   *  Adopts a clone — the caller's object is not retained. */
  restore(state: BoardState): BoardError | null {
    const candidate = cloneBoardState(state);
    normalizeBoard(candidate);
    const err = validateBoard(candidate);
    if (err) return err;
    this.stateInner = candidate;
    // non-replayable marker entry (no executed step — undo skips over it)
    this.engine.historyStore.append(
      makeHistoryEntry("board.restored", { undoable: false }),
    );
    this.pruneStaleSteps();
    this.engine.eventBus.publish({ type: "board.restored", payload: state });
    this.engine.signalBus.emit({ type: "board.changed", payload: { action: "restore" } });
    this.notifyState();
    return null;
  }

  markSaved(): void {
    this.engine.configStore.set(
      "__board_saved_history_position__",
      String(this.engine.historyStore.currentPosition),
    );
  }

  isDirty(): boolean {
    const saved = Number(this.engine.configStore.get("__board_saved_history_position__") ?? "0");
    return this.engine.historyStore.currentPosition !== saved;
  }

  // ---- high-level command helpers (used by app commands later) ----

  /** Align the current selection (>= 2 shapes required — the operation
   *  surfaces InsufficientSelection otherwise). */
  alignSelection(
    type: AlignType,
  ): { ok: true; outcome: BoardOutcome } | { ok: false; error: BoardError } {
    return this.execute({ type: "Align", alignType: type });
  }

  /** Distribute the current selection (>= 3 shapes required). */
  distributeSelection(
    type: DistributeType,
  ): { ok: true; outcome: BoardOutcome } | { ok: false; error: BoardError } {
    return this.execute({ type: "Distribute", distributeType: type });
  }

  /** Justify the current selection as an evenly-spaced row / column
   *  spanning the selection's AABB (>= 2 shapes required). */
  justifySelection(
    type: JustifyType,
  ): { ok: true; outcome: BoardOutcome } | { ok: false; error: BoardError } {
    return this.execute({ type: "Justify", justifyType: type });
  }

  /** Add a shape of `type` centered at (x, y) with the given square size
   *  (issues the id first, then executes the AddShape operation with the
   *  default color). Returns the new id, or "" when the operation failed
   *  (the issued id is then simply a gap in the counter). */
  addShape(type: ShapeType, x: number, y: number, size = 90): string {
    const id = this.nextShapeId();
    const shape: ShapeItem = {
      id,
      type,
      x,
      y,
      width: size,
      height: size,
      rotation: 0,
      color: DEFAULT_SHAPE_COLOR,
      pivotX: 0.5,
      pivotY: 0.5,
      minWidth: 0,
      minHeight: 0,
      maxWidth: 0,
      maxHeight: 0,
    };
    const result = this.execute({ type: "AddShape", shape });
    return result.ok ? id : "";
  }
}
