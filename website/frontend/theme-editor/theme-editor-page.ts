/**
 * AppShell — website Theme Editor page (route `/theme-editor`).
 *
 * A theme editor whose THEME SELECT and TOKENS EDIT sections mirror the
 * daisyUI theme generator page as closely (1-1) as possible — the plain
 * theme rows (a 2×2-dot preview box + the name + the trailing check of
 * the active row), the Customize column (the Name field, the two-button
 * row, the divider-headed token groups with swatch tiles that open a
 * per-token dialog) — while the COMPONENTS DEMO pane previews ONLY the
 * atom single components: the color ramp, color ranges, color wheel,
 * color circle, toggles group, button, switch, badge, avatar, swatches
 * grid, marquee, calendar and the world-map orb — nothing else.
 *
 * The backend (registry, tokens, persistence, preview catalog) is the SAME
 * one the applications use — injected by targets/web/bootstrap so this
 * module never imports outside the website package. Token edits call the
 * api (persist + apply to the document); change notifications update the
 * inputs IN PLACE (never rebuilding while an input is focused) and
 * re-mount only the canvas-based previews.
 *
 * USER-DEFINED THEME MODES: the mode toggle renders one button per mode the
 * active theme provides — the builtin Dark/Light pair plus any number of
 * user-created modes ("Sepia", "Dusk", …) with create/rename/remove flows
 * (each new mode seeds from a copy of the current palette). CUSTOM TOKEN
 * values render the SUITABLE component per value kind: color-ish props get
 * the swatch + color picker + hex text + alpha spinner, pure numbers (with
 * optional unit) the SPINNER atom + unit select, anything else a text
 * input — and a "+ Add custom token" form makes tokens creatable directly
 * (not only through the element-inspect flow).
 *
 * Architecture position: website/frontend/theme-editor (website page).
 * Spec: docs/02-formal-architecture-specification.md §26 (Deployment
 * Profiles — website frontend); §15 (Theming).
 */

import { h, parseSvg } from "../shared/dom";
import { buildSiteHeader, buildSiteFooter } from "../shared/site-chrome";
import "./theme-editor.css";

/* ------------------------------------------------------------------ */
/* Public API (implemented by targets/web/bootstrap)                   */
/* ------------------------------------------------------------------ */

/** Theme appearance mode — an open string: the builtin "dark"/"light"
 *  plus any USER-DEFINED mode the theme carries. */
export type ThemeMode = string;

/** One theme as presented in the select list. */
export interface ThemeSummary {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  /** The modes this theme provides (builtin + user-defined). */
  readonly modes: readonly ThemeMode[];
  /** Display label per mode id ("Dark"/"Light" or the user-defined label) —
   *  what the mode toggle renders. */
  readonly modeLabels: Readonly<Record<string, string>>;
  /** The ids of this theme's USER-DEFINED modes (rename/remove targets;
   *  builtin dark/light are absent and never removable). */
  readonly customModes: readonly string[];
  /** Mini-palette (the theme's current-mode colors) for the list rows. */
  readonly palette: {
    readonly background: string;
    readonly card: string;
    readonly border: string;
    readonly foreground: string;
    readonly ci: string;
    readonly ct: string;
    readonly ce: string;
  };
}

/** One editable design token. */
export interface ThemeTokenRow {
  readonly key: string;
  readonly label: string;
  readonly group: string;
  readonly type: "color" | "number" | "string";
  readonly value: string;
  readonly customized: boolean;
}

/** One non-interactive preview card (a reusable-component demo). */
export interface PreviewCard {
  readonly id: string;
  readonly label: string;
  /** Canvas/WebGL demos are re-mounted on theme changes to re-paint. */
  readonly canvas: boolean;
  /** Preferred host height (px) for percentage-rooted components (the world
   *  orb, the board canvas, the 3D viewport) — block hosts set it as the
   *  host's explicit height so the `height: 100%` chain resolves. */
  readonly minHeight?: number;
  mount(host: HTMLElement): () => void;
}

/** One element-scoped CUSTOM TOKEN (the inspect system's pick): a CSS
 *  declaration (`selector { prop: value }`) stored with the active theme +
 *  mode and applied document-wide, re-skinning every matching component. */
export interface CustomTokenRow {
  readonly id: string;
  readonly label: string;
  readonly selector: string;
  readonly prop: string;
  readonly value: string;
}

/** The SPINNER control atom's mount surface (bootstrap's adapter over the
 *  shared reusable controls — the native number input's replacement:
 *  tick by click, hold to spin, typed edits). */
export interface SpinnerMountOptions {
  min: number;
  max: number;
  step: number;
  decimals?: number;
  width?: string;
  label?: string;
}

export type SpinnerMount = (
  host: HTMLElement,
  options: SpinnerMountOptions,
  get: () => number,
  set: (value: number) => void,
) => () => void;

/** One preview column (a labeled family of demo cards). */
export interface PreviewColumn {
  readonly title: string;
  readonly cards: readonly PreviewCard[];
}

/** The editor's backend (theme registry + persistence + preview catalog). */
export interface ThemeEditorApi {
  themes(): readonly ThemeSummary[];
  activeThemeId(): string;
  setTheme(id: string): void;
  themeMode(): ThemeMode;
  setThemeMode(mode: ThemeMode): void;
  /** Creates a user-defined mode on the ACTIVE theme, seeded from the
   *  current mode's effective palette, and switches to it. */
  addThemeMode(label: string): void;
  /** Renames a user-defined mode (builtin dark/light labels are fixed). */
  renameThemeMode(mode: string, label: string): void;
  /** Removes a user-defined mode (builtin dark/light are not removable;
   *  removing the active mode falls back to the theme's base mode). */
  removeThemeMode(mode: string): void;
  tokens(): readonly ThemeTokenRow[];
  setToken(key: string, value: string): void;
  resetToken(key: string): void;
  resetCustomizations(): void;
  hasCustomizations(): boolean;
  columns(): readonly PreviewColumn[];
  /** Mount the spinner atom (the shared controls adapter). */
  mountSpinner: SpinnerMount;
  /** The theme + mode's element-scoped custom tokens (inspect picks). */
  customTokens(): readonly CustomTokenRow[];
  /** Upserts a custom token (matched by selector + prop). */
  addCustomToken(def: { selector: string; prop: string; value: string; label?: string }): void;
  /** Edits one custom token's value. */
  setCustomToken(id: string, value: string): void;
  /** Removes one custom token. */
  resetCustomToken(id: string): void;
  subscribe(cb: () => void): () => void;
}

/* ------------------------------------------------------------------ */
/* Local helpers (mirrors of the settings panel's editor controls)     */
/* ------------------------------------------------------------------ */

const HEX_RE = /^#([0-9a-fA-F]{6})$/;
const RGBA_RE = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*(?:,\s*([0-9.]+)\s*)?\)$/;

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

