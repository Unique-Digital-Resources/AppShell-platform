/**
 * Vector Application — the FOCUSED composition config
 * ====================================================
 * The third application over the SAME app engine, docking shell, theming,
 * command system and document machinery as the graphics editor — a MORE
 * FOCUSED VECTOR APP: exactly FOUR docks, all vector-only — the vector
 * board (the drawing canvas), the layers editor, the vector effects stack
 * editor and the vector tools strip — and ONLY their related commands (the
 * focused command scope in vector-scope.ts keeps every other surface — the
 * context menu, the command palette, the selection/relations/layout
 * sections — free of the graphics app's 3D, color, timeline, graph and
 * object-property entries).
 *
 * This module holds only the FOCUSED-APP configuration the composition
 * consumes (createWebApplication opts): the four-dock [docking] seed, the
 * per-application document storage key and the floating dev panel's
 * restricted add-panel presets.
 *
 * Architecture position: application/vector-app (application-specific
 * composition config).
 * Spec: docs/02-formal-architecture-specification.md §5.4; the binding
 * docking rules live on the website's Documentation page — "UI Docking
 * System Rules & Specs".
 */

import type { DockTreeAddPreset } from "@shared/reusable-ui/vanilla/docking/dock-tree-editor";

/**
 * The vector studio's dock tree — exactly FOUR vector-only docks: the
 * layers editor on the left, the vector board as the flexible majority
 * center, and the vector effects stack + the BOARD TOOLS strip stacked on
 * the right (the tools dock lays out as ONE horizontal/vertical line based
 * on the dock's dimensions; see board-tools-panel). The tools dock's label
 * reads "Board Tools" — its commands (selection / align / distribute /
 * justify / grid / minimap / zoom / fit) are the board foundation's own,
 * not vector-specific tooling.
 */
export const VECTOR_DOCK_LAYOUT = `col {
  row {
    panel "Layers" layers min:220x0 grow:2
    panel "Vector Board" board min:360x280 grow:5
    col {
      panel "Vector Effects" vector-effects min:220x0 grow:2
      panel "Board Tools" board-tools min:132x0 grow:1
    }
  }
}`;

/**
 * The vector studio's own persisted-document key (never the graphics app's).
 * Versioned (`_v2`): the first seed carried only two docks (board + tools);
 * the four-dock definition supersedes it — a persisted pre-v2 document is
 * not migrated, it re-seeds fresh (the app is focused; the seed IS its
 * layout contract).
 */
export const VECTOR_DOCUMENT_KEY = "vector_document_v2";

/** The floating dev panel's add-panel grid — the vector studio's docks only. */
export const VECTOR_PANEL_PRESETS: DockTreeAddPreset[] = [
  { label: "Vector Board", contentType: "board", minW: 320, minH: 260 },
  { label: "Layers", contentType: "layers", minW: 220, minH: 0 },
  { label: "Vector Effects", contentType: "vector-effects", minW: 220, minH: 0 },
  { label: "Board Tools", contentType: "board-tools", minW: 132, minH: 0 },
];
