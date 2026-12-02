/**
 * Table-Grid Domain Foundation — Operations & Outcomes
 * ==========================================================
 * Value-type structural operations for the table state, mirroring the
 * color `applyColorOperation` pipeline:
 *
 *   SetCell      {rowId, colIndex, value} — set one cell's text (rapid
 *                     typing coalescing is an ENGINE-layer concern — the
 *                     foundation applies each SetCell atomically)
 *   AddRow       {row, afterId}   — insert a row after `afterId`
 *                                   (null = append at the end)
 *   RemoveRow    {id}             — delete a row (its merges + colors drop)
 *   AddColumn    {column, at}     — insert a column at index `at`
 *                                   (null = append at the end); every
 *                                   row gains an empty cell at that index;
 *                                   merges + cell colors SHIFT RIGHT at/after `at`
 *   RemoveColumn {colIndex}       — delete a column; every row loses the
 *                                   cell at that index (the last column
 *                                   may be removed — a header-less table
 *                                   is well-formed); merges spanning the
 *                                   column narrow/shift, colors shift left
 *   RenameColumn {colIndex, label}    — set the header label
 *   ResizeColumn {colIndex, width}    — set the column width (px; the
 *                                   normalization pass clamps it >= 40)
 *   RenameRow    {id, label}      — set the row's label
 *   MergeCells   {rowId, colIndex, rowSpan, colSpan} — merge the rectangle
 *                                   into one cell (subsumed inner merges
 *                                   fold in; overlap with a SURVIVING
 *                                   merge is an error)
 *   UnmergeCells {rowId, colIndex} — unmerge the merged region whose
 *                                   ORIGIN is this cell
 *   SetCellColor {cells, color}   — tint the addressed cells ("#rrggbb")
 *                                   or clear them (color = null); one op
 *                                   per palette action (one undo step)
 *
 * Each operation:
 *   1. clones the state (candidate),
 *   2. mutates the candidate,
 *   3. normalizes (shared pass — also length-aligns cells to columns),
 *   4. validates (steady-state gate),
 *   5. on success commits + returns a TableOutcome with UndoData.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { cloneTableState, findTableRow, findMergeAt } from "./model";
import { normalizeTable } from "./normalization";
import { validateTable } from "./validation";
import type { TableError } from "./error";
import type { TableColumn, TableRow, TableMerge, TableState } from "./types";
import { MAX_TABLE_COLUMNS, MAX_TABLE_MERGES, MAX_TABLE_ROWS, tableCellColorKey } from "./types";
import { normalizeHexColor } from "../color/types";

// ─── Operation union ─────────────────────────────────────────────────────────

export interface TableOperationSetCell {
  type: "SetCell";
  rowId: string;
  colIndex: number;
  value: string;
}
export interface TableOperationAddRow {
  type: "AddRow";
  row: TableRow;
  /** Insert AFTER this row id; null = append at the end. */
  afterId: string | null;
}
export interface TableOperationRemoveRow {
  type: "RemoveRow";
  id: string;
}
export interface TableOperationAddColumn {
  type: "AddColumn";
  column: TableColumn;
  /** Insert at this index (0..columns.length); null = append at the end. */
  at: number | null;
}
export interface TableOperationRemoveColumn {
  type: "RemoveColumn";
  colIndex: number;
}
export interface TableOperationRenameColumn {
  type: "RenameColumn";
  colIndex: number;
  label: string;
}
export interface TableOperationResizeColumn {
  type: "ResizeColumn";
  colIndex: number;
  /** Column width in px (normalization clamps to >= 40). */
  width: number;
}
export interface TableOperationRenameRow {
  type: "RenameRow";
  id: string;
  label: string;
}
export interface TableOperationMergeCells {
  type: "MergeCells";
  /** The ORIGIN (top-left) cell of the region. */
  rowId: string;
  colIndex: number;
  /** Region size (>= 1 each; 1×1 is rejected as a no-op merge). */
  rowSpan: number;
  colSpan: number;
}
export interface TableOperationUnmergeCells {
  type: "UnmergeCells";
  /** The ORIGIN cell of the merged region to dissolve. */
  rowId: string;
  colIndex: number;
}
export interface TableOperationSetCellColor {
  type: "SetCellColor";
  /** The cells to tint/clear (each must exist). */
  cells: Array<{ rowId: string; colIndex: number }>;
  /** "#rrggbb" to tint; null to clear the tint. */
  color: string | null;
}

