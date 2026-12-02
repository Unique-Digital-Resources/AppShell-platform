/**
 * Applications API — Upper tool APIs (the "actual tool" layer)
 * ==============================================================
 * The UPPER API blocks of the Applications API stack — what the user asked
 * for as "the domain engine has an upper api (the actual tool to use) that
 * the ui system connected by it with domain engine":
 *
 *   - `createVectorToolApi` — the vector studio's tool surface over the
 *     board foundation;
 *   - `createBuilderToolApi` — the application builder's tool surface over
 *     the node-graph foundation.
 *
 * Each tool API:
 *   1. consumes the foundation API (layer 2) — never the raw state;
 *   2. registers its operations as COMMANDS on the app-engine API (layer 1)
 *      so palette/shortcut/logging integration works in the full app;
 *   3. exposes the same operations as directly callable, documented methods
 *      (the headless/CLI/HTTP/scene-language path);
 *   4. carries its SCENE store (the harness-language view of the state) and
 *      a manifest (method tables for humans and agents).
 *
 * Architecture position: application/app-api (the per-application upper
 * tool API over the foundation APIs).
 * Spec: the Applications API page on the website's Documentation page.
 */

import {
  commandDefinition,
  type AppEngineApi,
} from "@shared/app-engine";
import {
  type BoardFoundationApi,
  type NodeGraphFoundationApi,
  type AddShapeInput,
  type ShapePatch,
} from "@shared/domain-foundation";
import type { SceneStore } from "@shared/scene-language";
import { createBuilderSceneStore, createVectorSceneStore } from "./scene-profiles";
import { builderSocketsOf } from "../builder-app/builder-kinds";
import type { BoardSettings, BoardView, AlignType, DistributeType, JustifyType } from "@shared/domain-foundation";

/* ------------------------------------------------------------------ */
/* Shared manifest shapes                                              */
/* ------------------------------------------------------------------ */

/** One documented tool method (the manifest table entry). */
export interface ToolMethodDoc {
  readonly name: string;
  readonly description: string;
  readonly input: string;
  readonly returns: string;
}

/** The common upper-API surface both tools satisfy. */
export interface ToolApi {
  /** The tool id ("vector", "builder"). */
  readonly id: string;
  /** The command prefix registered on the engine ("vector.", "builder."). */
  readonly commandPrefix: string;
  /** The documented methods. */
  readonly methods: readonly ToolMethodDoc[];
  /** The scene store (harness-language view of the state). */
  readonly scene: SceneStore;
  /** Undo the last foundation change. */
  undo(): boolean;
  /** Redo the last undone change. */
  redo(): boolean;
}

/* ------------------------------------------------------------------ */
/* The VECTOR upper tool API                                           */
/* ------------------------------------------------------------------ */

export interface VectorToolApi extends ToolApi {
  readonly id: "vector";
  readonly scene: SceneStore;

  addShape(input: AddShapeInput): { ok: true; id: string } | { ok: false; error: string };
  updateShape(id: string, patch: ShapePatch): { ok: true } | { ok: false; error: string };
  removeShapes(ids: readonly string[]): { ok: true; removed: number } | { ok: false; error: string };
  moveShapes(moves: readonly { id: string; x: number; y: number }[]): { ok: true; moved: number } | { ok: false; error: string };
  select(ids: readonly string[]): { ok: true } | { ok: false; error: string };
  align(type: AlignType): { ok: boolean; error?: string };
  distribute(type: DistributeType): { ok: boolean; error?: string };
  justify(type: JustifyType): { ok: boolean; error?: string };
  setSettings(patch: Partial<BoardSettings>): { ok: true } | { ok: false; error: string };
  setView(patch: Partial<BoardView>): { ok: true } | { ok: false; error: string };
  shapes(): ReturnType<BoardFoundationApi["shapes"]>;
  selection(): readonly string[];
}

