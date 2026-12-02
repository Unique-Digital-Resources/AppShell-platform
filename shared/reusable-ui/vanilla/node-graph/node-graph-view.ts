/**
 * Reusable UI (vanilla) — Node-Graph View
 * ==========================================
 * A Blender / Godot / Unreal style graph-nodes editor as a factory-function
 * component in the docking house style (closures, not a class). The graph
 * is an infinite pannable / zoomable canvas that MOUNTS THE BOARD UI
 * COMPONENT (`mountBoard`) as its WRAPPER PARENT — the board provides the
 * themed background + dots/lines grid viewport (the graph's own
 * `view`/`settings` state, modeled on the canvas-2d foundation), while
 * this component layers the graph content on top:
 *
 *   - `.ng-viewport` (absolute, covers the board) with:
 *       · `svg.ng-links`  — bezier link paths in graph space (one <g> share
 *         of the viewport transform; strokes stay hairline via
 *         vector-effect="non-scaling-stroke");
 *       · `.ng-nodes`     — the DOM node layer (CSS transform =
 *         translate(pan) scale(zoom)); each node is a positioned card with
 *         a draggable header + socket rows.
 *
 * State architecture — CONTEXT-DRIVEN (`NodeGraphViewContext`), like the
 * board / track editor:
 *   - all reads come from `ctx.getState()` (fresh clone per render);
 *   - completed gestures commit exactly ONE operation through `ctx.execute`
 *     (node drag → MoveNodes, link drop → AddLink, delete → RemoveNodes +
 *     RemoveLinks, nudges → MoveNodes);
 *   - pan / zoom are transient and flow through `ctx.mutate` (NO history
 *     entries) — the mutation notifies this view AND the wrapped board so
 *     both layers re-render in lockstep.
 *
 * Gestures (all through `trackMouseDrag`; non-mouseup endings are
 * discarded and redraw from state):
 *   - middle-drag or space+left-drag → pan;  wheel → zoom toward cursor;
 *   - left-drag on a node (away from interactive row content) → move the
 *     node (or the whole selection when the node was already selected);
 *     live DOM preview, ONE MoveNodes commit on release;
 *   - left-drag from an OUTPUT socket → link drag with a bezier preview
 *     and compatible input sockets highlighted; drop near an input →
 *     AddLink (replaces an existing link there — DCC semantics);
 *   - left-drag on empty canvas → rubber-band node selection;
 *   - click a link path → select it; alt-click a link (or an occupied
 *     input socket) → disconnect;
 *   - Delete/Backspace → remove selected links + removable nodes (the
 *     template's `isNodeRemovable` gates derived nodes); arrows nudge the
 *     selected nodes (Shift = ×10); Escape clears the selection.
 *
 * Node body content is app territory: the component renders the structural
 * boxes + socket dots + labels from the model (or the template's
 * `nodeRows` layout), while the app template injects specialized row
 * content / header extras. Interactive elements inside rows never start a
 * node drag.
 *
 * Architecture position: shared/reusable-ui/vanilla/node-graph (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/node-graph.css";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  type GraphLink,
  type GraphNode,
  type NodeGraphState,
  type NodeSocket,
} from "@shared/domain-foundation";
import type { NodeGraphViewContext, NodeRowSpec } from "./context";
import { mountBoard } from "../board/board-view";
import type { BoardViewContext } from "../board/context";
import { applyStyles, el, trackMouseDrag, type MouseDragSession } from "../docking/dom";

// --------------------------------------------------------------------------
// Layout constants (graph units unless noted)
// --------------------------------------------------------------------------

/** Node card width (matches the foundation's DEFAULT_NODE_WIDTH). */
const NODE_W = 180;
/** Node header height. */
const HEADER_H = 30;
/** One socket row's height. */
const ROW_H = 26;
/** Body padding above the first / below the last row. */
const BODY_PAD = 6;
/** Socket dot diameter (screen px at zoom 1 — scales with the layer). */
const SOCKET_D = 11;
/** Drop radius around an input socket while link-dragging (graph units + zoom term). */
const LINK_DROP_RADIUS = 16;

/** Interactive selectors that must never start a node drag. */
const INTERACTIVE = "button, input, select, textarea, a, [contenteditable], [data-ng-static]";

/** Compute a node's total height from its row count. */
function nodeHeight(rows: readonly NodeRowSpec[]): number {
  return HEADER_H + BODY_PAD * 2 + rows.length * ROW_H;
}

