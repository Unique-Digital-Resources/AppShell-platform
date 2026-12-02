/**
 * Applications API — Scene profiles (the per-application scene stores)
 * ====================================================================
 * The application-side adapters that expose each app's domain foundation as
 * a SCENE STORE for the shared scene language: element-kind tables (props,
 * types, defaults, choices) + change appliers over the foundation APIs.
 *
 * Two profiles today:
 *   - VECTOR  — the focused vector studio's board: a `board` settings
 *               singleton + named `shape` elements;
 *   - BUILDER — the application builder's graph: a `graph` settings
 *               singleton + named `node` elements (kinds from the builder
 *               kind registry, payloads as plain props) + `link` elements
 *               identified by their from/to endpoints.
 *
 * With these, the SAME CSS-like language, parser, diff planner and minimal
 * printer drive both applications — the "AI-friendly harness language"
 * layer of the Applications API stack.
 *
 * Architecture position: application/app-api (the per-application scene
 * adapters over the domain-foundation APIs).
 * Spec: the Applications API page on the website's Documentation page.
 */

import {
  type BoardFoundationApi,
  type NodeGraphFoundationApi,
} from "@shared/domain-foundation";
import {
  type SceneChange,
  type SceneChangeOutcome,
  type SceneElement,
  type SceneKindDescriptor,
  type ScenePlainValue,
  type SceneStore,
} from "@shared/scene-language";
import { builderKindOf, BUILDER_KINDS } from "../builder-app/builder-kinds";

/* ------------------------------------------------------------------ */
/* Shared board-settings property table                                 */
/* ------------------------------------------------------------------ */

/** The board-settings + view property table (shared by `board`/`graph`). */
function boardSettingsProps(): SceneKindDescriptor["props"] {
  return [
    { name: "grid-mode", type: "enum", values: ["dots", "lines", "none"], default: "dots", field: "settings.gridMode", description: "The grid overlay style." },
    { name: "grid-size", type: "number", default: 40, field: "settings.gridSize", description: "The primary grid spacing (>= 4)." },
    { name: "sub-grid", type: "number", default: 4, field: "settings.subGridDivisions", description: "Subdivisions per grid cell (>= 1)." },
    { name: "snap-grid", type: "bool", default: false, field: "settings.snapToGrid", description: "Snap drags to the grid." },
    { name: "snap-items", type: "bool", default: false, field: "settings.snapToItems", description: "Snap drags to other items." },
    { name: "transform-mode", type: "enum", values: ["global", "local"], default: "global", field: "settings.transformMode", description: "Gizmo transform space." },
    { name: "selection-pivot", type: "enum", values: ["center", "top-left", "top-center", "top-right", "middle-left", "middle-right", "bottom-left", "bottom-center", "bottom-right"], default: "center", field: "settings.selectionPivot", description: "The selection transform pivot." },
    { name: "allow-rotation", type: "bool", default: true, field: "settings.allowRotation", description: "Allow the rotation handle." },
    { name: "allow-resize", type: "bool", default: true, field: "settings.allowResize", description: "Allow resize handles." },
    { name: "zoom", type: "number", default: 1, field: "view.zoom", description: "Viewport zoom (0.05..10)." },
    { name: "pan", type: "vector", length: 2, default: [0, 0], field: "view.panX/panY", description: "Viewport pan [x, y]." },
  ];
}

/** Maps a kebab scene prop to its settings field (view props excluded). */
const SETTINGS_FIELD: Record<string, string> = {
  "grid-mode": "gridMode",
  "grid-size": "gridSize",
  "sub-grid": "subGridDivisions",
  "snap-grid": "snapToGrid",
  "snap-items": "snapToItems",
  "transform-mode": "transformMode",
  "selection-pivot": "selectionPivot",
  "allow-rotation": "allowRotation",
  "allow-resize": "allowResize",
};

/** Reads the current settings + view as the singleton's element props. */
function settingsElementProps(settings: Record<string, unknown>, view: { panX: number; panY: number; zoom: number }): Record<string, ScenePlainValue> {
  return {
    "grid-mode": settings.gridMode as string,
    "grid-size": settings.gridSize as number,
    "sub-grid": settings.subGridDivisions as number,
    "snap-grid": settings.snapToGrid as boolean,
    "snap-items": settings.snapToItems as boolean,
    "transform-mode": settings.transformMode as string,
    "selection-pivot": settings.selectionPivot as string,
    "allow-rotation": settings.allowRotation as boolean,
    "allow-resize": settings.allowResize as boolean,
    zoom: view.zoom,
    pan: [view.panX, view.panY],
  };
}

