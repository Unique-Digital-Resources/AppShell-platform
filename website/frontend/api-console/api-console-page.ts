/**
 * AppShell — website API Console page (route `/api-console`)
 * ===========================================================
 * The human (and agent-developer) face of the Applications API stack: an
 * interactive console over the HEADLESS applications assembled by
 * `createHeadlessApp` (app_engine API → domain-foundation APIs → the app's
 * tool upper API + the scene language):
 *
 *   - the layering band: what each API block IS and where it lives;
 *   - the console: pick an app (Vector Studio board / Application Builder
 *     graph), load an example scene script or write your own, APPLY it and
 *     watch the per-statement report, the minimal printed scene, and the
 *     live canvas preview follow — successive applies act on the SAME
 *     session state (a browser-side headless application instance);
 *   - the harnesses band: the same stack over HTTP (`/api/appshell`), the
 *     CLI (`bun run cli`) and as a plain library import.
 *
 * The page is vanilla DOM assembly over the shared site chrome; the backend
 * (`ApiConsoleApi`) is injected by targets/web/bootstrap.ts — this module
 * imports nothing outside website/shared (dependency direction).
 *
 * Architecture position: website/frontend/api-console (website page).
 * Spec: the Applications API page on the website's Documentation page.
 */

import { h, type Child } from "../shared/dom";
import { buildSection, buildSiteFooter, buildSiteHeader } from "../shared/site-chrome";
import "./api-console.css";

/* ------------------------------------------------------------------ */
/* The injected backend contract                                        */
/* ------------------------------------------------------------------ */

/** One statement outcome row (the report list's data). */
export interface ApiConsoleStatement {
  readonly kind: string;
  readonly name: string | null;
  readonly result: "created" | "updated" | "removed" | "unchanged" | "missing" | "error";
  readonly props?: readonly string[];
  readonly label?: string;
  readonly error?: string;
}

/** The board preview payload (Vector Studio). */
export interface ApiConsoleBoardPreview {
  readonly kind: "board";
  readonly shapes: readonly {
    id: string;
    type: "circle" | "rect" | "triangle";
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    color: string;
  }[];
  readonly gridMode: string;
  readonly gridSize: number;
}

/** The graph preview payload (Application Builder). */
export interface ApiConsoleGraphPreview {
  readonly kind: "graph";
  readonly nodes: readonly { id: string; title: string; x: number; y: number; inputs: readonly string[]; outputs: readonly string[] }[];
  readonly links: readonly { from: string; to: string }[];
}

export type ApiConsolePreview = ApiConsoleBoardPreview | ApiConsoleGraphPreview;

/** One apply round's result. */
export interface ApiConsoleApplyResult {
  readonly ok: boolean;
  readonly applied: number;
  readonly statements: readonly ApiConsoleStatement[];
  readonly parseError: { message: string; line: number; column: number } | null;
  readonly scene: string;
  readonly state: string;
  readonly preview: ApiConsolePreview;
}

/** The element-kind reference (manifest extract). */
export interface ApiConsoleKindInfo {
  readonly kind: string;
  readonly description: string;
  readonly identity: string;
  readonly identityProps?: readonly string[];
  readonly props: readonly {
    name: string;
    type: string;
    default?: string;
    values?: readonly string[];
    required?: boolean;
    description?: string;
  }[];
}

/** The per-app manifest extract the console renders. */
export interface ApiConsoleManifest {
  readonly label: string;
  readonly description: string;
  readonly layers: readonly { layer: string; role: string; surface: string }[];
  readonly kinds: readonly ApiConsoleKindInfo[];
  readonly toolMethods: readonly { name: string; description: string; input: string; returns: string }[];
  readonly examples: readonly { id: string; title: string; description: string; script: string }[];
}

