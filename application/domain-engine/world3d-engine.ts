/**
 * Application Domain Engine — World 3D
 * =======================================
 * Mirrors the layers/board domain engines (docs/02 §5.1) for the world-3d
 * foundation. Wraps the structural world operations with App Engine
 * history/transactions/events/signals and owns the TRANSIENT facets of the
 * 3D world session: selection and the viewport CAMERA (board-view parity —
 * navigation is never an undo step; the document engine persists it).
 *
 * Operation family (all foundation pipeline, undoable):
 *   AddObject / RemoveObjects / RenameObject / ReparentObjects (unordered —
 *   no positional argument) / SetTransform / SetSize / SetColor / SetVisible
 *   / SetExpanded — executed through applyWorld3dOperation (clone → mutate →
 *   normalize → validate → commit) and recorded as ExecutedWorld3dSteps.
 *
 * Undo/redo restores FULL snapshots keyed by history-entry id (real state
 * restore, not replay). Continuous-gesture coalescing (one token = one
 * history step) serves transform drags.
 *
 * Framework-free: no React, no DOM, no three.js.
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §4.1 (App Engine), §4.2 (Domain Foundation); docs/03 §history (state model).
 *
 * Dependency direction: Domain Engine → Domain Foundation + App Engine.
 */

import {
  applyWorld3dOperation,
  cloneWorld3dState,
  createSceneObject,
  issueSceneObjectId,
  normalizeWorld3d,
  suggestSceneName,
  validateWorld3d,
  world3dErrorToString,
  type SceneObject,
  type SceneObjectKind,
  type World3dError,
  type World3dOperation,
  type World3dOutcome,
  type World3dState,
} from "@shared/domain-foundation";
import { makeHistoryEntry, type AppEngine, type EngineRef, type HistoryEntry } from "@shared/app-engine";
import type { UndoParticipant } from "./undo-coordinator";

/** Options for operation execution. */
export interface World3dOpOptions {
  /** Continuous-gesture coalescing token (one gizmo drag = one undo step). */
  coalesceKey?: string;
}

/** A recorded step carrying full pre/post snapshots. */
interface ExecutedWorld3dStep {
  operation: World3dOperation;
  pre: World3dState;
  post: World3dState;
}

export class World3dEngine implements UndoParticipant {
  private stateInner: World3dState;
  private engine: AppEngine;
  /** Executed steps keyed by history-entry id (interleaving-safe). */
  private executedSteps = new Map<number, ExecutedWorld3dStep>();

  private readonly stateListeners = new Set<() => void>();

  constructor(engine: AppEngine, initial: World3dState) {
    this.engine = engine;
    this.stateInner = initial;
  }

  private snapshot(): World3dState {
    return cloneWorld3dState(this.stateInner);
  }

  private adoptSnapshot(s: World3dState): void {
    this.stateInner = cloneWorld3dState(s);
  }

  // ---- read models ----

