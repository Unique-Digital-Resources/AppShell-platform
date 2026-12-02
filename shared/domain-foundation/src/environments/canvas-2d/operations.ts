/**
 * Canvas-2D Board Domain Foundation — Operations & Outcomes
 * ===========================================================
 *
 * Value-type operations for the board model, following the docking
 * environment's applyOperation pattern exactly:
 *
 *   1. snapshot the previous state (for undo),
 *   2. clone the state into a candidate,
 *   3. mutate the candidate,
 *   4. normalize (shared deterministic pass),
 *   5. validate (steady-state gate),
 *   6. on success commit (swap the candidate's fields into the live state)
 *      and return an Outcome with UndoData; on failure return a BoardError
 *      and leave the original state untouched.
 *
 * Only STRUCTURAL, undoable changes are operations. Selection, view, and
 * settings changes are transient (the engine exposes direct mutates for
 * those) — mirroring the source component, where setGridMode/zoom/selection
 * never emit undoable "change" commits.
 *
 * Tolerance contract (source parity): the source's removeItem silently
 * returns for missing ids and its drag/resize gestures only touch live
 * items, so RemoveShapes / MoveShapes / TransformShapes skip ids that do not
 * resolve and still succeed. Align / Distribute, whose source silently
 * returned on too-small selections, surface a typed InsufficientSelection
 * error here instead.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { alignItems, applyItemBounds, distributeItems, justifyItems } from "./geometry";
import { cloneBoardState, findShape, selectedShapes } from "./model";
import { normalizeBoard } from "./normalization";
import { validateBoard } from "./validation";
import type { BoardError } from "./error";
import type { AlignType, BoardState, DistributeType, JustifyType, ShapeItem } from "./types";

// ─── Operation payloads ──────────────────────────────────────────────────────

/** A single position update (commit after a drag gesture). */
export interface ShapeMove {
  id: string;
  x: number;
  y: number;
}

