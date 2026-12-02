/**
 * Application Domain Engine — Vector Effects
 * ============================================
 * Mirrors the world-3d / board domain engines (docs/02 §5.1) for the
 * VECTOR-GRAPHICS effects foundation. Wraps the per-shape effect-stack
 * operations with App Engine history/transactions/events/signals and owns
 * the evaluated-outline READ MODEL the board's app painter consumes (the
 * reusable board foundation stays untouched — the effects render through
 * the app-injected itemDrawTemplate).
 *
 * Operation family (all foundation pipeline, undoable):
 *   AddEffect / RemoveEffect / ReorderEffect / SetEffectParams /
 *   SetEffectEnabled / SetEffectExpanded / RemoveShapeEffects / BakeOutline /
 *   ClearBaked — executed through applyVectorFxOperation (clone → mutate →
 *   normalize → validate → commit) and recorded as ExecutedVectorFxSteps.
 *
 * Undo/redo restores FULL snapshots keyed by history-entry id. A params
 * slider drag coalesces (one token = one history step). The engine also
 * maintains an OUTLINE CACHE keyed by (shapeId + state revision) so the
 * painter never re-evaluates polygons per frame.
 *
 * Framework-free: no React, no DOM, no canvas.
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §4.1 (App Engine), §4.2 (Domain Foundation).
 *
 * Dependency direction: Domain Engine → Domain Foundation + App Engine.
 */

import {
  applyVectorFxOperation,
  cloneVectorEffectsState,
  createVectorEffect,
  evaluateVectorShape,
  issueVectorEffectId,
  normalizeVectorEffects,
  validateVectorEffects,
  vectorFxErrorToString,
  type VectorEffect,
  type VectorEffectKind,
  type VectorFxError,
  type VectorFxOperation,
  type VectorFxOutcome,
  type VectorEffectsState,
  type VectorPoly,
} from "@shared/domain-foundation";
import { makeHistoryEntry, type AppEngine, type EngineRef, type HistoryEntry } from "@shared/app-engine";
import type { UndoParticipant } from "./undo-coordinator";

/** Options for operation execution. */
export interface VectorFxOpOptions {
  /** Continuous-gesture coalescing token (one slider drag = one undo step). */
  coalesceKey?: string;
}

/** A recorded step carrying full pre/post snapshots. */
interface ExecutedVectorFxStep {
  operation: VectorFxOperation;
  pre: VectorEffectsState;
  post: VectorEffectsState;
}

export class VectorEffectsEngine implements UndoParticipant {
  private stateInner: VectorEffectsState;
  private engine: AppEngine;
  /** Executed steps keyed by history-entry id (interleaving-safe). */
  private executedSteps = new Map<number, ExecutedVectorFxStep>();

  private readonly stateListeners = new Set<() => void>();

  /** Evaluated-outline cache: shapeId → {rev, polys} (rev = state revision). */
  private outlineCache = new Map<string, { rev: number; polys: VectorPoly[] }>();
  private revision = 0;

  constructor(engine: AppEngine, initial: VectorEffectsState) {
    this.engine = engine;
    this.stateInner = initial;
  }

  private snapshot(): VectorEffectsState {
    return cloneVectorEffectsState(this.stateInner);
  }

  private adoptSnapshot(s: VectorEffectsState): void {
    this.stateInner = cloneVectorEffectsState(s);
  }

  // ---- read models ----

