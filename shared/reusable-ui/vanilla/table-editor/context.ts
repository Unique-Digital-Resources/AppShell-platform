/**
 * Reusable UI (vanilla) — Table Editor Context
 * ================================================
 * The UI Integration Contract for the SPREADSHEET EDITOR — a grid of
 * editable cells with a header row (renameable, resizable columns), row
 * labels, cell editing (keyboard navigation: arrows / Tab / Enter / Escape)
 * and add/remove for rows + columns.
 *
 * Excel-grade capabilities (all OPTIONAL methods — a legacy context that
 * omits them simply disables the matching toolbar affordances):
 *   - RANGE SELECTION is component-local view state (anchor + focus cell,
 *     mouse drag / Shift+click / Shift+arrows / row-column-corner clicks);
 *     the component computes the covered cells and issues ONE write per
 *     action against the range (Delete clears every cell with one
 *     coalesce key; color applies to every covered cell).
 *   - MERGED CELLS come from `getMerges()` (rectangular regions keyed by
 *     their origin cell); `mergeCells` / `unmergeCells` write them through
 *     the domain.
 *   - CELL COLORS come from `getCellColors()` (a "rowId|colIndex" →
 *     "#rrggbb" map); `setCellColor` tints or clears a set of cells.
 *   - FORMULAS are component-evaluated: a cell whose text starts with "="
 *     renders its computed value (=SUM(A1:B3), =A1*2, …); the raw text is
 *     what editing shows and what the domain stores.
 *
 * The component owns the grid DOM, the editing state, keyboard navigation,
 * the range-selection state, the formula evaluation and column resize
 * drags; the app owns the data + the writes (every edit runs through this
 * contract — one coalesced undo step per editing burst).
 *
 * Architecture position: shared/reusable-ui/vanilla/table-editor (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04 §12.
 */

/** One table column (the header cell). */
export interface TableColumnView {
  id: string;
  label: string;
  /** Initial width in CSS px (live during resize drags). */
  width: number;
}

/** One table row: a label + the cells (cell i belongs to column i). */
export interface TableRowView {
  id: string;
  label: string;
  cells: string[];
}

/** One merged region (the origin cell + its span; see the table-grid
 *  foundation's TableMerge). */
export interface TableMergeView {
  rowId: string;
  colIndex: number;
  rowSpan: number;
  colSpan: number;
}

/** The spreadsheet-editor contract. */
export interface TableEditorContext {
  getColumns(): TableColumnView[];
  getRows(): TableRowView[];
  onStateChange(cb: () => void): () => void;
  /** Edit one cell (coalesced per typing burst — one undo step). */
  setCell(rowId: string, colIndex: number, value: string, coalesceKey?: string): void;
  /** Add a row after `afterId` (null = at the end). */
  addRow(afterId: string | null): void;
  removeRow(rowId: string): void;
  /** Add a column at index `at` (null = at the end). */
  addColumn(at: number | null, label: string): void;
  removeColumn(colIndex: number): void;
  /** Rename a column header. */
  renameColumn(colIndex: number, label: string): void;
  /** Resize a column (coalesced per drag — transient visual, one commit). */
  resizeColumn(colIndex: number, width: number, coalesceKey?: string): void;

  // ---- Excel-grade capabilities (optional; absent = disabled) ----

  /** The current merged regions (may be empty). */
  getMerges?(): TableMergeView[];
  /** Merge the rectangle whose origin is (rowId, colIndex). */
  mergeCells?(rowId: string, colIndex: number, rowSpan: number, colSpan: number): void;
  /** Dissolve the merged region whose ORIGIN is (rowId, colIndex). */
  unmergeCells?(rowId: string, colIndex: number): void;
  /** Per-cell highlight colors: "rowId|colIndex" → "#rrggbb". */
  getCellColors?(): Record<string, string>;
  /** Tint (`color`) or clear (null) the given cells — ONE write. */
  setCellColor?(cells: Array<{ rowId: string; colIndex: number }>, color: string | null): void;
}
