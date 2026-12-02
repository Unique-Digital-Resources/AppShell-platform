/**
 * Applications API — the HEADLESS assembly (the framework library entry)
 * =====================================================================
 * `createHeadlessApp(kind)` assembles the whole Applications API stack with
 * NO UI — exactly the "overall headless tool usable as a framework library"
 * the architecture asks for:
 *
 *     AppEngine  ──┐  (layer 1 — general app engine, via createAppEngineApi)
 *     Foundation ──┤  (layer 2 — reusable domain foundation, via its API)
 *     Tool API   ──┘  (layer 3 — the app's domain engine UPPER API)
 *     + the scene language (the AI/human harness over it all)
 *     + observability (logs + notifications, bridged like the full app)
 *
 * Consumers today: the API Console page (targets/web → the website's
 * injected adapter), the HTTP endpoint (`/api/appshell`) and the CLI
 * (`cli/appshell.ts`). A full in-app composition mounts the same three
 * layers plus the UI system, which connects through the tool API.
 *
 * Architecture position: application/app-api (the headless assembly of the
 * Applications API stack — usable as a framework library).
 * Spec: the Applications API page on the website's Documentation page.
 */

import {
  Bootstrap,
  MemoryStorageBackend,
  LogService,
  NotificationService,
  createAppEngineApi,
  type AppEngineApi,
} from "@shared/app-engine";
import {
  createBoardFoundation,
  createNodeGraphFoundation,
  type BoardFoundationApi,
  type NodeGraphFoundationApi,
} from "@shared/domain-foundation";
import {
  applySceneScript,
  describeSceneProfile,
  parseSceneScript,
  printScene,
  type SceneApplyReport,
  type SceneProfileManifest,
} from "@shared/scene-language";
import { attachObservabilityBridge } from "../domain-engine/observability-bridge";
import {
  createBuilderToolApi,
  createVectorToolApi,
  type BuilderToolApi,
  type ToolApi,
  type VectorToolApi,
} from "./tool-api";

/* ------------------------------------------------------------------ */
/* The headless application surface                                     */
/* ------------------------------------------------------------------ */

/** Which headless application to assemble. */
export type HeadlessAppKind = "vector" | "builder";

/** One named example script. */
export interface SceneExample {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly script: string;
}

/** The scene sub-API (the harness-language surface over the tool state). */
export interface SceneApi {
  /** The profile manifest: element kinds, property tables, defaults. */
  describe(): SceneProfileManifest;
  /** Parses a script WITHOUT applying (syntax check). */
  parse(source: string): { ok: true } | { ok: false; error: string; line: number; column: number };
  /** Parses + diffs + applies a script; returns the per-statement report. */
  apply(source: string): SceneApplyReport;
  /** Prints the current scene — ONLY non-default values (identity included). */
  print(): string;
  /** The ready-to-run example scripts for this profile. */
  examples(): readonly SceneExample[];
}

/** A whole assembled headless application (the framework library object). */
export interface HeadlessApp {
  /** "vector" | "builder". */
  readonly id: HeadlessAppKind;
  /** Human label ("Vector Studio board", …). */
  readonly label: string;
  /** One paragraph description. */
  readonly description: string;
  /** Layer 1 — the app-engine API block. */
  readonly engineApi: AppEngineApi;
  /** Layer 2 — the domain foundation API block. */
  readonly foundation: BoardFoundationApi | NodeGraphFoundationApi;
  /** Layer 3 — the domain engine UPPER (tool) API. */
  readonly tool: VectorToolApi | BuilderToolApi;
  /** The harness language over the tool state. */
  readonly scene: SceneApi;
  /** The observability services (bridged from the engine's event bus). */
  readonly logs: LogService;
  readonly notifications: NotificationService;
  /** The current foundation state, serialized (the interchange format). */
  state(): string;
  /** Replaces the state from serialized text (compact/JSON per profile). */
  loadState(text: string): { ok: true } | { ok: false; error: string };
  /** Resets to the profile's default seed. */
  reset(): void;
  /** The whole-stack manifest (layers, foundations, tool methods, kinds). */
  manifest(): HeadlessManifest;
  /** Tears the assembly down (engine stop + detach bridges). */
  dispose(): void;
}

/** The whole-stack manifest for agents + documentation. */
export interface HeadlessManifest {
  readonly app: string;
  readonly label: string;
  readonly description: string;
  readonly layers: readonly {
    readonly layer: string;
    readonly role: string;
    readonly surface: string;
  }[];
  readonly foundation: Record<string, unknown>;
  readonly tool: {
    readonly id: string;
    readonly methods: readonly { name: string; description: string; input: string; returns: string }[];
    readonly commands: readonly { id: string; name: string; description: string }[];
  };
  readonly scene: SceneProfileManifest;
}

/* ------------------------------------------------------------------ */
/* Example scripts                                                     */
/* ------------------------------------------------------------------ */

