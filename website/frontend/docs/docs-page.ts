/**
 * AppShell — website Documentation page (route `/documentation`).
 *
 * (The route is spelled out because the preview gateway's WAF blocks the
 * bare `/docs` path with a 405 — `/documentation` passes.)
 *
 * The page is a small docs SITE: a sticky LEFT side pages menu (a
 * horizontally scrollable chip bar on small screens) beside the content
 * area, with exactly ONE page visible at a time. Pages are built lazily
 * on first open — a hidden page's heavy DOM is never mounted until the
 * visitor asks for it:
 *
 *   Overview  — the page header + the "what the documentation will hold"
 *               cards (the live ones LINK to the real pages) + the SPEC
 *               documents list and the source archive download.
 *   Structure — the ARCHITECTURE EXPLORER, the custom interactive chart
 *               of the project architecture, isolated in its own box.
 *   Rules & Specifications (a labeled menu group):
 *     UI Docking Rules & Specs — the binding docking rule catalog.
 *     SPEC-01..04 — the four specification documents rendered from their
 *               markdown copies (public/specs) via marked (spec-pages.ts).
 *
 * The active page is deep-linked through the URL hash (`#docking-rules`,
 * `#spec-02`…): set via history.replaceState, read on mount, and re-read
 * on hashchange so in-page anchors still switch pages.
 *
 * Vanilla DOM assembly over the shared site chrome; returns a dispose
 * function. Imports only website-shared modules (+ marked in spec-pages).
 *
 * Architecture position: website/frontend/docs (website page).
 * Spec: docs/02-formal-architecture-specification.md §26 (Deployment
 * Profiles — website frontend).
 */

import { h, icon, isPlainLeftClick, type Child } from "../shared/dom";
import { buildApplicationsApiPage } from "./api-page";
import { buildSiteHeader, buildSiteFooter, buildSection, SOURCE_ARCHIVE } from "../shared/site-chrome";
import { buildDockingRulesCatalog } from "./docking-rules";
import { SPEC_PAGES, buildSpecPage, type SpecPageDef } from "./spec-pages";
import "./docs.css";

/* ------------------------------------------------------------------ */
/* The architecture tree                                               */
/* ------------------------------------------------------------------ */

/** The accent tones a box can carry (same palette as the roadmap tags). */
type Tone = "ci" | "ct" | "ce" | "fg";

/** One node of the project architecture (recursive). */
interface ArchNode {
  readonly id: string;
  readonly title: string;
  /** The project-part tag shown on the box. */
  readonly tag: string;
  readonly tone: Tone;
  readonly desc: string;
  /** Bento span hint (default 1×1). */
  readonly size?: "wide" | "tall" | "big";
  /** Planned parts render dimmed with a "planned" chip. */
  readonly status?: "planned";
  readonly children?: readonly ArchNode[];
}

