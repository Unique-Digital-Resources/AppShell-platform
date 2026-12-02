/**
 * Canvas-2D Board Domain Foundation — Geometry
 * ===============================================
 * Pure lattice / transform math ported 1-1 from the source component
 * (ui-components-clone/src/lib/components/board/board.ts):
 *
 *   - getLocalLattice / getGlobalLattice  — board.getLocalLattice /
 *     board.getGlobalLattice (per-item rotated bounding box vs axis-aligned
 *     AABB of the rotated rect)
 *   - getSelectionAABB                    — board.getSelectionAABB
 *   - getLatticePivot                     — board.getLatticePivotBoard
 *   - rotatePointAround                   — board.rotateItemAround (point half)
 *   - alignItems / distributeItems        — board.align / board.distribute
 *   - snapPositionToGrid / snapCandidates — board.snap (grid + item edges)
 *   - applyItemBounds                     — board.applyItemBounds
 *
 * All functions are pure (no state mutation) and headless. Source quirks kept
 * deliberately: center-based coordinates, degree-based rotation, negative
 * width/height as flips, |w|/|h| used for lattice math, and the exact
 * `rotation === 0` fast path in the AABB computation.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { AlignType, DistributeType, JustifyType, ShapeItem } from "./types";

/**
 * A lattice: a rectangle plus rotation. For the local lattice (x, y) is the
 * top-left of the unrotated rect and rotation = the item rotation; for the
 * global lattice rotation is always 0 (axis-aligned AABB).
 */
export interface Lattice {
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
}

/** A board-space point. */
export interface Point {
  x: number;
  y: number;
}

/** A computed new center for a shape (align / distribute results). */
export interface ShapeCenter {
  id: string;
  x: number;
  y: number;
}

/**
 * Local lattice: the item's bounding box rotated with the item.
 * (x, y) = top-left of the unrotated rect, w/h = |width|/|height|,
 * rotation = item rotation. (Source: getLocalLattice.)
 */
export function getLocalLattice(item: ShapeItem): Lattice {
  const w = Math.abs(item.width);
  const h = Math.abs(item.height);
  return {
    x: item.x - w / 2,
    y: item.y - h / 2,
    w,
    h,
    rotation: item.rotation,
  };
}

/**
 * Global lattice: axis-aligned bounding box (AABB) of the item, rotation 0.
 * For unrotated items it equals the local lattice; otherwise
 * w = |w|·|cos θ| + |h|·|sin θ|, h = |w|·|sin θ| + |h|·|cos θ| centered on
 * (x, y). Uses absolute dimensions so negative (flipped) sizes don't break
 * the AABB. (Source: getGlobalLattice.)
 */
