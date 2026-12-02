/**
 * Reusable UI — shared integration contracts (vanilla implementation)
 * =================================================================
 *
 * Framework-independent contracts through which reusable UI components
 * receive their data and behavior. The application's UI Manager implements
 * them; reusable components only consume them.
 *
 * Architecture position: shared/reusable-ui (reusable presentation contracts).
 * Spec: docs/02-formal-architecture-specification.md §14.3 (Reusable UI
 * Boundaries), §9 (Communication Contracts), §18 (UI Integration Contract).
 *
 * These interfaces must not import anything from `application/` — the
 * contract is owned by the UI boundary so that applications depend on the
 * reusable package, never the other way around (dependency inversion).
 */

import type { ThemeColors } from "./docking/themes";

/** Read-only access to application configuration values (UI settings). */
export interface SettingsReader {
  getBool(key: string, fallback: boolean): boolean;
  getNumber(key: string, fallback: number): number;
  getString(key: string, fallback: string): string;
}

/** Write access to application configuration values (settings panel). */
export interface SettingsWriter {
  set(key: string, value: string | number | boolean): void;
  reset(): void;
}

/** A command as presented on visual command surfaces (palette, menus). */
export interface CommandInfo {
  id: string;
  name: string;
  description: string;
  category: string;
  /** Optional SUB-CATEGORY for hierarchical menu surfaces: commands of one
   *  context that share a menuGroup render together as a NESTED submenu
   *  inside their category flyout (e.g. the 3D context's "Add Object" /
   *  "Views" / "Gizmo" groups). Undefined = flat row in the flyout. */
  menuGroup?: string;
  /** Content context (a docking ContentType) the command requires; commands
   *  with a context are only offered while a dock of that content type is
   *  focused. Undefined = always available. */
  context?: string;
  /** Display chord, e.g. "Ctrl+K" (from the shortcut registry). */
  shortcut?: string;
  /** Data-driven route (argument carried in the command input) — offered on
   *  surfaces that pass data (the layers panel), hidden from the palette. */
  hidden?: boolean;
}