/* ------------------------------------------------------------------ */
/* The VECTOR scene profile                                            */
/* ------------------------------------------------------------------ */

/** The vector studio's element kinds: the board singleton + shapes. */
export const VECTOR_SCENE_KINDS: readonly SceneKindDescriptor[] = [
  {
    kind: "board",
    description: "The board singleton: viewport + board-wide settings (grid, snapping, pivots). Declaring it edits ONLY the listed properties.",
    identity: "singleton",
    props: boardSettingsProps(),
  },
  {
    kind: "shape",
    description: "A shape on the vector board. The element name is the shape id; center-based coordinates.",
    identity: "name",
    props: [
      { name: "type", type: "enum", values: ["circle", "rect", "triangle"], required: true, description: "The shape geometry." },
      { name: "at", type: "vector", length: 2, default: [0, 0], field: "x/y", description: "Center position [x, y]." },
      { name: "size", type: "vector", length: 2, default: [100, 80], field: "width/height", description: "Size [width, height] (negative = mirrored)." },
      { name: "rotation", type: "number", default: 0, description: "Rotation in degrees." },
      { name: "fill", type: "color", default: "#D9FF66", field: "color", description: "Solid fill color." },
      { name: "pivot", type: "vector", length: 2, default: [0.5, 0.5], field: "pivotX/pivotY", description: "Rotation/resize pivot relative to the bounding box." },
      { name: "min", type: "vector", length: 2, default: [0, 0], field: "minWidth/minHeight", description: "Minimum size [w, h] (0 = none)." },
      { name: "max", type: "vector", length: 2, default: [0, 0], field: "maxWidth/maxHeight", description: "Maximum size [w, h] (0 = none)." },
    ],
  },
];

/** Creates the vector scene store over a board foundation API. */
export function createVectorSceneStore(board: BoardFoundationApi): SceneStore {
  return {
    profileId: "vector",
    sceneName: "vector-board",

    kinds: () => VECTOR_SCENE_KINDS,

    elements: () => {
      const state = board.state();
      const out: SceneElement[] = [
        { kind: "board", name: null, props: settingsElementProps(state.settings as unknown as Record<string, unknown>, state.view) },
      ];
      for (const shape of state.items) {
        out.push({
          kind: "shape",
          name: shape.id,
          props: {
            type: shape.type,
            at: [shape.x, shape.y],
            size: [shape.width, shape.height],
            rotation: shape.rotation,
            fill: shape.color.toLowerCase(),
            pivot: [shape.pivotX, shape.pivotY],
            min: [shape.minWidth, shape.minHeight],
            max: [shape.maxWidth, shape.maxHeight],
          },
        });
      }
      return out;
    },

    apply: (changes) => {
      const outcomes: SceneChangeOutcome[] = [];
      for (const change of changes) {
        outcomes.push(applyVectorChange(board, change));
      }
      return outcomes;
    },
  };
}

