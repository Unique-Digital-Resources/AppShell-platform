/**
 * AppShell — LEGACY website home page (the archived first design).
 *
 * Pure vanilla TypeScript + DOM APIs: this module builds the whole page inside
 * the given host element and returns a dispose function that removes every
 * listener it registered and clears the host again. It has no imports from the
 * rest of the project — only its own stylesheet — so it stays self-contained.
 *
 * ARCHIVED: this design was replaced by the redesigned home page (route `/`,
 * website/frontend/home/home-page.ts) — it stays mounted at the `/archive`
 * route as a historical reference and is no longer maintained.
 */

import "./legacy-home.css";

/* ------------------------------------------------------------------ */
/* Tiny DOM helpers                                                    */
/* ------------------------------------------------------------------ */

/** Acceptable child values for the `h` element factory. */
type Child = Node | string | null | undefined | false;

/** Creates an element with an optional class name and children. */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    element.append(child);
  }
  return element;
}

/** Parses inline SVG markup into an `SVGSVGElement`. */
function parseSvg(markup: string): SVGSVGElement {
  const template = document.createElement("template");
  template.innerHTML = markup;
  return template.content.firstElementChild as SVGSVGElement;
}

/** Wraps stroke glyph markup into a consistent 24×24 icon. */
function icon(glyphs: string): SVGSVGElement {
  return parseSvg(
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
      `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${glyphs}</svg>`
  );
}

/* ------------------------------------------------------------------ */
/* Static content                                                      */
/* ------------------------------------------------------------------ */

/** Each hosted application's OWN NAMED ROUTE (real page links — the cards
 *  navigate to `/graphics-app` / `/teams-app`). */
const APP_PATHS: Readonly<Record<string, string>> = {
  graphics: "/graphics-app",
  team: "/teams-app",
};

const LOGO_MARK =
  `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">` +
  `<rect class="ash-logo-tile ash-logo-tile--a" x="2" y="2" width="9.2" height="9.2" rx="2.4"/>` +
  `<rect class="ash-logo-tile ash-logo-tile--b" x="12.8" y="2" width="9.2" height="9.2" rx="2.4"/>` +
  `<rect class="ash-logo-tile ash-logo-tile--c" x="2" y="12.8" width="9.2" height="9.2" rx="2.4"/>` +
  `<rect class="ash-logo-tile ash-logo-tile--d" x="12.8" y="12.8" width="9.2" height="9.2" rx="2.4"/>` +
  `</svg>`;

const ICON_LAYERS =
  `<polygon points="12 2.5 2.5 7 12 11.5 21.5 7 12 2.5"/>` +
  `<polyline points="2.5 16.5 12 21 21.5 16.5"/>` +
  `<polyline points="2.5 11.75 12 16.25 21.5 11.75"/>`;

const ICON_REPEAT =
  `<polyline points="17 1 21 5 17 9"/>` +
  `<path d="M3 11V9a4 4 0 0 1 4-4h14"/>` +
  `<polyline points="7 23 3 19 7 15"/>` +
  `<path d="M21 13v2a4 4 0 0 1-4 4H3"/>`;

const ICON_EXTEND = `<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/>` + `<path d="M12 8v8M8 12h8"/>`;

const ICON_ACCESS = `<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>` + `<circle cx="12" cy="7" r="4"/>`;

const ICON_DOWNLOAD =
  `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>` +
  `<polyline points="7 10 12 15 17 10"/>` +
  `<line x1="12" y1="15" x2="12" y2="3"/>`;

/** The clean source archive served from `public/downloads/`. */
const SOURCE_ARCHIVE: { readonly href: string; readonly file: string; readonly meta: string } = {
  href: "/downloads/appshell-source.zip",
  file: "appshell-source.zip",
  meta: "3.4 MB · 466 files",
};

interface NavItem {
  readonly label: string;
  readonly target: string;
}

const NAV_ITEMS: readonly NavItem[] = [
  { label: "Architecture", target: "architecture" },
  { label: "Packages", target: "packages" },
  { label: "Properties", target: "properties" },
  { label: "Docs", target: "docs" },
];

interface LayerSpec {
  readonly name: string;
  readonly parts: string;
  readonly core?: boolean;
}

