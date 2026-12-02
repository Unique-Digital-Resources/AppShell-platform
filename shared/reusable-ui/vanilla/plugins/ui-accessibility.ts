/**
 * Reusable UI (vanilla) — BUILT-IN plugin: UI Accessibility
 * ==========================================================
 * The reference plugin for the app engine's plugin system: it watches the
 * live theme tokens (the `--dock-*` / `--board-*` / `--vp3d-*` / `--wmo-*`
 * CSS variables applyThemeToDocument maintains on :root) and publishes
 * NOTIFICATIONS when color-contrast pairs fall below the configured
 * thresholds — low contrast between the text color and its backgrounds,
 * between the background and the main/sub grids (board, lattice, viewport,
 * world orb) and between accents (the swatch icons / markers drawn on
 * muted surfaces) and their surfaces.
 *
 * Its own settings (the Plugins settings tab renders them as the plugin's
 * collapsible box): a CHECK LIST of which accessibility aspects to track +
 * the two threshold selects.
 *
 * Mechanism: a MutationObserver on documentElement's style attribute (every
 * theme application rewrites the variables there) + a debounce; each check
 * resolves the CSS variables, computes WCAG relative-luminance contrast
 * ratios for the enabled pairs and publishes one warning notification per
 * NEW failing pair (the failing set is remembered — steady state is silent,
 * a new failure or a fix publishes once). Each notification carries the FULL
 * relations: the pair's live color prop values, the component types +
 * states that consume the two tokens, the active theme (name + id) + mode
 * and the dock parent paths of up to two live sample consumers.
 *
 * Architecture position: shared/reusable-ui/vanilla/plugins (built-in UI
 * plugin over the app engine's plugin system).
 * Spec: docs/02-formal-architecture-specification.md §8.6 (plugins), §15.1.
 */

import type { Plugin, PluginContext } from "@shared/app-engine";

/* ------------------------------------------------------------------ */
/* Color math (WCAG 2.x relative luminance + contrast ratio)           */
/* ------------------------------------------------------------------ */

interface Rgb {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseCssColor(value: string): Rgb | null {
  const v = value.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) {
    const [r, g, b] = m[1].split("").map((c) => parseInt(c + c, 16));
    return { r: r / 255, g: g / 255, b: b / 255, a: 1 };
  }
  m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) {
    return {
      r: parseInt(m[1].slice(0, 2), 16) / 255,
      g: parseInt(m[1].slice(2, 4), 16) / 255,
      b: parseInt(m[1].slice(4, 6), 16) / 255,
      a: 1,
    };
  }
  m = /^rgba?\(\s*([0-9.]+)[\s,]+([0-9.]+)[\s,]+([0-9.]+)(?:[\s,/]+([0-9.]+))?\s*\)$/.exec(v);
  if (m) {
    const a = m[4] != null ? Math.max(0, Math.min(1, Number(m[4]))) : 1;
    return {
      r: Math.max(0, Math.min(255, Number(m[1]))) / 255,
      g: Math.max(0, Math.min(255, Number(m[2]))) / 255,
      b: Math.max(0, Math.min(255, Number(m[3]))) / 255,
      a,
    };
  }
  return null;
}

