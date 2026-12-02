/**
 * Web Target — Bootstrap (one mount function per page)
 * =====================================================
 *
 * Deployment-specific assembly for the web target (spec: targets/web).
 * The Next.js routes are thin mount hosts; each page calls exactly one
 * function from here:
 *
 *   `/`              → mountWebsiteView        — the website home page
 *                                                (hero + app directory →
 *                                                /graphics-app, /teams-app)
 *   `/theme-editor`  → mountThemeEditorView    — the daisyUI-style theme
 *                                                editor sub-page (theme list |
 *                                                token categories | live
 *                                                component previews)
 *   `/components`    → mountComponentsView     — the components gallery
 *                                                (every reusable component,
 *                                                live, master-detail)
 *   `/api-console`   → mountApiConsoleView     — the Applications API
 *                                                console (the headless
 *                                                stack + the scene
 *                                                language, interactive)
 *   `/documentation` → mountDocsView       — the Documentation page (the
 *                                                interactive architecture
 *                                                explorer is live)
 *   `/roadmap`       → mountRoadmapView        — the project roadmap
 *   `/archive`       → mountLegacyHomeView     — the ARCHIVED first home
 *                                                page design (reference)
 *   `/graphics-app`  → mountApplicationView(host, "graphics")
 *   `/teams-app`     → mountApplicationView(host, "team")
 *   `/builder-app`   → mountApplicationView(host, "builder") — the FOCUSED
 *                                                application-builder app
 *   `/app`           → mountLegacyAppRedirect — a permanent redirect to the
 *                                                persisted (or default) app route
 *
 * Routing model
 * -------------
 * The website is a real multi-page site and EVERY application has its own
 * NAMED route. Navigating between the pages is plain link navigation
 * (`location.assign`) — each page composes exactly what it needs and tears
 * it down on unload, so no cross-view state can leak. Only the Next.js
 * mount shims (the `src/app/…/page.tsx` hosts) know the routes; every
 * component below this file is route-agnostic.
 *
 * Lifecycle
 * ---------
 * `mountApplicationView` composes a fresh application (one entry from the
 * APPLICATIONS registry — always the one the ROUTE names) and mounts the
 * vanilla app shell; the returned dispose function tears the shell AND the
 * application down (engine stop, subscriptions released — used by React
 * StrictMode double-mounts and hot reloads). Settings persist via the
 * platform storage capability; workspace history is session-scoped.
 *
 * Website pages that need project capabilities (the theme registry, the
 * reusable-component demo catalog) receive them through small ADAPTERS
 * built here — the website package itself never imports outside itself.
 *
 * Architecture position: targets/web (deployment entry point).
 * Spec: docs/02-formal-architecture-specification.md §26 (Deployment
 * Profiles); docs/04 §3 (Application Startup Lifecycle), §4 (Shutdown).
 */

import { mountHomePage } from "@website/frontend/home/home-page";
import { mountLegacyHomePage } from "@website/frontend/legacy-home/legacy-home-page";
import {
  mountThemeEditorPage,
  type ThemeEditorApi,
  type ThemeMode,
  type ThemeSummary,
  type ThemeTokenRow,
  type PreviewColumn,
} from "@website/frontend/theme-editor/theme-editor-page";
import { mountComponentsPage, type GalleryApi } from "@website/frontend/components/components-page";
import { mountApiConsolePage, type ApiConsoleApi } from "@website/frontend/api-console/api-console-page";
import { createApiConsoleApi } from "./api-console-api";
import { mountDocsPage } from "@website/frontend/docs/docs-page";
import { mountRoadmapPage } from "@website/frontend/roadmap/roadmap-page";
import { mountAppShell, type AppShellOptions } from "@shared/reusable-ui/vanilla/shell/app-shell";
import { installOverlayScrollbars } from "@shared/reusable-ui/vanilla/shell/overlay-scrollbars";
import { createWebApplication } from "@application/composition/web-application";
import { createTeamApplication } from "@application/team-app/composition";
import {
  VECTOR_DOCK_LAYOUT,
  VECTOR_DOCUMENT_KEY,
  VECTOR_PANEL_PRESETS,
} from "@application/vector-app/vector-config";
import { VECTOR_APP_SCOPE as VECTOR_SCOPE } from "@application/vector-app/vector-scope";
import {
  BUILDER_DOCK_LAYOUT,
  BUILDER_DOCUMENT_KEY,
  BUILDER_PANEL_PRESETS,
} from "@application/builder-app/builder-config";
import { BUILDER_APP_SCOPE as BUILDER_SCOPE } from "@application/builder-app/builder-scope";
import { BUILDER_DEFAULT_DOCUMENT } from "@application/builder-app/builder-seed";
import {
  applyThemeToDocument,
  DEFAULT_THEMES,
  THEME_TOKENS,
  ThemeRegistry,
  type ThemeColors,
  type ThemeOverrideSet,
} from "@shared/reusable-ui/vanilla/docking/themes";
import {
  addCustomToken,
  customTokensFor,
  resetCustomToken,
  setCustomTokenValue,
} from "@shared/reusable-ui/vanilla/docking/custom-tokens";
import { COMPONENT_DEMOS, DEMO_FAMILIES, themePreviewDemos } from "@shared/reusable-ui/vanilla/gallery";
import { mountSpinner as mountSpinnerAtom } from "@shared/reusable-ui/vanilla/controls";
import type { SettingsReader } from "@shared/reusable-ui/vanilla/contracts";
import type { AppSwitcherInfo } from "@shared/reusable-ui/vanilla/shell/context";
import type { UIManager } from "@application/frontend/ui-manager";

