/**
 * Table-Grid Domain Foundation — Error Taxonomy
 * ====================================================
 * Mirrors the other environments' error unions: a discriminated `kind`
 * plus the ids/indices involved, mapped to human messages by
 * `tableErrorToString`.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type TableError =
  | { kind: "DuplicateId"; id: string }
  | { kind: "RowNotFound"; id: string }
  | { kind: "ColumnIndexOutOfRange"; index: number }
  | { kind: "LimitReached"; what: string }
  | { kind: "MergeNotFound"; rowId: string; colIndex: number }
  | { kind: "MergeOverlap" }
  | { kind: "InvalidColor"; value: unknown }
  | { kind: "InvalidState"; message: string };

/** Human-readable rendering. */
export function tableErrorToString(err: TableError): string {
  switch (err.kind) {
    case "DuplicateId":
      return `duplicate id "${err.id}"`;
    case "RowNotFound":
      return `no row "${err.id}"`;
    case "ColumnIndexOutOfRange":
      return `column index ${err.index} out of range`;
    case "LimitReached":
      return `${err.what} limit reached`;
    case "MergeNotFound":
      return `no merged cell at (${err.rowId}, ${err.colIndex})`;
    case "MergeOverlap":
      return "the merge would overlap another merged cell";
    case "InvalidColor":
      return `invalid color "${String(err.value)}"`;
    case "InvalidState":
      return err.message;
  }
}