const LAYERS: readonly LayerSpec[] = [
  { name: "Experience & Integration", parts: "Web UI · Desktop UI · Mobile UI · Headless API · MCP Server" },
  { name: "Frontend / UI", parts: "UI Manager · Reusable UI Components · UI Services" },
  { name: "Application Core", parts: "Domain Engine · Domain Foundation · App Engine · Plugin Engine", core: true },
  { name: "Platform", parts: "Web · Desktop · Mobile — storage, identity, assets, network" },
  { name: "External Systems", parts: "Website services · Cloud storage · Remote assets" },
];

interface PackageSpec {
  readonly title: string;
  readonly accent: "ci" | "ct" | "ce";
  readonly description: string;
  readonly capabilities: readonly string[];
}

const PACKAGES: readonly PackageSpec[] = [
  {
    title: "App Engine",
    accent: "ci",
    description:
      "Generic runtime: lifecycle, commands, tasks, history & undo/redo, events, plugins, configuration, persistence.",
    capabilities: [
      "Lifecycle & application runtime",
      "Commands, tasks & scheduling",
      "History & undo/redo transactions",
      "Plugins, persistence & configuration",
    ],
  },
  {
    title: "Domain Foundation",
    accent: "ct",
    description:
      "Headless domain models, operations, validation and reusable environments — Canvas2D, Timeline, Layers, NodeGraph, Table, TextEditor, Viewport3D and Docking.",
    capabilities: [
      "Headless domain models & rules",
      "Validation & serialization contracts",
      "Canvas2D, Timeline & Layers",
      "NodeGraph, Table & Docking",
    ],
  },
  {
    title: "Reusable UI Components",
    accent: "ce",
    description:
      "Framework-specific visual components. This project ships the vanilla TypeScript implementation.",
    capabilities: [
      "Panels, tabs & docking interfaces",
      "Tables, trees & lists",
      "Node graph & canvas components",
      "Theming & component styling",
    ],
  },
];

interface PropertySpec {
  readonly title: string;
  readonly accent: "ci" | "ct" | "ce" | "fg";
  readonly description: string;
  readonly glyph: string;
}

const PROPERTIES: readonly PropertySpec[] = [
  {
    title: "Platform independence",
    accent: "ci",
    description:
      "The same application logic works on web, desktop, mobile and offline environments — only the delivery platform changes.",
    glyph: ICON_LAYERS,
  },
  {
    title: "Reusability",
    accent: "ct",
    description:
      "App Engine, Domain Foundation and Reusable UI Components are shared between current and future applications.",
    glyph: ICON_REPEAT,
  },
  {
    title: "Extensibility",
    accent: "ce",
    description: "Plugins can extend multiple architectural layers without coupling them together.",
    glyph: ICON_EXTEND,
  },
  {
    title: "Accessibility",
    accent: "fg",
    description: "The application can be used through its GUI, headless APIs, other applications, or AI agents.",
    glyph: ICON_ACCESS,
  },
];

interface DocSpec {
  readonly path: string;
  readonly title: string;
  readonly purpose: string;
}

const DOCS: readonly DocSpec[] = [
  {
    path: "docs/01-short-introduction.md",
    title: "Short Introduction",
    purpose: "The core idea, layers, packages and properties in plain language.",
  },
  {
    path: "docs/02-formal-architecture-specification.md",
    title: "Formal Architecture Specification",
    purpose: "Layers, ownership boundaries, packages and dependency rules.",
  },
  {
    path: "docs/03-contract-and-state-model-specification.md",
    title: "Contract and State-Model Specification",
    purpose: "Interfaces, state models and data contracts between the layers.",
  },
  {
    path: "docs/04-system-interaction-and-lifecycle-specification.md",
    title: "System Interaction and Lifecycle Specification",
    purpose: "How the systems interact during actual application execution.",
  },
];

/* ------------------------------------------------------------------ */
/* Docking mockup (pure CSS, built as abstract boxes)                  */
/* ------------------------------------------------------------------ */

