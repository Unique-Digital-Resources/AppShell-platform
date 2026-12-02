/**
 * AppShell — website home page (the redesigned landing view).
 *
 * Pure vanilla TypeScript + DOM APIs over the SHARED site chrome
 * (website/frontend/shared/site-chrome): sticky nav with the download
 * button, then inside `main` —
 *
 *   1. the HERO band (headline, platform badges, quick CTAs),
 *   2. the ESTABLISHED APPS band: on the left the isolated, stylish tabs
 *      container box (the category tabs plus the vertical-scrolling 3×3
 *      grid of app BARS — logo left, name + desc right — with the unused
 *      cells as 80%-opacity "coming soon" placeholders), stretched to the
 *      SAME HEIGHT as the right side: the selected app's preview — its
 *      real screenshot with the FIXED-height overlay info box (name and
 *      desc clamped to the box; repository link, stars and forks — no
 *      "coming soon" tags), the circular logo frame riding the box's upper
 *      edge, and the OPEN APP button riding the screenshot itself (click
 *      opens the app in a new tab and auto-hides the overlay),
 *   3. the EXPLORE band linking to the theme editor, the components
 *      gallery, the roadmap and the documentation page.
 *
 * The module builds everything inside the given host and returns a dispose
 * function that removes every listener and clears the host. It imports only
 * website-shared modules — never application/, shared/ or targets/.
 *
 * Architecture position: website/frontend/home (website landing page).
 * Spec: docs/02-formal-architecture-specification.md §26 (Deployment
 * Profiles — website frontend).
 */

import { h, parseSvg, icon, isPlainLeftClick, prefersReducedMotion } from "../shared/dom";
import { buildSiteHeader, buildSiteFooter, buildSection, SOURCE_ARCHIVE, type SectionTone } from "../shared/site-chrome";
import "./home.css";

/* ------------------------------------------------------------------ */
/* Static content                                                      */
/* ------------------------------------------------------------------ */

/** One established application (the apps the project actually ships). */
interface AppEntry {
  readonly id: string;
  readonly title: string;
  /** Short tile subtitle. */
  readonly desc: string;
  /** Longer preview-box description (clamped to the fixed-height box). */
  readonly longDesc: string;
  /** The category tab this app belongs to. */
  readonly category: "creative" | "teams";
  /** The app's own named route. */
  readonly route: string;
  /** Real screenshot served from public/screenshots. */
  readonly screenshot: string;
  /** The app's logo mark (inline SVG, themed via --dock-*). */
  readonly logo: string;
  /** The app's repository (its planned public home). */
  readonly repo: { readonly name: string; readonly href: string };
  /** Repository counters. */
  readonly stars: number;
  readonly forks: number;
}

/** The preview box's fixed-height clamps (characters). */
const NAME_MAX_CHARS = 22;
const DESC_MAX_CHARS = 118;

/** Clamps a string to `max` characters with an ellipsis. */
function clampChars(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

/** The app category tabs (order = display order). */
const APP_CATEGORIES: readonly { id: "all" | "creative" | "teams"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "creative", label: "Creative & Design" },
  { id: "teams", label: "Teams & Productivity" },
];

