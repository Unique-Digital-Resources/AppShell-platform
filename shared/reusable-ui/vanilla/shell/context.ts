/**
 * Reusable UI (vanilla) — Shell Context
 * ======================================
 *
 * The integration contract for the application shell components (menu bar,
 * command palette, settings panel, context menu, keyboard shortcuts, status
 * footer). The application UI Manager implements `ShellContext`; shell
 * components consume it.
 *
 * The shell is the primary demonstration of "one command, multiple
 * interfaces" (spec docs/01 §5): the same registered commands are exposed
 * through the menu bar, the command palette and keyboard shortcuts.
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.1; docs/04 §12.
 */

import type { KeyChord } from "@shared/app-engine";
import type { DockId } from "@shared/domain-foundation";
import type {
  CommandInfo,
  EngineInfo,
  NotificationFeed,
  PluginView,
  SettingDefinition,
  SettingsReader,
  SettingsWriter,
  ThemeInfo,
  ThemeMode,
  ThemeTokenInfo,
  UiComponentInfo,
} from "../contracts";
import type { DockingViewContext } from "../docking/context";

/** One app-registered "add dock" entry for the context menu's Layout
 *  submenu (the app decides which panel content types are dockable and
 *  which command adds each — the shell only renders + executes them). */
export interface LayoutAddition {
  label: string;
  commandId: string;
  /** Optional command payload (e.g. the right-clicked dock as the insert
   *  target for the new panel). */
  data?: unknown;
  /** Optional CATEGORY — additions sharing a group render as one nested
   *  submenu inside the context menu's Layout flyout (e.g. "Colors", "3D",
   *  "Vector"); ungrouped additions stay flat rows. */
  group?: string;
}

/** One CROSS-DOCK relation command: the CURRENTLY SELECTED item processed
 *  / revealed through ANOTHER dock (the context menu's third main
 *  category — "the relations between other docks for the same selected
 *  item as a processing item"). */
export interface ContextualRelationEntry {
  label: string;
  commandId: string;
  /** Optional command payload (e.g. the reveal target). */
  data?: unknown;
  disabled?: boolean;
}

/** The relations section: what can happen to the selected item in the
 *  app's OTHER docks. */
export interface ContextualRelationsSection {
  /** The submenu label (e.g. "Process in other docks"). */
  header: string;
  entries: ContextualRelationEntry[];
}

/** The multi-APPLICATION switcher: a deployment may host several
 *  applications over the same app engine + docking shell (e.g. a graphics
 *  editor and a team-tasks app). The shell renders an "Application" menu
 *  from this; switching navigates to the target application's own page
 *  route (each application is its own document).
 *
 *  Omit the hook (or return null) to hide the menu — single-app
 *  deployments are unaffected. */
export interface AppSwitcherInfo {
  /** The currently running application's id. */
  currentId: string;
  /** Every mountable application (id + display label). */
  apps: ReadonlyArray<{ id: string; label: string }>;
  /** Switch to another application (no-op for the current id). */
  switchTo(id: string): void;
}

export interface ShellContext {
  /** The docking view contract (for the workspace surface). */
  view(): DockingViewContext;

  // ---- command surfaces ----
  /** All registered commands (palette, menus, shortcut help). */
  commands(): CommandInfo[];
  /** Execute a registered command by id (single execution path). */
  executeCommand(commandId: string, data?: unknown): void;
  /** Raw shortcut bindings for keyboard event matching (input handling
   *  is a UI service; the registry data comes from the app engine's
   *  public contract). */
  shortcutBindings(): { chord: KeyChord; commandId: string }[];

  // ---- contextual commands ----
  /** The content type of the currently focused dock ("board" /
   *  "track-editor" / …), resolving through tabs groups to their active
   *  tab. Null when no dock is focused or the focus has no single content
   *  (e.g. a plain row/col group). Contextual commands (see
   *  {@link commandContext}) are only available while this matches. */
  activeContext(): string | null;
  /** The content context a command requires, or null when the command is
   *  always available. */
  commandContext(commandId: string): string | null;

  /** The application's CURRENT SELECTION as a contextual command section —
   *  app-defined commands related to the selected object's properties that
   *  apply ACROSS environments (right-clicking a selected board item or a
   *  selected layer offers the same property commands). Null = no selection
   *  (the section is omitted). */
  selectionSection?(): { header: string; commandIds: string[] } | null;