function buildMockup(): HTMLElement {
  const menubar = h(
    "div",
    "ash-mock-menubar",
    h(
      "div",
      "ash-mock-dots",
      h("span", "ash-mock-dot ash-mock-dot--ce"),
      h("span", "ash-mock-dot ash-mock-dot--ct"),
      h("span", "ash-mock-dot ash-mock-dot--ci")
    ),
    h(
      "div",
      "ash-mock-menu",
      h("span", "ash-mock-menuitem"),
      h("span", "ash-mock-menuitem"),
      h("span", "ash-mock-menuitem")
    )
  );

  const tabs = h(
    "div",
    "ash-mock-tabs",
    h("span", "ash-mock-tab ash-mock-tab--active"),
    h("span", "ash-mock-tab"),
    h("span", "ash-mock-tab"),
    h("span", "ash-mock-tab-add")
  );

  const panel = (className: string, label: string, body: HTMLElement): HTMLElement =>
    h(
      "div",
      `ash-mock-panel ${className}`,
      h("div", "ash-mock-panel-head", h("span", "ash-mock-label", label)),
      h("div", "ash-mock-panel-body", body)
    );

  const tree = h(
    "div",
    "ash-mock-tree",
    h("span", "ash-mock-tree-row ash-mock-tree-row--l1"),
    h("span", "ash-mock-tree-row ash-mock-tree-row--l2"),
    h("span", "ash-mock-tree-row ash-mock-tree-row--l2 ash-mock-tree-row--active"),
    h("span", "ash-mock-tree-row ash-mock-tree-row--l3"),
    h("span", "ash-mock-tree-row ash-mock-tree-row--l3"),
    h("span", "ash-mock-tree-row ash-mock-tree-row--l2"),
    h("span", "ash-mock-tree-row ash-mock-tree-row--l1")
  );

  const chart = h("div", "ash-mock-bars");
  for (let i = 0; i < 8; i += 1) chart.append(h("span", "ash-mock-bar"));

  const table = h(
    "div",
    "ash-mock-table",
    h("span", "ash-mock-table-head"),
    h("span", "ash-mock-rows")
  );

  const notes = h("div", "ash-mock-lines");
  notes.append(
    h("span", "ash-mock-line"),
    h("span", "ash-mock-line"),
    h("span", "ash-mock-line"),
    h("span", "ash-mock-line")
  );

  const body = h(
    "div",
    "ash-mock-body",
    panel("ash-mock-panel--tree", "Tree", tree),
    panel("ash-mock-panel--chart", "Chart", chart),
    panel("ash-mock-panel--table", "Table", table),
    panel("ash-mock-panel--notes", "Notes", notes)
  );

  const status = h(
    "div",
    "ash-mock-status",
    h("span", "ash-mock-seg ash-mock-seg--ci"),
    h("span", "ash-mock-seg"),
    h("span", "ash-mock-seg")
  );

  const mock = h("div", "ash-mock", menubar, tabs, body, status);
  mock.setAttribute("role", "img");
  mock.setAttribute(
    "aria-label",
    "Preview of the AppShell docking workspace with tree, chart, table and notes panels"
  );
  return mock;
}

/* ------------------------------------------------------------------ */
/* Team-tasks mockup (pure CSS: kanban columns of avatar cards)        */
/* ------------------------------------------------------------------ */

/** One abstract task card: an avatar dot, two text lines and a role chip
 *  (the TeamTask template — avatars + badges — as CSS boxes). */
function teamCard(
  tone: "ci" | "ct" | "ce",
  lineW: string,
  chip: string,
): HTMLElement {
  const title = h("span", "ash-kanban-line");
  title.style.width = lineW;
  const subtitle = h("span", "ash-kanban-line ash-kanban-line--sub");
  return h(
    "div",
    "ash-kanban-card",
    h("span", `ash-kanban-avatar ash-kanban-avatar--${tone}`),
    h("span", "ash-kanban-lines", title, subtitle),
    h("span", `ash-kanban-chip ash-kanban-chip--${tone}`, chip),
  );
}

