/**
 * Application Builder — Node Inspector dock
 * ==========================================
 * The BUILDER's right-hand dock: the SELECTED graph node's live editor —
 * kind + category chips, the NAME editor, the kind's PAYLOAD editors
 * (property-unit: unit + channel; property-group: groupKey + label; dock:
 * contentType; css layouts: gap) and a CONNECTIONS section (every input
 * socket's driving source + every output socket's fan-out), derived from
 * the graph state's links.
 *
 * Live updates: the inspector re-renders on graph state changes (engine
 * subscription) AND on SELECTION changes (the reusable node-graph view's
 * selection actions feed — clicks / rubber band / Escape / delete), so a
 * click in the Application Graph dock shows the node here immediately.
 *
 * Architecture position: application/builder-app (application-specific UI
 * coordination; consumes the node-graph view context + actions contracts).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import "./builder-panels.css";
import type { GraphNode } from "@shared/domain-foundation";
import type { NodeGraphViewContext } from "@shared/reusable-ui/vanilla/node-graph/context";
import type { NodeGraphActions } from "@shared/reusable-ui/vanilla/node-graph/node-graph-view";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import { builderKindOf } from "./builder-kinds";

/** The dock content-type choices a `layout.dock` node can hold. */
const DOCK_CONTENT_TYPES = [
  "board",
  "layers",
  "node-graph",
  "track-editor",
  "color-fills",
  "table-editor",
  "kanban",
  "world-map",
] as const;

/** The property units a `object.prop-unit` node can carry. */
const PROP_UNITS = ["px", "deg", "%", "none"] as const;

export interface BuilderInspectorDeps {
  /** The builder graph's view context (engine wiring — the same context the
   *  Application Graph dock mounts). */
  graph: NodeGraphViewContext;
  /** The newest still-mounted builder graph view's actions (null while no
   *  Application Graph dock is mounted) — the SELECTION source. */
  builderActions: () => NodeGraphActions | null;
  /** Notified when the live-actions registry changes (a builder graph dock
   *  mounted or unmounted) — re-render + re-wire the selection feed. */
  onLiveViewsChange(cb: () => void): () => void;
}

/** Mount the Node Inspector dock content. */
export function mountBuilderInspector(deps: BuilderInspectorDeps, host: HTMLElement): () => void {
  const disposers: Array<() => void> = [];
  let renderScheduled = false;
  /** The actions instance currently wired to the selection feed. */
  let wiredActions: NodeGraphActions | null = null;
  let unsubSelection: (() => void) | null = null;

  const root = el("div", { class: "bip-root", role: "group", "aria-label": "Node inspector" });
  host.replaceChildren(root);

  const scheduleRender = (): void => {
    if (renderScheduled) return;
    renderScheduled = true;
    requestAnimationFrame(() => {
      renderScheduled = false;
      render();
    });
  };

  const render = (): void => {
    // (re)wire the selection feed when the live actions instance changes
    const actions = deps.builderActions();
    if (actions !== wiredActions) {
      unsubSelection?.();
      unsubSelection = null;
      wiredActions = actions;
      if (actions) unsubSelection = actions.onSelectionChange(scheduleRender);
    }

    root.replaceChildren();

    if (!actions) {
      root.appendChild(
        el("div", { class: "bip-empty" }, ["No Application Graph dock mounted — selection unknown."]),
      );
      return;
    }
    const selected = actions.getSelectedNodeIds();
    if (selected.length === 0) {
      root.appendChild(
        el("div", { class: "bip-empty" }, ["Select a node in the Application Graph to inspect it."]),
      );
      return;
    }

    const state = deps.graph.getState();
    // multi-selection inspects the FIRST (primary) selected node
    const node = state.nodes.find((n) => n.id === selected[0]);
    if (!node) {
      root.appendChild(el("div", { class: "bip-empty" }, ["The selected node is no longer in the graph."]));
      return;
    }
    if (selected.length > 1) {
      root.appendChild(el("div", { class: "bip-note" }, [`${selected.length} nodes selected — showing the first.`]));
    }
    root.appendChild(renderNodeInspector(node, state.nodes, state.links, deps));
  };

  disposers.push(deps.graph.onStateChange(scheduleRender));
  disposers.push(deps.onLiveViewsChange(scheduleRender));
  render();

  return () => {
    for (const dispose of disposers) dispose();
    unsubSelection?.();
    unsubSelection = null;
    wiredActions = null;
    host.replaceChildren();
  };
}