/** localStorage keys used by the app engine's LocalStorageBackend. */
const THEME_SETTING_KEY = "appshell:ui.theme_id";
const THEME_MODE_KEY = "appshell:ui.theme_mode";
const THEME_OVERRIDES_KEY = "appshell:ui.theme_overrides";
/** Which application the workspace last mounted (the legacy /app redirect
 *  and the default app choice). */
const ACTIVE_APP_KEY = "appshell:active_app";

/** The minimal surface the bootstrap needs from any mounted application. */
interface MountedApplication {
  ui: UIManager;
  /** Shell mount options (the floating dev panel's add-panel presets …). */
  shellOptions?: AppShellOptions;
  dispose(): void;
}

/** One mountable application (id + label + OWN ROUTE + composition factory). */
interface ApplicationEntry {
  id: string;
  label: string;
  /** The application's own, named page route (e.g. "/graphics-app"). */
  path: string;
  create: (opts: { appSwitcher: AppSwitcherInfo }) => MountedApplication;
}

/** Every application this deployment hosts — all over the same app engine,
 *  docking shell and theming, each with its OWN NAMED ROUTE. The shell's
 *  "Application" menu switches between them through real page navigation. */
const APPLICATIONS: ApplicationEntry[] = [
  {
    id: "graphics",
    label: "Graphics Editor",
    path: "/graphics-app",
    create: (opts) => createWebApplication(opts),
  },
  {
    id: "vector",
    label: "Vector Studio",
    path: "/vector-app",
    // the FOCUSED vector app: FOUR vector-only docks (the vector board +
    // the layers editor + the vector effects stack + the vector tools
    // strip), its OWN persisted document, and the FOCUSED COMMAND SCOPE —
    // only the vector family's commands appear on any command surface
    // (context menu, palette, shortcuts); the graphics app's 3D, color,
    // timeline, graph and object-property entries never list
    create: (opts) =>
      createWebApplication({
        ...opts,
        dockLayout: VECTOR_DOCK_LAYOUT,
        documentKey: VECTOR_DOCUMENT_KEY,
        devPanelPresets: VECTOR_PANEL_PRESETS,
        commandScope: VECTOR_SCOPE,
      }),
  },
  {
    id: "builder",
    label: "Application Builder",
    path: "/builder-app",
    // the FOCUSED application-builder app: THREE builder-only docks (the
    // Application Graph — the nodes-graph editor over the builder's own
    // node kinds: docking layout + css layout + reusable components +
    // foundations + processed document objects; the Node Palette; the
    // Node Inspector), its OWN persisted document (with the builder's
    // starter graph seeded on fresh installs), and its own FOCUSED
    // COMMAND SCOPE
    create: (opts) =>
      createWebApplication({
        ...opts,
        dockLayout: BUILDER_DOCK_LAYOUT,
        documentKey: BUILDER_DOCUMENT_KEY,
        devPanelPresets: BUILDER_PANEL_PRESETS,
        commandScope: BUILDER_SCOPE,
        defaultDocument: BUILDER_DEFAULT_DOCUMENT,
      }),
  },
  {
    id: "team",
    label: "Team Tasks",
    path: "/teams-app",
    create: (opts) => createTeamApplication(opts),
  },
];

