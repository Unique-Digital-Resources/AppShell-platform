/**
 * Reusable UI (vanilla) — Settings Panel
 * =======================================
 *
 * Port of docking-clone `src/components/shell/SettingsDialog.tsx` (shadcn
 * dialog + tabs) to pure DOM, widened and restructured around a VERTICAL
 * tab rail — one tab per section, each with an icon and a label:
 *
 *   - Theme   — rich theme cards whose design REFLECTS each theme (mini
 *               mockup, palette plate groups Branding / System, font,
 *               radius, padding, margin), a dark/light mode toggle for
 *               themes that ship both variants, and the THEME EDITOR: every
 *               token of the active theme (branding, system, typography &
 *               shape, panel dots, board editor, track editor) is editable
 *               live — color swatches (with alpha for rgba tokens), number
 *               inputs for px tokens, text inputs for font stacks,
 *               per-token + whole-theme reset.
 *   - Docking — the docking-system `ui.*` settings (minimums, floats,
 *               embeds, overlays, dev panel, connection dots).
 *   - General — application-wide `ui.*` settings (animation, density).
 *
 * All reads go through the ShellContext read models and all writes through
 * `ctx.settingsWriter()` / the theme-editing methods — changes apply live
 * and re-render/sync the panel. The body is its own scroller (the shell's
 * overlay-scrollbar system covers it).
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (presentation).
 * Spec: docs/02-formal-architecture-specification.md §8.1, §15.
 */

import type { ShellContext } from "./context";
import type {
  PluginSettingView,
  PluginView,
  SettingDefinition,
  ThemeInfo,
  ThemeTokenInfo,
  UiComponentInfo,
} from "../contracts";
import type { KeyChord } from "@shared/app-engine";
import { h, parseSvg } from "./dom";
import { themePreviewDemos, type ComponentDemo } from "../gallery";
import { mountSpinner } from "../controls/spinner";
import { mountDropSelect } from "../controls/drop-select";

/** The settings tabs. */
type SettingsTab = "theme" | "docking" | "components" | "plugins" | "general" | "shortcuts";

/** Tab rail definition — icon + label each. The Components tab renders only
 *  while the app registered reusable UI components (ctx.uiComponents); the
 *  Plugins tab only while the app carries installed plugins (ctx.plugins). */
const TAB_DEFS: {
  tab: SettingsTab;
  label: string;
  icon: string;
  requiresComponents?: boolean;
  requiresPlugins?: boolean;
}[] = [
  {
    tab: "theme",
    label: "Theme",
    icon:
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
      `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      `<rect x="3" y="3" width="7.6" height="7.6" rx="1.8"/>` +
      `<rect x="13.4" y="3" width="7.6" height="7.6" rx="1.8"/>` +
      `<rect x="3" y="13.4" width="7.6" height="7.6" rx="1.8"/>` +
      `<rect x="13.4" y="13.4" width="7.6" height="7.6" rx="1.8"/>` +
      `</svg>`,
  },
  {
    tab: "docking",
    label: "Docking",
    icon:
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
      `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      `<rect x="3" y="4" width="18" height="16" rx="2"/>` +
      `<line x1="9.5" y1="4" x2="9.5" y2="20"/>` +
      `<line x1="9.5" y1="12" x2="21" y2="12"/>` +
      `</svg>`,
  },
  {
    tab: "components",
    label: "UI Components",
    requiresComponents: true,
    icon:
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
      `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      `<path d="M11 3.6a1.6 1.6 0 0 1 2 0l1.2 1.2 1.7-.4a1.6 1.6 0 0 1 1.3 1.5l.1 1.7 1.5.9a1.6 1.6 0 0 1 .4 2.4l-1 1.4.6 1.6a1.6 1.6 0 0 1-1.1 2l-1.6.4-.6 1.6a1.6 1.6 0 0 1-2.2.8L11.6 20l-1.7.4a1.6 1.6 0 0 1-1.7-1.2l-.4-1.6-1.5-.7a1.6 1.6 0 0 1-.6-2.3l.9-1.5-.5-1.6a1.6 1.6 0 0 1 1.2-2l1.6-.4.7-1.5a1.6 1.6 0 0 1 2.2-.7z"/>` +
      `<circle cx="12" cy="11.4" r="2.6"/>` +
      `</svg>`,
  },
  {
    tab: "plugins",
    label: "Plugins",
    requiresPlugins: true,
    icon:
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
      `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      `<path d="M9.3 3.6v3.1a3.2 3.2 0 0 0 0 6.4v3.1"/>` +
      `<path d="M14.7 3.6v3.1a3.2 3.2 0 0 1 0 6.4v3.1"/>` +
      `<path d="M9.3 16.2h5.4V3.6" opacity="0.65"/>` +
      `</svg>`,
  },
  {
    tab: "general",
    label: "General",
    icon:
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
      `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      `<line x1="4" y1="7" x2="20" y2="7"/>` +
      `<line x1="4" y1="12" x2="20" y2="12"/>` +
      `<line x1="4" y1="17" x2="20" y2="17"/>` +
      `<circle cx="9" cy="7" r="2" fill="var(--dock-card)"/>` +
      `<circle cx="15" cy="12" r="2" fill="var(--dock-card)"/>` +
      `<circle cx="7" cy="17" r="2" fill="var(--dock-card)"/>` +
      `</svg>`,
  },
  {
    tab: "shortcuts",
    label: "Shortcuts",
    icon:
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
      `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      `<rect x="3" y="6" width="18" height="12" rx="2.2"/>` +
      `<line x1="7" y1="10" x2="7.6" y2="10"/>` +
      `<line x1="11" y1="10" x2="11.6" y2="10"/>` +
      `<line x1="15" y1="10" x2="15.6" y2="10"/>` +
      `<line x1="7" y1="14" x2="16.6" y2="14"/>` +
      `</svg>`,
  },
];

/** Sun / moon glyphs for the appearance-mode controls. */
const ICON_SUN =
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ` +
  `stroke-linecap="round" aria-hidden="true">` +
  `<circle cx="12" cy="12" r="4.2"/>` +
  `<line x1="12" y1="2.5" x2="12" y2="5"/>` +
  `<line x1="12" y1="19" x2="12" y2="21.5"/>` +
  `<line x1="2.5" y1="12" x2="5" y2="12"/>` +
  `<line x1="19" y1="12" x2="21.5" y2="12"/>` +
  `<line x1="5.2" y1="5.2" x2="7" y2="7"/>` +
  `<line x1="17" y1="17" x2="18.8" y2="18.8"/>` +
  `<line x1="5.2" y1="18.8" x2="7" y2="17"/>` +
  `<line x1="17" y1="7" x2="18.8" y2="5.2"/>` +
  `</svg>`;
const ICON_MOON =
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5a6.8 6.8 0 0 0 9.7 9.7z"/>` +
  `</svg>`;

/** Check glyph — the active theme row's trailing mark (daisyUI-style). */
const ICON_CHECK =
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<polyline points="20 6 9 17 4 12"/>` +
  `</svg>`;

/** Pencil glyph — the theme-name field's trailing mark (daisyUI-style). */
const ICON_PENCIL =
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M12 20h9"/>` +
  `<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>` +
  `</svg>`;

