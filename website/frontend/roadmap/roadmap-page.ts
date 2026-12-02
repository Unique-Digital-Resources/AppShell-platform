/**
 * AppShell — website Roadmap page (route `/roadmap`).
 *
 * Where the project is heading: a status summary (pre-alpha demo today) and
 * a four-phase timeline — Now (pre-alpha demo), Next (alpha), Then
 * (pre-beta — the Rust migration of the core and the SDL agent document
 * language) and Future (the vision) — where every item carries
 * PROJECT-PART TAG BADGES (App
 * Engine, Domain Foundation, Domain Engines, Reusable UI, API / MCP, AI
 * Agents, Platforms, Website) so it is always visible which part of the
 * architecture each step belongs to.
 *
 * Vanilla DOM assembly over the shared site chrome; returns a dispose
 * function. Imports only website-shared modules.
 *
 * Architecture position: website/frontend/roadmap (website page).
 * Spec: docs/02-formal-architecture-specification.md §26 (Deployment
 * Profiles — website frontend).
 */

import { h, type Child } from "../shared/dom";
import { buildSiteHeader, buildSiteFooter, buildSection } from "../shared/site-chrome";
import "./roadmap.css";

/* ------------------------------------------------------------------ */
/* Static content                                                      */
/* ------------------------------------------------------------------ */

/** The project-part tag keys (badge color rotates over these). */
type PartTag =
  | "engine"
  | "foundation"
  | "engines"
  | "ui"
  | "api"
  | "agents"
  | "platform"
  | "website";

const PART_LABELS: Readonly<Record<PartTag, string>> = {
  engine: "App Engine",
  foundation: "Domain Foundation",
  engines: "Domain Engines",
  ui: "Reusable UI",
  api: "API / MCP",
  agents: "AI Agents",
  platform: "Platforms",
  website: "Website",
};

/** One roadmap item: title + description + the parts it touches. */
interface RoadmapItem {
  readonly title: string;
  readonly desc: string;
  readonly tags: readonly PartTag[];
}

/** One roadmap phase. */
interface RoadmapPhase {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly blurb: string;
  readonly items: readonly RoadmapItem[];
}