/** The registry's default application (unknown ids fall back to it). */
const DEFAULT_APP = APPLICATIONS[0];

/** Look up an application entry by id (null when unknown). */
function findApp(id: string | null | undefined): ApplicationEntry | null {
  if (!id) return null;
  return APPLICATIONS.find((app) => app.id === id) ?? null;
}

/** Settings reader that always returns schema defaults (used when only the
 *  theme id is known, e.g. on a page before an app session). */
const defaultSettingsReader: SettingsReader = {
  getBool: (_key, fallback) => fallback,
  getNumber: (_key, fallback) => fallback,
  getString: (_key, fallback) => fallback,
};

/* ------------------------------------------------------------------ */
/* Persisted theme (shared visual identity: website + applications)    */
/* ------------------------------------------------------------------ */

/** Reads the persisted per-theme override map (same shape the apps' settings
 *  store writes — `{ themeId → { modeId → {token→value} } }`, any mode ids
 *  including user-defined ones, with the legacy flat shape accepted); corrupt
 *  payloads are ignored. */
function readPersistedOverrideMap(): Record<string, ThemeOverrideSet> {
  try {
    const raw = localStorage.getItem(THEME_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const normalized: Record<string, ThemeOverrideSet> = {};
    for (const [themeId, value] of Object.entries(parsed)) {
      if (!value || typeof value !== "object") continue;
      const hasModeBuckets = Object.values(value).some(
        (bucket) => !!bucket && typeof bucket === "object",
      );
      if (hasModeBuckets) {
        // per-mode record — every object value is one mode's bucket
        const set: ThemeOverrideSet = {};
        for (const [mode, bucket] of Object.entries(value)) {
          if (bucket && typeof bucket === "object") {
            set[mode] = bucket as Partial<ThemeColors>;
          }
        }
        normalized[themeId] = set;
      } else {
        // legacy flat shape ({ token → value }) → dark bucket
        normalized[themeId] = { dark: value as Partial<ThemeColors> };
      }
    }
    return normalized;
  } catch {
    return {};
  }
}

/** Builds a theme registry with the PERSISTED theme id, mode and per-theme
 *  token overrides applied (the website-side twin of what the apps' settings
 *  service loads — one visual identity everywhere). */
function loadPersistedThemeRegistry(): ThemeRegistry {
  const themes = new ThemeRegistry(DEFAULT_THEMES);
  let themeId: string | null = null;
  let themeMode: string | null = null;
  try {
    themeId = localStorage.getItem(THEME_SETTING_KEY);
    themeMode = localStorage.getItem(THEME_MODE_KEY);
  } catch {
    themeId = null;
    themeMode = null;
  }
  if (themeId) themes.set_active(themeId);
  // restore the persisted appearance mode too — the registry validates the
  // id against the active theme's modes (custom modes included — it loads
  // them itself at construction) and falls back to the base mode when stale
  if (themeMode) themes.setMode(themeMode);
  const saved = readPersistedOverrideMap()[themes.activeId];
  if (saved && Object.values(saved).some((bucket) => Object.keys(bucket).length > 0)) {
    themes.loadOverrides({
      themeId: themes.activeId,
      overrides: saved,
    });
  }
  return themes;
}

/**
 * Apply the persisted theme (chosen in the application's settings or on the
 * website theme editor) to the document so the website and application
 * pages share one visual identity — including the per-theme token
 * overrides. Falls back to the default (first) theme. Harmless before the
 * application composes (it re-applies the effective theme from its own
 * settings).
 */
function applyPersistedTheme(): void {
  if (typeof document === "undefined" || typeof localStorage === "undefined") return;
  const themes = loadPersistedThemeRegistry();
  applyThemeToDocument(themes, defaultSettingsReader);
}

/** Persist the given application id as the last-used application. */
function persistActiveApp(id: string): void {
  try {
    window.localStorage.setItem(ACTIVE_APP_KEY, id);
  } catch {
    /* storage unavailable — the choice stays session-scoped */
  }
}

/** The persisted application choice (null → the default app). */
function readPersistedAppId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_APP_KEY);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Website pages (each in its own scrolling viewport)                  */
/* ------------------------------------------------------------------ */

