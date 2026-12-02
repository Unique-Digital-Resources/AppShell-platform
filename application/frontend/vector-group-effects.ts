/**
 * Application Frontend — Group Vector Effects (outline composition)
 * =================================================================
 *
 * GROUP SUBJECTS for the vector-effects system: a layer GROUP selected in
 * the layers editor is a fully-recognized effects subject — its stack lives
 * in the vector-effects state keyed by the group's id, and every MEMBER
 * shape renders through it:
 *
 *   member effective outline (own baked / own stack) — in the MEMBER's
 *     local space
 *     → mapped into the GROUP's local space (origin = the group's
 *       content-bounds center; the member's board transform composed:
 *       p_g = R(θ)·F·p_local + (member.pos − group.center))
 *     → the group's ENABLED stack folded over it (the foundation's
 *       evaluateVectorPolysThrough — array duplicates the member with the
 *       whole group, fisheye warps it around the group center)
 *     → mapped back into the member's local space (the board painter draws
 *       there; the board's own transform composes on top).
 *
 * NESTED groups compose innermost-first (each ancestor group folds its own
 * stack over the result of the previous level, in its own local space).
 *
 * This module is pure app-side composition — the reusable board foundation
 * and the vector-graphics foundation both stay untouched (the painter
 * receives the final polygons through its outline-provider template).
 *
 * Architecture position: application/frontend (application-specific UI).
 * Spec: docs/02-formal-architecture-specification.md §8.2.
 */

import {
  evaluateVectorPolysThrough,
  type VectorEffect,
  type VectorPoly,
} from "@shared/domain-foundation";
import type { BoardEngine } from "../domain-engine/board-engine";
import type { LayersEngine } from "../domain-engine/layers-engine";
import type { VectorEffectsEngine } from "../domain-engine/vector-effects-engine";
import type { ShapeItem } from "@shared/domain-foundation";

/** Degrees → radians. */
const DEG = Math.PI / 180;

/** The deps bundle (the composition wires the three engines). */
export interface GroupEffectsDeps {
  board: BoardEngine;
  layers: LayersEngine;
  vectorFx: VectorEffectsEngine;
}

/** True when ANY ancestor group of the shape carries effects (or a baked
 *  outline is irrelevant for groups — groups only have stacks). */
export function hasGroupEffects(deps: GroupEffectsDeps, shapeId: string): boolean {
  return groupAncestorsWithEffects(deps, shapeId).length > 0;
}

/** The shape's ancestor GROUP chain (innermost → outermost) whose stacks are
 *  non-empty (any enabled state — disabled effects still mark the subject). */
export function groupAncestorsWithEffects(deps: GroupEffectsDeps, shapeId: string): string[] {
  const { layers, vectorFx } = deps;
  const out: string[] = [];
  let parentId = layers.state.nodes.find((n) => n.id === shapeId)?.parentId ?? null;
  let guard = 0;
  while (parentId != null && guard++ < 64) {
    const node = layers.state.nodes.find((n) => n.id === parentId);
    if (node == null) break;
    if (node.kind === "group" && vectorFx.effectsOfShape(node.id).length > 0) {
      out.push(node.id);
    }
    parentId = node.parentId;
  }
  return out;
}

/** Every board item that is a descendant LAYER of the group. */
export function groupMemberItems(deps: GroupEffectsDeps, groupId: string): ShapeItem[] {
  const { layers, board } = deps;
  const members = new Set<string>();
  const walk = (id: string): void => {
    for (const node of layers.state.nodes) {
      if (node.parentId === id) {
        if (node.kind === "layer") members.add(node.id);
        else walk(node.id);
      }
    }
  };
  walk(groupId);
  return board.state.items.filter((it) => members.has(it.id));
}

/** The AABB center of a group's member shapes in BOARD space (rotation-aware
 *  corners; the stable base geometry — not effect instances). */
