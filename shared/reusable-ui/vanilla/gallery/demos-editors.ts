/**
 * Reusable UI (vanilla) — Component-Demos Gallery: EDITORS & VIEWPORTS demos
 * ===========================================================================
 * The eight EDITOR demos: board, layers, track editor, node graph, effects
 * stack, table editor and the two world-3d views. Every demo mounts the
 * REAL reusable component over one of the domain-foundation state
 * factories (`createBoardState` / `createLayerTreeState` /
 * `createTimelineState` / `createNodeGraphState` / `createWorld3dState`),
 * seeded with enough canned content to look complete at ~300px wide.
 *
 * The static contexts follow the app's bridges exactly (application/
 * composition/web-application.ts): `getState()` returns a fresh clone,
 * `execute()` applies the foundation's `apply*Operation` and notifies
 * once, `mutate()` writes transient fields, and the id issuers bump the
 * authoritative counters — so the components stay fully functional
 * editors (drags, renames, reorders, reparenting, …) without any engine
 * or command pipeline behind them.
 *
 * Architecture position: shared/reusable-ui/vanilla/gallery (demo
 * assembly over the reusable editor components + domain foundations).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04
 * §12 (UI Interaction Lifecycle), §18 (UI Integration Contract).
 */

import { el } from "../docking/dom";
import { mountBoard } from "../board/board-view";
import type { BoardViewContext } from "../board/context";
import { mountLayersView } from "../layers/layers-view";
import type { LayerRowTemplate, LayersViewContext } from "../layers/context";
import { mountTrackEditor } from "../track-editor/track-editor-view";
import type { TrackEditorViewContext } from "../track-editor/context";
import { mountNodeGraph } from "../node-graph/node-graph-view";
import type { NodeGraphViewContext } from "../node-graph/context";
import { mountEffectsPanel } from "../effects/effects-panel";
import type {
  EffectKindDescriptor,
  EffectsPanelContext,
  EffectView,
} from "../effects/context";
import { mountTableEditor } from "../table-editor/table-editor-view";
import type {
  TableColumnView,
  TableEditorContext,
  TableMergeView,
  TableRowView,
} from "../table-editor/context";
import { mountViewport3D } from "../world-3d/viewport-3d";
import { mountSceneTree } from "../world-3d/scene-tree-view";
import type { SceneTreeContext, Viewport3dContext } from "../world-3d/context";
import {
  applyBoardOperation,
  boardErrorToString,
  cloneBoardState,
  createBoardState,
  createShape,
  nextShapeId,
  type BoardState,
} from "../../../domain-foundation/src/environments/canvas-2d/index";
import {
  applyLayerTreeOperation,
  cloneLayerTreeState,
  createLayerTreeState,
  layerTreeErrorToString,
  type LayerTreeOperation,
  type LayerTreeState,
} from "../../../domain-foundation/src/environments/layer-tree/index";
import {
  applyTimelineOperation,
  cloneTimelineState,
  createClip,
  createKeyframe,
  createTimelineState,
  createTrack,
  nextClipId,
  nextKeyframeId,
  nextTrackId,
  timelineErrorToString,
  type TimelineState,
} from "../../../domain-foundation/src/environments/animation-track/index";
import {
  applyNodeGraphOperation,
  cloneNodeGraphState,
  createNodeGraphState,
  nextLinkId,
  nextNodeId,
  nodeGraphErrorToString,
  socket,
  type GraphNode,
  type NodeGraphState,
} from "../../../domain-foundation/src/environments/node-graph/index";
import {
  applyWorld3dOperation,
  createSceneObject,
  createWorld3dState,
  type World3dState,
} from "../../../domain-foundation/src/environments/world-3d/index";
import { createNotifier, type ComponentDemo } from "./types";

// ─── Shared plumbing ──────────────────────────────────────────────────────────

/**
 * Append the demo wrapper to `host` and return its definite-height body
 * (a column-flex `.cg-demo` around a `.cg-fill`).
 */
function demoBody(host: HTMLElement): HTMLElement {
  const body = el("div", { class: "cg-fill" });
  host.appendChild(el("div", { class: "cg-demo" }, [body]));
  return body;
}

/** Standard demo dispose: stop the component, then clear the host. */
function clearOnDispose(host: HTMLElement, dispose: () => void): () => void {
  return () => {
    dispose();
    host.replaceChildren();
  };
}