const ARCH_ROOT: ArchNode = {
  id: "appshell",
  title: "AppShell",
  tag: "root",
  tone: "ci",
  desc:
    "One application core, every platform — a modular cross-platform application framework. " +
    "Drill into any part; the breadcrumb and the back button return you to any upper level.",
  children: [
    {
      id: "app-engine",
      title: "App Engine",
      tag: "app-engine",
      tone: "ci",
      size: "tall",
      desc: "The generic runtime every application mounts on — lifecycle, commands, tasks, history and undo/redo transactions, events, configuration and persistence.",
      children: [
        { id: "ae-commands", title: "Commands", tag: "app-engine", tone: "ci", desc: "The typed command bus — every mutation flows through it, every tool and shortcut lands on it." },
        { id: "ae-history", title: "Tasks & History", tag: "app-engine", tone: "ci", desc: "Undo/redo transactions and task scheduling — the time-travel layer of every document edit." },
        { id: "ae-events", title: "Events", tag: "app-engine", tone: "ci", desc: "The event bus connecting engines, UI and persistence without coupling them." },
        { id: "ae-documents", title: "Documents", tag: "app-engine", tone: "ci", desc: "Document models and workspace persistence — what a project IS on disk." },
        { id: "ae-config", title: "Configuration", tag: "app-engine", tone: "ci", desc: "Schema-validated settings with typed defaults — the settings tabs are generated from it." },
        {
          id: "ae-dependency-graph",
          title: "Dependency Graph",
          tag: "app-engine",
          tone: "ci",
          size: "wide",
          desc: "The connection system — typed dependency relations between objects: what changes what, how, and the related values and ranges. Each edge carries an execution class so fast light updates run immediate, slow heavy work defers, and long jobs move to background tasks.",
          children: [
            { id: "dg-relations", title: "Relations Model", tag: "app-engine", tone: "ci", desc: "Typed edges — source object, target object, the change they express, and the related values and ranges that constrain it." },
            { id: "dg-execution", title: "Execution Classes", tag: "app-engine", tone: "ci", desc: "Immediate for fast light tasks, deferred for slow heavy tasks, background for long-running jobs — the scheduling decision rides on every edge." },
            { id: "dg-propagation", title: "Change Propagation", tag: "app-engine", tone: "ci", desc: "Invalidation and scheduled re-evaluation across the graph — cycles detected, transactions coalesced, reactive updates batched." },
            { id: "dg-agent-surface", title: "Agent Surface", tag: "app-engine", tone: "ci", desc: "The graph as a generative substrate — an AI agent can describe apps and in-chat interactive artifacts as dependency documents and let the engine run them." },
          ],
        },
      ],
    },
    {
      id: "domain-foundation",
      title: "Domain Foundation",
      tag: "domain-foundation",
      tone: "ct",
      size: "wide",
      desc: "Headless, validated environment models and operations — the reusable domain layer. Ten environments, zero UI.",
      children: [
        { id: "df-canvas", title: "Canvas 2D", tag: "domain-foundation", tone: "ct", desc: "Shapes, groups, transforms, selection — the board's document model." },
        { id: "df-track", title: "Animation Track", tag: "domain-foundation", tone: "ct", desc: "Clips, keyframes, playback windows and the track tree." },
        { id: "df-node-graph", title: "Node Graph", tag: "domain-foundation", tone: "ct", desc: "Nodes, sockets, typed links — the computation graph model." },
        { id: "df-table", title: "Table Grid", tag: "domain-foundation", tone: "ct", desc: "Columns, rows and cells — the spreadsheet environment." },
        { id: "df-team-task", title: "Team Task", tag: "domain-foundation", tone: "ct", desc: "Users, roles, tasks, periods — the team domain model." },
        { id: "df-audio", title: "Audio", tag: "domain-foundation", tone: "ct", desc: "Audio lanes, clips and timing." },
        { id: "df-docking", title: "Docking", tag: "domain-foundation", tone: "ct", desc: "The docking tree model — rows, columns, tabs and embeds, serialized as data." },
        { id: "df-geo", title: "Geo", tag: "domain-foundation", tone: "ct", desc: "World regions — continents, countries, provinces." },
        { id: "df-world3d", title: "World 3D", tag: "domain-foundation", tone: "ct", desc: "3D scenes, cameras, meshes and modifiers." },
        { id: "df-color", title: "Color", tag: "domain-foundation", tone: "ct", desc: "Swatches, ramps and harmony color documents." },
      ],
    },
    {
      id: "reusable-ui",
      title: "Reusable UI",
      tag: "reusable-ui",
      tone: "ce",
      size: "big",
      desc: "The framework-free, themeable component kit — vanilla TypeScript components themed through design tokens, previewable in the gallery.",
      children: [
        { id: "ui-docking", title: "Docking Shell", tag: "reusable-ui", tone: "ce", desc: "The workspace itself — panels, tabs, splitters, drag repositioning and embeds." },
        {
          id: "ui-shell",
          title: "Shell Chrome",
          tag: "reusable-ui",
          tone: "ce",
          desc: "Menubar, statusbar, command palette, context menus and the settings panel.",
          children: [
            { id: "ae-shortcuts", title: "Keyboard Shortcuts", tag: "reusable-ui", tone: "ce", desc: "Chord capture, binding registry and persistence — interface interactivity: keyboard shortcuts belong to the UI layer, not the general app engine." },
            { id: "ui-menubar", title: "Menubar & Bars", tag: "reusable-ui", tone: "ce", desc: "The menubar and statusbar strips — the app frame chrome." },
            { id: "ui-palette", title: "Command Palette", tag: "reusable-ui", tone: "ce", desc: "The searchable command palette overlay." },
            { id: "ui-menus", title: "Context Menus", tag: "reusable-ui", tone: "ce", desc: "Right-click context menus and the smart position menu." },
          ],
        },
        {
          id: "ui-colors",
          title: "Color System",
          tag: "reusable-ui",
          tone: "ce",
          desc: "The full color instrument kit — the same components inside the Graphics Editor's color panels.",
          children: [
            { id: "col-wheel", title: "Color Wheel", tag: "reusable-ui", tone: "ce", desc: "The HSV wheel with hue memory and harmony snapping." },
            { id: "col-circle", title: "Color Circle", tag: "reusable-ui", tone: "ce", desc: "The harmony circle — complementary, triads and analogous ramps." },
            { id: "col-ramp", title: "Color Ramp", tag: "reusable-ui", tone: "ce", desc: "Gradient stops editor with live ramp preview." },
            { id: "col-ranges", title: "Color Ranges", tag: "reusable-ui", tone: "ce", desc: "Hue/saturation/lightness range sliders with linked outputs." },
            { id: "col-swatches", title: "Swatch Grid", tag: "reusable-ui", tone: "ce", desc: "The swatch palette with icons, gradients and fill modes." },
          ],
        },
        {
          id: "ui-team",
          title: "Team & World",
          tag: "reusable-ui",
          tone: "ce",
          desc: "The team and world instruments — kanban, gantt, calendars, the world-map orb and the atoms.",
          children: [
            { id: "tm-kanban", title: "Kanban", tag: "reusable-ui", tone: "ce", desc: "Priority lanes with drag-and-drop cards." },
            { id: "tm-gantt", title: "Gantt", tag: "reusable-ui", tone: "ce", desc: "Phase bars with working-window planning." },
            { id: "tm-calendar", title: "Period Calendar", tag: "reusable-ui", tone: "ce", desc: "The month calendar with task periods." },
            { id: "tm-worldmap", title: "World Map Orb", tag: "reusable-ui", tone: "ce", desc: "The circular globe with wrap-around pan and region selection." },
            { id: "tm-marquee", title: "Marquee", tag: "reusable-ui", tone: "ce", desc: "Seamless scrolling text for long descriptions." },
            { id: "tm-atoms", title: "Avatar & Badge", tag: "reusable-ui", tone: "ce", desc: "Contrast-aware avatars and role badge pills — the team atoms." },
          ],
        },
        {
          id: "ui-editors",
          title: "Editors & Viewports",
          tag: "reusable-ui",
          tone: "ce",
          desc: "The editor surfaces — every heavy instrument the applications dock.",
          children: [
            { id: "ed-board", title: "Board", tag: "reusable-ui", tone: "ce", desc: "The 2D board viewport with shapes, groups and marquee selection." },
            { id: "ed-layers", title: "Layers", tag: "reusable-ui", tone: "ce", desc: "The layer tree with groups, eyes and reordering." },
            { id: "ed-track", title: "Track Editor", tag: "reusable-ui", tone: "ce", desc: "The timeline with clips, keyframes and the playhead." },
            { id: "ed-graph", title: "Node Graph", tag: "reusable-ui", tone: "ce", desc: "The node graph viewport with sockets and links." },
            { id: "ed-table", title: "Table Editor", tag: "reusable-ui", tone: "ce", desc: "The spreadsheet editor with formulas." },
            { id: "ed-effects", title: "Effects Stack", tag: "reusable-ui", tone: "ce", desc: "The vector effects stack — array, fisheye, taper." },
            { id: "ed-3d", title: "3D Viewport", tag: "reusable-ui", tone: "ce", desc: "The WebGL viewport with orbit camera." },
            { id: "ed-scene", title: "Scene Tree", tag: "reusable-ui", tone: "ce", desc: "The 3D scene tree browser." },
          ],
        },
      ],
    },
    {
      id: "application",
      title: "Application Layer",
      tag: "application",
      tone: "ci",
      desc: "The domain-specific applications — each one a set of domain engines over the shared core, composed and mounted on its own route.",
      children: [
        {
          id: "app-graphics",
          title: "Graphics Editor",
          tag: "domain-engines",
          tone: "ci",
          desc: "The creative suite application — board, tracks, layers, node graph, 3D and the full color system.",
          children: [
            { id: "gx-board", title: "Board Engine", tag: "domain-engines", tone: "ci", desc: "Shapes, groups and selection commands for the 2D board." },
            { id: "gx-layers", title: "Layers Engine", tag: "domain-engines", tone: "ci", desc: "The layer/group tree and visibility operations." },
            { id: "gx-anim", title: "Animation Engine", tag: "domain-engines", tone: "ci", desc: "Tracks, clips and keyframe coordination with undo." },
            { id: "gx-graph", title: "Node Graph Engine", tag: "domain-engines", tone: "ci", desc: "Nodes, links and typed computation over the foundation." },
            { id: "gx-colors", title: "Colors Engine", tag: "domain-engines", tone: "ci", desc: "The color system's documents, swatches and harmonies." },
            { id: "gx-world3d", title: "World 3D Engine", tag: "domain-engines", tone: "ci", desc: "Scenes, meshes and the 3D viewport coordination." },
            { id: "gx-audio", title: "Audio Engine", tag: "domain-engines", tone: "ci", desc: "Audio lanes and clips for the timeline." },
          ],
        },
        {
          id: "app-team",
          title: "Team Tasks",
          tag: "domain-engines",
          tone: "ci",
          desc: "The team application — members, tasks, kanban, gantt, calendar, world map and spreadsheets.",
          children: [
            { id: "tt-tasks", title: "Task Engine", tag: "domain-engines", tone: "ci", desc: "Tasks, assignments, priorities and periods." },
            { id: "tt-members", title: "Members Engine", tag: "domain-engines", tone: "ci", desc: "Users, roles and the member tables." },
            { id: "tt-board", title: "Board Engine", tag: "domain-engines", tone: "ci", desc: "The task board documents and views." },
          ],
        },
        { id: "ap-commands", title: "Command System", tag: "application", tone: "ci", desc: "The application command registrations, docking commands and shortcut persistence." },
        { id: "ap-composition", title: "Web Composition", tag: "application", tone: "ci", desc: "Platform → engines → UI → commands → theme — the composition root of each app." },
      ],
    },
    {
      id: "api-mcp",
      title: "API & MCP",
      tag: "api-mcp",
      tone: "fg",
      status: "planned",
      desc: "Every application reachable without a GUI — a programmatic API surface plus a Model Context Protocol server exposing apps, commands and documents to AI agents.",
    },
  ],
};

