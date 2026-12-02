/**
 * Canvas-2D Board Domain Foundation — Board Model
 * ==================================================
 *
 * Factories, lookup, and clone helpers for the headless board state.
 * Mirrors the source component's item lifecycle (addItem / removeItem /
 * getSelectedItems) reduced to pure state functions, following the same
 * conventions as the docking environment's model:
 *   - Ids are counter-issued ("sh{n}") and never renumbered on removal.
 *   - The counter is part of the state (normalization keeps it past any
 *     "sh{n}" id found in items).
 *   - Factories create values; only operations mutate state.
 *
 * JS reference: ui-components-clone/src/lib/components/board/board.ts
 * (addItem, removeItem, getSelectedItems).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  DEFAULT_BOARD_SETTINGS,
  DEFAULT_SHAPE_COLOR,
  type BoardState,
  type ShapeItem,
  type ShapeType,
} from "./types";

/** Optional per-item min/max bounds accepted by createShape (source addItem). */
export interface ShapeBounds {
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
}

/** A fresh empty board: no items, identity view, default settings, nextId 0. */
export function createBoardState(): BoardState {
  return {
    items: [],
    selectedIds: [],
    view: { panX: 0, panY: 0, zoom: 1 },
    settings: { ...DEFAULT_BOARD_SETTINGS },
    nextId: 0,
  };
}

/**
 * Issue the next shape id. Bumps and returns `sh{n}`; the counter is part of
 * state and never reset (normalization only ever bumps it further).
 */
export function nextShapeId(state: BoardState): string {
  state.nextId += 1;
  return `sh${state.nextId}`;
}

/**
 * Build a new ShapeItem, issuing its id from the state counter
 * (source addItem: pivot 0.5/0.5, min/max defaulting to 0 = no limit).
 * The item is NOT added to the state — commit it via the AddShape operation.
 */
export function createShape(
  state: BoardState,
  type: ShapeType,
  x: number,
  y: number,
  width: number,
  height: number,
  rotation = 0,
  color = DEFAULT_SHAPE_COLOR,
  bounds?: ShapeBounds,
): ShapeItem {
  return {
    id: nextShapeId(state),
    type,
    x,
    y,
    width,
    height,
    rotation,
    color,
    pivotX: 0.5,
    pivotY: 0.5,
    minWidth: bounds?.minWidth ?? 0,
    minHeight: bounds?.minHeight ?? 0,
    maxWidth: bounds?.maxWidth ?? 0,
    maxHeight: bounds?.maxHeight ?? 0,
  };
}

/** Deep clone the whole board state (for candidate snapshots / undo). */
export function cloneBoardState(state: BoardState): BoardState {
  return structuredClone(state);
}

/** Find a shape by id. Returns null if not present. */
export function findShape(state: BoardState, id: string): ShapeItem | null {
  return state.items.find((item) => item.id === id) ?? null;
}

/** The currently selected shapes, in items (z-)order. */
export function selectedShapes(state: BoardState): ShapeItem[] {
  const selected = new Set(state.selectedIds);
  return state.items.filter((item) => selected.has(item.id));
}