/** Composes `rgba(r, g, b, alpha)` from a hex color. */
function withAlpha(hex: string, alpha: number): string {
  const parsed = parseCssColor(hex) ?? { hex: "#000000", alpha: null };
  const r = parseInt(parsed.hex.slice(1, 3), 16);
  const g = parseInt(parsed.hex.slice(3, 5), 16);
  const b = parseInt(parsed.hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Black-or-white text color for the label shown INSIDE a color tile. */
function contrastText(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "var(--dock-fg)";
  const r = parseInt(m[1].slice(0, 2), 16) / 255;
  const g = parseInt(m[1].slice(2, 4), 16) / 255;
  const b = parseInt(m[1].slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.45 ? "rgba(0,0,0,0.82)" : "rgba(255,255,255,0.92)";
}

/** The token key → the short label inside its swatch tile. */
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
  boardSubGrid: "sub",
  boardLattice: "lat",
  viewportBackground: "bg",
  viewportGrid: "grid",
  viewportSubGrid: "sub",
  worldOrbAccent: "acc",
  worldOrbOcean: "sea",
  worldOrbLand: "land",
  worldOrbSpace: "space",
  trackAccent: "sel",
  trackKeyframe: "kf",
  trackPlayhead: "play",
  trackClip: "clip",
  trackDanger: "dng",
  trackOk: "ok",
};

/** The token key → the CSS custom property it feeds ("Copy CSS" export). */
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
  ["tabStyle", "--dock-tab-join"],
  ["boardBackground", "--board-bg"],
  ["boardAccent", "--board-accent"],
  ["boardGrid", "--board-grid"],
  ["boardSubGrid", "--board-subgrid"],
  ["boardLattice", "--board-lattice"],
  ["viewportBackground", "--vp3d-bg"],
  ["viewportGrid", "--vp3d-grid"],
  ["viewportSubGrid", "--vp3d-subgrid"],
  ["worldOrbAccent", "--wmo-accent"],
  ["worldOrbOcean", "--wmo-ocean"],
  ["worldOrbLand", "--wmo-land"],
  ["worldOrbSpace", "--wmo-space"],
  ["trackAccent", "--ate-accent"],
  ["trackKeyframe", "--ate-kf"],
  ["trackPlayhead", "--ate-playhead"],
  ["trackClip", "--ate-clip"],
  ["trackDanger", "--ate-danger"],
  ["trackOk", "--ate-ok"],
];

/** The active theme's tokens as a `:root { --dock-*: … }` CSS block. */
function buildThemeCss(tokens: readonly ThemeTokenRow[]): string {
  const byKey = new Map(tokens.map((t) => [t.key, t.value]));
  const lines: string[] = [];
  for (const [key, cssVar] of TOKEN_CSS_VARS) {
    const value = byKey.get(key);
    if (value == null) continue;
    let out = value;
    if (key === "radius" || key === "padding" || key === "margin") out = `${value}px`;
    else if (key === "tabStyle") out = value === "connected" ? "1" : "0";
    lines.push(`  ${cssVar}: ${out};`);
  }
  return `:root {\n${lines.join("\n")}\n}`;
}

/** Copies text to the clipboard (with the legacy fallback). */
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

/* ------------------------------------------------------------------ */
/* Glyphs                                                              */
/* ------------------------------------------------------------------ */

const ICON_CHECK =
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<polyline points="20 6 9 17 4 12"/>` +
  `</svg>`;

const ICON_PENCIL =
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M12 20h9"/>` +
  `<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>` +
  `</svg>`;

const ICON_CLIPBOARD =
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>` +
  `<rect x="8" y="2" width="8" height="4" rx="1"/>` +
  `</svg>`;

const ICON_CROSSHAIR =
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>` +
  `<circle cx="12" cy="12" r="6"/>` +
  `</svg>`;

/* ------------------------------------------------------------------ */
/* The element-inspect system's curated CSS properties                 */
/* ------------------------------------------------------------------ */

/** The CSS properties the inspect dialog offers (color flags drive the
 *  editor kind — the same color input + text pair the token dialogs use). */
const INSPECT_PROPS: ReadonlyArray<{ prop: string; color: boolean }> = [
  { prop: "background-color", color: true },
  { prop: "color", color: true },
  { prop: "border-color", color: true },
  { prop: "border-radius", color: false },
  { prop: "border-width", color: false },
  { prop: "padding", color: false },
  { prop: "margin", color: false },
  { prop: "font-size", color: false },
  { prop: "font-weight", color: false },
  { prop: "opacity", color: false },
  { prop: "box-shadow", color: false },
];

/** The inspected element's selector + devtools-style chip label. */
function describeElement(el: HTMLElement): { selector: string; chip: string } {
  const tag = el.tagName.toLowerCase();
  const classes = Array.from(el.classList).filter((c) => c.length > 0);
  const chip = tag + (classes.length > 0 ? `.${classes.join(".")}` : "");
  const selector = classes.length > 0 ? `.${classes.join(".")}` : tag;
  return { selector, chip };
}

/* ------------------------------------------------------------------ */
/* Page mount                                                          */
/* ------------------------------------------------------------------ */

/**
 * Builds the Theme Editor page inside `host` and returns a dispose
 * function that removes all listeners, disposes every preview and clears
 * the host.
 */
export function mountThemeEditorPage(host: HTMLElement, api: ThemeEditorApi): () => void {
  const cleanups: Array<() => void> = [];
  const listen = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
  ): void => {
    target.addEventListener(type, listener);
    cleanups.push(() => target.removeEventListener(type, listener));
  };

  const { el: header, dispose: disposeHeader } = buildSiteHeader("theme-editor");
  const { el: footer } = buildSiteFooter();
  const main = h("main", "ash-main");
  const page = h("div", "ash-page", header, main, footer);

  /* ----- page hero ----- */

  main.append(
    h(
      "section",
      "ash-page-hero",
      h(
        "div",
        "ash-container",
        h("span", "ash-kicker", "Theme Editor"),
        h("h1", "", "Theme editor"),
        h(
          "p",
          "ash-page-lead",
          "Pick a theme, flip its mode, then edit any of the design tokens — colors, radius, " +
            "spacing, fonts — and watch the live components follow. Edits persist per theme and " +
            "apply everywhere: this site and every application."
        )
      )
    )
  );

  /* ----- the three-pane workspace ----- */

  const workspace = h("div", "ash-container te-workspace");
  const layout = h("div", "te-layout");
  workspace.append(layout);
  main.append(h("section", "te-zone", workspace));

  /* ================= Pane 1 — theme select (daisyUI list) ============= */

  const themeList = h("div", "te-theme-list");
  themeList.setAttribute("role", "listbox");
  themeList.setAttribute("aria-label", "Themes");

  /** One daisyUI-style theme row: [2×2-dot preview][name][check]. */
  const buildThemeRow = (theme: ThemeSummary): HTMLElement => {
    const p = theme.palette;

    const dot = (color: string): HTMLElement => {
      const d = h("span", "te-theme-dot");
      d.style.background = color;
      return d;
    };
    const swatch = h(
      "span",
      "te-theme-swatch",
      dot(p.background),
      dot(p.foreground),
      dot(p.ci),
      dot(p.ct),
    );
    swatch.style.background = p.background;
    swatch.style.borderColor = p.border;

    const check = parseSvg(ICON_CHECK);
    check.classList.add("te-theme-check");

    const row = h(
      "button",
      "te-theme-row",
      swatch,
      h("span", "te-theme-row-text", h("span", "te-theme-name", theme.name)),
      check,
    );
    row.type = "button";
    row.dataset.themeId = theme.id;
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", theme.id === api.activeThemeId() ? "true" : "false");
    if (theme.id === api.activeThemeId()) row.classList.add("is-active");
    if (theme.description) row.title = theme.description;
    listen(row, "click", () => api.setTheme(theme.id));
    return row;
  };

  const renderThemes = (): void => {
    themeList.replaceChildren();
    for (const theme of api.themes()) themeList.append(buildThemeRow(theme));
  };

  const themesPane = h(
    "div",
    "te-pane te-pane--themes",
    h("div", "te-pane-head", h("span", "te-pane-title-big", "Themes")),
    themeList,
  );

  /* ============ Pane 2 — the Customize column (daisyUI) ============== */

  const tokenScroll = h("div", "te-token-scroll");

  // the Name field — the active theme's name (readonly) + pencil
  const nameInput = h("input", "te-name-input") as HTMLInputElement;
  nameInput.type = "text";
  nameInput.readOnly = true;
  nameInput.dataset.role = "theme-name-input";
  nameInput.setAttribute("aria-label", "Theme name");
  const activeSummary = (): ThemeSummary | undefined =>
    api.themes().find((t) => t.id === api.activeThemeId());
  nameInput.value = activeSummary()?.name ?? "";

  tokenScroll.append(
    h("label", "te-name", h("span", "te-name-label", "Name"), nameInput, parseSvg(ICON_PENCIL)),
  );

  // the mode segmented toggle — one button per mode of the active theme
  // (builtin Dark/Light + the user-defined ones) plus the "+" add button
  const modeToggle = h("div", "te-mode-toggle");
  modeToggle.setAttribute("role", "group");
  modeToggle.setAttribute("aria-label", "Theme mode");
  modeToggle.dataset.role = "theme-mode-toggle";

  /* ---- the mode CRUD dialogs (add / remove confirm) ---- */

  let modeDialog: HTMLElement | null = null;

  const closeModeDialog = (): void => {
    if (modeDialog) modeDialog.remove();
    modeDialog = null;
  };

  /** A small modal over the shared .te-dialog chrome; `focus` receives the
   *  initial focus (defaults to the dialog itself). */
  const openModeDialog = (
    title: string,
    body: HTMLElement,
    actions: ReadonlyArray<{ label: string; primary?: boolean; run: () => void }>,
    focus?: HTMLElement,
  ): void => {
    closeModeDialog();
    const backdrop = h("div", "te-dialog-backdrop");
    listen(backdrop, "click", (event) => {
      if (event.target === backdrop) closeModeDialog();
    });
    const foot = h("div", "te-dialog-foot");
    for (const action of actions) {
      const btn = h("button", action.primary ? "te-btn te-btn-primary" : "te-btn", action.label);
      btn.type = "button";
      listen(btn, "click", action.run);
      foot.append(btn);
    }
    foot.append(
      (() => {
        const cancel = h("button", "te-btn", "Cancel");
        cancel.type = "button";
        listen(cancel, "click", () => closeModeDialog());
        return cancel;
      })(),
    );
    const dialog = h(
      "div",
      "te-dialog te-dialog--mode",
      h("div", "te-dialog-head", h("span", "te-dialog-title", title)),
      h("div", "te-dialog-body", body),
      foot,
    );
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.tabIndex = -1;
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeModeDialog();
      }
    });
    backdrop.append(dialog);
    page.append(backdrop);
    modeDialog = backdrop;
    (focus ?? dialog).focus();
  };

  /** "Add mode" — a name input; the created mode seeds from a copy of the
   *  CURRENT mode's effective palette and becomes the active one. */
  const openAddModeDialog = (): void => {
    const active = api.themes().find((t) => t.id === api.activeThemeId());
    const currentLabel = active?.modeLabels?.[api.themeMode()] ?? api.themeMode();
    const input = h("input", "te-input te-mode-name-input") as HTMLInputElement;
    input.type = "text";
    input.placeholder = "Name the new mode (e.g. Sepia)";
    input.setAttribute("aria-label", "New mode name");
    const note = h(
      "p",
      "te-dialog-note",
      `Starts as a copy of the current "${currentLabel}" palette — then customize any token under it, exactly like Dark or Light.`,
    );
    const create = (): void => {
      const name = input.value.trim();
      if (!name) {
        input.focus();
        return;
      }
      api.addThemeMode(name);
      closeModeDialog();
    };
    listen(input, "keydown", (event) => {
      if (event.key === "Enter") create();
    });
    openModeDialog(
      "Add mode",
      h("div", "te-mode-form", input, note),
      [{ label: "Create mode", primary: true, run: create }],
      input,
    );
  };

  /** "Remove mode" — a confirm dialog (the builtin Dark/Light never remove). */
  const openRemoveModeDialog = (mode: string, label: string): void => {
    const note = h(
      "p",
      "te-dialog-note",
      `Remove the mode "${label}"? Its token edits go with it — the builtin Dark/Light modes stay untouched.`,
    );
    openModeDialog("Remove mode", h("div", "te-mode-form", note), [
      {
        label: "Remove",
        primary: true,
        run: () => {
          api.removeThemeMode(mode);
          closeModeDialog();
        },
      },
    ]);
  };

  /** Swaps a custom mode button's label for an inline rename input (Enter
   *  commits, Escape reverts; blur after a settled keydown commits). */
  const startModeRename = (btn: HTMLButtonElement, mode: string, label: string): void => {
    const text = btn.querySelector<HTMLElement>(".te-mode-btn-text");
    if (!text || btn.classList.contains("is-renaming")) return;
    const input = h("input", "te-input te-mode-rename") as HTMLInputElement;
    input.type = "text";
    input.value = label;
    input.setAttribute("aria-label", `Rename the "${label}" mode`);
    let settled = false;
    const restore = (): void => {
      if (settled) return;
      settled = true;
      text.textContent = label;
      btn.classList.remove("is-renaming");
    };
    const commit = (): void => {
      if (settled) return;
      settled = true;
      const next = input.value.trim();
      text.textContent = next || label;
      btn.classList.remove("is-renaming");
      if (next && next !== label) api.renameThemeMode(mode, next);
    };
    btn.classList.add("is-renaming");
    text.textContent = "";
    text.append(input);
    listen(input, "keydown", (event) => {
      if (event.key === "Enter") commit();
      else if (event.key === "Escape") restore();
    });
    listen(input, "blur", commit);
    input.focus();
    input.select();
  };

  /** One button per mode — the label (builtin or the user-defined one) plus,
   *  on user-defined modes only, the hover mini-actions pencil/✕. */
  const renderModeToggle = (): void => {
    const themes = api.themes();
    const active = themes.find((t) => t.id === api.activeThemeId()) ?? themes[0];
    const modes: ThemeMode[] = active ? [...active.modes] : ["dark"];
    const labels = active?.modeLabels ?? {};
    const customIds = new Set(active?.customModes ?? []);
    const current = api.themeMode();

    modeToggle.replaceChildren();
    for (const mode of modes) {
      const label = labels[mode] ?? mode;
      const btn = h("button", "te-mode-btn");
      btn.type = "button";
      btn.dataset.mode = mode;
      btn.title = customIds.has(mode)
        ? `${label} mode (user-defined)`
        : `${label} mode`;
      if (mode === current) btn.classList.add("is-active");
      if (customIds.has(mode)) {
        btn.classList.add("te-mode-btn--custom");
        btn.append(h("span", "te-mode-btn-text", label));
        const rename = h("button", "te-mode-act", parseSvg(ICON_PENCIL));
        rename.type = "button";
        rename.title = `Rename "${label}"`;
        rename.setAttribute("aria-label", rename.title);
        listen(rename, "click", (event) => {
          event.stopPropagation();
          startModeRename(btn, mode, label);
        });
        const remove = h("button", "te-mode-act", "\u2715");
        remove.type = "button";
        remove.title = `Remove the "${label}" mode`;
        remove.setAttribute("aria-label", remove.title);
        listen(remove, "click", (event) => {
          event.stopPropagation();
          openRemoveModeDialog(mode, label);
        });
        btn.append(rename, remove);
      } else {
        btn.textContent = label;
      }
      listen(btn, "click", () => api.setThemeMode(mode));
      modeToggle.append(btn);
    }

    // the "+" button — create a user-defined mode on the active theme
    const addBtn = h("button", "te-mode-btn te-mode-add", "+");
    addBtn.type = "button";
    addBtn.title = "Add a custom mode to this theme";
    addBtn.setAttribute("aria-label", addBtn.title);
    listen(addBtn, "click", () => openAddModeDialog());
    modeToggle.append(addBtn);
  };

  // the two-button row (daisyUI: Random + CSS) — Reset edits | Copy CSS
  const resetAllBtn = h("button", "te-btn", "Reset edits");
  resetAllBtn.type = "button";
  resetAllBtn.dataset.role = "reset-theme-edits";
  resetAllBtn.title = "Reset every customized token of the active theme";
  resetAllBtn.hidden = !api.hasCustomizations();
  listen(resetAllBtn, "click", () => api.resetCustomizations());

  const copyLabel = h("span", "te-copy-label", "Copy CSS");
  const copyCssBtn = h("button", "te-btn te-btn-primary", parseSvg(ICON_CLIPBOARD), copyLabel);
  copyCssBtn.type = "button";
  copyCssBtn.dataset.role = "copy-theme-css";
  copyCssBtn.title = "Copy the active theme's tokens as CSS custom properties";
  listen(copyCssBtn, "click", () => {
    const ok = copyText(buildThemeCss(api.tokens()));
    copyLabel.textContent = ok ? "Copied ✓" : "Copy failed";
    window.setTimeout(() => {
      copyLabel.textContent = "Copy CSS";
    }, 1600);
  });

  const tools = h("div", "te-tools");
  tools.append(modeToggle, resetAllBtn, copyCssBtn);
  tokenScroll.append(tools);

  // ---- the token groups: divider headings + swatch tiles / field rows ----

  /** Paints one tile from the token's live value. */
  const paintTile = (tile: HTMLElement, token: ThemeTokenRow): void => {
    const parsed = parseCssColor(token.value);
    tile.style.background = token.value;
    tile.classList.toggle("is-customized", token.customized);
    tile.title = `${token.label} — ${token.value}`;
    const label = tile.querySelector<HTMLElement>(".te-tile-label");
    if (label) label.style.color = contrastText(parsed?.hex ?? "");
  };

  /** Builds one swatch TILE — click opens the per-token dialog. */
  const buildTile = (token: ThemeTokenRow): HTMLElement => {
    const tile = h("button", "te-tile") as HTMLButtonElement;
    tile.type = "button";
    tile.dataset.tokenKey = token.key;
    tile.setAttribute("aria-label", `Edit ${token.label}`);
    tile.append(h("span", "te-tile-label", TOKEN_TILE_LABELS[token.key] ?? token.label.toLowerCase()));
    paintTile(tile, token);
    listen(tile, "click", () => openTokenDialog(token.key));
    return tile;
  };

  /** One tile CELL: the swatch over its full label. */
  const buildTileCell = (token: ThemeTokenRow): HTMLElement =>
    h(
      "div",
      "te-tile-cell",
      buildTile(token),
      h("span", "te-tile-name", token.label),
    );

  /** One compact FIELD row (numbers / strings: radius, padding, fonts).
   *  Number tokens carry the SPINNER atom (the native number input's
   *  replacement — tick / hold-to-spin / typed edits). */
  const buildFieldRow = (token: ThemeTokenRow): HTMLElement => {
    const row = h("div", "te-token-row");
    row.dataset.tokenKey = token.key;
    if (token.customized) row.classList.add("is-customized");

    const controls = h("div", "te-token-controls");
    if (token.type === "number") {
      const spinnerHost = h("div", "te-token-spinner");
      const liveValue = (): number => {
        const current = api.tokens().find((t) => t.key === token.key);
        const num = Number(current?.value ?? token.value);
        return Number.isFinite(num) ? num : 0;
      };
      const disposeSpinner = api.mountSpinner(
        spinnerHost,
        { min: 0, max: 200, step: 1, width: "84px", label: token.label },
        liveValue,
        (value) => api.setToken(token.key, String(Math.round(value))),
      );
      cleanups.push(disposeSpinner);
      controls.append(spinnerHost);
    } else {
      const input = h("input", "te-input te-token-text") as HTMLInputElement;
      input.type = "text";
      input.value = token.value;
      input.setAttribute("aria-label", token.label);
      listen(input, "input", () => api.setToken(token.key, input.value));
      controls.append(input);
    }
    row.append(h("div", "te-token-row-label", token.label), controls);
    return row;
  };

  const renderTokens = (): void => {
    tokenGroupsHost.replaceChildren();
    const groups = new Map<string, ThemeTokenRow[]>();
    for (const token of api.tokens()) {
      const list = groups.get(token.group) ?? [];
      list.push(token);
      groups.set(token.group, list);
    }
    for (const [group, tokens] of groups) {
      const tiles = h("div", "te-tiles");
      const fields = h("div", "te-token-fields");
      for (const token of tokens) {
        if (token.type === "color") tiles.append(buildTileCell(token));
        else fields.append(buildFieldRow(token));
      }
      const divider = h("h4", "te-divider", h("span", "", group));
      tokenGroupsHost.append(divider);
      if (tiles.childElementCount > 0) tokenGroupsHost.append(tiles);
      if (fields.childElementCount > 0) tokenGroupsHost.append(fields);
    }
  };

  const tokenGroupsHost = h("div");
  tokenScroll.append(tokenGroupsHost);

  /* ---- the CUSTOM TOKENS group (inspect picks + directly added ones) ---- */

  const customTokensHost = h("div");
  tokenScroll.append(customTokensHost);

  // null sentinel: the FIRST sync always renders the group — the "+ Add
  // custom token" form shows even while the token set is empty
  let customTokensSig: string | null = null;

  /** A CSS property name that takes a color value (swatch/picker editing) —
   *  geometry border props (width/radius/style) are NOT color props. */
  const isColorProp = (prop: string): boolean =>
    /(^background)|(color$)|(^border)|(^fill)|(^stroke)|(^outline)/i.test(prop) &&
    !/^border-(width|radius|style)/i.test(prop);

  /** A pure number optionally carrying a CSS unit — spinner editing. */
  const NUMBER_WITH_UNIT_RE = /^(-?\d+(?:\.\d+)?)(px|%|em|rem|ex|ch|vh|vw|vmin|vmax|deg|rad|ms|s|pt)?$/;

  /** The suitable editor kind for one custom-token value: color-ish props
   *  with a parseable color, pure numbers (optionally with a unit), else
   *  text. The ADD form passes `allowEmptyColor` so a color prop offers the
   *  picker before any value exists. */
  const valueKindOf = (prop: string, value: string, allowEmptyColor = false): "color" | "number" | "text" => {
    if (isColorProp(prop)) {
      if (parseCssColor(value)) return "color";
      if (allowEmptyColor) return "color";
      return "text";
    }
    if (NUMBER_WITH_UNIT_RE.test(value.trim())) return "number";
    return "text";
  };

  /** A custom-token value editor: the element, its kind (for focus-preserving
   *  re-renders) and an in-place value sync (each inner control skips itself
   *  while focused — never fighting input). */
  interface ValueEditor {
    readonly el: HTMLElement;
    readonly kind: "color" | "number" | "text";
    sync(value: string): void;
  }

  /** Builds the SUITABLE value editor for one custom-token value (the same
   *  widgets the token dialogs use): color-ish props get the swatch chip +
   *  color picker + hex text + an alpha spinner riding along with the
   *  value's alpha component; pure numbers (with an optional unit) get the
   *  SPINNER atom + a unit select; anything else stays a text input. */
  const buildCustomTokenValueEditor = (
    prop: string,
    ariaLabel: string,
    initial: string,
    onCommit: (value: string) => void,
    kind: "color" | "number" | "text" = valueKindOf(prop, initial),
  ): ValueEditor => {
    if (kind === "color") {
      // ---- the COLOR editor: swatch + picker + hex text + alpha spinner ----
      const host = h("div", "te-ctv te-ctv--color");
      const parsed = parseCssColor(initial);
      const swatch = h("span", "te-ctv-swatch");
      const color = h("input", "te-ctv-color") as HTMLInputElement;
      color.type = "color";
      color.value = parsed?.hex ?? "#000000";
      color.title = `${ariaLabel} color`;
      color.setAttribute("aria-label", `${ariaLabel} color`);
      const text = h("input", "te-input te-ctv-text") as HTMLInputElement;
      text.type = "text";
      text.value = initial;
      text.title = `${prop} — CSS value`;
      text.setAttribute("aria-label", `${ariaLabel} value`);
      listen(text, "input", () => onCommit(text.value));

      // the alpha spinner mounts/unmounts with the value's alpha component
      let alphaHost: HTMLElement | null = null;
      let alphaDispose: (() => void) | null = null;
      const paint = (value: string): void => {
        const parsedNow = parseCssColor(value);
        swatch.style.background = value;
        swatch.title = value;
        if (parsedNow && color !== document.activeElement && color.value !== parsedNow.hex) {
          color.value = parsedNow.hex;
        }
        if (text !== document.activeElement) text.value = value;
        const needAlpha = parsedNow?.alpha != null;
        if (needAlpha && !alphaHost) {
          alphaHost = h("div", "te-ctv-alpha");
          alphaDispose = api.mountSpinner(
            alphaHost,
            { min: 0, max: 1, step: 0.05, decimals: 2, width: "72px", label: `${ariaLabel} alpha` },
            () => parseCssColor(text.value)?.alpha ?? 1,
            (alpha) => {
              const hex = parseCssColor(text.value)?.hex ?? color.value;
              onCommit(withAlpha(hex, Math.max(0, Math.min(1, alpha))));
            },
          );
          cleanups.push(() => alphaDispose?.());
          host.append(alphaHost);
        } else if (!needAlpha && alphaHost) {
          alphaHost.remove();
          alphaHost = null;
        }
      };
      paint(initial);
      // picking composes with the CURRENT alpha (the text field is the truth)
      listen(color, "input", () => {
        const alpha = parseCssColor(text.value)?.alpha;
        onCommit(alpha == null ? color.value : withAlpha(color.value, alpha));
      });
      host.append(swatch, color, text);
      return { el: host, kind: "color", sync: paint };
    }

    if (kind === "number") {
      // ---- the NUMBER editor: spinner + unit select ----
      const initialMatch = NUMBER_WITH_UNIT_RE.exec(initial.trim());
      const initialUnit = initialMatch?.[2] ?? "";
      let numeric = Number(initialMatch?.[1] ?? 0);
      const host = h("div", "te-ctv te-ctv--number");
      const spinnerHost = h("div", "te-ctv-spin");
      const unitSelect = h("select", "te-input te-ctv-unit") as HTMLSelectElement;
      const units = ["", "px", "%", "em", "rem"];
      if (!units.includes(initialUnit)) units.push(initialUnit);
      for (const unit of units) {
        const option = document.createElement("option");
        option.value = unit;
        option.textContent = unit === "" ? "none" : unit;
        unitSelect.append(option);
      }
      unitSelect.value = initialUnit;
      unitSelect.title = `${prop} unit`;
      unitSelect.setAttribute("aria-label", `${ariaLabel} unit`);
      const commit = (value: number, unit: string): void => {
        const rounded = Number.isInteger(value) ? value : Math.round(value * 100) / 100;
        onCommit(`${rounded}${unit}`);
      };
      const disposeSpinner = api.mountSpinner(
        spinnerHost,
        { min: -9999, max: 9999, step: 1, width: "72px", label: ariaLabel },
        () => numeric,
        (value) => {
          numeric = value;
          commit(value, unitSelect.value);
        },
      );
      cleanups.push(disposeSpinner);
      listen(unitSelect, "change", () => commit(numeric, unitSelect.value));
      host.append(spinnerHost, unitSelect);
      return {
        el: host,
        kind: "number",
        sync: (value: string): void => {
          const match = NUMBER_WITH_UNIT_RE.exec(value.trim());
          if (!match) return;
          numeric = Number(match[1]);
          const field = spinnerHost.querySelector<HTMLInputElement>(".ctl-spinner-field");
          if (field && field !== document.activeElement) field.value = String(numeric);
          const unit = match[2] ?? "";
          if (unitSelect !== document.activeElement && units.includes(unit)) unitSelect.value = unit;
        },
      };
    }

    // ---- plain text (anything else) ----
    const input = h("input", "te-input te-custom-token-input") as HTMLInputElement;
    input.type = "text";
    input.value = initial;
    input.title = `${prop} — CSS value`;
    input.setAttribute("aria-label", `${ariaLabel} value`);
    listen(input, "input", () => onCommit(input.value));
    return {
      el: input,
      kind: "text",
      sync: (value: string): void => {
        if (input !== document.activeElement) input.value = value;
      },
    };
  };

  /** The "+ Add custom token" form: selector + prop + value (the SUITABLE
   *  component per value kind — the prop input drives which) + the Add
   *  button. `addCustomToken` upserts on the selector+prop pair. */
  const buildAddCustomTokenForm = (): HTMLElement => {
    const form = h("div", "te-ctf");
    const selector = h("input", "te-input te-ctf-selector") as HTMLInputElement;
    selector.type = "text";
    selector.placeholder = "selector (e.g. .dock-panel)";
    selector.setAttribute("aria-label", "New custom token CSS selector");
    const prop = h("input", "te-input te-ctf-prop") as HTMLInputElement;
    prop.type = "text";
    prop.placeholder = "property";
    prop.setAttribute("aria-label", "New custom token CSS property");
    // the curated inspect-properties list as suggestions
    const datalist = h("datalist");
    datalist.id = "te-ctf-props";
    for (const def of INSPECT_PROPS) {
      const option = document.createElement("option");
      option.value = def.prop;
      datalist.append(option);
    }
    prop.setAttribute("list", "te-ctf-props");

    let draft = "";
    let editor: ValueEditor | null = null;
    const valueHost = h("div", "te-ctf-value");
    const rebuildValueEditor = (): void => {
      const kind = valueKindOf(prop.value.trim(), draft, true);
      valueHost.replaceChildren();
      editor = buildCustomTokenValueEditor(
        prop.value.trim() || "value",
        "New custom token",
        draft,
        onDraft,
        kind,
      );
      valueHost.append(editor.el);
    };
    /** Records the draft and — when the value's SHAPE flips the suitable
     *  widget kind (a completed color hex, a plain number) — swaps the
     *  editor and refocuses it so typing flows on. */
    const onDraft = (value: string): void => {
      draft = value;
      const next = valueKindOf(prop.value.trim(), draft, true);
      if (editor && next !== editor.kind) {
        rebuildValueEditor();
        valueHost.querySelector<HTMLElement>("input")?.focus();
      }
    };
    rebuildValueEditor();
    // the prop drives the value widget's kind (color picker / spinner / text)
    // live while typing — a kind flip swaps the editor (the prop field keeps
    // its focus; only the value widget is replaced)
    listen(prop, "input", () => {
      const next = valueKindOf(prop.value.trim(), draft, true);
      if (editor && next !== editor.kind) rebuildValueEditor();
    });

    const add = h("button", "te-btn te-ctf-add", "Add") as HTMLButtonElement;
    add.type = "button";
    add.title = "Upsert the custom token for the active theme and mode";
    listen(add, "click", () => {
      const s = selector.value.trim();
      const p = prop.value.trim();
      const v = draft.trim();
      if (!s || !p || !v) {
        if (!s) selector.focus();
        else if (!p) prop.focus();
        else valueHost.querySelector<HTMLElement>("input, select")?.focus();
        return;
      }
      api.addCustomToken({ selector: s, prop: p, value: v });
      // keep selector + prop for iterating; clear the value for the next one
      draft = "";
      rebuildValueEditor();
    });

    form.append(selector, prop, valueHost, add, datalist);
    return form;
  };

  /** One custom-token row: the value rides the SUITABLE component. */
  const valueEditors = new Map<string, ValueEditor>();

  /** Renders the whole custom-tokens group (called when the token SET — or
   *  a value's editor KIND — changes; value edits sync in place). When a
   *  typing value flips its kind (a completed color hex in a text field),
   *  the row re-renders — the same row's editor is refocused so the typist
   *  keeps their place. */
  const renderCustomTokens = (tokens: readonly CustomTokenRow[]): void => {
    const focusedEl = document.activeElement;
    const focusedId =
      focusedEl instanceof Element
        ? focusedEl.closest(".te-token-row[data-custom-token]")?.getAttribute("data-custom-token")
        : null;
    valueEditors.clear();
    customTokensHost.replaceChildren();
    customTokensHost.append(h("h4", "te-divider", h("span", "", "Custom tokens")));
    customTokensHost.append(buildAddCustomTokenForm());
    if (tokens.length === 0) return;
    const fields = h("div", "te-token-fields");
    for (const token of tokens) {
      const row = h("div", "te-token-row");
      row.dataset.customToken = token.id;
      const controls = h("div", "te-token-controls");
      const editor = buildCustomTokenValueEditor(
        token.prop,
        token.label,
        token.value,
        (value) => api.setCustomToken(token.id, value),
      );
      valueEditors.set(token.id, editor);
      controls.append(editor.el);
      const remove = h("button", "te-token-reset", "\u2715") as HTMLButtonElement;
      remove.type = "button";
      remove.title = `Remove the custom token (${token.prop})`;
      remove.setAttribute("aria-label", remove.title);
      listen(remove, "click", () => api.resetCustomToken(token.id));
      controls.append(remove);
      row.append(h("div", "te-token-row-label", token.label), controls);
      fields.append(row);
    }
    customTokensHost.append(fields);
    if (focusedId) {
      const row = customTokensHost.querySelector<HTMLElement>(
        `.te-token-row[data-custom-token="${focusedId}"]`,
      );
      row?.querySelector<HTMLElement>("input")?.focus();
    }
  };

  /** In-place sync — re-renders only when the token SET (or a value's
   *  editor kind) changes, otherwise updates the editors' values (never
   *  fighting focus). */
  const syncCustomTokens = (): void => {
    const tokens = api.customTokens();
    const sig = tokens.map((t) => `${t.id}:${valueKindOf(t.prop, t.value)}`).join("|");
    if (sig !== customTokensSig) {
      customTokensSig = sig;
      renderCustomTokens(tokens);
      return;
    }
    for (const token of tokens) {
      const editor = valueEditors.get(token.id);
      if (editor) editor.sync(token.value);
    }
  };

  const tokensPane = h("div", "te-pane te-pane--tokens", tokenScroll);

  /* ---- the per-token color dialog (daisyUI opens a modal per swatch) ---- */

  let tokenDialog: HTMLElement | null = null;
  let tokenDialogKey: string | null = null;

  const closeTokenDialog = (): void => {
    if (tokenDialog) tokenDialog.remove();
    tokenDialog = null;
    tokenDialogKey = null;
  };

  const openTokenDialog = (key: string): void => {
    closeTokenDialog();
    const token = api.tokens().find((t) => t.key === key);
    if (!token || token.type !== "color") return;
    tokenDialogKey = key;

    const backdrop = h("div", "te-dialog-backdrop");
    backdrop.dataset.tokenKey = key;
    listen(backdrop, "click", (event) => {
      if (event.target === backdrop) closeTokenDialog();
    });

    const parsed = parseCssColor(token.value);

    const color = h("input", "te-dialog-color") as HTMLInputElement;
    color.type = "color";
    if (parsed) color.value = parsed.hex;
    color.setAttribute("aria-label", `${token.label} color`);

    const text = h("input", "te-input te-dialog-text") as HTMLInputElement;
    text.type = "text";
    text.value = token.value;
    text.setAttribute("aria-label", `${token.label} value`);
    listen(text, "input", () => api.setToken(token.key, text.value));

    let alphaHost: HTMLElement | null = null;
    if (parsed?.alpha != null) {
      alphaHost = h("div", "te-dialog-alpha");
      const initialAlpha = parsed.alpha;
      const disposeSpinner = api.mountSpinner(
        alphaHost,
        { min: 0, max: 1, step: 0.05, decimals: 2, width: "84px", label: `${token.label} alpha` },
        () => {
          const current = api.tokens().find((t) => t.key === token.key);
          const parsedNow = current ? parseCssColor(current.value) : null;
          return parsedNow?.alpha ?? initialAlpha;
        },
        (value) => api.setToken(token.key, withAlpha(color.value, Math.max(0, Math.min(1, value)))),
      );
      cleanups.push(disposeSpinner);
    }

    listen(color, "input", () => {
      // an alpha spinner present → compose with its current field text
      const alphaField = alphaHost?.querySelector<HTMLInputElement>(".ctl-spinner-field");
      const a = alphaField
        ? Math.max(0, Math.min(1, Number(alphaField.value) || 0))
        : null;
      api.setToken(token.key, a == null ? color.value : withAlpha(color.value, a));
    });

    const reset = h("button", "te-token-reset", "↺");
    reset.type = "button";
    reset.title = `Reset ${token.label} to the theme's built-in value`;
    reset.setAttribute("aria-label", reset.title);
    listen(reset, "click", () => api.resetToken(token.key));

    const done = h("button", "te-btn", "Done");
    done.type = "button";
    listen(done, "click", () => closeTokenDialog());

    const dialog = h(
      "div",
      "te-dialog",
      h(
        "div",
        "te-dialog-head",
        h("span", "te-dialog-title", token.label),
        h("span", "te-dialog-value", token.value),
      ),
      h("div", "te-dialog-body", color, text, alphaHost, reset),
      h("div", "te-dialog-foot", done),
    );
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", `Edit ${token.label}`);
    dialog.tabIndex = -1;
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeTokenDialog();
      }
    });

    backdrop.append(dialog);
    tokenDialog = backdrop;
    page.append(backdrop);
    color.focus();
  };

  /* ========= Pane 3 — the Components Demo columns (the atoms) ========= */

  const previewScroll = h("div", "te-preview-scroll");

  interface MountedPreview {
    readonly card: PreviewCard;
    readonly host: HTMLElement;
    dispose(): void;
  }

  const mountedPreviews: MountedPreview[] = [];

  /** Mounts every preview column (non-interactive hosts). */
  const renderPreviews = (): void => {
    for (const mounted of mountedPreviews) mounted.dispose();
    mountedPreviews.length = 0;
    previewScroll.replaceChildren();

    const columns = h("div", "te-columns");
    for (const column of api.columns()) {
      const columnEl = h("div", "te-column", h("h4", "te-divider", h("span", "", column.title)));
      for (const card of column.cards) {
        const cardEl = h("div", "te-card", h("span", "te-card-label", card.label));
        const cardHost = h("div", "te-card-host");
        // percentage-rooted components (orb, board, 3D viewport) get an
        // EXPLICIT host height so their `height: 100%` chain resolves inside
        // the block-context preview cards
        if (card.minHeight != null) cardHost.style.height = `${card.minHeight}px`;
        cardEl.append(cardHost);
        columnEl.append(cardEl);
        const dispose = card.mount(cardHost);
        mountedPreviews.push({ card, host: cardHost, dispose: () => dispose() });
      }
      columns.append(columnEl);
    }
    previewScroll.append(columns);
  };

  /** Re-mounts ONLY the canvas previews (DOM previews follow CSS vars). */
  const remountCanvasPreviews = (): void => {
    for (const mounted of mountedPreviews) {
      if (!mounted.card.canvas) continue;
      const cardHost = mounted.host;
      mounted.dispose();
      cardHost.replaceChildren();
      for (const column of api.columns()) {
        const found = column.cards.find((card) => card.id === mounted.card.id);
        if (found) {
          const dispose = found.mount(cardHost);
          mounted.dispose = () => dispose();
          break;
        }
      }
    }
  };

  /* ---- the INSPECT toggle (Chrome-devtools-style element selection) ---- */

  let inspecting = false;

  const inspectBtn = h("button", "te-inspect-btn") as HTMLButtonElement;
  inspectBtn.type = "button";
  inspectBtn.dataset.role = "inspect-toggle";
  inspectBtn.title =
    "Select an element to inspect — pick any CSS property of the component or its inner parts and add it as a custom token";
  inspectBtn.setAttribute("aria-pressed", "false");
  inspectBtn.append(parseSvg(ICON_CROSSHAIR), h("span", "te-inspect-btn-label", "Inspect"));

  // the hover highlight — a fixed-position outline box + the element chip
  const inspectBox = h("div", "te-inspect-box");
  inspectBox.setAttribute("aria-hidden", "true");
  const inspectChip = h("div", "te-inspect-chip");
  inspectChip.setAttribute("aria-hidden", "true");

  /** Positions the highlight over an element (viewport coordinates). */
  const showInspectHighlight = (el: HTMLElement): void => {
    const r = el.getBoundingClientRect();
    inspectBox.style.left = `${r.left}px`;
    inspectBox.style.top = `${r.top}px`;
    inspectBox.style.width = `${r.width}px`;
    inspectBox.style.height = `${r.height}px`;
    inspectChip.textContent = describeElement(el).chip;
    const chipTop = r.top >= 22 ? r.top - 20 : r.top + r.height + 2;
    inspectChip.style.left = `${r.left}px`;
    inspectChip.style.top = `${chipTop}px`;
    if (!inspectBox.isConnected) page.append(inspectBox, inspectChip);
  };

  const hideInspectHighlight = (): void => {
    inspectBox.remove();
    inspectChip.remove();
  };

  /** The deepest hovered element inside a preview host (null outside). */
  const pickInspected = (event: Event): HTMLElement | null => {
    const target = event.target;
    if (!(target instanceof Element)) return null;
    const host = target.closest(".te-card-host");
    if (!host) return null;
    return target instanceof HTMLElement ? target : (host as HTMLElement);
  };

  listen(previewScroll, "pointermove", (event) => {
    if (!inspecting) return;
    const el = pickInspected(event);
    if (!el) {
      hideInspectHighlight();
      return;
    }
    showInspectHighlight(el);
  });

  listen(previewScroll, "pointerleave", () => {
    if (inspecting) hideInspectHighlight();
  });

  /** Turns the inspect mode on/off (the pane re-enables pointer events). */
  const setInspecting = (on: boolean): void => {
    inspecting = on;
    inspectBtn.classList.toggle("is-active", on);
    inspectBtn.setAttribute("aria-pressed", on ? "true" : "false");
    previewPane.classList.toggle("te-inspecting", on);
    paneNote.textContent = on
      ? "click a component or an inner part — pick a CSS property to customize"
      : "the atom components — non-interactive";
    if (!on) {
      hideInspectHighlight();
      closeInspectDialog();
    }
  };
  listen(inspectBtn, "click", () => setInspecting(!inspecting));

  /* ---- the inspect DIALOG (the picked element's CSS properties) ---- */

  let inspectDialog: HTMLElement | null = null;

  const closeInspectDialog = (): void => {
    if (inspectDialog) inspectDialog.remove();
    inspectDialog = null;
  };

  /** One property row: [prop][live editor control]; edits UPSERT the custom
   *  token for this element + property (addCustomToken matches on the
   *  selector+prop pair, so first edit adds it, later edits update it). */
  const buildInspectPropRow = (
    el: HTMLElement,
    selector: string,
    chip: string,
    def: { prop: string; color: boolean },
  ): HTMLElement => {
    const row = h("div", "te-inspect-row");
    const computed = getComputedStyle(el).getPropertyValue(def.prop).trim();

    const propLabel = h("span", "te-inspect-prop", def.prop);

    const save = (value: string): void => {
      const v = value.trim();
      if (!v) return;
      api.addCustomToken({
        selector,
        prop: def.prop,
        value: v,
        label: `${chip} — ${def.prop}`,
      });
    };

    if (def.color) {
      const parsed = parseCssColor(computed);
      const colorInput = h("input", "te-inspect-color") as HTMLInputElement;
      colorInput.type = "color";
      colorInput.value = parsed?.hex ?? "#000000";
      colorInput.title = `${def.prop} — editing adds a custom token`;
      const textInput = h("input", "te-input te-inspect-text") as HTMLInputElement;
      textInput.type = "text";
      textInput.value = computed;
      textInput.placeholder = "css value";
      textInput.setAttribute("aria-label", `${def.prop} value`);
      listen(colorInput, "input", () => {
        textInput.value = colorInput.value;
        save(colorInput.value);
      });
      listen(textInput, "input", () => save(textInput.value));
      row.append(propLabel, colorInput, textInput);
    } else {
      const textInput = h("input", "te-input te-inspect-text") as HTMLInputElement;
      textInput.type = "text";
      textInput.value = computed;
      textInput.placeholder = "css value";
      textInput.setAttribute("aria-label", `${def.prop} value`);
      textInput.title = `${def.prop} — editing adds a custom token`;
      listen(textInput, "input", () => save(textInput.value));
      row.append(propLabel, textInput);
    }
    return row;
  };

  const openInspectDialog = (el: HTMLElement): void => {
    closeInspectDialog();
    const { selector, chip } = describeElement(el);

    const backdrop = h("div", "te-dialog-backdrop");
    listen(backdrop, "click", (event) => {
      if (event.target === backdrop) closeInspectDialog();
    });

    const body = h("div", "te-inspect-body");
    for (const def of INSPECT_PROPS) body.append(buildInspectPropRow(el, selector, chip, def));

    const done = h("button", "te-btn", "Done");
    done.type = "button";
    listen(done, "click", () => closeInspectDialog());

    const hint = h(
      "p",
      "te-inspect-hint",
      "Editing a value adds it as a custom token for this element (stored with the active theme and mode — it restyles every matching component everywhere).",
    );

    const dialog = h(
      "div",
      "te-dialog te-dialog--inspect",
      h(
        "div",
        "te-dialog-head",
        h("span", "te-dialog-title", `Inspect — ${chip}`),
        h("span", "te-dialog-value", selector),
      ),
      h("div", "te-inspect-scroll", body),
      hint,
      h("div", "te-dialog-foot", done),
    );
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", `Inspect ${chip}`);
    dialog.tabIndex = -1;
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeInspectDialog();
      }
    });

    backdrop.append(dialog);
    page.append(backdrop);
    inspectDialog = backdrop;
  };

  // capture-phase click intercept — the picked element never reacts
  previewScroll.addEventListener(
    "click",
    (event) => {
      if (!inspecting) return;
      const el = pickInspected(event);
      if (!el) return;
      event.preventDefault();
      event.stopPropagation();
      openInspectDialog(el);
    },
    true,
  );

  // Escape leaves the inspect mode entirely
  listen(page, "keydown", (event: KeyboardEvent) => {
    if (event.key === "Escape" && inspecting) setInspecting(false);
  });

  const previewPane = h(
    "div",
    "te-pane te-pane--preview",
    h(
      "div",
      "te-pane-head",
      h("span", "te-pane-title-big", "Components Demo"),
      h("span", "te-pane-note", "the atom components — non-interactive"),
      inspectBtn,
    ),
    previewScroll,
  );
  const paneNote = previewPane.querySelector<HTMLElement>(".te-pane-note")!;

  layout.append(themesPane, tokensPane, previewPane);

  /* ----- sync (in-place updates — never rebuild while typing) ----- */

  const sync = (): void => {
    const activeId = api.activeThemeId();

    // theme rows: active pill + check + aria
    for (const row of Array.from(themeList.querySelectorAll<HTMLElement>(".te-theme-row"))) {
      const id = row.dataset.themeId;
      row.classList.toggle("is-active", id === activeId);
      row.setAttribute("aria-selected", id === activeId ? "true" : "false");
    }

    // the Name field follows the live selection
    const active = api.themes().find((t) => t.id === activeId);
    if (active && nameInput.value !== active.name) nameInput.value = active.name;

    // mode toggle + reset visibility
    renderModeToggle();
    resetAllBtn.hidden = !api.hasCustomizations();

    // token tiles re-paint from the live values
    const tokens = new Map(api.tokens().map((t) => [t.key, t]));
    for (const tile of Array.from(page.querySelectorAll<HTMLElement>(".te-tile"))) {
      const token = tokens.get(tile.dataset.tokenKey ?? "");
      if (token) paintTile(tile, token);
    }

    // token FIELD rows update in place (never fighting focus)
    const focused = document.activeElement;
    for (const row of Array.from(page.querySelectorAll<HTMLElement>(".te-token-row"))) {
      const token = tokens.get(row.dataset.tokenKey ?? "");
      if (!token) continue;
      row.classList.toggle("is-customized", token.customized);
      const input = row.querySelector<HTMLInputElement>("input");
      if (input && input !== focused) input.value = token.value;
    }

    // the open token dialog syncs its fields
    const dialog = tokenDialog;
    if (dialog && tokenDialogKey) {
      const token = tokens.get(tokenDialogKey);
      if (token) {
        const valueEl = dialog.querySelector<HTMLElement>(".te-dialog-value");
        if (valueEl) valueEl.textContent = token.value;
        const parsed = parseCssColor(token.value);
        const color = dialog.querySelector<HTMLInputElement>(".te-dialog-color");
        if (color && parsed && color !== focused) color.value = parsed.hex;
        const text = dialog.querySelector<HTMLInputElement>(".te-dialog-text");
        if (text && text !== focused) text.value = token.value;
        const alphaField = dialog.querySelector<HTMLInputElement>(".te-dialog-alpha .ctl-spinner-field");
        if (alphaField && parsed?.alpha != null && alphaField !== focused) {
          alphaField.value = parsed.alpha.toFixed(2);
        }
      }
    }

    remountCanvasPreviews();
    syncCustomTokens();
  };

  const unsubscribe = api.subscribe(() => sync());

  /* ----- initial render ----- */

  renderThemes();
  renderModeToggle();
  renderTokens();
  syncCustomTokens();
  renderPreviews();
  resetAllBtn.hidden = !api.hasCustomizations();

  /* ----- mount + dispose ----- */

  host.append(page);

  return () => {
    unsubscribe();
    closeTokenDialog();
    closeInspectDialog();
    hideInspectHighlight();
    for (const mounted of mountedPreviews) mounted.dispose();
    mountedPreviews.length = 0;
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    disposeHeader();
    host.replaceChildren();
  };
}