/** Resolves a path of node ids to the node (falls back to the root). */
function findNode(path: readonly string[]): { node: ArchNode; parent: ArchNode | null } {
  let node = ARCH_ROOT;
  let parent: ArchNode | null = null;
  for (const id of path) {
    const next = node.children?.find((child) => child.id === id);
    if (!next) break;
    parent = node;
    node = next;
  }
  return { node, parent };
}

/* ------------------------------------------------------------------ */
/* Static content — the documentation pages                            */
/* ------------------------------------------------------------------ */

/* The four specification documents live as PAGES now — their definitions
 * (labels, served files, titles) are SPEC_PAGES in ./spec-pages.ts. */

const ICON_DOC = `<path d="M14 2H6.5A1.5 1.5 0 0 0 5 3.5v17A1.5 1.5 0 0 0 6.5 22h11a1.5 1.5 0 0 0 1.5-1.5V7Z"/>` + `<path d="M14 2v5h5"/>`;
const ICON_DOWNLOAD =
  `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>` +
  `<polyline points="7 10 12 15 17 10"/>` +
  `<line x1="12" y1="15" x2="12" y2="3"/>`;

/** The planned documentation pages (each tagged coming soon). */
const DOC_PAGES: readonly { title: string; desc: string }[] = [
  { title: "Getting Started", desc: "Install, run and tour the two demo applications." },
  { title: "Guides", desc: "Building an application over the engine and foundations." },
  { title: "Component Docs", desc: "Every reusable component and its context API." },
];

