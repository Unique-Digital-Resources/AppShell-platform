/**
 * World-3D Domain Foundation — Operations & Outcomes
 * ====================================================
 *
 * Value-type operations for the world-3d model, following the sibling
 * environments' applyOperation pattern exactly:
 *
 *   1. snapshot the previous state (for undo),
 *   2. clone the state into a candidate,
 *   3. mutate the candidate,
 *   4. normalize (deterministic repair; NOTE: no layout pass — the relation
 *      is unordered),
 *   5. validate (steady-state gate),
 *   6. on success commit (swap the candidate's fields into the live state)
 *      and return an Outcome with UndoData; on failure return a World3dError
 *      and leave the original state untouched.
 *
 * Scope: the structural + geometric essentials only. Selection and camera
 * are TRANSIENT (mutated through the engine's `mutate`, no history) — the
 * 2D board's view/selection parity.
 *
 * UNORDERED PARENTING: ReparentObjects carries NO positional argument — any
 * legal adoption is exactly one parentId rewrite (see relations/scene-tree).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { canSceneAdopt, sceneDescendantsOf } from "../../relations/scene-tree";
import { cloneWorld3dState, findSceneObject, suggestInstanceName } from "./model";
import { normalizeWorld3d } from "./normalization";
import { evaluateSceneInstances, evaluatedInstanceCount } from "./modifiers";
import { validateWorld3d } from "./validation";
import type { World3dError } from "./error";
import { isSceneObjectKind } from "./error";
import type { SceneModifier, SceneObject, Transform3, Vec3, World3dState } from "./types";
import { ARRAY_COUNT_MAX, ARRAY_COUNT_MIN, MAX_MODIFIERS_PER_OBJECT } from "./types";

// ─── Operation payloads ──────────────────────────────────────────────────────

/** Append an object under `object.parentId` (no sibling position — unordered). */
export interface World3dOperationAddObject {
  type: "AddObject";
  object: SceneObject;
  /** Optional selection hand-off (transient convenience: select the newcomer). */
  select?: boolean;
}

/** Remove objects by id (plus their whole subtrees); tolerant of unknown ids. */
export interface World3dOperationRemoveObjects {
  type: "RemoveObjects";
  ids: string[];
}

/** Rename an object (basic identity, part of the structural set). */
export interface World3dOperationRenameObject {
  type: "RenameObject";
  id: string;
  name: string;
}

/**
 * Reparent objects (with their subtrees) under `parentId` (null = scene
 * root). No before/after sibling argument — the relation is UNORDERED.
 */
export interface World3dOperationReparentObjects {
  type: "ReparentObjects";
  ids: string[];
  parentId: string | null;
}

/** Set the full local transform of one object. */
export interface World3dOperationSetTransform {
  type: "SetTransform";
  id: string;
  transform: Transform3;
}

/** Set the kind-specific base size of one object. */
export interface World3dOperationSetSize {
  type: "SetSize";
  id: string;
  size: Vec3;
}

/** Set the base surface color of one object ("#rrggbb"). */
export interface World3dOperationSetColor {
  type: "SetColor";
  id: string;
  color: string;
}

/** Show / hide one object (local visibility — hidden parents hide subtrees). */
export interface World3dOperationSetVisible {
  type: "SetVisible";
  id: string;
  visible: boolean;
}

/** Collapse / expand an outliner row. */
export interface World3dOperationSetExpanded {
  type: "SetExpanded";
  id: string;
  expanded: boolean;
}

// ─── Modifier-stack operations (the 3D effects system) ───────────────────────

/** Append a modifier to an object's (ordered) stack. */
export interface World3dOperationAddModifier {
  type: "AddModifier";
  objectId: string;
  modifier: SceneModifier;
}

/** Remove one modifier from an object's stack. */
export interface World3dOperationRemoveModifier {
  type: "RemoveModifier";
  objectId: string;
  modifierId: string;
}

/**
 * Move one modifier to a new stack INDEX (0 = first evaluated). The stack is
 * ORDERED — the position decides how the effect composes (the deliberate
 * contrast with the unordered scene-tree relation).
 */
export interface World3dOperationReorderModifier {
  type: "ReorderModifier";
  objectId: string;
  modifierId: string;
  toIndex: number;
}