/** The roadmap. Honest about what exists (pre-alpha demo) and what is planned. */
const PHASES: readonly RoadmapPhase[] = [
  {
    id: "now",
    label: "Now",
    status: "pre-alpha demo",
    blurb:
      "What the project establishes today — a working skeleton of every architectural part, " +
      "demonstrated end to end by two real applications.",
    items: [
      {
        title: "App engine core",
        desc: "Lifecycle, commands, tasks, history & undo/redo transactions, events, configuration and persistence — the generic runtime every app mounts on.",
        tags: ["engine"],
      },
      {
        title: "Reusable domain foundations",
        desc: "Headless environment models and operations: Canvas2D board, animation timeline, layer tree, node graph, table, text editor, docking and the color system.",
        tags: ["foundation"],
      },
      {
        title: "Two demo applications",
        desc: "The Graphics Editor (board, tracks, layers, node graph, 3D, color system) and Team Tasks (kanban, gantt, calendar, world map, spreadsheets) — each a domain-specific engine over the same core.",
        tags: ["engines"],
      },
      {
        title: "Vanilla reusable UI kit",
        desc: "The docking shell, settings panel, command palette and every component instrument — themeable, framework-free and previewable in the components gallery.",
        tags: ["ui"],
      },
      {
        title: "Theme system",
        desc: "Four built-in themes across 32 design tokens, dark/light modes, per-theme customizations and live editing — on the website theme editor and inside every app.",
        tags: ["ui", "website"],
      },
      {
        title: "This website",
        desc: "The redesigned multi-page site: app directory, theme editor, components gallery and this roadmap.",
        tags: ["website"],
      },
    ],
  },
  {
    id: "next",
    label: "Next",
    status: "alpha",
    blurb:
      "The steps that turn the demo skeleton into a real platform — plugins, more environments, the headless interface and the first platform adapters.",
    items: [
      {
        title: "Plugin engine & plugin API",
        desc: "Third-party extensions composing into multiple architectural layers without coupling them — the extensibility property made concrete.",
        tags: ["engine"],
      },
      {
        title: "More domain environments",
        desc: "Growing the foundation library: charts, text layout, geometry, more editors — every one headless, validated and reusable.",
        tags: ["foundation"],
      },
      {
        title: "Headless API & MCP server",
        desc: "Every application reachable without a GUI: a programmatic API surface plus a Model Context Protocol server exposing apps, commands and documents.",
        tags: ["api"],
      },
      {
        title: "Application templates",
        desc: "Scaffolding new applications from the registry — pick foundations, get the shell, commands and theme for free.",
        tags: ["engine", "engines"],
      },
      {
        title: "Desktop & mobile platform adapters",
        desc: "The platform-independence property delivered: storage, identity and assets behind platform capabilities for desktop and mobile delivery.",
        tags: ["platform"],
      },
      {
        title: "Theme import/export & presets",
        desc: "Sharing custom themes as files, community presets, and per-app theme overlays.",
        tags: ["ui"],
      },
    ],
  },
  {
    id: "prebeta",
    label: "Then",
    status: "pre-beta",
    blurb:
      "Between alpha and beta the core hardens: the engine and foundations migrate to Rust " +
      "while the front-end stays exactly as it is, and applications learn to describe " +
      "themselves as documents agents can write.",
    items: [
      {
        title: "Core migration to Rust",
        desc: "The app engine, the reusable domain foundations, the domain engines and these same parts inside the applications migrate to the Rust language — safety, performance and a native core — while the front-end/UI remains exactly as it is.",
        tags: ["engine", "foundation", "engines"],
      },
      {
        title: "SDL — the agent document language",
        desc: "A high-level, non-compiled document language (SDL) agents are able to use — writing applications as documents and rendering in-chat interactive visuals — making app building easier for people and agents alike.",
        tags: ["agents", "api", "engine"],
      },
      {
        title: "Dependency graph connection system",
        desc: "A typed connection system inside the app engine — what object changes what, how, and the related values and ranges — with execution classes per edge: immediate for fast light tasks, deferred for slow heavy tasks, and background for long jobs. Apps become declarable dependency documents, so agents can generate apps and in-chat interactive artifacts from them.",
        tags: ["engine"],
      },
    ],
  },
  {
    id: "future",
    label: "Future",
    status: "the vision",
    blurb:
      "Why the project exists: applications that people build with — and AI agents can use, build with, and even embed as interactive visuals.",
    items: [
      {
        title: "Agents use apps made with AppShell",
        desc: "AI agents operating full applications through the headless API and MCP — editing boards, driving timelines, managing tasks, reading and writing real documents.",
        tags: ["agents", "api"],
      },
      {
        title: "Agents build new projects on the core",
        desc: "The architecture, contracts and specs are agent-shaped on purpose: agents composing new domain engines and applications out of the reusable foundations.",
        tags: ["agents", "engine", "foundation"],
      },
      {
        title: "In-chat interactive visuals",
        desc: "AppShell applications embedded as live, interactive artifacts inside chat — an app as an answer, manipulable right where the conversation happens.",
        tags: ["agents", "website"],
      },
      {
        title: "Cross-platform everywhere",
        desc: "One application core delivered through web, desktop, mobile and offline — only the delivery surface changes.",
        tags: ["platform"],
      },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Page mount                                                          */
/* ------------------------------------------------------------------ */

/** Builds a part-tag badge. */
function partBadge(tag: PartTag): HTMLElement {
  const badge = h("span", `ash-rm-tag ash-rm-tag--${tag}`, PART_LABELS[tag]);
  return badge;
}

/**
 * Builds the Roadmap page inside `host` and returns a dispose function that
 * removes all listeners and clears the host.
 */
export function mountRoadmapPage(host: HTMLElement): () => void {
  const { el: header, dispose: disposeHeader } = buildSiteHeader("roadmap");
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
        h("span", "ash-kicker", "Roadmap"),
        h("h1", "", "Where AppShell is heading"),
        h(
          "p",
          "ash-page-lead",
          "The project is at an early stage — a PRE-ALPHA DEMO establishing every part of the " +
            "architecture. Below is what exists today, what comes next, and the vision the " +
            "architecture was designed for. Every item is tagged with the project part it " +
            "belongs to."
        )
      )
    )
  );

  /* ----- the tag legend ----- */

  const legend = h(
    "div",
    "ash-rm-legend",
    ...((Object.keys(PART_LABELS) as PartTag[]).map((tag) => partBadge(tag)) as Child[])
  );

  main.append(
    buildSection({
      kicker: "Status",
      heading: "Early stages, by design",
      lead: "Pre-alpha means: the skeleton is real and works end to end, but every part is still being established. The parts of the project:",
      tone: "ci",
      content: [legend],
    })
  );

  /* ----- the phase timeline ----- */

  const timeline = h("div", "ash-rm-timeline");

  for (const phase of PHASES) {
    const items = h(
      "div",
      "ash-rm-items",
      ...phase.items.map((item) =>
        h(
          "article",
          "ash-rm-item",
          h("h3", "", item.title),
          h("p", "", item.desc),
          h("div", "ash-rm-item-tags", ...item.tags.map(partBadge))
        )
      )
    );

    const side = h(
      "div",
      "ash-rm-phase-side",
      h("span", "ash-rm-phase-label", phase.label),
      h("span", `ash-rm-phase-status ash-rm-phase-status--${phase.id}`, phase.status)
    );

    const phaseBlock = h(
      "section",
      `ash-rm-phase ash-rm-phase--${phase.id}`,
      side,
      h("div", "ash-rm-phase-main", h("p", "ash-rm-blurb", phase.blurb), items)
    );
    timeline.append(phaseBlock);
  }

  main.append(
    buildSection({
      id: "timeline",
      kicker: "Phases",
      heading: "Now → Next → Future",
      lead: null,
      tone: "ct",
      content: [timeline],
    })
  );

  /* ----- mount + dispose ----- */

  host.append(page);

  return () => {
    disposeHeader();
    host.replaceChildren();
  };
}