/* ------------------------------------------------------------------ */
/* The architecture explorer                                           */
/* ------------------------------------------------------------------ */

/** Builds the interactive architecture explorer (drill + breadcrumb). */
function buildArchitectureExplorer(): { el: HTMLElement; dispose(): void } {
  const cleanups: Array<() => void> = [];
  const listen = (target: HTMLElement, type: string, listener: (event: Event) => void): void => {
    target.addEventListener(type, listener);
    cleanups.push(() => target.removeEventListener(type, listener));
  };

  const reducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** The drill path (node ids from the root). */
  let path: string[] = [];

  const root = h("div", "arch-explorer");

  /** The breadcrumb row + the back button. */
  const crumbs = h("nav", "arch-crumbs");
  crumbs.setAttribute("aria-label", "Architecture path");

  const backBtn = h("button", "arch-back", "Back");
  backBtn.type = "button";

  const head = h("div", "arch-head", crumbs, backBtn);
  const levelTitle = h("h3", "arch-level-title");
  const levelDesc = h("p", "arch-level-desc");
  const grid = h("div", "arch-grid");
  root.append(head, levelTitle, levelDesc, grid);

  /** One bento box. */
  const buildBox = (node: ArchNode, index: number): HTMLElement => {
    const drillable = (node.children?.length ?? 0) > 0;
    const box = drillable
      ? h("button", `arch-box arch-box--${node.size ?? "normal"}${node.status === "planned" ? " arch-box--planned" : ""}`)
      : h("div", `arch-box arch-box--leaf arch-box--${node.size ?? "normal"}${node.status === "planned" ? " arch-box--planned" : ""}`);
    box.dataset.tone = node.tone;
    box.dataset.nodeId = node.id;
    box.style.animationDelay = `${Math.min(index, 12) * 36}ms`;

    box.append(
      h("span", "arch-box-tag", node.tag),
      h("h4", "arch-box-title", node.title),
      h("p", "arch-box-desc", node.desc),
    );
    if (drillable) {
      (box as HTMLButtonElement).type = "button";
      box.append(h("span", "arch-box-count", `${node.children!.length} parts`, h("span", "arch-box-count-arrow", "→")));
      box.setAttribute("aria-label", `Drill into ${node.title} — ${node.children!.length} parts`);
      listen(box, "click", () => drillInto(node, box));
    } else {
      box.setAttribute("aria-label", `${node.title} — ${node.desc}`);
    }
    return box;
  };

  /** Renders the CURRENT level: breadcrumb, header and the child bento. */
  const renderLevel = (): void => {
    const { node, parent } = findNode(path);

    // the breadcrumb: root + every drilled segment (all clickable)
    crumbs.replaceChildren();
    const segments: { id: string; title: string }[] = [{ id: ARCH_ROOT.id, title: ARCH_ROOT.title }];
    let walker: ArchNode = ARCH_ROOT;
    for (const id of path) {
      const next = walker.children?.find((child) => child.id === id);
      if (!next) break;
      segments.push({ id: next.id, title: next.title });
      walker = next;
    }
    segments.forEach((segment, index) => {
      const current = index === segments.length - 1;
      const crumb = h("button", `arch-crumb${current ? " is-current" : ""}`, segment.title);
      crumb.type = "button";
      if (!current) {
        listen(crumb, "click", () => {
          path = path.slice(0, index);
          renderLevel();
        });
      }
      crumbs.append(crumb);
      if (index < segments.length - 1) crumbs.append(h("span", "arch-crumb-sep", "›"));
    });

    // the back button returns to the parent level
    backBtn.hidden = parent == null;
    if (parent) backBtn.textContent = `Back to ${parent.title}`;

    // the level header
    levelTitle.textContent = node.title;
    levelDesc.textContent = node.desc;
    root.dataset.tone = node.tone;

    // the children bento grid (staggered reveal)
    grid.replaceChildren();
    const children = node.children ?? [];
    children.forEach((child, index) => grid.append(buildBox(child, index)));
    if (children.length === 0) {
      grid.append(h("p", "arch-empty", "A leaf part — nothing nested inside. Use the breadcrumb or the back button."));
    }
  };

  // (re)bind the back button — one persistent listener reading the live path
  listen(backBtn, "click", () => {
    if (path.length === 0) return;
    path.pop();
    renderLevel();
  });

  /** Drills INTO a box: it zooms away, the sub-bento reveals inside. */
  const drillInto = (node: ArchNode, box: HTMLElement): void => {
    if (reducedMotion) {
      path.push(node.id);
      renderLevel();
      return;
    }
    box.classList.add("is-zooming");
    window.setTimeout(() => {
      path.push(node.id);
      renderLevel();
    }, 200);
  };

  renderLevel();
  return { el: root, dispose: () => cleanups.splice(0).forEach((fn) => fn()) };
}