/** A never-firing unsubscribe (for subscriptions the demos don't drive). */
const NEVER = (): (() => void) => (): void => undefined;

// ─── `board` — the 2D infinite-canvas board (canvas) ──────────────────────────

/** Build the seeded demo board: six shapes incl. one gradient-filled rect. */
function createDemoBoard(): BoardState {
  const state = createBoardState();
  const rect = createShape(state, "rect", -120, -45, 150, 110, 0, "#D9FF66");
  const circle = createShape(state, "circle", 85, -75, 95, 95, 0, "#B9A0FF");
  const triangle = createShape(state, "triangle", -40, 75, 120, 105, 0, "#8FE3A5");
  const gradientRect = createShape(state, "rect", 95, 65, 135, 95, 0, "#00ffa3");
  gradientRect.gradient = [
    { id: "gs1", position: 0, color: "#00ffa3" },
    { id: "gs2", position: 0.45, color: "#3f9cd6" },
    { id: "gs3", position: 1, color: "#6496ff" },
  ];
  gradientRect.shading = "linear";
  const smallCircle = createShape(state, "circle", -195, -110, 52, 52, 0, "#FF8787");
  const rotatedTriangle = createShape(state, "triangle", 210, -135, 90, 78, 24, "#FFAA40");
  state.items.push(rect, circle, triangle, gradientRect, smallCircle, rotatedTriangle);
  // A sane initial framing of the content bbox (zoomToFit on mount refines
  // it once the host has its layout box; this covers the zero-layout case).
  state.view = { panX: 146, panY: 129, zoom: 0.55 };
  return state;
}

const boardDemo: ComponentDemo = {
  id: "board",
  label: "Board",
  subtitle: "2D vector canvas — shapes, groups, gradients and live effect outlines",
  family: "editors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="3"/><path d="M17 6l3 5h-6z"/><rect x="7" y="15" width="10" height="4" rx="1"/></svg>`,
  canvas: true,
  minHeight: 260,
  mount(host) {
    const state = createDemoBoard();
    const notifier = createNotifier();
    const ctx: BoardViewContext = {
      getState: () => cloneBoardState(state),
      onStateChange: (cb) => notifier.subscribe(cb),
      execute: (op) => {
        const result = applyBoardOperation(state, op);
        if (result.ok) {
          notifier.notify();
          return { ok: true };
        }
        return { ok: false, error: boardErrorToString(result.error) };
      },
      mutate: (fn) => {
        fn(state);
        notifier.notify();
      },
      nextShapeId: () => nextShapeId(state),
    };
    const body = demoBody(host);
    let disposed = false;
    const dispose = mountBoard(ctx, body, (actions) => {
      // frame the seeded content once the host has its layout box
      if (!actions) return;
      requestAnimationFrame(() => {
        if (!disposed) actions.zoomToFit();
      });
    });
    return () => {
      disposed = true;
      dispose();
      host.replaceChildren();
    };
  },
};

// ─── `layers` — the ordered layer stack (DOM) ─────────────────────────────────

/** Build the seeded layer tree: one group with three leaves + one root leaf. */
function createDemoLayerTree(): LayerTreeState {
  const state = createLayerTreeState();
  state.nodes = [
    { id: "gr1", kind: "group", name: "Hero Group", parentId: null, expanded: true },
    { id: "ly2", kind: "layer", name: "Key Art", parentId: "gr1", expanded: true },
    { id: "ly3", kind: "layer", name: "Ink Lines", parentId: "gr1", expanded: true },
    { id: "ly4", kind: "layer", name: "Color Pass", parentId: "gr1", expanded: true },
    { id: "ly5", kind: "layer", name: "Background", parentId: null, expanded: true },
  ];
  state.nextId = 5;
  return state;
}

/** The minimal gallery row template: name + eye glyph (both row kinds). */
const EYE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;

function layerRowTemplate(): LayerRowTemplate {
  const eye = (): HTMLElement => {
    const button = el("button", {
      type: "button",
      class: "cg-ly-eye",
      "data-layer-action": "visibility",
      title: "Toggle visibility (decorative in the demo)",
      "aria-label": "Toggle visibility",
    });
    button.innerHTML = EYE_ICON;
    button.addEventListener("click", () => button.classList.toggle("cg-ly-eye-off"));
    return button;
  };
  return {
    renderLayerRow: (rowHost, node) => {
      rowHost.classList.add("cg-ly-row");
      rowHost.appendChild(el("span", { class: "cg-ly-name" }, [node.name]));
      rowHost.appendChild(eye());
    },
    renderGroupRow: (rowHost, node) => {
      rowHost.classList.add("cg-ly-row");
      rowHost.appendChild(el("span", { class: "cg-ly-name cg-ly-group" }, [node.name]));
      rowHost.appendChild(eye());
    },
  };
}

