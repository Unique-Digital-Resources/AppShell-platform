/**
 * Application Domain Engine — Object Properties
 * =================================================
 * The app's PER-OBJECT VISUAL/AUTHORING PROPS store (the "[objprops]" layer):
 * application-domain properties that ride ON TOP of the domain-foundation
 * objects without touching their headless models —
 *
 *   - 3D MESH objects: the shading mode (smooth/flat) and the viewport
 *     display mode (wireframe/solid/both);
 *   - 3D CAMERA objects: the fisheye strength (0..1);
 *   - VECTOR shapes: the path construction type (straight polygon vs bezier
 *     corners — the board painter renders the rounded base primitives).
 *
 * Entries are keyed `"{family}:{objectId}"` (`objectPropsKey`) with the family
 * one of "scene3d" | "vector" — the foundation objects' ids are opaque, so
 * the store never validates existence (an entry may outlive its object; the
 * codec only serializes entries whose object still exists, and stale keys
 * are harmless).
 *
 * Operations (one, deliberately): SetProps merges a patch into an entry —
 * `undefined` values in the patch REMOVE keys, and an entry left empty is
 * dropped entirely (the store stays sparse: only non-default values persist).
 * Executed through the App Engine pipeline (clone → mutate → commit) and
 * recorded with FULL pre/post snapshots (real state restore, not replay);
 * continuous edits coalesce (one token = one history step).
 *
 * Framework-free: no React, no DOM.
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §4.1 (App Engine).
 *
 * Dependency direction: Domain Engine → App Engine (a pure app store — no
 * domain-foundation dependency by design).
 */

import { makeHistoryEntry, type AppEngine, type EngineRef, type HistoryEntry } from "@shared/app-engine";
import type { UndoParticipant } from "./undo-coordinator";

// ─── Types ───────────────────────────────────────────────────────────────────

/** The object families the store addresses (3D scene objects vs board shapes). */
export type ObjectPropFamily = "scene3d" | "vector";

/** 3D mesh shading mode (three.js flatShading off/on). */
export type MeshShading = "smooth" | "flat";

/** 3D mesh viewport display mode (solid fill, wireframe only, or both). */
export type MeshDisplay = "wireframe" | "solid" | "both";

/** Vector shape path construction (polygon corners vs bezier-rounded ones). */
export type VectorPathType = "straight" | "bezier";

/** The per-object props this app layers on the foundation objects. All
 *  optional — only overridden values persist (defaults live in
 *  {@link defaultPropsFor}). */
export interface ObjectVisualProps {
  /** 3D meshes: shading mode. */
  shading?: MeshShading;
  /** 3D meshes: viewport display mode. */
  display?: MeshDisplay;
  /** 3D camera: fisheye strength 0..1 (widens the effective FOV when the
   *  viewport renders FROM the camera). */
  fisheye?: number;
  /** Vector shapes: path construction type. */
  pathType?: VectorPathType;
}

/** The whole store state — a sparse map keyed by `"{family}:{objectId}"`. */
export interface ObjectPropsState {
  byObject: Record<string, ObjectVisualProps>;
}

/** The single operation: merge `patch` into `key`'s entry (`undefined` values
 *  remove keys; an empty result drops the entry). */
export interface ObjectPropsOperation {
  type: "SetProps";
  /** The store key (`"{family}:{objectId}"`). */
  key: string;
  /** The patch (undefined = remove the key). */
  patch: ObjectVisualProps;
}

/** Options for operation execution. */
export interface ObjectPropsOpOptions {
  /** Continuous-gesture coalescing token (one input burst = one undo step). */
  coalesceKey?: string;
}

/** A recorded step carrying full pre/post snapshots. */
interface ExecutedObjectPropsStep {
  operation: ObjectPropsOperation;
  pre: ObjectPropsState;
  post: ObjectPropsState;
}

// ─── Key + defaults helpers ──────────────────────────────────────────────────

/** The store key of one object ("{family}:{objectId}"). */
export function objectPropsKey(family: ObjectPropFamily, objectId: string): string {
  return `${family}:${objectId}`;
}

/** Parse a store key back into { family, id } (null when malformed). */
export function parseObjectPropsKey(key: string): { family: ObjectPropFamily; id: string } | null {
  const at = key.indexOf(":");
  if (at <= 0) return null;
  const family = key.slice(0, at);
  if (family !== "scene3d" && family !== "vector") return null;
  return { family, id: key.slice(at + 1) };
}

/**
 * The FRESH defaults for one object kind — what an object with NO entry
 * renders/behaves like. `kind` is the foundation kind/type label ("cube",
 * "camera", "rect", "circle", …); unknown kinds get the empty patch.
 */
export function defaultPropsFor(family: ObjectPropFamily, kind: string): ObjectVisualProps {
  if (family === "scene3d") {
    if (kind === "camera") return { fisheye: 0 };
    if (
      kind === "cube" || kind === "sphere" || kind === "cylinder" ||
      kind === "cone" || kind === "torus" || kind === "plane"
    ) {
      return { shading: "smooth", display: "solid" };
    }
    return {};
  }
  // vector: every shape kind defaults to the straight polygon construction
  return kind === "rect" || kind === "circle" || kind === "triangle"
    ? { pathType: "straight" }
    : {};
}

