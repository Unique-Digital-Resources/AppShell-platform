/**
 * Reusable UI (vanilla) — Theme Registry
 * =======================================
 *
 * Runtime-editable theme registry + document application. Theme tokens drive
 * both the application chrome and the docking system accents through the
 * `--dock-*` CSS variables. Users can switch themes or override individual
 * tokens live without rebuilding anything (themes are data, not build steps).
 *
 * Dark / light modes
 * ------------------
 * A theme has a BASE color set (`colors`) plus optional per-mode variants:
 * a dark-based theme may ship `light`, a light-based theme may ship `dark`.
 * The registry keeps a global mode; a theme renders in the mode's variant
 * when it has one and falls back to its base otherwise.
 *
 * USER-DEFINED modes
 * -------------------
 * Beyond the builtin pair, users can CREATE modes in the theme editor
 * ("Sepia", "Dusk", … — any number of them): each is a full palette
 * snapshot (`ThemeModeDefinition`) stored per theme and persisted in
 * localStorage (`appshell:ui.theme_custom_modes`), so every registry
 * construction path — website pages and applications alike — shares them.
 * Token overrides are tracked PER MODE (any mode id) so edits under one
 * mode never bleed into another.
 *
 * Architecture position: shared/reusable-ui (Theme Engine / theme service).
 * Spec: docs/02-formal-architecture-specification.md §15.1 (Theme System),
 * docs/01 §6 (Themes and UI configuration).
 *
 * Ported from multi-mode-ui-docking-system `registries/theme-registry.ts`
 * (framework-free logic kept 1:1; the `applyThemeToDocument` DOM service
 * moved here from `registries/index.ts` so it lives next to the UI layer).
 */

import type { SettingsReader, ThemeMode } from "../contracts";
import { applyCustomTokensToDocument } from "./custom-tokens";

export interface ThemeColors {
  /** App chrome. */
  background: string;
  backgroundAlt: string;
  backgroundMuted: string;
  foreground: string;
  foregroundMuted: string;
  border: string;
  card: string;
  /** Docking drag-mode accent colors. */
  accentInsert: string; // green — default mode
  accentTab: string; // blue — Ctrl
  accentEmbed: string; // orange — Shift
  /** Content-type dots. */
  dotChart: string;
  dotTable: string;
  dotText: string;
  dotImage: string;
  dotPanel: string;
  dotGroup: string;
  /** Header / overlay surfaces. */
  headerBackground: string;
  overlayBackground: string;
  /** Radius + misc. */
  radius: number;
  /** Tabs-group styling: "connected" (the active tab merges into the
   *  content panel — same surface, top-corner radius, hairline frame) or
   *  "separated" (the active tab is its own raised pill). Drives the
   *  --dock-tab-join / --dock-tab-align variables. */
  tabStyle: "connected" | "separated";

  /* ---- Typography & spacing ---- */
  /** Application font stack (consumed as --dock-font). */
  fontFamily: string;
  /** Base content padding in px (consumed as --dock-pad). */
  padding: number;
  /** Base spacing/gap in px (consumed as --dock-gap). */
  margin: number;

  /* ---- Board editor tokens (consumed as --board-* by the board view) ---- */
  /** Board canvas background. */
  boardBackground: string;
  /** Board selection / handles / focus accent. */
  boardAccent: string;
  /** Board main-grid dots + lines. */
  boardGrid: string;
  /** Board SUB-grid (the finer in-cell division) — its own color. */
  boardSubGrid: string;
  /** Board global-lattice color. */
  boardLattice: string;

  /* ---- 3D viewport tokens (consumed as --vp3d-* by viewport-3d) ---- */
  /** 3D viewport background (the WebGL clear color). */
  viewportBackground: string;
  /** 3D viewport main ground-grid color. */
  viewportGrid: string;
  /** 3D viewport sub-grid (fine division) color. */
  viewportSubGrid: string;

  /* ---- World-map orb tokens (consumed as --wmo-* by the orb) ---- */
  /** Orb accent — markers, selected region, thumb, ruler labels. */
  worldOrbAccent: string;
  /** Orb ocean (globe disc) color. */
  worldOrbOcean: string;
  /** Orb land (country fill) color. */
  worldOrbLand: string;
  /** Orb space backdrop (the stage behind the globe). */
  worldOrbSpace: string;

  /* ---- Track editor tokens (consumed as --ate-* by the track editor) ---- */
  /** Selection / active accent. */
  trackAccent: string;
  /** Keyframe diamond fill. */
  trackKeyframe: string;
  /** Playhead color. */
  trackPlayhead: string;
  /** Clip fill/border (info blue). */
  trackClip: string;
  /** Danger / locked color. */
  trackDanger: string;
  /** Success / play color. */
  trackOk: string;
}

export interface Theme {
  id: string;
  name: string;
  description?: string;
  /** The mode the base `colors` set is designed for. */
  baseMode: ThemeMode;
  colors: ThemeColors;
  /** Light variant — only themes designed dark-first carry one. */
  light?: ThemeColors;
  /** Dark variant — only themes designed light-first carry one. */
  dark?: ThemeColors;
  /** User-defined extra modes for this theme (beyond builtin dark/light) —
   *  created in the theme editor and persisted separately (the registry's
   *  `appshell:ui.theme_custom_modes` store); builtin themes carry none. */
  customModes?: ThemeModeDefinition[];
}

/** One user-defined theme mode: an id (never "dark"/"light"), the display
 *  label and a FULL palette snapshot the mode renders with (seeded from the
 *  mode it was created under, then overridable token by token like any
 *  builtin mode). */
