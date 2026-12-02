/**
 * App Engine — History
 * =====================
 * `HistoryStore` with position cursor + transaction batching.
 * Mirrors AppShell `app_engine/history/`. Appends truncate the redo tail;
 * transactions undo/redo as a unit.
 *
 * CONTINUOUS-GESTURE COALESCING: an entry may carry a `coalesceKey` (a
 * per-gesture token minted by the driving surface, e.g. one opacity-slider
 * drag). When the new entry lands directly on top of an existing entry with
 * the SAME key (and transaction scope), the old entry is DISPLACED — the
 * gesture records ONE history step whose pre-state is the ORIGINAL pre-state
 * (the executing engine re-keys its step registry accordingly), so a whole
 * slider drag undoes as a single step back to the value before the gesture.
 * Keys are unique per gesture, so separate gestures never merge.
 *
 * Architecture position: shared/app-engine (reusable, headless runtime infrastructure).
 * Spec: docs/02-formal-architecture-specification.md §4.1.
 */

import type { HistoryError } from "./errors";

export interface HistoryEntry {
  id: number;
  name: string;
  undoable: boolean;
  transactionId: number | null;
  /** Optional opaque payload (e.g. the operation that produced this entry). */
  payload?: unknown;
  /** Continuous-gesture coalescing token (see the header comment). Entries
   *  with the same key REPLACE their predecessor instead of stacking, so one
   *  drag = one undo step. */
  coalesceKey?: string;
}

let entryIdCounter = 0;

export function makeHistoryEntry(name: string, opts?: { undoable?: boolean; transactionId?: number | null; payload?: unknown; coalesceKey?: string }): HistoryEntry {
  return {
    id: ++entryIdCounter,
    name,
    undoable: opts?.undoable ?? true,
    transactionId: opts?.transactionId ?? null,
    payload: opts?.payload,
    coalesceKey: opts?.coalesceKey,
  };
}

/** What an append reports back: the displaced entry when coalescing merged
 *  the new entry into an existing top entry (engines re-key their step
 *  registries from it), else null. */
export interface AppendResult {
  displaced: HistoryEntry | null;
}

export interface UndoResult { entries: HistoryEntry[] }
export interface RedoResult { entries: HistoryEntry[] }

export class HistoryStore {
  private entries: HistoryEntry[] = [];
  private position = 0;
  private maxHistory: number;

  constructor(maxHistory = 1000) {
    this.maxHistory = maxHistory;
  }

  append(entry: HistoryEntry): AppendResult {
    // Continuous-gesture coalescing: when the entry carries a coalesce key
    // and the CURRENT TOP entry carries the same key within the same
    // transaction scope, the new entry REPLACES it (one gesture = one step;
    // the engine swaps its step record to keep the original pre-state).
    // Never coalesce across transaction boundaries — a foreign entry may be
    // on top even when keys collide (tokens are unique per gesture anyway).
    if (
      entry.coalesceKey != null &&
      this.position === this.entries.length &&
      this.position > 0
    ) {
      const top = this.entries[this.position - 1];
      if (
        top.coalesceKey === entry.coalesceKey &&
        top.transactionId === entry.transactionId
      ) {
        this.entries[this.position - 1] = entry;
        return { displaced: top };
      }
    }
    // truncate redo tail
    this.entries = this.entries.slice(0, this.position);
    this.entries.push(entry);
    if (this.entries.length > this.maxHistory) {
      const overflow = this.entries.length - this.maxHistory;
      this.entries.splice(0, overflow);
    }
    this.position = this.entries.length;
    return { displaced: null };
  }

  get(id: number): HistoryEntry | null {
    return this.entries.find((e) => e.id === id) ?? null;
  }

  current(): HistoryEntry | null {
    return this.position > 0 ? this.entries[this.position - 1] ?? null : null;
  }

  list(): HistoryEntry[] {
    return [...this.entries];
  }

  active(): HistoryEntry[] {
    return this.entries.slice(0, this.position);
  }

  undo(): UndoResult | HistoryError {
    if (this.position === 0) return { kind: "NothingToUndo" };
    // gather transaction group (if the current entry has a transactionId)
    const txId = this.entries[this.position - 1].transactionId;
    const undone: HistoryEntry[] = [];
    while (this.position > 0) {
      const e = this.entries[this.position - 1];
      if (txId != null && e.transactionId !== txId) break;
      if (txId == null && undone.length >= 1) break;
      this.position -= 1;
      undone.push(e);
    }
    return { entries: undone };
  }

  redo(): RedoResult | HistoryError {
    if (this.position >= this.entries.length) return { kind: "NothingToRedo" };
    const txId = this.entries[this.position].transactionId;
    const redone: HistoryEntry[] = [];
    while (this.position < this.entries.length) {
      const e = this.entries[this.position];
      if (txId != null && e.transactionId !== txId) break;
      if (txId == null && redone.length >= 1) break;
      this.position += 1;
      redone.push(e);
    }
    return { entries: redone };
  }

  replay(): HistoryEntry[] {
    return this.entries.slice(0, this.position);
  }

  get currentPosition(): number {
    return this.position;
  }
  get entryCount(): number {
    return this.entries.length;
  }
  get activeCount(): number {
    return this.position;
  }
  canUndo(): boolean {
    return this.position > 0;
  }
  canRedo(): boolean {
    return this.position < this.entries.length;
  }
  clear(): void {
    this.entries = [];
    this.position = 0;
  }
  removeTransaction(txId: number): void {
    this.entries = this.entries.filter((e) => e.transactionId !== txId);
    if (this.position > this.entries.length) this.position = this.entries.length;
  }
}

/** Transaction manager — depth-counted for compound operations. */
export class TransactionManager {
  private current: number | null = null;
  private depth = 0;
  private counter = 0;

  begin(): number {
    if (this.depth === 0) {
      this.current = ++this.counter;
    }
    this.depth += 1;
    return this.current!; // invariant: current is set when depth transitions 0→1
  }
  commit(): number | null {
    if (this.depth === 0) return null;
    this.depth -= 1;
    if (this.depth === 0) {
      const t = this.current;
      this.current = null;
      return t;
    }
    return this.current;
  }
  rollback(): number | null {
    if (this.depth === 0) return null;
    this.depth -= 1;
    if (this.depth === 0) {
      const t = this.current;
      this.current = null;
      return t;
    }
    return this.current;
  }
  inTransaction(): boolean {
    return this.depth > 0;
  }
  activeTransaction(): number | null {
    return this.current;
  }
}