/** Creates the vector studio's upper tool API over a board foundation. */
export function createVectorToolApi(opts: { engineApi: AppEngineApi; foundation: BoardFoundationApi }): VectorToolApi {
  const { engineApi, foundation } = opts;
  const scene = createVectorSceneStore(foundation);

  const api: VectorToolApi = {
    id: "vector",
    commandPrefix: "vector.",
    scene,
    methods: [
      { name: "addShape", description: "Create a shape with documented defaults; returns its id.", input: "AddShapeInput { id, type?, at?, size?, fill?, … }", returns: "{ ok, id? }" },
      { name: "updateShape", description: "Patch one shape's fields (only listed fields change).", input: "(id, ShapePatch)", returns: "{ ok }" },
      { name: "removeShapes", description: "Remove shapes by id.", input: "(ids[])", returns: "{ ok, removed }" },
      { name: "moveShapes", description: "Move shapes to new centers.", input: "(moves[])", returns: "{ ok, moved }" },
      { name: "select", description: "Replace the selection.", input: "(ids[])", returns: "{ ok }" },
      { name: "align", description: "Align the selection (>= 2 selected).", input: "(type: left|center-h|…)", returns: "{ ok }" },
      { name: "distribute", description: "Distribute the selection (>= 3 selected).", input: "(type: horizontal|vertical)", returns: "{ ok }" },
      { name: "justify", description: "Justify the selection as evenly-spaced row/column.", input: "(type: row|column)", returns: "{ ok }" },
      { name: "setSettings", description: "Patch board settings (grid, snapping, …).", input: "(Partial<BoardSettings>)", returns: "{ ok }" },
      { name: "setView", description: "Patch the persisted view (pan/zoom).", input: "(Partial<BoardView>)", returns: "{ ok }" },
      { name: "undo / redo", description: "Foundation-level undo/redo.", input: "()", returns: "boolean" },
    ],

    undo: () => foundation.undo(),
    redo: () => foundation.redo(),

    addShape: (input) => foundation.addShape(input),
    updateShape: (id, patch) => foundation.patchShape(id, patch),
    removeShapes: (ids) => foundation.removeShapes(ids),
    moveShapes: (moves) => foundation.moveShapes(moves),
    select: (ids) => foundation.select(ids),

    align: (type) => {
      const result = foundation.apply({ type: "Align", alignType: type });
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    },
    distribute: (type) => {
      const result = foundation.apply({ type: "Distribute", distributeType: type });
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    },
    justify: (type) => {
      const result = foundation.apply({ type: "Justify", justifyType: type });
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    },

    setSettings: (patch) => foundation.setSettings(patch),
    setView: (patch) => foundation.setView(patch),

    shapes: () => foundation.shapes(),
    selection: () => [...foundation.state().selectedIds],
  };

  // ---- register the tool's commands on the app-engine API (layer 1) ----
  registerToolCommands(engineApi, [
    {
      id: "vector.add-shape",
      name: "Vector: Add Shape",
      description: "Create a shape on the vector board (defaults: rect 100×80, #D9FF66).",
      input: "AddShapeInput",
      run: (input: unknown) => api.addShape((input ?? {}) as AddShapeInput),
    },
    {
      id: "vector.update-shape",
      name: "Vector: Update Shape",
      description: "Patch one shape's fields; only listed fields change.",
      input: "{ id, patch }",
      run: (input: unknown) => {
        const data = (input ?? {}) as { id?: string; patch?: ShapePatch };
        if (typeof data.id !== "string") return { ok: false, error: "input.id is required" };
        return api.updateShape(data.id, data.patch ?? {});
      },
    },
    {
      id: "vector.remove-shapes",
      name: "Vector: Remove Shapes",
      description: "Remove shapes by id.",
      input: "{ ids: string[] }",
      run: (input: unknown) => api.removeShapes(((input ?? {}) as { ids?: string[] }).ids ?? []),
    },
    {
      id: "vector.select",
      name: "Vector: Select",
      description: "Replace the board selection.",
      input: "{ ids: string[] }",
      run: (input: unknown) => api.select(((input ?? {}) as { ids?: string[] }).ids ?? []),
    },
    {
      id: "vector.align",
      name: "Vector: Align Selection",
      description: "Align the current selection (requires >= 2 selected).",
      input: "{ type: AlignType }",
      run: (input: unknown) => api.align(((input ?? {}) as { type?: AlignType }).type ?? "left"),
    },
    {
      id: "vector.undo",
      name: "Vector: Undo",
      description: "Undo the last board change (foundation-level).",
      input: "none",
      run: () => ({ ok: api.undo() }),
    },
  ]);

  return api;
}

/* ------------------------------------------------------------------ */
/* The BUILDER upper tool API                                          */
/* ------------------------------------------------------------------ */

export interface BuilderToolApi extends ToolApi {
  readonly id: "builder";
  readonly scene: SceneStore;

  addNode(input: { id: string; kind: string; title?: string; at?: [number, number]; payload?: Record<string, string | number | boolean> }): { ok: true; id: string } | { ok: false; error: string };
  renameNode(id: string, title: string): { ok: true } | { ok: false; error: string };
  setNodePayload(id: string, payload: Record<string, string | number | boolean>): { ok: true } | { ok: false; error: string };
  moveNodes(moves: readonly { id: string; x: number; y: number }[]): { ok: true; moved: number } | { ok: false; error: string };
  connect(from: string, to: string): { ok: true; linkId: string } | { ok: false; error: string };
  disconnect(linkId: string): { ok: true } | { ok: false; error: string };
  removeNodes(ids: readonly string[]): { ok: true; removed: number } | { ok: false; error: string };
  nodes(): ReturnType<NodeGraphFoundationApi["nodes"]>;
  links(): ReturnType<NodeGraphFoundationApi["links"]>;
}