/**
 * Mounts a website page inside its OWN scrolling viewport (`.ash-viewport`)
 * with the persisted theme pre-applied and the auto-hide OVERLAY SCROLLBARS
 * installed (the same system the application shell uses) — the document
 * itself never scrolls, so no native scrollbar is ever shown. Returns a
 * dispose function that unmounts everything again.
 */
function mountWebsitePage(
  host: HTMLElement,
  mountPage: (viewport: HTMLElement) => () => void
): () => void {
  applyPersistedTheme();
  const viewport = document.createElement("div");
  viewport.className = "ash-viewport";
  const disposePage = mountPage(viewport);
  host.appendChild(viewport);
  // guard the sticky site header: a thumb must never overlap it — the
  // z-order keeps the nav above the thumb layer, and the guard selector
  // clamps track spans out from under the header while it covers a
  // scroller
  const disposeScrollbars = installOverlayScrollbars(host, {
    guardSelectors: [".ash-header"],
  });
  return () => {
    disposeScrollbars();
    disposePage();
    viewport.remove();
  };
}

/**
 * Mount the website home page (route `/`): hero, the established-apps
 * directory and the explore band, over the shared site chrome.
 */
export function mountWebsiteView(host: HTMLElement): () => void {
  return mountWebsitePage(host, mountHomePage);
}

/**
 * Mount the ARCHIVED first home-page design (route `/archive`) — kept as a
 * historical reference of the original landing page.
 */
export function mountLegacyHomeView(host: HTMLElement): () => void {
  return mountWebsitePage(host, mountLegacyHomePage);
}

/**
 * Mount the website Documentation page (route `/documentation` — the bare
 * `/docs` path is blocked 405 by the preview gateway's WAF, so the site
 * spells the route out): the architecture explorer plus the spec documents.
 */
export function mountDocsView(host: HTMLElement): () => void {
  return mountWebsitePage(host, mountDocsPage);
}

/**
 * Mount the website Roadmap page (route `/roadmap`) — phases with
 * project-part tag badges.
 */
export function mountRoadmapView(host: HTMLElement): () => void {
  return mountWebsitePage(host, mountRoadmapPage);
}

/**
 * Mount the Components Gallery page (route `/components`): every reusable
 * component as a LIVE demo (master-detail, interactive) over the shared
 * demo catalog.
 */
export function mountComponentsView(host: HTMLElement): () => void {
  const galleryApi: GalleryApi = {
    families: () =>
      DEMO_FAMILIES.map((family) => ({
        key: family.key as string,
        label: family.label,
        description: family.description,
      })),
    entries: () =>
      COMPONENT_DEMOS.map((demo) => ({
        id: demo.id,
        label: demo.label,
        subtitle: demo.subtitle,
        family: demo.family as string,
        icon: demo.icon,
        canvas: demo.canvas,
        mount: (host: HTMLElement) => demo.mount(host),
      })),
  };
  return mountWebsitePage(host, (viewport) => mountComponentsPage(viewport, galleryApi));
}

/**
 * Mount the API Console page (route `/api-console`): the Applications API
 * made tangible — the headless stack (app-engine API → domain-foundation
 * APIs → the app's tool upper API) driven live from the browser through
 * the CSS-like scene language (create / edit / remove, only modified
 * values), with the per-statement report, the minimal printed scene and
 * a canvas preview following along. The page's backend is a live
 * `createHeadlessApp` session (see ./api-console-api.ts).
 */
export function mountApiConsoleView(host: HTMLElement): () => void {
  const api: ApiConsoleApi = createApiConsoleApi();
  return mountWebsitePage(host, (viewport) => mountApiConsolePage(viewport, api));
}

/**
 * Mount the Theme Editor page (route `/theme-editor`): the daisyUI-style
 * three-pane editor over the SAME theme registry, tokens and persistence
 * the applications use — edits made here apply everywhere on the next
 * visit (and live on this page through the document-level CSS variables).
 */
export function mountThemeEditorView(host: HTMLElement): () => void {
  const api = createThemeEditorApi();
  return mountWebsitePage(host, (viewport) => mountThemeEditorPage(viewport, api));
}

/* ------------------------------------------------------------------ */
/* Website theme editor — the registry/persistence adapter             */
/* ------------------------------------------------------------------ */

/**
 * The theme editor page's backend: a live ThemeRegistry wired to the SAME
 * localStorage keys the applications' settings service uses
 * (`appshell:ui.theme_id`, `…theme_mode`, `…theme_overrides`), applying every
 * change to the document immediately and notifying the page so it can
 * update its inputs and re-mount the canvas previews.
 */