  /** The AUTHORITATIVE world-3d state. Views render from it. */
  get state(): World3dState {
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

  // ---- id issuance (bumps the authoritative counter; gaps are fine) ----

  /** Issue the next object id ("so{n}"). */
  nextObjectId(): string {
    return issueSceneObjectId(this.stateInner);
  }

  // ---- undoable operations (foundation pipeline) ----

  execute(
    op: World3dOperation,
    opts?: World3dOpOptions,
  ): { ok: true; outcome: World3dOutcome } | { ok: false; error: World3dError } {
    const pre = this.snapshot();

    const result = applyWorld3dOperation(this.stateInner, op);
    if (!result.ok) {
      if (this.engine.transactionManager.inTransaction()) {
        this.engine.transactionManager.rollback();
      }
      return { ok: false, error: result.error };
    }

    const post = this.snapshot();

    // NO-OP SUPPRESSION — an operation that changed nothing records no
    // history, so undo steps always rewind a REAL change.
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
    this.engine.signalBus.emit({ type: "scene3d.changed", payload: op });
    this.notifyState();

    return { ok: true, outcome: result.outcome };
  }

  // ---- transient mutations (NO history entries) ----

  /** Mutate transient fields (selection / camera). Notifies listeners. */
  mutate(fn: (s: World3dState) => void): void {
    fn(this.stateInner);
    this.notifyState();
  }

  /**
   * Expand/collapse an outliner row WITHOUT an undo step — Blender parity:
   * outliner expansion is VIEW state, not document data, so it must never
   * sit between a user edit and Ctrl+Z (otherwise undoing "past" a collapse
   * silently rewinds unrelated edits — e.g. tags added before it). Still
   * notifies (the outliner re-renders) and still persists (the document
   * engine's world3d subscription queues the save).
   */
  setExpanded(id: string, expanded: boolean): void {
    const object = this.stateInner.objects.find((o) => o.id === id);
    if (!object || object.expanded === expanded) return;
    object.expanded = expanded;
    this.engine.signalBus.emit({ type: "scene3d.changed", payload: { action: "expand" } });
    this.notifyState();
  }

  /** Replace the selection (ids must reference live objects). */
  setSelection(ids: string[], activeId: string | null): void {
    const live = new Set(this.stateInner.objects.map((o) => o.id));
    const next = ids.filter((id) => live.has(id));
    const active = activeId != null && next.includes(activeId) ? activeId : next[0] ?? null;
    this.mutate((s) => {
      s.selectedIds = next;
      s.activeId = active;
    });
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
    this.engine.signalBus.emit({ type: "scene3d.changed", payload: { action: "undo" } });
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
    this.engine.signalBus.emit({ type: "scene3d.changed", payload: { action: "redo" } });
    this.notifyState();
  }

  canUndo(): boolean {
    return this.engine.historyStore.canUndo();
  }
  canRedo(): boolean {
    return this.engine.historyStore.canRedo();
  }

  // ---- subscriptions ----

  /** Any change (operation / undo / redo / restore / mutate). */
  onStateChange(cb: () => void): () => void {
    this.stateListeners.add(cb);
    return () => {
      this.stateListeners.delete(cb);
    };
  }

  private notifyState(): void {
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

  /** Restore a full world state (normalizes + validates before adopting). */
  restore(state: World3dState): World3dError | null {
    const candidate = cloneWorld3dState(state);
    normalizeWorld3d(candidate);
    const verr = validateWorld3d(candidate);
    if (verr) return verr;
    this.stateInner = candidate;
    this.engine.historyStore.append(
      makeHistoryEntry("scene3d.restored", { undoable: false }),
    );
    this.pruneStaleSteps();
    this.engine.eventBus.publish({ type: "scene3d.restored", payload: null });
    this.engine.signalBus.emit({ type: "scene3d.changed", payload: { action: "restore" } });
    this.notifyState();
    return null;
  }

  markSaved(): void {
    this.engine.configStore.set(
      "__world3d_saved_history_position__",
      String(this.engine.historyStore.currentPosition),
    );
  }

  isDirty(): boolean {
    const saved = Number(this.engine.configStore.get("__world3d_saved_history_position__") ?? "0");
    return this.engine.historyStore.currentPosition !== saved;
  }

  // ---- high-level helpers (used by commands / document engine) ----

  /** Human-readable error rendering. */
  errorToString(error: World3dError): string {
    return world3dErrorToString(error);
  }

  /** Build (but do not commit) a fresh object of `kind` with a unique id +
   *  name under `parentId`. */
  draftObject(kind: SceneObjectKind, parentId: string | null): SceneObject {
    const id = this.nextObjectId();
    return createSceneObject(id, kind, suggestSceneName(this.stateInner, kind), parentId);
  }

  /** The current selection as objects (storage order). */
  selectedObjects(): SceneObject[] {
    const sel = new Set(this.stateInner.selectedIds);
    return this.stateInner.objects.filter((o) => sel.has(o.id));
  }
}
