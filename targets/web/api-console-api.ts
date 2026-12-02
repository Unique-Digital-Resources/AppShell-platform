/**
 * Web Target — the API Console backend (browser-side headless sessions)
 * ====================================================================
 * The adapter that gives the website's API Console page its engine: one
 * LIVE headless application per app id, kept in browser memory so
 * successive applies act on the same session state — exactly the
 * "UI system connects through the upper API" block, demonstrated with the
 * same `createHeadlessApp` stack the CLI, the HTTP endpoint and library
 * consumers use.
 *
 * The website page sees only the ApiConsoleApi contract (defined in the
 * website module); this adapter implements it over the real stack
 * (application/app-api). Dependency direction: targets → application,
 * website imports nothing below targets.
 *
 * Architecture position: targets/web (the browser-side consumer of the
 * headless Applications API stack).
 * Spec: the Applications API page on the website's Documentation page.
 */

import { createHeadlessApp, type HeadlessApp, type HeadlessAppKind } from "@application/app-api/headless";
import type {
  ApiConsoleApi,
  ApiConsoleApplyResult,
  ApiConsoleManifest,
  ApiConsolePreview,
  ApiConsoleStatement,
} from "@website/frontend/api-console/api-console-page";
import type { BoardFoundationApi, NodeGraphFoundationApi } from "@shared/domain-foundation";

/* ------------------------------------------------------------------ */
/* The adapter                                                         */
/* ------------------------------------------------------------------ */

/** Creates the console's backend (live headless app sessions, in memory). */
export function createApiConsoleApi(): ApiConsoleApi {
  const sessions = new Map<string, HeadlessApp>();

  const sessionOf = (appId: string): HeadlessApp => {
    const kind: HeadlessAppKind = appId === "builder" ? "builder" : "vector";
    const existing = sessions.get(kind);
    if (existing) return existing;
    const app = createHeadlessApp(kind);
    sessions.set(kind, app);
    return app;
  };

  const api: ApiConsoleApi = {
    apps: () =>
      (["vector", "builder"] as const).map((kind) => {
        const app = createHeadlessApp(kind);
        const info = {
          id: kind,
          label: app.label,
          description: app.description,
        };
        app.dispose();
        return info;
      }),

    manifest: (appId) => manifestOf(sessionOf(appId)),

    apply: (appId, scene) => {
      const app = sessionOf(appId);
      const report = app.scene.apply(scene);
      const statements: ApiConsoleStatement[] = report.statements.map((statement) => ({
        kind: statement.kind,
        name: statement.name,
        result: statement.result,
        props: statement.statement === "rule" ? statement.props : undefined,
        label: statement.label,
        error: statement.error,
      }));
      const result: ApiConsoleApplyResult = {
        ok: report.ok,
        applied: report.applied,
        statements,
        parseError: report.parseError
          ? {
              message: report.parseError.message,
              line: report.parseError.line,
              column: report.parseError.column,
            }
          : null,
        scene: app.scene.print(),
        state: app.state(),
        preview: previewOf(app),
      };
      return result;
    },

    snapshot: (appId) => {
      const app = sessionOf(appId);
      return {
        scene: app.scene.print(),
        preview: previewOf(app),
        state: app.state(),
      };
    },

    reset: (appId) => {
      sessionOf(appId).reset();
    },
  };

  return api;
}

/* ------------------------------------------------------------------ */
/* Manifest + preview extraction                                       */
/* ------------------------------------------------------------------ */

/** Extracts the console's manifest view from a headless app. */
function manifestOf(app: HeadlessApp): ApiConsoleManifest {
  const manifest = app.manifest();
  return {
    label: manifest.label,
    description: manifest.description,
    layers: manifest.layers.map((layer) => ({
      layer: layer.layer,
      role: layer.role,
      surface: layer.surface,
    })),
    kinds: manifest.scene.kinds.map((kind) => ({
      kind: kind.kind,
      description: kind.description,
      identity: kind.identity,
      identityProps: kind.identityProps,
      props: kind.props.map((prop) => ({
        name: prop.name,
        type: prop.type,
        default: prop.default === undefined ? undefined : JSON.stringify(prop.default),
        values: prop.values,
        required: prop.required,
        description: prop.description,
      })),
    })),
    toolMethods: manifest.tool.methods.map((method) => ({
      name: method.name,
      description: method.description,
      input: method.input,
      returns: method.returns,
    })),
    examples: app.scene.examples().map((example) => ({
      id: example.id,
      title: example.title,
      description: example.description,
      script: example.script,
    })),
  };
}

/** Builds the canvas-preview payload from the app's foundation state. */
function previewOf(app: HeadlessApp): ApiConsolePreview {
  const foundation = app.foundation;
  if (foundation.manifest.id === "board") {
    const board = foundation as BoardFoundationApi;
    const state = board.state();
    return {
      kind: "board",
      shapes: state.items.map((item) => ({
        id: item.id,
        type: item.type,
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        rotation: item.rotation,
        color: item.color,
      })),
      gridMode: state.settings.gridMode,
      gridSize: state.settings.gridSize,
    };
  }
  const graph = foundation as NodeGraphFoundationApi;
  const state = graph.state();
  return {
    kind: "graph",
    nodes: state.nodes.map((node) => ({
      id: node.id,
      title: node.name,
      x: node.x,
      y: node.y,
      inputs: node.inputs.map((socket) => socket.id),
      outputs: node.outputs.map((socket) => socket.id),
    })),
    links: state.links.map((link) => ({
      from: `${link.fromNodeId}.${link.fromSocket}`,
      to: `${link.toNodeId}.${link.toSocket}`,
    })),
  };
}