/** Creates the application builder's upper tool API over a graph foundation. */
export function createBuilderToolApi(opts: { engineApi: AppEngineApi; foundation: NodeGraphFoundationApi }): BuilderToolApi {
  const { engineApi, foundation } = opts;
  const scene = createBuilderSceneStore(foundation);

  /** Resolves an endpoint "nodeId.socketId". */
  const endpoint = (value: string) => {
    const dot = value.lastIndexOf(".");
    if (dot <= 0 || dot === value.length - 1) return null;
    return { nodeId: value.slice(0, dot), socketId: value.slice(dot + 1) };
  };

  const api: BuilderToolApi = {
    id: "builder",
    commandPrefix: "builder.",
    scene,
    methods: [
      { name: "addNode", description: "Create a node of a builder kind (sockets + payload defaults come from the kind registry).", input: "{ id, kind, title?, at?, payload? }", returns: "{ ok, id }" },
      { name: "renameNode", description: "Rename a node's display name.", input: "(id, title)", returns: "{ ok }" },
      { name: "setNodePayload", description: "Merge payload entries (only listed keys change).", input: "(id, payload)", returns: "{ ok }" },
      { name: "moveNodes", description: "Move nodes.", input: "(moves[])", returns: "{ ok, moved }" },
      { name: "connect", description: "Connect 'nodeId.socketId' -> 'nodeId.socketId' (DCC semantics: a fed input is replaced).", input: "(from, to)", returns: "{ ok, linkId }" },
      { name: "disconnect", description: "Remove one link by id.", input: "(linkId)", returns: "{ ok }" },
      { name: "removeNodes", description: "Remove nodes + touching links.", input: "(ids[])", returns: "{ ok, removed }" },
      { name: "undo / redo", description: "Foundation-level undo/redo.", input: "()", returns: "boolean" },
    ],

    undo: () => foundation.undo(),
    redo: () => foundation.redo(),

    addNode: (input) => {
      const sockets = builderSocketsOf(input.kind);
      return foundation.addNode({
        id: input.id,
        kind: input.kind,
        name: input.title,
        at: input.at,
        inputs: sockets.inputs,
        outputs: sockets.outputs,
        payload: input.payload,
      });
    },
    renameNode: (id, title) => foundation.setNodeName(id, title),
    setNodePayload: (id, payload) => foundation.setNodePayload(id, payload),
    moveNodes: (moves) => foundation.moveNodes(moves),
    connect: (from, to) => {
      const fromEndpoint = endpoint(from);
      const toEndpoint = endpoint(to);
      if (!fromEndpoint || !toEndpoint) {
        return { ok: false, error: "endpoints must look like 'nodeId.socketId'" };
      }
      return foundation.connect({ from: fromEndpoint, to: toEndpoint });
    },
    disconnect: (linkId) => foundation.disconnect(linkId),
    removeNodes: (ids) => foundation.removeNodes(ids),

    nodes: () => foundation.nodes(),
    links: () => foundation.links(),
  };

  registerToolCommands(engineApi, [
    {
      id: "builder.add-node",
      name: "Builder: Add Node",
      description: "Create a node of a builder kind (sockets + payload defaults from the registry).",
      input: "{ id, kind, title?, at?, payload? }",
      run: (input: unknown) => api.addNode((input ?? {}) as Parameters<BuilderToolApi["addNode"]>[0]),
    },
    {
      id: "builder.connect",
      name: "Builder: Connect",
      description: "Connect an output socket to an input socket ('nodeId.socketId' endpoints).",
      input: "{ from, to }",
      run: (input: unknown) => {
        const data = (input ?? {}) as { from?: string; to?: string };
        if (typeof data.from !== "string" || typeof data.to !== "string") {
          return { ok: false, error: "from and to are required" };
        }
        return api.connect(data.from, data.to);
      },
    },
    {
      id: "builder.remove-nodes",
      name: "Builder: Remove Nodes",
      description: "Remove nodes + touching links.",
      input: "{ ids: string[] }",
      run: (input: unknown) => api.removeNodes(((input ?? {}) as { ids?: string[] }).ids ?? []),
    },
    {
      id: "builder.undo",
      name: "Builder: Undo",
      description: "Undo the last graph change (foundation-level).",
      input: "none",
      run: () => ({ ok: api.undo() }),
    },
  ]);

  return api;
}

/* ------------------------------------------------------------------ */
/* Command registration helper                                         */
/* ------------------------------------------------------------------ */

interface ToolCommandSpec {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly input: string;
  readonly run: (input: unknown) => unknown;
}

/** Registers one tool operation as a command on the app-engine API. */
function registerToolCommands(engineApi: AppEngineApi, specs: readonly ToolCommandSpec[]): void {
  for (const spec of specs) {
    engineApi.commands.register(
      commandDefinition(spec.id, spec.name, spec.description)
        .withCategory("Applications API")
        .withMetadata("input", spec.input)
        .build(),
      (input) => {
        const output = spec.run(input.data);
        const ok = typeof output === "object" && output !== null && "ok" in output && (output as { ok: boolean }).ok === true;
        engineApi.events.emit("app.toast", { label: `${spec.name} — ${ok ? "done" : "failed"}` });
        return {
          success: ok,
          output,
          error: ok ? undefined : JSON.stringify(output),
        };
      },
    );
  }
}