/** Applies one vector scene change to the board foundation. */
function applyVectorChange(board: BoardFoundationApi, change: SceneChange): SceneChangeOutcome {
  const summary = `${change.kind}${change.name ? ` ${change.name}` : ""}`;
  if (change.kind === "board") {
    if (change.action === "remove") {
      return { action: "remove", kind: change.kind, name: change.name, ok: false, label: summary, error: "the board singleton cannot be removed" };
    }
    // create OR update — the singleton always exists, so both are patches
    const settingsPatch: Record<string, unknown> = {};
    let pan: [number, number] | null = null;
    let zoom: number | null = null;
    for (const [prop, value] of Object.entries(change.props)) {
      if (prop === "pan" && Array.isArray(value) && value.every((v) => typeof v === "number")) {
        pan = [value[0], value[1]];
      } else if (prop === "zoom" && typeof value === "number") zoom = value;
      else if (SETTINGS_FIELD[prop] != null) settingsPatch[SETTINGS_FIELD[prop]] = value;
    }
    if (Object.keys(settingsPatch).length > 0) board.setSettings(settingsPatch);
    if (pan != null) board.setView({ panX: pan[0], panY: pan[1] });
    if (zoom != null) board.setView({ zoom });
    return { action: "update", kind: change.kind, name: change.name, ok: true, label: `board settings (${Object.keys(change.props).join(", ")})` };
  }

  if (change.kind === "shape") {
    if (change.action === "create") {
      const result = board.addShape(shapeInputFromProps(change.name!, change.props));
      return result.ok
        ? { action: "create", kind: change.kind, name: change.name, ok: true, label: `created shape ${change.name}` }
        : { action: "create", kind: change.kind, name: change.name, ok: false, label: summary, error: result.error };
    }
    if (change.action === "update") {
      const result = board.patchShape(change.name!, shapePatchFromProps(change.props));
      return result.ok
        ? { action: "update", kind: change.kind, name: change.name, ok: true, label: `updated shape ${change.name} (${Object.keys(change.props).join(", ")})` }
        : { action: "update", kind: change.kind, name: change.name, ok: false, label: summary, error: result.error };
    }
    const result = board.removeShapes([change.name!]);
    return result.ok
      ? { action: "remove", kind: change.kind, name: change.name, ok: true, label: `removed shape ${change.name}` }
      : { action: "remove", kind: change.kind, name: change.name, ok: false, label: summary, error: result.error };
  }

  return { action: change.action, kind: change.kind, name: change.name, ok: false, label: summary, error: `unknown kind '${change.kind}'` };
}

/** Builds an AddShapeInput from a create-change's props. */
function shapeInputFromProps(id: string, props: Record<string, ScenePlainValue>) {
  return {
    id,
    type: props.type as "circle" | "rect" | "triangle" | undefined,
    at: props.at as [number, number] | undefined,
    size: props.size as [number, number] | undefined,
    rotation: props.rotation as number | undefined,
    fill: props.fill as string | undefined,
    pivot: props.pivot as [number, number] | undefined,
    min: props.min as [number, number] | undefined,
    max: props.max as [number, number] | undefined,
  };
}

/** Builds a ShapePatch from an update-change's props. */
function shapePatchFromProps(props: Record<string, ScenePlainValue>) {
  return {
    type: props.type as "circle" | "rect" | "triangle" | undefined,
    at: props.at as [number, number] | undefined,
    size: props.size as [number, number] | undefined,
    rotation: props.rotation as number | undefined,
    fill: props.fill as string | undefined,
    pivot: props.pivot as [number, number] | undefined,
    min: props.min as [number, number] | undefined,
    max: props.max as [number, number] | undefined,
  };
}

/* ------------------------------------------------------------------ */
/* The BUILDER scene profile                                           */
/* ------------------------------------------------------------------ */

/** Every payload key used across the builder kind registry. */
const BUILDER_PAYLOAD_KEYS: readonly string[] = [...new Set(BUILDER_KINDS.flatMap((def) => Object.keys(def.payload)))];

/** The builder's element kinds: the graph singleton, nodes and links. */
export function builderSceneKinds(): readonly SceneKindDescriptor[] {
  return [
    {
      kind: "graph",
      description: "The graph singleton: the node-graph viewport + its board settings.",
      identity: "singleton",
      props: boardSettingsProps(),
    },
    {
      kind: "node",
      description: "A builder node. The element name is the node id; `type` selects the builder kind (sockets + default payload come with it); payload keys (gap, contentType, …) are plain properties.",
      identity: "name",
      props: [
        { name: "type", type: "enum", values: BUILDER_KINDS.map((def) => def.kind), required: true, description: "The builder node kind (see the Node Palette)." },
        { name: "title", type: "string", field: "name", description: "The display name (defaults to the kind's label — printed only when it differs)." },
        { name: "at", type: "vector", length: 2, default: [0, 0], field: "x/y", description: "The node box's top-left corner [x, y]." },
        ...BUILDER_PAYLOAD_KEYS.map((key) => ({
          name: key,
          type: "any" as const,
          description: `Payload key of the node's kind (default comes from the kind registry).`,
        })),
      ],
    },
    {
      kind: "link",
      description: "A directed connection: an output socket feeding an input socket. Identified by its from/to endpoints — 'nodeId.socketId'.",
      identity: "props",
      identityProps: ["from", "to"],
      props: [
        { name: "from", type: "string", required: true, description: "Source endpoint 'nodeId.socketId'." },
        { name: "to", type: "string", required: true, description: "Target endpoint 'nodeId.socketId' (an input accepts ONE link)." },
      ],
    },
  ];
}

