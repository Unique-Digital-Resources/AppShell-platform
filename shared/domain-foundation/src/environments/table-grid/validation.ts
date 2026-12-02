/**
 * Table-Grid Domain Foundation — Validation
 * ================================================
 * Steady-state gate after normalization (mirrors the other environments):
 * unique ids, cell arrays aligned to the column count, indices in range,
 * and a nextId that covers every parsed id number.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { TableState } from "./types";
import { MAX_CELL_TEXT } from "./types";
import type { TableError } from "./error";
import { tableIdCounter } from "./model";

/** Validate a NORMALIZED table state. Returns the first error or null. */
export function validateTable(state: TableState): TableError | null {
  const columnIds = new Set<string>();
  for (const column of state.columns) {
    if (columnIds.has(column.id)) return { kind: "DuplicateId", id: column.id };
    columnIds.add(column.id);
    if (column.label.length > 120) {
      return { kind: "InvalidState", message: `column "${column.id}" label exceeds 120 chars` };
    }
    if (!Number.isFinite(column.width) || column.width < 40) {
      return { kind: "InvalidState", message: `column "${column.id}" width must be >= 40` };
    }
  }

  const rowIds = new Set<string>();
  for (const row of state.rows) {
    if (rowIds.has(row.id)) return { kind: "DuplicateId", id: row.id };
    rowIds.add(row.id);
    if (row.label.length > 120) {
      return { kind: "InvalidState", message: `row "${row.id}" label exceeds 120 chars` };
    }
    if (row.cells.length !== state.columns.length) {
      return {
        kind: "InvalidState",
        message: `row "${row.id}" has ${row.cells.length} cells for ${state.columns.length} columns`,
      };
    }
    for (const cell of row.cells) {
      if (cell.length > MAX_CELL_TEXT) {
        return { kind: "InvalidState", message: `row "${row.id}" has a cell beyond MAX_CELL_TEXT` };
      }
    }
  }

  if (!Number.isFinite(state.nextId) || state.nextId < 0) {
    return { kind: "InvalidState", message: "nextId must be a non-negative integer" };
  }
  let maxId = 0;
  for (const column of state.columns) maxId = Math.max(maxId, tableIdCounter(column.id));
  for (const row of state.rows) maxId = Math.max(maxId, tableIdCounter(row.id));
  if (Math.floor(state.nextId) < maxId) {
    return { kind: "InvalidState", message: `nextId (${state.nextId}) must cover every parsed id (max ${maxId})` };
  }

  // merged regions: origins resolve, spans in bounds, regions disjoint,
  // colors well-formed hex on existing cells (normalization guarantees all
  // of this — the gate catches regressions)
  const rowIndexes = new Map(state.rows.map((r, i) => [r.id, i]));
  const occupied = new Set<string>();
  for (const merge of state.merges) {
    const row = rowIndexes.get(merge.rowId);
    if (row == null) {
      return { kind: "InvalidState", message: `merge references unknown row "${merge.rowId}"` };
    }
    if (
      !Number.isInteger(merge.colIndex) || merge.colIndex < 0 ||
      merge.colIndex >= state.columns.length ||
      row + merge.rowSpan > state.rows.length ||
      merge.colIndex + merge.colSpan > state.columns.length ||
      merge.rowSpan < 1 || merge.colSpan < 1
    ) {
      return { kind: "InvalidState", message: `merge at (${merge.rowId}, ${merge.colIndex}) exceeds the grid bounds` };
    }
    for (let r = row; r < row + merge.rowSpan; r++) {
      for (let c = merge.colIndex; c < merge.colIndex + merge.colSpan; c++) {
        const key = `${r}:${c}`;
        if (occupied.has(key)) {
          return { kind: "InvalidState", message: "overlapping merged regions" };
        }
        occupied.add(key);
      }
    }
  }
  for (const [key, value] of Object.entries(state.cellColors)) {
    if (!/^#[0-9a-f]{6}$/i.test(value)) {
      return { kind: "InvalidState", message: `cell color for "${key}" is not #rrggbb` };
    }
    const sep = key.lastIndexOf("|");
    const rowId = key.slice(0, sep);
    const colIndex = Number(key.slice(sep + 1));
    if (!rowIndexes.has(rowId) || !Number.isInteger(colIndex) || colIndex < 0 || colIndex >= state.columns.length) {
      return { kind: "InvalidState", message: `cell color key "${key}" dangles` };
    }
  }
  return null;
}