const VECTOR_EXAMPLES: readonly SceneExample[] = [
  {
    id: "compose",
    title: "Compose a small scene",
    description: "Create shapes and set board settings — only the modified values are declared.",
    script: `scene "vector-board" {

  /* board settings — only what changes */
  board {
    grid-mode: lines;
    grid-size: 24;
  }

  shape hero {
    type: rect;
    at: 320 240;
    size: 220 140;
    fill: #66AAFF;
  }

  shape accent {
    type: circle;
    at: 470 320;
    size: 90 90;
    fill: #D9FF66;
  }

  shape marker {
    type: triangle;
    at: 180 360;
    size: 70 70;
    rotation: 15;
    fill: #FF8866;
  }
}`,
  },
  {
    id: "edit",
    title: "Edit only what changed",
    description: "A second script against the same state — untouched shapes stay untouched.",
    script: `scene "vector-board" {
  shape hero {
    fill: #223344;      /* just the fill */
    rotation: -8;
  }
  remove shape marker;
}`,
  },
  {
    id: "diff-noop",
    title: "No-op and removal reports",
    description: "Re-declaring current values reports 'unchanged'; removing a missing element reports 'missing'.",
    script: `scene "vector-board" {
  shape accent { size: 90 90; }   /* unchanged if already 90x90 */
  remove shape ghost;             /* absent -> 'missing', not an error */
}`,
  },
];

const BUILDER_EXAMPLES: readonly SceneExample[] = [
  {
    id: "dock-app",
    title: "Describe a docked application",
    description: "Nodes are builder kinds; payload keys are plain properties; links connect 'node.socket' endpoints.",
    script: `scene "application-graph" {

  node app-tabs {
    type: layout.tabs-parent;
    at: 80 120;
  }

  node main-dock {
    type: layout.dock;
    at: 420 100;
    contentType: board;
  }

  node board-component {
    type: component.board;
    at: 420 300;
  }

  node flow-css {
    type: css.flow-row;
    at: 760 120;
    gap: 12;
  }

  link {
    from: main-dock.dock;
    to: app-tabs.child-1;
  }

  link {
    from: flow-css.css;
    to: main-dock.css-layout;
  }

  link {
    from: board-component.component;
    to: main-dock.content;
  }
}`,
  },
  {
    id: "edit",
    title: "Edit the graph minimally",
    description: "Move a node, change one payload key, disconnect one link.",
    script: `scene "application-graph" {
  node main-dock {
    at: 460 160;
    contentType: layers;
  }

  remove link {
    from: flow-css.css;
    to: main-dock.css-layout;
  };
}`,
  },
  {
    id: "objects",
    title: "Processed document objects",
    description: "Object nodes with property groups and units — the group/unit semantics as a graph.",
    script: `scene "application-graph" {
  node hero-object {
    type: object.object;
    at: 120 420;
  }

  node position-group {
    type: object.prop-group;
    at: 400 420;
    groupKey: position;
  }

  node x-unit {
    type: object.prop-unit;
    at: 660 380;
    unit: px;
    channel: x;
  }

  link {
    from: position-group.group;
    to: hero-object.group-1;
  }

  link {
    from: x-unit.unit;
    to: position-group.unit-1;
  }
}`,
  },
];

/* ------------------------------------------------------------------ */
/* Seeds                                                               */
/* ------------------------------------------------------------------ */

/** The board foundation's default seed text (an empty, default board). */
const BOARD_DEFAULT_SEED =
  "board\nview 0 0 1\nsettings dots 40 4 off off global center on on\nnext 0";

/** The graph foundation's default seed JSON (an empty, default graph). */
const GRAPH_DEFAULT_SEED =
  '{"nodes":[],"links":[],"view":{"panX":0,"panY":0,"zoom":1},' +
  '"settings":{"gridMode":"dots","gridSize":40,"subGridDivisions":4,"snapToGrid":false,' +
  '"snapToItems":false,"transformMode":"global","selectionPivot":"center",' +
  '"allowRotation":true,"allowResize":true},"nextId":0}';

/** The builder's default seed graph, built THROUGH the tool API (dogfooding
 *  the upper layer): a tabs parent hosting a dock with a CSS layout + a
 *  board component. */
function seedBuilderGraph(tool: BuilderToolApi): void {
  tool.addNode({ id: "app-shell", kind: "layout.tabs-parent", title: "App Tabs", at: [80, 140] });
  tool.addNode({ id: "board-dock", kind: "layout.dock", title: "Board Dock", at: [420, 100] });
  tool.addNode({ id: "board-view", kind: "component.board", title: "Board View", at: [420, 320] });
  tool.addNode({ id: "dock-css", kind: "css.flow-col", title: "Dock CSS", at: [740, 120] });
  tool.connect("board-dock.dock", "app-shell.child-1");
  tool.connect("dock-css.css", "board-dock.css-layout");
  tool.connect("board-view.component", "board-dock.content");
}

/* ------------------------------------------------------------------ */
/* Assembly                                                            */
/* ------------------------------------------------------------------ */