function buildTeamMockup(): HTMLElement {
  const menubar = h(
    "div",
    "ash-mock-menubar",
    h(
      "div",
      "ash-mock-dots",
      h("span", "ash-mock-dot ash-mock-dot--ci"),
      h("span", "ash-mock-dot ash-mock-dot--ct"),
      h("span", "ash-mock-dot ash-mock-dot--ce")
    ),
    h(
      "div",
      "ash-mock-menu",
      h("span", "ash-mock-menuitem"),
      h("span", "ash-mock-menuitem")
    )
  );

  const column = (label: string, cards: HTMLElement[]): HTMLElement =>
    h(
      "div",
      "ash-kanban-col",
      h("div", "ash-mock-panel-head", h("span", "ash-mock-label", label)),
      h("div", "ash-kanban-colbody", ...cards)
    );

  const body = h(
    "div",
    "ash-kanban-body",
    column("Backlog", [
      teamCard("ct", "58%", "dev"),
      teamCard("ce", "42%", "art"),
    ]),
    column("In Progress", [
      teamCard("ci", "70%", "mgmt"),
      teamCard("ct", "50%", "dev"),
      teamCard("ce", "36%", "art"),
    ]),
    column("Done", [teamCard("ci", "64%", "qa")]),
  );

  // the gantt strip: phase bars across a time axis (order + period)
  const gantt = h("div", "ash-gantt");
  gantt.append(
    h("span", "ash-gantt-bar ash-gantt-bar--a"),
    h("span", "ash-gantt-bar ash-gantt-bar--b"),
    h("span", "ash-gantt-bar ash-gantt-bar--c"),
    h("span", "ash-gantt-today")
  );

  const status = h(
    "div",
    "ash-mock-status",
    h("span", "ash-mock-seg ash-mock-seg--ci"),
    h("span", "ash-mock-seg")
  );

  const mock = h("div", "ash-mock ash-mock--team", menubar, body, gantt, status);
  mock.setAttribute("role", "img");
  mock.setAttribute(
    "aria-label",
    "Preview of the team tasks workspace with kanban columns of avatar task cards and a phase gantt strip"
  );
  return mock;
}

/* ------------------------------------------------------------------ */
/* Home page mount                                                     */
/* ------------------------------------------------------------------ */

/**
 * Builds the AppShell home page inside `host` and returns a dispose function
 * that removes all registered listeners and clears the host.
 */
