/**
 * Audio Domain Foundation — Errors
 * ==================================
 *
 * Mirrors the animation-track error style: a union of typed objects, each
 * `Eq`-friendly (carries ids, never raw payloads), plus an
 * `audioErrorToString` renderer. `InvalidState` is the one message-carrying
 * variant for violations that have no id to point at.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type AudioError =
  // reference errors (operations)
  | { kind: "AudioNotFound"; id: string }
  // identity
  | { kind: "DuplicateId"; id: string }
  // validation (steady-state)
  | { kind: "InvalidState"; message: string };

export function audioErrorToString(e: AudioError): string {
  switch (e.kind) {
    case "AudioNotFound": return `audio #${e.id} not found`;
    case "DuplicateId": return `duplicate id #${e.id}`;
    case "InvalidState": return e.message;
  }
}