  /** The CROSS-DOCK RELATIONS section — commands that process/reveal the
   *  CURRENTLY SELECTED item through the app's OTHER docks (the universal
   *  context-menu category every application in this deployment provides:
   *  the same selected item is a processing item wherever it appears).
   *  Receives the right-clicked dock id (null when the menu opened without
   *  one); null/omitted result hides the section. */
  relationsSection?(dockId: DockId | null): ContextualRelationsSection | null;

  /** App-provided "add dock" entries for the context menu's Layout submenu
   *  (one per dockable live panel content type: board, track editor,
   *  layers, node graph, color picker, …). Receives the right-clicked dock
   *  id (null when the menu opened without one) so each entry can target
   *  the insert beside it. Omit the hook entirely to hide the additions. */
  layoutAdditions?(dockId: DockId | null): LayoutAddition[];

  /** The multi-application switcher (null/omitted in single-app
   *  deployments hides the shell's "Application" menu). */
  appSwitcher?(): AppSwitcherInfo | null;

  /** The app's registered reusable UI COMPONENTS — the settings panel's UI
   *  Components tab: a selection list (icon + name + use-case subtitle)
   * whose content pane shows each component's preview + its options (the
   * setting keys it owns). Omitted/empty hides the tab. */
  uiComponents?(): UiComponentInfo[];

  /** The NOTIFICATION + LOG feed — the status footer's notification center
   *  (bell + unread badge + the popover listing notifications and the log
   *  tail). Omitted/null hides the bell. The app engine's
   *  NotificationService/LogService back this. */
  notifications?(): NotificationFeed | null;

  /** The installed PLUGINS — the settings panel's Plugins tab: one
   *  COLLAPSIBLE box per plugin (name + version + enable switch + its own
   *  settings rows). Omitted/empty hides the tab. Backed by the app
   *  engine's PluginRegistry. */
  plugins?(): PluginView[];

  /** Rebind a command's keyboard shortcut (the Shortcuts settings tab):
   *  `chord` = null CLEARS the command's bindings; a chord already bound to
   *  another command is displaced (that command loses it). Returns false
   *  when the command is unknown. Persists the override set. */
  setShortcutBinding?(commandId: string, chord: KeyChord | null): boolean;
  /** Reset EVERY command's shortcut to its registered default (clears all
   *  overrides + the persisted override map). */
  resetShortcutBindings?(): void;

  // ---- status read model ----
  engineInfo(): EngineInfo;

  // ---- themes ----
  themes(): ThemeInfo[];
  activeThemeId(): string;
  setTheme(id: string): void;
  /** The global appearance mode ("dark" | "light"). Themes render their
   *  variant for it when they carry one. */
  themeMode(): ThemeMode;
  /** Switch the global appearance mode (live + persisted). */
  setThemeMode(mode: ThemeMode): void;
  /** Editable tokens of the ACTIVE theme with their effective values
   *  (built-in + user customizations). Drives the theme editor. */
  themeTokens(): ThemeTokenInfo[];
  /** Customize one token on the active theme (live + persisted). Color
   *  tokens take a CSS color string ("#rrggbb" or "rgba(…)"), number tokens
   *  take px values. */
  setThemeToken(key: string, value: string | number): void;
  /** Remove one token's customization (back to the theme's built-in). */
  resetThemeToken(key: string): void;
  /** Remove every customization on the active theme. */
  resetThemeCustomizations(): void;
  /** True while the active theme carries user customizations. */
  hasThemeCustomizations(): boolean;

  // ---- settings ----
  settings(): SettingsReader;
  settingsWriter(): SettingsWriter;
  settingsDefinitions(): SettingDefinition[];
  settingsSnapshot(): Record<string, string>;

  // ---- shell ui state ----
  isPaletteOpen(): boolean;
  setPaletteOpen(open: boolean): void;
  isSettingsOpen(): boolean;
  setSettingsOpen(open: boolean): void;

  // ---- navigation ----
  /** Leave the application view; return to the website home view. */
  navigateToWebsite(): void;

  // ---- subscriptions ----
  /** Notified for any state the shell renders from (commands, engine
   *  info, theme, settings, palette/settings open state). */
  onStateChange(cb: () => void): () => void;
  /** Notified when settings or the active theme changed (re-render hint). */
  onSettingsChange(cb: () => void): () => void;
}