function createThemeEditorApi(): ThemeEditorApi {
  const subscribers = new Set<() => void>();
  const notify = (): void => {
    for (const cb of [...subscribers]) cb();
  };

  const themes = loadPersistedThemeRegistry();
  applyThemeToDocument(themes, defaultSettingsReader);

  const overridesByTheme = readPersistedOverrideMap();

  const persist = (key: string, value: string): void => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage unavailable — edits stay session-scoped */
    }
  };

  /** Serializes the active theme's overrides into the per-theme map and
   *  writes the whole map to `ui.theme_overrides` (same shape as the apps). */
  const persistActiveThemeOverrides = (): void => {
    const { themeId, overrides } = themes.serializeOverrides();
    if (Object.values(overrides).some((bucket) => Object.keys(bucket).length > 0)) {
      overridesByTheme[themeId] = overrides;
    } else {
      delete overridesByTheme[themeId];
    }
    persist(THEME_OVERRIDES_KEY, JSON.stringify(overridesByTheme));
  };

  const apply = (): void => applyThemeToDocument(themes, defaultSettingsReader);

  const paletteOf = (colors: ThemeColors): ThemeSummary["palette"] => ({
    background: colors.background,
    card: colors.card,
    border: colors.border,
    foreground: colors.foreground,
    ci: colors.accentInsert,
    ct: colors.accentTab,
    ce: colors.accentEmbed,
  });

  return {
    themes: (): ThemeSummary[] =>
      themes.all().map((theme) => {
        const isActive = theme.id === themes.activeId;
        const colors = isActive
          ? themes.effectiveColors
          : themes.builtinColors(theme, themes.activeMode);
        return {
          id: theme.id,
          name: theme.name,
          description: theme.description,
          modes: themes.modesOf(theme) as ThemeMode[],
          modeLabels: themes.modeLabels(theme),
          customModes: themes.customModes(theme.id).map((def) => def.id),
          palette: paletteOf(colors),
        };
      }),

    activeThemeId: () => themes.activeId,

    setTheme: (id: string): void => {
      if (!themes.set_active(id)) return;
      // set_active() cleared the previous theme's overrides — restore THIS
      // theme's persisted customizations (the apps' UIManager does the same)
      const saved = overridesByTheme[id];
      if (saved && Object.values(saved).some((bucket) => Object.keys(bucket).length > 0)) {
        themes.loadOverrides({ themeId: id, overrides: saved });
      }
      persist(THEME_SETTING_KEY, id);
      apply();
      notify();
    },

    themeMode: (): ThemeMode => themes.activeMode as ThemeMode,

    setThemeMode: (mode: ThemeMode): void => {
      if (themes.activeMode === mode) return;
      themes.setMode(mode);
      persist(THEME_MODE_KEY, mode);
      apply();
      notify();
    },

    // ---- the user-defined mode surface (create / rename / remove) ----

    addThemeMode: (label: string): void => {
      // seeds from a COPY of the active mode's effective palette
      const def = themes.addCustomMode(themes.activeId, {
        label,
        colors: { ...themes.effectiveColors },
      });
      if (!def) return;
      themes.setMode(def.id);
      persist(THEME_MODE_KEY, def.id);
      apply();
      notify();
    },

    renameThemeMode: (mode: string, label: string): void => {
      themes.renameCustomMode(themes.activeId, mode, label);
      notify();
    },

    removeThemeMode: (mode: string): void => {
      themes.removeCustomMode(themes.activeId, mode);
      // the registry fell back to the base mode when the removed one was
      // active — persist that state and drop the removed mode's overrides
      persist(THEME_MODE_KEY, themes.activeMode);
      persistActiveThemeOverrides();
      apply();
      notify();
    },

    tokens: (): ThemeTokenRow[] => {
      const effective = themes.effectiveColors;
      const builtin = themes.activeBuiltinColors;
      return THEME_TOKENS.map((descriptor) => ({
        key: descriptor.key as string,
        label: descriptor.label,
        group: descriptor.group,
        type: descriptor.type,
        value: String(effective[descriptor.key]),
        customized: effective[descriptor.key] !== builtin[descriptor.key],
      }));
    },

    setToken: (key: string, value: string): void => {
      themes.setToken(key as keyof ThemeColors, value as ThemeColors[keyof ThemeColors]);
      persistActiveThemeOverrides();
      apply();
      notify();
    },

    resetToken: (key: string): void => {
      themes.resetToken(key as keyof ThemeColors);
      persistActiveThemeOverrides();
      apply();
      notify();
    },

    resetCustomizations: (): void => {
      themes.resetOverrides();
      persistActiveThemeOverrides();
      apply();
      notify();
    },

    hasCustomizations: (): boolean => themes.hasOverrides(),

    columns: (): PreviewColumn[] =>
      // ONLY the atom single components (the color atoms, the control atoms,
      // the docking tabs group, the board + 3D viewport, the team & world
      // atoms incl. the world-map orb) — the fixed daisyUI-style slice
      themePreviewDemos().map((column) => ({
        title: column.title,
        cards: column.demos.map((demo) => ({
          id: demo.id,
          label: demo.label,
          canvas: demo.canvas,
          minHeight: demo.minHeight,
          mount: (host: HTMLElement) => demo.mount(host),
        })),
      })),

    // the SPINNER control atom's adapter — the native number input's
    // replacement the editor's token fields and dialogs mount through
    mountSpinner: (host, options, get, set) =>
      mountSpinnerAtom(
        {
          getValue: get,
          setValue: set,
          onValueChange: () => () => undefined, // in-place sync repaints the field
        },
        host,
        options,
      ),

    // ---- the CUSTOM TOKEN surface (the element-inspect picks) ----

    customTokens: () =>
      customTokensFor(themes.activeId, themes.activeMode).map((t) => ({ ...t })),

    addCustomToken: (def) => {
      addCustomToken(themes.activeId, themes.activeMode, def);
      apply();
      notify();
    },

    setCustomToken: (id, value) => {
      setCustomTokenValue(themes.activeId, themes.activeMode, id, value);
      apply();
      notify();
    },

    resetCustomToken: (id) => {
      resetCustomToken(themes.activeId, themes.activeMode, id);
      apply();
      notify();
    },

    subscribe: (cb: () => void): (() => void) => {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
  };
}