  /** The AUTHORITATIVE vector-effects state. Views render from it. */
  get state(): VectorEffectsState {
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

  /** The effect stack of one shape (empty array when none). */
  effectsOfShape(shapeId: string): VectorEffect[] {
    return this.stateInner.byShape[shapeId] ?? [];
  }

  /** True when the shape has any effect OR a baked outline (the painter
   *  swaps to evaluated outlines when this is true). */
  hasEffects(shapeId: string): boolean {
    return (this.stateInner.byShape[shapeId]?.length ?? 0) > 0 || this.stateInner.baked[shapeId] != null;
  }

  /**
   * The EVALUATED outline polygons of a shape (baked outline when present,
   * else base geometry through the enabled effect stack) — cached per
   * state revision so the render loop never re-evaluates.
   */
  evaluatedOutlines(
    shapeId: string,
    base: { type: "rect" | "circle" | "triangle"; width: number; height: number; rotation: number },
  ): VectorPoly[] {
    const cached = this.outlineCache.get(shapeId);
    if (cached && cached.rev === this.revision) return cached.polys;
    const polys = evaluateVectorShape(
      { type: base.type, width: base.width, height: base.height, rotation: base.rotation },
      this.stateInner,
      shapeId,
    );
    this.outlineCache.set(shapeId, { rev: this.revision, polys });
    return polys;
  }

  // ---- id issuance (bumps the authoritative counter; gaps are fine) ----

  nextEffectId(): string {
    return issueVectorEffectId(this.stateInner);
  }

  /** Build (but do not commit) a fresh effect of `kind`. */
  draftEffect(kind: VectorEffectKind): VectorEffect {
    return createVectorEffect(kind, this.nextEffectId());
  }

  // ---- undoable operations (foundation pipeline) ----

  execute(
    op: VectorFxOperation,
    opts?: VectorFxOpOptions,
  ): { ok: true; outcome: VectorFxOutcome } | { ok: false; error: VectorFxError } {
    const pre = this.snapshot();

    const result = applyVectorFxOperation(this.stateInner, op);
    if (!result.ok) {
      if (this.engine.transactionManager.inTransaction()) {
        this.engine.transactionManager.rollback();
      }
      return { ok: false, error: result.error };
    }

    const post = this.snapshot();

    // NO-OP SUPPRESSION — an operation that changed nothing records no history.
    if (JSON.stringify(pre) === JSON.stringify(post)) {
      return { ok: true, outcome: result.outcome };
    }

    const txId = this.engine.transactionManager.activeTransaction();
    const entry = makeHistoryEntry(result.outcome.name, {
      undoable: true,
      transactionId: txId,
      payload: op,
      coalesceKey: opts?.coalesceKey != null ? `${opts.coalesceKey}` : undefined,
    });
    const { displaced } = this.engine.historyStore.append(entry);
    if (displaced) {
      // coalesced onto the gesture's previous entry — keep the ORIGINAL
      // pre-state (undo rewinds to before the whole gesture)
      const prior = this.executedSteps.get(displaced.id);
      this.executedSteps.delete(displaced.id);
      this.executedSteps.set(entry.id, { operation: op, pre: prior ? prior.pre : pre, post });
    } else {
      this.executedSteps.set(entry.id, { operation: op, pre, post });
    }
    this.pruneStaleSteps();

    this.engine.eventBus.publish({ type: result.outcome.name, payload: op });
    this.engine.signalBus.emit({ type: "vectorfx.changed", payload: op });
    this.notifyState();

    return { ok: true, outcome: result.outcome };
  }

  // ---- transient mutations (NO history entries) ----

  mutate(fn: (s: VectorEffectsState) => void): void {
    fn(this.stateInner);
    this.notifyState();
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
        this.adoptSnapshot(step.pre);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "vectorfx.changed", payload: { action: "undo" } });
    this.notifyState();
  }

  applyRedoEntries(redone: HistoryEntry[]): void {
    for (let i = redone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(redone[i].id);
      if (step) {
        this.adoptSnapshot(step.post);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "vectorfx.changed", payload: { action: "redo" } });
    this.notifyState();
  }

  canUndo(): boolean {
    return this.engine.historyStore.canUndo();
  }
  canRedo(): boolean {
    return this.engine.historyStore.canRedo();
  }

  // ---- subscriptions ----

  onStateChange(cb: () => void): () => void {
    this.stateListeners.add(cb);
    return () => {
      this.stateListeners.delete(cb);
    };
  }

  private notifyState(): void {
    this.revision += 1; // invalidate the outline cache
    for (const cb of [...this.stateListeners]) cb();
  }

  // ---- transactions ----

  beginTransaction(): number {
    return this.transactionManager.begin();
  }
  commitTransaction(): number | null {
    return this.transactionManager.commit();
  }
  rollbackTransaction(): number | null {
    return this.transactionManager.rollback();
  }
  inTransaction(): boolean {
    return this.transactionManager.inTransaction();
  }

  // ---- persistence ----

  /** Restore a full effects state (normalizes + validates before adopting). */
  restore(state: VectorEffectsState): VectorFxError | null {
    const candidate = cloneVectorEffectsState(state);
    normalizeVectorEffects(candidate);
    const verr = validateVectorEffects(candidate);
    if (verr) return verr;
    this.stateInner = candidate;
    this.engine.historyStore.append(
      makeHistoryEntry("vectorfx.restored", { undoable: false }),
    );
    this.pruneStaleSteps();
    this.engine.eventBus.publish({ type: "vectorfx.restored", payload: null });
    this.engine.signalBus.emit({ type: "vectorfx.changed", payload: { action: "restore" } });
    this.notifyState();
    return null;
  }

  markSaved(): void {
    this.engine.configStore.set(
      "__vectorfx_saved_history_position__",
      String(this.engine.historyStore.currentPosition),
    );
  }

  isDirty(): boolean {
    const saved = Number(this.engine.configStore.get("__vectorfx_saved_history_position__") ?? "0");
    return this.engine.historyStore.currentPosition !== saved;
  }

  // ---- helpers ----

  errorToString(error: VectorFxError): string {
    return vectorFxErrorToString(error);
  }
}
