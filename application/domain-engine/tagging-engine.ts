/**
 * Application Domain Engine — Tagging
 * =====================================
 * The application wrapper over the domain foundation's TAGGING utility: an
 * undoable TagSpace (tag vocabulary + entity↔tag relation) keyed by the
 * application's OPAQUE entity ids — the graphics app binds it to the 3D
 * scene objects (the outliner's tag chips), but any engine's entities can
 * join. Mirrors the VectorEffectsEngine discipline (docs/02 §5.1):
 * foundation pipeline inside, App Engine history/transactions/events
 * outside, full-snapshot undo keyed by history-entry id.
 *
 * Framework-free: no React, no DOM.
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §4.1 (App Engine), §4.2 (Domain Foundation).
 *
 * Dependency direction: Domain Engine → Domain Foundation + App Engine.
 */

import {
  applyTagOperation,
  cloneTagSpace,
  createTagSpace,
  normalizeTagSpace,
  tagErrorToString,
  validateTagSpace,
  type TagError,
  type TagOperation,
  type TagOutcome,
  type TagSpace,
} from "@shared/domain-foundation";
import { makeHistoryEntry, type AppEngine, type HistoryEntry } from "@shared/app-engine";
import type { UndoParticipant } from "./undo-coordinator";

/** A recorded step carrying full pre/post snapshots. */
interface ExecutedTagStep {
  operation: TagOperation;
  pre: TagSpace;
  post: TagSpace;
}

export class TaggingEngine implements UndoParticipant {
  private stateInner: TagSpace;
  private engine: AppEngine;
  /** Executed steps keyed by history-entry id (interleaving-safe). */
  private executedSteps = new Map<number, ExecutedTagStep>();
  private readonly stateListeners = new Set<() => void>();

  constructor(engine: AppEngine, initial?: TagSpace) {
    this.engine = engine;
    this.stateInner = initial ?? createTagSpace();
  }

  // ---- read models ----

  /** The AUTHORITATIVE tag space. Views render from it. */
  get state(): TagSpace {
    return this.stateInner;
  }

  /** The tag ids of one entity (empty array when none). */
  tagsOf(entity: string): string[] {
    return this.stateInner.byEntity[entity] ?? [];
  }

  // ---- id issuance ----

  nextTagId(): string {
    return `tg${this.stateInner.nextId + 1}`;
  }

  // ---- undoable operations (foundation pipeline) ----

  execute(
    op: TagOperation,
  ): { ok: true; outcome: TagOutcome } | { ok: false; error: TagError } {
    const pre = cloneTagSpace(this.stateInner);
    // applyTagOperation normalizes first; give it a working clone so a
    // failure never touches the authoritative state
    const candidate = cloneTagSpace(this.stateInner);
    const result = applyTagOperation(candidate, op);
    if (!result.ok) {
      if (this.engine.transactionManager.inTransaction()) {
        this.engine.transactionManager.rollback();
      }
      return { ok: false, error: result.error };
    }
    this.stateInner = candidate;

    // NO-OP SUPPRESSION — nothing changed, no history entry
    if (JSON.stringify(pre) === JSON.stringify(this.stateInner)) {
      return { ok: true, outcome: result.outcome };
    }

    const post = cloneTagSpace(this.stateInner);
    const txId = this.engine.transactionManager.activeTransaction();
    const entry = makeHistoryEntry(result.outcome.name, {
      undoable: true,
      transactionId: txId,
      payload: op,
    });
    const { displaced } = this.engine.historyStore.append(entry);
    if (displaced) {
      const prior = this.executedSteps.get(displaced.id);
      this.executedSteps.delete(displaced.id);
      this.executedSteps.set(entry.id, {
        operation: op,
        pre: prior ? prior.pre : pre,
        post,
      });
    } else {
      this.executedSteps.set(entry.id, { operation: op, pre, post });
    }
    this.pruneStaleSteps();

    this.engine.eventBus.publish({ type: result.outcome.name, payload: op });
    this.notifyState();
    return { ok: true, outcome: result.outcome };
  }

  // ---- transient mutations (NO history entries) ----

  mutate(fn: (s: TagSpace) => void): void {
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
        this.stateInner = cloneTagSpace(step.pre);
        break;
      }
    }
    this.notifyState();
  }

  applyRedoEntries(redone: HistoryEntry[]): void {
    for (let i = redone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(redone[i].id);
      if (step) {
        this.stateInner = cloneTagSpace(step.post);
        break;
      }
    }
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
    for (const cb of [...this.stateListeners]) cb();
  }

  // ---- persistence ----

  /** Restore a full tag space (normalizes + validates before adopting). */
  restore(state: TagSpace): TagError | null {
    const candidate = cloneTagSpace(state);
    normalizeTagSpace(candidate);
    const verr = validateTagSpace(candidate);
    if (verr) return verr;
    this.stateInner = candidate;
    this.engine.historyStore.append(makeHistoryEntry("tags.restored", { undoable: false }));
    this.pruneStaleSteps();
    this.notifyState();
    return null;
  }

  errorToString(error: TagError): string {
    return tagErrorToString(error);
  }
}