/** Clipboard glyph — the "Copy CSS" button. */
const ICON_CLIPBOARD =
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>` +
  `<rect x="8" y="2" width="8" height="4" rx="1"/>` +
  `</svg>`;

/** The token key → the short label inside its daisyUI-style swatch tile. */
const TOKEN_TILE_LABELS: Readonly<Record<string, string>> = {
  accentInsert: "ci",
  accentTab: "ct",
  accentEmbed: "ce",
  background: "bg",
  backgroundAlt: "alt",
  backgroundMuted: "mut",
  foreground: "fg",
  foregroundMuted: "fg2",
  border: "bdr",
  card: "card",
  headerBackground: "hdr",
  overlayBackground: "ovr",
  dotChart: "chart",
  dotTable: "table",
  dotText: "text",
  dotImage: "image",
  dotPanel: "panel",
  dotGroup: "group",
  boardBackground: "bg",
  boardAccent: "sel",
  boardGrid: "grid",
  boardLattice: "lat",
  trackAccent: "sel",
  trackKeyframe: "kf",
  trackPlayhead: "play",
  trackClip: "clip",
  trackDanger: "dng",
  trackOk: "ok",
};

/** The token key → the `--dock-*` / `--board-*` / `--ate-*` CSS variable it
 *  feeds (the "Copy CSS" export writes these). */
const TOKEN_CSS_VARS: ReadonlyArray<readonly [string, string]> = [
  ["background", "--dock-bg"],
  ["backgroundAlt", "--dock-bg-alt"],
  ["backgroundMuted", "--dock-bg-muted"],
  ["foreground", "--dock-fg"],
  ["foregroundMuted", "--dock-fg-muted"],
  ["border", "--dock-border"],
  ["card", "--dock-card"],
  ["accentInsert", "--dock-ci"],
  ["accentTab", "--dock-ct"],
  ["accentEmbed", "--dock-ce"],
  ["dotChart", "--dock-dot-chart"],
  ["dotTable", "--dock-dot-table"],
  ["dotText", "--dock-dot-text"],
  ["dotImage", "--dock-dot-image"],
  ["dotPanel", "--dock-dot-panel"],
  ["dotGroup", "--dock-dot-group"],
  ["headerBackground", "--dock-header-bg"],
  ["overlayBackground", "--dock-overlay-bg"],
  ["radius", "--dock-radius"],
  ["fontFamily", "--dock-font"],
  ["padding", "--dock-pad"],
  ["margin", "--dock-gap"],
  ["boardBackground", "--board-bg"],
  ["boardAccent", "--board-accent"],
  ["boardGrid", "--board-grid"],
  ["boardLattice", "--board-lattice"],
  ["trackAccent", "--ate-accent"],
  ["trackKeyframe", "--ate-kf"],
  ["trackPlayhead", "--ate-playhead"],
  ["trackClip", "--ate-clip"],
  ["trackDanger", "--ate-danger"],
  ["trackOk", "--ate-ok"],
];

/** Black-or-white text color for the value shown INSIDE a color tile. */
function contrastText(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "var(--dock-fg)";
  const r = parseInt(m[1].slice(0, 2), 16) / 255;
  const g = parseInt(m[1].slice(2, 4), 16) / 255;
  const b = parseInt(m[1].slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.45 ? "rgba(0,0,0,0.82)" : "rgba(255,255,255,0.92)";
}

/** `ui.*` keys owned by the Docking tab (everything else lands in General). */
const DOCKING_TAB_KEYS: ReadonlySet<string> = new Set([
  "ui.drag_hints",
  "ui.drop_overlay_blur",
  "ui.drop_box_padding",
  "ui.level_margin",
  "ui.min_panel_width",
  "ui.min_panel_height",
  "ui.splitter_thickness",
  "ui.float_min_width",
  "ui.float_min_height",
  "ui.embed_zone_min",
  "ui.embed_padding",
  "ui.show_connection_dots",
  "ui.show_dev_panel",
]);

/** Keys never presented as setting rows (owned by the Theme tab / the theme
 *  editor's persistence, or persisted plumbing no row should edit). */
const HIDDEN_KEYS: ReadonlySet<string> = new Set([
  "ui.theme_id",
  "ui.theme_mode",
  "ui.theme_overrides",
  "shortcuts.bindings",
]);

/** Only `ui.*`, `colors.*` and `board.*` keys are user-facing settings (the
 * theme tab owns the hidden ones). The `colors.*` keys render ONLY as the
 * color components' option rows in the UI Components tab; the `board.*` keys
 * ride the General tab (the board component's user-facing options). */
function isVisibleDefinition(def: SettingDefinition): boolean {
  return (
    (def.name.startsWith("ui.") || def.name.startsWith("colors.") || def.name.startsWith("board.")) &&
    !HIDDEN_KEYS.has(def.name)
  );
}

function tabOfDefinition(def: SettingDefinition): SettingsTab {
  if (DOCKING_TAB_KEYS.has(def.name)) return "docking";
  // color-component options live in the UI Components tab (per component)
  if (def.name.startsWith("colors.")) return "components";
  return "general";
}

/** "ui.float_min_width" → "Float min width"; "colors.wheel_shape" →
 *  "Wheel shape"; "board.minimap_visible" → "Minimap visible". */
function humanizeKey(key: string): string {
  const stripped = key
    .replace(/^(ui|colors|board)\./, "")
    .replace(/[_-]+/g, " ")
    .trim();
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

function isBooleanDefinition(def: SettingDefinition): boolean {
  return def.default === "true" || def.default === "false";
}

function isNumericDefinition(def: SettingDefinition): boolean {
  if (isBooleanDefinition(def)) return false;
  if (def.options && def.options.length > 0) return false;
  if (!/^-?\d+(\.\d+)?$/.test(def.default.trim())) return false;
  return /(min|max|blur|padding|duration|size|thickness|spacing|divisions|width|height)/i.test(def.name);
}

/** The STICKY head group of a settings section — the section's real sticky
 *  tops (search bar, preview slot, mode-toggle row, …) pin at the top of
 *  the body scroller as ONE opaque group; everything below scrolls under
 *  it. The sections carry NO main titles anymore (the tab rail already
 *  names each section — sticky titles only ever stacked into each other
 *  and broke the other sticky tops). Returns null when there is nothing
 *  to pin (no empty bar). */
function sectionHead(...children: (HTMLElement | null | undefined)[]): HTMLElement | null {
  const real = children.filter((child): child is HTMLElement => child != null);
  if (real.length === 0) return null;
  const head = h("div", "settings-sticky");
  for (const child of real) head.append(child);
  return head;
}

/* ---- CSS color parsing for the theme editor ---- */

const HEX_RE = /^#([0-9a-f]{6})$/i;
const RGBA_RE = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i;

interface ParsedColor {
  hex: string;
  alpha: number | null;
}

/** `#aabbcc` or `rgba(r,g,b,a)` → `{ hex, alpha }`; null when unparseable. */
function parseCssColor(value: string): ParsedColor | null {
  const v = value.trim();
  const hex = HEX_RE.exec(v);
  if (hex) return { hex: `#${hex[1].toLowerCase()}`, alpha: null };
  const rgba = RGBA_RE.exec(v);
  if (rgba) {
    const r = Math.max(0, Math.min(255, Math.round(Number(rgba[1]))));
    const g = Math.max(0, Math.min(255, Math.round(Number(rgba[2]))));
    const b = Math.max(0, Math.min(255, Math.round(Number(rgba[3]))));
    const toHex = (n: number): string => n.toString(16).padStart(2, "0");
    return {
      hex: `#${toHex(r)}${toHex(g)}${toHex(b)}`,
      alpha: rgba[4] != null ? Math.max(0, Math.min(1, Number(rgba[4]))) : 1,
    };
  }
  return null;
}

/**
 * Mounts the settings overlay into `host`. Hidden until the shell reports
 * the settings as open. Returns a dispose function.
 */