/**
 * The EFFECTIVE props of one object: the kind defaults merged with the stored
 * overrides (stored values win key-by-key). Callers pass the kind so the
 * defaults match the object's type.
 */
export function getObjectProps(
  state: ObjectPropsState,
  family: ObjectPropFamily,
  objectId: string,
  kind: string,
): ObjectVisualProps {
  return { ...defaultPropsFor(family, kind), ...(state.byObject[objectPropsKey(family, objectId)] ?? {}) };
}

// ─── Engine ──────────────────────────────────────────────────────────────────

/** A plain deep clone of the state (entries are shallow value records). */
function cloneState(state: ObjectPropsState): ObjectPropsState {
  const byObject: Record<string, ObjectVisualProps> = {};
  for (const [key, entry] of Object.entries(state.byObject)) {
    byObject[key] = { ...entry };
  }
  return { byObject };
}

export class ObjectPropsEngine implements UndoParticipant {
  private stateInner: ObjectPropsState;
  private engine: AppEngine;
  /** Executed steps keyed by history-entry id (interleaving-safe). */
  private executedSteps = new Map<number, ExecutedObjectPropsStep>();

  private readonly stateListeners = new Set<() => void>();

  constructor(engine: AppEngine, initial: ObjectPropsState) {
    this.engine = engine;
    this.stateInner = cloneState(initial);
  }

  // ---- read models ----

  /** The AUTHORITATIVE store state. Views render from it. */
  get state(): ObjectPropsState {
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

  // ---- undoable operations (snapshot pipeline) ----

  execute(
    op: ObjectPropsOperation,
    opts?: ObjectPropsOpOptions,
  ): { ok: true } | { ok: false; error: string } {
    if (op.type !== "SetProps") return { ok: false, error: "unknown object-props operation" };
    if (typeof op.key !== "string" || op.key.length === 0) {
      return { ok: false, error: "object-props: missing key" };
    }
    if (op.patch == null || typeof op.patch !== "object") {
      return { ok: false, error: "object-props: missing patch" };
    }

    const pre = cloneState(this.stateInner);

    // merge semantics: undefined removes, defined overwrites; an entry left
    // with ZERO keys drops out of the store (it renders pure defaults)
    const current = this.stateInner.byObject[op.key] ?? {};
    const next: ObjectVisualProps = { ...current };
    let touched = false;
    for (const [k, v] of Object.entries(op.patch)) {
      if (v === undefined) {
        if (k in next) {
          delete (next as Record<string, unknown>)[k];
          touched = true;
        }
      } else {
        (next as Record<string, unknown>)[k] = v;
        touched = true;
      }
    }
    if (touched) {
      if (Object.keys(next).length === 0) delete this.stateInner.byObject[op.key];
      else this.stateInner.byObject[op.key] = next;
    }

    // NO-OP SUPPRESSION — a patch that changed nothing records no history
    if (JSON.stringify(pre) === JSON.stringify(this.stateInner)) {
      return { ok: true };
    }

    const post = cloneState(this.stateInner);
    const txId = this.engine.transactionManager.activeTransaction();
    const entry = makeHistoryEntry("objprops.set", {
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

    this.engine.eventBus.publish({ type: "objprops.set", payload: op });
    this.engine.signalBus.emit({ type: "objprops.changed", payload: op });
    this.notifyState();

    return { ok: true };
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
        this.stateInner = cloneState(step.pre);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "objprops.changed", payload: { action: "undo" } });
    this.notifyState();
  }

  applyRedoEntries(redone: HistoryEntry[]): void {
    for (let i = redone.length - 1; i >= 0; i--) {
      const step = this.executedSteps.get(redone[i].id);
      if (step) {
        this.stateInner = cloneState(step.post);
        break;
      }
    }
    this.engine.signalBus.emit({ type: "objprops.changed", payload: { action: "redo" } });
    this.notifyState();
  }

  canUndo(): boolean {
    return this.engine.historyStore.canUndo();
  }
  canRedo(): boolean {
    return this.engine.historyStore.canRedo();
  }

  // ---- subscriptions ----

  /** Any change (operation / undo / redo / restore). */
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

  /** Replace the whole state (document restore). */
  restore(state: ObjectPropsState): void {
    this.stateInner = cloneState(state);
    this.engine.historyStore.append(makeHistoryEntry("objprops.restored", { undoable: false }));
    this.pruneStaleSteps();
    this.engine.eventBus.publish({ type: "objprops.restored", payload: null });
    this.engine.signalBus.emit({ type: "objprops.changed", payload: { action: "restore" } });
    this.notifyState();
  }

  // ---- high-level helpers ----

  /** The effective props of one object (defaults merged with overrides). */
  effectiveProps(family: ObjectPropFamily, objectId: string, kind: string): ObjectVisualProps {
    return getObjectProps(this.stateInner, family, objectId, kind);
  }
}
