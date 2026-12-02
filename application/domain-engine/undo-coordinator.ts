/**
 * Application Domain Engine — Undo Coordinator
 * ==============================================
 * Cooperative multi-resource undo/redo over the SINGLE shared app-engine
 * HistoryStore. Each domain engine (docking, animation-track, canvas-2d
 * board, …) appends its own history entries and registers the executed
 * steps keyed by history-entry id; the coordinator moves the global cursor
 * once and then dispatches the undone/redone entry groups to every
 * participant, each of which restores its own pre/post states.
 *
 * Why entry-id keying (instead of position indexing): history positions are
 * shared by ALL engines — when engine A appends between two appends of
 * engine B, B's position-indexed registry would silently misalign. Entry
 * ids are globally unique and immutable, so keying by them is immune to
 * interleaving.
 *
 * Undo/redo group semantics follow the HistoryStore: transaction groups
 * move as a unit. `applyUndoEntries` receives the group in reverse-time
 * order (last array element = earliest entry); `applyRedoEntries` receives
 * it in forward order (last element = latest).
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §4.1 (App Engine
 * history), §5.1 (Domain Engines); docs/03 §history (state model).
 */

import type { AppEngine, HistoryEntry } from "@shared/app-engine";

/**
 * A domain engine participating in cooperative undo/redo. Implementations
 * restore ONLY the entries that belong to them (matched by history-entry
 * id) and then emit their own `*.changed` signal so their views re-render.
 */
export interface UndoParticipant {
  /** Restore pre-states for this participant's entries among `undone`
   *  (reverse-time order — the earliest entry is the LAST array element).
   *  For a group containing several of this participant's entries, restore
   *  the earliest one's pre-state (it rewinds the whole group atomically). */
  applyUndoEntries(undone: HistoryEntry[]): void;
  /** Apply post-states for this participant's entries among `redone`
   *  (forward order — the latest entry is the LAST array element). */
  applyRedoEntries(redone: HistoryEntry[]): void;
}

/** Cooperative undo/redo over the shared history store. */
export class UndoCoordinator {
  private readonly engine: AppEngine;
  private readonly participants: UndoParticipant[] = [];

  constructor(engine: AppEngine) {
    this.engine = engine;
  }

  /** Register a participating domain engine (order is irrelevant). */
  addParticipant(participant: UndoParticipant): void {
    this.participants.push(participant);
  }

  get history() {
    return this.engine.historyStore;
  }

  canUndo(): boolean {
    return this.engine.historyStore.canUndo();
  }

  canRedo(): boolean {
    return this.engine.historyStore.canRedo();
  }

  /** Undo the last entry (or transaction group). Returns the undone entries
   *  (empty array when there was nothing to undo). */
  undo(): HistoryEntry[] {
    const result = this.engine.historyStore.undo();
    if (!("entries" in result)) return [];
    for (const p of this.participants) p.applyUndoEntries(result.entries);
    return result.entries;
  }

  /** Redo the next entry (or transaction group). Returns the redone entries
   *  (empty array when there was nothing to redo). */
  redo(): HistoryEntry[] {
    const result = this.engine.historyStore.redo();
    if (!("entries" in result)) return [];
    for (const p of this.participants) p.applyRedoEntries(result.entries);
    return result.entries;
  }
}