export function mountSettingsPanel(ctx: ShellContext, host: HTMLElement): () => void {
  const cleanups: Array<() => void> = [];

  const backdrop = h("div", "settings-backdrop");
  const panel = h("div", "settings-panel");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", "Settings");
  backdrop.append(panel);

  let wasOpen = false;
  let structuralSignature = "";
  /** Active tab — closure state, preserved across in-place syncs. */
  let activeTab: SettingsTab = "theme";
  /** Tab content container (repopulated by rebuild). */
  let body: HTMLElement | null = null;
  /** Tab buttons (for the active class sync). */
  const tabButtons = new Map<SettingsTab, HTMLElement>();

  /** Disposers of the CONTROL ATOMS mounted into the current body's rows
   *  (the custom selects register document listeners; every renderBody()
   *  clears them before repopulating, the panel dispose drains them). */
  const rowDisposers: Array<() => void> = [];
  function disposeRows(): void {
    for (const dispose of rowDisposers.splice(0)) dispose();
  }

  function uiDefinitions(): SettingDefinition[] {
    return ctx.settingsDefinitions().filter(isVisibleDefinition);
  }

  function currentValue(def: SettingDefinition): string {
    return ctx.settingsSnapshot()[def.name] ?? def.default;
  }

  /** Signature of everything that needs a structural rebuild. */
  function signature(): string {
    return (
      ctx
        .themes()
        .map((t) => `${t.id}:${t.modes.join("+")}`)
        .join(",") +
      "|" +
      ctx.activeThemeId() +
      "|" +
      ctx.themeMode() +
      "|" +
      uiDefinitions().map((d) => d.name).join(",") +
      "|" +
      ctx.themeTokens().map((t) => t.key).join(",") +
      "|" +
      componentsList().map((c) => c.id).join(",") +
      "|" +
      pluginsList()
        .map((p) => `${p.id}:${p.enabled}:${p.settings().map((s) => s.value).join(",")}`)
        .join("|")
    );
  }

  /* ---- setting-row controls (Docking / General tabs) ---- */

  function buildToggle(def: SettingDefinition): HTMLElement {
    const toggle = h("button", "setting-toggle", h("span", "setting-toggle-knob"));
    (toggle as HTMLButtonElement).type = "button";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", String(currentValue(def) === "true"));
    toggle.setAttribute("aria-label", humanizeKey(def.name));
    toggle.addEventListener("click", () => {
      ctx.settingsWriter().set(def.name, currentValue(def) !== "true");
    });
    return toggle;
  }

  function buildNumberInput(def: SettingDefinition, disabled = false): HTMLElement {
    // the SPINNER input box — the native number input's replacement (tick
    // by click / hold to spin / type / wheel; the schema's numeric bounds
    // clamp it so the control communicates its valid range)
    const min = def.min != null && Number.isFinite(Number(def.min)) ? Number(def.min) : -1e9;
    const max = def.max != null && Number.isFinite(Number(def.max)) ? Number(def.max) : 1e9;
    const host = h("div", "setting-control-host");
    const dispose = mountSpinner(
      {
        getValue: () => Number(currentValue(def)),
        onValueChange: () => () => undefined, // the panel's sync repaints the field
        setValue: (value) => ctx.settingsWriter().set(def.name, value),
      },
      host,
      { min, max, step: 1, width: "84px", label: humanizeKey(def.name), disabled },
    );
    rowDisposers.push(() => dispose());
    return host;
  }

  function buildTextInput(def: SettingDefinition): HTMLElement {
    const input = h("input", "setting-input setting-input-text") as HTMLInputElement;
    input.type = "text";
    input.value = currentValue(def);
    input.setAttribute("aria-label", humanizeKey(def.name));
    input.addEventListener("input", () => {
      ctx.settingsWriter().set(def.name, input.value);
    });
    return input;
  }

  /** A DROP-SELECT control for enumerated settings — the custom selection
   *  list replacing the browser's native <select> (options in the
   *  definition; disabled for the DELAYED rows). */
  function buildSelect(def: SettingDefinition, disabled = false): HTMLElement {
    const host = h("div", "setting-control-host");
    const dispose = mountDropSelect(
      {
        getOptions: () =>
          (def.options ?? []).map((value) => ({ value, label: humanizeKeyValue(value) })),
        getValue: () => currentValue(def),
        onValueChange: () => () => undefined, // the panel's sync repaints the label
        setValue: (value) => ctx.settingsWriter().set(def.name, value),
      },
      host,
      { label: humanizeKey(def.name), width: "150px", disabled },
    );
    rowDisposers.push(() => dispose());
    return host;
  }

  /** "split-complementary" → "Split Complementary"; "triangle" →
   *  "Triangle" (a plain value humanizer for select options). */
  function humanizeKeyValue(value: string): string {
    const spaced = value.replace(/[_-]+/g, " ").trim();
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  }

  function buildSettingRow(def: SettingDefinition): HTMLElement {
    const label = h(
      "div",
      "setting-label",
      humanizeKey(def.name),
      def.description ? h("div", "setting-desc", def.description) : null,
    );
    let control: HTMLElement;
    if (def.delayed === true) control = buildDelayedControl(def);
    else if (def.options && def.options.length > 0) control = buildSelect(def);
    else if (isBooleanDefinition(def)) control = buildToggle(def);
    else if (isNumericDefinition(def)) control = buildNumberInput(def);
    else control = buildTextInput(def);
    const row = h("div", "setting-row", label, control);
    row.dataset.settingKey = def.name;
    if (def.delayed === true) row.classList.add("setting-delayed");
    return row;
  }

  /** A DELAYED FEATURE's control — a darkened, disabled placeholder of the
   *  natural control shape plus a "Delayed" badge (the feature is planned
   *  but not shipped; the row communicates that instead of silently
   *  missing). */
  function buildDelayedControl(def: SettingDefinition): HTMLElement {
    const badge = h("span", "setting-delayed-badge", "Delayed");
    badge.title = "This feature is planned but not available yet";
    if (def.options && def.options.length > 0) {
      // a disabled custom select keeps the enumerated shape recognizable
      const select = buildSelect(def, true);
      const wrap = h("div", "setting-delayed-control", select, badge);
      return wrap;
    }
    if (isBooleanDefinition(def)) {
      const toggle = buildToggle(def) as HTMLButtonElement;
      toggle.disabled = true;
      toggle.setAttribute("aria-disabled", "true");
      const wrap = h("div", "setting-delayed-control", toggle, badge);
      return wrap;
    }
    const control = isNumericDefinition(def) ? buildNumberInput(def, true) : buildTextInput(def);
    if (control instanceof HTMLInputElement) control.disabled = true;
    const wrap = h("div", "setting-delayed-control", control, badge);
    return wrap;
  }

  /** A SEGMENTED toggle group for enumerated settings (the UI Components
   *  tab renders options as toggle groups — "grid style: dots | lines" —
   *  instead of selects). */
  function buildSegmentGroup(def: SettingDefinition): HTMLElement {
    const group = h("div", "setting-seg");
    group.dataset.role = "seg-group";
    group.dataset.settingKey = def.name;
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", humanizeKey(def.name));
    const current = currentValue(def);
    for (const value of def.options ?? []) {
      const btn = h("button", "setting-seg-btn", humanizeKeyValue(value)) as HTMLButtonElement;
      btn.type = "button";
      btn.dataset.value = value;
      btn.title = `${humanizeKey(def.name)}: ${humanizeKeyValue(value)}`;
      btn.classList.toggle("active", value === current);
      btn.setAttribute("aria-pressed", String(value === current));
      btn.addEventListener("click", () => ctx.settingsWriter().set(def.name, value));
      group.append(btn);
    }
    return group;
  }

  /** A component-option setting row: options render as a segmented toggle
   *  group, everything else like the plain rows. DELAYED features render
   *  darkened + disabled + badged. */
  function buildComponentSettingRow(def: SettingDefinition): HTMLElement {
    const label = h(
      "div",
      "setting-label",
      humanizeKey(def.name),
      def.description ? h("div", "setting-desc", def.description) : null,
    );
    let control: HTMLElement;
    if (def.delayed === true) control = buildDelayedControl(def);
    else if (def.options && def.options.length > 0) control = buildSegmentGroup(def);
    else if (isBooleanDefinition(def)) control = buildToggle(def);
    else if (isNumericDefinition(def)) control = buildNumberInput(def);
    else control = buildTextInput(def);
    const row = h("div", "setting-row", label, control);
    row.dataset.settingKey = def.name;
    if (def.delayed === true) row.classList.add("setting-delayed");
    return row;
  }

  /* ---- UI Components tab ---- */

  /** The selected component id (closure state, preserved across syncs). */
  let selectedComponentId: string | null = null;
  /** Disposer of the currently mounted component preview. */
  let previewDispose: (() => void) | null = null;
  /** Signature of the preview's input values (rebuild when they change). */
  let previewSignature = "";
  /** Disposer of the Docking tab's preview (the docking-surface component). */
  let dockingPreviewDispose: (() => void) | null = null;
  /** Signature of the Docking preview's input values. */
  let dockingPreviewSignature = "";
  /** The Theme tab's live component previews (non-interactive) — one mounted
   *  entry per demo card, disposed together. */
  const themePreviewMounts: { demo: ComponentDemo; host: HTMLElement; dispose: () => void }[] = [];
  /** Signature of the theme PAINT (id + mode + token values) — canvas demos
   *  re-mount when it changes so they re-read the CSS variables. */
  let themePaintSignature = "";

  function componentsList(): UiComponentInfo[] {
    return ctx.uiComponents?.() ?? [];
  }

  /** The installed plugins (the Plugins tab's collapsible boxes). */
  function pluginsList(): PluginView[] {
    return ctx.plugins?.() ?? [];
  }

  /** The docking-surface component (its preview heads the Docking tab; it
   *  is excluded from the UI Components selection list). */
  function dockingSurfaceComponent(): UiComponentInfo | null {
    return (
      componentsList().find((c) => c.isDockingSurface === true) ??
      componentsList().find((c) => c.id === "docking") ??
      null
    );
  }

  /** Mount (or re-mount) the SELECTED component's preview into `host`. */
  function mountComponentPreview(host: HTMLElement): void {
    previewDispose?.();
    previewDispose = null;
    host.replaceChildren();
    const component = componentsList().find((c) => c.id === selectedComponentId);
    if (!component) return;
    const previewHost = h("div", "uic-preview");
    host.append(previewHost);
    previewDispose = component.buildPreview(previewHost);
    const snapshot = ctx.settingsSnapshot();
    previewSignature = [
      component.id,
      ...component.settingsKeys.map((key) => `${key}=${snapshot[key] ?? ""}`),
    ].join("|");
  }

  /** Mount (or re-mount) the DOCKING preview into `host` (the Docking tab's
   *  sticky head — the docking-surface component's reflective preview). */
  function mountDockingPreview(host: HTMLElement): void {
    dockingPreviewDispose?.();
    dockingPreviewDispose = null;
    host.replaceChildren();
    const component = dockingSurfaceComponent();
    if (!component) return;
    const previewHost = h("div", "uic-preview dock-preview");
    host.append(previewHost);
    dockingPreviewDispose = component.buildPreview(previewHost);
    const snapshot = ctx.settingsSnapshot();
    dockingPreviewSignature = [
      component.id,
      ...component.settingsKeys.map((key) => `${key}=${snapshot[key] ?? ""}`),
    ].join("|");
  }

  /** The UI Components tab body: a selection list (icon + name + use-case
   *  subtitle) in an isolated box with its own scroll, BESIDE the selected
   *  component's detail — the SAME isolated-box treatment: the preview
   *  STICKY at the top (separated from the options below it) and the option
   *  rows scrolling in their own area. The docking-surface entry (the
   *  workspace itself) is excluded — its settings + preview live in the
   *  Docking tab. */
  function buildComponentsBody(): HTMLElement {
    const wrap = h("section", "settings-section uic-section");
    // NO main title — the tab rail already names the section; the lead flows
    // with the content (nothing pinned above the isolated list/detail box)
    wrap.append(
      h(
        "div",
        "setting-desc uic-lead",
        "The reusable UI components this application is built from — each entry previews the component and lists its own settings and options.",
      ),
    );
    const dockingId = dockingSurfaceComponent()?.id ?? null;
    const components = componentsList().filter((c) => c.id !== dockingId);
    if (components.length === 0) {
      wrap.append(h("div", "setting-desc", "This application registered no reusable UI components."));
      return wrap;
    }
    if (selectedComponentId == null || !components.some((c) => c.id === selectedComponentId)) {
      selectedComponentId = components[0]?.id ?? null;
    }

    const layout = h("div", "uic-layout");
    layout.setAttribute("role", "tablist");
    layout.setAttribute("aria-orientation", "vertical");

    // ---- the selection list ----
    const list = h("div", "uic-list");
    for (const component of components) {
      const item = h("button", "uic-item") as HTMLButtonElement;
      item.type = "button";
      item.dataset.componentId = component.id;
      item.setAttribute("role", "tab");
      item.setAttribute("aria-selected", String(component.id === selectedComponentId));
      item.classList.toggle("active", component.id === selectedComponentId);
      item.append(parseSvg(component.icon));
      item.append(
        h(
          "span",
          "uic-item-text",
          h("span", "uic-item-label", component.label),
          h("span", "uic-item-sub", component.subtitle),
        ),
      );
      item.addEventListener("click", () => {
        if (selectedComponentId === component.id) return;
        selectedComponentId = component.id;
        list.querySelectorAll(".uic-item").forEach((el) => {
          const active = (el as HTMLElement).dataset.componentId === component.id;
          el.classList.toggle("active", active);
          el.setAttribute("aria-selected", String(active));
        });
        mountComponentPreview(previewSlot);
        buildComponentOptions(optionsHost);
      });
      list.append(item);
    }

    // ---- the detail pane: STICKY preview (separated) + own-scroll options ----
    const detail = h("div", "uic-detail");
    const previewSlot = h("div", "uic-preview-slot");
    const optionsScroll = h("div", "uic-options-scroll");
    const optionsHost = h("div", "uic-options");
    optionsScroll.append(optionsHost);
    detail.append(previewSlot, optionsScroll);
    layout.append(list, detail);
    wrap.append(layout);

    // mount after the detail is in the DOM (previews may measure)
    mountComponentPreview(previewSlot);
    buildComponentOptions(optionsHost);
    return wrap;
  }

  /** (Re)build the selected component's option rows into `host`. */
  function buildComponentOptions(host: HTMLElement): void {
    host.replaceChildren();
    const component = componentsList().find((c) => c.id === selectedComponentId);
    if (!component) return;
    const byName = new Map(ctx.settingsDefinitions().map((d) => [d.name, d]));
    const defs = component.settingsKeys
      .map((key) => byName.get(key))
      .filter((d): d is SettingDefinition => d != null);
    if (defs.length === 0) {
      host.append(
        h("div", "setting-desc", "This component has no component-specific settings."),
      );
      return;
    }
    host.append(h("h4", "uic-options-title", "Settings & options"));
    for (const def of defs) host.append(buildComponentSettingRow(def));
  }

  /* ---- Shortcuts tab ---- */

  /** The shortcuts-tab search filter (closure state). */
  let shortcutSearch = "";
  /** COLLAPSED shortcut categories (closure state — survives syncs). */
  const collapsedCategories = new Set<string>();
  /** The command id whose chip is LISTENING for a key press (rebind capture). */
  let listeningCommandId: string | null = null;
  /** Cancels the active rebind capture (null while none). */
  let stopShortcutListening: (() => void) | null = null;

  /** Build a KeyChord from a keyboard event; null while only modifier keys
   *  are held (the combo is not complete yet). */
  function chordFromEvent(event: KeyboardEvent): KeyChord | null {
    const raw = event.key.toLowerCase();
    if (raw === "control" || raw === "shift" || raw === "alt" || raw === "meta") return null;
    const key = raw === " " ? "space" : raw;
    return {
      key,
      ctrl: event.ctrlKey,
      meta: event.metaKey,
      shift: event.shiftKey,
      alt: event.altKey,
    };
  }

  /** The Shortcuts tab body: search + reset-all pinned STICKY above the
   *  list (the list is its own scroller), every command grouped by category
   *  under a COLLAPSIBLE header, each row with a clickable shortcut chip
   *  (click → capture the next key combo → rebind; Backspace clears;
   *  Escape cancels). */
  function buildShortcutsBody(): HTMLElement {
    const wrap = h("section", "settings-section sc-section");

    // STICKY head — the search/reset row stays pinned above the list (one
    // opaque group) while the list scrolls. No main title (the tab rail
    // names the section).
    const head = h("div", "sc-head");
    const search = h("input", "setting-input sc-search") as HTMLInputElement;
    search.type = "search";
    search.placeholder = "Search commands…";
    search.value = shortcutSearch;
    search.setAttribute("aria-label", "Search commands");
    search.addEventListener("input", () => {
      shortcutSearch = search.value.trim().toLowerCase();
      renderShortcutRows(host);
    });
    head.append(search);
    if (ctx.resetShortcutBindings != null) {
      const reset = h("button", "shell-btn", "Reset all shortcuts") as HTMLButtonElement;
      reset.type = "button";
      reset.addEventListener("click", () => {
        ctx.resetShortcutBindings?.();
        renderShortcutRows(host);
      });
      head.append(reset);
    }
    {
      const sticky = sectionHead(head);
      if (sticky != null) wrap.append(sticky);
    }

    // the list — its OWN scroller (the head above never scrolls away)
    const host = h("div", "sc-list");
    wrap.append(host);
    renderShortcutRows(host);
    return wrap;
  }

  /** (Re)build the shortcut rows (grouped by COLLAPSIBLE category,
   *  search-filtered). While a search is active every matching category
   *  renders expanded (collapse toggles apply to the unfiltered view). */
  function renderShortcutRows(host: HTMLElement): void {
    stopShortcutListening?.();
    stopShortcutListening = null;
    listeningCommandId = null;
    host.replaceChildren();
    const needle = shortcutSearch;
    const commands = ctx
      .commands()
      .filter((c) => !c.hidden)
      .filter(
        (c) =>
          needle === "" ||
          c.name.toLowerCase().includes(needle) ||
          c.id.toLowerCase().includes(needle) ||
          c.category.toLowerCase().includes(needle),
      );
    if (commands.length === 0) {
      host.append(h("div", "setting-desc", "No commands match the search."));
      return;
    }
    // group the (ordered) commands by category
    const groups: { category: string; commands: typeof commands }[] = [];
    for (const command of commands) {
      const last = groups[groups.length - 1];
      if (last && last.category === command.category) last.commands.push(command);
      else groups.push({ category: command.category, commands: [command] });
    }
    for (const group of groups) {
      const collapsed = needle === "" && collapsedCategories.has(group.category);
      const cat = h("div", "sc-cat" + (collapsed ? " collapsed" : ""));
      cat.dataset.category = group.category;

      // the collapsible header: chevron + name + command count
      const header = h("button", "sc-cat-head") as HTMLButtonElement;
      header.type = "button";
      header.setAttribute("aria-expanded", String(!collapsed));
      header.title = collapsed ? `Expand ${group.category}` : `Collapse ${group.category}`;
      header.append(
        h("span", "sc-cat-chevron", "▸"),
        h("span", "sc-cat-name", group.category),
        h("span", "sc-cat-count", String(group.commands.length)),
      );
      header.addEventListener("click", () => {
        const nowCollapsed = !collapsedCategories.has(group.category);
        if (nowCollapsed) collapsedCategories.add(group.category);
        else collapsedCategories.delete(group.category);
        cat.classList.toggle("collapsed", nowCollapsed);
        header.setAttribute("aria-expanded", String(!nowCollapsed));
      });
      cat.append(header);

      // the category's rows (hidden while collapsed — a class flip, no rebuild)
      const rows = h("div", "sc-cat-rows");
      for (const command of group.commands) {
        rows.append(buildShortcutRow(command.id, command.name, command.shortcut, command.context));
      }
      cat.append(rows);
      host.append(cat);
    }
  }

  /** One command's shortcut row: name (+ context chip) + the chip button. */
  function buildShortcutRow(
    commandId: string,
    name: string,
    shortcut: string | undefined,
    context: string | undefined,
  ): HTMLElement {
    const row = h("div", "sc-row");
    row.dataset.commandId = commandId;
    const label = h("span", "sc-name", name);
    row.append(label);
    if (context != null && context !== "") {
      row.append(h("span", "sc-context", humanizeKeyValue(context)));
    }
    const chip = h("button", "sc-chip") as HTMLButtonElement;
    chip.type = "button";
    chip.dataset.role = "shortcut-chip";
    chip.dataset.commandId = commandId;
    chip.title = `Rebind "${name}" — click, then press the new key combination`;
    chip.setAttribute("aria-label", chip.title);
    chip.textContent = shortcut ?? "—";
    if (shortcut == null) chip.classList.add("empty");
    chip.addEventListener("click", () => {
      if (ctx.setShortcutBinding == null) return;
      // cancel any in-flight capture first; clicking the LISTENING chip
      // again simply cancels it
      const wasListening = listeningCommandId === commandId;
      stopShortcutListening?.();
      stopShortcutListening = null;
      if (wasListening) return;
      listeningCommandId = commandId;
      chip.classList.add("listening");
      chip.textContent = "Press keys…";
      const onKey = (event: KeyboardEvent): void => {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") {
          stopper();
          return;
        }
        if (event.key === "Backspace" || event.key === "Delete") {
          ctx.setShortcutBinding?.(commandId, null);
          stopper();
          return;
        }
        const chord = chordFromEvent(event);
        if (chord == null) return; // modifiers only — keep waiting
        ctx.setShortcutBinding?.(commandId, chord);
        stopper();
      };
      function stopper(): void {
        document.removeEventListener("keydown", onKey, true);
        if (listeningCommandId === commandId) listeningCommandId = null;
        if (stopShortcutListening === stopper) stopShortcutListening = null;
        chip.classList.remove("listening");
        refreshShortcutChips();
      }
      stopShortcutListening = stopper;
      document.addEventListener("keydown", onKey, true); // capture
    });
    row.append(chip);
    return row;
  }

  /** Refresh every chip's label from the live command read model (after a
   *  rebind — no list rebuild, the search input keeps its focus). */
  function refreshShortcutChips(): void {
    const byId = new Map(ctx.commands().map((c) => [c.id, c]));
    panel.querySelectorAll<HTMLButtonElement>("[data-role='shortcut-chip']").forEach((chip) => {
      const command = byId.get(chip.dataset.commandId ?? "");
      if (!command) return;
      const listening = chip.classList.contains("listening");
      if (listening) return; // the capturing chip manages its own label
      chip.textContent = command.shortcut ?? "—";
      chip.classList.toggle("empty", command.shortcut == null);
    });
  }

  /* ---- theme-editor controls (Theme tab) — daisyUI-generator style ---- */

  /** Composes `rgba(r, g, b, alpha)` from a hex color (dialog editing). */
  function withAlpha(hex: string, alpha: number): string {
    const parsed = parseCssColor(hex) ?? { hex: "#000000", alpha: null };
    const r = parseInt(parsed.hex.slice(1, 3), 16);
    const g = parseInt(parsed.hex.slice(3, 5), 16);
    const b = parseInt(parsed.hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  /** Paints one token TILE from the token's live value: the background
   *  color, the contrast-colored short label and the customized mark. */
  function paintTokenTile(tile: HTMLElement, token: ThemeTokenInfo): void {
    const parsed = parseCssColor(token.value);
    tile.style.background = token.value;
    tile.classList.toggle("token-customized", token.customized);
    tile.title = `${token.label} — ${token.value}`;
    const label = tile.querySelector<HTMLElement>(".token-tile-label");
    if (label) label.style.color = contrastText(parsed?.hex ?? "");
  }

  /** Builds one daisyUI-style token TILE: a 56×40 swatch carrying a short
   *  contrast-colored key label — clicking it opens the token's editor
   *  dialog (color + value + alpha + reset). */
  function buildTokenTile(token: ThemeTokenInfo): HTMLElement {
    const tile = h("button", "token-tile") as HTMLButtonElement;
    tile.type = "button";
    tile.dataset.tokenKey = token.key;
    tile.setAttribute("aria-label", `Edit ${token.label}`);
    const short = TOKEN_TILE_LABELS[token.key] ?? token.label.toLowerCase();
    tile.append(h("span", "token-tile-label", short));
    paintTokenTile(tile, token);
    tile.addEventListener("click", () => openTokenDialog(token.key));
    return tile;
  }

  /** One token CELL: the tile over its full label (daisyUI pairs every
   *  swatch with the label beneath). */
  function buildTokenCell(token: ThemeTokenInfo): HTMLElement {
    const cell = h("div", "token-cell");
    cell.dataset.tokenKey = token.key;
    cell.append(buildTokenTile(token), h("span", "token-cell-label", token.label));
    return cell;
  }

  /** One compact FIELD row for the non-color tokens (font family, radius,
   *  padding, margin) — daisyUI's Radius/Sizes rows. */
  function buildTokenField(token: ThemeTokenInfo): HTMLElement {
    const row = h("div", "token-row");
    row.dataset.tokenKey = token.key;
    if (token.customized) row.classList.add("token-customized");

    const controls = h("div", "token-controls");
    if (token.type === "number") {
      // the SPINNER input box — the native number input's replacement
      // (tick / hold-to-spin / typed edits all write the token live)
      const host = h("div", "token-control-host");
      const liveValue = (): number => {
        const current = ctx.themeTokens().find((t) => t.key === token.key);
        const num = Number(current?.value ?? token.value);
        return Number.isFinite(num) ? num : 0;
      };
      const dispose = mountSpinner(
        {
          getValue: () => liveValue(),
          onValueChange: () => () => undefined, // the panel's sync repaints the field
          setValue: (value) => ctx.setThemeToken(token.key, value),
        },
        host,
        { min: 0, max: 200, step: 1, width: "84px", label: token.label },
      );
      rowDisposers.push(() => dispose());
      controls.append(host);
    } else {
      const input = h("input", "setting-input token-text") as HTMLInputElement;
      input.type = "text";
      input.value = token.value;
      input.setAttribute("aria-label", token.label);
      input.addEventListener("input", () => ctx.setThemeToken(token.key, input.value));
      controls.append(input);
    }
    row.append(h("div", "token-label", token.label), controls);
    return row;
  }

  /* ---- the token editor DIALOG (daisyUI opens a modal per swatch) ---- */

  let tokenDialog: HTMLElement | null = null;
  let tokenDialogKey: string | null = null;

  function closeTokenDialog(): void {
    if (tokenDialog) tokenDialog.remove();
    tokenDialog = null;
    tokenDialogKey = null;
  }

  /** Opens the per-token color dialog: the live color input + raw value +
   *  alpha stepper (rgba tokens) + the per-token reset. */
  function openTokenDialog(key: string): void {
    closeTokenDialog();
    const token = ctx.themeTokens().find((t) => t.key === key);
    if (!token || token.type !== "color") return;
    tokenDialogKey = key;

    const dialogBackdrop = h("div", "token-dialog-backdrop");
    dialogBackdrop.dataset.tokenKey = key;
    dialogBackdrop.addEventListener("click", (event) => {
      if (event.target === dialogBackdrop) closeTokenDialog();
    });

    const parsed = parseCssColor(token.value);

    const color = h("input", "token-dialog-color") as HTMLInputElement;
    color.type = "color";
    if (parsed) color.value = parsed.hex;
    color.setAttribute("aria-label", `${token.label} color`);

    const text = h("input", "setting-input token-dialog-text") as HTMLInputElement;
    text.type = "text";
    text.value = token.value;
    text.setAttribute("aria-label", `${token.label} value`);
    text.addEventListener("input", () => ctx.setThemeToken(token.key, text.value));

    let alphaHost: HTMLElement | null = null;
    if (parsed?.alpha != null) {
      // the alpha spinner — the native number input's replacement
      alphaHost = h("div", "token-control-host token-dialog-alpha");
      const initialAlpha = parsed.alpha;
      const dispose = mountSpinner(
        {
          getValue: () => {
            const current = ctx.themeTokens().find((t) => t.key === token.key);
            const parsedNow = current ? parseCssColor(current.value) : null;
            return parsedNow?.alpha ?? initialAlpha;
          },
          onValueChange: () => () => undefined, // the panel's sync repaints the field
          setValue: (value) => {
            const a = Math.max(0, Math.min(1, value));
            ctx.setThemeToken(token.key, withAlpha(color.value, a));
          },
        },
        alphaHost,
        { min: 0, max: 1, step: 0.05, decimals: 2, width: "84px", label: `${token.label} alpha` },
      );
      rowDisposers.push(() => dispose());
    }

    color.addEventListener("input", () => {
      // an alpha spinner present → compose with its current field text
      const alphaField = alphaHost?.querySelector<HTMLInputElement>(".ctl-spinner-field");
      const a = alphaField
        ? Math.max(0, Math.min(1, Number(alphaField.value) || 0))
        : null;
      ctx.setThemeToken(token.key, a == null ? color.value : withAlpha(color.value, a));
    });

    const reset = h("button", "token-reset", "↺") as HTMLButtonElement;
    reset.type = "button";
    reset.title = `Reset ${token.label} to the theme's built-in value`;
    reset.setAttribute("aria-label", reset.title);
    reset.addEventListener("click", () => ctx.resetThemeToken(token.key));

    const done = h("button", "shell-btn", "Done") as HTMLButtonElement;
    done.type = "button";
    done.addEventListener("click", closeTokenDialog);

    const dialog = h(
      "div",
      "token-dialog",
      h(
        "div",
        "token-dialog-head",
        h("span", "token-dialog-title", token.label),
        h("span", "token-dialog-value", token.value),
      ),
      h("div", "token-dialog-body", color, text, alphaHost, reset),
      h("div", "token-dialog-foot", done),
    );
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", `Edit ${token.label}`);
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeTokenDialog();
      }
    });

    dialogBackdrop.append(dialog);
    tokenDialog = dialogBackdrop;
    panel.append(dialogBackdrop);
    color.focus();
  }

  /* ---- the "Copy CSS" export (daisyUI's { } CSS button) ---- */

  /** The active theme's tokens as a `:root { --dock-*: … }` CSS block. */
  function buildThemeCss(): string {
    const tokens = new Map(ctx.themeTokens().map((t) => [t.key, t.value]));
    const lines: string[] = [];
    for (const [key, cssVar] of TOKEN_CSS_VARS) {
      const value = tokens.get(key);
      if (value == null) continue;
      const unit = key === "radius" || key === "padding" || key === "margin" ? "px" : "";
      lines.push(`  ${cssVar}: ${value}${unit};`);
    }
    return `:root {\n${lines.join("\n")}\n}`;
  }

  /** Copies text to the clipboard (navigator clipboard, with the legacy
   *  execCommand fallback); returns whether it succeeded. */
  function copyText(text: string): boolean {
    try {
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text);
        return true;
      }
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }

  /** One theme row for the select list (daisyUI-style): the 2×2-dot
   *  preview box + the theme name + the trailing check of the active row. */
  function buildThemeRow(theme: ThemeInfo, isActive: boolean): HTMLElement {
    const c = theme.colors;
    const row = h("button", "theme3-row") as HTMLButtonElement;
    row.type = "button";
    row.classList.toggle("active", isActive);
    row.dataset.themeId = theme.id;
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(isActive));
    row.title = theme.description ?? theme.name;

    // the 2×2 dot preview riding the theme's own surface
    const dot = (color: string): HTMLElement => {
      const d = h("span", "theme3-dot");
      d.style.background = color;
      return d;
    };
    const swatch = h(
      "span",
      "theme3-swatch",
      dot(c.background),
      dot(c.foreground),
      dot(c.accentInsert),
      dot(c.accentTab),
    );
    swatch.style.background = c.background;
    swatch.style.borderColor = c.border;

    const check = parseSvg(ICON_CHECK);
    check.classList.add("theme3-check");

    row.append(swatch, h("span", "theme3-row-text", h("span", "theme-name", theme.name)), check);
    row.addEventListener("click", () => ctx.setTheme(theme.id));
    return row;
  }

  /** The mode segmented toggle (daisyUI's customize column keeps the mode
   *  control up top) — one button per mode the ACTIVE theme provides: the
   *  builtin Dark/Light pair plus any USER-DEFINED modes, each rendered with
   *  its own label (sun/moon glyphs only on the builtin pair). */
  function buildModeToggle(): HTMLElement | null {
    const activeTheme = ctx.themes().find((t) => t.id === ctx.activeThemeId());
    if (!activeTheme || activeTheme.modes.length === 0) return null;
    const group = h("div", "theme-mode-toggle");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Appearance mode");
    group.dataset.role = "theme-mode-toggle";
    for (const mode of activeTheme.modes) {
      const builtin = mode === "dark" || mode === "light";
      const label =
        activeTheme.modeLabels?.[mode] ?? (builtin ? (mode === "light" ? "Light" : "Dark") : mode);
      const btn = h("button", "theme-mode-btn") as HTMLButtonElement;
      btn.type = "button";
      btn.dataset.mode = mode;
      btn.title = builtin ? `${label} mode` : `${label} mode (user-defined)`;
      btn.setAttribute("aria-pressed", String(ctx.themeMode() === mode));
      btn.classList.toggle("active", ctx.themeMode() === mode);
      if (builtin) btn.append(parseSvg(mode === "light" ? ICON_SUN : ICON_MOON));
      btn.append(h("span", "", label));
      btn.addEventListener("click", () => ctx.setThemeMode(mode));
      group.append(btn);
    }
    return group;
  }

  /** Mounts the Theme tab's live preview columns: the fixed ATOM slice —
   *  color ramp, color ranges, wheel, circle, toggles group, button,
   *  switch, badge, avatar, swatches grid, marquee, calendar and the
   *  world-map orb — grouped into columns. The hosts are NON-INTERACTIVE
   *  (pointer-events: none): a preview surface. */
  function mountThemePreviews(host: HTMLElement): void {
    disposeThemePreviews();
    host.replaceChildren();

    const columns = h("div", "theme3-columns");
    for (const column of themePreviewDemos()) {
      const columnEl = h("div", "theme3-col", h("h4", "token-group-divider", h("span", "", column.title)));
      for (const demo of column.demos) {
        const card = h("div", "theme3-card", h("span", "theme3-card-label", demo.label));
        const cardHost = h("div", "theme3-card-host");
        card.append(cardHost);
        columnEl.append(card);
        const dispose = demo.mount(cardHost);
        themePreviewMounts.push({ demo, host: cardHost, dispose: () => dispose() });
      }
      columns.append(columnEl);
    }
    host.append(columns);
    themePaintSignature = themePaint();
  }

  /** Disposes every mounted theme preview (tab switch / panel close). */
  function disposeThemePreviews(): void {
    for (const mounted of themePreviewMounts) mounted.dispose();
    themePreviewMounts.length = 0;
  }

  /** The current theme PAINT signature (id + mode + every token value) —
   *  canvas demos re-mount when it changes so they re-read the variables. */
  function themePaint(): string {
    return [
      ctx.activeThemeId(),
      ctx.themeMode(),
      ...ctx.themeTokens().map((token) => `${token.key}:${token.value}`),
    ].join("|");
  }

  /** Re-mounts ONLY the canvas-based theme previews — DOM previews follow
   *  the CSS variables live, canvas/WebGL paints must re-render. */
  function remountCanvasThemePreviews(): void {
    const catalog: ComponentDemo[] = themePreviewDemos().flatMap((column) => column.demos);
    for (const mounted of themePreviewMounts) {
      if (!mounted.demo.canvas) continue;
      mounted.dispose();
      mounted.host.replaceChildren();
      const demo = catalog.find((entry) => entry.id === mounted.demo.id);
      if (demo) mounted.dispose = demo.mount(mounted.host);
    }
  }

  /** The Theme tab body — the three-pane editor in the daisyUI-theme-
   *  generator shape: the theme select list (own scroll) | the Customize
   *  column (Name field, Reset/CSS buttons, mode toggle, then the
   *  divider-headed token groups — swatch tiles for colors, compact rows
   *  for numbers/strings — own scroll) | the Components Demo columns (own
   *  scroll, the atom components, non-interactive). */
  function buildThemeTabBody(): HTMLElement {
    const layout = h("div", "theme3-layout");

    // pane 1 — the theme select list
    const list = h("div", "theme3-list");
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", "Themes");
    const activeId = ctx.activeThemeId();
    for (const theme of ctx.themes()) list.append(buildThemeRow(theme, theme.id === activeId));
    layout.append(
      h(
        "div",
        "theme3-pane theme3-pane--themes",
        h("div", "theme3-pane-head", h("span", "theme3-pane-title-big", "Themes")),
        list,
      ),
    );

    // pane 2 — the Customize column (daisyUI puts the Name field first)
    const scroll = h("div", "theme3-token-scroll");

    const activeTheme = ctx.themes().find((t) => t.id === ctx.activeThemeId());
    const nameInput = h("input", "setting-input theme3-name-input") as HTMLInputElement;
    nameInput.type = "text";
    nameInput.readOnly = true;
    nameInput.value = activeTheme?.name ?? "";
    nameInput.dataset.role = "theme-name-input";
    nameInput.setAttribute("aria-label", "Theme name");
    nameInput.title = "The active theme";
    scroll.append(
      h("label", "theme3-name", h("span", "theme3-name-label", "Name"), nameInput, parseSvg(ICON_PENCIL)),
    );

    // the two-button row (daisyUI: Random + CSS) — reset edits + copy CSS
    const resetAll = h("button", "shell-btn", "Reset edits") as HTMLButtonElement;
    resetAll.type = "button";
    resetAll.dataset.role = "reset-theme-edits";
    resetAll.hidden = !ctx.hasThemeCustomizations();
    resetAll.addEventListener("click", () => ctx.resetThemeCustomizations());

    const copyLabel = h("span", "theme3-copy-label", "Copy CSS");
    const copyCss = h("button", "shell-btn shell-btn-primary", parseSvg(ICON_CLIPBOARD), copyLabel) as HTMLButtonElement;
    copyCss.type = "button";
    copyCss.dataset.role = "copy-theme-css";
    copyCss.title = "Copy the active theme's tokens as CSS custom properties";
    copyCss.addEventListener("click", () => {
      const ok = copyText(buildThemeCss());
      copyLabel.textContent = ok ? "Copied ✓" : "Copy failed";
      window.setTimeout(() => {
        copyLabel.textContent = "Copy CSS";
      }, 1600);
    });

    const tools = h("div", "theme3-tools");
    const modeToggle = buildModeToggle();
    if (modeToggle) tools.append(modeToggle);
    tools.append(resetAll, copyCss);
    scroll.append(tools);

    // the divider-headed token groups
    const tokens = ctx.themeTokens();
    const groups: { name: string; tokens: ThemeTokenInfo[] }[] = [];
    for (const token of tokens) {
      const last = groups[groups.length - 1];
      if (last && last.name === token.group) last.tokens.push(token);
      else groups.push({ name: token.group, tokens: [token] });
    }
    for (const group of groups) {
      const grid = h("div", "token-grid");
      for (const token of group.tokens) {
        grid.append(token.type === "color" ? buildTokenCell(token) : buildTokenField(token));
      }
      scroll.append(h("h4", "token-group-divider", h("span", "", group.name)), grid);
    }

    layout.append(h("div", "theme3-pane theme3-pane--tokens", scroll));

    // pane 3 — the Components Demo columns (the atom slice)
    const previewScroll = h("div", "theme3-preview-scroll");
    mountThemePreviews(previewScroll);
    layout.append(
      h(
        "div",
        "theme3-pane theme3-pane--preview",
        h(
          "div",
          "theme3-pane-head",
          h("span", "theme3-pane-title-big", "Components Demo"),
          h("span", "theme3-pane-note", "the atom components — non-interactive"),
        ),
        previewScroll,
      ),
    );

    return h("section", "settings-section theme3-section", layout);
  }

  /* ---- the PLUGINS tab (one collapsible box per installed plugin) ---- */

  /** The Plugins tab body: a vertical stack of collapsible plugin boxes. */
  function buildPluginsBody(): HTMLElement {
    const section = h("section", "settings-section plugins-section");
    const plugins = pluginsList();
    if (plugins.length === 0) {
      section.append(h("div", "setting-desc", "No plugins are installed in this application."));
      return section;
    }
    for (const plugin of plugins) section.append(buildPluginBox(plugin));
    return section;
  }

  /** One plugin's collapsible box: [▸ name v1.0.0 …… enable-switch] over the
   *  description + the plugin's OWN settings rows (its checklist, selects…). */
  function buildPluginBox(plugin: PluginView): HTMLElement {
    const collapsed = new Set<string>(); // (per-box state — this box only)
    const box = h("div", "plug-box");
    box.dataset.pluginId = plugin.id;

    const twist = h("span", "plug-twist", "▾");
    const nameCol = h(
      "div",
      "plug-name-col",
      h("span", "plug-name", plugin.name),
      h("span", "plug-version", `v${plugin.version}`),
    );

    const enableToggle = h("button", "setting-toggle", h("span", "setting-toggle-knob"));
    (enableToggle as HTMLButtonElement).type = "button";
    enableToggle.setAttribute("role", "switch");
    enableToggle.setAttribute("aria-checked", String(plugin.enabled));
    enableToggle.setAttribute("aria-label", `Enable ${plugin.name}`);
    enableToggle.title = plugin.enabled ? "Disable plugin" : "Enable plugin";
    enableToggle.addEventListener("click", (event) => {
      event.stopPropagation();
      plugin.setEnabled(!plugin.enabled);
    });

    const head = h("div", "plug-box-head", twist, nameCol, enableToggle);
    head.setAttribute("role", "button");
    head.tabIndex = 0;
    head.setAttribute("aria-expanded", "true");
    head.title = "Collapse / expand the plugin's settings";
    const toggleCollapse = (): void => {
      const willCollapse = !box.classList.contains("is-collapsed");
      box.classList.toggle("is-collapsed", willCollapse);
      head.setAttribute("aria-expanded", String(!willCollapse));
    };
    head.addEventListener("click", (event) => {
      if (event.target === enableToggle || enableToggle.contains(event.target as Node)) return;
      toggleCollapse();
    });
    head.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        toggleCollapse();
      }
    });
    void collapsed;

    const bodyEl = h("div", "plug-box-body");
    if (plugin.description) {
      bodyEl.append(h("div", "plug-description", plugin.description));
    }
    const settings = plugin.settings();
    if (settings.length > 0) {
      const rows = h("div", "plug-settings");
      for (const setting of settings) rows.append(buildPluginSettingRow(plugin, setting));
      bodyEl.append(rows);
    } else {
      bodyEl.append(h("div", "plug-settings plug-settings--empty", "No settings."));
    }

    box.append(head, bodyEl);
    return box;
  }

  /** One plugin-setting row — the plugin's OWN settings surface: the
   *  accessibility checklist rows (switch atoms), threshold selects (drop
   *  selects), numbers (spinners) and text fields, all through the same
   *  control atoms the settings rows use. */
  function buildPluginSettingRow(plugin: PluginView, setting: PluginSettingView): HTMLElement {
    const label = h(
      "div",
      "setting-label",
      setting.label,
      setting.description ? h("div", "setting-desc", setting.description) : null,
    );
    let control: HTMLElement;

    if (setting.type === "bool") {
      const toggle = h("button", "setting-toggle", h("span", "setting-toggle-knob"));
      (toggle as HTMLButtonElement).type = "button";
      toggle.setAttribute("role", "switch");
      toggle.setAttribute("aria-checked", String(setting.value === "true"));
      toggle.setAttribute("aria-label", setting.label);
      // write through the view's setter on click
      toggle.addEventListener("click", () => setting.setValue(String(setting.value !== "true")));
      control = toggle;
    } else if (setting.type === "select" && setting.options && setting.options.length > 0) {
      const host = h("div", "setting-control-host");
      const dispose = mountDropSelect(
        {
          getOptions: () => setting.options!.map((value) => ({ value, label: value })),
          getValue: () => setting.value,
          onValueChange: () => () => undefined, // the panel's sync repaints the label
          setValue: (value) => setting.setValue(value),
        },
        host,
        { label: setting.label, width: "120px" },
      );
      rowDisposers.push(() => dispose());
      control = host;
    } else if (setting.type === "number") {
      const host = h("div", "setting-control-host");
      const dispose = mountSpinner(
        {
          getValue: () => Number(setting.value),
          onValueChange: () => () => undefined,
          setValue: (value) => setting.setValue(String(value)),
        },
        host,
        { min: 0, max: 1e9, step: 1, width: "84px", label: setting.label },
      );
      rowDisposers.push(() => dispose());
      control = host;
    } else {
      const input = h("input", "setting-input setting-input-text") as HTMLInputElement;
      input.type = "text";
      input.value = setting.value;
      input.setAttribute("aria-label", setting.label);
      input.addEventListener("input", () => setting.setValue(input.value));
      control = input;
    }

    const row = h("div", "setting-row", label, control);
    row.dataset.pluginSetting = `${plugin.id}.${setting.key}`;
    return row;
  }

  /* ---- rendering ---- */

  function buildTabButton(tab: SettingsTab, label: string, icon: string): HTMLElement {
    const button = h("button", "settings-tab") as HTMLButtonElement;
    button.type = "button";
    button.dataset.tab = tab;
    button.setAttribute("role", "tab");
    button.append(parseSvg(icon), h("span", "settings-tab-label", label));
    button.addEventListener("click", () => {
      if (activeTab === tab) return;
      activeTab = tab;
      for (const [t, btn] of tabButtons) {
        btn.classList.toggle("active", t === activeTab);
        btn.setAttribute("aria-selected", String(t === activeTab));
      }
      renderBody();
    });
    tabButtons.set(tab, button);
    return button;
  }

  /** (Re)build the body content for the active tab. */
  function renderBody(): void {
    if (!body) return;
    disposeRows();
    previewDispose?.();
    previewDispose = null;
    dockingPreviewDispose?.();
    dockingPreviewDispose = null;
    disposeThemePreviews();
    closeTokenDialog();
    body.textContent = "";

    if (activeTab === "theme") {
      // the three-pane editor: theme list | token categories | previews
      body.append(buildThemeTabBody());
      return;
    }

    if (activeTab === "components") {
      body.append(buildComponentsBody());
      return;
    }

    if (activeTab === "shortcuts") {
      body.append(buildShortcutsBody());
      return;
    }

    if (activeTab === "plugins") {
      body.append(buildPluginsBody());
      return;
    }

    const defs = uiDefinitions().filter((d) => tabOfDefinition(d) === activeTab);
    const section = h("section", "settings-section");
    // the sticky head: (on the Docking tab) the docking surface's own
    // reflective preview — pinned above the setting rows. NO main title
    // (the tab rail names the section).
    let previewSlot: HTMLElement | null = null;
    if (activeTab === "docking" && dockingSurfaceComponent() != null) {
      const slot = h("div", "dock-preview-slot");
      previewSlot = slot;
      const sticky = sectionHead(slot);
      if (sticky != null) section.append(sticky);
      mountDockingPreview(slot);
    }
    if (defs.length === 0) {
      section.append(h("div", "setting-desc", "No settings are registered for this section."));
    }
    for (const def of defs) section.append(buildSettingRow(def));
    body.append(section);
  }

  function rebuild(): void {
    panel.textContent = "";
    tabButtons.clear();

    // header
    const close = h("button", "settings-close", "✕") as HTMLButtonElement;
    close.type = "button";
    close.title = "Close settings";
    close.setAttribute("aria-label", "Close settings");
    close.addEventListener("click", () => ctx.setSettingsOpen(false));
    panel.append(h("div", "settings-header", h("span", "settings-title", "Settings"), close));

    // layout: vertical tab rail (icon + label each) + body scroller
    const layout = h("div", "settings-layout");
    const tabs = h("div", "settings-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-orientation", "vertical");
    const componentsAvailable = componentsList().length > 0;
    // the Components tab only exists while the app registered components;
    // the Plugins tab only while the app carries installed plugins; an
    // active selection pointing at a missing tab falls back to the Theme tab
    const pluginsAvailable = pluginsList().length > 0;
    if (activeTab === "components" && !componentsAvailable) activeTab = "theme";
    if (activeTab === "plugins" && !pluginsAvailable) activeTab = "theme";
    for (const def of TAB_DEFS) {
      if (def.requiresComponents && !componentsAvailable) continue;
      if (def.requiresPlugins && !pluginsAvailable) continue;
      tabs.append(buildTabButton(def.tab, def.label, def.icon));
    }
    for (const [, btn] of tabButtons) {
      const isActive = btn.dataset.tab === activeTab;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    }

    // body (its own scroller — covered by the overlay-scrollbar system)
    body = h("div", "settings-body");
    layout.append(tabs, body);
    panel.append(layout);
    renderBody();

    // footer
    const reset = h("button", "shell-btn shell-btn-danger", "Reset to defaults");
    (reset as HTMLButtonElement).type = "button";
    reset.addEventListener("click", () => {
      // full reset: settings (incl. theme id + persisted edits), the active
      // theme's in-memory edits, and the theme selection itself
      ctx.resetThemeCustomizations();
      ctx.settingsWriter().reset();
      const defaultTheme = ctx.themes()[0]?.id;
      if (defaultTheme) ctx.setTheme(defaultTheme);
    });
    const done = h("button", "shell-btn shell-btn-primary", "Done");
    (done as HTMLButtonElement).type = "button";
    done.addEventListener("click", () => ctx.setSettingsOpen(false));
    panel.append(h("div", "settings-footer", reset, done));
  }

  /** In-place value sync (keeps focus in the edited input). */
  function sync(): void {
    const activeId = ctx.activeThemeId();
    const mode = ctx.themeMode();

    // theme list rows: the active highlight follows the live selection
    // (each row's swatch keeps its own theme's design)
    panel.querySelectorAll<HTMLElement>(".theme3-row").forEach((row) => {
      const isActive = row.dataset.themeId === activeId;
      row.classList.toggle("active", isActive);
      row.setAttribute("aria-selected", String(isActive));
    });

    // mode toggle pressed states
    panel.querySelectorAll<HTMLButtonElement>("[data-role='theme-mode-toggle'] .theme-mode-btn").forEach((btn) => {
      const isMode = btn.dataset.mode === mode;
      btn.classList.toggle("active", isMode);
      btn.setAttribute("aria-pressed", String(isMode));
    });

    // the theme-name field follows the live selection
    const nameInput = panel.querySelector<HTMLInputElement>("[data-role='theme-name-input']");
    if (nameInput) {
      const active = ctx.themes().find((t) => t.id === activeId);
      if (active && nameInput.value !== active.name) nameInput.value = active.name;
    }

    // theme editor: reset-all visibility, token values
    const resetAll = panel.querySelector<HTMLButtonElement>("[data-role='reset-theme-edits']");
    if (resetAll) resetAll.hidden = !ctx.hasThemeCustomizations();

    const tokens = new Map(ctx.themeTokens().map((t) => [t.key, t]));

    // token swatch TILES re-paint from the live values
    panel.querySelectorAll<HTMLElement>(".token-tile").forEach((tile) => {
      const token = tokens.get(tile.dataset.tokenKey ?? "");
      if (token) paintTokenTile(tile, token);
    });

    // token FIELD rows (numbers / strings) update in place — the number
    // rows carry the custom spinner (its field input), the text rows the
    // plain input
    panel.querySelectorAll<HTMLElement>(".token-row").forEach((row) => {
      const token = tokens.get(row.dataset.tokenKey ?? "");
      if (!token) return;
      row.classList.toggle("token-customized", token.customized);
      const input = row.querySelector<HTMLInputElement>("input");
      if (input && document.activeElement !== input) input.value = token.value;
    });

    // the open token DIALOG syncs its fields (never fighting focus)
    const dialog = panel.querySelector<HTMLElement>(".token-dialog-backdrop");
    if (dialog && tokenDialogKey) {
      const token = tokens.get(tokenDialogKey);
      if (token) {
        const valueEl = dialog.querySelector<HTMLElement>(".token-dialog-value");
        if (valueEl) valueEl.textContent = token.value;
        const parsed = parseCssColor(token.value);
        const color = dialog.querySelector<HTMLInputElement>(".token-dialog-color");
        if (color && parsed && document.activeElement !== color) color.value = parsed.hex;
        const text = dialog.querySelector<HTMLInputElement>(".token-dialog-text");
        if (text && document.activeElement !== text) text.value = token.value;
        const alphaField = dialog.querySelector<HTMLInputElement>(".token-dialog-alpha .ctl-spinner-field");
        if (alphaField && parsed?.alpha != null && document.activeElement !== alphaField) {
          alphaField.value = parsed.alpha.toFixed(2);
        }
      }
    }

    // Theme tab: canvas previews re-mount when the theme PAINT changed
    // (DOM previews follow the CSS variables live)
    if (activeTab === "theme") {
      const paint = themePaint();
      if (paint !== themePaintSignature) {
        themePaintSignature = paint;
        remountCanvasThemePreviews();
      }
    }

    // setting rows
    const snapshot = ctx.settingsSnapshot();
    for (const def of uiDefinitions()) {
      const row = panel.querySelector(`[data-setting-key="${def.name}"]`);
      if (!row) continue;
      const value = snapshot[def.name] ?? def.default;
      const toggle = row.querySelector(".setting-toggle");
      if (toggle) {
        toggle.setAttribute("aria-checked", String(value === "true"));
        continue;
      }
      // the custom DROP-SELECT rows: the trigger re-reads its context's
      // live value through the sync event (the atom's repaint hook)
      const selectTrigger = row.querySelector(".ctl-select");
      if (selectTrigger) {
        selectTrigger.dispatchEvent(new CustomEvent("ctl-select:sync"));
        continue;
      }
      // segmented toggle groups (the Components tab's option rows): the
      // active button follows the current value
      const seg = row.querySelector("[data-role='seg-group']");
      if (seg) {
        seg.querySelectorAll<HTMLButtonElement>(".setting-seg-btn").forEach((btn) => {
          const active = btn.dataset.value === value;
          btn.classList.toggle("active", active);
          btn.setAttribute("aria-pressed", String(active));
        });
        continue;
      }
      const input = row.querySelector("input");
      if (input instanceof HTMLInputElement && document.activeElement !== input) {
        input.value = value;
      }
    }

    // UI Components tab: the preview re-mounts when its input values
    // changed (the option rows themselves update in place above)
    if (activeTab === "components") {
      const component = componentsList().find((c) => c.id === selectedComponentId);
      if (component) {
        const nextSignature = [
          component.id,
          ...component.settingsKeys.map((key) => `${key}=${snapshot[key] ?? ""}`),
        ].join("|");
        if (nextSignature !== previewSignature) {
          const slot = panel.querySelector<HTMLElement>(".uic-preview-slot");
          if (slot) mountComponentPreview(slot);
        }
      }
    }

    // Docking tab: the sticky preview re-mounts the same way (the docking
    // surface's own settings — split slider thickness, minimums, … — feed it)
    if (activeTab === "docking") {
      const component = dockingSurfaceComponent();
      if (component) {
        const nextSignature = [
          component.id,
          ...component.settingsKeys.map((key) => `${key}=${snapshot[key] ?? ""}`),
        ].join("|");
        if (nextSignature !== dockingPreviewSignature) {
          const slot = panel.querySelector<HTMLElement>(".dock-preview-slot");
          if (slot) mountDockingPreview(slot);
        }
      }
    }

    // Shortcuts tab: chips refresh from the live read model (rebinds)
    if (activeTab === "shortcuts") {
      refreshShortcutChips();
    }
  }

  function onState(): void {
    const openNow = ctx.isSettingsOpen();
    if (openNow) {
      const sig = signature();
      if (!wasOpen || sig !== structuralSignature) {
        structuralSignature = sig;
        // keep the reader's place: theme/mode switches rebuild the body —
        // restore the scroll offset onto the fresh scroller
        const scrollTop = body?.scrollTop ?? 0;
        rebuild();
        if (body) body.scrollTop = scrollTop;
        backdrop.classList.add("open");
      } else {
        sync();
      }
    } else if (wasOpen) {
      backdrop.classList.remove("open");
    }
    wasOpen = openNow;
  }

  const unsubscribeState = ctx.onStateChange(onState);
  cleanups.push(unsubscribeState);
  const unsubscribeSettings = ctx.onSettingsChange(onState);
  cleanups.push(unsubscribeSettings);

  /* ---- closing ---- */

  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) ctx.setSettingsOpen(false);
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    if (ctx.isSettingsOpen() && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      ctx.setSettingsOpen(false);
    }
  };
  document.addEventListener("keydown", onKeyDown);
  cleanups.push(() => document.removeEventListener("keydown", onKeyDown));

  // initial state (mount while already open)
  onState();

  host.append(backdrop);

  return () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    stopShortcutListening?.();
    stopShortcutListening = null;
    previewDispose?.();
    previewDispose = null;
    dockingPreviewDispose?.();
    dockingPreviewDispose = null;
    disposeThemePreviews();
    disposeRows();
    closeTokenDialog();
    backdrop.remove();
  };
}
