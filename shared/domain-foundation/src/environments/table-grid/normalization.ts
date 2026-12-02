/**
 * Table-Grid Domain Foundation — Normalization
 * ====================================================
 * Deterministic pass (mirrors the other environments): makes any
 * candidate state well-formed without changing meaning.
 *
 *   - column ids coerced (trimmed, 1–64 chars; duplicates drop, first
 *     wins); labels trimmed + capped at 120 (labels may be EMPTY — a
 *     blank header/row label is legitimate table content); widths
 *     clamped to integers >= 40 (MIN column width; non-finite → 40);
 *   - row ids coerced (duplicates drop, first wins); labels trimmed +
 *     capped at 120;
 *   - cell texts coerced to strings and capped at MAX_CELL_TEXT;
 *   - every row's cells length-aligned to the columns (padded with "",
 *     truncated when longer);
 *   - columns capped at MAX_TABLE_COLUMNS, rows at MAX_TABLE_ROWS
 *     (first entries win; alignment uses the surviving column count);
 *   - MERGES sanitized: back-filled to [], origins resolved against the
 *     surviving rows (unknown rowId → drop), spans clamped to the grid
 *     bounds, 1×1 regions dropped, overlaps resolved FIRST-WINS in
 *     (rowIndex, colIndex) order, capped at MAX_TABLE_MERGES;
 *   - CELL COLORS sanitized: back-filled to {}, keys parsed as
 *     "rowId|colIndex" (unparseable/dangling → drop), values coerced to
 *     canonical "#rrggbb" (invalid → drop), capped at
 *     MAX_TABLE_CELL_COLORS;
 *   - nextId raised above every parsed tc/tr id.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { TableColumn, TableRow, TableMerge, TableState } from "./types";
import {
  MAX_CELL_TEXT,
  MAX_TABLE_CELL_COLORS,
  MAX_TABLE_COLUMNS,
  MAX_TABLE_MERGES,
  MAX_TABLE_ROWS,
  parseTableCellColorKey,
} from "./types";
import { tableIdCounter } from "./model";
import { normalizeHexColor } from "../color/types";

/** Coerce a raw id (null when unusable). */
function coerceId(raw: unknown): string | null {
  const id = String(raw ?? "").trim();
  return id.length > 0 && id.length <= 64 ? id : null;
}

/** Coerce a label: trimmed + capped at 120 (may be empty by design). */
function coerceLabel(raw: unknown): string {
  return String(raw ?? "").trim().slice(0, 120);
}

/** Coerce a width: integer clamped to >= 40 (non-finite → 40). */
function coerceWidth(raw: unknown): number {
  return Number.isFinite(raw) ? Math.max(40, Math.round(Number(raw))) : 40;
}

/** Normalize the columns (deduped, capped). */
function normalizeColumns(columns: TableColumn[] | undefined | null): TableColumn[] {
  const seen = new Set<string>();
  const out: TableColumn[] = [];
  for (const column of columns ?? []) {
    const id = coerceId(column?.id);
    if (id == null || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label: coerceLabel(column?.label), width: coerceWidth(column?.width) });
    if (out.length >= MAX_TABLE_COLUMNS) break;
  }
  return out;
}

/** Normalize the rows against the surviving column count. */
function normalizeRows(rows: TableRow[] | undefined | null, columnCount: number): TableRow[] {
  const seen = new Set<string>();
  const out: TableRow[] = [];
  for (const row of rows ?? []) {
    const id = coerceId(row?.id);
    if (id == null || seen.has(id)) continue;
    seen.add(id);
    const cells = (Array.isArray(row?.cells) ? row.cells : [])
      .map((cell) => String(cell ?? "").slice(0, MAX_CELL_TEXT));
    if (cells.length > columnCount) cells.length = columnCount;
    while (cells.length < columnCount) cells.push("");
    out.push({ id, label: coerceLabel(row?.label), cells });
    if (out.length >= MAX_TABLE_ROWS) break;
  }
  return out;
}

/** Normalize the merges against the surviving rows/columns: bounds-clamped,
 *  de-overlapped (first-wins in reading order), capped. */
function normalizeMerges(
  merges: TableMerge[] | undefined | null,
  rows: TableRow[],
  columnCount: number,
): TableMerge[] {
  if (columnCount === 0 || rows.length === 0) return [];
  const rowIndexOf = new Map(rows.map((r, i) => [r.id, i]));
  // coerce + clamp each region, keyed by its origin's grid coordinates
  const candidates: Array<{ row: number; col: number; merge: TableMerge }> = [];
  for (const raw of merges ?? []) {
    const rowId = String(raw?.rowId ?? "").trim();
    const row = rowIndexOf.get(rowId);
    const colIndex = raw?.colIndex;
    if (row == null || !Number.isInteger(colIndex) || colIndex < 0 || colIndex >= columnCount) continue;
    const rowSpan = Math.min(rows.length - row, Math.max(1, Math.floor(Number(raw?.rowSpan ?? 1)) || 1));
    const colSpan = Math.min(columnCount - colIndex, Math.max(1, Math.floor(Number(raw?.colSpan ?? 1)) || 1));
    if (rowSpan < 1 || colSpan < 1 || (rowSpan === 1 && colSpan === 1)) continue;
    candidates.push({ row, col: colIndex, merge: { rowId, colIndex, rowSpan, colSpan } });
  }
  // reading order, then first-wins overlap resolution via an occupancy grid
  candidates.sort((a, b) => a.row - b.row || a.col - b.col);
  const occupied = new Set<string>();
  const out: TableMerge[] = [];
  for (const cand of candidates) {
    if (out.length >= MAX_TABLE_MERGES) break;
    const cells: string[] = [];
    for (let r = cand.row; r < cand.row + cand.merge.rowSpan; r++) {
      for (let c = cand.col; c < cand.col + cand.merge.colSpan; c++) cells.push(`${r}:${c}`);
    }
    if (cells.some((key) => occupied.has(key))) continue;
    for (const key of cells) occupied.add(key);
    out.push(cand.merge);
  }
  return out;
}

/** Normalize the cell-color map: parse keys, drop dangling cells, coerce
 *  values to canonical hex, cap the entry count. */
function normalizeCellColors(
  cellColors: Record<string, string> | undefined | null,
  rows: TableRow[],
  columnCount: number,
): Record<string, string> {
  if (columnCount === 0 || rows.length === 0) return {};
  const rowIds = new Set(rows.map((r) => r.id));
  const out: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(cellColors ?? {})) {
    if (count >= MAX_TABLE_CELL_COLORS) break;
    const parsed = parseTableCellColorKey(String(key ?? ""));
    if (parsed == null || !rowIds.has(parsed.rowId) || parsed.colIndex >= columnCount) continue;
    const color = normalizeHexColor(String(value ?? ""));
    if (color == null) continue;
    out[key] = color;
    count += 1;
  }
  return out;
}

/** In-place normalization (idempotent by construction). */
export function normalizeTable(state: TableState): void {
  state.columns = normalizeColumns(state.columns);
  state.rows = normalizeRows(state.rows, state.columns.length);
  state.merges = normalizeMerges(state.merges, state.rows, state.columns.length);
  state.cellColors = normalizeCellColors(state.cellColors, state.rows, state.columns.length);

  let maxId = Number.isFinite(state.nextId) ? Math.floor(state.nextId) : 0;
  for (const column of state.columns) maxId = Math.max(maxId, tableIdCounter(column.id));
  for (const row of state.rows) maxId = Math.max(maxId, tableIdCounter(row.id));
  state.nextId = Math.max(0, maxId);
}