/** Creates the builder scene store over a node-graph foundation API. */
export function createBuilderSceneStore(graph: NodeGraphFoundationApi): SceneStore {
  return {
    profileId: "builder",
    sceneName: "application-graph",

    kinds: () => builderSceneKinds(),

    elements: () => {
      const state = graph.state();
      const out: SceneElement[] = [
        { kind: "graph", name: null, props: settingsElementProps(state.settings as unknown as Record<string, unknown>, state.view) },
      ];
      for (const node of state.nodes) {
        const props: Record<string, ScenePlainValue> = {
          type: node.kind,
          at: [node.x, node.y],
        };
        const def = builderKindOf(node.kind);
        if (node.name !== (def?.label ?? node.id)) props.title = node.name;
        for (const [key, value] of Object.entries(node.payload)) {
          const defaultValue = def?.payload[key];
          if (JSON.stringify(defaultValue) !== JSON.stringify(value)) props[key] = value;
        }
        out.push({ kind: "node", name: node.id, props });
      }
      for (const link of state.links) {
        out.push({
          kind: "link",
          name: null,
          props: {
            from: `${link.fromNodeId}.${link.fromSocket}`,
            to: `${link.toNodeId}.${link.toSocket}`,
          },
        });
      }
      return out;
    },

    apply: (changes) => {
      const outcomes: SceneChangeOutcome[] = [];
      for (const change of changes) {
        outcomes.push(applyBuilderChange(graph, change));
      }
      return outcomes;
    },
  };
}

/** Splits an endpoint "nodeId.socketId" at the LAST dot. */
function splitEndpoint(endpoint: string): { nodeId: string; socketId: string } | null {
  const dot = endpoint.lastIndexOf(".");
  if (dot <= 0 || dot === endpoint.length - 1) return null;
  return { nodeId: endpoint.slice(0, dot), socketId: endpoint.slice(dot + 1) };
}