/** The established applications. */
const APPS: readonly AppEntry[] = [
  {
    id: "graphics",
    title: "Graphics Editor",
    desc: "Board, tracks, layers & the color system",
    longDesc:
      "A multi-mode docking workspace — 2D board, keyframe track editor, layers, node graph, " +
      "3D viewport and the full color system (wheel, circle, ramp, ranges, swatches) with " +
      "undo/redo and themes.",
    category: "creative",
    route: "/graphics-app",
    screenshot: "/screenshots/graphics-app.png",
    logo:
      `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">` +
      `<path d="M12 2.6 L21.4 7.6 L12 12.6 L2.6 7.6 Z" fill="var(--dock-ci)"/>` +
      `<path d="M3.4 12.4 L12 17.1 L20.6 12.4" fill="none" stroke="var(--dock-ct)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M3.4 17 L12 21.7 L20.6 17" fill="none" stroke="var(--dock-ce)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` +
      `</svg>`,
    repo: { name: "appshell / graphics-editor", href: "https://github.com/appshell-apps/graphics-editor" },
    stars: 132,
    forks: 18,
  },
  {
    id: "vector",
    title: "Vector Studio",
    desc: "The focused two-dock vector workspace",
    longDesc:
      "A MORE FOCUSED vector app — exactly two docks: the vector board (shapes, groups, " +
      "gradients, alignment / distribution / justify commands, SHIFT relation-snapping with " +
      "guide gizmos) and the vector tools strip, over the same engine and themes.",
    category: "creative",
    route: "/vector-app",
    screenshot: "/screenshots/vector-app.png",
    logo:
      `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">` +
      `<path d="M4 18.2 L15.8 6.4 A5.6 5.6 0 0 1 21.4 12" fill="none" stroke="var(--dock-ci)" stroke-width="2.2" stroke-linecap="round"/>` +
      `<rect x="3.2" y="13.2" width="4.2" height="4.2" rx="1" fill="var(--dock-ct)"/>` +
      `<rect x="17.2" y="7.4" width="4.2" height="4.2" rx="1" fill="none" stroke="var(--dock-ce)" stroke-width="2"/>` +
      `</svg>`,
    repo: { name: "appshell / vector-studio", href: "https://github.com/appshell-apps/vector-studio" },
    stars: 64,
    forks: 7,
  },
  {
    id: "builder",
    title: "Application Builder",
    desc: "The UI-applications node-graph builder",
    longDesc:
      "A UI-based applications builder over the project's own dependency-graph " +
      "connection system: docking layout, css layout, the reusable UI component " +
      "catalog, foundations and processed document objects as TYPED nodes with " +
      "property groups and units, wired in a three-dock workspace.",
    category: "creative",
    route: "/builder-app",
    screenshot: "/screenshots/builder-app.png",
    logo:
      `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">` +
      `<rect x="3.2" y="3.2" width="7.2" height="5.2" rx="1.4" fill="var(--dock-ci)"/>` +
      `<rect x="13.6" y="15.6" width="7.2" height="5.2" rx="1.4" fill="var(--dock-ct)"/>` +
      `<path d="M10.4 8.4 C 14.4 10.4 10.4 13.6 13.6 15.6" fill="none" stroke="var(--dock-ce)" stroke-width="2" stroke-linecap="round"/>` +
      `</svg>`,
    repo: { name: "appshell / application-builder", href: "https://github.com/appshell-apps/application-builder" },
    stars: 41,
    forks: 5,
  },
  {
    id: "team",
    title: "Team Tasks",
    desc: "Kanban, gantt, calendar & world map",
    longDesc:
      "Team-user and task management over the same engine and docking shell — kanban by " +
      "priority, gantt by phase, period calendar, the circular world map with geo lists, and " +
      "spreadsheet editors.",
    category: "teams",
    route: "/teams-app",
    screenshot: "/screenshots/teams-app.png",
    logo:
      `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">` +
      `<rect x="4" y="4" width="4.6" height="10.5" rx="1.7" fill="var(--dock-ci)"/>` +
      `<rect x="9.7" y="4" width="4.6" height="16" rx="1.7" fill="var(--dock-ct)"/>` +
      `<rect x="15.4" y="4" width="4.6" height="7.5" rx="1.7" fill="var(--dock-ce)"/>` +
      `</svg>`,
    repo: { name: "appshell / team-tasks", href: "https://github.com/appshell-apps/team-tasks" },
    stars: 87,
    forks: 11,
  },
];

/** Glyphs. */
const ICON_REPO =
  `<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>`;

const ICON_STAR =
  `<polygon points="12 2.8 14.9 8.7 21.4 9.6 16.7 14.2 17.8 20.7 12 17.6 6.2 20.7 7.3 14.2 2.6 9.6 9.1 8.7"/>`;

const ICON_FORK =
  `<circle cx="6" cy="5" r="2.4"/>` +
  `<circle cx="18" cy="5" r="2.4"/>` +
  `<circle cx="12" cy="19" r="2.4"/>` +
  `<path d="M6 7.4v2.2c0 1.5 1.2 2.7 2.7 2.7h6.6c1.5 0 2.7-1.2 2.7-2.7V7.4"/>` +
  `<path d="M12 12.3v4.3"/>`;

const ICON_ARROW_RIGHT = `<line x1="4" y1="12" x2="19" y2="12"/>` + `<polyline points="13 6 19 12 13 18"/>`;

const ICON_DOWNLOAD =
  `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>` +
  `<polyline points="7 10 12 15 17 10"/>` +
  `<line x1="12" y1="15" x2="12" y2="3"/>`;

const ICON_PALETTE =
  `<circle cx="12" cy="12" r="9.2"/>` +
  `<circle cx="8.6" cy="9.4" r="1.15" fill="currentColor" stroke="none"/>` +
  `<circle cx="12" cy="7.6" r="1.15" fill="currentColor" stroke="none"/>` +
  `<circle cx="15.5" cy="9.4" r="1.15" fill="currentColor" stroke="none"/>` +
  `<path d="M12 21.2a3.4 3.4 0 0 1 0-6.8c1.9 0 3.4-1.1 3.4-2.6"/>`;

