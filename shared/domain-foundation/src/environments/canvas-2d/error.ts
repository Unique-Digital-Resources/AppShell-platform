/**
 * Canvas-2D Board Domain Foundation — Errors
 * ============================================
 * Board error taxonomy in the docking error.ts style: a closed
 * discriminated union where each variant carries identity data (ids / counts /
 * field names), never raw float payloads that would break equality.
 *
 * Where each variant is produced:
 *   - ShapeNotFound        — validateBoard (dangling selectedIds reference)
 *   - InsufficientSelection — applyBoardOperation (Align < 2 / Distribute < 3
 *                             selected; the source silently returned — we
 *                             surface a typed error the UI can toast)
 *   - DuplicateId          — applyBoardOperation (AddShape/SetItems colliding
 *                             ids) and validateBoard (duplicate item ids)
 *   - InvalidState         — validateBoard (non-finite numbers, pivot range,
 *                            settings range violations)
 *   - InvalidView          — validateBoard (non-finite / out-of-range view)
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type BoardError =
  // reference
  | { kind: "ShapeNotFound"; id: string }
  | { kind: "InsufficientSelection"; required: number; actual: number }
  | { kind: "DuplicateId"; id: string }
  // validation (steady-state)
  | { kind: "InvalidState"; message: string }
  | { kind: "InvalidView"; field: "panX" | "panY" | "zoom" };

export function boardErrorToString(e: BoardError): string {
  switch (e.kind) {
    case "ShapeNotFound": return `shape #${e.id} not found`;
    case "InsufficientSelection": return `selection of ${e.actual} is below the required ${e.required}`;
    case "DuplicateId": return `duplicate shape id #${e.id}`;
    case "InvalidState": return `invalid board state: ${e.message}`;
    case "InvalidView": return `invalid board view: field '${e.field}' is non-finite or out of range`;
  }
}