export interface ThemeModeDefinition {
  id: ThemeMode;
  label: string;
  colors: ThemeColors;
}

/** Editable-token metadata for the theme editor (settings panel, Theme
 *  tab). Pure data — the effective VALUES come from the ThemeRegistry
 *  (active theme + mode + user overrides); the application maps descriptors +
 *  values into the `ThemeTokenInfo[]` the shell presents. */
export interface ThemeTokenDescriptor {
  key: keyof ThemeColors;
  label: string;
  group: string;
  type: "color" | "number" | "string";
}

/** Every theme token in editor order, grouped by concern. The groups mirror
 *  the palette plate groups the theme cards present (Branding, System,
 *  Typography & shape, …) so the editor and the previews read as one. */
export const THEME_TOKENS: readonly ThemeTokenDescriptor[] = [
  // branding — the three drag-mode accents every surface reuses
  { key: "accentInsert", label: "Insert accent", group: "Branding", type: "color" },
  { key: "accentTab", label: "Tab accent", group: "Branding", type: "color" },
  { key: "accentEmbed", label: "Embed accent", group: "Branding", type: "color" },
  // system — app chrome surfaces
  { key: "background", label: "Background", group: "System", type: "color" },
  { key: "backgroundAlt", label: "Background alt", group: "System", type: "color" },
  { key: "backgroundMuted", label: "Background muted", group: "System", type: "color" },
  { key: "foreground", label: "Foreground", group: "System", type: "color" },
  { key: "foregroundMuted", label: "Foreground muted", group: "System", type: "color" },
  { key: "border", label: "Border", group: "System", type: "color" },
  { key: "card", label: "Card", group: "System", type: "color" },
  { key: "headerBackground", label: "Header surface", group: "System", type: "color" },
  { key: "overlayBackground", label: "Overlay surface", group: "System", type: "color" },
  // typography & shape — font + geometry
  { key: "fontFamily", label: "Font family", group: "Typography & shape", type: "string" },
  { key: "radius", label: "Corner radius (px)", group: "Typography & shape", type: "number" },
  { key: "padding", label: "Padding (px)", group: "Typography & shape", type: "number" },
  { key: "margin", label: "Margin / gap (px)", group: "Typography & shape", type: "number" },
  { key: "tabStyle", label: "Tabs style (connected|separated)", group: "Typography & shape", type: "string" },
  // content-type dots
  { key: "dotChart", label: "Chart dot", group: "Panel dots", type: "color" },
  { key: "dotTable", label: "Table dot", group: "Panel dots", type: "color" },
  { key: "dotText", label: "Text dot", group: "Panel dots", type: "color" },
  { key: "dotImage", label: "Image dot", group: "Panel dots", type: "color" },
  { key: "dotPanel", label: "Panel dot", group: "Panel dots", type: "color" },
  { key: "dotGroup", label: "Group dot", group: "Panel dots", type: "color" },
  // board editor
  { key: "boardBackground", label: "Board background", group: "Board editor", type: "color" },
  { key: "boardAccent", label: "Board accent", group: "Board editor", type: "color" },
  { key: "boardGrid", label: "Board main grid", group: "Board editor", type: "color" },
  { key: "boardSubGrid", label: "Board sub grid", group: "Board editor", type: "color" },
  { key: "boardLattice", label: "Board lattice", group: "Board editor", type: "color" },
  // 3D viewport
  { key: "viewportBackground", label: "Viewport background", group: "3D viewport", type: "color" },
  { key: "viewportGrid", label: "Viewport main grid", group: "3D viewport", type: "color" },
  { key: "viewportSubGrid", label: "Viewport sub grid", group: "3D viewport", type: "color" },
  // world-map orb
  { key: "worldOrbAccent", label: "Orb accent", group: "World orb", type: "color" },
  { key: "worldOrbOcean", label: "Orb ocean", group: "World orb", type: "color" },
  { key: "worldOrbLand", label: "Orb land", group: "World orb", type: "color" },
  { key: "worldOrbSpace", label: "Orb space", group: "World orb", type: "color" },
  // track editor
  { key: "trackAccent", label: "Selection accent", group: "Track editor", type: "color" },
  { key: "trackKeyframe", label: "Keyframe", group: "Track editor", type: "color" },
  { key: "trackPlayhead", label: "Playhead", group: "Track editor", type: "color" },
  { key: "trackClip", label: "Clip", group: "Track editor", type: "color" },
  { key: "trackDanger", label: "Danger / locked", group: "Track editor", type: "color" },
  { key: "trackOk", label: "Success / play", group: "Track editor", type: "color" },
];

