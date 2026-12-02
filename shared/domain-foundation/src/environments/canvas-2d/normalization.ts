/**
 * Canvas-2D Board Domain Foundation — Normalization (deterministic cleanup)
 * ==========================================================================
 * Mirrors the docking environment's normalization pass, scoped to the board
 * model. Deterministic and idempotent; runs in place; NEVER reorders items
 * (z-order is meaningful).
 *
 *   - view.zoom clamped to [MIN_ZOOM, MAX_ZOOM] (source: setView clamp).
 *   - settings.gridSize >= MIN_GRID_SIZE (source: setGridSize).
 *   - settings.subGridDivisions >= 1 (source: setSubGridDivisions).
 *   - selectedIds deduplicated + pruned to existing ids, order preserved.
 *   - nextId bumped past any numeric "sh{n}" suffix found in item ids
 *     (ids issued elsewhere — e.g. deserialized — never collide with the
 *     counter).
 *
 * Non-finite values are deliberately NOT repaired here (Math.max / clamp are
 * NaN-permeable); validation surfaces them instead.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  MAX_GRADIENT_STOPS,
  MAX_ZOOM,
  MIN_GRADIENT_STOPS,
  MIN_GRID_SIZE,
  MIN_ZOOM,
  type BoardState,
  type ShapeGradientStop,
  type ShapeItem,
} from "./types";

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Canonicalize a hex color to "#rrggbb" lowercase (null when unparseable —
 * the color environment owns the full parser; this is the board-local
 * normalizer for gradient stops, mirroring its canonical form). */
function normalizeStopHex(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(v)) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  }
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{8}$/.test(v)) return v.slice(0, 7);
  return null;
}

/**
 * Normalize ONE item's gradient in place: drop invalid stops, clamp
 * positions to [0, 1], canonicalize colors, sort by position, cap the
 * count at MAX_GRADIENT_STOPS. Fewer than MIN_GRADIENT_STOPS usable stops
 * → null (a solid fill). Idempotent.
 *
 * STOP IDS SURVIVE: an explicit `id` is the stop's STABLE identity — the
 * animation channels ("gradient.{stopId}.{prop}"), the gizmo's drag
 * tracking and the document's round-trip all key off it. Rebuilding stops
 * without the id would silently re-bind every gradient channel to the
 * INDEX-DERIVED fallback keys, which re-shuffle whenever a stop is added
 * or removed.
 */
export function normalizeItemGradient(item: ShapeItem): void {
  if (item.gradient == null) {
    item.gradient = null;
    return;
  }
  const kept: ShapeGradientStop[] = [];
  for (const stop of item.gradient) {
    if (!stop || !Number.isFinite(stop.position)) continue;
    const color = normalizeStopHex(stop.color);
    if (color == null) continue;
    const position = clamp(stop.position, 0, 1);
    kept.push(stop.id != null ? { id: stop.id, position, color } : { position, color });
  }
  kept.sort((a, b) => a.position - b.position);
  item.gradient = kept.length >= MIN_GRADIENT_STOPS ? kept.slice(0, MAX_GRADIENT_STOPS) : null;
}

/** Normalize a board state in place (deterministic, idempotent). */
export function normalizeBoard(state: BoardState): void {
  // view
  state.view.zoom = clamp(state.view.zoom, MIN_ZOOM, MAX_ZOOM);

  // settings
  state.settings.gridSize = Math.max(MIN_GRID_SIZE, state.settings.gridSize);
  state.settings.subGridDivisions = Math.max(1, state.settings.subGridDivisions);

  // selectedIds: prune to existing ids + dedup, preserving order
  const itemIds = new Set(state.items.map((item) => item.id));
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const id of state.selectedIds) {
    if (!itemIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    kept.push(id);
  }
  state.selectedIds = kept;

  // nextId: bump past any "sh<n>" numeric suffix among item ids
  for (const item of state.items) {
    const m = /^sh(\d+)$/.exec(item.id);
    if (m) {
      const n = Number(m[1]);
      if (n > state.nextId) state.nextId = n;
    }
  }

  // gradient fills: canonical stops / sorted positions / solid fallback
  for (const item of state.items) {
    normalizeItemGradient(item);
  }
}
