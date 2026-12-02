/**
 * Application Domain Engine — Node Graph
 * ========================================
 * Mirrors AppShell `DomainEngine` (docs/02 §5.1) for the NODE-GRAPH
 * environment. Wraps the node-graph domain foundation with App Engine
 * history/transactions/events/signals, exposing `execute`, real undo/redo
 * via an id-keyed ExecutedStep registry, transactions, and `restore` —
 * the same machinery as the animation-track / audio engines.
 *
 * The app's node KINDS (shape / value / math) are defined in the shared
 * node-kinds registry (`node-kinds.ts`); evaluation — what the links DO to
 * the board — is coordinated by the graphics document engine
 * (evaluateGraph). This engine owns the structure + history,
 * framework-free.
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §4.1 (App Engine), §4.2 (Domain Foundation); docs/03 §history (state model).
 *
 * Dependency direction: Domain Engine → Domain Foundation + App Engine.
 */

import {
  applyNodeGraphOperation,
  cloneNodeGraphState,
  nodeGraphErrorToString,
  normalizeNodeGraph,
  validateNodeGraph,
  type GraphNode,
  type NodeGraphError,
  type NodeGraphOperation,
  type NodeGraphOutcome,
  type NodeGraphState,
} from "@shared/domain-foundation";
import { makeHistoryEntry, type AppEngine, type EngineRef, type HistoryEntry } from "@shared/app-engine";
import type { UndoParticipant } from "./undo-coordinator";

// ─── The engine ──────────────────────────────────────────────────────────────

/** A recorded step carrying the full pre-state + post-state for real undo/redo. */
interface ExecutedGraphStep {
  operation: NodeGraphOperation;
  preState: NodeGraphState;
  postState: NodeGraphState;
}

/** Options for execute (coalescing token for continuous gestures). */
export interface GraphOpOptions {
  coalesceKey?: string;
}

/** Deterministic deep-equality (JSON-safe; NO-OP suppression). */
function graphStatesEqual(a: NodeGraphState, b: NodeGraphState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export class NodeGraphEngine implements UndoParticipant {
  private stateInner: NodeGraphState;
  private engine: AppEngine;
  /** Executed steps keyed by history-entry id (interleaving-safe). */
  private executedSteps = new Map<number, ExecutedGraphStep>();
  private readonly stateListeners = new Set<() => void>();

  constructor(engine: AppEngine, initial: NodeGraphState) {
    this.engine = engine;
    this.stateInner = initial;
  }

  // ---- read models ----

  /** The AUTHORITATIVE graph state. Views render from clones. */
  get state(): NodeGraphState {
    return this.stateInner;
  }

  /** All nodes (live reference — treat as read-only). */
  get nodes(): readonly GraphNode[] {
    return this.stateInner.nodes;
  }

  /** All links (live reference — treat as read-only). */
  get links() {
    return this.stateInner.links;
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

  nextGraphNodeId(): string {
    this.stateInner.nextId += 1;
    return `nd${this.stateInner.nextId}`;
  }

  nextGraphLinkId(): string {
    this.stateInner.nextId += 1;
    return `ln${this.stateInner.nextId}`;
  }

  // ---- operations (undoable; model + pipeline from the foundation) ----

  execute(
    op: NodeGraphOperation,
    opts?: GraphOpOptions,
  ): { ok: true; outcome: NodeGraphOutcome } | { ok: false; error: NodeGraphError | { message: string } } {
    const pre = cloneNodeGraphState(this.stateInner);

    const result = applyNodeGraphOperation(this.stateInner, op);
    if (!result.ok) {
      if (this.engine.transactionManager.inTransaction()) {
        this.engine.transactionManager.rollback();
      }
      return { ok: false, error: result.error };
    }

    const post = cloneNodeGraphState(this.stateInner);

    // NO-OP SUPPRESSION — an operation that changed nothing records no history.
    if (graphStatesEqual(pre, post)) {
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
        preState: prior ? prior.preState : pre,
        postState: post,
      });
    } else {
      this.executedSteps.set(entry.id, { operation: op, preState: pre, postState: post });
    }
    this.pruneStaleSteps();

    this.engine.eventBus.publish({ type: result.outcome.name, payload: op });
    this.engine.signalBus.emit({ type: "graph.changed", payload: op });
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
        this.stateInner = cloneNodeGraphState(step.preState);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "graph.changed", payload: { action: "undo" } });
    this.notifyState();
  }

  applyRedoEntries(redone: HistoryEntry[]): void {
    for (let i = redone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(redone[i].id);
      if (step) {
        this.stateInner = cloneNodeGraphState(step.postState);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "graph.changed", payload: { action: "redo" } });
    this.notifyState();
  }

  /** Undo the last history group ONLY when it belongs to a rolled-back
   *  transaction of this engine (rewindLastGroup discipline — a tx that
   *  recorded nothing must not eat an earlier action). */
  rewindLastGroup(txId: number | null): void {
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

  // ---- transactions (composition with other engines) ----

  beginTransaction(): number {
    return this.engine.transactionManager.begin();
  }
  commitTransaction(): number | null {
    return this.engine.transactionManager.commit();
  }
  rollbackTransaction(): number | null {
    const t = this.engine.transactionManager.rollback();
    if (t != null && !this.engine.transactionManager.inTransaction()) this.rewindLastGroup(t);
    return t;
  }
  inTransaction(): boolean {
    return this.engine.transactionManager.inTransaction();
  }

  // ---- transient mutations (NO history entries) ----

  /** Mutate transient fields (view pan/zoom, settings) in place. */
  mutate(fn: (s: NodeGraphState) => void): void {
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

  /** Restore a graph state (validates before adopting; marker entry only).
   *  Adopts a clone — the caller's object is not retained. */
  restore(state: NodeGraphState): { message: string } | null {
    const candidate = cloneNodeGraphState(state);
    normalizeNodeGraph(candidate);
    const err = validateNodeGraph(candidate);
    if (err) return { message: nodeGraphErrorToString(err) };
    this.stateInner = candidate;
    this.engine.historyStore.append(makeHistoryEntry("graph.restored", { undoable: false }));
    this.pruneStaleSteps();
    this.engine.eventBus.publish({ type: "graph.restored", payload: null });
    this.engine.signalBus.emit({ type: "graph.changed", payload: { action: "restore" } });
    this.notifyState();
    return null;
  }

  markSaved(): void {
    this.engine.configStore.set(
      "__graph_saved_history_position__",
      String(this.engine.historyStore.currentPosition),
    );
  }
}