/** Merge partial params into one modifier (array: count / offset). */
export interface World3dOperationSetModifierParams {
  type: "SetModifierParams";
  objectId: string;
  modifierId: string;
  params: { count?: number; offset?: Vec3 };
}

/** Enable / disable one modifier (the "closed" modifier stays in the stack). */
export interface World3dOperationSetModifierEnabled {
  type: "SetModifierEnabled";
  objectId: string;
  modifierId: string;
  enabled: boolean;
}

/** Collapse / expand one modifier's stack-panel card. */
export interface World3dOperationSetModifierExpanded {
  type: "SetModifierExpanded";
  objectId: string;
  modifierId: string;
  expanded: boolean;
}

/**
 * APPLY (flatten) one modifier: materialize the evaluated instances as REAL
 * scene objects (the base object keeps instance 0; instances 1..n become
 * clones with baked transforms), and remove every modifier up to and
 * including the applied one from the stack — the authored state now carries
 * the effect permanently (the Blender "Apply" / Inkscape "flatten"
 * semantic adapted to a parametric scene graph).
 */
export interface World3dOperationApplyModifier {
  type: "ApplyModifier";
  objectId: string;
  modifierId: string;
}

export type World3dOperation =
  | World3dOperationAddObject
  | World3dOperationRemoveObjects
  | World3dOperationRenameObject
  | World3dOperationReparentObjects
  | World3dOperationSetTransform
  | World3dOperationSetSize
  | World3dOperationSetColor
  | World3dOperationSetVisible
  | World3dOperationSetExpanded
  | World3dOperationAddModifier
  | World3dOperationRemoveModifier
  | World3dOperationReorderModifier
  | World3dOperationSetModifierParams
  | World3dOperationSetModifierEnabled
  | World3dOperationSetModifierExpanded
  | World3dOperationApplyModifier;

// ─── Outcomes ────────────────────────────────────────────────────────────────

/** Inverse payload. `previousState` is a deep clone taken before apply. */
export interface World3dUndoData {
  previousState: World3dState;
  /** Ids created by this operation (AddObject; empty otherwise). */
  createdIds: string[];
}

export interface World3dOutcome {
  /** Name for history entries, e.g. "scene3d.AddObject". */
  name: string;
  /** Human label for toast/feedback. */
  label: string;
  undo: World3dUndoData;
}

// ─── Entry point ─────────────────────────────────────────────────────────────

/**
 * Apply an operation to `state`.
 * On success returns a World3dOutcome with UndoData and commits the change;
 * on failure returns a World3dError and leaves `state` untouched (all
 * mutation happened on a candidate clone).
 */
