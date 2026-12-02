/**
 * Application Domain Engine — Layers
 * =====================================
 * Mirrors the board/timeline domain engines (docs/02 §5.1) for the
 * layer-tree foundation. Wraps the structural layer-tree operations with
 * App Engine history/transactions/events/signals AND owns the
 * APPLICATION-SPECIFIC layer attributes ("visuals") the foundation
 * deliberately does not model: visibility, locking, opacity, blend mode,
 * labels, color tag, and the shape-type/shape-id link into the board.
 *
 * Two operation families:
 *   - STRUCTURAL (foundation): AddNode / RemoveNodes / MoveNode /
 *     GroupNodes / UngroupNodes / SetExpanded / RenameNode — executed
 *     through applyLayerTreeOperation (clone → mutate → normalize →
 *     validate → commit) and recorded as ExecutedLayersSteps.
 *   - VISUALS (app domain): PatchVisual — application attribute edits,
 *     executed through a parallel clone → patch → validate → commit
 *     pipeline over the visuals map.
 *
 * Visual maintenance rides the structural pipeline so state stays coherent:
 * AddNode(layer) seeds a default visual; RemoveNodes prunes the visuals of
 * every removed node (subtree included). Undo/redo restores FULL snapshots
 * (tree state + visuals) keyed by history-entry id — real state restore,
 * not replay.
 *
 * Selection is transient: it mutates the authoritative state through
 * `mutate` with NO history entries (board-engine parity).
 *
 * Framework-free: no React, no DOM.
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §4.1 (App Engine), §4.2 (Domain Foundation); docs/03 §history (state model).
 *
 * Dependency direction: Domain Engine → Domain Foundation + App Engine.
 */

import {
  applyLayerTreeOperation,
  cloneLayerTreeState,
  issueLayerNodeId,
  layerTreeErrorToString,
  normalizeLayerTree,
  validateLayerTree,
  type LayerTreeError,
  type LayerTreeOperation,
  type LayerTreeOutcome,
  type LayerTreeState,
  type ShapeType,
} from "@shared/domain-foundation";
import { makeHistoryEntry, type AppEngine, type EngineRef, type HistoryEntry } from "@shared/app-engine";
import type { UndoParticipant } from "./undo-coordinator";

// ─── App-specific layer attributes (the foundation's deliberate complement) ──

/** Canvas blend modes used by the simple graphics app (template parity). */
export const LAYER_BLEND_MODES = [
  "source-over",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
] as const;
export type LayerBlendMode = (typeof LAYER_BLEND_MODES)[number];

/** Human labels for the blend-mode select. */
export const LAYER_BLEND_LABELS: Record<LayerBlendMode, string> = {
  "source-over": "Normal",
  multiply: "Multiply",
  screen: "Screen",
  overlay: "Overlay",
  darken: "Darken",
  lighten: "Lighten",
};

/**
 * Application layer content: everything the reusable layer-tree foundation
 * deliberately does NOT model. `shapeId` links the layer to its board
 * shape (geometry lives in the board engine; this is the join key).
 */
export interface LayerVisualData {
  /** Board shape id owning this layer's geometry (join key, immutable). */
  shapeId: string;
  /** Which board shape type backs this layer. */
  shapeType: ShapeType;
  visible: boolean;
  locked: boolean;
  /** 0–100 (percent). */
  opacity: number;
  blendMode: LayerBlendMode;
  labels: string[];
  /** Swatch color tag or null. */
  colorTag: string | null;
}

/**
 * Application GROUP content (the template's group tagging mechanism):
 * groups carry no shape, but they DO carry their own compositing attributes
 * — opacity + blend mode (non-isolated cascade: descendants multiply by the
 * group opacity and inherit the group blend unless they define their own) —
 * plus a color tag + labels (the isolation-box accent and the manage boxes).
 */
export interface GroupVisualData {
  colorTag: string | null;
  labels: string[];
  /** 0–100 (percent) — multiplies every descendant layer's alpha. */
  opacity: number;
  /** Composite operation applied to descendants (non-isolated cascade). */
  blendMode: LayerBlendMode;
}