export type TableOperation =
  | TableOperationSetCell
  | TableOperationAddRow
  | TableOperationRemoveRow
  | TableOperationAddColumn
  | TableOperationRemoveColumn
  | TableOperationRenameColumn
  | TableOperationResizeColumn
  | TableOperationRenameRow
  | TableOperationMergeCells
  | TableOperationUnmergeCells
  | TableOperationSetCellColor;

// ─── Outcome ─────────────────────────────────────────────────────────────────

/** Inverse payload. `previousState` is a deep clone taken before apply. */
export interface TableUndoData {
  previousState: TableState;
  createdIds: string[];
}

export interface TableOutcome {
  /** Name for history entries, e.g. "table.SetCell". */
  name: string;
  /** Human label for toast/feedback. */
  label: string;
  undo: TableUndoData;
}

/** Commit a candidate state into `target` by replacing every field. */
function commitTable(target: TableState, candidate: TableState): void {
  target.columns = candidate.columns;
  target.rows = candidate.rows;
  target.merges = candidate.merges;
  target.cellColors = candidate.cellColors;
  target.nextId = candidate.nextId;
}

/** Coerce a raw id: non-empty trimmed string of at most 64 chars. */
function validId(id: string): string | null {
  const v = String(id ?? "").trim();
  return v.length > 0 && v.length <= 64 ? v : null;
}

/** Is `colIndex` a valid column index for the current column count? */
function validColumnIndex(colIndex: number, columnCount: number): boolean {
  return Number.isInteger(colIndex) && colIndex >= 0 && colIndex < columnCount;
}

/**
 * Apply an operation to `state` in place.
 * On success returns a TableOutcome with UndoData; on failure returns a
 * TableError and leaves `state` untouched.
 */
