/**
 * Vector-Graphics Domain Foundation — Errors
 * ============================================
 *
 * Value-type error model for the vector-graphics environment (mirrors the
 * sibling environments' shape: one discriminated union + a human renderer).
 *
 * NOTE on `UnknownShape`: byShape keys are the application's OPAQUE shape
 * ids and the foundation NEVER validates shape existence (a stack may be
 * addressed to any id) — so operations do not return UnknownShape. The
 * variant is part of the union for the APPLICATION layer, which routes
 * commands to shapes it knows and may report "shape vanished" through the
 * same error surface.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { VectorEffectKind } from "./types";

export type VectorFxError =
  /** Reserved for the app layer (see the module note). */
  | { kind: "UnknownShape"; id: string }
  | { kind: "UnknownEffect"; id: string }
  | { kind: "DuplicateId"; id: string }
  | { kind: "InvalidParams"; reason: string }
  | { kind: "Structural"; reason: string };

/** Human-readable message for an error. */
export function vectorFxErrorToString(error: VectorFxError): string {
  switch (error.kind) {
    case "UnknownShape":
      return `no shape "${error.id}"`;
    case "UnknownEffect":
      return `no effect "${error.id}" on that shape`;
    case "DuplicateId":
      return `duplicate effect id "${error.id}"`;
    case "InvalidParams":
      return `invalid effect params: ${error.reason}`;
    case "Structural":
      return `effect structure invalid: ${error.reason}`;
  }
}

/** Guard used by operations, normalization + the compact-text parser. */
export function isVectorEffectKind(value: string): value is VectorEffectKind {
  return value === "array" || value === "fisheye";
}