export function getGlobalLattice(item: ShapeItem): Lattice {
  const aw = Math.abs(item.width);
  const ah = Math.abs(item.height);
  if (item.rotation === 0) {
    return { x: item.x - aw / 2, y: item.y - ah / 2, w: aw, h: ah, rotation: 0 };
  }
  const rad = (item.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const w = aw * cos + ah * sin;
  const h = aw * sin + ah * cos;
  return { x: item.x - w / 2, y: item.y - h / 2, w, h, rotation: 0 };
}

/**
 * The axis-aligned box enclosing all given items' global lattices
 * (rotation 0). Empty input yields a zero lattice at the origin.
 * (Source: getSelectionAABB, minus the null return.)
 */
export function getSelectionAABB(items: ShapeItem[]): Lattice {
  if (items.length === 0) {
    return { x: 0, y: 0, w: 0, h: 0, rotation: 0 };
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const item of items) {
    const latt = getGlobalLattice(item);
    minX = Math.min(minX, latt.x);
    minY = Math.min(minY, latt.y);
    maxX = Math.max(maxX, latt.x + latt.w);
    maxY = Math.max(maxY, latt.y + latt.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY, rotation: 0 };
}

/**
 * Board-space position of a (pivotX, pivotY) point on a lattice, where the
 * pivot is expressed 0–1 relative to the lattice box and rotated with it.
 * (Source: getLatticePivotBoard.)
 */
export function getLatticePivot(lattice: Lattice, pivotX: number, pivotY: number): Point {
  const cx = lattice.x + lattice.w / 2;
  const cy = lattice.y + lattice.h / 2;
  const plx = (pivotX - 0.5) * lattice.w;
  const ply = (pivotY - 0.5) * lattice.h;
  const rad = (lattice.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: cx + plx * cos - ply * sin,
    y: cy + plx * sin + ply * cos,
  };
}

/**
 * Rotate a board-space point by `degrees` around a board-space pivot.
 * (Source: rotateItemAround — the point-rotation half; callers compose it
 * with `rotation += degrees` when rotating an item.)
 */
export function rotatePointAround(point: Point, pivot: Point, degrees: number): Point {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = point.x - pivot.x;
  const dy = point.y - pivot.y;
  return {
    x: pivot.x + dx * cos - dy * sin,
    y: pivot.y + dx * sin + dy * cos,
  };
}

/**
 * Compute new centers aligning each item's GLOBAL lattice to the edge /
 * center of the AABB enclosing all items (source: align). Needs >= 2 items —
 * returns [] otherwise (the operation layer surfaces the typed error).
 * Result order follows the input order.
 */
export function alignItems(items: ShapeItem[], alignType: AlignType): ShapeCenter[] {
  if (items.length < 2) return [];
  const latts = items.map((item) => ({ item, latt: getGlobalLattice(item) }));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const { latt } of latts) {
    minX = Math.min(minX, latt.x);
    maxX = Math.max(maxX, latt.x + latt.w);
    minY = Math.min(minY, latt.y);
    maxY = Math.max(maxY, latt.y + latt.h);
  }
  const result: ShapeCenter[] = [];
  for (const { item, latt } of latts) {
    let nx = item.x;
    let ny = item.y;
    switch (alignType) {
      case "left": nx += minX - latt.x; break;
      case "center-h": nx += (minX + maxX) / 2 - (latt.x + latt.w / 2); break;
      case "right": nx += maxX - (latt.x + latt.w); break;
      case "top": ny += minY - latt.y; break;
      case "center-v": ny += (minY + maxY) / 2 - (latt.y + latt.h / 2); break;
      case "bottom": ny += maxY - (latt.y + latt.h); break;
    }
    result.push({ id: item.id, x: nx, y: ny });
  }
  return result;
}

/**
 * Equal-gap distribution by global-lattice x (horizontal) / y (vertical):
 * the first and last items (in sorted order) stay put and the gaps between
 * all items become equal (source: distribute). Needs >= 3 items — returns []
 * otherwise. Result order follows the sorted (by position) order.
 */
export function distributeItems(items: ShapeItem[], distributeType: DistributeType): ShapeCenter[] {
  if (items.length < 3) return [];
  const latts = items.map((item) => ({ item, latt: getGlobalLattice(item) }));
  if (distributeType === "horizontal") {
    latts.sort((a, b) => a.latt.x - b.latt.x);
  } else {
    latts.sort((a, b) => a.latt.y - b.latt.y);
  }
  const first = latts[0].latt;
  const last = latts[latts.length - 1].latt;
  const result: ShapeCenter[] = [];
  if (distributeType === "horizontal") {
    const totalSpan = (last.x + last.w) - first.x;
    const totalItemW = latts.reduce((s, l) => s + l.latt.w, 0);
    const gap = (totalSpan - totalItemW) / (latts.length - 1);
    let cursor = first.x;
    for (const { item, latt } of latts) {
      result.push({ id: item.id, x: item.x + (cursor - latt.x), y: item.y });
      cursor += latt.w + gap;
    }
  } else {
    const totalSpan = (last.y + last.h) - first.y;
    const totalItemH = latts.reduce((s, l) => s + l.latt.h, 0);
    const gap = (totalSpan - totalItemH) / (latts.length - 1);
    let cursor = first.y;
    for (const { item, latt } of latts) {
      result.push({ id: item.id, x: item.x, y: item.y + (cursor - latt.y) });
      cursor += latt.h + gap;
    }
  }
  return result;
}

/**
 * JUSTIFY — the layout mechanism: arrange the selection as an evenly-spaced
 * ROW / COLUMN spanning the selection's AABB. The primary axis sorts the
 * items, packs them with equal gaps whose span fills the AABB exactly (a
 * justified arrangement — first edge on the AABB's start, last edge on its
 * end); items too large to fit pack flush (gap clamped >= 0). The
 * perpendicular axis centers every item on the AABB's mid-line. Needs >= 2
 * items — returns [] otherwise (the operation layer surfaces the typed
 * error). Result order follows the sorted order.
 */
export function justifyItems(items: ShapeItem[], justifyType: JustifyType): ShapeCenter[] {
  if (items.length < 2) return [];
  const latts = items.map((item) => ({ item, latt: getGlobalLattice(item) }));
  const aabb = getSelectionAABB(items);
  const result: ShapeCenter[] = [];
  if (justifyType === "row") {
    latts.sort((a, b) => a.latt.x - b.latt.x);
    const totalItemW = latts.reduce((s, l) => s + l.latt.w, 0);
    const gap = Math.max(0, (aabb.w - totalItemW) / (latts.length - 1));
    let cursor = aabb.x;
    const midY = aabb.y + aabb.h / 2;
    for (const { item, latt } of latts) {
      result.push({
        id: item.id,
        x: item.x + (cursor - latt.x),
        y: item.y + (midY - (latt.y + latt.h / 2)),
      });
      cursor += latt.w + gap;
    }
  } else {
    latts.sort((a, b) => a.latt.y - b.latt.y);
    const totalItemH = latts.reduce((s, l) => s + l.latt.h, 0);
    const gap = Math.max(0, (aabb.h - totalItemH) / (latts.length - 1));
    let cursor = aabb.y;
    const midX = aabb.x + aabb.w / 2;
    for (const { item, latt } of latts) {
      result.push({
        id: item.id,
        x: item.x + (midX - (latt.x + latt.w / 2)),
        y: item.y + (cursor - latt.y),
      });
      cursor += latt.h + gap;
    }
  }
  return result;
}

/**
 * Snap a single coordinate to the grid (source snap: `Math.round(v/g)*g`).
 * The degenerate-grid guard (gridSize <= 0 or NaN → value unchanged) is a
 * total-function guard; normalization guarantees gridSize >= MIN_GRID_SIZE
 * for live state.
 */
export function snapPositionToGrid(value: number, gridSize: number): number {
  if (!(gridSize > 0)) return value;
  return Math.round(value / gridSize) * gridSize;
}

/**
 * Snap-to-item edge/center candidates: for each non-excluded item, its global
 * lattice [left, right, top, bottom] followed by its center [centerX,
 * centerY] — the source snap()'s `edges` array, verbatim.
 */
export function snapCandidates(items: ShapeItem[], excludeIds: ReadonlySet<string>): number[] {
  const candidates: number[] = [];
  for (const item of items) {
    if (excludeIds.has(item.id)) continue;
    const latt = getGlobalLattice(item);
    candidates.push(latt.x, latt.x + latt.w, latt.y, latt.y + latt.h, item.x, item.y);
  }
  return candidates;
}

/**
 * Clamp an item's |width|/|height| to its min/max bounds, adjusting the
 * center by half the size delta rotated into board space so the fixed edge
 * stays in place (source: applyItemBounds). Pure — returns the bounded
 * transform without mutating the item. maxWidth/maxHeight of 0 mean no limit
 * (the source used `?? Infinity` for absent bounds; the required-0 model
 * maps 0 → Infinity). Sign (flip) is preserved.
 */
export function applyItemBounds(item: ShapeItem): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const minW = item.minWidth;
  const minH = item.minHeight;
  const maxW = item.maxWidth > 0 ? item.maxWidth : Infinity;
  const maxH = item.maxHeight > 0 ? item.maxHeight : Infinity;

  // Clamp magnitudes, preserving the flip sign.
  const wSign = item.width < 0 ? -1 : 1;
  const wMag = Math.abs(item.width);
  const clampedW = Math.max(minW, Math.min(maxW, wMag)) * wSign;
  const hSign = item.height < 0 ? -1 : 1;
  const hMag = Math.abs(item.height);
  const clampedH = Math.max(minH, Math.min(maxH, hMag)) * hSign;

  if (clampedW === item.width && clampedH === item.height) {
    return { x: item.x, y: item.y, width: item.width, height: item.height };
  }

  // Shift the center by -dw/2, -dh/2 in local (rotated) space toward the
  // fixed edge, exactly as the source does.
  const dw = clampedW - item.width;
  const dh = clampedH - item.height;
  const rad = (item.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: item.x - (dw / 2) * cos + (dh / 2) * sin,
    y: item.y - (dw / 2) * sin - (dh / 2) * cos,
    width: clampedW,
    height: clampedH,
  };
}
