/**
 * World-3D Domain Foundation — Errors
 * ====================================
 *
 * Value-type error model for the world-3d environment (mirrors the
 * layer-tree error shape: one discriminated union + a human renderer).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { SceneObjectKind } from "./types";

export type World3dError =
  | { kind: "UnknownObject"; id: string }
  | { kind: "UnknownModifier"; id: string }
  | { kind: "DuplicateId"; id: string }
  | { kind: "InvalidName"; id: string }
  | { kind: "InvalidKind"; reason: string }
  | { kind: "InvalidMove"; id: string; reason: string }
  | { kind: "InvalidTransform"; id: string; reason: string }
  | { kind: "InvalidSize"; id: string; reason: string }
  | { kind: "InvalidColor"; id: string; value: string }
  | { kind: "Structural"; reason: string }
  | { kind: "InvalidCamera"; reason: string };

/** Human-readable message for an error. */
export function world3dErrorToString(error: World3dError): string {
  switch (error.kind) {
    case "UnknownObject":
      return `no scene object "${error.id}"`;
    case "UnknownModifier":
      return `no modifier "${error.id}" on that object`;
    case "DuplicateId":
      return `duplicate object id "${error.id}"`;
    case "InvalidName":
      return `invalid name for "${error.id}"`;
    case "InvalidKind":
      return `invalid object kind: ${error.reason}`;
    case "InvalidMove":
      return `cannot move "${error.id}": ${error.reason}`;
    case "InvalidTransform":
      return `invalid transform for "${error.id}": ${error.reason}`;
    case "InvalidSize":
      return `invalid size for "${error.id}": ${error.reason}`;
    case "InvalidColor":
      return `invalid color "${error.value}" for "${error.id}"`;
    case "Structural":
      return `scene structure invalid: ${error.reason}`;
    case "InvalidCamera":
      return `camera invalid: ${error.reason}`;
  }
}

/** Guard used by validation + the color codec. */
export function isSceneObjectKind(value: string): value is SceneObjectKind {
  return (
    value === "empty" ||
    value === "camera" ||
    value === "cube" ||
    value === "sphere" ||
    value === "cylinder" ||
    value === "cone" ||
    value === "torus" ||
    value === "plane"
  );
}