const layersDemo: ComponentDemo = {
  id: "layers",
  label: "Layers",
  subtitle: "Ordered layer stack with groups, visibility, locks and drag reordering",
  family: "editors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5" opacity="0.55"/><path d="M3 17.5l9 5 9-5" opacity="0.3"/></svg>`,
  canvas: false,
  mount(host) {
    const state = createDemoLayerTree();
    const notifier = createNotifier();
    const ctx: LayersViewContext = {
      getState: () => cloneLayerTreeState(state),
      onStateChange: (cb) => notifier.subscribe(cb),
      execute: (op: LayerTreeOperation) => {
        const result = applyLayerTreeOperation(state, op);
        if (result.ok) {
          notifier.notify();
          return { ok: true };
        }
        return { ok: false, error: layerTreeErrorToString(result.error) };
      },
      mutate: (fn) => {
        fn(state);
        notifier.notify();
      },
    };
    const dispose = mountLayersView(ctx, layerRowTemplate(), demoBody(host));
    return clearOnDispose(host, dispose);
  },
};

// ─── `track-editor` — the animation timeline (DOM) ────────────────────────────

/** Build the seeded timeline: two keyframe tracks + one clip track. */
function createDemoTimeline(): TimelineState {
  const state = createTimelineState();
  state.pixelsPerSecond = 44;

  const player = createTrack(state, "keyframe", "Player");
  player.owner = "Player";
  player.keyframes.push(
    createKeyframe(state, 0, 0, "x"),
    createKeyframe(state, 2.5, 40, "x"),
    createKeyframe(state, 5, 160, "x"),
    createKeyframe(state, 7.5, 90, "x"),
    createKeyframe(state, 1, 0, "rotation"),
    createKeyframe(state, 6, 180, "rotation"),
  );

  const heroCard = createTrack(state, "keyframe", "Hero Card");
  heroCard.owner = "Board";
  heroCard.keyframes.push(
    createKeyframe(state, 0, 120, "hue"),
    createKeyframe(state, 4, 40, "hue"),
    createKeyframe(state, 8, 120, "hue"),
    createKeyframe(state, 1, 1, "opacity"),
    createKeyframe(state, 6, 0.5, "opacity"),
  );

  const audio = createTrack(state, "clip", "Announce VO");
  audio.owner = "Audio";
  const intro = createClip(state, 0, 5.5, "Intro");
  intro.color = "#7DB8E8";
  const outro = createClip(state, 6, 10, "Outro");
  outro.color = "#8FE3A5";
  audio.clips.push(intro, outro);

  state.tracks.push(player, heroCard, audio);
  return state;
}

const trackEditorDemo: ComponentDemo = {
  id: "track-editor",
  label: "Track Editor",
  subtitle: "Animation timeline — tracks with prop groups, unit channels and keyframes",
  family: "editors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18"/><path d="M9 3v4M15 10v4M6 17v4"/></svg>`,
  canvas: false,
  mount(host) {
    const state = createDemoTimeline();
    const notifier = createNotifier();
    const ctx: TrackEditorViewContext = {
      getState: () => cloneTimelineState(state),
      onStateChange: (cb) => notifier.subscribe(cb),
      onPlayheadChange: (cb) => notifier.subscribe(cb),
      execute: (op) => {
        const result = applyTimelineOperation(state, op);
        if (result.ok) {
          notifier.notify();
          return { ok: true };
        }
        return { ok: false, error: timelineErrorToString(result.error) };
      },
      mutatePlayhead: (fn) => {
        fn(state);
        notifier.notify();
      },
      mutate: (fn) => {
        fn(state);
        notifier.notify();
      },
      nextTrackId: () => nextTrackId(state),
      nextKeyframeId: () => nextKeyframeId(state),
      nextClipId: () => nextClipId(state),
    };
    const dispose = mountTrackEditor(ctx, demoBody(host));
    return clearOnDispose(host, dispose);
  },
};