function withAlpha(hex: string, alpha: number): string {
  // hex like #rrggbb → rgba
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const DEFAULT_THEMES: Theme[] = [
  {
    id: "midnight",
    name: "Midnight",
    description: "Dark neutral with a daylight variant — the default.",
    baseMode: "dark",
    colors: {
      background: "#0a0a0f",
      backgroundAlt: "#11111a",
      backgroundMuted: "#1a1a24",
      foreground: "#e6e6ef",
      foregroundMuted: "#8a8a99",
      border: "#262633",
      card: "#13131c",
      accentInsert: "#00ffa3",
      accentTab: "#6496ff",
      accentEmbed: "#ffaa40",
      dotChart: "#5ad6a0",
      dotTable: "#c084fc",
      dotText: "#fbbf24",
      dotImage: "#f87171",
      dotPanel: "#60a5fa",
      dotGroup: "#9ca3af",
      headerBackground: withAlpha("#000000", 0.35),
      overlayBackground: withAlpha("#0a0a0f", 0.88),
      radius: 8,
      tabStyle: "separated",
      fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
      padding: 12,
      margin: 8,

      boardBackground: "#0a0a0f",
      boardAccent: "#6496ff",
      boardGrid: "#4a4a5e",
      boardSubGrid: "#2b2b3a",
      boardLattice: "#B9A0FF",

      viewportBackground: "#0c0e14",
      viewportGrid: "#3c4254",
      viewportSubGrid: "#242836",

      worldOrbAccent: "#00f2d0",
      worldOrbOcean: "#10131c",
      worldOrbLand: "#263043",
      worldOrbSpace: "#0b0d13",

      trackAccent: "#6496ff",
      trackKeyframe: "#FFD36B",
      trackPlayhead: "#FF5C5C",
      trackClip: "#7DB8E8",
      trackDanger: "#FF5C5C",
      trackOk: "#8FE3A5",
    },
    light: {
      background: "#f4f4f8",
      backgroundAlt: "#ffffff",
      backgroundMuted: "#e9e9f1",
      foreground: "#17171f",
      foregroundMuted: "#63636f",
      border: "#d9d9e3",
      card: "#ffffff",
      accentInsert: "#00a875",
      accentTab: "#4f7df9",
      accentEmbed: "#d98a1a",
      dotChart: "#0e9f6e",
      dotTable: "#8b5cf6",
      dotText: "#c78a09",
      dotImage: "#dc4c4c",
      dotPanel: "#3b82f6",
      dotGroup: "#6b7280",
      headerBackground: withAlpha("#ffffff", 0.72),
      overlayBackground: withAlpha("#f4f4f8", 0.9),
      radius: 8,
      tabStyle: "separated",
      fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
      padding: 12,
      margin: 8,

      boardBackground: "#ffffff",
      boardAccent: "#4f7df9",
      boardGrid: "#c6c6d4",
      boardSubGrid: "#dfdfe8",
      boardLattice: "#8b5cf6",

      viewportBackground: "#f0f1f5",
      viewportGrid: "#c9ccd8",
      viewportSubGrid: "#e2e4ec",

      worldOrbAccent: "#0fb9a8",
      worldOrbOcean: "#cfe3ea",
      worldOrbLand: "#9fb4c4",
      worldOrbSpace: "#e8eef2",

      trackAccent: "#4f7df9",
      trackKeyframe: "#c78a09",
      trackPlayhead: "#dc4c4c",
      trackClip: "#2d6fb8",
      trackDanger: "#dc4c4c",
      trackOk: "#0e9f6e",
    },
  },
  {
    id: "graphite",
    name: "Graphite",
    description: "Slate dark with a light companion — cool greys.",
    baseMode: "dark",
    colors: {
      background: "#0f1115",
      backgroundAlt: "#161a20",
      backgroundMuted: "#1d232b",
      foreground: "#e2e8f0",
      foregroundMuted: "#94a3b8",
      border: "#2a323d",
      card: "#161a20",
      accentInsert: "#22c55e",
      accentTab: "#3b82f6",
      accentEmbed: "#f59e0b",
      dotChart: "#34d399",
      dotTable: "#a78bfa",
      dotText: "#fbbf24",
      dotImage: "#fb7185",
      dotPanel: "#60a5fa",
      dotGroup: "#94a3b8",
      headerBackground: withAlpha("#000000", 0.35),
      overlayBackground: withAlpha("#0f1115", 0.88),
      radius: 8,
      tabStyle: "connected",
      fontFamily: "'Inter', 'Helvetica Neue', Arial, ui-sans-serif, sans-serif",
      padding: 14,
      margin: 10,

      boardBackground: "#0f1115",
      boardAccent: "#3b82f6",
      boardGrid: "#3d4854",
      boardSubGrid: "#262d38",
      boardLattice: "#a78bfa",

      viewportBackground: "#101318",
      viewportGrid: "#394252",
      viewportSubGrid: "#232a36",

      worldOrbAccent: "#5eead4",
      worldOrbOcean: "#11151b",
      worldOrbLand: "#28313c",
      worldOrbSpace: "#0b0e13",

      trackAccent: "#3b82f6",
      trackKeyframe: "#fbbf24",
      trackPlayhead: "#f87171",
      trackClip: "#7dd3fc",
      trackDanger: "#f87171",
      trackOk: "#34d399",
    },
    light: {
      background: "#f1f5f9",
      backgroundAlt: "#ffffff",
      backgroundMuted: "#e2e8f0",
      foreground: "#0f172a",
      foregroundMuted: "#64748b",
      border: "#cbd5e1",
      card: "#ffffff",
      accentInsert: "#15803d",
      accentTab: "#2563eb",
      accentEmbed: "#c2620a",
      dotChart: "#059669",
      dotTable: "#7c3aed",
      dotText: "#b45309",
      dotImage: "#be123c",
      dotPanel: "#1d4ed8",
      dotGroup: "#475569",
      headerBackground: withAlpha("#ffffff", 0.75),
      overlayBackground: withAlpha("#f1f5f9", 0.9),
      radius: 10,
      tabStyle: "connected",
      fontFamily: "'Inter', 'Helvetica Neue', Arial, ui-sans-serif, sans-serif",
      padding: 14,
      margin: 10,

      boardBackground: "#ffffff",
      boardAccent: "#2563eb",
      boardGrid: "#cbd5e1",
      boardSubGrid: "#e0e6ec",
      boardLattice: "#7c3aed",

      viewportBackground: "#f2f4f7",
      viewportGrid: "#ccd4de",
      viewportSubGrid: "#e4e9ef",

      worldOrbAccent: "#0e9f8f",
      worldOrbOcean: "#d2e4ea",
      worldOrbLand: "#a3b6c6",
      worldOrbSpace: "#eaf0f3",

      trackAccent: "#2563eb",
      trackKeyframe: "#b45309",
      trackPlayhead: "#be123c",
      trackClip: "#1d6fb8",
      trackDanger: "#be123c",
      trackOk: "#059669",
    },
  },
  {
    id: "paper",
    name: "Paper",
    description: "Light warm serif for daytime — with a night variant.",
    baseMode: "light",
    colors: {
      background: "#f7f5f0",
      backgroundAlt: "#ffffff",
      backgroundMuted: "#eeebe3",
      foreground: "#1f1b16",
      foregroundMuted: "#6b6358",
      border: "#d8d2c4",
      card: "#ffffff",
      accentInsert: "#059669",
      accentTab: "#2563eb",
      accentEmbed: "#d97706",
      dotChart: "#10b981",
      dotTable: "#7c3aed",
      dotText: "#d97706",
      dotImage: "#dc2626",
      dotPanel: "#2563eb",
      dotGroup: "#6b7280",
      headerBackground: withAlpha("#ffffff", 0.7),
      overlayBackground: withAlpha("#1f1b16", 0.06),
      radius: 8,
      tabStyle: "connected",
      fontFamily: "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
      padding: 16,
      margin: 12,

      boardBackground: "#ffffff",
      boardAccent: "#2563eb",
      boardGrid: "#c9c2b2",
      boardSubGrid: "#ded9cd",
      boardLattice: "#7c5cc4",

      viewportBackground: "#f3f1ec",
      viewportGrid: "#d5cfbf",
      viewportSubGrid: "#e8e4d8",

      worldOrbAccent: "#8d6f3a",
      worldOrbOcean: "#dfe8e6",
      worldOrbLand: "#b7c4b0",
      worldOrbSpace: "#eeece4",

      trackAccent: "#2563eb",
      trackKeyframe: "#d97706",
      trackPlayhead: "#dc2626",
      trackClip: "#1d6fb8",
      trackDanger: "#dc2626",
      trackOk: "#059669",
    },
    dark: {
      background: "#17140f",
      backgroundAlt: "#1e1a14",
      backgroundMuted: "#262119",
      foreground: "#ede7dc",
      foregroundMuted: "#a39a8a",
      border: "#373023",
      card: "#1e1a14",
      accentInsert: "#34d399",
      accentTab: "#7fa6f5",
      accentEmbed: "#f0a24a",
      dotChart: "#34d399",
      dotTable: "#c4a5f8",
      dotText: "#f0c24a",
      dotImage: "#f08a8a",
      dotPanel: "#8ab0f8",
      dotGroup: "#b3a897",
      headerBackground: withAlpha("#000000", 0.35),
      overlayBackground: withAlpha("#17140f", 0.88),
      radius: 8,
      tabStyle: "connected",
      fontFamily: "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
      padding: 16,
      margin: 12,

      boardBackground: "#17140f",
      boardAccent: "#7fa6f5",
      boardGrid: "#4a4234",
      boardSubGrid: "#2f2a20",
      boardLattice: "#c4a5f8",

      viewportBackground: "#14120d",
      viewportGrid: "#3f3a2c",
      viewportSubGrid: "#2a261d",

      worldOrbAccent: "#e3b565",
      worldOrbOcean: "#151310",
      worldOrbLand: "#2c2818",
      worldOrbSpace: "#0e0d0a",

      trackAccent: "#7fa6f5",
      trackKeyframe: "#f0c24a",
      trackPlayhead: "#f08a8a",
      trackClip: "#9ab8e0",
      trackDanger: "#f08a8a",
      trackOk: "#34d399",
    },
  },
  {
    id: "carmine",
    name: "Carmine",
    description: "Dark warm, red-leaning accents — single mode.",
    baseMode: "dark",
    colors: {
      background: "#120a0d",
      backgroundAlt: "#1b1014",
      backgroundMuted: "#241419",
      foreground: "#f4e9ec",
      foregroundMuted: "#9c7d85",
      border: "#341c23",
      card: "#1b1014",
      accentInsert: "#34d399",
      accentTab: "#60a5fa",
      accentEmbed: "#fb923c",
      dotChart: "#34d399",
      dotTable: "#c084fc",
      dotText: "#fbbf24",
      dotImage: "#f87171",
      dotPanel: "#60a5fa",
      dotGroup: "#9ca3af",
      headerBackground: withAlpha("#000000", 0.35),
      overlayBackground: withAlpha("#120a0d", 0.88),
      radius: 6,
      tabStyle: "separated",
      fontFamily: "'Trebuchet MS', 'Segoe UI', ui-sans-serif, sans-serif",
      padding: 10,
      margin: 6,

      boardBackground: "#120a0d",
      boardAccent: "#60a5fa",
      boardGrid: "#4a3038",
      boardSubGrid: "#2d1c22",
      boardLattice: "#c084fc",

      viewportBackground: "#130b0f",
      viewportGrid: "#3e2830",
      viewportSubGrid: "#26161c",

      worldOrbAccent: "#ff7d9c",
      worldOrbOcean: "#160b10",
      worldOrbLand: "#2e1a22",
      worldOrbSpace: "#100709",

      trackAccent: "#60a5fa",
      trackKeyframe: "#fbbf24",
      trackPlayhead: "#fb7185",
      trackClip: "#93c5fd",
      trackDanger: "#fb7185",
      trackOk: "#34d399",
    },
  },
  {
    id: "aurora",
    name: "Aurora",
    description:
      "Generous padding, soft 14px corners, connected tabs — the roomy maximal end of the theming range.",
    baseMode: "dark",
    colors: {
      background: "#0d1420",
      backgroundAlt: "#142032",
      backgroundMuted: "#1b2a40",
      foreground: "#e8f0ff",
      foregroundMuted: "#8ea6c8",
      border: "#27395a",
      card: "#152238",
      accentInsert: "#34e0a1",
      accentTab: "#5eb8ff",
      accentEmbed: "#ffb86b",
      dotChart: "#4cc9a0",
      dotTable: "#b78cf9",
      dotText: "#ffd166",
      dotImage: "#ff8fa3",
      dotPanel: "#6cb2ff",
      dotGroup: "#9fb8d8",
      headerBackground: withAlpha("#0a1220", 0.45),
      overlayBackground: withAlpha("#0d1420", 0.9),
      radius: 14,
      tabStyle: "connected",
      fontFamily: "'Avenir Next', 'Segoe UI', ui-sans-serif, system-ui, sans-serif",
      padding: 18,
      margin: 12,

      boardBackground: "#0d1420",
      boardAccent: "#5eb8ff",
      boardGrid: "#31425f",
      boardSubGrid: "#20304a",
      boardLattice: "#b78cf9",

      viewportBackground: "#0e1626",
      viewportGrid: "#2f4056",
      viewportSubGrid: "#1e2c42",

      worldOrbAccent: "#4fe3c1",
      worldOrbOcean: "#10192b",
      worldOrbLand: "#243655",
      worldOrbSpace: "#0b111d",

      trackAccent: "#5eb8ff",
      trackKeyframe: "#ffd166",
      trackPlayhead: "#ff8fa3",
      trackClip: "#8cc8ff",
      trackDanger: "#ff8fa3",
      trackOk: "#4cc9a0",
    },
  },
  {
    id: "flatline",
    name: "Flatline",
    description:
      "Zero padding in toggle groups and tabs bars, zero corner radius — the hard-edged minimal end of the theming range.",
    baseMode: "dark",
    colors: {
      background: "#08090b",
      backgroundAlt: "#0e1013",
      backgroundMuted: "#14171b",
      foreground: "#d8e0d8",
      foregroundMuted: "#7d8a7d",
      border: "#252b25",
      card: "#0e1013",
      accentInsert: "#9fef00",
      accentTab: "#c1e1c1",
      accentEmbed: "#e5c07b",
      dotChart: "#9fef00",
      dotTable: "#c8c8c8",
      dotText: "#e5c07b",
      dotImage: "#e06c75",
      dotPanel: "#98c379",
      dotGroup: "#7d8a7d",
      headerBackground: withAlpha("#000000", 0.4),
      overlayBackground: withAlpha("#08090b", 0.92),
      radius: 0,
      tabStyle: "separated",
      fontFamily: "ui-monospace, 'Cascadia Code', 'JetBrains Mono', Menlo, monospace",
      padding: 0,
      margin: 0,

      boardBackground: "#08090b",
      boardAccent: "#9fef00",
      boardGrid: "#2a2f2a",
      boardSubGrid: "#1a1e1a",
      boardLattice: "#98c379",

      viewportBackground: "#0a0c0e",
      viewportGrid: "#262b26",
      viewportSubGrid: "#181c18",

      worldOrbAccent: "#9fef00",
      worldOrbOcean: "#0b0d0b",
      worldOrbLand: "#1d231d",
      worldOrbSpace: "#060706",

      trackAccent: "#9fef00",
      trackKeyframe: "#e5c07b",
      trackPlayhead: "#e06c75",
      trackClip: "#98c379",
      trackDanger: "#e06c75",
      trackOk: "#9fef00",
    },
  },
];

/** Per-mode token override buckets keyed by mode id (dark edits never
 *  bleed into light — and neither into any user-defined mode; buckets are
 *  created lazily on first edit). The persisted JSON shape is identical to
 *  the legacy `{ dark: {…}, light: {…} }` — just with more possible keys. */
export type ThemeOverrideSet = Record<string, Partial<ThemeColors>>;

/** An empty override set (no buckets — created lazily per mode on edit). */
function newOverrideSet(): ThemeOverrideSet {
  return {};
}

/* ------------------------------------------------------------------ */
/* User-defined modes — persistence (localStorage, custom-tokens precedent) */
/* ------------------------------------------------------------------ */

/** localStorage key holding the custom-mode map (`Record<themeId,
 *  ThemeModeDefinition[]>`). The registry self-loads it at construction so
 *  every path (website pages AND application compositions) shares the
 *  user's modes for free. */
const CUSTOM_MODES_KEY = "appshell:ui.theme_custom_modes";

/** Monotonic custom-mode id — "m"-prefixed so it can never collide with the
 *  builtin "dark"/"light" ids. */
let customModeSeq = 0;
function nextCustomModeId(): string {
  customModeSeq = (customModeSeq + 1) % 1000000;
  return `m${Date.now().toString(36)}${customModeSeq.toString(36)}`;
}

/** The sentinel palette keys a persisted definition must carry verbatim
 *  (the rest are backfilled from the theme's base set when attaching). */
const CUSTOM_MODE_SENTINEL_KEYS: readonly (keyof ThemeColors)[] = [
  "background",
  "foreground",
  "border",
  "card",
  "fontFamily",
  "radius",
];

/** Reads + sanitizes the persisted custom-mode map ({} when corrupt). */
function readCustomModeMap(): Record<string, ThemeModeDefinition[]> {
  const out: Record<string, ThemeModeDefinition[]> = {};
  try {
    const raw = localStorage.getItem(CUSTOM_MODES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    for (const [themeId, defs] of Object.entries(parsed)) {
      if (!Array.isArray(defs)) continue;
      const clean = defs.filter((def): def is ThemeModeDefinition => {
        if (!def || typeof def !== "object") return false;
        const candidate = def as Partial<ThemeModeDefinition>;
        if (typeof candidate.id !== "string" || candidate.id === "dark" || candidate.id === "light") {
          return false;
        }
        if (typeof candidate.label !== "string") return false;
        const colors = candidate.colors;
        if (!colors || typeof colors !== "object") return false;
        return CUSTOM_MODE_SENTINEL_KEYS.every((key) => key in colors);
      });
      if (clean.length > 0) out[themeId] = clean;
    }
  } catch {
    return {};
  }
  return out;
}

/** Persists the custom-mode map (storage failures keep it session-scoped). */
function writeCustomModeMap(map: Record<string, ThemeModeDefinition[]>): void {
  try {
    localStorage.setItem(CUSTOM_MODES_KEY, JSON.stringify(map));
  } catch {
    /* storage unavailable — custom modes stay session-scoped */
  }
}

export class ThemeRegistry {
  private themes = new Map<string, Theme>();
  private active: string;
  /** Global appearance mode — a mode id the ACTIVE theme provides (its
   *  variant/custom palette when it carries one, else its base colors). */
  private mode: ThemeMode = "dark";
  /** Custom per-token overrides on top of the active theme, per mode id. */
  private overrides: ThemeOverrideSet = newOverrideSet();
  /** The persisted user-defined modes per theme (the store the CRUD API
   *  below keeps in sync with the in-memory themes). */
  private customModesStore: Record<string, ThemeModeDefinition[]> = {};

  constructor(themes: Theme[] = DEFAULT_THEMES) {
    for (const t of themes) this.themes.set(t.id, t);
    this.active = themes[0]?.id ?? "midnight";
    this.customModesStore = readCustomModeMap();
    this.attachCustomModes();
  }

  register(theme: Theme): void {
    this.themes.set(theme.id, theme);
  }

  replaceTheme(theme: Theme): void {
    this.themes.set(theme.id, theme);
    if (this.active === theme.id) {
      this.overrides = newOverrideSet();
      // the replacement theme's own mode list governs the active mode
      if (!this.modesOf(theme).includes(this.mode)) this.mode = theme.baseMode;
    }
    // keep the custom-mode store coherent with the replacement's own defs
    if (theme.customModes && theme.customModes.length > 0) {
      this.customModesStore[theme.id] = theme.customModes;
      writeCustomModeMap(this.customModesStore);
    }
  }

  unregister(id: string): void {
    if (this.themes.size <= 1) return; // keep at least one
    this.themes.delete(id);
    if (this.customModesStore[id]) {
      delete this.customModesStore[id];
      writeCustomModeMap(this.customModesStore);
    }
    if (this.active === id) this.active = this.themes.keys().next().value!;
  }

  set_active(id: string): boolean {
    if (!this.themes.has(id)) return false;
    this.active = id;
    this.overrides = newOverrideSet();
    // a mode the new theme does not provide (stale persisted id) → base
    if (!this.modesOf(this.activeTheme).includes(this.mode)) {
      this.mode = this.activeTheme.baseMode;
    }
    return true;
  }

  get activeId(): string {
    return this.active;
  }

  get activeTheme(): Theme {
    return this.themes.get(this.active)!;
  }

  /* ---- modes ---- */

  get activeMode(): ThemeMode {
    return this.mode;
  }

  setMode(mode: ThemeMode): void {
    // unknown ids (stale persistence) fall back to the base mode — never crash
    this.mode = this.modesOf(this.activeTheme).includes(mode)
      ? mode
      : this.activeTheme.baseMode;
  }

  /** The modes a theme can render: its base mode plus any shipped variant
   *  plus its user-defined modes. */
  modesOf(theme: Theme): ThemeMode[] {
    const modes: ThemeMode[] = [theme.baseMode];
    if (theme.light && !modes.includes("light")) modes.push("light");
    if (theme.dark && !modes.includes("dark")) modes.push("dark");
    for (const def of theme.customModes ?? []) {
      if (!modes.includes(def.id)) modes.push(def.id);
    }
    return modes;
  }

  /** Built-in colors of a theme for a mode — the mode's variant when the
   *  theme ships one, the user-defined palette when one is defined for it,
   *  else the theme's base set. */
  builtinColors(theme: Theme, mode: ThemeMode): ThemeColors {
    if (mode === "light") return theme.light ?? theme.colors;
    if (mode === "dark") return theme.dark ?? theme.colors;
    const custom = theme.customModes?.find((def) => def.id === mode);
    return custom?.colors ?? theme.colors;
  }

  /** Built-in colors of the ACTIVE theme for the current mode. */
  get activeBuiltinColors(): ThemeColors {
    return this.builtinColors(this.activeTheme, this.mode);
  }

  /** Effective colors = active theme (current mode palette) + overrides. */
  get effectiveColors(): ThemeColors {
    return { ...this.activeBuiltinColors, ...(this.overrides[this.mode] ?? {}) };
  }

  /** Edit a single token on the active theme (user override, current mode). */
  setToken<K extends keyof ThemeColors>(key: K, value: ThemeColors[K]): void {
    if (!this.overrides[this.mode]) this.overrides[this.mode] = {};
    this.overrides[this.mode][key] = value;
  }

  resetToken<K extends keyof ThemeColors>(key: K): void {
    delete this.overrides[this.mode][key];
  }

  resetOverrides(): void {
    this.overrides = newOverrideSet();
  }

  /* ---- user-defined modes (create / rename / remove) ---- */

  /** Attaches the persisted custom modes to the in-memory themes (missing
   *  palette keys are backfilled from the theme's base set so an evolved
   *  ThemeColors never orphans an older persisted mode). */
  private attachCustomModes(): void {
    for (const [themeId, defs] of Object.entries(this.customModesStore)) {
      const theme = this.themes.get(themeId);
      if (!theme) continue;
      this.themes.set(themeId, {
        ...theme,
        customModes: defs.map((def) => ({
          ...def,
          colors: { ...theme.colors, ...def.colors },
        })),
      });
    }
  }

  /** The user-defined extra modes of a theme ([] when builtin-only). */
  customModes(themeId: string): readonly ThemeModeDefinition[] {
    return this.themes.get(themeId)?.customModes ?? [];
  }

  /** Display label per mode id (builtin "Dark"/"Light"; the user-defined
   *  modes' own labels) — what mode toggles render. */
  modeLabels(theme: Theme): Record<string, string> {
    const labels: Record<string, string> = {};
    for (const mode of this.modesOf(theme)) {
      labels[mode] =
        mode === "dark"
          ? "Dark"
          : mode === "light"
            ? "Light"
            : theme.customModes?.find((def) => def.id === mode)?.label ?? mode;
    }
    return labels;
  }

  /** Adds a user-defined mode to a theme — a full palette snapshot the caller
   *  seeds (the theme editor copies the ACTIVE mode's effective palette).
   *  Returns the created definition (null when the theme is unknown). */
  addCustomMode(themeId: string, def: { label: string; colors: ThemeColors }): ThemeModeDefinition | null {
    const theme = this.themes.get(themeId);
    if (!theme) return null;
    const label = def.label.trim() || `Mode ${(theme.customModes?.length ?? 0) + 1}`;
    const definition: ThemeModeDefinition = { id: nextCustomModeId(), label, colors: def.colors };
    const customModes = [...(theme.customModes ?? []), definition];
    this.themes.set(themeId, { ...theme, customModes });
    this.customModesStore[themeId] = customModes;
    writeCustomModeMap(this.customModesStore);
    return definition;
  }

  /** Renames a user-defined mode (builtin dark/light labels are fixed). */
  renameCustomMode(themeId: string, modeId: string, label: string): void {
    const trimmed = label.trim();
    if (!trimmed) return;
    const theme = this.themes.get(themeId);
    if (!theme?.customModes?.some((def) => def.id === modeId)) return;
    const customModes = theme.customModes.map((def) =>
      def.id === modeId ? { ...def, label: trimmed } : def,
    );
    this.themes.set(themeId, { ...theme, customModes });
    this.customModesStore[themeId] = customModes;
    writeCustomModeMap(this.customModesStore);
  }

  /** Removes a user-defined mode (builtin dark/light are not removable):
   *  drops its token overrides too, and removing the ACTIVE mode falls back
   *  to the theme's base mode. */
  removeCustomMode(themeId: string, modeId: string): void {
    if (modeId === "dark" || modeId === "light") return;
    const theme = this.themes.get(themeId);
    if (!theme?.customModes?.some((def) => def.id === modeId)) return;
    const customModes = theme.customModes.filter((def) => def.id !== modeId);
    this.themes.set(themeId, { ...theme, customModes });
    if (customModes.length > 0) this.customModesStore[themeId] = customModes;
    else delete this.customModesStore[themeId];
    writeCustomModeMap(this.customModesStore);
    delete this.overrides[modeId];
    if (this.active === themeId && this.mode === modeId) this.mode = theme.baseMode;
  }

  all(): Theme[] {
    return [...this.themes.values()];
  }

  get(id: string): Theme | null {
    return this.themes.get(id) ?? null;
  }

  get count(): number {
    return this.themes.size;
  }

  hasOverrides(): boolean {
    return Object.values(this.overrides).some(
      (bucket) => Object.keys(bucket).length > 0,
    );
  }

  /** Serialize the active theme's per-mode overrides for persistence. */
  serializeOverrides(): { themeId: string; overrides: ThemeOverrideSet } {
    const out: ThemeOverrideSet = {};
    for (const [mode, bucket] of Object.entries(this.overrides)) {
      out[mode] = { ...bucket };
    }
    return { themeId: this.active, overrides: out };
  }

  /** Import overrides from persistence. Accepts the per-mode record (the
   *  legacy `{ dark: {…}, light: {…} }` shape included — every value an
   *  object) and the legacy flat shape ({ token: value } — treated as
   *  dark-mode edits: every value a scalar). */
  loadOverrides(data: {
    themeId: string;
    overrides: ThemeOverrideSet | Partial<ThemeColors>;
  }): void {
    if (this.themes.has(data.themeId)) this.active = data.themeId;
    const raw = data.overrides as Record<string, unknown> | null;
    if (raw && typeof raw === "object" && Object.values(raw).some((v) => v && typeof v === "object")) {
      const clean: ThemeOverrideSet = {};
      for (const [mode, bucket] of Object.entries(raw)) {
        if (bucket && typeof bucket === "object") {
          clean[mode] = { ...(bucket as Partial<ThemeColors>) };
        }
      }
      this.overrides = clean;
    } else {
      // legacy flat shape (pre-mode persistence) → dark bucket
      this.overrides = { dark: { ...(raw as Partial<ThemeColors>) } };
    }
  }
}

/**
 * Apply the effective theme tokens (plus the settings-driven values) to the
 * document as `--dock-*` CSS variables. Called on startup, theme switch,
 * mode switch and settings change. Website and application views share these
 * variables.
 */
export function applyThemeToDocument(themes: ThemeRegistry, settings: SettingsReader): void {
  if (typeof document === "undefined") return;
  const c = themes.effectiveColors;
  const root = document.documentElement;
  const set = (k: string, v: string) => root.style.setProperty(k, v);
  set("--dock-bg", c.background);
  set("--dock-bg-alt", c.backgroundAlt);
  set("--dock-bg-muted", c.backgroundMuted);
  set("--dock-fg", c.foreground);
  set("--dock-fg-muted", c.foregroundMuted);
  set("--dock-border", c.border);
  set("--dock-card", c.card);
  // the SPLITTER thickness — owned by the Docking settings tab
  // ("Splitter thickness", px): every splitter uses it, the ones between
  // row/col siblings AND the one between a tabs bar and its content panel
  // (both consume --dock-spl). 0/unset falls back to the built-in 4px.
  const splitterThickness = settings.getNumber("ui.splitter_thickness", 4);
  set("--dock-spl", `${splitterThickness > 0 ? splitterThickness : 4}px`);
  set("--dock-ci", c.accentInsert);
  set("--dock-ct", c.accentTab);
  set("--dock-ce", c.accentEmbed);
  set("--dock-dot-chart", c.dotChart);
  set("--dock-dot-table", c.dotTable);
  set("--dock-dot-text", c.dotText);
  set("--dock-dot-image", c.dotImage);
  set("--dock-dot-panel", c.dotPanel);
  set("--dock-dot-group", c.dotGroup);
  set("--dock-header-bg", c.headerBackground);
  set("--dock-overlay-bg", c.overlayBackground);
  set("--dock-radius", `${c.radius}px`);
  set("--dock-anim", `${settings.getNumber("ui.animation_duration", 120)}ms`);
  // the tabs-group geometry — the tabStyle token ("connected" | "separated")
  // parameterized for the join system: join 1 + align flex-end drops the
  // tabs onto the frame line so the active tab's surface continues into the
  // content panel; join 0 keeps the separated pill tabs. Invalid values fall
  // back to the separated geometry (never a broken calc).
  const joined = c.tabStyle === "connected";
  set("--dock-tab-join", joined ? "1" : "0");
  set("--dock-tab-align", joined ? "flex-end" : "center");
  // typography & spacing now belong to the theme (editable per theme/mode)
  set("--dock-font", c.fontFamily);
  set("--dock-pad", `${c.padding}px`);
  set("--dock-gap", `${c.margin}px`);
  set("--dock-overlay-blur", `${settings.getNumber("ui.drop_overlay_blur", 6)}px`);
  // the LEAF drop boxes' ring R — the leaf's 3×3 grid is inset R inside its
  // own overlay territory (the overlay layer's tree-derived layout), so
  // the highlighted switch / join / float-embed ring between a leaf's grid
  // and its parent's panel frame is M + R at every depth.
  set("--dock-drop-pad", `${settings.getNumber("ui.drop_box_padding", 28)}px`);
  // the LEVEL MARGIN M — the parent's PADDING RING in the overlay layer's
  // own tree-derived layout: every parent panel insets its children's
  // overlay territories M on all sides and spaces siblings M apart, so
  // consecutive levels' frames stay exactly M apart — never crossing,
  // never touching — while the real layout stays compact/flush. Kept >=
  // the fixed edge band (7px) so reposition bands stay reachable.
  set("--dock-level-margin", `${Math.max(7, settings.getNumber("ui.level_margin", 10))}px`);
  // the active mode is exposed for chrome that adapts (e.g. shadows); the
  // active theme's id + name are exposed alongside it for diagnostics (the
  // accessibility plugin's contrast findings name them)
  root.dataset.themeMode = themes.activeMode;
  root.dataset.themeId = themes.activeId;
  root.dataset.themeName = themes.activeTheme.name;

  // Board editor tokens — the board view reads these per render (canvas
  // colors cannot consume var() directly; the view resolves them).
  set("--board-bg", c.boardBackground);
  set("--board-accent", c.boardAccent);
  set("--board-grid", c.boardGrid);
  set("--board-subgrid", c.boardSubGrid);
  set("--board-lattice", c.boardLattice);

  // 3D viewport tokens — the viewport resolves these per palette build
  // (WebGL clear + grid uniforms cannot consume var() directly).
  set("--vp3d-bg", c.viewportBackground);
  set("--vp3d-grid", c.viewportGrid);
  set("--vp3d-subgrid", c.viewportSubGrid);

  // World-map orb tokens — the orb stylesheet consumes these directly
  // (accent, ocean, land, space backdrop).
  set("--wmo-accent", c.worldOrbAccent);
  set("--wmo-ocean", c.worldOrbOcean);
  set("--wmo-land", c.worldOrbLand);
  set("--wmo-space", c.worldOrbSpace);

  // Track editor tokens — the `.ate-*` stylesheet consumes these directly.
  set("--ate-accent", c.trackAccent);
  set("--ate-kf", c.trackKeyframe);
  set("--ate-playhead", c.trackPlayhead);
  set("--ate-info", c.trackClip);
  set("--ate-danger", c.trackDanger);
  set("--ate-ok", c.trackOk);

  // The CUSTOM TOKEN layer (the theme editor's element-inspect picks): the
  // active theme + mode's element-scoped CSS overrides live in ONE style
  // element so a customized component part re-skins everywhere.
  applyCustomTokensToDocument(themes.activeId, themes.activeMode);
}