/** WCAG relative luminance of an (alpha-composited-on-white) color. */
function luminance(c: Rgb): number {
  // translucent tokens composite over WHITE (the worst case for contrast)
  const comp = (x: number): number => x + (1 - c.a) * (1 - x); // over white
  const lin = (x: number): number => {
    const y = comp(x);
    return y <= 0.03928 ? y / 12.92 : Math.pow((y + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** WCAG contrast ratio `>= 1`. */
function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  const light = Math.max(la, lb);
  const dark = Math.min(la, lb);
  return (light + 0.05) / (dark + 0.05);
}

/* ------------------------------------------------------------------ */
/* The contrast pairs the plugin tracks                               */
/* ------------------------------------------------------------------ */

/** One tracked pair: two CSS variables + labels + which checklist item
 *  owns it and which threshold scale applies (text vs graphics). */
interface ContrastPair {
  /** Checklist setting key that enables this pair. */
  track: string;
  kind: "text" | "graphics";
  label: string;
  fgVar: string;
  bgVar: string;
  /** The component TYPES + STATES that consume the pair's tokens — the
   *  relations a low-contrast finding is actually about (derived from the
   *  stylesheets' real usage of the two variables). */
  consumers: string;
  /** 1-3 DOM selectors of typical live consumers; the first matches become
   *  the finding's dock-parent-path samples ("—" when none are live). */
  sampleSelectors?: readonly string[];
}

const PAIRS: readonly ContrastPair[] = [
  // text contrast (foreground over its backgrounds)
  {
    track: "text_contrast",
    kind: "text",
    label: "Text vs background",
    fgVar: "--dock-fg",
    bgVar: "--dock-bg",
    consumers:
      "tab labels (active + hover), menubar items, dropdown menu rows, context-menu rows, command-palette rows, settings rows (labels, inputs), tree-editor inputs, app shell + dock-root default text (every state inherits)",
    sampleSelectors: [".lc-tab", ".menubar-item"],
  },
  {
    track: "text_contrast",
    kind: "text",
    label: "Text vs card surface",
    fgVar: "--dock-fg",
    bgVar: "--dock-card",
    consumers:
      "panel content surfaces (.lc-panel), active tab pill (separated geometry), menubar dropdowns + dock context menu, command palette, settings panel + theme token dialog, notification popover rows, smart-position menu rows, toast + drag-mode badge, embed/float window frames",
    sampleSelectors: [".lc-panel", ".lc-tab.active"],
  },
  {
    track: "text_contrast",
    kind: "text",
    label: "Muted text vs background",
    fgVar: "--dock-fg-muted",
    bgVar: "--dock-bg",
    consumers:
      "inactive tab labels + tab close buttons, status footer text + notification bell (idle), notification center rows (title, message, meta), palette item descriptions + kbd chips, settings tabs (inactive) + setting descriptions, layers/tree-view/kanban row sublabels, collapsed dock labels, website muted copy (nav links, meta)",
    sampleSelectors: [".snc-row-message", ".app-statusbar", ".lc-tab"],
  },
  // main grids / lattice / axis rulers vs their backgrounds
  {
    track: "grid_contrast",
    kind: "graphics",
    label: "Board main grid vs board",
    fgVar: "--board-grid",
    bgVar: "--board-bg",
    consumers: "board canvas main grid lines/dots (board-view paint pass), 3D viewport floor grid (via --vp3d-* -> --board-* fallbacks)",
    sampleSelectors: [".board-canvas"],
  },
  {
    track: "grid_contrast",
    kind: "graphics",
    label: "Board lattice vs board",
    fgVar: "--board-lattice",
    bgVar: "--board-bg",
    consumers: "board canvas global lattice (dashed AABB outlines, 0.6 alpha)",
    sampleSelectors: [".board-canvas"],
  },
  {
    track: "grid_contrast",
    kind: "graphics",
    label: "Viewport grid vs viewport",
    fgVar: "--vp3d-grid",
    bgVar: "--vp3d-bg",
    consumers: "3D viewport floor grid lines (WebGL grid uniforms, resolved per render)",
    sampleSelectors: [".vp3d-canvas"],
  },
  {
    track: "grid_contrast",
    kind: "graphics",
    label: "World orb accent vs ocean",
    fgVar: "--wmo-accent",
    bgVar: "--wmo-ocean",
    consumers: "world orb marker pins + pulse rings, lat/lon ruler ticks + labels, search field text/borders, SVG region hover + drill breadcrumbs, loading spinner",
    sampleSelectors: [".wmo-root", ".wmo-globe"],
  },
  // sub grids (the finer in-cell divisions)
  {
    track: "subgrid_contrast",
    kind: "graphics",
    label: "Board sub grid vs board",
    fgVar: "--board-subgrid",
    bgVar: "--board-bg",
    consumers: "board canvas sub-grid divisions (the finer in-cell lines between main grid steps)",
    sampleSelectors: [".board-canvas"],
  },
  {
    track: "subgrid_contrast",
    kind: "graphics",
    label: "Viewport sub grid vs viewport",
    fgVar: "--vp3d-subgrid",
    bgVar: "--vp3d-bg",
    consumers: "3D viewport sub-grid (the finer floor divisions between the main grid lines)",
    sampleSelectors: [".vp3d-canvas"],
  },
  {
    track: "subgrid_contrast",
    kind: "graphics",
    label: "World orb land vs ocean",
    fgVar: "--wmo-land",
    bgVar: "--wmo-ocean",
    consumers: "world orb SVG region fills (countries/continents on the ocean globe)",
    sampleSelectors: [".wmo-globe", ".wmo-root"],
  },
  // swatch / icon accents drawn on muted surfaces
  {
    track: "swatch_icon_contrast",
    kind: "graphics",
    label: "Insert accent vs muted surface",
    fgVar: "--dock-ci",
    bgVar: "--dock-bg-muted",
    consumers: "insert-mode accents: drop-overlay rings + labels + parent gap drop zones (drag), splitter hover/resizing, connection dots (hover + dragging), tabs-bar resize handle (hover), smart-menu check marks, tree-editor accent buttons (hover/selected)",
    sampleSelectors: [".lc-tabs-bar", ".dock-corner-toggle"],
  },
  {
    track: "swatch_icon_contrast",
    kind: "graphics",
    label: "Tab accent vs muted surface",
    fgVar: "--dock-ct",
    bgVar: "--dock-bg-muted",
    consumers: "tab-mode accents: drop-overlay rings + labels + parent gap drop zones (Ctrl drag), tab drop-target border + tint, tab-label edit input (border + focus ring), focus-visible outlines (menubar items, menu rows, smart rows), menu check marks, mode badge (tab mode) + toast highlight",
    sampleSelectors: [".lc-tab", ".lc-tabs-bar"],
  },
  {
    track: "swatch_icon_contrast",
    kind: "graphics",
    label: "Embed accent vs muted surface",
    fgVar: "--dock-ce",
    bgVar: "--dock-bg-muted",
    consumers: "embed-mode accents: drop-overlay rings + labels + parent gap drop zones (Shift drag), mode badge (embed mode) + toast highlight, tree-editor node-kind icons + chip zone",
    sampleSelectors: [".lc-tabs-bar", ".dock-corner-toggle"],
  },
];

/* ------------------------------------------------------------------ */
/* The plugin                                                         */
/* ------------------------------------------------------------------ */

/** Debounce between the theme application and the re-check (ms). */
const RECHECK_DELAY_MS = 300;

export const UI_ACCESSIBILITY_PLUGIN: Plugin = {
  id: "ui-accessibility",
  name: "UI Accessibility",
  version: "1.0.0",
  description:
    "Tracks color-contrast accessibility across the live theme tokens — text vs backgrounds, grids and sub-grids vs their boards, and the swatch/icon accents on their surfaces — and notifies about low-contrast findings.",

  settings: [
    {
      key: "text_contrast",
      label: "Text contrast",
      description: "Foreground text colors vs the background and card surfaces.",
      type: "bool",
      default: "true",
    },
    {
      key: "grid_contrast",
      label: "Grid & ruler contrast",
      description: "Main grids, lattices and rulers vs their board/viewport backgrounds.",
      type: "bool",
      default: "true",
    },
    {
      key: "subgrid_contrast",
      label: "Sub-grid contrast",
      description: "The finer sub-grid divisions vs their backgrounds.",
      type: "bool",
      default: "true",
    },
    {
      key: "swatch_icon_contrast",
      label: "Swatch & icon accent contrast",
      description: "Accent colors (swatch markers, icons, checks) vs the muted surfaces they sit on.",
      type: "bool",
      default: "true",
    },
    {
      key: "text_threshold",
      label: "Text minimum ratio",
      description: "WCAG text-contrast minimum.",
      type: "select",
      default: "4.5",
      options: ["4.5", "3.0", "2.4"],
    },
    {
      key: "graphics_threshold",
      label: "Graphics minimum ratio",
      description: "Contrast minimum for grids, rulers and graphical markers.",
      type: "select",
      default: "3.0",
      options: ["3.0", "2.0", "1.6"],
    },
  ],

  activate(ctx: PluginContext): void {
    let observer: MutationObserver | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    /** The failing pair keys last announced (dedupe set — exactly
     *  `${label} [fg vs bg]`, never the enriched text). */
    let failing = new Set<string>();
    let disposed = false;

    const num = (key: string, fallback: number): number => {
      const v = Number(ctx.getSetting(key));
      return Number.isFinite(v) && v > 0 ? v : fallback;
    };

    const readVar = (name: string): string => {
      if (typeof document === "undefined") return "";
      const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return v;
    };

    /** One failing pair with its TWO rendered texts: the multi-line
     *  notification message and the one-line aggregate-log summary. The
     *  dedupe `key` is built EXACTLY as `${label} [fg vs bg]` — enrichment
     *  never leaks into it (steady-state findings stay deduped). */
    interface ContrastFinding {
      key: string;
      message: string;
      logLine: string;
    }

    /** The live theme identity the document root exposes
     *  (applyThemeToDocument writes it; "?" while absent — e.g. before the
     *  first theme application). */
    const themeInfo = (): { name: string; id: string; mode: string } => {
      const ds = document.documentElement.dataset;
      return {
        name: ds.themeName ?? "?",
        id: ds.themeId ?? "?",
        mode: ds.themeMode ?? "?",
      };
    };

    /** The dock parent chain of one element, outermost-first and prefixed by
     *  "root": "root > <label> > <label>". Segment labels prefer the
     *  wrapper's data-label (non-empty), falling back to `kind id`. */
    const dockPathOf = (el: Element): string => {
      const segments: string[] = [];
      let wrapper: HTMLElement | null = el.closest<HTMLElement>("[data-dock-wrapper]");
      while (wrapper != null) {
        const label = (wrapper.dataset.label ?? "").trim();
        segments.push(label.length > 0 ? label : `${wrapper.dataset.dockKind ?? "?"} ${wrapper.dataset.id ?? ""}`.trim());
        wrapper = wrapper.parentElement?.closest<HTMLElement>("[data-dock-wrapper]") ?? null;
      }
      segments.reverse();
      return ["root", ...segments].join(" > ");
    };

    /** Up to two live sample dock paths for a pair's consumer selectors
     *  (first match each, deduped) — "—" when nothing is live. */
    const dockPathsOf = (selectors: readonly string[] | undefined): string => {
      if (!selectors) return "—";
      const paths: string[] = [];
      for (const selector of selectors) {
        if (paths.length >= 2) break;
        const el = document.querySelector(selector);
        if (!el) continue;
        const path = dockPathOf(el);
        if (!paths.includes(path)) paths.push(path);
      }
      return paths.length > 0 ? paths.join("; ") : "—";
    };

    /** Runs one accessibility check over the tracked pairs. */
    const check = (): void => {
      if (disposed || typeof document === "undefined") return;
      const textThreshold = num("text_threshold", 4.5);
      const graphicsThreshold = num("graphics_threshold", 3.0);
      const theme = themeInfo();
      const nextFailing = new Set<string>();
      const findings: ContrastFinding[] = [];

      for (const pair of PAIRS) {
        if (ctx.getSetting(pair.track) !== "true") continue;
        const fgRaw = readVar(pair.fgVar);
        const bgRaw = readVar(pair.bgVar);
        if (!fgRaw || !bgRaw) continue;
        const fg = parseCssColor(fgRaw);
        const bg = parseCssColor(bgRaw);
        if (!fg || !bg) continue;
        const ratio = contrastRatio(fg, bg);
        const threshold = pair.kind === "text" ? textThreshold : graphicsThreshold;
        if (ratio >= threshold) continue;
        const key = `${pair.label} [${pair.fgVar} vs ${pair.bgVar}]`;
        nextFailing.add(key);
        findings.push({
          key,
          message: [
            `Pair: ${key} — ${ratio.toFixed(2)}:1 (minimum ${threshold}:1)`,
            `Color prop values: fg ${fgRaw} / bg ${bgRaw}`,
            `Affects (component types + states): ${pair.consumers}`,
            `Theme: ${theme.name} (${theme.id}) · mode: ${theme.mode}`,
            `Dock parent paths: ${dockPathsOf(pair.sampleSelectors)}`,
          ].join("\n"),
          logLine: `${key} ${ratio.toFixed(2)}:1 min ${threshold}:1 — fg ${fgRaw} / bg ${bgRaw}`,
        });
      }

      // publish ONLY the delta (steady state stays silent)
      const added = findings.filter((f) => !failing.has(f.key));
      for (const finding of added) {
        ctx.notifications.publish({
          level: "warning",
          title: "Low color contrast",
          message: finding.message,
          source: "plugin:ui-accessibility",
          category: "accessibility",
        });
      }
      if (added.length === 0 && findings.length > 0 && failing.size === 0) {
        // unchanged failing set — logged, not notified again
        ctx.logs.warn("accessibility", "plugin:ui-accessibility", `${findings.length} contrast findings (unchanged)`);
      }
      if (findings.length === 0 && failing.size > 0) {
        ctx.notifications.publish({
          level: "success",
          title: "Contrast issues resolved",
          message: "All tracked color pairs now pass their contrast thresholds.",
          source: "plugin:ui-accessibility",
          category: "accessibility",
        });
        ctx.logs.info("accessibility", "plugin:ui-accessibility", "all pairs pass");
      } else if (findings.length > 0) {
        ctx.logs.warn(
          "accessibility",
          "plugin:ui-accessibility",
          `${findings.length} low-contrast findings (text min ${textThreshold}:1, graphics min ${graphicsThreshold}:1) — theme ${theme.name} (${theme.id}) · mode: ${theme.mode}\n${findings
            .map((f) => f.logLine)
            .join("\n")}`,
        );
      } else {
        ctx.logs.info("accessibility", "plugin:ui-accessibility", "check clean");
      }
      failing = nextFailing;
    };

    const schedule = (): void => {
      if (timer != null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        check();
      }, RECHECK_DELAY_MS);
    };

    // re-check whenever the theme re-applies (the :root style attribute
    // changes) and whenever a threshold/tracking setting changes
    if (typeof MutationObserver !== "undefined") {
      observer = new MutationObserver(schedule);
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["style", "data-theme-mode"],
      });
    }
    for (const key of ["text_threshold", "graphics_threshold", "text_contrast", "grid_contrast", "subgrid_contrast", "swatch_icon_contrast"]) {
      ctx.onSettingChange(key, schedule);
    }

    check();

    (this as unknown as { deactivate?: () => void }).deactivate = (): void => {
      disposed = true;
      if (timer != null) clearTimeout(timer);
      timer = null;
      observer?.disconnect();
      observer = null;
    };
  },
};