/** The backend contract targets/web provides (a live headless app session). */
export interface ApiConsoleApi {
  apps(): readonly { id: string; label: string; description: string }[];
  manifest(appId: string): ApiConsoleManifest;
  apply(appId: string, scene: string): ApiConsoleApplyResult;
  /** The current session state without applying anything. */
  snapshot(appId: string): { scene: string; preview: ApiConsolePreview; state: string };
  reset(appId: string): void;
}

/* ------------------------------------------------------------------ */
/* Page assembly                                                        */
/* ------------------------------------------------------------------ */

/** Mounts the API Console page; returns the dispose function. */
export function mountApiConsolePage(host: HTMLElement, api: ApiConsoleApi): () => void {
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, listener: (event: Event) => void): void => {
    target.addEventListener(type, listener);
    cleanups.push(() => target.removeEventListener(type, listener));
  };

  const apps = api.apps();
  let activeApp = apps[0]?.id ?? "vector";
  let activeManifest = api.manifest(activeApp);

  const { el: header, dispose: disposeHeader } = buildSiteHeader("api-console");
  const { el: footer } = buildSiteFooter();
  const main = h("main", "ash-main");
  const page = h("div", "ash-page", header, main, footer);

  /* ----- the layering band ----- */

  const LAYERS: readonly { layer: string; role: string; surface: string; file: string }[] = [
    {
      layer: "General app engine — API",
      role: "The runtime every application builds its base on: commands, events, history, configuration, tasks. Consumed through `createAppEngineApi(engine)` — never its internals.",
      surface: "createAppEngineApi(engine)",
      file: "shared/app-engine/src/api.ts",
    },
    {
      layer: "Reusable domain foundations — APIs",
      role: "Ready-to-use domain bases with high-level customization: the board foundation (canvas-2d) and the node-graph foundation, each owning its state, operations, serialization, undo/redo and manifest. They register on the engine API — that registration is the connection block.",
      surface: "createBoardFoundation() · createNodeGraphFoundation()",
      file: "shared/domain-foundation/src/api/",
    },
    {
      layer: "App domain engine — UPPER API",
      role: "The actual tool to use: the vector studio's and the application builder's tool APIs over the foundations. THE surface the UI system (and every harness) connects through — the UI never reaches past it.",
      surface: "createVectorToolApi({ engineApi, foundation }) · createBuilderToolApi({ … })",
      file: "application/app-api/tool-api.ts",
    },
    {
      layer: "Scene language + consumers",
      role: "The CSS-like, minimal-diff harness script over the tool state — plus the consumers: this console, the HTTP endpoint, the CLI, plain library imports.",
      surface: "scene.apply(script) · scene.print()",
      file: "shared/scene-language/ · cli/appshell.ts · /api/appshell",
    },
  ];

  const layerCards = LAYERS.map((entry, index) =>
    h(
      "div",
      `ac-layer ac-layer--${index}`,
      h("span", "ac-layer-index", String(index + 1)),
      h("div", "ac-layer-body", h("h3", "", entry.layer), h("p", "", entry.role)),
      h("div", "ac-layer-code", h("code", "", entry.surface), h("span", "ac-layer-file", entry.file)),
    ),
  );

  /* ----- the console band ----- */

  /* app tabs */
  const appTabs = h("div", "ac-apps");
  const tabButtons: HTMLButtonElement[] = [];
  for (const app of apps) {
    const tab = h("button", "ac-app-tab", h("span", "", app.label));
    tab.type = "button";
    tab.dataset.app = app.id;
    listen(tab, "click", () => switchApp(app.id));
    tabButtons.push(tab);
    appTabs.append(tab);
  }

  /* the script editor + examples + actions */
  const editor = document.createElement("textarea");
  editor.className = "ac-script";
  editor.spellcheck = false;
  editor.setAttribute("aria-label", "Scene script editor");
  editor.rows = 18;

  const examplesRow = h("div", "ac-examples");
  const examplesLabel = h("span", "ac-examples-label", "Examples:");
  const examplesChips = h("div", "ac-example-chips");
  examplesRow.append(examplesLabel, examplesChips);

  const applyBtn = h("button", "ac-btn ac-btn--primary", "Apply script");
  applyBtn.type = "button";
  const printBtn = h("button", "ac-btn", "Print current scene");
  printBtn.type = "button";
  const resetBtn = h("button", "ac-btn ac-btn--ghost", "Reset session");
  resetBtn.type = "button";
  const actions = h("div", "ac-actions", applyBtn, printBtn, resetBtn);

  const editorPane = h("div", "ac-editor-pane", appTabs, examplesRow, editor, actions);

  /* the result panes */
  const reportList = h("ul", "ac-report");
  const parseErrorBox = h("div", "ac-parse-error", "—");
  parseErrorBox.hidden = true;
  const scenePre = document.createElement("pre");
  scenePre.className = "ac-scene-pre";
  scenePre.textContent = "";
  const sceneHead = h("div", "ac-pane-head", h("span", "", "Current scene"), h("span", "ac-pane-note", "only non-default values"));
  const scenePane = h("div", "ac-pane", sceneHead, scenePre);

  const previewCanvas = document.createElement("canvas");
  previewCanvas.className = "ac-preview-canvas";
  previewCanvas.setAttribute("aria-label", "Scene preview");
  const previewHead = h("div", "ac-pane-head", h("span", "", "Live preview"), h("span", "ac-pane-note", "rendered from the headless state"));
  const previewPane = h("div", "ac-pane ac-pane--canvas", previewHead, previewCanvas);

  const kindsReference = h("div", "ac-kinds");
  const kindsHead = h("div", "ac-pane-head", h("span", "", "Element kinds"), h("span", "ac-pane-note", "the property tables"));
  const kindsPane = h("div", "ac-pane", kindsHead, kindsReference);

  const toolMethods = h("ul", "ac-tool-methods");
  const toolHead = h("div", "ac-pane-head", h("span", "", "Tool API (upper layer)"), h("span", "ac-pane-note", "the actual tool"));
  const toolPane = h("div", "ac-pane", toolHead, toolMethods);

  const resultPane = h(
    "div",
    "ac-result-pane",
    h("div", "ac-pane", h("div", "ac-pane-head", h("span", "", "Report"), h("span", "ac-pane-note", "one row per statement")), parseErrorBox, reportList),
    scenePane,
    previewPane,
    toolPane,
    kindsPane,
  );

  const consoleGrid = h("div", "ac-console", editorPane, resultPane);

  /* ----- the harnesses band ----- */

  const endpointUrl = `${location.origin}/api/appshell`;

  const httpCard = h(
    "div",
    "ac-harness ac-harness--http",
    h("h3", "", "HTTP — for AI agents"),
    h(
      "p",
      "",
      "A stateless, self-describing endpoint. GET reads the capability manifest (layering, grammar, kinds, defaults, examples); POST applies a scene script and returns the report, the minimal scene, the serialized state and the log lines. Chain requests by feeding ",
      h("code", "", "state"),
      " back as ",
      h("code", "", "base"),
      ".",
    ),
    h("div", "ac-code-block", h("code", "", `GET ${endpointUrl}`)),
    h(
      "div",
      "ac-code-block",
      h(
        "code",
        "",
        `POST ${endpointUrl}\n` +
          `content-type: application/json\n\n` +
          `{ "app": "vector",\n` +
          `  "scene": "scene { shape hero { type: rect; at: 320 240; fill: #66AAFF; } }" }`,
      ),
    ),
  );

  const cliCard = h(
    "div",
    "ac-harness ac-harness--cli",
    h("h3", "", "CLI — the layer on top"),
    h("p", "", "The same headless stack from the shell. Sessions continue across runs by feeding the printed state back through --base:"),
    h(
      "div",
      "ac-code-block",
      h(
        "code",
        "",
        `bun run cli -- apps\n` +
          `bun run cli -- kinds vector\n` +
          `bun run cli -- apply vector docs/examples/vector-compose.scene\n` +
          `bun run cli -- state vector > board.txt\n` +
          `bun run cli -- apply vector --base board.txt vector-edit.scene`,
      ),
    ),
  );

  const libCard = h(
    "div",
    "ac-harness ac-harness--lib",
    h("h3", "", "Library — the framework import"),
    h("p", "", "The whole stack is a plain import — this console page itself runs on exactly this object:"),
    h(
      "div",
      "ac-code-block",
      h(
        "code",
        "",
        `import { createHeadlessApp } from "application/app-api/headless";\n\n` +
          `const app = createHeadlessApp("vector");\n` +
          `app.scene.apply('scene { shape hero { type: rect; at: 320 240; } }');\n` +
          `app.tool.addShape({ id: "dot", type: "circle", at: [90, 90] });\n` +
          `app.scene.print();   // only the non-default values`,
      ),
    ),
  );

  const harnessGrid = h("div", "ac-harnesses", httpCard, cliCard, libCard);

  /* ----- assemble the page ----- */

  main.append(
    h(
      "div",
      "ac-page-head",
      h("span", "ash-kicker", "Applications API"),
      h("h1", "", "The headless stack, in your hands"),
      h(
        "p",
        "ac-lead",
        "An API block between every layer: the general app engine, the reusable domain foundations and the apps' domain-engine tool APIs — assembled headless, usable as a framework library by humans, AI agents, the CLI and the UI. Drive it below with the CSS-like scene language: declare only what changes, defaults fill the rest.",
      ),
    ),
    buildSection({
      id: "stack",
      kicker: "The layering",
      heading: "Four API blocks, one connection contract",
      lead: "Each block is consumable alone and self-describing — the separation is what makes the stack usable as a library and harness-friendly.",
      tone: "ci",
      content: [h("div", "ac-layers", ...layerCards)],
    }),
    buildSection({
      id: "console",
      kicker: "Console",
      heading: "Write a scene script, apply it, watch the diff",
      lead: "Successive applies act on the same session state (a browser-side headless application). Only modified values are ever declared; the printed scene omits every default.",
      tone: "ct",
      content: [consoleGrid],
    }),
    buildSection({
      id: "harnesses",
      kicker: "Harnesses",
      heading: "The same stack, three more ways",
      lead: "The console is one consumer. The HTTP endpoint, the CLI and a plain import all connect through the same upper API.",
      tone: "ce",
      content: [harnessGrid],
    }),
  );

  /* ----- console behaviors ----- */

  /** Switches the active app; refreshes examples, reference and state. */
  function switchApp(appId: string): void {
    if (appId === activeApp) return;
    activeApp = appId;
    activeManifest = api.manifest(appId);
    for (const button of tabButtons) {
      const on = button.dataset.app === appId;
      button.classList.toggle("is-active", on);
      button.setAttribute("aria-pressed", on ? "true" : "false");
    }
    loadExamples();
    const snapshot = api.snapshot(activeApp);
    renderSnapshot(snapshot);
    reportList.replaceChildren();
    editor.value = activeManifest.examples[0]?.script ?? "";
  }

  /** (Re)builds the examples chips + kinds/tool reference for the app. */
  function loadExamples(): void {
    examplesChips.replaceChildren();
    for (const example of activeManifest.examples) {
      const chip = h("button", "ac-example-chip", example.title);
      chip.type = "button";
      chip.title = example.description;
      listen(chip, "click", () => {
        editor.value = example.script;
        editor.focus();
      });
      examplesChips.append(chip);
    }
    renderKindsReference();
    renderToolMethods();
  }

  /** Renders the kinds property table as collapsible sections. */
  function renderKindsReference(): void {
    kindsReference.replaceChildren();
    for (const kind of activeManifest.kinds) {
      const propRows = kind.props.map((prop) => {
        const meta: string[] = [`type ${prop.type}`];
        if (prop.values) meta.push(`one of ${prop.values.join(" | ")}`);
        if (prop.default) meta.push(`default ${prop.default}`);
        if (prop.required) meta.push("REQUIRED on create");
        return h(
          "li",
          "ac-prop",
          h("code", "ac-prop-name", prop.name),
          h("span", "ac-prop-meta", meta.join(" · ")),
          prop.description ? h("span", "ac-prop-desc", prop.description) : null,
        );
      });
      const details = h(
        "details",
        "ac-kind",
        h(
          "summary",
          "",
          h("code", "", kind.kind),
          h("span", "ac-kind-identity", `identity: ${kind.identity}${kind.identityProps ? ` (${kind.identityProps.join(", ")})` : ""}`),
        ),
        h("p", "ac-kind-desc", kind.description),
        h("ul", "ac-props", ...propRows),
      );
      kindsReference.append(details);
    }
  }

  /** Renders the tool methods list (the upper API's manifest table). */
  function renderToolMethods(): void {
    toolMethods.replaceChildren(
      ...activeManifest.toolMethods.map((method) =>
        h(
          "li",
          "ac-tool-method",
          h("code", "ac-tool-name", method.name),
          h("span", "ac-tool-input", `${method.input} → ${method.returns}`),
          h("span", "ac-tool-desc", method.description),
        ),
      ),
    );
  }

  /** Renders a statement list into the report pane. */
  function renderReport(result: ApiConsoleApplyResult): void {
    if (result.parseError) {
      parseErrorBox.hidden = false;
      parseErrorBox.replaceChildren(
        h("strong", "", `Parse error (line ${result.parseError.line}:${result.parseError.column})`),
        h("span", "", ` — ${result.parseError.message}. Nothing applied.`),
      );
    } else {
      parseErrorBox.hidden = true;
    }
    reportList.replaceChildren(
      ...result.statements.map((statement) => {
        const where = statement.name ? `${statement.kind} ${statement.name}` : statement.kind;
        const badge = h("span", `ac-badge ac-badge--${statement.result}`, statement.result);
        const label =
          statement.result === "error"
            ? `${where} — ${statement.error}`
            : statement.label ?? where;
        return h("li", `ac-report-row ac-report-row--${statement.result}`, badge, h("span", "ac-report-label", label));
      }),
    );
    if (result.statements.length === 0 && !result.parseError) {
      reportList.replaceChildren(h("li", "ac-report-row ac-report-row--empty", "no statements"));
    }
  }

  /** Renders the current snapshot (scene text + preview). */
  function renderSnapshot(snapshot: { scene: string; preview: ApiConsolePreview; state: string }): void {
    scenePre.textContent = snapshot.scene;
    drawPreview(previewCanvas, snapshot.preview);
  }

  /* ----- actions ----- */

  listen(applyBtn, "click", () => {
    const result = api.apply(activeApp, editor.value);
    renderReport(result);
    renderSnapshot(result);
  });

  listen(printBtn, "click", () => {
    renderSnapshot(api.snapshot(activeApp));
  });

  listen(resetBtn, "click", () => {
    api.reset(activeApp);
    renderSnapshot(api.snapshot(activeApp));
    reportList.replaceChildren();
  });

  /* ----- initial state ----- */

  for (const button of tabButtons) {
    const on = button.dataset.app === activeApp;
    button.classList.toggle("is-active", on);
    button.setAttribute("aria-pressed", on ? "true" : "false");
  }
  loadExamples();
  renderSnapshot(api.snapshot(activeApp));
  editor.value = activeManifest.examples[0]?.script ?? "";

  host.append(page);

  return () => {
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    disposeHeader();
    host.replaceChildren();
  };
}