/* ------------------------------------------------------------------ */
/* Page mount                                                          */
/* ------------------------------------------------------------------ */

/** One documentation page of the docs site (menu entry + lazy builder). */
interface DocsPageDef {
  /** Page id — also the URL-hash deep link (`#spec-02`). */
  readonly id: string;
  /** Label in the side pages menu. */
  readonly label: string;
  /** Which labeled menu group the entry sits in. */
  readonly group: "pages" | "rules";
  /** Builds the page content lazily on FIRST open (registers its dispose). */
  readonly build: () => { el: HTMLElement; dispose: (() => void) | null };
}

/**
 * Builds the Documentation page inside `host` and returns a dispose
 * function that removes all listeners and clears the host.
 */
export function mountDocsPage(host: HTMLElement): () => void {
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, listener: (event: Event) => void): void => {
    target.addEventListener(type, listener);
    cleanups.push(() => target.removeEventListener(type, listener));
  };

  const { el: header, dispose: disposeHeader } = buildSiteHeader("docs");
  const { el: footer } = buildSiteFooter();
  const main = h("main", "ash-main");
  const page = h("div", "ash-page", header, main, footer);

  /* ----- the docs site: side pages menu + one visible page ----- */

  /** The already-built page elements (a page builds lazily on first open). */
  const built = new Map<string, HTMLElement>();
  let activeId = "";

  /** Switches to a page (building it on first open) and syncs menu + hash. */
  const switchPage = (id: string, updateHash: boolean): void => {
    const def = pageDefs.find((entry) => entry.id === id);
    if (!def || id === activeId) return;

    let el = built.get(id);
    if (!el) {
      const made = def.build();
      el = made.el;
      built.set(id, el);
      if (made.dispose) cleanups.push(made.dispose);
    }
    body.replaceChildren(el);
    activeId = id;

    for (const btn of navButtons) {
      const on = btn.dataset.page === id;
      btn.classList.toggle("is-active", on);
      if (on) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    }

    // the newly opened page starts at the top of the docs viewport
    host.scrollTo({ top: 0 });

    // deep link: #docking-rules / #spec-02 … (overview clears the hash)
    if (updateHash) {
      try {
        history.replaceState(
          history.state,
          "",
          id === "overview" ? `${location.pathname}${location.search}` : `#${id}`
        );
      } catch {
        // Deep-linking is best-effort; the page already switched.
      }
    }
  };

  /* the side pages menu (aria-current marks the active button) */
  const navButtons: HTMLButtonElement[] = [];
  const groups: Record<"pages" | "rules", HTMLDivElement> = {
    pages: h("div", "docs-nav-group", h("span", "docs-nav-label", "Pages")),
    rules: h("div", "docs-nav-group", h("span", "docs-nav-label", "Rules & Specifications")),
  };
  const navList = h("nav", "", groups.pages, groups.rules);
  navList.setAttribute("aria-label", "Documentation pages");

  /* the content area — holds EXACTLY ONE page element at a time */
  const body = h("div", "docs-body");
  main.append(h("div", "ash-container docs-site", h("aside", "docs-nav", navList), body));

  /* ----- the page builders (each runs once, on the page's first open) ----- */

  /** One "what the documentation will hold" card that opens a real page. */
  const liveCard = (pageId: string, title: string, desc: string, chip: string): HTMLAnchorElement => {
    const card = h(
      "a",
      "ash-doc-page is-live",
      h("h3", "", title),
      h("p", "", desc),
      h("span", "ash-doc-live-chip", chip),
    );
    card.href = `#${pageId}`;
    listen(card, "click", (event) => {
      if (!(event instanceof MouseEvent) || event.defaultPrevented || !isPlainLeftClick(event)) return;
      event.preventDefault();
      switchPage(pageId, true);
    });
    return card;
  };

  /** Overview: the page header + the documentation-pages cards + downloads. */
  const buildOverviewPage = (): { el: HTMLElement; dispose: null } => {
    const pagesRow = h(
      "div",
      "ash-doc-pages",
      liveCard(
        "structure",
        "Structure",
        "The interactive project architecture chart — drill into any part, level by level.",
        "live — interactive chart",
      ),
      liveCard(
        "api",
        "Applications API & Scene Language",
        "The layered API stack as one headless framework library — and the CSS-like scene language that drives it (console, HTTP, CLI, library).",
        "live — API reference",
      ),
      liveCard(
        "docking-rules",
        "UI Docking Rules & Specs",
        "The docking system's binding rule catalog — the rules every contributor (human or agent) follows.",
        "live — rule catalog",
      ),
      ...SPEC_PAGES.map(
        (spec): HTMLAnchorElement =>
          liveCard(spec.id, spec.menuLabel, spec.purpose, `live — ${spec.id.replace("spec-", "SPEC-")}`),
      ),
      ...DOC_PAGES.map(
        (docPage): Child =>
          h(
            "div",
            "ash-doc-page",
            h("h3", "", docPage.title, h("span", "ash-soon-chip", "coming soon")),
            h("p", "", docPage.desc),
          ),
      ),
    );

    const docList = h("dl", "ash-docs");
    for (const doc of SPEC_PAGES) {
      docList.append(
        h(
          "div",
          "ash-doc",
          h("dt", "", icon(ICON_DOC), " ", doc.title, h("span", "ash-doc-path", doc.sourcePath)),
          h("dd", "", doc.purpose),
        )
      );
    }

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
          h("span", "ash-download-title", "Download the source archive"),
          h("span", "ash-download-meta", `${SOURCE_ARCHIVE.file} · ${SOURCE_ARCHIVE.meta}`),
        ),
      ),
      h(
        "span",
        "ash-download-note",
        "Clean source export — every specification document, the AGENT/ guides and the full " +
          "project source, without the regenerable machine output.",
      ),
    );
    downloadLink.href = SOURCE_ARCHIVE.href;
    downloadLink.setAttribute("download", SOURCE_ARCHIVE.file);
    downloadLink.setAttribute("target", "_blank");
    downloadLink.setAttribute("rel", "noopener");
    downloadLink.setAttribute("aria-label", `Download the project source archive (${SOURCE_ARCHIVE.meta})`);

    const el = h(
      "div",
      "docs-page",
      h(
        "div",
        "docs-page-head",
        h("span", "ash-kicker", "Documentation"),
        h("h1", "", "Documentation"),
        h(
          "p",
          "docs-page-lead",
          "The documentation is organized into pages you pick from the side menu (the chips row on " +
            "small screens). LIVE today: the interactive STRUCTURE chart, the APPLICATIONS API + scene " +
            "language reference, the binding UI docking rules and the four SPECIFICATION documents. The " +
            "getting-started guides and the component docs follow the roadmap.",
        ),
      ),
      buildSection({
        kicker: "Pages",
        heading: "What the documentation will hold",
        lead: "Seven pages are live today — the chart, the Applications API reference, the rule catalog and the four specification documents.",
        tone: "ci",
        content: [pagesRow],
      }),
      buildSection({
        kicker: "Available today",
        heading: "Specification documents",
        lead: "The architecture is fully specified across four documents — all included in the archive.",
        tone: "ce",
        content: [docList, downloadLink],
      }),
    );
    return { el, dispose: null };
  };

  /** Structure: the architecture explorer isolated in its own box. */
  const buildStructurePage = (): { el: HTMLElement; dispose: () => void } => {
    const explorer = buildArchitectureExplorer();
    const el = h(
      "div",
      "docs-page",
      buildSection({
        id: "structure",
        kicker: "Architecture",
        heading: "The project as one interactive chart",
        lead:
          "The root and its components as large bento boxes, isolated in their own box for a clear " +
          "visual cut — select one and its sub-components reveal inside it, level after level. Go back " +
          "up at any time.",
        tone: "ct",
        content: [h("div", "docs-island", explorer.el)],
      }),
    );
    return { el, dispose: explorer.dispose };
  };

  /** Rules: the binding UI docking system rules & specs catalog. */
  const buildRulesPage = (): { el: HTMLElement; dispose: () => void } => {
    const rules = buildDockingRulesCatalog();
    const el = h(
      "div",
      "docs-page",
      buildSection({
        id: "docking-rules",
        kicker: "UI Docking System",
        heading: "Rules & specifications — binding for every contributor",
        lead:
          "The docking system's contract as a numbered rule catalog: structure, interaction, presentation " +
          "and contribution rules — each with its rationale and where it is enforced in the source. " +
          "Agents contributing to this project MUST follow these rules; contributions that break any " +
          "of them are wrong regardless of how well they render.",
        tone: "ce",
        content: [rules.el],
      }),
    );
    return { el, dispose: rules.dispose };
  };

  /** One SPEC markdown page (fetched + rendered lazily on first open). */
  const buildSpecDocPage = (spec: SpecPageDef): { el: HTMLElement; dispose: () => void } => {
    const content = buildSpecPage(spec);
    const el = h(
      "div",
      "docs-page",
      buildSection({
        id: spec.id,
        kicker: "Rules & Specifications",
        heading: spec.title,
        lead: `${spec.purpose} Rendered from the markdown source (${spec.sourcePath} in the source archive).`,
        tone: "ce",
        content: [content.el],
      }),
    );
    return { el, dispose: content.dispose };
  };

  /* ----- the page definitions (menu order) ----- */

  const pageDefs: readonly DocsPageDef[] = [
    { id: "overview", label: "Overview", group: "pages", build: buildOverviewPage },
    { id: "structure", label: "Structure", group: "pages", build: buildStructurePage },
    { id: "api", label: "Applications API & Scene Language", group: "pages", build: buildApplicationsApiPage },
    { id: "docking-rules", label: "UI Docking Rules & Specs", group: "rules", build: buildRulesPage },
    ...SPEC_PAGES.map(
      (spec): DocsPageDef => ({
        id: spec.id,
        label: spec.menuLabel,
        group: "rules",
        build: () => buildSpecDocPage(spec),
      }),
    ),
  ];

  /* the menu buttons themselves */
  for (const def of pageDefs) {
    const btn = h("button", "docs-nav-btn", def.label);
    btn.type = "button";
    btn.dataset.page = def.id;
    listen(btn, "click", () => switchPage(def.id, true));
    navButtons.push(btn);
    groups[def.group].append(btn);
  }

  /* ----- deep links: read the hash on mount, follow hashchange ----- */

  listen(window, "hashchange", () => {
    const id = (location.hash || "").replace(/^#/, "");
    if (!id || id === activeId) return;
    switchPage(id, false); // unknown hashes are ignored (in-page anchors)
  });

  const initialHash = (location.hash || "").replace(/^#/, "");
  switchPage(pageDefs.some((def) => def.id === initialHash) ? initialHash : "overview", false);

  /* ----- mount + dispose ----- */

  host.append(page);

  return () => {
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    disposeHeader();
    host.replaceChildren();
  };
}