// ─── `node-graph` — the procedural graph editor (wraps the canvas board) ──────

/** Build the seeded graph: value → multiply → shape, with one fan-out. */
function createDemoGraph(): NodeGraphState {
  const state = createNodeGraphState();
  const value: GraphNode = {
    id: "nd1",
    kind: "value",
    name: "Value",
    x: -300,
    y: 20,
    inputs: [],
    outputs: [socket("value", "number", "Value")],
    payload: { value: 1.6 },
  };
  const multiply: GraphNode = {
    id: "nd2",
    kind: "math",
    name: "Multiply",
    x: -40,
    y: -20,
    inputs: [socket("a", "number", "A"), socket("b", "number", "B")],
    outputs: [socket("result", "number", "Result")],
    payload: { op: "multiply" },
  };
  const shape: GraphNode = {
    id: "nd3",
    kind: "shape",
    name: "Circle",
    x: 220,
    y: 80,
    inputs: [socket("scale", "number", "Scale")],
    outputs: [],
    payload: { shapeId: "ly2" },
  };
  state.nodes.push(value, multiply, shape);
  state.links.push(
    { id: "ln1", fromNodeId: "nd1", fromSocket: "value", toNodeId: "nd2", toSocket: "a" },
    { id: "ln2", fromNodeId: "nd1", fromSocket: "value", toNodeId: "nd2", toSocket: "b" },
    { id: "ln3", fromNodeId: "nd2", fromSocket: "result", toNodeId: "nd3", toSocket: "scale" },
  );
  state.nextId = 3;
  // A sane initial framing of the node cluster (zoomToFit on mount refines
  // it once the host has its layout box; this covers the zero-layout case).
  state.view = { panX: 125, panY: 60, zoom: 0.5 };
  return state;
}

const nodeGraphDemo: ComponentDemo = {
  id: "node-graph",
  label: "Node Graph",
  subtitle: "Procedural color-node graph wired to shapes — drive fills from nodes",
  family: "editors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="7" height="6" rx="1.4"/><rect x="14" y="14" width="7" height="6" rx="1.4"/><path d="M10 7c5 0 4 10 4 10" opacity="0.55"/></svg>`,
  canvas: true,
  mount(host) {
    const state = createDemoGraph();
    const notifier = createNotifier();
    const ctx: NodeGraphViewContext = {
      getState: () => cloneNodeGraphState(state),
      onStateChange: (cb) => notifier.subscribe(cb),
      execute: (op) => {
        const result = applyNodeGraphOperation(state, op);
        if (result.ok) {
          notifier.notify();
          return { ok: true };
        }
        return { ok: false, error: nodeGraphErrorToString(result.error) };
      },
      mutate: (fn) => {
        fn(state);
        notifier.notify();
      },
      nextNodeId: () => nextNodeId(state),
      nextLinkId: () => nextLinkId(state),
    };
    const body = demoBody(host);
    let disposed = false;
    const dispose = mountNodeGraph(ctx, body, (actions) => {
      if (!actions) return;
      requestAnimationFrame(() => {
        if (!disposed) actions.zoomToFit();
      });
    });
    return () => {
      disposed = true;
      dispose();
      host.replaceChildren();
    };
  },
};

// ─── `effects-stack` — the modifier/effect stack panel (DOM) ──────────────────

/** The demo's effect kinds: Array, Fisheye and Taper (pure descriptors). */
const DEMO_EFFECT_KINDS: readonly EffectKindDescriptor[] = [
  {
    kind: "array",
    label: "Array",
    glyph: "array",
    summary: (p) =>
      `${Math.round(p.count ?? 1)} copies, move ${Math.round(p.offsetX ?? 0)} / ${Math.round(
        p.offsetY ?? 0,
      )} px`,
    fields: [
      { key: "count", label: "Count", min: 1, max: 64, step: 1 },
      { key: "offsetX", label: "Offset X", step: 5, unit: "px" },
      { key: "offsetY", label: "Offset Y", step: 5, unit: "px" },
    ],
  },
  {
    kind: "fisheye",
    label: "Fisheye",
    glyph: "fisheye",
    summary: (p) =>
      `${(p.strength ?? 0) >= 0 ? "bulge" : "pinch"} ${Math.round(
        Math.abs(p.strength ?? 0) * 100,
      )}% within r=${Math.round(p.radius ?? 0)} px`,
    fields: [
      { key: "centerX", label: "Center X", step: 5, unit: "px" },
      { key: "centerY", label: "Center Y", step: 5, unit: "px" },
      { key: "radius", label: "Radius", min: 1, step: 5, unit: "px" },
      { key: "strength", label: "Strength", min: -1, max: 1, step: 0.01 },
    ],
  },
  {
    kind: "taper",
    label: "Taper",
    glyph: "array",
    summary: (p) =>
      `taper ${Math.round(p.angle ?? 0)}°, fade ${Math.round((p.fade ?? 0) * 100)}%`,
    fields: [
      { key: "angle", label: "Angle", min: 0, max: 90, step: 1, unit: "°" },
      { key: "fade", label: "Fade", min: 0, max: 1, step: 0.01 },
    ],
  },
];