// ─── the selected node's inspector body ─────────────────────────────────────

/** Build the selected node's editor: chips, name, payload, connections. */
function renderNodeInspector(
  node: GraphNode,
  nodes: readonly GraphNode[],
  links: readonly GraphLinkView[],
  deps: BuilderInspectorDeps,
): HTMLElement {
  const def = builderKindOf(node.kind);

  const body = el("div", { class: "bip-section" });

  // ---- identity chips ----
  const chips = el("div", { class: "bip-chips" });
  chips.appendChild(el("span", { class: "bip-chip" }, [node.kind]));
  if (def) {
    chips.appendChild(el("span", { class: "bip-chip" }, [def.category]));
    chips.appendChild(el("span", { class: "bip-chip" }, [def.subcategory]));
  }
  body.appendChild(chips);

  // ---- name editor (commit → one PatchNode) ----
  const nameRow = el("div", { class: "bip-row" });
  nameRow.appendChild(el("span", { class: "bip-row-label" }, ["Name"]));
  const nameInput = el("input", {
    class: "bip-input",
    type: "text",
    value: node.name,
    "aria-label": `Name of ${node.name}`,
  }) as HTMLInputElement;
  nameInput.addEventListener("change", () => {
    const name = nameInput.value.trim();
    if (name.length === 0 || name === node.name) return;
    deps.graph.execute({ type: "PatchNode", id: node.id, patch: { name } });
  });
  nameRow.appendChild(nameInput);
  body.appendChild(nameRow);

  // ---- payload editors (the kind's known keys) ----
  body.appendChild(renderPayloadEditors(node, deps));
  if (def && Object.keys(node.payload).length === 0 && !hasKnownPayloadEditor(node.kind)) {
    body.appendChild(el("div", { class: "bip-note" }, ["No payload — this kind is a pure structure node."]));
  }

  // ---- connections ----
  body.appendChild(renderConnections(node, nodes, links));
  return body;
}

/** A link's endpoint fields (the read-model slice the connections list needs). */
interface GraphLinkView {
  fromNodeId: string;
  fromSocket: string;
  toNodeId: string;
  toSocket: string;
}

/** Does the kind have an inspector payload editor? */
function hasKnownPayloadEditor(kind: string): boolean {
  return (
    kind === "object.prop-unit" ||
    kind === "object.prop-group" ||
    kind === "layout.dock" ||
    kind === "css.flow-row" ||
    kind === "css.flow-col" ||
    kind === "css.grid"
  );
}