/** Bezier link path between two graph-space points (source on the right
 *  edge of its node, target on the left edge of its node). */
function linkPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(30, Math.min(160, Math.abs(x2 - x1) * 0.5));
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

// --------------------------------------------------------------------------
// Component
// --------------------------------------------------------------------------

/** Imperative actions exposed to the embedding application via `onReady`. */
export interface NodeGraphActions {
  /** Fit the view to every node (identity view when the graph is empty). */
  zoomToFit(): void;
  /** The graph-space point at the center of the viewport (where commands
   *  place new nodes). */
  viewCenter(): { x: number; y: number };
  /** Clear the selection (transient). */
  clearSelection(): void;
  /** The currently selected node ids (view-local state, live snapshot). */
  getSelectedNodeIds(): string[];
  /** Subscribe to SELECTION changes (click / rubber band / Escape / delete).
   *  Returns the unsubscribe function. */
  onSelectionChange(cb: () => void): () => void;
}

/**
 * Mount the node-graph editor into `host` (a docking panel body or any
 * block container). Returns a dispose function that cancels the pending
 * render frame, unmounts the wrapped board, ends any active drag session,
 * unsubscribes the view context, clears the host and reports
 * `onReady(null)`.
 */
export function mountNodeGraph(
  ctx: NodeGraphViewContext,
  host: HTMLElement,
  onReady?: (actions: NodeGraphActions | null) => void,
): () => void {
  // ---- lifecycle ----
  let destroyed = false;
  let renderScheduled = false;
  let rafId: number | null = null;
  let dragSession: MouseDragSession | null = null;
  let disposeBoard: (() => void) | null = null;

  // ---- view-local input state ----
  /** Selected node ids + link ids (view state — the domain has none). */
  const selectedNodes = new Set<string>();
  const selectedLinks = new Set<string>();
  /** Selection-change listeners (the actions' onSelectionChange feed). */
  const selectionListeners = new Set<() => void>();
  /** Notify the selection listeners (call after EVERY selection mutation). */
  const notifySelection = (): void => {
    for (const cb of [...selectionListeners]) cb();
  };
  let spaceDown = false;
  /** Socket endpoint registry from the last render: "nodeId:socketId" →
   *  { x, y } in GRAPH space (input entries keyed "nodeId:>socketId",
   *  outputs "nodeId:<socketId"). */
  const socketPos = new Map<string, { x: number; y: number; type: string }>();
  /** Node id → rendered element + row layout (for drag previews). */
  const nodeEls = new Map<string, { el: HTMLElement; rows: NodeRowSpec[] }>();
  /** The SVG <g> carrying the viewport transform for links. */
  let linkGroup: SVGGElement | null = null;

  // ---- DOM (the wrapper is ours; the host's own classes are never touched) ----
  const root = el("div", {
    class: "ng-root",
    tabindex: "0",
    role: "group",
    "aria-label": "Node graph. Drag nodes to move, drag from output sockets to connect, Space or middle-drag to pan, scroll to zoom.",
  });
  const boardHost = el("div", { class: "ng-board-host" });
  const viewport = el("div", { class: "ng-viewport" });
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "ng-links");
  svg.setAttribute("aria-hidden", "true");
  linkGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
  svg.appendChild(linkGroup);
  const nodesLayer = el("div", { class: "ng-nodes" });
  const rubberBand = el("div", { class: "ng-rubber-band", "aria-hidden": "true" });
  rubberBand.style.display = "none";
  viewport.append(svg, nodesLayer, rubberBand);
  root.append(boardHost, viewport);
  applyStyles(root, { width: "100%", height: "100%" });
  host.replaceChildren(root);

  // --------------------------------------------------------------------
  // The WRAPPER PARENT — the board UI component
  // --------------------------------------------------------------------
  // The board renders the themed background + grid from the GRAPH's own
  // view/settings (canvas-2d types reused by the node-graph foundation).
  // Items are always empty — the board is the environment layer, the graph
  // layers its nodes/links on top. Pan/zoom are driven by THIS component's
  // gestures through ctx.mutate; the board follows via the shared
  // subscription below (it never receives pointer events itself).

  /** Synthesize a board state over the graph viewport fields. */
  const boardStateOf = (s: NodeGraphState) => ({
    items: [],
    selectedIds: [] as string[],
    view: { ...s.view },
    settings: { ...s.settings },
    nextId: 0,
  });

  const boardCtx: BoardViewContext = {
    getState: () => boardStateOf(ctx.getState()),
    onStateChange: (cb) => ctx.onStateChange(cb),
    execute: () => ({ ok: false, error: "the board wrapper is display-only" }),
    mutate: (fn) => {
      ctx.mutate((s) => {
        const board = boardStateOf(s);
        fn(board);
        s.view = board.view;
        s.settings = board.settings;
      });
    },
    nextShapeId: () => "ng-unused",
  };

  try {
    disposeBoard = mountBoard(boardCtx, boardHost);
  } catch {
    disposeBoard = null; // canvas unavailable — the grid layer is skipped
  }

  // --------------------------------------------------------------------
  // Coordinate helpers
  // --------------------------------------------------------------------

  /** screen px (viewport-relative) → graph space. */
  const screenToGraph = (sx: number, sy: number): { x: number; y: number } => {
    const rect = viewport.getBoundingClientRect();
    const s = ctx.getState();
    return {
      x: (sx - rect.left - s.view.panX) / s.view.zoom,
      y: (sy - rect.top - s.view.panY) / s.view.zoom,
    };
  };

  /** Graph-space → screen px (viewport-relative). */
  const graphToScreen = (x: number, y: number): { x: number; y: number } => {
    const s = ctx.getState();
    return { x: x * s.view.zoom + s.view.panX, y: y * s.view.zoom + s.view.panY };
  };

  /** The node's rows (template layout or the default inputs-then-outputs). */
  const rowsOf = (node: GraphNode): NodeRowSpec[] => {
    const custom = ctx.nodeTemplate?.nodeRows?.(node);
    if (custom) return custom;
    const rows: NodeRowSpec[] = [];
    for (const s of node.inputs) rows.push({ key: `in:${s.id}`, label: s.label, input: s.id });
    for (const s of node.outputs) rows.push({ key: `out:${s.id}`, label: s.label, output: s.id });
    return rows;
  };

  /** Socket registry key ("nodeId:>in" inputs / "nodeId:<out" outputs). */
  const inKey = (nodeId: string, socketId: string) => `${nodeId}:>${socketId}`;
  const outKey = (nodeId: string, socketId: string) => `${nodeId}:<${socketId}`;

  /** Recompute the socket endpoint registry from the current state. */
  const rebuildSocketRegistry = (): void => {
    socketPos.clear();
    for (const node of ctx.getState().nodes) {
      const rows = rowsOf(node);
      rows.forEach((row, i) => {
        const y = node.y + HEADER_H + BODY_PAD + i * ROW_H + ROW_H / 2;
        if (row.input != null) {
          const sock = node.inputs.find((s) => s.id === row.input);
          if (sock) socketPos.set(inKey(node.id, row.input), { x: node.x, y, type: sock.type });
        }
        if (row.output != null) {
          const sock = node.outputs.find((s) => s.id === row.output);
          if (sock) socketPos.set(outKey(node.id, row.output), { x: node.x + NODE_W, y, type: sock.type });
        }
      });
    }
  };

  /** The input socket ids that are connected (for styling). */
  const connectedInputs = (): Set<string> => {
    const out = new Set<string>();
    for (const link of ctx.getState().links) out.add(inKey(link.toNodeId, link.toSocket));
    return out;
  };

  const socketOfInput = (nodeId: string, socketId: string): NodeSocket | null =>
    ctx.getState().nodes.find((n) => n.id === nodeId)?.inputs.find((s) => s.id === socketId) ?? null;

  const socketOfOutput = (nodeId: string, socketId: string): NodeSocket | null =>
    ctx.getState().nodes.find((n) => n.id === nodeId)?.outputs.find((s) => s.id === socketId) ?? null;

  // --------------------------------------------------------------------
  // Rendering (wholesale rebuild; gestures keep live previews)
  // --------------------------------------------------------------------

  const scheduleRender = (): void => {
    if (destroyed || renderScheduled) return;
    renderScheduled = true;
    rafId = requestAnimationFrame(() => {
      renderScheduled = false;
      rafId = null;
      if (!destroyed) render();
    });
  };

  const render = (): void => {
    const state = ctx.getState();
    const { panX, panY, zoom } = state.view;
    // viewport transform: DOM layer via CSS, links via the SVG transform
    applyStyles(nodesLayer, {
      transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
    });
    linkGroup?.setAttribute("transform", `translate(${panX} ${panY}) scale(${zoom})`);

    // ---- nodes ----
    nodesLayer.replaceChildren();
    nodeEls.clear();
    const connected = connectedInputs();
    for (const node of state.nodes) {
      const rows = rowsOf(node);
      const card = el("div", {
        class: "ng-node" + (selectedNodes.has(node.id) ? " ng-selected" : ""),
        "data-ng-node": node.id,
        role: "group",
        "aria-label": `${node.name} (${node.kind} node)`,
      });
      applyStyles(card, { left: `${node.x}px`, top: `${node.y}px`, width: `${NODE_W}px` });

      // header (drag handle)
      const header = el("div", { class: "ng-node-header" });
      header.appendChild(el("span", { class: "ng-node-kind" }, [node.kind]));
      header.appendChild(el("span", { class: "ng-node-title" }, [node.name]));
      ctx.nodeTemplate?.renderHeaderExtras?.(node, header);
      card.appendChild(header);

      // body (socket rows)
      const body = el("div", { class: "ng-node-body" });
      if (rows.length > 0) {
        rows.forEach((row) => {
          const rowEl = el("div", { class: "ng-row", "data-ng-row": row.key });
          if (row.input != null) {
            const connectedNow = connected.has(inKey(node.id, row.input));
            rowEl.appendChild(
              el("span", {
                class: "ng-socket ng-in" + (connectedNow ? " ng-connected" : ""),
                "data-ng-socket": "in",
                "data-node": node.id,
                "data-socket": row.input,
                title: `input ${row.label}`,
              }),
            );
          }
          rowEl.appendChild(el("span", { class: "ng-row-label" }, [row.label]));
          const content = el("span", { class: "ng-row-content" });
          ctx.nodeTemplate?.renderRowContent?.(node, row, content);
          rowEl.appendChild(content);
          if (row.output != null) {
            const connectedNow = state.links.some(
              (l) => l.fromNodeId === node.id && l.fromSocket === row.output,
            );
            rowEl.appendChild(
              el("span", {
                class: "ng-socket ng-out" + (connectedNow ? " ng-connected" : ""),
                "data-ng-socket": "out",
                "data-node": node.id,
                "data-socket": row.output,
                title: `output ${row.label}`,
              }),
            );
          }
          body.appendChild(rowEl);
        });
      } else {
        body.appendChild(el("div", { class: "ng-row ng-row-empty" }, ["—"]));
      }
      card.appendChild(body);
      nodesLayer.appendChild(card);
      nodeEls.set(node.id, { el: card, rows });
    }
    rebuildSocketRegistry();

    // ---- links ----
    if (linkGroup) {
      linkGroup.replaceChildren();
      for (const link of state.links) {
        const from = socketPos.get(outKey(link.fromNodeId, link.fromSocket));
        const to = socketPos.get(inKey(link.toNodeId, link.toSocket));
        if (!from || !to) continue;
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("class", "ng-link" + (selectedLinks.has(link.id) ? " ng-link-selected" : ""));
        path.setAttribute("d", linkPath(from.x, from.y, to.x, to.y));
        path.setAttribute("vector-effect", "non-scaling-stroke");
        path.dataset.link = link.id;
        path.dataset.fromNode = link.fromNodeId;
        path.dataset.fromSocket = link.fromSocket;
        path.dataset.toNode = link.toNodeId;
        path.dataset.toSocket = link.toSocket;
        linkGroup.appendChild(path);
      }
    }
  };

  // --------------------------------------------------------------------
  // Link geometry updates during gestures (no state writes)
  // --------------------------------------------------------------------

  /** Redraw every link path against LIVE node positions (drag preview):
   *  endpoints shift by each dragged node's offset, everything else keeps
   *  the last-rendered registry. */
  const redrawLinksWithNodeOffsets = (
    offsets: Map<string, { dx: number; dy: number }>,
  ): void => {
    if (!linkGroup) return;
    const live = new Map(socketPos);
    for (const [key, point] of live) {
      const nodeId = key.slice(0, key.indexOf(":"));
      const off = offsets.get(nodeId);
      if (off) live.set(key, { ...point, x: point.x + off.dx, y: point.y + off.dy });
    }
    for (const path of Array.from(linkGroup.children) as SVGPathElement[]) {
      const from = live.get(outKey(path.dataset.fromNode!, path.dataset.fromSocket!));
      const to = live.get(inKey(path.dataset.toNode!, path.dataset.toSocket!));
      if (!from || !to) continue;
      path.setAttribute("d", linkPath(from.x, from.y, to.x, to.y));
    }
  };

  // --------------------------------------------------------------------
  // Gestures
  // --------------------------------------------------------------------

  /** PAN (middle button or space+left): transient view mutation per move. */
  const startPan = (e: MouseEvent): void => {
    let lastX = e.clientX;
    let lastY = e.clientY;
    viewport.style.cursor = "grabbing";
    dragSession = trackMouseDrag({
      move: (ev) => {
        const dx = ev.clientX - lastX;
        const dy = ev.clientY - lastY;
        lastX = ev.clientX;
        lastY = ev.clientY;
        ctx.mutate((s) => {
          s.view.panX += dx;
          s.view.panY += dy;
        });
      },
      end: () => {
        viewport.style.cursor = spaceDown ? "grab" : "default";
        dragSession = null;
      },
    });
  };

  /** ZOOM toward the cursor (wheel). */
  const zoomAt = (clientX: number, clientY: number, factor: number): void => {
    const rect = viewport.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    ctx.mutate((s) => {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, s.view.zoom * factor));
      const k = next / s.view.zoom;
      s.view.panX = cx - (cx - s.view.panX) * k;
      s.view.panY = cy - (cy - s.view.panY) * k;
      s.view.zoom = next;
    });
  };

  /** NODE DRAG: live DOM preview, ONE MoveNodes commit on release. */
  const startNodeDrag = (e: MouseEvent, nodeId: string): void => {
    const state = ctx.getState();
    const node = state.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    // dragging an unselected node drags just it; a selected node drags the
    // whole selection
    const dragIds =
      selectedNodes.has(nodeId) ? [...selectedNodes] : [nodeId];
    const starts = new Map<string, { x: number; y: number }>();
    for (const id of dragIds) {
      const n = state.nodes.find((m) => m.id === id);
      if (n) starts.set(id, { x: n.x, y: n.y });
    }
    const startGraph = screenToGraph(e.clientX, e.clientY);
    let moved = false;
    const offsets = new Map<string, { dx: number; dy: number }>();

    dragSession = trackMouseDrag({
      move: (ev) => {
        const p = screenToGraph(ev.clientX, ev.clientY);
        let dx = p.x - startGraph.x;
        let dy = p.y - startGraph.y;
        if (!moved && Math.abs(dx) < 2 / state.view.zoom && Math.abs(dy) < 2 / state.view.zoom) return;
        moved = true;
        offsets.clear();
        for (const [id, s0] of starts) {
          offsets.set(id, { dx, dy });
          const entry = nodeEls.get(id);
          if (entry) {
            applyStyles(entry.el, {
              left: `${s0.x + dx}px`,
              top: `${s0.y + dy}px`,
            });
          }
        }
        redrawLinksWithNodeOffsets(offsets);
      },
      end: (reason) => {
        dragSession = null;
        if (reason !== "mouseup" || !moved) {
          // click, not drag → selection (shift toggles)
          if (reason === "mouseup") {
            if (e.shiftKey) {
              if (selectedNodes.has(nodeId)) selectedNodes.delete(nodeId);
              else selectedNodes.add(nodeId);
            } else {
              selectedNodes.clear();
              selectedLinks.clear();
              selectedNodes.add(nodeId);
            }
            notifySelection();
            render();
          } else {
            render(); // discarded gesture — restore from state
          }
          return;
        }
        const moves = [] as Array<{ id: string; x: number; y: number }>;
        for (const [id, s0] of starts) {
          const off = offsets.get(id);
          if (off) moves.push({ id, x: Math.round((s0.x + off.dx) * 100) / 100, y: Math.round((s0.y + off.dy) * 100) / 100 });
        }
        ctx.execute({ type: "MoveNodes", moves });
      },
    });
  };

  /** RUBBER BAND on empty canvas: select intersecting nodes. */
  const startRubberBand = (e: MouseEvent): void => {
    const rect = viewport.getBoundingClientRect();
    const x0 = e.clientX - rect.left;
    const y0 = e.clientY - rect.top;
    let x1 = x0;
    let y1 = y0;
    let active = false;
    const baseSelection = e.shiftKey ? new Set(selectedNodes) : new Set<string>();

    const update = (): void => {
      const left = Math.min(x0, x1);
      const top = Math.min(y0, y1);
      const w = Math.abs(x1 - x0);
      const h = Math.abs(y1 - y0);
      applyStyles(rubberBand, {
        display: active ? "block" : "none",
        left: `${left}px`,
        top: `${top}px`,
        width: `${w}px`,
        height: `${h}px`,
      });
      // intersect nodes (screen-space boxes)
      const next = new Set(baseSelection);
      if (active) {
        for (const node of ctx.getState().nodes) {
          const p = graphToScreen(node.x, node.y);
          const wpx = NODE_W * ctx.getState().view.zoom;
          const hpx = nodeHeight(rowsOf(node)) * ctx.getState().view.zoom;
          if (p.x < left + w && p.x + wpx > left && p.y < top + h && p.y + hpx > top) {
            next.add(node.id);
          }
        }
      }
      let changed = next.size !== selectedNodes.size;
      if (!changed) for (const id of next) if (!selectedNodes.has(id)) { changed = true; break; }
      if (changed) {
        selectedNodes.clear();
        for (const id of next) selectedNodes.add(id);
        for (const [id, entry] of nodeEls) {
          entry.el.classList.toggle("ng-selected", selectedNodes.has(id));
        }
        notifySelection();
      }
    };

    dragSession = trackMouseDrag({
      move: (ev) => {
        x1 = ev.clientX - rect.left;
        y1 = ev.clientY - rect.top;
        if (!active && Math.hypot(x1 - x0, y1 - y0) > 3) active = true;
        update();
      },
      end: (reason) => {
        dragSession = null;
        rubberBand.style.display = "none";
        if (reason !== "mouseup" || !active) {
          // plain click on empty canvas → clear selection
          selectedNodes.clear();
          selectedLinks.clear();
          notifySelection();
          render();
        }
      },
    });
  };

  /** LINK DRAG from an output socket: bezier preview + AddLink on drop. */
  const startLinkDrag = (e: MouseEvent, fromNodeId: string, fromSocket: string): void => {
    const state = ctx.getState();
    const fromSock = socketOfOutput(fromNodeId, fromSocket);
    if (!fromSock || !linkGroup) return;
    const from = socketPos.get(outKey(fromNodeId, fromSocket));
    if (!from) return;

    // preview path + highlight compatible inputs
    const preview = document.createElementNS("http://www.w3.org/2000/svg", "path");
    preview.setAttribute("class", "ng-link ng-link-preview");
    preview.setAttribute("vector-effect", "non-scaling-stroke");
    linkGroup.appendChild(preview);

    // compatible targets: every input socket of the same type (occupied
    // inputs get REPLACED on drop; cycles are rejected by the domain)
    const targetKeys: string[] = [];
    for (const node of state.nodes) {
      for (const sock of node.inputs) {
        if (sock.type === fromSock.type && socketPos.has(inKey(node.id, sock.id))) {
          targetKeys.push(inKey(node.id, sock.id));
        }
      }
    }
    for (const [id, entry] of nodeEls) {
      for (const row of entry.rows) {
        if (row.input == null) continue;
        const sock = socketOfInput(id, row.input);
        if (sock?.type === fromSock.type) {
          entry.el
            .querySelector(`[data-ng-socket="in"][data-socket="${row.input}"]`)
            ?.classList.add("ng-target");
        }
      }
    }
    viewport.style.cursor = "crosshair";

    let dropKey: string | null = null;
    dragSession = trackMouseDrag({
      move: (ev) => {
        const p = screenToGraph(ev.clientX, ev.clientY);
        preview.setAttribute("d", linkPath(from.x, from.y, p.x, p.y));
        // nearest compatible input within radius
        dropKey = null;
        let best = LINK_DROP_RADIUS / Math.max(0.2, state.view.zoom);
        for (const key of targetKeys) {
          const point = socketPos.get(key);
          if (!point) continue;
          const d = Math.hypot(point.x - p.x, point.y - p.y);
          if (d < best) {
            best = d;
            dropKey = key;
          }
        }
        // focus ring on the current drop target
        for (const [id, entry] of nodeEls) {
          for (const row of entry.rows) {
            if (row.input == null) continue;
            const dot = entry.el.querySelector(`[data-ng-socket="in"][data-socket="${row.input}"]`);
            if (!dot) continue;
            dot.classList.toggle("ng-drop", dropKey === inKey(id, row.input));
          }
        }
      },
      end: (reason) => {
        dragSession = null;
        preview.remove();
        viewport.style.cursor = "default";
        render(); // clears target/drop highlights + preview
        if (reason !== "mouseup" || dropKey == null) return;
        const [toNodeId, toSocket] = dropKey.split(":>");
        const link: GraphLink = {
          id: ctx.nextLinkId(),
          fromNodeId,
          fromSocket,
          toNodeId,
          toSocket,
        };
        ctx.execute({ type: "AddLink", link });
      },
    });
  };

  /** Resolve a socket dot element under an event target. */
  const socketFromTarget = (target: EventTarget | null): { node: string; socket: string; side: "in" | "out" } | null => {
    const el2 = target instanceof Element ? target.closest("[data-ng-socket]") : null;
    if (!el2) return null;
    const side = el2.getAttribute("data-ng-socket");
    if (side !== "in" && side !== "out") return null;
    return {
      node: el2.getAttribute("data-node") ?? "",
      socket: el2.getAttribute("data-socket") ?? "",
      side,
    };
  };

  // ---- pointer input (the viewport layer covers the board wrapper) ----
  const onMouseDown = (e: MouseEvent): void => {
    root.focus({ preventScroll: true });
    // pan: middle button, or space+left (board parity)
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      startPan(e);
      return;
    }
    if (e.button !== 0) return;

    // socket interactions
    const sock = socketFromTarget(e.target);
    if (sock) {
      e.preventDefault();
      e.stopPropagation();
      if (sock.side === "out") {
        startLinkDrag(e, sock.node, sock.socket);
        return;
      }
      // input socket: alt+click disconnects; click selects its link
      const link = ctx.getState().links.find(
        (l) => l.toNodeId === sock.node && l.toSocket === sock.socket,
      );
      if (e.altKey && link) {
        ctx.execute({ type: "RemoveLink", id: link.id });
        return;
      }
      if (link) {
        if (e.shiftKey) {
          if (selectedLinks.has(link.id)) selectedLinks.delete(link.id);
          else selectedLinks.add(link.id);
        } else {
          selectedLinks.clear();
          selectedNodes.clear();
          selectedLinks.add(link.id);
        }
        notifySelection();
        render();
      }
      return;
    }

    // link path: alt+click removes; click selects
    const pathEl = e.target instanceof Element
      ? (e.target.closest("path.ng-link") as SVGPathElement | null)
      : null;
    if (pathEl && pathEl.dataset.link) {
      e.preventDefault();
      const linkId = pathEl.dataset.link;
      if (e.altKey) {
        ctx.execute({ type: "RemoveLink", id: linkId });
        return;
      }
      if (e.shiftKey) {
        if (selectedLinks.has(linkId)) selectedLinks.delete(linkId);
        else selectedLinks.add(linkId);
      } else {
        selectedLinks.clear();
        selectedNodes.clear();
        selectedLinks.add(linkId);
      }
      notifySelection();
      render();
      return;
    }

    // node card (interactive row content excluded)
    const nodeEl = e.target instanceof Element ? e.target.closest("[data-ng-node]") : null;
    if (nodeEl) {
      const nodeId = nodeEl.getAttribute("data-ng-node") ?? "";
      const interactive = e.target instanceof Element ? e.target.closest(INTERACTIVE) : null;
      if (!interactive && nodeId) {
        e.preventDefault();
        startNodeDrag(e, nodeId);
        return;
      }
      return; // clicks inside row content do their own thing
    }

    // empty canvas → rubber band (plain) — never when space is held
    startRubberBand(e);
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.0015);
    zoomAt(e.clientX, e.clientY, factor);
  };

  // ---- keyboard ----
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === " " && !spaceDown) {
      spaceDown = true;
      viewport.style.cursor = "grab";
      e.preventDefault();
      return;
    }
    if (e.key === "Escape") {
      selectedNodes.clear();
      selectedLinks.clear();
      notifySelection();
      render();
      e.preventDefault();
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && selectedNodes.size + selectedLinks.size > 0) {
      e.preventDefault();
      deleteSelection();
      return;
    }
    if (e.key.startsWith("Arrow") && selectedNodes.size > 0) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const d = {
        ArrowLeft: { x: -step, y: 0 },
        ArrowRight: { x: step, y: 0 },
        ArrowUp: { x: 0, y: -step },
        ArrowDown: { x: 0, y: step },
      }[e.key];
      if (!d) return;
      const moves = [...selectedNodes].map((id) => {
        const n = ctx.getState().nodes.find((m) => m.id === id);
        return n ? { id, x: n.x + d.x, y: n.y + d.y } : null;
      }).filter((m): m is { id: string; x: number; y: number } => m != null);
      if (moves.length > 0) ctx.execute({ type: "MoveNodes", moves });
      return;
    }
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === " ") {
      spaceDown = false;
      viewport.style.cursor = "default";
    }
  };

  /** Delete the selection: links first, then removable nodes (the
   *  template's isNodeRemovable gates derived nodes). */
  const deleteSelection = (): void => {
    if (selectedLinks.size > 0) {
      ctx.execute({ type: "RemoveLinks", ids: [...selectedLinks] });
      selectedLinks.clear();
    }
    const removable = [...selectedNodes].filter((id) => {
      const node = ctx.getState().nodes.find((n) => n.id === id);
      return node != null && (ctx.nodeTemplate?.isNodeRemovable?.(node) ?? true);
    });
    if (removable.length > 0) {
      ctx.execute({ type: "RemoveNodes", ids: removable });
    }
    selectedNodes.clear();
    notifySelection();
    render();
  };

  // --------------------------------------------------------------------
  // Wiring
  // --------------------------------------------------------------------
  // Pointer / keyboard / wheel input wiring happens below; before that, the
  // deferred-fit helper used by zoomToFit when the viewport has no size yet.
  let fitRetryHandle: number | null = null;
  const scheduleFitRetry = (attempt: number): void => {
    if (destroyed || attempt > 90) return; // ~1.5s at 60fps, then give up
    if (fitRetryHandle != null) cancelAnimationFrame(fitRetryHandle);
    fitRetryHandle = requestAnimationFrame(() => {
      fitRetryHandle = null;
      if (destroyed) return;
      if (viewport.clientWidth < 2 || viewport.clientHeight < 2) {
        scheduleFitRetry(attempt + 1);
        return;
      }
      actions.zoomToFit();
    });
  };

  viewport.addEventListener("mousedown", onMouseDown);
  viewport.addEventListener("wheel", onWheel, { passive: false });
  root.addEventListener("keydown", onKeyDown);
  root.addEventListener("keyup", onKeyUp);
  const unsubscribe = ctx.onStateChange(scheduleRender);

  const actions: NodeGraphActions = {
    zoomToFit(): void {
      // the dock may not have laid the host out yet at mount time — a fit
      // against a 0×0 viewport would collapse the zoom to MIN_ZOOM, so
      // retry on the next frames until the viewport has a real size
      if (viewport.clientWidth < 2 || viewport.clientHeight < 2) {
        scheduleFitRetry(0);
        return;
      }
      const state = ctx.getState();
      if (state.nodes.length === 0) {
        ctx.mutate((s) => {
          s.view = { panX: 0, panY: 0, zoom: 1 };
        });
        return;
      }
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const node of state.nodes) {
        minX = Math.min(minX, node.x);
        minY = Math.min(minY, node.y);
        maxX = Math.max(maxX, node.x + NODE_W);
        maxY = Math.max(maxY, node.y + nodeHeight(rowsOf(node)));
      }
      const rect = viewport.getBoundingClientRect();
      const pad = 60;
      const zoom = Math.max(
        MIN_ZOOM,
        Math.min(
          MAX_ZOOM,
          Math.min((rect.width - pad * 2) / Math.max(1, maxX - minX), (rect.height - pad * 2) / Math.max(1, maxY - minY)),
        ),
      );
      ctx.mutate((s) => {
        s.view = {
          panX: (rect.width - (maxX - minX) * zoom) / 2 - minX * zoom,
          panY: (rect.height - (maxY - minY) * zoom) / 2 - minY * zoom,
          zoom,
        };
      });
    },
    viewCenter(): { x: number; y: number } {
      const rect = viewport.getBoundingClientRect();
      return screenToGraph(rect.left + rect.width / 2, rect.top + rect.height / 2);
    },
    clearSelection(): void {
      selectedNodes.clear();
      selectedLinks.clear();
      notifySelection();
      render();
    },
    getSelectedNodeIds(): string[] {
      return [...selectedNodes];
    },
    onSelectionChange(cb: () => void): () => void {
      selectionListeners.add(cb);
      return () => {
        selectionListeners.delete(cb);
      };
    },
  };

  render();
  onReady?.(actions);

  return () => {
    destroyed = true;
    if (rafId != null) cancelAnimationFrame(rafId);
    if (fitRetryHandle != null) cancelAnimationFrame(fitRetryHandle);
    fitRetryHandle = null;
    dragSession?.cancel();
    dragSession = null;
    viewport.removeEventListener("mousedown", onMouseDown);
    viewport.removeEventListener("wheel", onWheel);
    root.removeEventListener("keydown", onKeyDown);
    root.removeEventListener("keyup", onKeyUp);
    unsubscribe();
    disposeBoard?.();
    disposeBoard = null;
    onReady?.(null);
    host.replaceChildren();
  };
}
