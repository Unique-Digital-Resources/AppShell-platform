/**
 * Application Frontend — Node-Graph Template
 * =============================================
 * The app's specialized NODE template for the reusable node-graph
 * component (the same embedded-specialized-template pattern as the layers
 * row template, the audio lane template and the keyframe-shape template):
 * the component owns the structure (node cards, socket dots, links,
 * gestures); this template owns WHAT each app node kind shows and how its
 * rows behave —
 *
 *   - "shape" nodes: one property ROW per animatable property (input +
 *     output sockets on the same row, DCC-style), each showing the LIVE
 *     effective value (graph-driven > keyframe-animated > authored) with a
 *     ◆ marker when keyframed; values refresh while scrubbing through a
 *     mounted-element registry (animation-change subscription, like the
 *     audio badge);
 *   - "value" nodes: an inline number editor (one history entry per
 *     gesture via coalescing tokens) on the "value" row;
 *   - "math" nodes: an op picker row + live A/B/result values;
 *   - "shape" nodes are NOT user-removable (they follow their layers, like
 *     item tracks).
 *
 * Architecture position: application/frontend (application-specific UI
 * coordination; consumes the reusable node-graph template contract).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import "./node-graph-template.css";
import { decodeHexColor, type GraphNode } from "@shared/domain-foundation";
import type { NodeGraphTemplate, NodeRowSpec } from "@shared/reusable-ui/vanilla/node-graph/context";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import type { BoardEngine } from "../domain-engine/board-engine";
import type { LayersEngine } from "../domain-engine/layers-engine";
import type { GraphicsDocumentEngine } from "../domain-engine/document-engine";
import { MATH_OPS, MATH_OP_LABELS, type MathOp } from "../domain-engine/node-kinds";

// ─── formatting helpers ──────────────────────────────────────────────────────

/** Compact value display (2 decimals, trailing zeros trimmed). */
function fmt(v: number | null): string {
  if (v == null) return "–";
  return String(Math.round(v * 100) / 100);
}

// ─── The template ────────────────────────────────────────────────────────────

export interface NodeGraphTemplateDeps {
  /** The document engine: shape-node bindings + live effective values. */
  doc: GraphicsDocumentEngine;
  /** The board engine: shape colors for the header chips. */
  board: BoardEngine;
  /** The layers engine: layer visuals (shape ids / colors). */
  layers: LayersEngine;
  /** Command runner (the same registry the palette/menus use). */
  runCommand: (id: string, data?: unknown) => boolean;
}

/** A mounted live-value cell (refreshed on animation changes). */
interface LiveCell {
  el: HTMLElement;
  read: () => string;
}

