/**
 * Table-Grid Domain Foundation — Type Model
 * ==============================================
 * Headless TABLE EDITOR domain (the "table-grid" environment): a grid of
 * editable string cells with a header row (renameable + resizable columns)
 * and labeled rows. The spreadsheet editor component renders over this;
 * the team app instances it twice (team members / team geo locations).
 *
 * Excel-grade cell features live in the state as two optional-compat
 * collections (both default EMPTY and are simply absent in legacy
 * documents — normalization back-fills them):
 *   - MERGES — rectangular regions of cells merged into one visual cell
 *     (the origin cell's content wins; covered cells still hold their own
 *     text, only the rendering spans);
 *   - CELL COLORS — per-cell highlight tints ("#rrggbb"), keyed by
 *     `"rowId|colIndex"`.
 *
 * Follows the domain-foundation conventions (mirrors color / audio):
 * stable counter-issued ids ("tc{n}" columns, "tr{n}" rows), value-type
 * operations through `applyTableOperation` (clone → mutate → normalize →
 * validate), outcomes with inverse data for undo, NO DOM.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

/** One table column (the header cell). */
export interface TableColumn {
  id: string;
  label: string;
  /** Column width in px (>= 40 after normalization). */
  width: number;
}

/** One table row: a label + one cell per column (cells[i] belongs to
 *  columns[i]; normalization keeps them length-aligned). */
export interface TableRow {
  id: string;
  label: string;
  cells: string[];
}

/** One MERGED REGION: the cells in the `rowSpan` × `colSpan` rectangle
 *  whose top-left corner is (rowId, colIndex) render as ONE cell (the
 *  origin's text/color; covered cells keep their own data underneath).
 *  rowSpan/colSpan >= 1 (a 1×1 "merge" is not a merge); regions never
 *  overlap (normalization resolves overlaps first-wins). */
export interface TableMerge {
  rowId: string;
  colIndex: number;
  rowSpan: number;
  colSpan: number;
}

/** The cell-color map key for one cell ("rowId|colIndex"). */
export function tableCellColorKey(rowId: string, colIndex: number): string {
  return `${rowId}|${colIndex}`;
}

/** Parse a cell-color map key back to (rowId, colIndex) (null when the key
 *  is not the "rowId|colIndex" shape). */
export function parseTableCellColorKey(key: string): { rowId: string; colIndex: number } | null {
  const sep = key.lastIndexOf("|");
  if (sep <= 0) return null;
  const rowId = key.slice(0, sep);
  const colIndex = Number(key.slice(sep + 1));
  if (rowId.length === 0 || !Number.isInteger(colIndex) || colIndex < 0) return null;
  return { rowId, colIndex };
}

/** Engine state. */
export interface TableState {
  columns: TableColumn[];
  rows: TableRow[];
  /** Merged regions (see {@link TableMerge}; may be empty). */
  merges: TableMerge[];
  /** Per-cell highlight colors "#rrggbb" keyed by "rowId|colIndex". */
  cellColors: Record<string, string>;
  /** Monotonic id counter, part of state. */
  nextId: number;
}

/** Defensive caps. */
export const MAX_TABLE_COLUMNS = 128;
export const MAX_TABLE_ROWS = 2048;
export const MAX_CELL_TEXT = 4096;
/** Defensive cap on merged regions (a sane spreadsheet never approaches it). */
export const MAX_TABLE_MERGES = 1024;
/** Defensive cap on colored cells. */
export const MAX_TABLE_CELL_COLORS = 8192;
