/**
 * Application Builder — the FOCUSED composition config
 * ====================================================
 * The fourth application over the SAME app engine, docking shell, theming,
 * command system and document machinery as the graphics editor — a UI
 * APPLICATIONS BUILDER: exactly THREE docks, all builder-only — the
 * Application Graph (the nodes-graph editor over the builder's own node
 * kinds), the Node Palette (the kind catalog by category) and the Node
 * Inspector (the selected node's identity/payload/connections editor) —
 * with the focused command scope in builder-scope.ts keeping every other
 * surface free of the graphics app's families.
 *
 * This module holds only the FOCUSED-APP configuration the composition
 * consumes (createWebApplication opts): the three-dock [docking] seed, the
 * per-application document storage key, the floating dev panel's
 * restricted add-panel presets and the fresh-install GRAPH SEED hook.
 *
 * Architecture position: application/builder-app (application-specific
 * composition config).
 * Spec: docs/02-formal-architecture-specification.md §5.4; the binding
 * docking rules live on the website's Documentation page — "UI Docking
 * System Rules & Specs".
 */

import type { DockTreeAddPreset } from "@shared/reusable-ui/vanilla/docking/dock-tree-editor";

/**
 * The builder's dock tree — exactly THREE builder-only docks: the
 * Application Graph as the flexible majority center, and the Node Palette +
 * Node Inspector stacked on the right.
 */
export const BUILDER_DOCK_LAYOUT = `col {
  row {
    panel "Application Graph" builder-graph min:360x280 grow:5
    col {
      panel "Node Palette" builder-palette min:220x0 grow:2
      panel "Node Inspector" builder-inspector min:220x0 grow:2
    }
  }
}`;

/**
 * The builder's own persisted-document key (never the graphics app's, nor
 * the vector studio's). Unversioned first seed — the three-dock definition
 * IS the app's layout contract.
 */
export const BUILDER_DOCUMENT_KEY = "builder_document";

/** The floating dev panel's add-panel grid — the builder's docks only. */
export const BUILDER_PANEL_PRESETS: DockTreeAddPreset[] = [
  { label: "Application Graph", contentType: "builder-graph", minW: 360, minH: 280 },
  { label: "Node Palette", contentType: "builder-palette", minW: 220, minH: 0 },
  { label: "Node Inspector", contentType: "builder-inspector", minW: 220, minH: 0 },
];
