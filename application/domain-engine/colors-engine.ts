/**
 * Application Domain Engine — Colors (swatches / palettes)
 * ==========================================================
 * Mirrors AppShell `DomainEngine` (docs/02 §5.1) for the COLOR
 * environment. Wraps the color domain foundation with App Engine
 * history/transactions/events/signals — the same machinery as the audio /
 * node-graph engines: `execute`, real undo/redo via an id-keyed
 * ExecutedStep registry, coalescing (continuous gestures), no-op
 * suppression, transactions, and `restore`.
 *
 * The ENGINE owns the palette/swatch structure; everything user-facing is
 * a registered command (colors.*), and the document engine mediates the
 * palette ↔ docking-panel binding (the picker tabs) through
 * ensurePickerBindings + the [colors] document section.
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §4.1 (App Engine), §4.2 (Domain Foundation); docs/03 §history (state model).
 *
 * Dependency direction: Domain Engine → Domain Foundation + App Engine.
 */

import {
  applyColorOperation,
  cloneColorState,
  colorErrorToString,
  normalizeColor,
  validateColor,
  type ColorOperation,
  type ColorOutcome,
  type ColorPalette,
  type ColorState,
} from "@shared/domain-foundation";
import { makeHistoryEntry, type AppEngine, type EngineRef, type HistoryEntry } from "@shared/app-engine";
import type { UndoParticipant } from "./undo-coordinator";

/** A recorded step carrying the full pre-state + post-state for real undo/redo. */
interface ExecutedColorStep {
  operation: ColorOperation;
  preState: ColorState;
  postState: ColorState;
}

/** Options for execute (coalescing token for continuous gestures). */
export interface ColorOpOptions {
  coalesceKey?: string;
  /** Apply + notify WITHOUT recording history — the RECONCILIATION
   * self-heals (ensurePickerBindings) run OUTSIDE user transactions; an
   * append there truncates the redo stack right after an undo. */
  silent?: boolean;
}

/** Deterministic deep-equality (JSON-safe; NO-OP suppression). */
function colorStatesEqual(a: ColorState, b: ColorState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export class ColorsEngine implements UndoParticipant {
  private stateInner: ColorState;
  private engine: AppEngine;
  /** Executed steps keyed by history-entry id (interleaving-safe). */
  private executedSteps = new Map<number, ExecutedColorStep>();
  private readonly stateListeners = new Set<() => void>();

  constructor(engine: AppEngine, initial?: ColorState) {
    this.engine = engine;
    // normalize raises nextId above every parsed cp/sw id (the composition
    // seeds from the document without a counter)
    this.stateInner = initial ? cloneColorState(initial) : { palettes: [], nextId: 0 };
    normalizeColor(this.stateInner);
  }

  // ---- read models ----

  /** The AUTHORITATIVE color state. Views render from clones. */
  get state(): ColorState {
    return this.stateInner;
  }

  /** All palettes (live reference — treat as read-only). */
  get palettes(): readonly ColorPalette[] {
    return this.stateInner.palettes;
  }

  /** The palette bound to a docking panel (null when none). */
  paletteOfPanel(panelId: string): ColorPalette | null {
    return this.stateInner.palettes.find((p) => p.panelId === panelId) ?? null;
  }

  /** The palette by id (null when unknown). */
  paletteOf(id: string): ColorPalette | null {
    return this.stateInner.palettes.find((p) => p.id === id) ?? null;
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

  // ---- id issuance (bumps the authoritative counter) ----

  nextPaletteId(): string {
    this.stateInner.nextId += 1;
    return `cp${this.stateInner.nextId}`;
  }

  nextSwatchId(): string {
    this.stateInner.nextId += 1;
    return `sw${this.stateInner.nextId}`;
  }

  // ---- operations (undoable; model + pipeline from the foundation) ----

  execute(
    op: ColorOperation,
    opts?: ColorOpOptions,
  ): { ok: true; outcome: ColorOutcome } | { ok: false; error: { message: string } } {
    const pre = cloneColorState(this.stateInner);

    const result = applyColorOperation(this.stateInner, op);
    if (!result.ok) {
      return { ok: false, error: { message: colorErrorToString(result.error) } };
    }

    const post = cloneColorState(this.stateInner);

    // NO-OP SUPPRESSION — an operation that changed nothing records no history.
    if (colorStatesEqual(pre, post)) {
      return { ok: true, outcome: result.outcome };
    }

    if (!opts?.silent) {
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
          preState: prior ? prior.preState : pre,
          postState: post,
        });
      } else {
        this.executedSteps.set(entry.id, { operation: op, preState: pre, postState: post });
      }
      this.pruneStaleSteps();
    }

    this.engine.eventBus.publish({ type: result.outcome.name, payload: op });
    this.engine.signalBus.emit({ type: "colors.changed", payload: op });
    this.notifyState();
    return { ok: true, outcome: result.outcome };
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
        this.stateInner = cloneColorState(step.preState);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "colors.changed", payload: { action: "undo" } });
    this.notifyState();
  }

  applyRedoEntries(redone: HistoryEntry[]): void {
    for (let i = redone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(redone[i].id);
      if (step) {
        this.stateInner = cloneColorState(step.postState);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "colors.changed", payload: { action: "redo" } });
    this.notifyState();
  }

  canUndo(): boolean {
    return this.engine.historyStore.canUndo();
  }
  canRedo(): boolean {
    return this.engine.historyStore.canRedo();
  }

  // ---- transient mutations (NO history entries) ----

  /** Mutate in place (the panel-binding self-healing writes through this;
   *  structural changes must go through `execute`). */
  mutate(fn: (s: ColorState) => void): void {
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

  /** Restore a color state (validates before adopting; marker entry only). */
  restore(palettes: readonly ColorPalette[]): { message: string } | null {
    const candidate: ColorState = { palettes: structuredClone([...palettes]), nextId: 0 };
    normalizeColor(candidate);
    const err = validateColor(candidate);
    if (err) return { message: colorErrorToString(err) };
    this.stateInner = candidate;
    this.engine.historyStore.append(makeHistoryEntry("colors.restored", { undoable: false }));
    this.pruneStaleSteps();
    this.engine.eventBus.publish({ type: "colors.restored", payload: null });
    this.engine.signalBus.emit({ type: "colors.changed", payload: { action: "restore" } });
    this.notifyState();
    return null;
  }

  markSaved(): void {
    this.engine.configStore.set(
      "__colors_saved_history_position__",
      String(this.engine.historyStore.currentPosition),
    );
  }
}
