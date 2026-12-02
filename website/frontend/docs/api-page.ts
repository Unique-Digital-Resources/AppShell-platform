/**
 * AppShell — website Documentation page: the Applications API page.
 * ==================================================================
 * The "Applications API & Scene Language" documentation page — the written
 * reference for the layered API stack:
 *
 *   app_engine API → domain-foundation APIs → domain-engine upper API
 *   (+ the scene language — the CSS-like harness script — and its
 *   consumers: the console, HTTP, the CLI, plain imports)
 *
 * Covers: the four API blocks and why they exist as explicit blocks, the
 * scene-language grammar + semantics reference, the consumer surfaces, and
 * the agent quickstart. Links to the live /api-console for trying it.
 * Structured DOM over the shared `.docs-md` typography (no markdown fetch).
 *
 * Architecture position: website/frontend/docs (website page content).
 * Spec: the page IS the reference for application/app-api, shared/scene-language,
 * shared/domain-foundation/src/api and shared/app-engine/src/api.ts.
 */

import { h } from "../shared/dom";

/** One pre-formatted code block. */
function codeBlock(...lines: string[]): HTMLPreElement {
  const pre = h("pre");
  pre.append(h("code", "", lines.join("\n")));
  return pre;
}

/** Builds the Applications API documentation page. */
export function buildApplicationsApiPage(): { el: HTMLElement; dispose: null } {
  const md = h("div", "docs-md");

  /* ---------- What this is ---------- */

  md.append(
    h("h2", "", "The Applications API — a headless framework library"),
    h(
      "p",
      "",
      "AppShell's core is assembled from three separable layers, each consumed through an explicit ",
      h("strong", "", "API block"),
      " — the general app engine, the reusable domain foundations, and each application's domain-engine tool API (the upper API the UI system connects through). Assembled without any UI they form ONE headless tool per application — usable as a framework ",
      h("strong", "", "library"),
      " by humans, AI agents, the CLI, the HTTP endpoint and the web console alike.",
    ),
    h(
      "p",
      "",
      "The live console for everything on this page is the ",
      (() => {
        const link = h("a", "", "API Console page");
        link.href = "/api-console";
        return link;
      })(),
      " — try the scene language against a real headless application right in the browser.",
    ),
  );

  /* ---------- The layering ---------- */

  md.append(
    h("h2", "", "The layering — four API blocks"),
    h("p", "", "Every block is self-describing (a manifest), typed, and consumable alone. The blocks between the layers are the connection contract:"),
  );

  const blocks: readonly { title: string; role: string; surface: string; file: string }[] = [
    {
      title: "1 · The general app engine — API",
      role: "The runtime every application builds its base on: the command bus, the event bus, history (undo/redo), schema-validated configuration, tasks. Consumed through createAppEngineApi(engine) — never through its internals. The API block also owns the FOUNDATION REGISTRY: foundations register on it and their change events are bridged onto the engine's event bus — that registration is the connection between layer 1 and layer 2.",
      surface: "createAppEngineApi(engine)",
      file: "shared/app-engine/src/api.ts",
    },
    {
      title: "2 · Reusable domain foundations — APIs",
      role: "Ready-to-use domain bases with high-level customization. Each foundation owns its authoritative state, applies raw pipeline operations (clone → mutate → normalize → validate → commit), keeps a snapshot undo stack, serializes/parses the persisted formats, publishes a change stream, and answers a manifest. Today: the board foundation (canvas-2d) and the node-graph foundation; the pattern extends to every environment.",
      surface: "createBoardFoundation() · createNodeGraphFoundation()",
      file: "shared/domain-foundation/src/api/",
    },
    {
      title: "3 · The app's domain engine — UPPER API (the actual tool)",
      role: "The application's actual tool: every operation as a documented method AND a registered engine command (palette/shortcut/logging integration), over a foundation. THE surface the UI system connects through — the UI never reaches past it. createHeadlessApp(kind) assembles layers 1–3 with no UI.",
      surface: "createVectorToolApi({ engineApi, foundation }) · createBuilderToolApi({ … }) · createHeadlessApp(\"vector\")",
      file: "application/app-api/",
    },
    {
      title: "4 · The scene language (harness) + the consumers",
      role: "A CSS-like, minimal-diff script language over any tool state (shared/scene-language — profile-agnostic), plus the four consumers: the web console (/api-console), the HTTP endpoint (/api/appshell), the CLI (bun run cli) and plain library imports.",
      surface: "scene.apply(script) · scene.print()",
      file: "shared/scene-language/",
    },
  ];

  for (const block of blocks) {
    md.append(
      h("h3", "", block.title),
      h("p", "", block.role),
      h("p", "", h("code", "", block.surface), ` — ${block.file}`),
    );
  }

  /* ---------- Why explicit API blocks ---------- */

  md.append(
    h("h2", "", "Why explicit API blocks?"),
    h(
      "p",
      "",
      "An API here is understood as a ",
      h("strong", "", "connection block between project parts"),
      ". When a project is colocated, single-language and undistributed, direct imports (or in-language bindings) are simpler and the blocks can be skipped. This project's goals are different — and the blocks buy exactly what they cost:",
    ),
    (() => {
      const ul = h("ul");
      const rows: readonly [string, string][] = [
        ["Reusability", "each layer is a self-describing library: the engine, each foundation and each tool API are consumable alone, from any harness."],
        ["Separation of concerns", "the UI system never reaches past the upper API; foundations never know the app; the engine never knows a foundation exists until it registers."],
        ["Multiple use cases from one stack", "building the base (engine + foundation), using the actual tool app as a lib (tool API), driving it as an AI agent harness (scene language + HTTP + CLI)."],
        ["Agent-friendliness", "every block answers a manifest — an agent (or a new developer) reads one document and knows every operation, property, type and default."],
      ];
      for (const [term, desc] of rows) {
        ul.append(h("li", "", h("strong", "", term), ` — ${desc}`));
      }
      return ul;
    })(),
    h(
      "p",
      "",
      "The trade-off is deliberate: the indirection is the architecture. Where a block is pure overhead (a colocated helper), the project still uses plain imports — the blocks exist between the ",
      h("em", "", "separable"),
      " parts.",
    ),
  );

  /* ---------- The scene language ---------- */

  md.append(
    h("h2", "", "The scene language — the AI/human harness script"),
    h(
      "p",
      "",
      "A high-level, highly human-readable script format for creating, editing and removing scene elements — designed exactly like CSS: ",
      h("strong", "", "declare only what you need"),
      ". Defaults and unchanged values are never written; a script only touches the elements it names.",
    ),
    h("h3", "", "Grammar"),
    codeBlock(
      `scene "optional-name" {`,
      ``,
      `  /* an element rule — kind + name + only the properties you touch */`,
      `  shape hero {`,
      `    type: rect;        /* enum: circle | rect | triangle */`,
      `    at: 320 240;       /* vector: center x y */`,
      `    size: 220 140;`,
      `    fill: #66AAFF;     /* hex color */`,
      `    rotation: 15;`,
      `  }`,
      ``,
      `  /* a singleton — selector is the kind alone */`,
      `  board {`,
      `    grid-mode: lines; /* only what changes */`,
      `  }`,
      ``,
      `  /* a prop-identified element (links) — identity from from/to */`,
      `  link {`,
      `    from: main-dock.dock;      /* 'nodeId.socketId' */`,
      `    to: app-tabs.child-1;`,
      `  }`,
      ``,
      `  /* removals */`,
      `  remove shape marker;`,
      `  remove link { from: flow-css.css; to: main-dock.css-layout; };`,
      `}`,
    ),
    h("h3", "", "Values"),
  );

  const valueTable = h("table");
  const thead = h("tr", "", h("th", "", "Value"), h("th", "", "Syntax"), h("th", "", "Examples"));
  const tbodyRows: readonly [string, string, string][] = [
    ["number", "integer / decimal (sign + exponent ok)", "15 · -8 · 1.5"],
    ["vector", "space-separated numbers (arity per property)", "at: 320 240 · size: 220 140"],
    ["color", "#hex (case-insensitive)", "fill: #66AAFF"],
    ["enum", "one word from the property's choice list", "type: rect · grid-mode: lines"],
    ["bool", "true/false (on/off also accepted)", "snap-grid: true"],
    ["string", "a bare word or a quoted string", "title: \"Board Dock\""],
  ];
  const valueTbody = h("tbody");
  for (const [a, b, c] of tbodyRows) {
    valueTbody.append(h("tr", "", h("td", "", a), h("td", "", b), h("td", "", h("code", "", c))));
  }
  valueTable.append(h("thead", "", thead), valueTbody);
  md.append(valueTable);

  md.append(
    h("h3", "", "Identity"),
    (() => {
      const ul = h("ul");
      const rows: readonly [string, string][] = [
        ["named kinds (shape, node)", "the selector's name IS the element id — shape hero { … }"],
        ["singletons (board, graph)", "exactly one element exists; the selector is the kind alone"],
        ["prop-identified kinds (link)", "identity comes from declared identity properties (from/to); selectors are anonymous"],
      ];
      for (const [term, desc] of rows) {
        ul.append(h("li", "", h("strong", "", term), ` — ${desc}`));
      }
      return ul;
    })(),
    h("h3", "", "Semantics (CSS-like, by design)"),
    (() => {
      const ul = h("ul");
      const rows: readonly string[] = [
        "A rule on an EXISTING element edits ONLY the declared properties — everything else is untouched.",
        "A rule on a MISSING element CREATES it; declared properties apply, the profile's defaults fill the rest (creating requires the kind's required properties — e.g. shape type, node type).",
        "remove deletes the element it resolves; an absent target reports 'missing' — not an error.",
        "Elements a script never mentions are never touched.",
        "Parse errors fail CLOSED — nothing applies. Semantic errors (unknown kind/property, bad value) skip only their own statement; the rest of the script still applies.",
        "Printing emits ONLY non-default values (identity always included; a fully-default singleton is omitted) — the printed script applied to a fresh default scene reproduces the non-default state.",
        "The per-statement report names every outcome: created / updated / removed / unchanged / missing / error, with the changed property list and source positions.",
      ];
      for (const row of rows) {
        ul.append(h("li", "", row));
      }
      return ul;
    })(),
    h("h3", "", "The profiles"),
    h(
      "p",
      "",
      "The language is profile-agnostic — an application provides a ",
      h("code", "", "SceneStore"),
      " (element kinds + property tables + a change applier) and gets the identical grammar and diff semantics. Two profiles exist today: the ",
      h("strong", "", "vector"),
      " profile (the board singleton + named shapes) and the ",
      h("strong", "", "builder"),
      " profile (the graph singleton + builder-kind nodes — payload keys are plain properties — + links). The full property tables with types and defaults: ",
      (() => {
        const link = h("a", "", "GET /api/appshell");
        link.href = "/api/appshell";
        link.target = "_blank";
        link.rel = "noopener";
        return link;
      })(),
      " or ",
      h("code", "", "bun run cli -- kinds vector"),
      ".",
    ),
  );

  /* ---------- Consumers ---------- */

  md.append(
    h("h2", "", "The consumers"),
    h("h3", "", "The console (browser)"),
    h(
      "p",
      "",
      (() => {
        const link = h("a", "", "/api-console");
        link.href = "/api-console";
        return link;
      })(),
      " — one live headless application per app, driven by scripts; successive applies act on the same session state.",
    ),
    h("h3", "", "The HTTP endpoint (AI agents)"),
    codeBlock(
      `GET  /api/appshell`,
      `     → the capability manifest: layering, grammar, apps, kinds,`,
      `       property tables (types + defaults + choices), examples, usage.`,
      ``,
      `POST /api/appshell`,
      `     body: { "app": "vector", "scene": "…", "base": "…?" }`,
      `     → { ok, applied, statements, scene, state, logs }`,
      ``,
      `# session pattern — feed the response's state back as base:`,
      `1. POST { app: "vector", scene: "scene { shape hero { type: rect; at: 320 240; } }" }`,
      `2. POST { app: "vector", scene: "scene { shape hero { fill: #223344; } }",`,
      `            base:  "<the state from step 1>" }`,
    ),
    h("h3", "", "The CLI"),
    codeBlock(
      `bun run cli -- apps`,
      `bun run cli -- kinds vector`,
      `bun run cli -- apply vector docs/examples/vector-compose.scene`,
      `bun run cli -- state vector > board.txt`,
      `bun run cli -- apply vector --base board.txt docs/examples/vector-edit.scene`,
    ),
    h("h3", "", "The library import"),
    codeBlock(
      `import { createHeadlessApp } from "application/app-api/headless";`,
      ``,
      `const app = createHeadlessApp("vector");`,
      `app.scene.apply('scene { shape hero { type: rect; at: 320 240; } }');`,
      `app.tool.addShape({ id: "dot", type: "circle", at: [90, 90] });`,
      `app.engineApi.commands.execute("vector.add-shape", { data: { id: "x" } });`,
      `console.log(app.scene.print());   // only the non-default values`,
    ),
  );

  /* ---------- Agent quickstart ---------- */

  md.append(
    h("h2", "", "Agent quickstart"),
    (() => {
      const ol = h("ol");
      const steps: readonly string[] = [
        "GET /api/appshell — read the manifest: the layering, the grammar, the apps, the element kinds with their property tables (types, defaults, choices).",
        "Pick an app (vector or builder) and write a scene script — or start from apps[].examples.",
        "POST it as { app, scene } — read the response: per-statement results, the minimal scene, the state, the logs.",
        "Iterate: POST the next script with base = the previous response's state. Only the elements you name change; defaults never need writing.",
      ];
      for (const step of steps) {
        ol.append(h("li", "", step));
      }
      return ol;
    })(),
  );

  const el = h(
    "div",
    "docs-page",
    h(
      "div",
      "docs-page-head",
      h("span", "ash-kicker", "Applications API"),
      h("h1", "", "Applications API & Scene Language"),
      h(
        "p",
        "docs-page-lead",
        "The layered API stack — app engine, domain foundations, the apps' tool APIs — as one headless framework library, plus the CSS-like scene language that drives it. The binding reference for humans and AI agents.",
      ),
    ),
    h("div", "docs-island", md),
  );

  return { el, dispose: null };
}
