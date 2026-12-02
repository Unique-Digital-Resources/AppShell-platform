/**
 * Table-Grid Domain Foundation — Model Helpers
 * ==================================================
 * Pure constructors / finders / cloners over the table state (mirrors the
 * color environment's model.ts).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { TableColumn, TableRow, TableMerge, TableState } from "./types";

/** Create an empty table state (no columns, no rows, no merges/colors). */
export function createTableState(): TableState {
  return { columns: [], rows: [], merges: [], cellColors: {}, nextId: 0 };
}

/** Deep clone (JSON-safe model). */
export function cloneTableState(state: TableState): TableState {
  return structuredClone(state);
}

/** Find a row by id. */
export function findTableRow(state: TableState, id: string): TableRow | null {
  return state.rows.find((r) => r.id === id) ?? null;
}

/** Find a column by id (columns are ADDRESSED by index in operations;
 *  this lookup is for callers holding a column id, e.g. from JSON). */
export function findTableColumn(state: TableState, id: string): TableColumn | null {
  return state.columns.find((c) => c.id === id) ?? null;
}

/** The merge whose ORIGIN cell is exactly (rowId, colIndex) (null when the
 *  cell is not a merge origin). */
export function findMergeAt(state: TableState, rowId: string, colIndex: number): TableMerge | null {
  return state.merges.find((m) => m.rowId === rowId && m.colIndex === colIndex) ?? null;
}

/** The merge COVERING the cell (rowId, colIndex) — the origin or any of the
 *  covered cells (null when the cell is not part of any merged region). */
export function mergeCovering(
  state: TableState,
  rowId: string,
  colIndex: number,
): { merge: TableMerge; rowIndex: number; rowOffset: number; colOffset: number } | null {
  const rowIndex = state.rows.findIndex((r) => r.id === rowId);
  if (rowIndex < 0) return null;
  for (const merge of state.merges) {
    const originIndex = state.rows.findIndex((r) => r.id === merge.rowId);
    if (originIndex < 0) continue;
    const rowOffset = rowIndex - originIndex;
    const colOffset = colIndex - merge.colIndex;
    if (
      rowOffset >= 0 && rowOffset < merge.rowSpan &&
      colOffset >= 0 && colOffset < merge.colSpan
    ) {
      return { merge, rowIndex: originIndex, rowOffset, colOffset };
    }
  }
  return null;
}

/** Issue the next column id ("tc{n}") — bumps the counter. */
export function nextColumnId(state: TableState): string {
  state.nextId += 1;
  return `tc${state.nextId}`;
}

/** Issue the next row id ("tr{n}") — bumps the counter. */
export function nextRowId(state: TableState): string {
  state.nextId += 1;
  return `tr${state.nextId}`;
}

/** Extract the numeric suffix of "tc3"/"tr12" style ids (0 when absent). */
export function tableIdCounter(id: string): number {
  const m = /^(?:tc|tr)(\d+)$/.exec(id);
  return m ? Number(m[1]) : 0;
}
