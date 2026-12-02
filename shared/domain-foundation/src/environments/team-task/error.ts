/**
 * Team-Task Domain Foundation — Error Taxonomy
 * ==================================================
 * Mirrors the other environments' error unions: a discriminated `kind`
 * plus the ids involved, mapped to human messages by
 * `teamTaskErrorToString`.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type TeamTaskError =
  | { kind: "DuplicateId"; id: string }
  | { kind: "UserNotFound"; id: string }
  | { kind: "RoleNotFound"; id: string }
  | { kind: "PhaseNotFound"; id: string }
  | { kind: "TaskNotFound"; id: string }
  | { kind: "InvalidColor"; value: string }
  | { kind: "InvalidName"; reason: string }
  | { kind: "InvalidPriority"; value: string }
  | { kind: "LimitReached"; what: string }
  | { kind: "InvalidState"; message: string };

/** Human-readable rendering. */
export function teamTaskErrorToString(err: TeamTaskError): string {
  switch (err.kind) {
    case "DuplicateId":
      return `duplicate id "${err.id}"`;
    case "UserNotFound":
      return `no user "${err.id}"`;
    case "RoleNotFound":
      return `no role "${err.id}"`;
    case "PhaseNotFound":
      return `no phase "${err.id}"`;
    case "TaskNotFound":
      return `no task "${err.id}"`;
    case "InvalidColor":
      return `invalid color "${err.value}"`;
    case "InvalidName":
      return `invalid name: ${err.reason}`;
    case "InvalidPriority":
      return `invalid priority "${err.value}"`;
    case "LimitReached":
      return `${err.what} limit reached`;
    case "InvalidState":
      return err.message;
  }
}
