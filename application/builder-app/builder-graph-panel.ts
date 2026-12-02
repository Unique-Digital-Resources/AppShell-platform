/**
 * Application Builder — Application Graph dock (node template + mount)
 * =====================================================================
 * The BUILDER's main dock: the reusable node-graph component over the SAME
 * nodes-graph foundation + graph engine the graphics app's node editor
 * uses, but with the BUILDER's own node template —
 *
 *   - one ROW per input socket + one row per output socket (the kind
 *     registry defines the sockets; links need equal socket types);
 *   - each row renders a read-only CONNECTION-STATUS cell: the connected
 *     source node's name (input rows) / the fan-out count (output rows),
 *     "—" when unconnected;
 *   - the node HEADER carries a category chip ("Layout · Docking layout",
 *     "Objects", …) from the kind registry;
 *   - every builder node is user-removable (no derived kinds).
 *
 * mountBuilderGraphPanel mounts the reusable component with the
 * composition-provided view context (the same getState/execute/mutate/
 * next-id wiring as the graphics app's "node-graph" entry — the context
 * carries THIS template through its nodeTemplate field).
 *
 * Architecture position: application/builder-app (application-specific UI
 * coordination; consumes the reusable node-graph template contract).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import type { GraphNode, NodeGraphState } from "@shared/domain-foundation";
import type {
  NodeGraphTemplate,
  NodeGraphViewContext,
  NodeRowSpec,
} from "@shared/reusable-ui/vanilla/node-graph/context";
import { mountNodeGraph, type NodeGraphActions } from "@shared/reusable-ui/vanilla/node-graph/node-graph-view";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import { builderKindOf } from "./builder-kinds";

// ─── the template ────────────────────────────────────────────────────────────

export interface BuilderGraphTemplateDeps {
  /** Live graph state read for the connection-status cells (read-only use
   *  of the engine's authoritative state — no clone per row render). */
  getState(): NodeGraphState;
}

/** The builder's node template (rows / connection cells / header chips). */
export function createBuilderNodeGraphTemplate(deps: BuilderGraphTemplateDeps): NodeGraphTemplate {
  return {
    // ---- row layouts: one row per input + one row per output ----
    nodeRows(node: GraphNode): NodeRowSpec[] {
      if (!builderKindOf(node.kind)) return [];
      const rows: NodeRowSpec[] = [];
      for (const s of node.inputs) rows.push({ key: `in:${s.id}`, label: s.label, input: s.id });
      for (const s of node.outputs) rows.push({ key: `out:${s.id}`, label: s.label, output: s.id });
      return rows;
    },

    // ---- row content: the read-only connection-status cell ----
    renderRowContent(node: GraphNode, row: NodeRowSpec, rowEl: HTMLElement): void {
      if (!builderKindOf(node.kind)) return;
      const state = deps.getState();
      if (row.input != null) {
        const link = state.links.find((l) => l.toNodeId === node.id && l.toSocket === row.input);
        if (link) {
          const src = state.nodes.find((n) => n.id === link.fromNodeId);
          rowEl.appendChild(
            el("span", { class: "bng-src", title: `driven by ${src?.name ?? link.fromNodeId}` }, [
              `⟵ ${src?.name ?? link.fromNodeId}`,
            ]),
          );
        } else {
          rowEl.appendChild(el("span", { class: "bng-src bng-src-empty" }, ["—"]));
        }
        return;
      }
      if (row.output != null) {
        const targets = state.links.filter((l) => l.fromNodeId === node.id && l.fromSocket === row.output);
        const names = targets
          .map((l) => state.nodes.find((n) => n.id === l.toNodeId)?.name ?? l.toNodeId)
          .join(", ");
        rowEl.appendChild(
          el(
            "span",
            {
              class: "bng-src" + (targets.length === 0 ? " bng-src-empty" : ""),
              title: targets.length > 0 ? `drives ${names}` : "unconnected",
            },
            [targets.length > 0 ? `→ ${targets.length}` : "—"],
          ),
        );
      }
    },

    // ---- header extras: the category chip ----
    renderHeaderExtras(node: GraphNode, headerEl: HTMLElement): void {
      const def = builderKindOf(node.kind);
      if (!def) return;
      const text =
        def.category === "Layout" || def.category === "Foundations"
          ? `${def.category} · ${def.subcategory}`
          : def.category;
      headerEl.appendChild(el("span", { class: "bng-chip", title: def.description }, [text]));
    },

    // ---- removability: every builder node is authorable ----
    isNodeRemovable(_node: GraphNode): boolean {
      return true;
    },
  };
}

// ─── the panel mount (thin wrapper over the reusable component) ─────────────

/**
 * Mount the Application Graph dock content. The view context comes from the
 * composition (engine wiring + THIS builder template); the dispose + actions
 * discipline follows the reusable component's own contract.
 */
export function mountBuilderGraphPanel(
  ctx: NodeGraphViewContext,
  host: HTMLElement,
  onReady?: (actions: NodeGraphActions | null) => void,
): () => void {
  return mountNodeGraph(ctx, host, onReady);
}