/* ------------------------------------------------------------------ */
/* Applications + legacy redirect                                     */
/* ------------------------------------------------------------------ */

/**
 * Mount ONE application's workspace (its own named route —
 * `/graphics-app`, `/teams-app`). Composes a fresh application from the
 * registry entry the route names (platform → engines → UI → commands →
 * theme) and mounts the vanilla app shell into `host`. Returns a dispose
 * function that unmounts the shell and disposes the application.
 *
 * The shell's "Application" menu switches applications through REAL PAGE
 * NAVIGATION to the other app's route (a full unmount/remount in a new
 * document — no cross-app state leaks, the same discipline as the
 * website⇄app page navigation). Settings (theme, ui.*) persist across apps
 * through the shared storage keys.
 */
export function mountApplicationView(host: HTMLElement, appId: string): () => void {
  const entry = findApp(appId) ?? DEFAULT_APP;

  // pre-apply the persisted theme so the dark canvas doesn't flash before
  // the application's own settings load applies the effective theme
  applyPersistedTheme();

  // remember which app was visited last (the legacy /app redirect + the
  // default choice for a plain visit)
  persistActiveApp(entry.id);

  // the shell's Application menu: real page navigation to the target app's
  // OWN route (the current app renders as disabled by the menu itself)
  const appSwitcher: AppSwitcherInfo = {
    currentId: entry.id,
    apps: APPLICATIONS.map(({ id, label }) => ({ id, label })),
    switchTo: (id) => {
      const next = findApp(id);
      if (!next || next.id === entry.id) return;
      location.assign(next.path);
    },
  };

  const app = entry.create({ appSwitcher });
  const disposeShell = mountAppShell(app.ui, host, app.shellOptions);
  return () => {
    disposeShell();
    app.dispose();
  };
}

/**
 * The LEGACY application route (`/app`): every application now has its own
 * named route, so `/app` permanently redirects to the persisted (or the
 * default) application's route. `location.replace` keeps the redirect out
 * of the history stack.
 */
export function mountLegacyAppRedirect(host: HTMLElement): () => void {
  applyPersistedTheme();
  const target = findApp(readPersistedAppId()) ?? DEFAULT_APP;
  // themed blank host while the navigation settles (avoids a white flash)
  host.style.background = "var(--dock-bg, #0a0a0f)";
  location.replace(target.path);
  return () => {
    host.replaceChildren();
    host.style.background = "";
  };
}
