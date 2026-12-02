/**
 * Animation-Track Domain Foundation — Errors
 * ============================================
 *
 * Mirrors the docking domain's error style: a union of typed objects, each
 * `Eq`-friendly (carries ids, never raw float payloads that would break
 * equality), plus a `timelineErrorToString` renderer. `InvalidState` is the
 * one message-carrying variant, used for scalar/shape violations that have
 * no id to point at.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

export type TimelineError =
  // reference errors (operations)
  | { kind: "TrackNotFound"; id: string }
  | { kind: "KeyframeNotFound"; trackId: string; id: string }
  | { kind: "ClipNotFound"; trackId: string; id: string }
  // identity
  | { kind: "DuplicateId"; id: string }
  // validation (steady-state)
  | { kind: "InvalidTime"; trackId: string; id: string }
  | { kind: "InvalidClipRange"; trackId: string; id: string }
  | { kind: "InvalidState"; message: string };

export function timelineErrorToString(e: TimelineError): string {
  switch (e.kind) {
    case "TrackNotFound": return `track #${e.id} not found`;
    case "KeyframeNotFound": return `keyframe #${e.id} not found in track #${e.trackId}`;
    case "ClipNotFound": return `clip #${e.id} not found in track #${e.trackId}`;
    case "DuplicateId": return `duplicate id #${e.id}`;
    case "InvalidTime": return `keyframe #${e.id} in track #${e.trackId} has an invalid time`;
    case "InvalidClipRange": return `clip #${e.id} in track #${e.trackId} has an invalid range`;
    case "InvalidState": return e.message;
  }
}
