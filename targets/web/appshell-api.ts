/**
 * Web Target — the Applications API HTTP service block
 * ======================================================
 * The server-side consumer of the headless Applications API stack, mounted
 * by the Next.js API route `src/app/api/appshell/route.ts`:
 *
 *     GET  /api/appshell  → the self-describing capability manifest
 *                           (layering, scene-language grammar, apps, kinds,
 *                           property tables, examples, usage)
 *     POST /api/appshell  → apply a scene script (or print the current
 *                           scene), returning the per-statement report, the
 *                           minimal printed scene, the serialized state and
 *                           the recent log lines.
 *
 * The POST contract is STATELESS BY DESIGN: every request boots the
 * headless stack from `base` (the previous response's `state`) or from the
 * default seed — an agent chains requests by feeding `state` back as
 * `base`, exactly like the CLI's `--base`.
 *
 * This module lives in targets/web so the Next.js host imports nothing
 * below the target layer (dependency direction: src/app → targets only).
 *
 * Architecture position: targets/web (the HTTP consumer of the headless
 * Applications API stack).
 * Spec: the Applications API page on the website's Documentation page.
 */

import { createHeadlessApp, type HeadlessApp, type HeadlessAppKind } from "@application/app-api/headless";

/* ------------------------------------------------------------------ */
/* The request / response contracts                                    */
/* ------------------------------------------------------------------ */

/** The POST body. */
export interface AppshellRequest {
  /** "vector" | "builder" (default: "vector"). */
  app?: string;
  /** The scene script (CSS-like). Required for the default apply action. */
  scene?: string;
  /** Base state text — the previous response's `state` (default: the seed). */
  base?: string;
  /** "apply" (default when scene is present) | "print". */
  action?: "apply" | "print";
}

/** The POST response. */
export interface AppshellResponse {
  ok: boolean;
  app: string;
  action: string;
  /** How many changes the store applied. */
  applied: number;
  /** One entry per script statement, source order (apply only). */
  statements?: unknown[];
  /** The parse error, when the script failed to parse (nothing applied). */
  parseError?: { message: string; line: number; column: number } | null;
  /** Semantic statement errors (apply only). */
  errors?: unknown[];
  /** The current scene, printed with ONLY non-default values. */
  scene: string;
  /** The serialized foundation state — feed back as `base` to continue. */
  state: string;
  /** Recent log lines (observability bridge). */
  logs: { level: string; category: string; source: string; message: string }[];
}

/* ------------------------------------------------------------------ */
/* The manifest                                                        */
/* ------------------------------------------------------------------ */

/** Builds the self-describing service manifest (the GET response). */
export function getAppshellManifest(): Record<string, unknown> {
  const apps = (["vector", "builder"] as const).map((kind) => {
    const app = createHeadlessApp(kind);
    const manifest = app.manifest();
    const summary = {
      id: manifest.app,
      label: manifest.label,
      description: manifest.description,
      layers: manifest.layers,
      foundation: manifest.foundation,
      tool: manifest.tool,
      scene: manifest.scene,
      examples: app.scene.examples().map((example) => ({
        id: example.id,
        title: example.title,
        description: example.description,
        script: example.script,
      })),
    };
    app.dispose();
    return summary;
  });

  return {
    service: "appshell-applications-api",
    description:
      "The project's layered Applications API as one HTTP surface: the general app engine, " +
      "the reusable domain foundations and the apps' domain-engine tool APIs — assembled " +
      "headless, usable as a framework library by humans, AI agents, the CLI and the web UI.",
    layering: [
      {
        layer: "app-engine API",
        role: "The general runtime (commands, events, history, config) — createAppEngineApi.",
        surface: "shared/app-engine/src/api.ts",
      },
      {
        layer: "domain-foundation APIs",
        role: "Ready-to-use domain bases with high-level customization — createBoardFoundation / createNodeGraphFoundation.",
        surface: "shared/domain-foundation/src/api/",
      },
      {
        layer: "domain-engine upper API",
        role: "The app's actual tool the UI (and every harness) connects through — createVectorToolApi / createBuilderToolApi.",
        surface: "application/app-api/tool-api.ts",
      },
      {
        layer: "scene language",
        role: "The CSS-like, minimal-diff harness script over the tool state.",
        surface: "shared/scene-language/",
      },
    ],
    sceneLanguage: {
      format: "CSS-like scene scripts",
      grammar:
        'scene "name" { kind name { prop: value; } remove kind name; }',
      values: "numbers · quoted strings · words (enum values) · #hex colors · bools (true/false/on/off) · space-separated vectors (at: 320 240)",
      identity: "named kinds (shape/node) are identified by their name; singletons (board/graph) by their kind; links by their from/to endpoints",
      semantics: [
        "a statement on an EXISTING element edits ONLY the declared properties",
        "a statement on a MISSING element creates it (defaults fill the rest)",
        "'remove' deletes the element; absent targets report 'missing'",
        "elements a script never mentions are untouched",
        "parse errors fail CLOSED (nothing applies); semantic errors skip only their statement",
      ],
      printing:
        "printScene() emits ONLY non-default values (identity always) — the printed script, applied to a fresh default scene, reproduces the non-default state",
    },
    apps,
    usage: {
      "GET /api/appshell": "this manifest (the discovery surface)",
      "POST /api/appshell": {
        body: {
          app: "vector | builder",
          scene: "the scene script (apply)",
          base: "optional — the previous response's state (continue a session)",
          action: "apply (default) | print",
        },
        returns: {
          ok: "false when any statement/parse failed",
          applied: "how many changes applied",
          statements: "per-statement results (created/updated/removed/unchanged/missing/error)",
          scene: "the current scene printed minimally",
          state: "the serialized state — feed back as base to continue",
          logs: "recent log lines",
        },
        "session pattern": "read apps[].examples, POST scene -> get state, POST again with base=state",
      },
    },
  };
}

/* ------------------------------------------------------------------ */
/* The POST action                                                     */
/* ------------------------------------------------------------------ */

/** Runs one request against a freshly assembled headless app. */
export function applyAppshellRequest(body: AppshellRequest): AppshellResponse {
  const kind: HeadlessAppKind = body.app === "builder" ? "builder" : "vector";
  const action = body.action ?? (body.scene != null ? "apply" : "print");
  const app: HeadlessApp = createHeadlessApp(kind, body.base);

  try {
    if (action === "print") {
      return printResponse(app, kind, action);
    }
    if (body.scene == null) {
      // no scene given — treat like print (never an error)
      return printResponse(app, kind, "print");
    }

    const report = app.scene.apply(body.scene);
    return {
      ok: report.ok,
      app: kind,
      action: "apply",
      applied: report.applied,
      statements: [...report.statements],
      parseError: report.parseError,
      errors: [...report.errors],
      scene: app.scene.print(),
      state: app.state(),
      logs: recentLogs(app),
    };
  } finally {
    app.dispose();
  }
}

/** The print action's response (scene + state + logs, no report). */
function printResponse(app: HeadlessApp, kind: HeadlessAppKind, action: string): AppshellResponse {
  return {
    ok: true,
    app: kind,
    action,
    applied: 0,
    scene: app.scene.print(),
    state: app.state(),
    logs: recentLogs(app),
  };
}

/** The most recent log records (newest last), capped at 12 lines. */
function recentLogs(app: HeadlessApp): { level: string; category: string; source: string; message: string }[] {
  const records = app.logs.records();
  return records.slice(-12).map((record) => ({
    level: record.level,
    category: record.category,
    source: record.source,
    message: record.message,
  }));
}