/**
 * Creates a whole headless application — the Applications API stack as a
 * framework library object (see the HeadlessApp interface). `seed` is the
 * serialized foundation state to boot from (default: the profile's seed).
 */
export function createHeadlessApp(kind: HeadlessAppKind, seed?: string): HeadlessApp {
  // layer 1 — the general app engine (memory backend: headless + hermetic)
  const engine = Bootstrap.create({ backend: new MemoryStorageBackend() });
  const engineApi = createAppEngineApi(engine);

  // observability — the same bridge the full composition attaches
  const logs = new LogService();
  const notifications = new NotificationService();
  const detachBridge = attachObservabilityBridge(engine, notifications, logs);

  // layer 2 — the domain foundation API block
  const foundation: BoardFoundationApi | NodeGraphFoundationApi =
    kind === "vector"
      ? createBoardFoundation(seed ?? BOARD_DEFAULT_SEED)
      : createNodeGraphFoundation(seed ?? GRAPH_DEFAULT_SEED);
  engineApi.foundations.register({
    id: foundation.manifest.id,
    description: foundation.manifest.description,
    environment: foundation.manifest.environment,
    subscribe: (onChange) => foundation.subscribe(onChange),
  });

  // layer 3 — the domain engine UPPER (tool) API over the foundation
  const tool: VectorToolApi | BuilderToolApi =
    kind === "vector"
      ? createVectorToolApi({ engineApi, foundation: foundation as BoardFoundationApi })
      : createBuilderToolApi({ engineApi, foundation: foundation as NodeGraphFoundationApi });
  if (kind === "builder" && seed === undefined) {
    seedBuilderGraph(tool as BuilderToolApi);
  }

  const label = kind === "vector" ? "Vector Studio board" : "Application Builder graph";
  const description =
    kind === "vector"
      ? "The focused vector studio's drawing canvas as a headless tool: shapes " +
        "on an infinite board with grid/snap settings, selection, alignment, " +
        "distribution and justify."
      : "The application builder's node graph as a headless tool: builder-kind " +
        "nodes (docking layouts, CSS layouts, reusable components, foundations, " +
        "processed document objects) with typed socket links.";

  const examples = kind === "vector" ? VECTOR_EXAMPLES : BUILDER_EXAMPLES;

  const scene: SceneApi = {
    describe: () => describeSceneProfile(tool.scene),
    parse: (source) => {
      const result = parseSceneScript(source);
      return result.ok
        ? { ok: true }
        : { ok: false, error: result.message, line: result.line, column: result.column };
    },
    apply: (source) => {
      const report = applySceneScript(source, tool.scene);
      if (report.applied > 0) {
        logs.info("scene-language", "headless-app", `applied ${report.applied} change(s) to '${kind}'`);
      }
      return report;
    },
    print: () => printScene(tool.scene),
    examples: () => examples,
  };

  const reset = (): void => {
    const result = foundation.parse(kind === "vector" ? BOARD_DEFAULT_SEED : GRAPH_DEFAULT_SEED);
    if (kind === "builder" && result.ok) {
      seedBuilderGraph(tool as BuilderToolApi);
    }
    logs.info("scene-language", "headless-app", `reset '${kind}' to the default seed`);
  };

  return {
    id: kind,
    label,
    description,
    engineApi,
    foundation,
    tool,
    scene,
    logs,
    notifications,

    state: () => foundation.serialize(),

    loadState: (text) => foundation.parse(text),

    reset,

    manifest: () => {
      const asTool: ToolApi = tool;
      return {
        app: kind,
        label,
        description,
        layers: [
          { layer: "app-engine", role: "The general runtime: commands, events, history, config, tasks.", surface: "createAppEngineApi(engine) — engineApi" },
          { layer: "domain-foundation", role: "The reusable, headless domain structure (state + operations + serialization).", surface: `create${kind === "vector" ? "Board" : "NodeGraph"}Foundation() — foundation` },
          { layer: "domain-engine tool API", role: "The app's actual tool: the UPPER API the UI system (and every harness) connects through.", surface: `create${kind === "vector" ? "Vector" : "Builder"}ToolApi({ engineApi, foundation }) — tool` },
          { layer: "scene language", role: "The CSS-like, minimal-diff harness language over the tool state.", surface: "scene.apply(script) / scene.print()" },
        ],
        foundation: {
          id: foundation.manifest.id,
          environment: foundation.manifest.environment,
          description: foundation.manifest.description,
          stateModel: foundation.manifest.stateModel,
          operations: foundation.manifest.operations,
          methods: foundation.manifest.methods,
          formats: foundation.manifest.formats,
        },
        tool: {
          id: asTool.id,
          methods: asTool.methods,
          commands: engineApi.commands.list().map((command) => ({
            id: command.id,
            name: command.name,
            description: command.description,
          })),
        },
        scene: scene.describe(),
      };
    },

    dispose: () => {
      detachBridge();
      engineApi.dispose();
      engine.dispose();
    },
  };
}