/** A single full-transform update (commit after a rotate/resize gesture). */
export interface ShapeTransform {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

/** Append a shape at the end of the items array (top of the z-order). */
export interface BoardOperationAddShape {
  type: "AddShape";
  shape: ShapeItem;
}

/** Remove shapes by id; tolerant of missing ids (they are skipped). */
export interface BoardOperationRemoveShapes {
  type: "RemoveShapes";
  ids: string[];
}

/** Move shapes to new centers; tolerant of missing ids (they are skipped). */
export interface BoardOperationMoveShapes {
  type: "MoveShapes";
  moves: ShapeMove[];
}

/**
 * Apply full per-item transforms (center + size + rotation), then run
 * applyItemBounds per item; tolerant of missing ids (they are skipped).
 */
export interface BoardOperationTransformShapes {
  type: "TransformShapes";
  updates: ShapeTransform[];
}

/** Align the current selection (requires >= 2 selected shapes). */
export interface BoardOperationAlign {
  type: "Align";
  alignType: AlignType;
}

/** Distribute the current selection (requires >= 3 selected shapes). */
export interface BoardOperationDistribute {
  type: "Distribute";
  distributeType: DistributeType;
}

/** Justify the current selection as an evenly-spaced row / column
 *  spanning the selection's AABB (requires >= 2 selected shapes). */
export interface BoardOperationJustify {
  type: "Justify";
  justifyType: JustifyType;
}

/**
 * Wholesale import / reset: replaces the item array (and optionally the
 * selection; omitted means empty selection). nextId is re-derived by
 * normalization from the imported ids.
 */
export interface BoardOperationSetItems {
  type: "SetItems";
  items: ShapeItem[];
  selectedIds?: string[];
}

export type BoardOperation =
  | BoardOperationAddShape
  | BoardOperationRemoveShapes
  | BoardOperationMoveShapes
  | BoardOperationTransformShapes
  | BoardOperationAlign
  | BoardOperationDistribute
  | BoardOperationJustify
  | BoardOperationSetItems;

// ─── Outcomes ────────────────────────────────────────────────────────────────

/** Inverse payload. `previousState` is a deep clone taken before apply. */
export interface BoardUndoData {
  previousState: BoardState;
  /** Ids created by this operation (AddShape; empty otherwise). */
  createdIds: string[];
}

export interface BoardOutcome {
  /** Name for history entries, e.g. "board.AddShape". */
  name: string;
  /** Human label for toast/feedback. */
  label: string;
  undo: BoardUndoData;
}

// ─── Per-operation appliers (mutate the candidate in place) ──────────────────

function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function applyRemoveShapes(state: BoardState, ids: string[]): string {
  const remove = new Set(ids);
  const before = state.items.length;
  state.items = state.items.filter((item) => !remove.has(item.id));
  return `remove ${plural(before - state.items.length, "shape")}`;
}

function applyMoveShapes(state: BoardState, moves: ShapeMove[]): string {
  let moved = 0;
  for (const move of moves) {
    const item = findShape(state, move.id);
    if (!item) continue;
    item.x = move.x;
    item.y = move.y;
    moved++;
  }
  return `move ${plural(moved, "shape")}`;
}

function applyTransformShapes(state: BoardState, updates: ShapeTransform[]): string {
  let transformed = 0;
  for (const update of updates) {
    const item = findShape(state, update.id);
    if (!item) continue;
    item.x = update.x;
    item.y = update.y;
    item.width = update.width;
    item.height = update.height;
    item.rotation = update.rotation;
    const bounded = applyItemBounds(item);
    item.x = bounded.x;
    item.y = bounded.y;
    item.width = bounded.width;
    item.height = bounded.height;
    transformed++;
  }
  return `transform ${plural(transformed, "shape")}`;
}

function applyCenters(state: BoardState, centers: Array<{ id: string; x: number; y: number }>): void {
  for (const center of centers) {
    const item = findShape(state, center.id);
    if (!item) continue;
    item.x = center.x;
    item.y = center.y;
  }
}

// ─── Entry point ─────────────────────────────────────────────────────────────

/**
 * Apply an operation to `state`.
 * On success returns a BoardOutcome with UndoData and commits the change;
 * on failure returns a BoardError and leaves `state` untouched (all mutation
 * happened on a candidate clone).
 */
export function applyBoardOperation(
  state: BoardState,
  op: BoardOperation,
): { ok: true; outcome: BoardOutcome } | { ok: false; error: BoardError } {
  // Snapshot BEFORE mutation (for undo). Independent of `state` hereafter.
  const previousState = cloneBoardState(state);
  const created: string[] = [];

  // Operate on a candidate clone so failures leave the original untouched.
  const candidate = cloneBoardState(state);

  let name = "";
  let label = "";
  switch (op.type) {
    case "AddShape": {
      if (findShape(candidate, op.shape.id)) {
        return { ok: false, error: { kind: "DuplicateId", id: op.shape.id } };
      }
      candidate.items.push({ ...op.shape });
      created.push(op.shape.id);
      name = "board.AddShape";
      label = `add ${op.shape.type}`;
      break;
    }
    case "RemoveShapes": {
      name = "board.RemoveShapes";
      label = applyRemoveShapes(candidate, op.ids);
      break;
    }
    case "MoveShapes": {
      name = "board.MoveShapes";
      label = applyMoveShapes(candidate, op.moves);
      break;
    }
    case "TransformShapes": {
      name = "board.TransformShapes";
      label = applyTransformShapes(candidate, op.updates);
      break;
    }
    case "Align": {
      const selected = selectedShapes(candidate);
      if (selected.length < 2) {
        return { ok: false, error: { kind: "InsufficientSelection", required: 2, actual: selected.length } };
      }
      applyCenters(candidate, alignItems(selected, op.alignType));
      name = "board.Align";
      label = `align ${op.alignType}`;
      break;
    }
    case "Distribute": {
      const selected = selectedShapes(candidate);
      if (selected.length < 3) {
        return { ok: false, error: { kind: "InsufficientSelection", required: 3, actual: selected.length } };
      }
      applyCenters(candidate, distributeItems(selected, op.distributeType));
      name = "board.Distribute";
      label = `distribute ${op.distributeType}`;
      break;
    }
    case "Justify": {
      const selected = selectedShapes(candidate);
      if (selected.length < 2) {
        return { ok: false, error: { kind: "InsufficientSelection", required: 2, actual: selected.length } };
      }
      applyCenters(candidate, justifyItems(selected, op.justifyType));
      name = "board.Justify";
      label = `justify ${op.justifyType}`;
      break;
    }
    case "SetItems": {
      const seen = new Set<string>();
      for (const item of op.items) {
        if (seen.has(item.id)) {
          return { ok: false, error: { kind: "DuplicateId", id: item.id } };
        }
        seen.add(item.id);
      }
      candidate.items = op.items.map((item) => ({ ...item }));
      candidate.selectedIds = op.selectedIds ? [...op.selectedIds] : [];
      name = "board.SetItems";
      label = `set ${plural(op.items.length, "item")}`;
      break;
    }
  }

  // normalize then validate (the canonical pipeline)
  normalizeBoard(candidate);
  const verr = validateBoard(candidate);
  if (verr) {
    return { ok: false, error: verr };
  }

  // commit: swap the candidate's fields into the live state
  state.items = candidate.items;
  state.selectedIds = candidate.selectedIds;
  state.view = candidate.view;
  state.settings = candidate.settings;
  state.nextId = candidate.nextId;

  return {
    ok: true,
    outcome: {
      name,
      label,
      undo: { previousState, createdIds: created },
    },
  };
}