/** Applies one builder scene change to the graph foundation. */
function applyBuilderChange(graph: NodeGraphFoundationApi, change: SceneChange): SceneChangeOutcome {
  const summary = `${change.kind}${change.name ? ` ${change.name}` : ""}`;

  if (change.kind === "graph") {
    if (change.action === "remove") {
      return { action: "remove", kind: change.kind, name: change.name, ok: false, label: summary, error: "the graph singleton cannot be removed" };
    }
    const settingsPatch: Record<string, unknown> = {};
    let pan: [number, number] | null = null;
    let zoom: number | null = null;
    for (const [prop, value] of Object.entries(change.props)) {
      if (prop === "pan" && Array.isArray(value) && value.every((v) => typeof v === "number")) {
        pan = [value[0], value[1]];
      } else if (prop === "zoom" && typeof value === "number") zoom = value;
      else if (SETTINGS_FIELD[prop] != null) settingsPatch[SETTINGS_FIELD[prop]] = value;
    }
    if (Object.keys(settingsPatch).length > 0) graph.setSettings(settingsPatch);
    if (pan != null) graph.setView({ panX: pan[0], panY: pan[1] });
    if (zoom != null) graph.setView({ zoom });
    return { action: "update", kind: change.kind, name: change.name, ok: true, label: `graph settings (${Object.keys(change.props).join(", ")})` };
  }

  if (change.kind === "node") {
    const id = change.name!;
    if (change.action === "create") {
      const kind = change.props.type as string;
      const def = builderKindOf(kind);
      if (!def) {
        return { action: "create", kind: change.kind, name: change.name, ok: false, label: summary, error: `unknown builder kind '${kind}'` };
      }
      const result = graph.addNode({
        id,
        kind,
        name: (change.props.title as string | undefined) ?? def.label,
        at: change.props.at as [number, number] | undefined,
        inputs: def.inputs.map((s) => ({ id: s.id, type: s.type, label: s.label })),
        outputs: def.outputs.map((s) => ({ id: s.id, type: s.type, label: s.label })),
        payload: payloadFromProps(def.payload, change.props),
      });
      return result.ok
        ? { action: "create", kind: change.kind, name: change.name, ok: true, label: `created node ${id} (${kind})` }
        : { action: "create", kind: change.kind, name: change.name, ok: false, label: summary, error: result.error };
    }
    if (change.action === "update") {
      let failed: string | null = null;
      const applied: string[] = [];
      if (change.props.type != null) {
        // re-typing a node swaps its sockets + payload defaults wholesale
        const def = builderKindOf(change.props.type as string);
        if (!def) {
          failed = `unknown builder kind '${String(change.props.type)}'`;
        } else {
          const node = graph.nodes().find((n) => n.id === id);
          if (!node) failed = `no node with id '${id}'`;
          else {
            graph.apply({
              type: "PatchNode",
              id,
              patch: {
                inputs: def.inputs.map((s) => ({ id: s.id, type: s.type, label: s.label })),
                outputs: def.outputs.map((s) => ({ id: s.id, type: s.type, label: s.label })),
                payload: { ...def.payload },
              },
            });
            applied.push("type");
          }
        }
      }
      if (change.props.title != null) {
        graph.setNodeName(id, change.props.title as string);
        applied.push("title");
      }
      const move = change.props.at as [number, number] | undefined;
      if (move != null) {
        graph.moveNodes([{ id, x: move[0], y: move[1] }]);
        applied.push("at");
      }
      const payloadPatch: Record<string, string | number | boolean | null> = {};
      for (const [key, value] of Object.entries(change.props)) {
        if (["type", "title", "at"].includes(key)) continue;
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null) {
          payloadPatch[key] = value;
        }
      }
      if (Object.keys(payloadPatch).length > 0) {
        graph.setNodePayload(id, payloadPatch);
        applied.push(...Object.keys(payloadPatch));
      }
      if (failed != null) {
        return { action: "update", kind: change.kind, name: change.name, ok: false, label: summary, error: failed };
      }
      return { action: "update", kind: change.kind, name: change.name, ok: true, label: `updated node ${id} (${applied.join(", ")})` };
    }
    const result = graph.removeNodes([id]);
    return result.ok
      ? { action: "remove", kind: change.kind, name: change.name, ok: true, label: `removed node ${id}` }
      : { action: "remove", kind: change.kind, name: change.name, ok: false, label: summary, error: result.error };
  }

  if (change.kind === "link") {
    const from = change.props.from as string | undefined;
    const to = change.props.to as string | undefined;
    if (change.action === "create") {
      if (!from || !to) {
        return { action: "create", kind: change.kind, name: null, ok: false, label: summary, error: "a link needs both from and to endpoints" };
      }
      const fromEndpoint = splitEndpoint(from);
      const toEndpoint = splitEndpoint(to);
      if (!fromEndpoint || !toEndpoint) {
        return { action: "create", kind: change.kind, name: null, ok: false, label: summary, error: "endpoints must look like 'nodeId.socketId'" };
      }
      const result = graph.connect({ from: fromEndpoint, to: toEndpoint });
      return result.ok
        ? { action: "create", kind: change.kind, name: null, ok: true, label: `connected ${from} -> ${to}` }
        : { action: "create", kind: change.kind, name: null, ok: false, label: summary, error: result.error };
    }
    if (!from || !to) {
      return { action: "remove", kind: change.kind, name: null, ok: false, label: summary, error: "a link needs both from and to endpoints" };
    }
    const link = graph.links().find((l) => `${l.fromNodeId}.${l.fromSocket}` === from && `${l.toNodeId}.${l.toSocket}` === to);
    if (!link) {
      return { action: "remove", kind: change.kind, name: null, ok: true, label: `link ${from} -> ${to} already absent` };
    }
    const result = graph.disconnect(link.id);
    return result.ok
      ? { action: "remove", kind: change.kind, name: null, ok: true, label: `disconnected ${from} -> ${to}` }
      : { action: "remove", kind: change.kind, name: null, ok: false, label: summary, error: result.error };
  }

  return { action: change.action, kind: change.kind, name: change.name, ok: false, label: summary, error: `unknown kind '${change.kind}'` };
}

/** Merges a kind's default payload with declared payload props. */
function payloadFromProps(
  defaults: Record<string, string | number | boolean>,
  props: Record<string, ScenePlainValue>,
): Record<string, string | number | boolean | null> {
  const payload: Record<string, string | number | boolean | null> = { ...defaults };
  for (const [key, value] of Object.entries(props)) {
    if (["type", "title", "at"].includes(key)) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null) {
      payload[key] = value;
    }
  }
  return payload;
}