/** The kind's payload editors (text/select/number inputs → PatchNode). */
function renderPayloadEditors(node: GraphNode, deps: BuilderInspectorDeps): HTMLElement {
  const section = el("div", { class: "bip-section" });
  section.appendChild(el("div", { class: "bip-section-title" }, ["Payload"]));

  /** One labeled text input patching one payload key. */
  const textRow = (label: string, key: string): void => {
    const row = el("div", { class: "bip-row" });
    row.appendChild(el("span", { class: "bip-row-label" }, [label]));
    const input = el("input", {
      class: "bip-input",
      type: "text",
      value: String(node.payload[key] ?? ""),
      "aria-label": `${label} of ${node.name}`,
    }) as HTMLInputElement;
    input.addEventListener("change", () => {
      const value = input.value.trim();
      if (value.length === 0 || value === String(node.payload[key] ?? "")) return;
      patch(node, key, value, deps);
    });
    row.appendChild(input);
    section.appendChild(row);
  };

  /** One labeled select patching one payload key. */
  const selectRow = (label: string, key: string, options: readonly string[]): void => {
    const row = el("div", { class: "bip-row" });
    row.appendChild(el("span", { class: "bip-row-label" }, [label]));
    const select = el("select", {
      class: "bip-select",
      "aria-label": `${label} of ${node.name}`,
    }) as HTMLSelectElement;
    const current = String(node.payload[key] ?? "");
    for (const option of options) {
      const opt = el("option", { value: option }, [option]);
      if (option === current) opt.selected = true;
      select.appendChild(opt);
    }
    select.addEventListener("change", () => {
      if (select.value === String(node.payload[key] ?? "")) return;
      patch(node, key, select.value, deps);
    });
    row.appendChild(select);
    section.appendChild(row);
  };

  /** One labeled number input patching one payload key. */
  const numberRow = (label: string, key: string): void => {
    const row = el("div", { class: "bip-row" });
    row.appendChild(el("span", { class: "bip-row-label" }, [label]));
    const input = el("input", {
      class: "bip-input",
      type: "number",
      step: "1",
      value: String(Number(node.payload[key] ?? 0)),
      "aria-label": `${label} of ${node.name}`,
    }) as HTMLInputElement;
    input.addEventListener("change", () => {
      const value = Number(input.value);
      if (!Number.isFinite(value) || value === Number(node.payload[key] ?? 0)) return;
      patch(node, key, value, deps);
    });
    row.appendChild(input);
    section.appendChild(row);
  };

  switch (node.kind) {
    case "object.prop-unit":
      selectRow("Unit", "unit", PROP_UNITS);
      textRow("Channel", "channel");
      break;
    case "object.prop-group":
      textRow("Group key", "groupKey");
      textRow("Group label", "label");
      break;
    case "layout.dock":
      selectRow("Content", "contentType", DOCK_CONTENT_TYPES);
      break;
    case "css.flow-row":
    case "css.flow-col":
    case "css.grid":
      numberRow("Gap", "gap");
      break;
    default:
      if (Object.keys(node.payload).length > 0) {
        section.appendChild(
          el("div", { class: "bip-note", title: JSON.stringify(node.payload) }, [
            JSON.stringify(node.payload),
          ]),
        );
      }
      break;
  }
  return section;
}

/** Patch one payload key through the graph engine (one undo entry). */
function patch(
  node: GraphNode,
  key: string,
  value: string | number | boolean,
  deps: BuilderInspectorDeps,
): void {
  const payload = { ...node.payload, [key]: value };
  deps.graph.execute({ type: "PatchNode", id: node.id, patch: { payload } });
}

/** The connections section: every input's driving source + every output's
 *  fan-out, derived from the live links. */
function renderConnections(
  node: GraphNode,
  nodes: readonly GraphNode[],
  links: readonly GraphLinkView[],
): HTMLElement {
  const section = el("div", { class: "bip-section" });
  section.appendChild(el("div", { class: "bip-section-title" }, ["Connections"]));
  const nameOf = (id: string): string => nodes.find((n) => n.id === id)?.name ?? id;

  for (const socket of node.inputs) {
    const link = links.find((l) => l.toNodeId === node.id && l.toSocket === socket.id);
    const row = el("div", { class: "bip-conn" });
    row.appendChild(el("span", { class: "bip-conn-label" }, [socket.label]));
    if (link) {
      const srcSocket = nodes
        .find((n) => n.id === link.fromNodeId)
        ?.outputs.find((s) => s.id === link.fromSocket);
      row.appendChild(
        el("span", { class: "bip-conn-value" }, [
          `⟵ ${nameOf(link.fromNodeId)} (${srcSocket?.label ?? link.fromSocket})`,
        ]),
      );
    } else {
      row.appendChild(el("span", { class: "bip-conn-value bip-conn-empty" }, ["— unconnected"]));
    }
    section.appendChild(row);
  }

  for (const socket of node.outputs) {
    const targets = links.filter((l) => l.fromNodeId === node.id && l.fromSocket === socket.id);
    const row = el("div", { class: "bip-conn" });
    row.appendChild(el("span", { class: "bip-conn-label" }, [socket.label]));
    if (targets.length === 0) {
      row.appendChild(el("span", { class: "bip-conn-value bip-conn-empty" }, ["— no fan-out"]));
    } else {
      const text = targets.map((l) => `${nameOf(l.toNodeId)} (${l.toSocket})`).join(", ");
      row.appendChild(el("span", { class: "bip-conn-value", title: text }, [`→ ${targets.length}: ${text}`]));
    }
    section.appendChild(row);
  }
  return section;
}