export function mountLegacyHomePage(host: HTMLElement): () => void {
  const cleanups: Array<() => void> = [];

  /** Registers a listener and remembers it for disposal. */
  function listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void
  ): void {
    target.addEventListener(type, listener);
    cleanups.push(() => target.removeEventListener(type, listener));
  }

  const prefersReducedMotion = (): boolean =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? "auto" : "smooth");

  const isPlainLeftClick = (event: MouseEvent): boolean =>
    event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

  const openApplication = (appId: string): void => {
    // real page navigation — every application has its own named route
    // (/graphics-app, /teams-app)
    location.assign(APP_PATHS[appId] ?? "/graphics-app");
  };

  /** Sections addressable from the nav, by anchor id. */
  const sections = new Map<string, HTMLElement>();

  /* ----- Header ----- */

  const brand = h("a", "ash-brand", parseSvg(LOGO_MARK), h("span", "ash-brand-name", "AppShell"));
  brand.href = "#";
  brand.setAttribute("aria-label", "AppShell — back to top");

  const nav = h("nav", "ash-nav");
  nav.setAttribute("aria-label", "Primary");

  /* ----- Page skeleton ----- */

  const page = h("div", "ash-page");
  const header = h("header", "ash-header", h("div", "ash-container ash-header-inner", brand, nav));
  const main = h("main", "ash-main");
  const footerDownload = h(
    "a",
    "ash-footer-download",
    "source (.zip)"
  );
  footerDownload.href = SOURCE_ARCHIVE.href;
  footerDownload.setAttribute("download", SOURCE_ARCHIVE.file);
  footerDownload.setAttribute("target", "_blank");
  footerDownload.setAttribute("rel", "noopener");

  const footer = h(
    "footer",
    "ash-footer",
    h(
      "div",
      "ash-container ash-footer-inner",
      h(
        "p",
        "ash-footer-left",
        h("strong", "", "AppShell"),
        " — Modular Cross-Platform Application Framework"
      ),
      h(
        "p",
        "ash-footer-right",
        "shared/ · application/ · website/ · targets/ · ",
        footerDownload
      )
    )
  );
  page.append(header, main, footer);

  /* ----- Hero ----- */

  const badge = (label: string, accent?: string): HTMLElement =>
    h(
      "span",
      accent ? `ash-badge ash-badge--${accent}` : "ash-badge",
      h("span", "ash-badge-dot"),
      label
    );

  main.append(
    h(
      "section",
      "ash-hero",
      h(
        "div",
        "ash-container",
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
          "AppShell builds the application independently of its delivery platform — one core on reusable domain, " +
            "runtime and UI foundations, extended through plugins, and reachable through GUIs, headless APIs " +
            "and AI agents alike."
        ),
        h(
          "div",
          "ash-badges",
          badge("Web", "ci"),
          badge("Desktop", "ct"),
          badge("Mobile", "ce"),
          badge("Headless"),
          badge("MCP")
        )
      )
    )
  );

  /* ----- The application cards (one per hosted app) ----- */

  interface AppCardSpec {
    readonly id: string;
    readonly title: string;
    readonly desc: string;
    readonly cta: string;
    readonly mockup: HTMLElement;
  }

  const makeAppCard = (spec: AppCardSpec): HTMLElement => {
    const arrow = h("span", "ash-arrow", "→");
    arrow.setAttribute("aria-hidden", "true");

    const card = h(
      "div",
      "ash-appcard",
      spec.mockup,
      h(
        "div",
        "ash-appcard-body",
        h("h2", "ash-appcard-title", spec.title),
        h("p", "ash-appcard-desc", spec.desc),
        h("span", "ash-appcard-cta", spec.cta, arrow)
      )
    );
    card.setAttribute("role", "button");
    card.tabIndex = 0;
    card.setAttribute("aria-label", `Open the ${spec.title} application`);

    listen(card, "click", (event) => {
      if (event.defaultPrevented || !isPlainLeftClick(event)) return;
      openApplication(spec.id);
    });
    listen(card, "keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openApplication(spec.id);
      }
    });
    return card;
  };

  const appCards = h(
    "div",
    "ash-appcards",
    makeAppCard({
      id: "graphics",
      title: "Graphics Editor",
      desc:
        "Multi-mode docking workspace — board, track editor, layers, node graph and the color system " +
        "(wheel / circle / ramp / ranges + swatches) with keyframe animation, undo/redo and themes.",
      cta: "Open Graphics Editor",
      mockup: buildMockup(),
    }),
    makeAppCard({
      id: "team",
      title: "Team Tasks",
      desc:
        "Team-user & task management over the same engine and docking shell — kanban by priority, gantt " +
        "by phase, period calendar, circular world map + geo lists, and spreadsheet editors.",
      cta: "Open Team Tasks",
      mockup: buildTeamMockup(),
    })
  );

  main.append(h("div", "ash-appcard-zone", h("div", "ash-container", appCards)));

  /* ----- Section factory ----- */

  interface SectionSpec {
    readonly id: string;
    readonly kicker: string;
    readonly heading: string;
    readonly lead: string | null;
    readonly tone: "ci" | "ct" | "ce" | "fg";
    readonly content: readonly Child[];
  }

  const makeSection = (spec: SectionSpec): HTMLElement => {
    const head = h(
      "div",
      "ash-section-head",
      h("span", "ash-kicker", spec.kicker),
      h("h2", "", spec.heading),
      spec.lead === null ? null : h("p", "ash-section-lead", spec.lead)
    );
    const section = h(
      "section",
      "ash-section ash-section--rule",
      h("div", "ash-container", head, ...spec.content)
    );
    section.id = spec.id;
    section.dataset.tone = spec.tone;
    sections.set(spec.id, section);
    return section;
  };

  /* ----- Architecture section ----- */

  const stack = h("div", "ash-stack");
  for (const layer of LAYERS) {
    stack.append(
      h(
        "div",
        layer.core ? "ash-layer ash-layer--core" : "ash-layer",
        h(
          "span",
          "ash-layer-name",
          layer.name,
          layer.core ? h("span", "ash-layer-tag", "core") : null
        ),
        h("span", "ash-layer-parts", layer.parts)
      )
    );
  }

  main.append(
    makeSection({
      id: "architecture",
      kicker: "Architecture",
      heading: "Five-layer architecture",
      lead: "One application logic, five layers — only the delivery surface changes from target to target.",
      tone: "ci",
      content: [
        stack,
        h(
          "p",
          "ash-stack-note",
          "Dependencies point downward — platform adapters provide capabilities to the core; " +
            "the core never depends on a particular platform."
        ),
      ],
    })
  );

  /* ----- Packages section ----- */

  const packageGrid = h("div", "ash-packages");
  for (const pkg of PACKAGES) {
    const list = h("ul", "ash-pkg-list");
    for (const capability of pkg.capabilities) list.append(h("li", "", capability));
    packageGrid.append(
      h(
        "article",
        `ash-pkg ash-pkg--${pkg.accent}`,
        h("h3", "", pkg.title),
        h("p", "ash-pkg-desc", pkg.description),
        list
      )
    );
  }

  main.append(
    makeSection({
      id: "packages",
      kicker: "Packages",
      heading: "Reusable foundations",
      lead: "Three independently maintained and versioned packages underneath every application.",
      tone: "ct",
      content: [packageGrid],
    })
  );

  /* ----- Properties section ----- */

  const propsGrid = h("div", "ash-props");
  for (const property of PROPERTIES) {
    propsGrid.append(
      h(
        "article",
        `ash-prop ash-prop--${property.accent}`,
        h("span", "ash-prop-icon", icon(property.glyph)),
        h("h3", "", property.title),
        h("p", "", property.description)
      )
    );
  }

  main.append(
    makeSection({
      id: "properties",
      kicker: "Properties",
      heading: "Why this architecture",
      lead: "The four properties the architecture is designed to guarantee.",
      tone: "ce",
      content: [propsGrid],
    })
  );

  /* ----- Docs section ----- */

  const docList = h("dl", "ash-docs");
  for (const doc of DOCS) {
    docList.append(
      h(
        "div",
        "ash-doc",
        h("dt", "", doc.title, h("span", "ash-doc-path", doc.path)),
        h("dd", "", doc.purpose)
      )
    );
  }

  /* ----- Source archive download (served from public/downloads) ----- */

  const downloadLink = h(
    "a",
    "ash-download",
    h(
      "span",
      "ash-download-main",
      h("span", "ash-download-icon", icon(ICON_DOWNLOAD)),
      h(
        "span",
        "ash-download-text",
        h("span", "ash-download-title", "Download project source"),
        h("span", "ash-download-meta", `${SOURCE_ARCHIVE.file} · ${SOURCE_ARCHIVE.meta}`)
      )
    ),
    h(
      "span",
      "ash-download-note",
      "Clean source export — excludes node_modules, .next, .git and the other regenerable " +
        "machine output (~1.6 GB of it). Restore with `bun install` + `bun run dev` — see " +
        "README-SETUP.md inside the archive."
    )
  );
  downloadLink.href = SOURCE_ARCHIVE.href;
  downloadLink.setAttribute("download", SOURCE_ARCHIVE.file);
  downloadLink.setAttribute("target", "_blank");
  downloadLink.setAttribute("rel", "noopener");
  downloadLink.setAttribute(
    "aria-label",
    `Download the project source archive (${SOURCE_ARCHIVE.file}, ${SOURCE_ARCHIVE.meta})`
  );

  main.append(
    makeSection({
      id: "docs",
      kicker: "Documentation",
      heading: "Specification documents",
      lead: "The architecture is specified across four documents.",
      tone: "fg",
      content: [docList, downloadLink],
    })
  );

  /* ----- Nav + brand interactions (wired last, once sections exist) ----- */

  for (const item of NAV_ITEMS) {
    const link = h("a", "", item.label);
    link.href = `#${item.target}`;
    listen(link, "click", (event) => {
      if (event.defaultPrevented || !isPlainLeftClick(event)) return;
      event.preventDefault();
      const section = sections.get(item.target);
      if (!section) return;
      section.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
      try {
        history.replaceState(history.state, "", `#${item.target}`);
      } catch {
        // Deep-linking is best-effort; the scroll already happened.
      }
    });
    nav.append(link);
  }

  listen(brand, "click", (event) => {
    if (event.defaultPrevented || !isPlainLeftClick(event)) return;
    event.preventDefault();
    page.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    try {
      history.replaceState(history.state, "", `${location.pathname}${location.search}`);
    } catch {
      // Best-effort hash cleanup.
    }
  });

  /* ----- Mount + dispose ----- */

  host.append(page);

  return () => {
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    host.replaceChildren();
  };
}
