/**
 * Application Frontend — Board Graphics (shape painter Template)
 * ================================================================
 * The app's SHAPE GRAPHICS as a Template for the reusable board component:
 * what this app's item kinds (rect / circle / triangle + their fill
 * colors) look like on the canvas. The component hands over a 2D context
 * already translated to the item's center, rotated and flipped — this
 * painter draws in LOCAL space (fill + stroke, 1:1 with the built-in
 * generic painter it replaces; the fill style / stroke style / line width
 * are already set by the component).
 *
 * EFFECTS-AWARE PAINTING: the graphics app composes this template with the
 * app's VECTOR-EFFECTS engine (the vector-graphics domain foundation) —
 * `createBoardItemDrawTemplate` takes an outline provider that returns the
 * shape's EVALUATED outline polygons (base geometry through the ordered
 * effect stack: array instances, fisheye distortion, baked outlines). A
 * shape with effects paints its evaluated polygons instead of the base
 * primitive — the reusable board foundation itself stays untouched (the
 * effects are a pure app-side Template concern; interaction keeps the base
 * geometry until the effect is applied/flattened).
 *
 * Architecture position: application/frontend (application-specific UI).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import type {
  BoardItemDrawTemplate,
} from "@shared/reusable-ui/vanilla/board/context";
import type { ShapeType, VectorPoly } from "@shared/domain-foundation";
import type { VectorPathType } from "../domain-engine/object-props-engine";

/** The app's shape palette (add-at-center colors, source playground). */
export const SHAPE_COLORS = ["#D9FF66", "#B9A0FF", "#FF858B", "#8FE3A5", "#FFD36B"];

/** The app's shape-type display labels (layer naming parity). */
export const SHAPE_LABELS: Record<ShapeType, string> = {
  rect: "Rect",
  circle: "Circle",
  triangle: "Triangle",
};

/** Draw one base shape in LOCAL space (fill + stroke already configured). */
function drawShape(g: CanvasRenderingContext2D, type: ShapeType, w: number, h: number): void {
  if (type === "circle") {
    g.beginPath();
    g.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  } else if (type === "rect") {
    g.fillRect(-w / 2, -h / 2, w, h);
    g.strokeRect(-w / 2, -h / 2, w, h);
  } else if (type === "triangle") {
    g.beginPath();
    g.moveTo(0, -h / 2);
    g.lineTo(w / 2, h / 2);
    g.lineTo(-w / 2, h / 2);
    g.closePath();
    g.fill();
    g.stroke();
  }
}

/** Corner point + its two edge directions (the rounded-triangle helper). */
function roundedPoly(g: CanvasRenderingContext2D, pts: { x: number; y: number }[], radius: number): void {
  const n = pts.length;
  if (n < 3 || radius <= 0) {
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < n; i++) g.lineTo(pts[i].x, pts[i].y);
    g.closePath();
    return;
  }
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    // unit directions along the two edges leaving/entering the corner
    const d1 = { x: Math.sign(cur.x - prev.x), y: Math.sign(cur.y - prev.y) };
    const d2 = { x: Math.sign(next.x - cur.x), y: Math.sign(next.y - cur.y) };
    // clamp the cut length so tiny edges never collapse
    const len1 = Math.min(radius, Math.abs(cur.x - prev.x) / 2, Math.abs(cur.y - prev.y) / 2) || radius;
    const len2 = Math.min(radius, Math.abs(next.x - cur.x) / 2, Math.abs(next.y - cur.y) / 2) || radius;
    const a = { x: cur.x - d1.x * len1, y: cur.y - d1.y * len1 };
    const b = { x: cur.x + d2.x * len2, y: cur.y + d2.y * len2 };
    if (i === 0) g.moveTo(a.x, a.y);
    else g.lineTo(a.x, a.y);
    g.quadraticCurveTo(cur.x, cur.y, b.x, b.y);
  }
  g.closePath();
}

/** Draw a shape with its authored PATH CONSTRUCTION: a "bezier" path draws
 *  the rounded-corner base primitives (rect → rounded rect, triangle →
 *  rounded triangle — the corner bridge is a quadratic curve through each
 *  vertex; the ellipse is inherently curved and stays unchanged). */
function drawShaped(
  g: CanvasRenderingContext2D,
  type: ShapeType,
  w: number,
  h: number,
  path: VectorPathType | null | undefined,
): void {
  if (path !== "bezier") {
    drawShape(g, type, w, h);
    return;
  }
  const hw = Math.abs(w) / 2;
  const hh = Math.abs(h) / 2;
  if (type === "circle") {
    g.beginPath();
    g.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    return;
  }
  if (type === "rect") {
    const r = Math.min(hw, hh) * 0.22;
    g.beginPath();
    g.moveTo(-hw + r, -hh);
    g.lineTo(hw - r, -hh);
    g.quadraticCurveTo(hw, -hh, hw, -hh + r);
    g.lineTo(hw, hh - r);
    g.quadraticCurveTo(hw, hh, hw - r, hh);
    g.lineTo(-hw + r, hh);
    g.quadraticCurveTo(-hw, hh, -hw, hh - r);
    g.lineTo(-hw, -hh + r);
    g.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    g.closePath();
    g.fill();
    g.stroke();
    return;
  }
  if (type === "triangle") {
    const r = Math.min(hw, hh) * 0.5;
    roundedPoly(g, [
      { x: 0, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ], r);
    g.fill();
    g.stroke();
  }
}

/** Draw the EVALUATED outline polygons of a shape in LOCAL space — each
 *  closed polygon is filled + stroked with the component-configured styles
 *  (solid fills and gradients both come pre-built by the component, so
 *  array instances and fisheye-distorted outlines render with the shape's
 *  authored fill). */
function drawOutlines(g: CanvasRenderingContext2D, polys: readonly VectorPoly[]): void {
  for (const poly of polys) {
    if (poly.points.length < 3) continue;
    g.beginPath();
    const first = poly.points[0];
    g.moveTo(first.x, first.y);
    for (let i = 1; i < poly.points.length; i++) {
      g.lineTo(poly.points[i].x, poly.points[i].y);
    }
    g.closePath();
    g.fill();
    g.stroke();
  }
}

/** The outline provider: the shape's evaluated polygons, or null when the
 *  shape carries no effects (paint the base primitive instead). */
export type BoardOutlineProvider = (itemId: string) => readonly VectorPoly[] | null;

/** The path-construction provider: the shape's authored path type from the
 *  [objprops] store (null = straight — the polygonal base primitives). */
export type BoardPathTypeProvider = (itemId: string) => VectorPathType | null;

/**
 * Build the app's board item painter. `outlines` supplies the evaluated
 * vector-effects geometry per item id (null = no effects → base shape);
 * `pathType` supplies the authored path construction (a "bezier" path
 * paints the rounded-corner base primitives — a pure visual concern, the
 * interaction geometry stays the base polygon).
 */
export function createBoardItemDrawTemplate(
  outlines: BoardOutlineProvider,
  pathType?: BoardPathTypeProvider,
): BoardItemDrawTemplate {
  return {
    drawItem({ g, item }) {
      const polys = outlines(item.id);
      if (polys != null && polys.length > 0) {
        drawOutlines(g, polys);
        return;
      }
      drawShaped(g, item.type, Math.abs(item.width), Math.abs(item.height), pathType?.(item.id) ?? null);
    },
  };
}