const effectsStackDemo: ComponentDemo = {
  id: "effects-stack",
  label: "Effects Stack",
  subtitle: "Modifier and vector-effect stacks for the active object or shape",
  family: "editors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.4 5.2 5.6.7-4.2 3.9 1.2 5.6L12 15.6l-5 2.8 1.2-5.6L4 8.9l5.6-.7z"/></svg>`,
  canvas: false,
  mount(host) {
    // The demo's stack: one expanded + enabled Array, one collapsed
    // Fisheye and one disabled Taper (the add menu offers all three).
    const effects: EffectView[] = [
      {
        id: "fx1",
        kind: "array",
        enabled: true,
        expanded: true,
        index: 0,
        params: { count: 3, offsetX: 24, offsetY: 0 },
      },
      {
        id: "fx2",
        kind: "fisheye",
        enabled: true,
        expanded: false,
        index: 1,
        params: { centerX: 0, centerY: 0, radius: 90, strength: 0.35 },
      },
      {
        id: "fx3",
        kind: "taper",
        enabled: false,
        expanded: false,
        index: 2,
        params: { angle: 12, fade: 0.4 },
      },
    ];
    const ctx: EffectsPanelContext = {
      title: "Effects",
      commandPrefix: "demo.effect",
      kinds: DEMO_EFFECT_KINDS,
      getSubject: () => ({ id: "sh4", label: "Hero Card", typeLabel: "Rect" }),
      onSubjectChange: NEVER,
      getEffects: () => effects.map((e) => ({ ...e, params: { ...e.params } })),
      onEffectsChange: NEVER,
      // the demo has no command pipeline — intents are dropped by design
      runCommand: () => undefined,
    };
    const dispose = mountEffectsPanel(ctx, demoBody(host));
    return clearOnDispose(host, dispose);
  },
};

// ─── `table-editor` — the spreadsheet editor (DOM) ────────────────────────────

const tableEditorDemo: ComponentDemo = {
  id: "table-editor",
  label: "Table Editor",
  subtitle: "Excel-grade spreadsheet — range selection, merges, formulas and cell colors",
  family: "editors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16M15 4v16"/><rect x="9.8" y="10.8" width="10" height="4.6" rx="1" fill="currentColor" stroke="none" opacity="0.3"/></svg>`,
  canvas: false,
  mount(host) {
    // A 5-column × 6-row sprint grid with one formula cell (E3 sums the
    // Days column), two colored status cells and one merged Notes span.
    const columns: TableColumnView[] = [
      { id: "tc1", label: "Task", width: 96 },
      { id: "tc2", label: "Owner", width: 74 },
      { id: "tc3", label: "Days", width: 48 },
      { id: "tc4", label: "Status", width: 62 },
      { id: "tc5", label: "Notes", width: 92 },
    ];
    const rows: TableRowView[] = [
      { id: "tr1", label: "1", cells: ["Key art pass", "Layla", "8", "doing", "hero beat"] },
      { id: "tr2", label: "2", cells: ["Moodboard", "Mariam", "5", "done", "refs tagged"] },
      { id: "tr3", label: "3", cells: ["Rig cleanup", "Omar", "9", "todo", "=SUM(C1:C3)"] },
      { id: "tr4", label: "4", cells: ["UI port", "Art pod", "10", "doing", "12 components"] },
      { id: "tr5", label: "5", cells: ["Perf pass", "Yusuf", "6", "todo", "frame budget"] },
      { id: "tr6", label: "6", cells: ["Trailer cut", "Sara", "7", "done", "60s announce"] },
    ];
    const merges: TableMergeView[] = [{ rowId: "tr4", colIndex: 1, rowSpan: 3, colSpan: 1 }];
    const cellColors: Record<string, string> = {
      "tr2|3": "#a9e34b",
      "tr5|3": "#ffd43b",
    };
    let nextId = 6;
    const notifier = createNotifier();

    const ctx: TableEditorContext = {
      getColumns: () => columns.map((c) => ({ ...c })),
      getRows: () => rows.map((r) => ({ ...r, cells: [...r.cells] })),
      onStateChange: (cb) => notifier.subscribe(cb),
      setCell: (rowId, colIndex, value) => {
        const row = rows.find((r) => r.id === rowId);
        if (!row || colIndex < 0 || colIndex >= row.cells.length) return;
        row.cells[colIndex] = value;
        notifier.notify();
      },
      addRow: (afterId) => {
        nextId += 1;
        const cells = columns.map(() => "");
        const row: TableRowView = { id: `tr${nextId}`, label: String(rows.length + 1), cells };
        const at = afterId == null ? -1 : rows.findIndex((r) => r.id === afterId);
        if (at < 0) rows.push(row);
        else rows.splice(at + 1, 0, row);
        notifier.notify();
      },
      removeRow: (rowId) => {
        const at = rows.findIndex((r) => r.id === rowId);
        if (at < 0) return;
        rows.splice(at, 1);
        notifier.notify();
      },
      addColumn: (at, label) => {
        nextId += 1;
        const column: TableColumnView = { id: `tc${nextId}`, label, width: 90 };
        const index = at == null ? -1 : at;
        if (index < 0 || index > columns.length) columns.push(column);
        else columns.splice(index, 0, column);
        for (const row of rows) {
          if (index < 0 || index > row.cells.length) row.cells.push("");
          else row.cells.splice(index, 0, "");
        }
        notifier.notify();
      },
      removeColumn: (colIndex) => {
        if (colIndex < 0 || colIndex >= columns.length) return;
        columns.splice(colIndex, 1);
        for (const row of rows) row.cells.splice(colIndex, 1);
        notifier.notify();
      },
      renameColumn: (colIndex, label) => {
        const column = columns[colIndex];
        if (!column) return;
        column.label = label;
        notifier.notify();
      },
      resizeColumn: (colIndex, width) => {
        const column = columns[colIndex];
        if (!column) return;
        column.width = width;
        notifier.notify();
      },
      getMerges: () => merges.map((m) => ({ ...m })),
      mergeCells: (rowId, colIndex, rowSpan, colSpan) => {
        merges.push({ rowId, colIndex, rowSpan, colSpan });
        notifier.notify();
      },
      unmergeCells: (rowId, colIndex) => {
        const at = merges.findIndex(
          (m) => m.rowId === rowId && m.colIndex === colIndex,
        );
        if (at < 0) return;
        merges.splice(at, 1);
        notifier.notify();
      },
      getCellColors: () => ({ ...cellColors }),
      setCellColor: (cells, color) => {
        for (const cell of cells) {
          const key = `${cell.rowId}|${cell.colIndex}`;
          if (color == null) delete cellColors[key];
          else cellColors[key] = color;
        }
        notifier.notify();
      },
    };
    const dispose = mountTableEditor(ctx, demoBody(host));
    return clearOnDispose(host, dispose);
  },
};