export function applyWorld3dOperation(
  state: World3dState,
  op: World3dOperation,
): { ok: true; outcome: World3dOutcome } | { ok: false; error: World3dError } {
  const previousState = cloneWorld3dState(state);
  const candidate = cloneWorld3dState(state);
  const created: string[] = [];

  let name = "";
  let label = "";

  switch (op.type) {
    case "AddObject": {
      if (findSceneObject(candidate, op.object.id)) {
        return { ok: false, error: { kind: "DuplicateId", id: op.object.id } };
      }
      if (!isSceneObjectKind(op.object.kind)) {
        return { ok: false, error: { kind: "InvalidKind", reason: String(op.object.kind) } };
      }
      if (op.object.parentId != null && !findSceneObject(candidate, op.object.parentId)) {
        return { ok: false, error: { kind: "UnknownObject", id: op.object.parentId } };
      }
      candidate.objects.push(structuredClone(op.object));
      created.push(op.object.id);
      if (op.select) {
        candidate.selectedIds = [op.object.id];
        candidate.activeId = op.object.id;
      }
      name = "scene3d.AddObject";
      label = `add ${op.object.kind} "${op.object.name}"`;
      break;
    }

    case "RemoveObjects": {
      const kill = new Set<string>();
      for (const id of op.ids) {
        const object = findSceneObject(candidate, id);
        if (!object) continue; // tolerant of unknown ids
        kill.add(id);
        for (const d of sceneDescendantsOf(candidate.objects, id)) kill.add(d.id);
      }
      const before = candidate.objects.length;
      candidate.objects = candidate.objects.filter((o) => !kill.has(o.id));
      name = "scene3d.RemoveObjects";
      label = `remove ${before - candidate.objects.length} object(s)`;
      break;
    }

    case "RenameObject": {
      const object = findSceneObject(candidate, op.id);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.id } };
      const trimmed = op.name.trim();
      if (trimmed.length === 0) return { ok: false, error: { kind: "InvalidName", id: op.id } };
      object.name = trimmed;
      name = "scene3d.RenameObject";
      label = `rename → "${trimmed}"`;
      break;
    }

    case "ReparentObjects": {
      if (op.parentId != null && !findSceneObject(candidate, op.parentId)) {
        return { ok: false, error: { kind: "UnknownObject", id: op.parentId } };
      }
      for (const id of op.ids) {
        const object = findSceneObject(candidate, id);
        if (!object) return { ok: false, error: { kind: "UnknownObject", id } };
        if (object.parentId === op.parentId) continue; // no-op per object
        if (!canSceneAdopt(candidate.objects, id, op.parentId)) {
          return {
            ok: false,
            error: { kind: "InvalidMove", id, reason: "would create a cycle" },
          };
        }
      }
      let moved = 0;
      for (const id of op.ids) {
        const object = findSceneObject(candidate, id);
        if (!object || object.parentId === op.parentId) continue;
        object.parentId = op.parentId; // THE unordered relation: one rewrite
        moved += 1;
      }
      name = "scene3d.ReparentObjects";
      label = moved === 0 ? "reparent (no change)" : `reparent ${moved} object(s)`;
      break;
    }

    case "SetTransform": {
      const object = findSceneObject(candidate, op.id);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.id } };
      object.transform = structuredClone(op.transform);
      name = "scene3d.SetTransform";
      label = `transform "${object.name}"`;
      break;
    }

    case "SetSize": {
      const object = findSceneObject(candidate, op.id);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.id } };
      object.size = { ...op.size };
      name = "scene3d.SetSize";
      label = `resize "${object.name}"`;
      break;
    }

    case "SetColor": {
      const object = findSceneObject(candidate, op.id);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.id } };
      object.color = op.color; // normalize+validate gate the hex form
      name = "scene3d.SetColor";
      label = `recolor "${object.name}"`;
      break;
    }

    case "SetVisible": {
      const object = findSceneObject(candidate, op.id);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.id } };
      object.visible = op.visible;
      name = "scene3d.SetVisible";
      label = op.visible ? `show "${object.name}"` : `hide "${object.name}"`;
      break;
    }

    case "SetExpanded": {
      const object = findSceneObject(candidate, op.id);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.id } };
      object.expanded = op.expanded;
      name = "scene3d.SetExpanded";
      label = op.expanded ? `expand "${object.name}"` : `collapse "${object.name}"`;
      break;
    }

    case "AddModifier": {
      const object = findSceneObject(candidate, op.objectId);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.objectId } };
      if (object.modifiers.some((m) => m.id === op.modifier.id)) {
        return { ok: false, error: { kind: "DuplicateId", id: op.modifier.id } };
      }
      if (object.modifiers.length >= MAX_MODIFIERS_PER_OBJECT) {
        return { ok: false, error: { kind: "Structural", reason: `more than ${MAX_MODIFIERS_PER_OBJECT} modifiers on one object` } };
      }
      object.modifiers.push(structuredClone(op.modifier));
      created.push(op.modifier.id);
      name = "scene3d.AddModifier";
      label = `add ${op.modifier.type} modifier to "${object.name}"`;
      break;
    }

    case "RemoveModifier": {
      const object = findSceneObject(candidate, op.objectId);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.objectId } };
      const at = object.modifiers.findIndex((m) => m.id === op.modifierId);
      if (at < 0) return { ok: false, error: { kind: "UnknownModifier", id: op.modifierId } };
      object.modifiers.splice(at, 1);
      name = "scene3d.RemoveModifier";
      label = `remove ${object.name}'s modifier`;
      break;
    }

    case "ReorderModifier": {
      const object = findSceneObject(candidate, op.objectId);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.objectId } };
      const from = object.modifiers.findIndex((m) => m.id === op.modifierId);
      if (from < 0) return { ok: false, error: { kind: "UnknownModifier", id: op.modifierId } };
      const to = Math.min(object.modifiers.length - 1, Math.max(0, Math.round(op.toIndex)));
      if (to !== from) {
        const [moved] = object.modifiers.splice(from, 1);
        object.modifiers.splice(to, 0, moved);
      }
      name = "scene3d.ReorderModifier";
      label = `reorder "${object.name}" modifiers`;
      break;
    }

    case "SetModifierParams": {
      const object = findSceneObject(candidate, op.objectId);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.objectId } };
      const modifier = object.modifiers.find((m) => m.id === op.modifierId);
      if (!modifier) return { ok: false, error: { kind: "UnknownModifier", id: op.modifierId } };
      if (modifier.type === "array") {
        if (op.params.count != null) {
          modifier.count = Math.min(ARRAY_COUNT_MAX, Math.max(ARRAY_COUNT_MIN, Math.round(op.params.count)));
        }
        if (op.params.offset != null) modifier.offset = { ...op.params.offset };
      }
      name = "scene3d.SetModifierParams";
      label = `edit "${object.name}" ${modifier.type} modifier`;
      break;
    }

    case "SetModifierEnabled": {
      const object = findSceneObject(candidate, op.objectId);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.objectId } };
      const modifier = object.modifiers.find((m) => m.id === op.modifierId);
      if (!modifier) return { ok: false, error: { kind: "UnknownModifier", id: op.modifierId } };
      modifier.enabled = op.enabled;
      name = "scene3d.SetModifierEnabled";
      label = `${op.enabled ? "enable" : "disable"} "${object.name}" ${modifier.type} modifier`;
      break;
    }

    case "SetModifierExpanded": {
      const object = findSceneObject(candidate, op.objectId);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.objectId } };
      const modifier = object.modifiers.find((m) => m.id === op.modifierId);
      if (!modifier) return { ok: false, error: { kind: "UnknownModifier", id: op.modifierId } };
      modifier.expanded = op.expanded;
      name = "scene3d.SetModifierExpanded";
      label = `${op.expanded ? "expand" : "collapse"} "${object.name}" modifier card`;
      break;
    }

    case "ApplyModifier": {
      const object = findSceneObject(candidate, op.objectId);
      if (!object) return { ok: false, error: { kind: "UnknownObject", id: op.objectId } };
      const at = object.modifiers.findIndex((m) => m.id === op.modifierId);
      if (at < 0) return { ok: false, error: { kind: "UnknownModifier", id: op.modifierId } };
      // evaluated instances of the stack UP TO AND INCLUDING the applied
      // modifier (earlier modifiers shape the result — the reference's
      // apply semantics)
      const prefix = object.modifiers.slice(0, at + 1);
      const instances = evaluateSceneInstances(object.transform, prefix);
      let baked = 0;
      for (let i = 1; i < instances.length; i++) {
        const id = `so${++candidate.nextId}`;
        const clone: SceneObject = {
          ...structuredClone(object),
          id,
          name: suggestInstanceName(candidate, object.name),
          parentId: object.parentId,
          transform: instances[i],
          modifiers: [],
          expanded: true,
        };
        candidate.objects.push(clone);
        created.push(id);
        baked += 1;
      }
      object.modifiers.splice(0, at + 1);
      name = "scene3d.ApplyModifier";
      label = baked === 0
        ? `flatten "${object.name}" modifiers`
        : `apply array — ${baked} baked object${baked === 1 ? "" : "s"}`;
      break;
    }
  }

  // normalize then validate (the canonical pipeline — normalization performs
  // NO layout pass: the relation is unordered)
  normalizeWorld3d(candidate);
  const verr = validateWorld3d(candidate);
  if (verr) {
    return { ok: false, error: verr };
  }

  // commit: swap the candidate's fields into the live state
  state.objects = candidate.objects;
  state.selectedIds = candidate.selectedIds;
  state.activeId = candidate.activeId;
  state.nextId = candidate.nextId;
  state.nextModifierId = candidate.nextModifierId;
  state.view = candidate.view;

  return {
    ok: true,
    outcome: { name, label, undo: { previousState, createdIds: created } },
  };
}