const ICON_GRID =
  `<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/>` +
  `<rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/>` +
  `<rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/>` +
  `<path d="M17 13.5v7M13.5 17h7"/>`;

const ICON_MAP =
  `<path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4Z"/>` +
  `<path d="M9 4v14M15 6v14"/>`;

const ICON_BOOK =
  `<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15Z"/>` +
  `<path d="M4 17.5h16"/>` + `<path d="M8 7h8"/>`;

const ICON_TERMINAL =
  `<polyline points="4 17 10 11 4 5"/>` +
  `<line x1="12" y1="19" x2="20" y2="19"/>`;

/* ------------------------------------------------------------------ */
/* Home page mount                                                     */
/* ------------------------------------------------------------------ */

/**
 * Builds the redesigned home page inside `host` and returns a dispose
 * function that removes all registered listeners and clears the host.
 */
export function mountHomePage(host: HTMLElement): () => void {
  const cleanups: Array<() => void> = [];
  const listen = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void
  ): void => {
    target.addEventListener(type, listener);
    cleanups.push(() => target.removeEventListener(type, listener));
  };

  const scrollIntoView = (el: HTMLElement): void =>
    el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });

  /* ----- page skeleton (shared chrome) ----- */

  const { el: header, dispose: disposeHeader } = buildSiteHeader("home");
  const { el: footer } = buildSiteFooter();
  const main = h("main", "ash-main");
  const page = h("div", "ash-page", header, main, footer);

  /* ----- Hero ----- */

  const openAppsCta = h(
    "button",
    "ash-btn ash-btn-primary",
    "Explore the apps",
    icon(ICON_ARROW_RIGHT)
  );
  openAppsCta.type = "button";
  listen(openAppsCta, "click", () => scrollIntoView(appsSection));

  const themeCta = h("a", "ash-btn", icon(ICON_PALETTE), "Theme editor");
  themeCta.href = "/theme-editor";

  const downloadCta = h("a", "ash-btn", icon(ICON_DOWNLOAD), "Download source");
  downloadCta.href = SOURCE_ARCHIVE.href;
  downloadCta.setAttribute("download", SOURCE_ARCHIVE.file);
  downloadCta.setAttribute("target", "_blank");
  downloadCta.setAttribute("rel", "noopener");

  main.append(
    h(
      "section",
      "ash-hero",
      h(
        "div",
        "ash-container",
        h("span", "ash-hero-status", h("span", "ash-hero-status-dot"), "pre-alpha demo"),
        h(
          "h1",
          "",
          "One application core.",
          h("br"),
          h("span", "ash-hero-accent", "Every platform.")
        ),
        h(
          "p",
          "ash-hero-sub",
          "AppShell builds the application independently of its delivery platform — one core on " +
            "reusable domain, runtime and UI foundations, extended through plugins, and reachable " +
            "through GUIs, headless APIs and AI agents alike."
        ),
        h(
          "div",
          "ash-badges",
          h("span", "ash-badge ash-badge--ci", h("span", "ash-badge-dot"), "Web"),
          h("span", "ash-badge ash-badge--ct", h("span", "ash-badge-dot"), "Desktop"),
          h("span", "ash-badge ash-badge--ce", h("span", "ash-badge-dot"), "Mobile"),
          h("span", "ash-badge", h("span", "ash-badge-dot"), "Headless"),
          h("span", "ash-badge", h("span", "ash-badge-dot"), "MCP")
        ),
        h("div", "ash-hero-ctas", openAppsCta, themeCta, downloadCta)
      )
    )
  );

  /* ----- Established apps ----- */

  /** Currently selected app + category (closure state). */
  let selectedAppId = APPS[0].id;
  let activeCategory: "all" | "creative" | "teams" = "all";

  const appsOf = (category: "all" | "creative" | "teams"): readonly AppEntry[] =>
    category === "all" ? APPS : APPS.filter((app) => app.category === category);

  /* ----- left side: the isolated stylish tabs container box ----- */

  const tabs = h("div", "ash-apps-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "App categories");

  const grid = h("div", "ash-apps-grid");
  grid.setAttribute("role", "listbox");
  grid.setAttribute("aria-label", "Established apps");

  /** One app BAR: two horizontal sides — the logo left, name + desc right. */
  const makeTile = (app: AppEntry): HTMLElement => {
    const tile = h(
      "button",
      "ash-app-tile",
      h("span", "ash-app-tile-logo", parseSvg(app.logo)),
      h(
        "span",
        "ash-app-tile-text",
        h("span", "ash-app-tile-name", app.title),
        h("span", "ash-app-tile-desc", app.desc),
      ),
    );
    tile.type = "button";
    tile.dataset.appId = app.id;
    tile.setAttribute("role", "option");
    tile.setAttribute("aria-selected", app.id === selectedAppId ? "true" : "false");
    tile.setAttribute("aria-label", `${app.title} — ${app.desc}`);
    listen(tile, "click", () => {
      if (selectedAppId !== app.id) {
        selectedAppId = app.id;
        renderSelection();
      }
    });
    return tile;
  };

  /** One unused-cell placeholder — the "coming soon" title at 80% opacity. */
  const makeSoonTile = (): HTMLElement =>
    h(
      "div",
      "ash-app-tile ash-app-tile--soon",
      h("span", "ash-app-tile-soon-title", "coming soon"),
    );

  const renderGrid = (): void => {
    grid.replaceChildren();
    const apps = appsOf(activeCategory);
    for (const app of apps) grid.append(makeTile(app));
    // fill the unused cells of the 3×3 with "coming soon" placeholders
    const total = Math.max(9, Math.ceil(apps.length / 3) * 3);
    for (let i = apps.length; i < total; i++) grid.append(makeSoonTile());
    // keep the selection valid inside the visible category
    if (!apps.some((app) => app.id === selectedAppId)) {
      const first = apps[0];
      if (first) selectedAppId = first.id;
    }
  };

  const renderTabs = (): void => {
    tabs.replaceChildren();
    for (const category of APP_CATEGORIES) {
      const tab = h("button", "ash-apps-tab", category.label);
      tab.type = "button";
      tab.setAttribute("role", "tab");
      if (category.id === activeCategory) {
        tab.classList.add("is-active");
        tab.setAttribute("aria-selected", "true");
      } else {
        tab.setAttribute("aria-selected", "false");
      }
      listen(tab, "click", () => {
        if (activeCategory !== category.id) {
          activeCategory = category.id;
          renderTabs();
          renderGrid();
          renderSelection();
        }
      });
      tabs.append(tab);
    }
  };

  /* ----- right side: the selected app's preview ----- */

  const previewRoot = h("div", "ash-app-preview");

  /** One meta chip: glyph + text (no "coming soon" tags). */
  const metaChip = (glyph: string, label: string, href?: string): HTMLElement => {
    const content = h("span", "ash-app-meta-inner", icon(glyph), h("span", "ash-app-meta-label", label));
    if (href) {
      const chip = h("a", "ash-app-meta-chip ash-app-meta-chip--link", content);
      chip.href = href;
      chip.target = "_blank";
      chip.rel = "noopener";
      chip.title = label;
      return chip;
    }
    return h("span", "ash-app-meta-chip", content);
  };

  const renderPreview = (): void => {
    const app = APPS.find((entry) => entry.id === selectedAppId) ?? APPS[0];

    // the overlay info box — FIXED HEIGHT, so its text is clamped
    const info = h(
      "div",
      "ash-app-info",
      h("span", "ash-app-logo-ring", parseSvg(app.logo)),
      h(
        "div",
        "ash-app-info-main",
        h("h3", "ash-app-name", clampChars(app.title, NAME_MAX_CHARS)),
        h("p", "ash-app-desc", clampChars(app.longDesc, DESC_MAX_CHARS)),
        h(
          "div",
          "ash-app-meta",
          metaChip(ICON_REPO, app.repo.name, app.repo.href),
          metaChip(ICON_STAR, String(app.stars)),
          metaChip(ICON_FORK, String(app.forks)),
        ),
      ),
    );

    // the Open app button rides the SCREENSHOT (top-right) — clicking it
    // opens the app in a new tab AND auto-hides the overlay so the full
    // screenshot is revealed
    const openLink = h("a", "ash-btn ash-btn-primary ash-app-open", "Open app", icon(ICON_ARROW_RIGHT));
    openLink.href = app.route;
    openLink.target = "_blank";
    openLink.rel = "noopener";
    listen(openLink, "click", () => {
      shot.classList.add("is-info-hidden");
    });

    // the small info toggle restoring the hidden overlay
    const infoToggle = h("button", "ash-app-info-toggle", "i");
    infoToggle.type = "button";
    infoToggle.title = "Show / hide the app information";
    infoToggle.setAttribute("aria-label", infoToggle.title);
    listen(infoToggle, "click", () => {
      shot.classList.toggle("is-info-hidden");
    });

    const shot = h(
      "div",
      "ash-app-shot",
      h("img", "ash-app-shot-img"),
      info,
      openLink,
      infoToggle,
    );
    const image = shot.querySelector("img");
    if (image) {
      (image as HTMLImageElement).src = app.screenshot;
      (image as HTMLImageElement).alt = `${app.title} workspace screenshot`;
      (image as HTMLImageElement).loading = "lazy";
    }
    shot.setAttribute("role", "img");
    shot.setAttribute(
      "aria-label",
      `${app.title} preview — screenshot with the app name, description, repository, stars and forks`,
    );

    previewRoot.replaceChildren(shot);
  };

  /** Re-renders tiles' selected state + the preview (single source of truth). */
  const renderSelection = (): void => {
    for (const tile of Array.from(grid.querySelectorAll<HTMLElement>(".ash-app-tile[data-app-id]"))) {
      const appId = tile.dataset.appId;
      tile.setAttribute("aria-selected", appId === selectedAppId ? "true" : "false");
      tile.classList.toggle("is-selected", appId === selectedAppId);
    }
    renderPreview();
  };

  const moreNote = h(
    "p",
    "ash-apps-more",
    "More applications are planned — ",
    (() => {
      const link = h("a", "", "see the roadmap");
      link.href = "/roadmap";
      return link;
    })(),
  );

  /* the isolated, stylish tabs container box — same height as the
   * preview side (the layout stretches both rows) */
  const picker = h(
    "div",
    "ash-apps-picker",
    tabs,
    grid,
    moreNote,
  );

  const appsSection = buildSection({
    id: "apps",
    kicker: "Established apps",
    heading: "Built on the core",
    lead: "Every application runs over the same app engine, domain foundations and docking shell — each on its own named route.",
    tone: "ci",
    content: [h("div", "ash-apps-layout", picker, previewRoot)],
  });
  main.append(appsSection);

  renderTabs();
  renderGrid();
  renderSelection();

  /* ----- Explore band ----- */

  interface ExploreSpec {
    readonly title: string;
    readonly desc: string;
    readonly href: string;
    readonly glyph: string;
    readonly tone: SectionTone;
    readonly soon?: boolean;
  }

  const EXPLORE: readonly ExploreSpec[] = [
    {
      title: "Theme Editor",
      desc: "Pick a theme, edit every design token and watch the live components follow — a full daisyUI-style editor as its own page.",
      href: "/theme-editor",
      glyph: ICON_PALETTE,
      tone: "ci",
    },
    {
      title: "Components Gallery",
      desc: "The whole reusable UI kit as live demos — colors, boards, timelines, node graphs, kanban, gantt, the world map and more.",
      href: "/components",
      glyph: ICON_GRID,
      tone: "ct",
    },
    {
      title: "API Console",
      desc: "The Applications API stack headless — drive the vector board and the builder graph with the CSS-like scene language, right in the browser.",
      href: "/api-console",
      glyph: ICON_TERMINAL,
      tone: "ci",
    },
    {
      title: "Roadmap",
      desc: "Where the project is heading — from this pre-alpha demo to agent-ready applications and in-chat interactive visuals.",
      href: "/roadmap",
      glyph: ICON_MAP,
      tone: "ce",
    },
    {
      title: "Documentation",
      desc: "The interactive architecture explorer is live — a bento-grid chart of the whole project you can drill into. The written guides are coming soon.",
      href: "/documentation",
      glyph: ICON_BOOK,
      tone: "fg",
    },
  ];

  const exploreGrid = h("div", "ash-explore");
  for (const item of EXPLORE) {
    const arrow = h("span", "ash-arrow", "→");
    arrow.setAttribute("aria-hidden", "true");
    const card = h(
      "a",
      `ash-explore-card ash-explore-card--${item.tone}`,
      h("span", "ash-explore-icon", icon(item.glyph)),
      h("h3", "", item.title, item.soon ? h("span", "ash-soon-chip", "coming soon") : null),
      h("p", "", item.desc),
      h("span", "ash-explore-cta", "Open", arrow)
    );
    card.href = item.href;
    exploreGrid.append(card);
  }

  main.append(
    buildSection({
      id: "explore",
      kicker: "Explore",
      heading: "Look inside the project",
      lead: "The theme system, the reusable component kit, the Applications API console and the roadmap are all explorable right here on the website.",
      tone: "ct",
      content: [exploreGrid],
    })
  );

  /* ----- Mount + dispose ----- */

  host.append(page);

  return () => {
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    disposeHeader();
    host.replaceChildren();
  };
}