export function applyTableOperation(
  state: TableState,
  op: TableOperation,
): { ok: true; outcome: TableOutcome } | { ok: false; error: TableError } {
  // Snapshot BEFORE mutation (for undo). Independent of `state`.
  const previousState = cloneTableState(state);

  // Operate on a candidate clone so failures leave the original untouched.
  const candidate = cloneTableState(state);

  const created: string[] = [];
  let name = "";
  let label = "";
  let error: TableError | null = null;

  switch (op.type) {
    case "SetCell": {
      const row = findTableRow(candidate, op.rowId);
      if (!row) {
        error = { kind: "RowNotFound", id: op.rowId };
        break;
      }
      if (!validColumnIndex(op.colIndex, candidate.columns.length)) {
        error = { kind: "ColumnIndexOutOfRange", index: op.colIndex };
        break;
      }
      // cells may be shorter than columns pre-normalization — pad first so
      // the addressed cell always exists
      while (row.cells.length < candidate.columns.length) row.cells.push("");
      row.cells[op.colIndex] = String(op.value ?? "");
      name = "table.SetCell";
      label = "edit cell";
      break;
    }
    case "AddRow": {
      const id = validId(op.row.id);
      if (id == null) {
        error = { kind: "InvalidState", message: "row id must be 1–64 chars" };
        break;
      }
      if (candidate.rows.some((r) => r.id === id)) {
        error = { kind: "DuplicateId", id };
        break;
      }
      if (candidate.rows.length >= MAX_TABLE_ROWS) {
        error = { kind: "LimitReached", what: "rows" };
        break;
      }
      const row: TableRow = { ...structuredClone(op.row), id };
      if (op.afterId == null) {
        candidate.rows.push(row);
      } else {
        const afterIndex = candidate.rows.findIndex((r) => r.id === op.afterId);
        if (afterIndex < 0) {
          error = { kind: "RowNotFound", id: op.afterId };
          break;
        }
        candidate.rows.splice(afterIndex + 1, 0, row);
      }
      created.push(id);
      name = "table.AddRow";
      label = "add row";
      break;
    }
    case "RemoveRow": {
      const before = candidate.rows.length;
      candidate.rows = candidate.rows.filter((r) => r.id !== op.id);
      if (candidate.rows.length === before) {
        error = { kind: "RowNotFound", id: op.id };
      } else {
        // the row's merged regions + cell colors drop with it (other rows'
        // merges reference ROW IDS, so no shifting is needed)
        candidate.merges = candidate.merges.filter((m) => m.rowId !== op.id);
        for (const key of Object.keys(candidate.cellColors)) {
          if (key.startsWith(`${op.id}|`)) delete candidate.cellColors[key];
        }
        name = "table.RemoveRow";
        label = "remove row";
      }
      break;
    }
    case "AddColumn": {
      const id = validId(op.column.id);
      if (id == null) {
        error = { kind: "InvalidState", message: "column id must be 1–64 chars" };
        break;
      }
      if (candidate.columns.some((c) => c.id === id)) {
        error = { kind: "DuplicateId", id };
        break;
      }
      if (candidate.columns.length >= MAX_TABLE_COLUMNS) {
        error = { kind: "LimitReached", what: "columns" };
        break;
      }
      const column: TableColumn = { ...structuredClone(op.column), id };
      let at = candidate.columns.length;
      if (op.at != null) {
        if (!Number.isInteger(op.at) || op.at < 0 || op.at > candidate.columns.length) {
          error = { kind: "ColumnIndexOutOfRange", index: op.at };
          break;
        }
        at = op.at;
      }
      candidate.columns.splice(at, 0, column);
      for (const row of candidate.rows) {
        // rows gain an empty cell at that index (pad shorter rows first)
        while (row.cells.length < at) row.cells.push("");
        row.cells.splice(at, 0, "");
      }
      // merges at/after the insert shift right; regions spanning the insert
      // point widen by one column (the grid gained a column inside them)
      for (const merge of candidate.merges) {
        if (merge.colIndex >= at) merge.colIndex += 1;
        else if (merge.colIndex + merge.colSpan > at) merge.colSpan += 1;
      }
      // cell colors at/after the insert shift right (keyed by column INDEX)
      const shiftedColors: Record<string, string> = {};
      for (const [key, value] of Object.entries(candidate.cellColors)) {
        const sep = key.lastIndexOf("|");
        const colIndex = Number(key.slice(sep + 1));
        const rowId = key.slice(0, sep);
        const nextIndex = colIndex >= at ? colIndex + 1 : colIndex;
        shiftedColors[tableCellColorKey(rowId, nextIndex)] = value;
      }
      candidate.cellColors = shiftedColors;
      created.push(id);
      name = "table.AddColumn";
      label = "add column";
      break;
    }
    case "RemoveColumn": {
      if (!validColumnIndex(op.colIndex, candidate.columns.length)) {
        error = { kind: "ColumnIndexOutOfRange", index: op.colIndex };
        break;
      }
      candidate.columns.splice(op.colIndex, 1);
      for (const row of candidate.rows) {
        if (op.colIndex < row.cells.length) row.cells.splice(op.colIndex, 1);
      }
      // merges: origins after the removed column shift left; regions
      // SPANNING the removed column narrow by one (dropping to colSpan 0 is
      // impossible — spans are >= 1 and only one column leaves the region)
      const keptMerges: TableMerge[] = [];
      for (const merge of candidate.merges) {
        if (merge.colIndex === op.colIndex) continue; // origin column gone
        if (merge.colIndex > op.colIndex) merge.colIndex -= 1;
        else if (merge.colIndex + merge.colSpan > op.colIndex) merge.colSpan -= 1;
        keptMerges.push(merge);
      }
      candidate.merges = keptMerges;
      // cell colors: the removed column's entries drop, later ones shift left
      const shiftedColors: Record<string, string> = {};
      for (const [key, value] of Object.entries(candidate.cellColors)) {
        const sep = key.lastIndexOf("|");
        const colIndex = Number(key.slice(sep + 1));
        const rowId = key.slice(0, sep);
        if (colIndex === op.colIndex) continue;
        const nextIndex = colIndex > op.colIndex ? colIndex - 1 : colIndex;
        shiftedColors[tableCellColorKey(rowId, nextIndex)] = value;
      }
      candidate.cellColors = shiftedColors;
      name = "table.RemoveColumn";
      label = "remove column";
      break;
    }
    case "RenameColumn": {
      if (!validColumnIndex(op.colIndex, candidate.columns.length)) {
        error = { kind: "ColumnIndexOutOfRange", index: op.colIndex };
        break;
      }
      candidate.columns[op.colIndex].label = String(op.label ?? "");
      name = "table.RenameColumn";
      label = "rename column";
      break;
    }
    case "ResizeColumn": {
      if (!validColumnIndex(op.colIndex, candidate.columns.length)) {
        error = { kind: "ColumnIndexOutOfRange", index: op.colIndex };
        break;
      }
      if (!Number.isFinite(op.width)) {
        error = { kind: "InvalidState", message: "column width must be a finite number" };
        break;
      }
      candidate.columns[op.colIndex].width = op.width;
      name = "table.ResizeColumn";
      label = "resize column";
      break;
    }
    case "RenameRow": {
      const row = findTableRow(candidate, op.id);
      if (!row) {
        error = { kind: "RowNotFound", id: op.id };
        break;
      }
      row.label = String(op.label ?? "");
      name = "table.RenameRow";
      label = "rename row";
      break;
    }
    case "MergeCells": {
      const originRowIndex = candidate.rows.findIndex((r) => r.id === op.rowId);
      if (originRowIndex < 0) {
        error = { kind: "RowNotFound", id: op.rowId };
        break;
      }
      if (!validColumnIndex(op.colIndex, candidate.columns.length)) {
        error = { kind: "ColumnIndexOutOfRange", index: op.colIndex };
        break;
      }
      if (
        !Number.isInteger(op.rowSpan) || !Number.isInteger(op.colSpan) ||
        op.rowSpan < 1 || op.colSpan < 1 ||
        op.rowSpan === 1 && op.colSpan === 1
      ) {
        error = { kind: "InvalidState", message: "merge must span at least two cells" };
        break;
      }
      if (originRowIndex + op.rowSpan > candidate.rows.length || op.colIndex + op.colSpan > candidate.columns.length) {
        error = { kind: "InvalidState", message: "merge exceeds the grid bounds" };
        break;
      }
      // the region's cell coordinates (row indexes × column indexes)
      const inRegion = (rowIndex: number, colIndex: number): boolean =>
        rowIndex >= originRowIndex && rowIndex < originRowIndex + op.rowSpan &&
        colIndex >= op.colIndex && colIndex < op.colIndex + op.colSpan;
      // subsume merges fully inside the region; error on PARTIAL overlap
      const kept: typeof candidate.merges = [];
      for (const merge of candidate.merges) {
        const mRow = candidate.rows.findIndex((r) => r.id === merge.rowId);
        if (mRow < 0) continue;
        const inside =
          mRow >= originRowIndex && mRow + merge.rowSpan <= originRowIndex + op.rowSpan &&
          merge.colIndex >= op.colIndex && merge.colIndex + merge.colSpan <= op.colIndex + op.colSpan;
        if (!inside) {
          // any occupied cell outside the region → partial overlap → error
          let overlap = false;
          for (let r = mRow; r < mRow + merge.rowSpan && !overlap; r++) {
            for (let c = merge.colIndex; c < merge.colIndex + merge.colSpan && !overlap; c++) {
              if (inRegion(r, c)) overlap = true;
            }
          }
          if (overlap) {
            error = { kind: "MergeOverlap" };
            break;
          }
          kept.push(merge);
        }
      }
      if (error != null) break;
      if (candidate.merges.length >= MAX_TABLE_MERGES) {
        error = { kind: "LimitReached", what: "merges" };
        break;
      }
      kept.push({ rowId: op.rowId, colIndex: op.colIndex, rowSpan: op.rowSpan, colSpan: op.colSpan });
      candidate.merges = kept;
      name = "table.MergeCells";
      label = `merge ${op.rowSpan}×${op.colSpan} cells`;
      break;
    }
    case "UnmergeCells": {
      const merge = findMergeAt(candidate, op.rowId, op.colIndex);
      if (!merge) {
        error = { kind: "MergeNotFound", rowId: op.rowId, colIndex: op.colIndex };
        break;
      }
      candidate.merges = candidate.merges.filter((m) => m !== merge);
      name = "table.UnmergeCells";
      label = "unmerge cells";
      break;
    }
    case "SetCellColor": {
      const color = op.color == null ? null : normalizeHexColor(String(op.color));
      if (op.color != null && color == null) {
        error = { kind: "InvalidColor", value: op.color };
        break;
      }
      if (!Array.isArray(op.cells) || op.cells.length === 0) {
        error = { kind: "InvalidState", message: "SetCellColor needs at least one cell" };
        break;
      }
      for (const cell of op.cells) {
        if (!findTableRow(candidate, String(cell?.rowId ?? ""))) {
          error = { kind: "RowNotFound", id: String(cell?.rowId ?? "") };
          break;
        }
        if (!validColumnIndex(cell?.colIndex, candidate.columns.length)) {
          error = { kind: "ColumnIndexOutOfRange", index: cell?.colIndex };
          break;
        }
      }
      if (error != null) break;
      for (const cell of op.cells) {
        const key = tableCellColorKey(cell.rowId, cell.colIndex);
        if (color == null) delete candidate.cellColors[key];
        else candidate.cellColors[key] = color;
      }
      name = "table.SetCellColor";
      label = color == null ? "clear cell color" : "set cell color";
      break;
    }
  }

  if (error == null) {
    normalizeTable(candidate);
    error = validateTable(candidate);
  }
  if (error != null) {
    return { ok: false, error };
  }

  commitTable(state, candidate);
  return {
    ok: true,
    outcome: { name, label, undo: { previousState, createdIds: created } },
  };
}