/* ------------------------------------------------------------------ */
/* Preview rendering (canvas over the preview payload)                 */
/* ------------------------------------------------------------------ */

/** Reads the theme's canvas palette from the CSS variables. */
function canvasPalette(): { card: string; border: string; text: string; muted: string; in: string; out: string } {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string => style.getPropertyValue(name).trim() || fallback;
  return {
    card: read("--dock-card", "#13131c"),
    border: read("--dock-border", "#262633"),
    text: read("--dock-fg", "#e6e6ef"),
    muted: read("--dock-fg-muted", "#8a8a99"),
    in: read("--dock-ci", "#00ffa3"),
    out: read("--dock-ct", "#6496ff"),
  };
}

/** Draws the current preview payload onto a canvas (fit-to-content). */
function drawPreview(canvas: HTMLCanvasElement, preview: ApiConsolePreview): void {
  const logicalWidth = 640;
  const logicalHeight = 380;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(logicalWidth * dpr);
  canvas.height = Math.round(logicalHeight * dpr);
  canvas.style.aspectRatio = `${logicalWidth} / ${logicalHeight}`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, logicalWidth, logicalHeight);
  const palette = canvasPalette();
  ctx.fillStyle = palette.card;
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);
  if (preview.kind === "board") drawBoard(ctx, preview, palette, logicalWidth, logicalHeight);
  else drawGraph(ctx, preview, palette, logicalWidth, logicalHeight);
}