// ─── `scene-3d` + `scene-tree` — the world-3d views ───────────────────────────

/** Build the seeded 3D world: a cube, a sphere and a light empty. */
function createDemoWorld(): World3dState {
  const world = createWorld3dState();
  const cube = createSceneObject("so1", "cube", "Cube", null);
  cube.transform = {
    position: { x: -2.2, y: 0, z: 1.1 },
    rotation: { x: 0, y: 18, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  };
  cube.color = "#B9A0FF";
  const sphere = createSceneObject("so2", "sphere", "Sphere", null);
  sphere.transform = {
    position: { x: 2.3, y: 0.6, z: 1 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  };
  sphere.size = { x: 2, y: 2, z: 2 };
  sphere.color = "#8FE3A5";
  const light = createSceneObject("so3", "empty", "Light", null);
  light.transform = {
    position: { x: 3.2, y: -3.2, z: 5.6 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  };
  light.color = "#ffd43b";
  world.objects.push(cube, sphere, light);
  world.nextId = 3;
  return world;
}

const scene3dDemo: ComponentDemo = {
  id: "scene-3d",
  label: "3D Viewport",
  subtitle: "Three.js scene viewport — grid floor, turntable camera, gizmos and picking",
  family: "editors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 3v9m0 0l8-4.5M12 12L4 7.5" opacity="0.6"/></svg>`,
  canvas: true,
  minHeight: 260,
  mount(host) {
    const world = createDemoWorld();
    const notifier = createNotifier();
    const ctx: Viewport3dContext = {
      getWorld: () => world,
      onWorldChange: (cb) => notifier.subscribe(cb),
      selectObjects: (ids, activeId) => {
        world.selectedIds = [...ids];
        world.activeId = activeId;
        notifier.notify();
      },
      setCamera: (camera) => {
        world.view = camera;
        notifier.notify();
      },
      runCommand: (commandId) => {
        // the demo has no command pipeline; deletion stays local
        if (commandId === "scene3d.delete-selected" && world.selectedIds.length > 0) {
          const result = applyWorld3dOperation(world, {
            type: "RemoveObjects",
            ids: [...world.selectedIds],
          });
          if (result.ok) {
            world.selectedIds = [];
            world.activeId = null;
            notifier.notify();
          }
        }
      },
      transformObject: (id, transform) => {
        const result = applyWorld3dOperation(world, { type: "SetTransform", id, transform });
        if (result.ok) notifier.notify();
      },
    };
    const dispose = mountViewport3D(ctx, demoBody(host));
    return clearOnDispose(host, dispose);
  },
};

const sceneTreeDemo: ComponentDemo = {
  id: "scene-tree",
  label: "Scene Tree",
  subtitle: "Outliner for 3D scene objects — parenting, visibility and tags",
  family: "editors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="3" width="8" height="6" rx="1.4"/><rect x="3" y="15" width="7" height="6" rx="1.4"/><rect x="14" y="15" width="7" height="6" rx="1.4"/><path d="M12 9v3M6.5 15v-1.5h11V15" opacity="0.6"/></svg>`,
  canvas: false,
  mount(host) {
    const world = createDemoWorld();
    const notifier = createNotifier();
    const ctx: SceneTreeContext = {
      getWorld: () => world,
      onWorldChange: (cb) => notifier.subscribe(cb),
      selectObjects: (ids, activeId) => {
        world.selectedIds = [...ids];
        world.activeId = activeId;
        notifier.notify();
      },
      runCommand: (commandId, data) => {
        // The demo's local command pipeline: the outliner's rename /
        // visibility / expansion / reparent intents apply straight through
        // the foundation's operations.
        const payload = (data ?? {}) as Record<string, unknown>;
        if (commandId === "scene3d.rename" && typeof payload.id === "string") {
          const result = applyWorld3dOperation(world, {
            type: "RenameObject",
            id: payload.id,
            name: String(payload.name ?? ""),
          });
          if (result.ok) notifier.notify();
          return;
        }
        if (commandId === "scene3d.toggle-visibility" && typeof payload.id === "string") {
          const object = world.objects.find((o) => o.id === payload.id);
          if (!object) return;
          const result = applyWorld3dOperation(world, {
            type: "SetVisible",
            id: object.id,
            visible: !object.visible,
          });
          if (result.ok) notifier.notify();
          return;
        }
        if (commandId === "scene3d.set-expanded" && typeof payload.id === "string") {
          const result = applyWorld3dOperation(world, {
            type: "SetExpanded",
            id: payload.id,
            expanded: payload.expanded === true,
          });
          if (result.ok) notifier.notify();
          return;
        }
        if (commandId === "scene3d.reparent" && typeof payload.objectId === "string") {
          const parentId =
            typeof payload.parentId === "string" ? payload.parentId : null;
          const result = applyWorld3dOperation(world, {
            type: "ReparentObjects",
            ids: [payload.objectId],
            parentId,
          });
          if (result.ok) notifier.notify();
        }
      },
    };
    const dispose = mountSceneTree(ctx, demoBody(host));
    return clearOnDispose(host, dispose);
  },
};

/** The EDITORS family demos, in gallery display order. */
export const EDITOR_DEMOS: readonly ComponentDemo[] = [
  boardDemo,
  layersDemo,
  trackEditorDemo,
  nodeGraphDemo,
  effectsStackDemo,
  tableEditorDemo,
  scene3dDemo,
  sceneTreeDemo,
];
