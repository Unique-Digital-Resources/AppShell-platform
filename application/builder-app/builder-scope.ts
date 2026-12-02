/**
 * Application Builder — the FOCUSED command scope
 * =================================================
 * The builder app's command scope (the same FocusedAppScope contract the
 * vector studio introduced): what stays listed on the user-facing command
 * surfaces (context menu, command palette, shortcut display) — the shell
 * machinery (App / Docking / Document), the Builder family (the palette's
 * data-driven add-node route is hidden but its category stays in scope)
 * and the Graph family (graph.fit — the graph dock's own foundation
 * commands). The graphics app's Board / Layers / Colors / Scene 3D /
 * Animation / Timeline / Audio / Vector Effects families never list in
 * the builder; the handlers keep working (the engines still run).
 *
 * Architecture position: application/builder-app (application-specific
 * composition config; the shared FocusedAppScope type lives with its
 * first consumer in application/vector-app/vector-scope.ts).
 * Spec: docs/02-formal-architecture-specification.md §5.4, §8.
 */

import { type FocusedAppScope } from "../vector-app/vector-scope";

/** The builder's scope — the three builder docks and their commands. */
export const BUILDER_APP_SCOPE: FocusedAppScope = {
  // the app's whole dock set: the application graph, the node palette and
  // the node inspector (nothing else docks, nothing else reveals)
  contentTypes: ["builder-graph", "builder-palette", "builder-inspector"],

  // in-scope command categories: the shell machinery (App / Docking /
  // Document) + the Builder family + the Graph family (graph.fit belongs
  // to the graph dock's own foundation commands).
  // Out: Board, Layers, Colors, Scene 3D, Animation, Timeline, Audio,
  // Vector Effects, Item, Selection — the graphics app's families.
  categories: ["App", "Docking", "Document", "Builder", "Graph"],

  // category-excluded commands that still belong to the builder: none —
  // the Builder family's one route (builder.add-node) is category-scoped.
  commandIds: [],
};
