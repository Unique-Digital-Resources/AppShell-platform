/**
 * Color Domain Foundation — Error Taxonomy
 * ===========================================
 * Mirrors the other environments' error unions: a discriminated `kind`
 * plus the ids involved, mapped to human messages by `colorErrorToString`.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type ColorError =
  | { kind: "DuplicateId"; id: string }
  | { kind: "PaletteNotFound"; id: string }
  | { kind: "SwatchNotFound"; id: string }
  | { kind: "InvalidColor"; value: string }
  | { kind: "InvalidName"; reason: string }
  | { kind: "InvalidIcon"; value: string }
  | { kind: "PaletteFull"; id: string }
  | { kind: "InvalidState"; message: string };

/** Human-readable rendering. */
export function colorErrorToString(err: ColorError): string {
  switch (err.kind) {
    case "DuplicateId":
      return `duplicate id "${err.id}"`;
    case "PaletteNotFound":
      return `no palette "${err.id}"`;
    case "SwatchNotFound":
      return `no swatch "${err.id}"`;
    case "InvalidColor":
      return `invalid color "${err.value}"`;
    case "InvalidName":
      return `invalid name: ${err.reason}`;
    case "InvalidIcon":
      return `invalid icon id "${err.value}"`;
    case "PaletteFull":
      return `palette "${err.id}" is full`;
    case "InvalidState":
      return err.message;
  }
}