/** Patchable subset of the group visual data. */
export type GroupVisualPatch = Partial<
  Pick<GroupVisualData, "colorTag" | "labels" | "opacity" | "blendMode">
>;

export function defaultGroupVisual(): GroupVisualData {
  return { colorTag: null, labels: [], opacity: 100, blendMode: "source-over" };
}

/** Patchable subset of the visual data (shapeId included — the document
 *  engine re-links shapes on layer creation/import). */
export type LayerVisualPatch = Partial<
  Pick<LayerVisualData, "shapeId" | "shapeType" | "visible" | "locked" | "opacity" | "blendMode" | "labels" | "colorTag">
>;

/** App-domain operation over the visuals map (undoable). */
export interface LayerVisualOperation {
  type: "PatchVisual";
  id: string;
  patch: LayerVisualPatch;
}

/** Options for visual-op execution. */
export interface VisualOpOptions {
  /** Continuous-gesture coalescing token (e.g. one opacity-slider drag).
   *  Consecutive appends with the same token merge into ONE history step
   *  whose pre-state is the value before the gesture. */
  coalesceKey?: string;
}

/** App-domain operation over the GROUP visuals map (undoable). */
export interface GroupVisualOperation {
  type: "PatchGroupVisual";
  id: string;
  patch: GroupVisualPatch;
}

export type LayersOperation = LayerTreeOperation | LayerVisualOperation | GroupVisualOperation;

export type LayersError =
  | { kind: "Tree"; error: LayerTreeError }
  | { kind: "Visual"; message: string };

/** A recorded step carrying full pre/post snapshots (tree + visuals). The
 *  operation is a single op, or the BATCH of visual ops that produced one
 *  coalesced history entry. */
interface ExecutedLayersStep {
  operation: LayersOperation | Array<LayerVisualOperation | GroupVisualOperation>;
  pre: LayersSnapshot;
  post: LayersSnapshot;
}

/** Full engine snapshot: tree + layer visuals + group visuals. */
interface LayersSnapshot {
  state: LayerTreeState;
  visuals: Record<string, LayerVisualData>;
  groupVisuals: Record<string, GroupVisualData>;
}

function cloneVisuals(visuals: Map<string, LayerVisualData>): Record<string, LayerVisualData> {
  return structuredClone(Object.fromEntries(visuals));
}

function visualsFromRecord(record: Record<string, LayerVisualData>): Map<string, LayerVisualData> {
  return new Map(Object.entries(record).map(([k, v]) => [k, structuredClone(v)]));
}

function cloneGroupVisuals(visuals: Map<string, GroupVisualData>): Record<string, GroupVisualData> {
  return structuredClone(Object.fromEntries(visuals));
}

function groupVisualsFromRecord(record: Record<string, GroupVisualData>): Map<string, GroupVisualData> {
  return new Map(Object.entries(record).map(([k, v]) => [k, structuredClone(v)]));
}

export class LayersEngine implements UndoParticipant {
  private stateInner: LayerTreeState;
  private visualsInner: Map<string, LayerVisualData> = new Map();
  private groupVisualsInner: Map<string, GroupVisualData> = new Map();
  private engine: AppEngine;
  /** Executed steps keyed by history-entry id (interleaving-safe). */
  private executedSteps = new Map<number, ExecutedLayersStep>();

  private readonly stateListeners = new Set<() => void>();

  constructor(
    engine: AppEngine,
    initial: LayerTreeState,
    visuals?: Map<string, LayerVisualData>,
    groupVisuals?: Map<string, GroupVisualData>,
  ) {
    this.engine = engine;
    this.stateInner = initial;
    if (visuals) this.visualsInner = visuals;
    if (groupVisuals) this.groupVisualsInner = groupVisuals;
  }

