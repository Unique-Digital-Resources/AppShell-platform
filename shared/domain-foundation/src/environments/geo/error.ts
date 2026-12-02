/**
 * Geo Domain Foundation — Error Taxonomy
 * ============================================
 * Mirrors the other environments' error unions: a discriminated `kind`
 * plus the ids involved, mapped to human messages by `geoErrorToString`.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type GeoError =
  | { kind: "DuplicateId"; id: string }
  | { kind: "LocationNotFound"; id: string }
  | { kind: "RegionNotFound"; id: string }
  | { kind: "InvalidName"; reason: string }
  | { kind: "InvalidState"; message: string };

/** Human-readable rendering. */
export function geoErrorToString(err: GeoError): string {
  switch (err.kind) {
    case "DuplicateId":
      return `duplicate id "${err.id}"`;
    case "LocationNotFound":
      return `no location "${err.id}"`;
    case "RegionNotFound":
      return `no region "${err.id}"`;
    case "InvalidName":
      return `invalid name: ${err.reason}`;
    case "InvalidState":
      return err.message;
  }
}