/** Fits content bounds into the viewport with padding; returns the transform. */
function fitTransform(
  bounds: { x: number; y: number; w: number; h: number },
  width: number,
  height: number,
): { scale: number; offsetX: number; offsetY: number } {
  const padding = 48;
  const availableW = Math.max(width - padding * 2, 40);
  const availableH = Math.max(height - padding * 2, 40);
  const scale = Math.min(availableW / Math.max(bounds.w, 1), availableH / Math.max(bounds.h, 1), 1.6);
  return {
    scale,
    offsetX: (width - bounds.w * scale) / 2 - bounds.x * scale,
    offsetY: (height - bounds.h * scale) / 2 - bounds.y * scale,
  };
}

function drawBoard(
  ctx: CanvasRenderingContext2D,
  preview: ApiConsoleBoardPreview,
  palette: ReturnType<typeof canvasPalette>,
  width: number,
  height: number,
): void {
  /* content bounds */
  let minX = -200;
  let minY = -150;
  let maxX = 200;
  let maxY = 150;
  for (const shape of preview.shapes) {
    const reach = Math.hypot(shape.width, shape.height) / 2;
    minX = Math.min(minX, shape.x - reach);
    minY = Math.min(minY, shape.y - reach);
    maxX = Math.max(maxX, shape.x + reach);
    maxY = Math.max(maxY, shape.y + reach);
  }
  const transform = fitTransform({ x: minX, y: minY, w: maxX - minX, h: maxY - minY }, width, height);

  /* the grid — the board settings made visible */
  const grid = preview.gridSize * transform.scale;
  if (grid > 6 && preview.gridMode !== "none") {
    ctx.save();
    ctx.strokeStyle = palette.border;
    ctx.fillStyle = palette.border;
    ctx.globalAlpha = 0.55;
    if (preview.gridMode === "lines") {
      ctx.lineWidth = 1;
      for (let x = 0; x <= width; x += grid) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let y = 0; y <= height; y += grid) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
    } else {
      for (let x = 0; x <= width; x += grid) {
        for (let y = 0; y <= height; y += grid) {
          ctx.fillRect(x - 1, y - 1, 2, 2);
        }
      }
    }
    ctx.restore();
  }

  /* the shapes */
  for (const shape of preview.shapes) {
    ctx.save();
    ctx.translate(shape.x * transform.scale + transform.offsetX, shape.y * transform.scale + transform.offsetY);
    ctx.rotate((shape.rotation * Math.PI) / 180);
    ctx.scale(transform.scale, transform.scale);
    ctx.fillStyle = shape.color;
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 1.5;
    if (shape.type === "rect") {
      ctx.beginPath();
      ctx.rect(-shape.width / 2, -shape.height / 2, shape.width, shape.height);
      ctx.fill();
      ctx.stroke();
    } else if (shape.type === "circle") {
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.abs(shape.width) / 2, Math.abs(shape.height) / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -shape.height / 2);
      ctx.lineTo(shape.width / 2, shape.height / 2);
      ctx.lineTo(-shape.width / 2, shape.height / 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    /* id label under the shape */
    if (transform.scale > 0.55) {
      ctx.save();
      ctx.fillStyle = palette.muted;
      ctx.font = "10px ui-monospace, Menlo, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.fillText(shape.id, shape.x * transform.scale + transform.offsetX, shape.y * transform.scale + transform.offsetY + (Math.abs(shape.height) / 2) * transform.scale + 12);
      ctx.restore();
    }
  }
}

