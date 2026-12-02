/**
 * Application Domain Engine — Seed Layout
 * =========================================
 * Builds the default docking layout the application boots with. The seed is
 * pure domain data (a `DockLayout` value) — it contains no UI, DOM, or engine
 * references so it can be used by any composition (web, headless, tests).
 *
 * Tree (ids d1..d7, counter ends at 7):
 *
 *   col (d7)
 *   ├── row (d6)
 *   │   ├── panel "Animation"  track-editor  (d1)  — live content component
 *   │   └── panel "Board"      board         (d2)  — live content component
 *   └── row (d5)
 *       ├── panel "Chart"      chart         (d3)
 *       └── panel "Notes"      text          (d4)
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine owns
 * application-specific data models).
 *
 * Ported from the reference implementation `src/lib/app/store.ts`
 * (`createSeedLayout`); the two live-content panels (animation track editor
 * and 2D board) were added when those components were ported.
 */

import type { DockLayout, DockNode } from "@shared/domain-foundation";

/** Build the default seed layout.
 *
 *  Per-dock minimum sizes (minW/minH) demonstrate the per-dock sizing props:
 *  the two live-editor panels carry larger minimums than the general dock
 *  minimum; 0 = inherit the docking system's general minimum (see the
 *  DockingRootOptions sizing props). */
export function createSeedLayout(): DockLayout {
  let n = 0;
  const id = () => `d${++n}`;
  const animation: DockNode = { id: id(), type: "panel", flexGrow: 1, minW: 320, minH: 240, collapsed: false, label: "Animation", contentType: "track-editor" };
  const board: DockNode = { id: id(), type: "panel", flexGrow: 1, minW: 280, minH: 240, collapsed: false, label: "Board", contentType: "board" };
  const chart: DockNode = { id: id(), type: "panel", flexGrow: 1, minW: 0, minH: 0, collapsed: false, label: "Chart", contentType: "chart" };
  const text: DockNode = { id: id(), type: "panel", flexGrow: 1, minW: 0, minH: 0, collapsed: false, label: "Notes", contentType: "text" };
  const topRow: DockNode = { id: id(), type: "row", flexGrow: 1, minW: 0, minH: 0, collapsed: false, children: [animation, board], label: null, contentType: "group" };
  const bottomRow: DockNode = { id: id(), type: "row", flexGrow: 1, minW: 0, minH: 0, collapsed: false, children: [chart, text], label: null, contentType: "group" };
  const root: DockNode = { id: id(), type: "col", flexGrow: 1, minW: 0, minH: 0, collapsed: false, children: [topRow, bottomRow], label: null, contentType: "group" };
  return { root, nextId: n };
}