export function groupCenter(deps: GroupEffectsDeps, groupId: string): { x: number; y: number } {
  const items = groupMemberItems(deps, groupId);
  if (items.length === 0) return { x: 0, y: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const it of items) {
    // rotated AABB corners (flip-aware: w/h may be negative)
    const hw = Math.abs(it.width) / 2;
    const hh = Math.abs(it.height) / 2;
    const fx = it.width < 0 ? -1 : 1;
    const fy = it.height < 0 ? -1 : 1;
    const t = it.rotation * DEG;
    const c = Math.cos(t);
    const s = Math.sin(t);
    for (const [lx, ly] of [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ] as const) {
      const x = it.x + (c * lx * fx - s * ly * fy);
      const y = it.y + (s * lx * fx + c * ly * fy);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

/** One member shape's local→group-local frame (and back). */
interface GroupFrame {
  /** member-local → group-local. */
  toGroup: (p: { x: number; y: number }) => { x: number; y: number };
  /** group-local → member-local. */
  toLocal: (p: { x: number; y: number }) => { x: number; y: number };
}

/** The board transform of a member (center translate + rotation + flip)
 *  relative to a group-local frame. */
function memberFrame(item: ShapeItem, center: { x: number; y: number }): GroupFrame {
  const fx = item.width < 0 ? -1 : 1;
  const fy = item.height < 0 ? -1 : 1;
  const t = item.rotation * DEG;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const ox = item.x - center.x;
  const oy = item.y - center.y;
  return {
    toGroup: (p) => ({
      x: c * (p.x * fx) - s * (p.y * fy) + ox,
      y: s * (p.x * fx) + c * (p.y * fy) + oy,
    }),
    toLocal: (p) => {
      const dx = p.x - ox;
      const dy = p.y - oy;
      return {
        x: (c * dx + s * dy) * fx,
        y: (-s * dx + c * dy) * fy,
      };
    },
  };
}

/**
 * The GROUP-AWARE effective outline of a board shape — the member's own
 * effective outline (baked / own stack through the engine's cache) folded
 * through every effect-carrying ancestor group, innermost first. Returns
 * null when neither the shape nor any ancestor group carries effects (the
 * painter renders the base primitive).
 */
export function groupAwareOutline(
  deps: GroupEffectsDeps,
  item: ShapeItem,
): VectorPoly[] | null {
  return groupAwareOutlineWithOverride(deps, item, null);
}

/**
 * The group-aware outline with OPTIONAL stack overrides — the APPLY path
 * bakes a member through a REPLACEMENT stack of one of its ancestor groups
 * (the prefix being applied) while every other group folds its real stack.
 */
export function groupAwareOutlineWithOverride(
  deps: GroupEffectsDeps,
  item: ShapeItem,
  overrides: ReadonlyMap<string, readonly VectorEffect[]> | null,
): VectorPoly[] | null {
  const { vectorFx } = deps;
  const groups = groupAncestorsWithEffects(deps, item.id);
  // include override groups even when their live stack is empty (a bake
  // evaluates a prefix that may be the only content)
  if (overrides) {
    for (const gid of overrides.keys()) {
      if (!groups.includes(gid) && isAncestorGroup(deps, gid, item.id)) groups.push(gid);
    }
  }
  const ownEffects = vectorFx.hasEffects(item.id);
  if (groups.length === 0) {
    if (!ownEffects) return null;
    return vectorFx.evaluatedOutlines(item.id, {
      type: item.type,
      width: item.width,
      height: item.height,
      rotation: item.rotation,
    });
  }

  // the member's own effective outline (baked wins; base geometry through
  // its own stack otherwise — evaluatedOutlines covers both + caching)
  let polys: VectorPoly[] = vectorFx.evaluatedOutlines(item.id, {
    type: item.type,
    width: item.width,
    height: item.height,
    rotation: item.rotation,
  });

  // fold each ancestor group's stack (innermost first), each in its own
  // group-local frame
  for (const groupId of groups) {
    const stack: readonly VectorEffect[] =
      overrides?.get(groupId) ?? vectorFx.effectsOfShape(groupId);
    if (stack.length === 0) continue;
    const center = groupCenter(deps, groupId);
    const frame = memberFrame(item, center);
    const inGroup = polys.map((poly) => ({
      points: poly.points.map((p) => frame.toGroup(p)),
    }));
    const folded = evaluateVectorPolysThrough(inGroup, stack);
    polys = folded.map((poly) => ({
      points: poly.points.map((p) => frame.toLocal(p)),
    }));
  }
  return polys;
}

/** True when `groupId` is an ancestor group of the layer node `layerId`. */
function isAncestorGroup(deps: GroupEffectsDeps, groupId: string, layerId: string): boolean {
  const { layers } = deps;
  let parentId = layers.state.nodes.find((n) => n.id === layerId)?.parentId ?? null;
  let guard = 0;
  while (parentId != null && guard++ < 64) {
    if (parentId === groupId) return true;
    parentId = layers.state.nodes.find((n) => n.id === parentId)?.parentId ?? null;
  }
  return false;
}