  private snapshot(): LayersSnapshot {
    return {
      state: cloneLayerTreeState(this.stateInner),
      visuals: cloneVisuals(this.visualsInner),
      groupVisuals: cloneGroupVisuals(this.groupVisualsInner),
    };
  }

  private adoptSnapshot(s: LayersSnapshot): void {
    this.stateInner = cloneLayerTreeState(s.state);
    this.visualsInner = visualsFromRecord(s.visuals);
    this.groupVisualsInner = groupVisualsFromRecord(s.groupVisuals);
  }

  // ---- read models ----

  /** The AUTHORITATIVE layer-tree state. Views render from clones. */
  get state(): LayerTreeState {
    return this.stateInner;
  }

  /** The AUTHORITATIVE visuals map (app attributes, keyed by node id). */
  get visuals(): ReadonlyMap<string, LayerVisualData> {
    return this.visualsInner;
  }

  /** The AUTHORITATIVE group-visuals map (color tags / labels of groups). */
  get groupVisuals(): ReadonlyMap<string, GroupVisualData> {
    return this.groupVisualsInner;
  }

  /** Visual data for a node (null for groups / unknown ids). */
  getVisual(id: string): LayerVisualData | null {
    return this.visualsInner.get(id) ?? null;
  }

  /** Visual data for a GROUP node (defaults for unknown ids). */
  getGroupVisual(id: string): GroupVisualData {
    return this.groupVisualsInner.get(id) ?? defaultGroupVisual();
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

  /** Issue the next node id ("ly{n}" / "gr{n}"). */
  nextNodeId(kind: "layer" | "group"): string {
    return issueLayerNodeId(this.stateInner, kind);
  }

  // ---- structural operations (foundation pipeline, undoable) ----

  executeTreeOp(
    op: LayerTreeOperation,
  ): { ok: true; outcome: LayerTreeOutcome } | { ok: false; error: LayersError } {
    const pre = this.snapshot();

    const result = applyLayerTreeOperation(this.stateInner, op);
    if (!result.ok) {
      if (this.engine.transactionManager.inTransaction()) {
        this.engine.transactionManager.rollback();
      }
      return { ok: false, error: { kind: "Tree", error: result.error } };
    }

    // visual maintenance riding the structural pipeline
    if (op.type === "AddNode" && op.node.kind === "layer" && !this.visualsInner.has(op.node.id)) {
      this.visualsInner.set(op.node.id, defaultVisual(op.node.id));
    }
    if (op.type === "RemoveNodes") {
      // prune visuals not represented by any node anymore (subtree removals)
      const live = new Set(this.stateInner.nodes.map((n) => n.id));
      for (const id of [...this.visualsInner.keys()]) {
        if (!live.has(id)) this.visualsInner.delete(id);
      }
      for (const id of [...this.groupVisualsInner.keys()]) {
        if (!live.has(id)) this.groupVisualsInner.delete(id);
      }
    }

    const post = this.snapshot();

    // NO-OP SUPPRESSION: an operation that changed nothing (e.g. a move onto
    // the same position, an expand with the same value) records no history —
    // undo steps must always rewind a REAL change.
    if (snapshotsEqual(pre, post)) {
      return { ok: true, outcome: result.outcome };
    }

    const txId = this.engine.transactionManager.activeTransaction();
    const entry = makeHistoryEntry(result.outcome.name, {
      undoable: true,
      transactionId: txId,
      payload: op,
    });
    this.engine.historyStore.append(entry);
    this.executedSteps.set(entry.id, { operation: op, pre, post });
    this.pruneStaleSteps();

    this.engine.eventBus.publish({ type: result.outcome.name, payload: op });
    this.engine.signalBus.emit({ type: "layers.changed", payload: op });
    this.notifyState();

    return { ok: true, outcome: result.outcome };
  }

  // ---- visual operations (app pipeline, undoable) ----

  executeVisualOp(
    op: LayerVisualOperation | GroupVisualOperation,
    opts?: VisualOpOptions,
  ): { ok: true; label: string } | { ok: false; error: LayersError } {
    const r = this.executeVisualOps([op], opts);
    if (!r.ok) return r;
    return { ok: true, label: r.label };
  }

  /** Execute a BATCH of visual operations as ONE history entry (one undo
   *  step for e.g. a multi-selection slider gesture). All-or-nothing: any
   *  invalid op rejects the batch before anything is applied. */
  executeVisualOps(
    ops: Array<LayerVisualOperation | GroupVisualOperation>,
    opts?: VisualOpOptions,
  ): { ok: true; label: string } | { ok: false; error: LayersError } {
    if (ops.length === 0) return { ok: true, label: "nothing to update" };
    const pre = this.snapshot();

    // validate the whole batch first (all-or-nothing)
    for (const op of ops) {
      const problem = this.validateVisualOp(op);
      if (problem) return { ok: false, error: { kind: "Visual", message: problem } };
    }
    // then apply
    for (const op of ops) {
      if (op.type === "PatchGroupVisual") {
        const current = this.getGroupVisual(op.id);
        this.groupVisualsInner.set(op.id, { ...current, ...op.patch });
      } else {
        const current = this.visualsInner.get(op.id) ?? defaultVisual(op.id);
        this.visualsInner.set(op.id, { ...current, ...op.patch });
      }
    }

    const post = this.snapshot();

    // NO-OP SUPPRESSION — a patch that changed no value records no history
    // (e.g. re-applying the same opacity), so undo steps stay meaningful.
    if (snapshotsEqual(pre, post)) {
      return { ok: true, label: "no change" };
    }

    const txId = this.engine.transactionManager.activeTransaction();
    const coalesceKey = opts?.coalesceKey != null ? `${opts.coalesceKey}` : undefined;
    const entry = makeHistoryEntry(
      ops.length === 1 && ops[0].type === "PatchGroupVisual" ? "layers.PatchGroupVisual" : "layers.PatchVisual",
      {
        undoable: true,
        transactionId: txId,
        payload: ops.length === 1 ? ops[0] : ops,
        coalesceKey,
      },
    );
    const { displaced } = this.engine.historyStore.append(entry);
    if (displaced) {
      // coalesced onto the gesture's previous entry — keep the ORIGINAL
      // pre-state (undo rewinds to before the whole gesture)
      const prior = this.executedSteps.get(displaced.id);
      this.executedSteps.delete(displaced.id);
      this.executedSteps.set(entry.id, {
        operation: ops.length === 1 ? ops[0] : ops,
        pre: prior ? prior.pre : pre,
        post,
      });
    } else {
      this.executedSteps.set(entry.id, {
        operation: ops.length === 1 ? ops[0] : ops,
        pre,
        post,
      });
    }
    this.pruneStaleSteps();

    this.engine.eventBus.publish({ type: "layers.PatchVisual", payload: ops.length === 1 ? ops[0] : ops });
    this.engine.signalBus.emit({ type: "layers.changed", payload: ops.length === 1 ? ops[0] : ops });
    this.notifyState();

    const touched = new Set(ops.map((op) => op.id));
    return { ok: true, label: `update ${[...touched].join(", ")}` };
  }

  /** Validate one visual op against the current state (used by the batch). */
  private validateVisualOp(op: LayerVisualOperation | GroupVisualOperation): string | null {
    const node = this.stateInner.nodes.find((n) => n.id === op.id);
    if (!node) return `no layer "${op.id}"`;
    if (op.type === "PatchGroupVisual") {
      if (node.kind !== "group") return `no group "${op.id}"`;
      const next: GroupVisualData = { ...this.getGroupVisual(op.id), ...op.patch };
      return validateGroupVisual(next);
    }
    if (node.kind !== "layer") return `no layer "${op.id}"`;
    const current = this.visualsInner.get(op.id) ?? defaultVisual(op.id);
    const next: LayerVisualData = { ...current, ...op.patch };
    return validateVisual(next);
  }

  /** Direct visual setter used by document import / layer creation flows
   *  (transaction-scoped history entries keep it undoable). */
  setVisual(id: string, visual: LayerVisualData): { ok: true } | { ok: false; error: LayersError } {
    return this.executeVisualOp({ type: "PatchVisual", id, patch: visualToPatch(visual) });
  }

  /** Drop a visual entry without history (document restore bookkeeping). */
  dropVisual(id: string): void {
    this.visualsInner.delete(id);
  }

  // ---- transient mutations (NO history entries) ----

  /** Mutate transient fields (selectedIds / activeId). Notifies listeners. */
  mutate(fn: (s: LayerTreeState) => void): void {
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
    this.engine.signalBus.emit({ type: "layers.changed", payload: { action: "undo" } });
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
    this.engine.signalBus.emit({ type: "layers.changed", payload: { action: "redo" } });
    this.notifyState();
  }

  canUndo(): boolean {
    return this.engine.historyStore.canUndo();
  }
  canRedo(): boolean {
    return this.engine.historyStore.canRedo();
  }

  // ---- subscriptions ----

  /** Any change (tree op / visual op / undo / redo / restore / mutate). */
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

  /** Restore tree + visuals (validates both before adopting; never repairs
   *  beyond the foundation's own normalization). */
  restore(
    state: LayerTreeState,
    visuals: Map<string, LayerVisualData>,
    groupVisuals?: Map<string, GroupVisualData>,
  ): LayersError | null {
    const candidateState = cloneLayerTreeState(state);
    normalizeLayerTree(candidateState);
    const treeError = validateLayerTree(candidateState);
    if (treeError) return { kind: "Tree", error: treeError };
    const candidateVisuals = visualsFromRecord(cloneVisuals(visuals));
    for (const [id, visual] of candidateVisuals) {
      if (!candidateState.nodes.some((n) => n.id === id)) {
        return { kind: "Visual", message: `visual for unknown node "${id}"` };
      }
      const problem = validateVisual(visual);
      if (problem) return { kind: "Visual", message: problem };
    }
    const candidateGroupVisuals = groupVisuals
      ? groupVisualsFromRecord(cloneGroupVisuals(groupVisuals))
      : new Map<string, GroupVisualData>();
    for (const [id, visual] of candidateGroupVisuals) {
      const node = candidateState.nodes.find((n) => n.id === id);
      if (!node || node.kind !== "group") {
        return { kind: "Visual", message: `group visual for unknown group "${id}"` };
      }
      const problem = validateGroupVisual(visual);
      if (problem) return { kind: "Visual", message: problem };
    }
    this.stateInner = candidateState;
    this.visualsInner = candidateVisuals;
    this.groupVisualsInner = candidateGroupVisuals;
    this.engine.historyStore.append(
      makeHistoryEntry("layers.restored", { undoable: false }),
    );
    this.pruneStaleSteps();
    this.engine.eventBus.publish({ type: "layers.restored", payload: null });
    this.engine.signalBus.emit({ type: "layers.changed", payload: { action: "restore" } });
    this.notifyState();
    return null;
  }

  markSaved(): void {
    this.engine.configStore.set(
      "__layers_saved_history_position__",
      String(this.engine.historyStore.currentPosition),
    );
  }

  isDirty(): boolean {
    const saved = Number(this.engine.configStore.get("__layers_saved_history_position__") ?? "0");
    return this.engine.historyStore.currentPosition !== saved;
  }

  // ---- high-level helpers (used by commands / document engine) ----

  /** Human-readable error rendering. */
  errorToString(error: LayersError): string {
    return error.kind === "Tree" ? layerTreeErrorToString(error.error) : `layers: ${error.message}`;
  }

  /** Group the current selection (>= 2 siblings required). */
  groupSelection(): { ok: true; groupId: string } | { ok: false; error: string } {
    const sel = this.stateInner.selectedIds;
    if (sel.length < 2) return { ok: false, error: "select ≥ 2 sibling layers to group" };
    const groupId = this.nextNodeId("group");
    const name = `Group ${this.stateInner.nodes.filter((n) => n.kind === "group").length + 1}`;
    const r = this.executeTreeOp({ type: "GroupNodes", ids: [...sel], groupId, name });
    if (!r.ok) return { ok: false, error: this.errorToString(r.error) };
    // select the new group (transient)
    this.mutate((s) => {
      s.selectedIds = [groupId];
      s.activeId = groupId;
    });
    return { ok: true, groupId };
  }

  /** Ungroup every selected group. */
  ungroupSelection(): { ok: true } | { ok: false; error: string } {
    const sel = this.stateInner.selectedIds.filter((id) =>
      this.stateInner.nodes.some((n) => n.id === id && n.kind === "group"),
    );
    if (sel.length === 0) return { ok: false, error: "select a group to ungroup" };
    const r = this.executeTreeOp({ type: "UngroupNodes", ids: sel });
    if (!r.ok) return { ok: false, error: this.errorToString(r.error) };
    this.mutate((s) => {
      s.selectedIds = [];
      s.activeId = null;
    });
    return { ok: true };
  }
}

// ─── helpers ──────────────────────────────────────────────────────────────────

/** Default app visual for a freshly created layer node. */
export function defaultVisual(nodeId: string): LayerVisualData {
  return {
    shapeId: nodeId,
    shapeType: "rect",
    visible: true,
    locked: false,
    opacity: 100,
    blendMode: "source-over",
    labels: [],
    colorTag: null,
  };
}

/** Deterministic deep-equality for engine snapshots (JSON-safe records:
*  tree state + visuals + group visuals — Map insertion order is stable
*  within one execute call). Used for NO-OP suppression. */
function snapshotsEqual(a: LayersSnapshot, b: LayersSnapshot): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function visualToPatch(visual: LayerVisualData): LayerVisualPatch {
  return {
    shapeId: visual.shapeId,
    shapeType: visual.shapeType,
    visible: visual.visible,
    locked: visual.locked,
    opacity: visual.opacity,
    blendMode: visual.blendMode,
    labels: [...visual.labels],
    colorTag: visual.colorTag,
  };
}

function validateGroupVisual(visual: GroupVisualData): string | null {
  if (!Array.isArray(visual.labels) || visual.labels.some((l) => typeof l !== "string")) {
    return "labels must be an array of strings";
  }
  if (visual.labels.length > 12) return "too many labels (max 12)";
  if (visual.colorTag != null && !/^#[0-9a-fA-F]{3,8}$/.test(visual.colorTag)) {
    return `invalid color tag "${visual.colorTag}"`;
  }
  if (!Number.isInteger(visual.opacity) || visual.opacity < 0 || visual.opacity > 100) {
    return "group opacity must be an integer 0–100";
  }
  if (!(LAYER_BLEND_MODES as readonly string[]).includes(visual.blendMode)) {
    return `invalid blend mode "${String(visual.blendMode)}"`;
  }
  return null;
}

function validateVisual(visual: LayerVisualData): string | null {
  if (visual.shapeType !== "rect" && visual.shapeType !== "circle" && visual.shapeType !== "triangle") {
    return `invalid shape type "${String(visual.shapeType)}"`;
  }
  if (!Number.isInteger(visual.opacity) || visual.opacity < 0 || visual.opacity > 100) {
    return "opacity must be an integer 0–100";
  }
  if (!(LAYER_BLEND_MODES as readonly string[]).includes(visual.blendMode)) {
    return `invalid blend mode "${String(visual.blendMode)}"`;
  }
  if (!Array.isArray(visual.labels) || visual.labels.some((l) => typeof l !== "string")) {
    return "labels must be an array of strings";
  }
  if (visual.labels.length > 12) return "too many labels (max 12)";
  if (visual.colorTag != null && !/^#[0-9a-fA-F]{3,8}$/.test(visual.colorTag)) {
    return `invalid color tag "${visual.colorTag}"`;
  }
  return null;
}
