/**
 * Canvas-2D Board Domain Foundation — Validation (steady-state gate)
 * ====================================================================
 * Mirrors the docking environment's validation: first-error semantics over a
 * deterministic scan (items in z-order, fields in declaration order). Reports
 * the first violated rule as a BoardError, or null when the state is sound.
 *
 * Rules:
 *   1. item ids unique (DuplicateId)
 *   2. all numbers finite — widths/heights MAY be negative or zero, rotation
 *      may be any finite degrees (InvalidState)
 *   3. pivotX/pivotY within [0, 1] (InvalidState)
 *   4. selectedIds ⊆ item ids (ShapeNotFound — a dangling selection
 *      references a shape that does not exist)
 *   5. view finite and zoom within [MIN_ZOOM, MAX_ZOOM] (InvalidView)
 *   6. settings gridSize >= MIN_GRID_SIZE and subGridDivisions >= 1
 *      (InvalidState); nextId finite (InvalidState)
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  MAX_GRADIENT_STOPS,
  MAX_ZOOM,
  MIN_GRADIENT_STOPS,
  MIN_GRID_SIZE,
  MIN_ZOOM,
  type BoardState,
  type ShapeItem,
} from "./types";
import type { BoardError } from "./error";

/** Numeric fields of a shape item in declaration order. */
function itemNumberFields(item: ShapeItem): Array<[string, number]> {
  return [
    ["x", item.x],
    ["y", item.y],
    ["width", item.width],
    ["height", item.height],
    ["rotation", item.rotation],
    ["pivotX", item.pivotX],
    ["pivotY", item.pivotY],
    ["minWidth", item.minWidth],
    ["minHeight", item.minHeight],
    ["maxWidth", item.maxWidth],
    ["maxHeight", item.maxHeight],
  ];
}

/** Validate a board state. Returns the first BoardError or null if valid. */
export function validateBoard(state: BoardState): BoardError | null {
  // 1. unique item ids (array order; first id seen twice is reported)
  const ids = new Set<string>();
  for (const item of state.items) {
    if (ids.has(item.id)) {
      return { kind: "DuplicateId", id: item.id };
    }
    ids.add(item.id);
  }

  // 2 + 3. per-item numeric sanity, fields in declaration order
  for (const item of state.items) {
    for (const [name, value] of itemNumberFields(item)) {
      if (!Number.isFinite(value)) {
        return { kind: "InvalidState", message: `item '${item.id}': ${name} is not a finite number` };
      }
    }
    if (item.pivotX < 0 || item.pivotX > 1) {
      return { kind: "InvalidState", message: `item '${item.id}': pivotX out of range [0, 1]` };
    }
    if (item.pivotY < 0 || item.pivotY > 1) {
      return { kind: "InvalidState", message: `item '${item.id}': pivotY out of range [0, 1]` };
    }
    // gradient fills (post-normalization invariants): null or a sorted
    // list of 2..MAX stops, positions within [0, 1], canonical hex colors
    if (item.gradient != null) {
      const stops = item.gradient;
      if (stops.length < MIN_GRADIENT_STOPS || stops.length > MAX_GRADIENT_STOPS) {
        return {
          kind: "InvalidState",
          message: `item '${item.id}': gradient needs ${MIN_GRADIENT_STOPS}..${MAX_GRADIENT_STOPS} stops (has ${stops.length})`,
        };
      }
      let prev = -1;
      for (const stop of stops) {
        if (!Number.isFinite(stop.position) || stop.position < 0 || stop.position > 1) {
          return { kind: "InvalidState", message: `item '${item.id}': gradient position out of range [0, 1]` };
        }
        if (stop.position < prev) {
          return { kind: "InvalidState", message: `item '${item.id}': gradient stops must be sorted by position` };
        }
        prev = stop.position;
        if (!/^#[0-9a-f]{6}$/.test(stop.color)) {
          return { kind: "InvalidState", message: `item '${item.id}': gradient color must be canonical "#rrggbb"` };
        }
      }
    }
  }

  // 4. selection references existing shapes
  for (const id of state.selectedIds) {
    if (!ids.has(id)) {
      return { kind: "ShapeNotFound", id };
    }
  }

  // 5. view
  if (!Number.isFinite(state.view.panX)) {
    return { kind: "InvalidView", field: "panX" };
  }
  if (!Number.isFinite(state.view.panY)) {
    return { kind: "InvalidView", field: "panY" };
  }
  if (!Number.isFinite(state.view.zoom) || state.view.zoom < MIN_ZOOM || state.view.zoom > MAX_ZOOM) {
    return { kind: "InvalidView", field: "zoom" };
  }

  // 6. settings + counter
  if (!Number.isFinite(state.settings.gridSize) || state.settings.gridSize < MIN_GRID_SIZE) {
    return { kind: "InvalidState", message: `settings: gridSize must be a finite number >= ${MIN_GRID_SIZE}` };
  }
  if (!Number.isFinite(state.settings.subGridDivisions) || state.settings.subGridDivisions < 1) {
    return { kind: "InvalidState", message: "settings: subGridDivisions must be a finite number >= 1" };
  }
  if (!Number.isFinite(state.nextId)) {
    return { kind: "InvalidState", message: "nextId is not a finite number" };
  }

  return null;
}