/** Runtime status read model (footer / status bar). */
export interface EngineInfo {
  runtimeState: string;
  historyPosition: number;
  historyCount: number;
  commandCount: number;
  themeCount: number;
  shortcutCount: number;
  isDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * Appearance mode of a theme. The BUILTIN modes are "dark" and "light", but
 * a theme may also carry USER-DEFINED modes (the theme editor's "Add mode" —
 * arbitrary ids with their own label + full palette), so the mode is an open
 * string. The theme registry validates mode ids against the active theme's
 * mode list and falls back to its base mode when a persisted id is stale.
 */
export type ThemeMode = string;

/** Theme descriptor as presented in the settings panel. Carries the theme's
 * own colors so each theme card can render a preview that reflects the
 * theme's design (palette groups, font, radius, spacing) — not just the
 * active theme's variables. */
export interface ThemeInfo {
  id: string;
  name: string;
  description?: string;
  /** Appearance modes the theme provides (builtin "dark"/"light" plus any
   *  user-defined modes). */
  modes: ThemeMode[];
  /** Display label per mode id (builtin "Dark"/"Light"; the user-defined
   *  modes' own labels) — mode toggles render these instead of raw ids. */
  modeLabels?: Record<string, string>;
  /** Preview colors: the current-mode built-in colors, with the ACTIVE
   *  theme's user customizations applied when the theme is active. */
  colors: ThemeColors;
  /** Built-in colors of the light variant (absent = no light mode). */
  lightColors?: ThemeColors;
  /** Built-in colors of the dark variant (absent = no dark variant — the
   *  base `colors` are the dark set). */
  darkColors?: ThemeColors;
}

/** One editable theme token as presented in the settings panel's Theme tab
 *  (an effective value of the ACTIVE theme — built-in value + the user's
 *  customization when present). */
export interface ThemeTokenInfo {
  /** ThemeColors key, e.g. "background" or "boardAccent". */
  key: string;
  /** Human label, e.g. "Board accent". */
  label: string;
  /** Edit-group label, e.g. "Board editor". */
  group: string;
  /** "color" values are CSS colors (hex or rgba()); "number" values are px;
   *  "string" values are free text (font stacks). */
  type: "color" | "number" | "string";
  /** Effective value as a string (numbers stringified). */
  value: string;
  /** True while the user customized this token on the active theme. */
  customized: boolean;
}

/** One settings property definition as presented in the settings panel. */
export interface SettingDefinition {
  name: string;
  description: string;
  default: string;
  /** Enumerated values — the settings surface renders a select control
   *  offering exactly these values (optional). */
  options?: readonly string[];
  /** Numeric minimum (stringified, as stored) — number inputs clamp to it. */
  min?: string;
  /** Numeric maximum (stringified, as stored) — number inputs clamp to it. */
  max?: string;
  /** DELAYED FEATURE flag — the row renders darkened + disabled + badged
   *  "Delayed" (the feature is planned but not shipped yet). */
  delayed?: boolean;
}

/** One registered reusable UI component as presented in the settings
 *  panel's UI Components tab: icon + name + use-case subtitle, the setting
 *  keys it owns (rendered as its options) and a PREVIEW builder that
 *  reflects the current settings (re-invoked whenever they change). */
export interface UiComponentInfo {
  /** Stable component id (also the settings-panel selection key). */
  id: string;
  /** Name / main title. */
  label: string;
  /** Use-case subtitle (what the component is for). */
  subtitle: string;
  /** Inline SVG glyph (16–18px, currentColor). */
  icon: string;
  /** SettingDefinition names this component owns — its options rows. */
  settingsKeys: readonly string[];
  /** Mount the component's preview into `host`; returns a disposer. */
  buildPreview(host: HTMLElement): () => void;
  /** The DOCKING SURFACE's own entry: its settings live in the settings
   *  panel's Docking tab (which renders its preview sticky above the rows),
   *  and it is EXCLUDED from the UI Components selection list — the docking
   *  UI is the workspace itself, not one of the components embedded in it. */
  isDockingSurface?: boolean;
}

/* ==================================================================== */
/* Notifications & logs (the shell's notification center)              */
/* ==================================================================== */

/** One user-facing notification as the shell renders it. */
export interface ShellNotification {
  id: string;
  level: "info" | "success" | "warning" | "error";
  title: string;
  message?: string;
  source: string;
  timestamp: number;
}

/** One developer-facing log record as the shell renders it. */
export interface ShellLogRecord {
  id: string;
  level: "debug" | "info" | "warn" | "error";
  category: string;
  source: string;
  message: string;
  timestamp: number;
}

/** The notification + log feed the status footer's notification center
 *  renders (the app engine's NotificationService/LogService adapted to the
 *  shell contract). Omitting the hook hides the bell entirely. */
export interface NotificationFeed {
  notifications(): readonly ShellNotification[];
  unreadCount(): number;
  markAllSeen(): void;
  clearNotifications(): void;
  logs(): readonly ShellLogRecord[];
  clearLogs(): void;
  onFeedChange(cb: () => void): () => void;
}

/* ==================================================================== */
/* Plugins (the settings panel's Plugins tab)                           */
/* ==================================================================== */

/** One plugin setting as the Plugins tab renders it (the plugin's own
 *  settings — the accessibility checklist rows, threshold selects, …). */
export interface PluginSettingView {
  key: string;
  label: string;
  description?: string;
  type: "bool" | "number" | "string" | "select";
  options?: string[];
  value: string;
  setValue(value: string): void;
}

/** One installed plugin as the Plugins tab renders it (the collapsible
 *  box: header with enable switch, body with description + settings). */
export interface PluginView {
  id: string;
  name: string;
  version: string;
  description?: string;
  enabled: boolean;
  setEnabled(on: boolean): void;
  settings(): readonly PluginSettingView[];
}