export function createNodeGraphTemplate(deps: NodeGraphTemplateDeps): NodeGraphTemplate {
  const { doc, board, layers, runCommand } = deps;

  /** Mounted live cells — the component re-renders rows wholesale, so
   *  entries whose element left the DOM are pruned on each refresh. */
  const liveCells: LiveCell[] = [];
  doc.onAnimationChange(() => {
    for (let i = liveCells.length - 1; i >= 0; i--) {
      const cell = liveCells[i];
      if (!cell.el.isConnected) {
        liveCells.splice(i, 1);
        continue;
      }
      cell.el.textContent = cell.read();
    }
  });

  /** Register a live cell (renders immediately). */
  const liveValue = (read: () => string): HTMLElement => {
    const span = el("span", { class: "ngt-value" }, [read()]);
    liveCells.push({ el: span, read });
    return span;
  };

  /** Coalescing tokens for the value editor (one history entry per
   *  gesture — pointer drags start a fresh token; keyboard bursts share
   *  one for 600 ms). */
  let valueToken: string | null = null;
  let valueTokenAt = 0;
  const nextToken = (): string => {
    const now = Date.now();
    if (valueToken == null || now - valueTokenAt > 600) {
      valueToken = `ngt-value-${now}-${Math.random().toString(36).slice(2, 8)}`;
    }
    valueTokenAt = now;
    return valueToken;
  };

  return {
    // ---- row layouts (kind-driven) ----
    nodeRows(node: GraphNode): NodeRowSpec[] {
      if (node.kind === "shape") {
        // one property row per animatable property: input + output share
        // the row (DCC-style) — socket ids = the property keys
        return node.inputs
          .filter((s) => node.outputs.some((o) => o.id === s.id))
          .map((s) => ({ key: s.id, label: s.label, input: s.id, output: s.id }));
      }
      if (node.kind === "value") {
        return [{ key: "value", label: "Value", output: "value" }];
      }
      if (node.kind === "math") {
        return [
          { key: "op", label: "Op" },
          { key: "a", label: "A", input: "a" },
          { key: "b", label: "B", input: "b" },
          { key: "result", label: "Result", output: "result" },
        ];
      }
      return [];
    },

    // ---- row content (live values + inline editors) ----
    renderRowContent(node: GraphNode, row: NodeRowSpec, rowEl: HTMLElement): void {
      if (node.kind === "shape") {
        const layerId = String(node.payload.layerId ?? "");
        const animated = doc.isPropertyAnimated(layerId, row.key);
        if (animated) {
          rowEl.appendChild(el("span", { class: "ngt-kf", title: "keyframe-animated" }, ["◆"]));
        }
        if (row.key === "color") {
          // the color property renders a live swatch chip + hex text
          const chip = el("span", { class: "ngt-chip", title: "fill color" });
          const hex = el("span", { class: "ngt-value" }, [""]);
          const refresh = () => {
            const v = doc.effectiveShapeValue(layerId, "color");
            const c = v != null ? decodeHexColor(v) : "#000000";
            chip.style.background = c;
            hex.textContent = c;
          };
          refresh();
          liveCells.push({ el: hex, read: () => {
            const v = doc.effectiveShapeValue(layerId, "color");
            const c = v != null ? decodeHexColor(v) : "#000000";
            chip.style.background = c;
            return c;
          } });
          rowEl.append(chip, hex);
          return;
        }
        rowEl.appendChild(
          liveValue(() => fmt(doc.effectiveShapeValue(layerId, row.key))),
        );
        return;
      }
      if (node.kind === "value" && row.key === "value") {
        const input = el("input", {
          type: "number",
          class: "ngt-input",
          step: "any",
          "aria-label": `Value of ${node.name}`,
        }) as HTMLInputElement;
        input.value = String(Number(node.payload.value ?? 0));
        input.addEventListener("pointerdown", () => {
          valueToken = null; // a fresh gesture starts a fresh token
        });
        input.addEventListener("input", () => {
          const v = Number(input.value);
          if (!Number.isFinite(v)) return;
          runCommand("graph.set-value", { nodeId: node.id, value: v, coalesce: nextToken() });
        });
        rowEl.appendChild(input);
        return;
      }
      if (node.kind === "math") {
        if (row.key === "op") {
          const select = el("select", {
            class: "ngt-select",
            "aria-label": `Operation of ${node.name}`,
          }) as HTMLSelectElement;
          for (const op of MATH_OPS) {
            const option = el("option", { value: op }, [MATH_OP_LABELS[op]]);
            if (String(node.payload.op) === op) option.selected = true;
            select.appendChild(option);
          }
          select.addEventListener("change", () => {
            runCommand("graph.set-op", { nodeId: node.id, op: select.value });
          });
          rowEl.appendChild(select);
          return;
        }
        // a / b / result: live evaluated values
        rowEl.appendChild(liveValue(() => fmt(doc.graphOutputValue(node.id, row.key))));
        return;
      }
    },

    // ---- header extras (shape color chip — LIVE: follows the effective
    //      fill, animated/graph-driven included) ----
    renderHeaderExtras(node: GraphNode, headerEl: HTMLElement): void {
      if (node.kind !== "shape") return;
      const layerId = String(node.payload.layerId ?? "");
      const chip = el("span", { class: "ngt-chip", title: "fill color" });
      const refresh = (): string => {
        const v = doc.effectiveShapeValue(layerId, "color");
        const c = v != null ? decodeHexColor(v) : "#d9ff66";
        chip.style.background = c;
        return c;
      };
      refresh();
      liveCells.push({ el: chip, read: refresh });
      headerEl.appendChild(chip);
    },

    // ---- removability (shape nodes follow their layers) ----
    isNodeRemovable(node: GraphNode): boolean {
      return node.kind !== "shape";
    },
  };
}

/** Re-exported for the command handlers (op labels). */
export { MATH_OP_LABELS, type MathOp };
