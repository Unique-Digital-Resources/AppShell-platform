/**
 * Vector Application — the FOCUSED command scope
 * ================================================
 * A focused application (the vector studio) lists ONLY its own docks'
 * related commands on every command surface: the context menu (the dock /
 * selection / relations / layout sections), the command palette and the
 * shortcut display. The graphics app's 3D, color, timeline, node-graph and
 * object-property commands never appear — the engines still run (the same
 * shared document machinery), the commands still register (internal
 * callers keep working), but the USER-FACING listings filter through this
 * scope.
 *
 * The scope is consumed by the web composition (createWebApplication opts.
 * commandScope) which applies it to the app-provided contextual sections
 * and passes it as the UI Manager's command filter.
 *
 * Architecture position: application/vector-app (application-specific
 * composition config).
 * Spec: docs/02-formal-architecture-specification.md §5.4, §8.
 */

/**
 * A focused app's command scope: what stays visible on the command
 * surfaces. Everything the scope does not allow is hidden from the context
 * menu, the command palette and the shortcut display (handlers keep
 * working — only the listings filter).
 */
export interface FocusedAppScope {
  /** The app's dock content types (the app's whole allowed dock set). */
  readonly contentTypes: readonly string[];
  /** Command categories that stay in scope; null = every category. */
  readonly categories: readonly string[] | null;
  /**
   * Explicit per-command-id allow-list — commands whose CATEGORY is out of
   * scope but which belong to this app's four docks (e.g. the selection
   * family's vector-only reveal entries). Null = none.
   */
  readonly commandIds: readonly string[] | null;
}

/** The vector studio's scope — the four vector docks and their commands. */
export const VECTOR_APP_SCOPE: FocusedAppScope = {
  // the app's whole dock set: the board, the layers editor, the vector
  // effects stack editor and the vector tools strip (nothing else docks,
  // nothing else reveals)
  contentTypes: ["board", "layers", "vector-effects", "board-tools"],

  // in-scope command categories: the shell machinery (App / Docking /
  // Document) + the vector family (Board / Layers / Vector Effects / Item).
  // Out: Colors, Scene 3D, Animation, Timeline, Audio, Graph, Object
  // Properties — the graphics app's families, never listed in the studio.
  categories: ["App", "Docking", "Document", "Board", "Layers", "Vector Effects", "Item"],

  // category-excluded commands that still belong to the studio: the vector
  // family's cross-dock reveal entries (the Selection category's other
  // reveals — 3D viewport, color wheel, node graph — stay out)
  commandIds: ["reveal.in-layers", "reveal.in-vector-effects"],
};

/** Is the command (id + category) inside the focused app's scope? */
export function commandInScope(
  scope: FocusedAppScope,
  command: { id: string; category: string },
): boolean {
  if (scope.commandIds?.includes(command.id)) return true;
  if (scope.categories != null && !scope.categories.includes(command.category)) return false;
  return true;
}