function drawGraph(
  ctx: CanvasRenderingContext2D,
  preview: ApiConsoleGraphPreview,
  palette: ReturnType<typeof canvasPalette>,
  width: number,
  height: number,
): void {
  const NODE_WIDTH = 168;
  const nodeHeight = (node: { inputs: readonly string[]; outputs: readonly string[] }): number =>
    30 + Math.max(node.inputs.length, node.outputs.length) * 22 + 6;
  const socketY = (node: { inputs: readonly string[] }, index: number): number => 30 + 22 + index * 22 + 4;

  let minX = 0;
  let minY = 0;
  let maxX = 200;
  let maxY = 120;
  for (const node of preview.nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + NODE_WIDTH);
    maxY = Math.max(maxY, node.y + nodeHeight(node));
  }
  const transform = fitTransform({ x: minX, y: minY, w: maxX - minX, h: maxY - minY }, width, height);
  const px = (x: number): number => x * transform.scale + transform.offsetX;
  const py = (y: number): number => y * transform.scale + transform.offsetY;

  /* nodes */
  for (const node of preview.nodes) {
    const x = px(node.x);
    const y = py(node.y);
    const w = NODE_WIDTH * transform.scale;
    const h = nodeHeight(node) * transform.scale;
    ctx.fillStyle = palette.card;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();
    /* header band + title */
    ctx.fillStyle = "rgba(100,150,255,0.12)";
    ctx.beginPath();
    ctx.roundRect(x, y, w, 30 * transform.scale, 8);
    ctx.fill();
    ctx.fillStyle = palette.text;
    ctx.font = `${Math.max(10, 12 * transform.scale)}px ui-sans-serif, system-ui`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(node.title, x + 10, y + 15 * transform.scale);
    /* socket dots */
    const radius = Math.max(3, 4 * transform.scale);
    ctx.fillStyle = palette.in;
    for (let i = 0; i < node.inputs.length; i++) {
      ctx.beginPath();
      ctx.arc(x, py(socketY(node, i)), radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = palette.out;
    for (let i = 0; i < node.outputs.length; i++) {
      ctx.beginPath();
      ctx.arc(x + w, py(socketY(node, i)), radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /* links — bezier from the source output dot to the target input dot */
  ctx.strokeStyle = palette.out;
  ctx.lineWidth = Math.max(1.2, 1.6 * transform.scale);
  for (const link of preview.links) {
    const fromNode = preview.nodes.find((n) => link.from.startsWith(`${n.id}.`));
    const toNode = preview.nodes.find((n) => link.to.startsWith(`${n.id}.`));
    if (!fromNode || !toNode) continue;
    const fromSocket = link.from.slice(fromNode.id.length + 1);
    const toSocket = link.to.slice(toNode.id.length + 1);
    const fromIndex = Math.max(0, fromNode.outputs.indexOf(fromSocket));
    const toIndex = Math.max(0, toNode.inputs.indexOf(toSocket));
    const x0 = px(fromNode.x + NODE_WIDTH);
    const y0 = py(fromNode.y + socketY(fromNode, fromIndex));
    const x1 = px(toNode.x);
    const y1 = py(toNode.y + socketY(toNode, toIndex));
    const bend = Math.max(30, Math.abs(x1 - x0) / 2);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.bezierCurveTo(x0 + bend, y0, x1 - bend, y1, x1, y1);
    ctx.stroke();
  }
}
