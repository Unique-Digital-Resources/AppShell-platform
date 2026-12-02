/**
 * Reusable UI (vanilla) — Docking content icons
 * ===============================================
 *
 * Inline SVG content-type icons (port of the React `ContentIcon` component and
 * the MODE_ICONS table from multi-mode-ui-docking-system). Same paths, same
 * attribute values — only constructed with `createElementNS` instead of JSX.
 *
 * Architecture position: shared/reusable-ui/vanilla/docking.
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import type { ContentType, DragMode } from "@shared/domain-foundation";
import { svgEl } from "./dom";

/** Shared SVG attributes (identical to the React `common` object). */
const COMMON: Record<string, string> = {
  width: "24",
  height: "24",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "1.6",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
};

/**
 * Build the inline SVG icon for a content type. The returned element is a
 * live `SVGSVGElement` (not attached) — callers append it where the React
 * version rendered `<ContentIcon … />`.
 */
export function contentIcon(type: ContentType, className?: string): SVGSVGElement {
  // createElementNS("…", "svg") yields an SVGSVGElement at runtime; svgEl's
  // generic signature only knows SVGElement, hence the (sound) narrowing cast.
  const svg = svgEl("svg", className ? { ...COMMON, class: className } : COMMON) as SVGSVGElement;
  switch (type) {
    case "chart":
      svg.appendChild(svgEl("path", { d: "M3 3v18h18" }));
      svg.appendChild(svgEl("path", { d: "M7 14l3-4 3 3 5-6" }));
      break;
    case "table":
      svg.appendChild(svgEl("rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }));
      svg.appendChild(svgEl("path", { d: "M3 10h18M9 4v16" }));
      break;
    case "text":
      svg.appendChild(svgEl("path", { d: "M4 6h16M4 12h16M4 18h10" }));
      break;
    case "image":
      svg.appendChild(svgEl("rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }));
      svg.appendChild(svgEl("circle", { cx: "9", cy: "10", r: "2" }));
      svg.appendChild(svgEl("path", { d: "M21 16l-5-5-8 7" }));
      break;
    case "panel":
      svg.appendChild(svgEl("rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }));
      svg.appendChild(svgEl("path", { d: "M3 9h18" }));
      break;
    case "group":
      svg.appendChild(svgEl("rect", { x: "3", y: "3", width: "8", height: "8", rx: "1.5" }));
      svg.appendChild(svgEl("rect", { x: "13", y: "3", width: "8", height: "8", rx: "1.5" }));
      svg.appendChild(svgEl("rect", { x: "3", y: "13", width: "8", height: "8", rx: "1.5" }));
      svg.appendChild(svgEl("rect", { x: "13", y: "13", width: "8", height: "8", rx: "1.5" }));
      break;
    case "track-editor":
      // timeline: track rows + keyframe diamonds + a playhead
      svg.appendChild(svgEl("path", { d: "M3 5h18" }));
      svg.appendChild(svgEl("path", { d: "M3 12h18" }));
      svg.appendChild(svgEl("path", { d: "M3 19h18" }));
      svg.appendChild(svgEl("path", { d: "M9 3v4" }));
      svg.appendChild(svgEl("path", { d: "M15 10v4" }));
      svg.appendChild(svgEl("path", { d: "M6 17v4" }));
      break;
    case "board":
      // 2D canvas: frame with a circle + triangle + rect inside
      svg.appendChild(svgEl("rect", { x: "3", y: "3", width: "18", height: "18", rx: "2" }));
      svg.appendChild(svgEl("circle", { cx: "9", cy: "9", r: "3" }));
      svg.appendChild(svgEl("path", { d: "M17 6l3 5h-6z" }));
      svg.appendChild(svgEl("rect", { x: "7", y: "15", width: "10", height: "4", rx: "1" }));
      break;
    case "board-tools":
      // zoom/fit controls: magnifier over a frame
      svg.appendChild(svgEl("rect", { x: "3", y: "3", width: "13", height: "13", rx: "2" }));
      svg.appendChild(svgEl("path", { d: "M6 9.5h7M9.5 6v7" }));
      svg.appendChild(svgEl("path", { d: "M15.5 15.5L21 21" }));
      break;
    case "world-map":
      // globe: circle + meridians
      svg.appendChild(svgEl("circle", { cx: "12", cy: "12", r: "9" }));
      svg.appendChild(svgEl("path", { d: "M3 12h18" }));
      svg.appendChild(svgEl("path", { d: "M12 3c3 3.5 3 14 0 18M12 3c-3 3.5-3 14 0 18" }));
      break;
    case "geo-lists":
      // cascading lists
      svg.appendChild(svgEl("rect", { x: "3", y: "4", width: "5", height: "16", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "10", y: "4", width: "5", height: "16", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "17", y: "4", width: "4", height: "16", rx: "1" }));
      break;
    case "period-calendar":
      // calendar with a marked period band
      svg.appendChild(svgEl("rect", { x: "3", y: "5", width: "18", height: "16", rx: "2" }));
      svg.appendChild(svgEl("path", { d: "M3 10h18M8 3v4M16 3v4" }));
      svg.appendChild(svgEl("rect", { x: "7", y: "14", width: "9", height: "3", rx: "1" }));
      break;
    case "kanban":
      // three columns with cards
      svg.appendChild(svgEl("rect", { x: "3", y: "4", width: "5", height: "16", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "9.5", y: "4", width: "5", height: "16", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "16", y: "4", width: "5", height: "16", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "4", y: "7", width: "3", height: "3", rx: "0.5" }));
      svg.appendChild(svgEl("rect", { x: "10.5", y: "11", width: "3", height: "3", rx: "0.5" }));
      svg.appendChild(svgEl("rect", { x: "17", y: "15", width: "3", height: "3", rx: "0.5" }));
      break;
    case "gantt":
      // phase bars on rows
      svg.appendChild(svgEl("path", { d: "M3 7h9M8 12h10M5 17h7" }));
      svg.appendChild(svgEl("rect", { x: "4", y: "5.5", width: "7", height: "3", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "9", y: "10.5", width: "8", height: "3", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "6", y: "15.5", width: "5", height: "3", rx: "1" }));
      break;
    case "table-editor":
      // spreadsheet: header row + cell grid
      svg.appendChild(svgEl("rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }));
      svg.appendChild(svgEl("path", { d: "M3 9h18M3 14h18M9 4v16M15 4v16" }));
      break;
    case "scene-3d":
      // 3D viewport: perspective cube over a ground grid
      svg.appendChild(svgEl("path", { d: "M12 3l8 4.5v9L12 21l-8-4.5v-9z" }));
      svg.appendChild(svgEl("path", { d: "M12 3v9m0 0l8-4.5M12 12L4 7.5" }));
      svg.appendChild(svgEl("path", { d: "M4 16.5l8 4.5 8-4.5" }));
      break;
    case "scene-tree":
      // outliner: hierarchy of nodes
      svg.appendChild(svgEl("rect", { x: "3", y: "4", width: "5", height: "4", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "12", y: "10", width: "5", height: "4", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "12", y: "17", width: "5", height: "4", rx: "1" }));
      svg.appendChild(svgEl("path", { d: "M5.5 8v10.5H12M5.5 12H12" }));
      break;
    case "scene-modifiers":
      // modifier stack: stacked effect cards with a sparkle
      svg.appendChild(svgEl("rect", { x: "4", y: "3", width: "16", height: "5", rx: "1.5" }));
      svg.appendChild(svgEl("rect", { x: "4", y: "10", width: "16", height: "5", rx: "1.5" }));
      svg.appendChild(svgEl("rect", { x: "4", y: "17", width: "11", height: "4", rx: "1.5" }));
      svg.appendChild(svgEl("path", { d: "M18 19v-2.5M16.75 17.75h2.5" }));
      break;
    case "vector-effects":
      // vector effects: a shape distorted by bulge arcs
      svg.appendChild(svgEl("rect", { x: "3", y: "5", width: "12", height: "12", rx: "2" }));
      svg.appendChild(svgEl("path", { d: "M15 5c4 1.5 6 4 6 6s-2 4.5-6 6" }));
      svg.appendChild(svgEl("circle", { cx: "9", cy: "11", r: "2" }));
      break;
    case "builder-graph":
      // the application builder's graph: two node boxes + a connecting wire
      svg.appendChild(svgEl("rect", { x: "3", y: "4", width: "7", height: "5", rx: "1.5" }));
      svg.appendChild(svgEl("rect", { x: "14", y: "15", width: "7", height: "5", rx: "1.5" }));
      svg.appendChild(svgEl("path", { d: "M10 9c4 0 4 6 4 6" }));
      svg.appendChild(svgEl("circle", { cx: "10", cy: "9", r: "1.2" }));
      break;
    case "builder-palette":
      // the node palette: a grid of shape slots
      svg.appendChild(svgEl("rect", { x: "3", y: "3", width: "7", height: "7", rx: "1.5" }));
      svg.appendChild(svgEl("circle", { cx: "17.5", cy: "6.5", r: "3.2" }));
      svg.appendChild(svgEl("path", { d: "M3 17l4-4 3 3-4 4z" }));
      svg.appendChild(svgEl("rect", { x: "15", y: "15", width: "6", height: "6", rx: "1.5" }));
      break;
    case "builder-inspector":
      // the node inspector: a labeled list with sliders
      svg.appendChild(svgEl("path", { d: "M4 6h3M4 12h3M4 18h3" }));
      svg.appendChild(svgEl("path", { d: "M9 6h11M9 12h11M9 18h11" }));
      svg.appendChild(svgEl("circle", { cx: "14.5", cy: "6", r: "1.6" }));
      svg.appendChild(svgEl("circle", { cx: "17.5", cy: "12", r: "1.6" }));
      svg.appendChild(svgEl("circle", { cx: "12.5", cy: "18", r: "1.6" }));
      break;
  }
  return svg;
}

/** Badge glyphs for the three drag modes (mode badge + toasts). */
export const MODE_ICONS: Record<DragMode, string> = {
  insert: "⬡",
  tab: "⊞",
  embed: "⊟",
};
