/**
 * Application Frontend — Layers Panel (app-specific content)
 * ===============================================================
 * The application's Layers dock panel: app chrome (action bar, properties
 * with the collapsible label/color manage boxes, filter bar) around the
 * REUSABLE layers list component
 * (`shared/reusable-ui/vanilla/layers/layers-view.ts`), whose row content
 * is supplied by the specialized template embedded here (visibility and
 * locking buttons — on LAYERS and on GROUP headers with cascade — shape
 * thumbnail, name/meta/tags, detail grid, color-tag accents; all
 * application domain rendered from `LayerVisualData` / `GroupVisualData`).
 *
 * COMMAND-DISCIPLINE: every action that changes an object runs through the
 * app-engine command registry (`layers.*`) — the panel, the palette, the
 * context menu and shortcuts all execute the same handlers. Layers ARE
 * objects; their mutations are commands.
 *
 * Structural actions route through the GraphicsDocumentEngine's mediated
 * operations (single-undo transactions, board z-order sync); visual edits
 * go through the LayersEngine's visual operations. Filtering is built on
 * the domain foundation's generic FilterSet utility.
 *
 * Ported from the LayerStudio Pro layers-panel reference (upload/Layers.html
 * — panel header/properties/filter parts incl. the two manage boxes and the
 * group header controls; the raster canvas was not ported).
 *
 * Architecture position: application/frontend (application-specific UI
 * coordination; consumes shared reusable components + domain engines).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5
 * (one command/action, multiple surfaces — mutations flow through engines).
 */

import "./layers-panel.css";
import {
  FilterSet,
  type FilterValue,
  type LayerNode,
  type ShapeType,
} from "@shared/domain-foundation";
import type { AppEngine } from "@shared/app-engine";
import { mountLayersView } from "@shared/reusable-ui/vanilla/layers/layers-view";
import type { LayersViewContext, LayerRowHelpers } from "@shared/reusable-ui/vanilla/layers/context";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import type { GraphicsDocumentEngine } from "../domain-engine/document-engine";
import {
  LAYER_BLEND_LABELS,
  LAYER_BLEND_MODES,
  type LayerBlendMode,
  type LayerVisualData,
  type LayersEngine,
} from "../domain-engine/layers-engine";

/** Everything the panel needs (bound by the composition root). */
export interface LayersPanelDeps {
  engine: AppEngine;
  layers: LayersEngine;
  doc: GraphicsDocumentEngine;
  /** The (mediated) view context for the reusable list component. */
  view: LayersViewContext;
}

/** A filterable item = tree node + its app visual (null for groups). */
interface FilterItem {
  node: LayerNode;
  visual: LayerVisualData | null;
}

/** Known color-tag palette (template parity + any tag in use). */
const TAG_COLORS = [
  "#d32f2f", "#c2185b", "#7b1fa2", "#1976d2", "#388e3c",
  "#fbc02d", "#f57c00", "#607d8b",
];

/** Seed labels (template parity; the manage box can add more). */
const SEED_LABELS = ["Sketch", "Ink", "Color", "Shade", "FX"];

// ─── Icons (ported from the template's IC map) ───────────────────────────────

const IC = {
  eye: `<svg viewBox="0 0 24 24"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5C21.27 7.61 17.52 4.5 12 4.5zm0 12.5c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>`,
  eyeoff: `<svg viewBox="0 0 24 24"><path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46A11.804 11.804 0 001 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"/></svg>`,
  lock: `<svg viewBox="0 0 24 24"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg>`,
  unlock: `<svg viewBox="0 0 24 24"><path d="M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6h1.9c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm0 12H6V10h12v10z"/></svg>`,
  chevD: `<svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5z"/></svg>`,
  chevR: `<svg viewBox="0 0 24 24"><path d="M10 17l5-5-5-5v10z"/></svg>`,
  group: `<svg viewBox="0 0 24 24"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>`,
  ungroup: `<svg viewBox="0 0 24 24"><path d="M3 5h2V3c-1.1 0-2 .9-2 2zm0 8h2v-2H3v2zm4 8h2v-2H7v2zM3 9h2V7H3v2zm10-6h-2v2h2V3zm6 0v2h2c0-1.1-.9-2-2-2zM5 21v-2H3c0 1.1.9 2 2 2zm-2-4h2v-2H3v2zM9 3H7v2h2V3zm2 18h2v-2h-2v2zm8-8h2v-2h-2v2zm0 8c1.1 0 2-.9 2-2h-2v2zm0-12h2V7h-2v2zm0 8h2v-2h-2v2zm-4 4h2v-2h-2v2zm0-16h2V3h-2v2z"/></svg>`,
  rect: `<svg viewBox="0 0 24 24"><path d="M4 5h16v14H4z"/></svg>`,
  circle: `<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 100 20 10 10 0 000-20z"/></svg>`,
  triangle: `<svg viewBox="0 0 24 24"><path d="M12 3l10 18H2z"/></svg>`,
  alpha: `<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm-1-13h2v6h-2zm0 8h2v2h-2z"/></svg>`,
  fx: `<svg viewBox="0 0 24 24"><path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zM6 20V4h7v5h5v11H6z"/></svg>`,
  mask: `<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/></svg>`,
  plus: `<svg viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>`,
  trash: `<svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>`,
  x: `<svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>`,
  check: `<svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>`,
};

function svg(icon: keyof typeof IC): HTMLElement {
  const wrap = el("span", { class: "ly-ic" });
  wrap.innerHTML = IC[icon];
  return wrap;
}

/** HSL → hex (template `_hsl2hex` port; s is 0–100 like the template). */
function hslToHex(h: number, s: number, l: number): string {
  const lc = l / 100;
  const a = (s * Math.min(lc, 1 - lc)) / 100;
  const f = (n: number): string => {
    const k = (n + h / 30) % 12;
    const c = lc - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * c).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// ─── Panel ────────────────────────────────────────────────────────────────────

/** Mount the Layers panel into a dock body host. Returns a disposer. */
export function mountLayersPanel(deps: LayersPanelDeps, host: HTMLElement): () => void {
  const { engine, layers, view } = deps;
  let disposed = false;

  const toast = (label: string): void => {
    engine.eventBus.publish({ type: "app.toast", payload: { label, mode: "insert" } });
  };

  /** EVERY object mutation runs through the command registry — the same
   *  handlers the palette / context menu / shortcuts use. */
  const runCommand = (id: string, data?: unknown): void => {
    const handler = engine.commandRegistry.getHandler(id);
    if (!handler) {
      toast(`unknown command "${id}"`);
      return;
    }
    handler.execute({ data }, { executionId: "exec-layers-panel" }, engine.engineRef());
  };

  // ---- panel-local manage-box state (known labels/colors + open box) ----
  const knownLabels = new Set<string>(SEED_LABELS);
  const knownColors: string[] = [...TAG_COLORS];
  let openBox: "label" | "color" | null = null;
  const refreshKnown = (): void => {
    for (const v of layers.visuals.values()) for (const l of v.labels) knownLabels.add(l);
    for (const g of layers.groupVisuals.values()) for (const l of g.labels) knownLabels.add(l);
    for (const v of layers.visuals.values()) {
      if (v.colorTag && !knownColors.includes(v.colorTag)) knownColors.push(v.colorTag);
    }
    for (const g of layers.groupVisuals.values()) {
      if (g.colorTag && !knownColors.includes(g.colorTag)) knownColors.push(g.colorTag);
    }
  };
  refreshKnown();

  // ---- filters (foundation FilterSet over {node, visual} items) ----
  const filters = new FilterSet<FilterItem>([
    {
      key: "type",
      label: "Type",
      isActive: (v) => typeof v === "string" && v.length > 0,
      match: (item, v) =>
        v === "group" ? item.node.kind === "group" : item.visual?.shapeType === v,
    },
    {
      key: "color",
      label: "Color",
      isActive: (v) => typeof v === "string" && v.length > 0,
      match: (item, v) => item.visual?.colorTag === v,
    },
    {
      key: "label",
      label: "Label",
      isActive: (v) => typeof v === "string" && v.length > 0,
      match: (item, v) => item.visual?.labels.includes(String(v)) ?? false,
    },
  ]);

  const filterItems = (): FilterItem[] =>
    layers.state.nodes.map((node) => ({ node, visual: layers.getVisual(node.id) }));

  const nodeFilter = (): ((node: LayerNode) => boolean) | null => {
    if (filters.isEmpty) return null;
    return (node) => {
      const visual = layers.getVisual(node.id);
      return filters.matches({ node, visual });
    };
  };

  // ---- DOM scaffolding ----
  const root = el("div", { class: "layers-panel" });

  // ═══ action bar ═══
  const typeDd = el("div", { class: "ly-type-dd" });
  const addSplit = el("div", { class: "ly-add-split" });
  const addMain = el("button", {
    class: "ly-ib ly-add-main",
    title: "New layer",
    "data-layer-action": "add",
  });
  addMain.appendChild(svg("plus"));
  addMain.addEventListener("click", () => {
    runCommand("layers.add", { shapeType: "rect" });
    typeDd.classList.remove("open");
  });
  const addCaret = el("button", { class: "ly-ib ly-add-caret", title: "Layer type", "data-layer-action": "add" });
  addCaret.textContent = "▾";
  addCaret.addEventListener("click", (e) => {
    e.stopPropagation();
    typeDd.classList.toggle("open");
  });
  for (const type of ["rect", "circle", "triangle"] as const) {
    const item = el("div", { class: "ly-dd-item" });
    item.appendChild(svg(type));
    item.appendChild(document.createTextNode(type.charAt(0).toUpperCase() + type.slice(1)));
    item.addEventListener("click", () => {
      runCommand("layers.add", { shapeType: type as ShapeType });
      typeDd.classList.remove("open");
    });
    typeDd.appendChild(item);
  }
  addSplit.append(addMain, addCaret, typeDd);

  const actionBtn = (
    icon: keyof typeof IC,
    title: string,
    onClick: () => void,
  ): HTMLElement => {
    const btn = el("button", { class: "ly-ib", title, "data-layer-action": "act" });
    btn.appendChild(svg(icon));
    btn.addEventListener("click", onClick);
    return btn;
  };

  const actions = el("div", { class: "ly-actions" });
  actions.append(
    actionBtn("group", "Group Selected (Ctrl+G)", () => runCommand("layers.group-selected")),
    actionBtn("ungroup", "Ungroup", () => runCommand("layers.ungroup-selected")),
    addSplit,
    actionBtn("trash", "Delete", () => runCommand("layers.delete-selected")),
  );

  const actionBar = el("div", { class: "ly-bar ly-bar-actions" }, [actions]);
  root.appendChild(actionBar);

  // ═══ properties (name / opacity+blend / the two manage boxes) ═══
  const nameInput = el("input", { class: "ly-text", type: "text", placeholder: "–" }) as HTMLInputElement;
  const opacityRange = el("input", { class: "ly-range", type: "range", min: "0", max: "100", value: "100" }) as HTMLInputElement;
  const opacityValue = el("span", { class: "ly-ov" }, ["100%"]);
  const blendSelect = el("select", { class: "ly-select" }) as HTMLSelectElement;
  for (const mode of LAYER_BLEND_MODES) {
    const opt = el("option", { value: mode });
    opt.textContent = LAYER_BLEND_LABELS[mode];
    blendSelect.appendChild(opt);
  }

  // Labels summary + toggle (template `lblDisp` + ⊞)
  const labelsSummary = el("div", { class: "ly-ig-display" });
  const labelsToggle = el("button", { class: "ly-cb", title: "Manage labels" });
  labelsToggle.textContent = "⊞";
  const labelsRow = el("div", { class: "ly-ig" });
  labelsRow.append(labelsSummary, labelsToggle);

  // Color summary + toggle (template `colDisp` + ⊞)
  const colorSummary = el("div", { class: "ly-ig-display" });
  const colorToggle = el("button", { class: "ly-cb", title: "Manage colors" });
  colorToggle.textContent = "⊞";
  const colorRow = el("div", { class: "ly-ig" });
  colorRow.append(colorSummary, colorToggle);

  const props = el("div", { class: "ly-props" });
  const row1 = el("div", { class: "ly-pr" });
  row1.append(el("span", { class: "ly-pl" }, ["Name"]), nameInput);
  const row2 = el("div", { class: "ly-pr" });
  row2.append(
    el("span", { class: "ly-pl" }, ["Opac"]),
    opacityRange,
    opacityValue,
    blendSelect,
  );
  // Labels | Color halves side by side (template `.pr-split`)
  const labelsHalf = el("div", { class: "ly-pr ly-pr-half" });
  labelsHalf.append(el("span", { class: "ly-pl" }, ["Labels"]), labelsRow);
  const colorHalf = el("div", { class: "ly-pr ly-pr-half" });
  colorHalf.append(el("span", { class: "ly-pl" }, ["Color"]), colorRow);
  const splitRow = el("div", { class: "ly-pr-split" });
  splitRow.append(labelsHalf, colorHalf);
  props.append(row1, row2, splitRow);
  root.appendChild(props);

  // ── the two collapsible manage boxes (template lbBox / colBox) ──
  const labelBox = el("div", { class: "ly-mb" });
  labelBox.appendChild(el("div", { class: "ly-mh" }, ["Manage Labels"]));
  const labelList = el("div", { class: "ly-mg" });
  labelBox.append(labelList);

  const colorBox = el("div", { class: "ly-mb" });
  colorBox.appendChild(el("div", { class: "ly-mh" }, ["Manage Colors"]));
  const colorList = el("div", { class: "ly-mg" });
  colorBox.append(colorList);

  const boxesWrap = el("div", { class: "ly-boxes" });
  boxesWrap.append(labelBox, colorBox);
  root.appendChild(boxesWrap);

  const closeBoxes = (): void => {
    openBox = null;
    labelBox.classList.remove("open");
    colorBox.classList.remove("open");
  };
  labelsToggle.addEventListener("click", () => {
    if (openBox === "label") closeBoxes();
    else {
      closeBoxes();
      openBox = "label";
      labelBox.classList.add("open");
    }
    renderBoxes();
  });
  colorToggle.addEventListener("click", () => {
    if (openBox === "color") closeBoxes();
    else {
      closeBoxes();
      openBox = "color";
      colorBox.classList.add("open");
    }
    renderBoxes();
  });

  nameInput.addEventListener("change", () => {
    runCommand("layers.rename", { name: nameInput.value });
  });

  // Opacity slider — HISTORY COALESCING: one drag (or one keyboard burst)
  // records ONE history entry whose pre-state is the value before the
  // gesture. `input` fires per pixel of movement; each invocation carries the
  // gesture token so the app-engine history merges them (the command routes
  // the token into the layers engine's coalescing key).
  let opacityToken: string | null = null;
  let opacityTokenAt = 0;
  const opacityGesture = (): string => {
    // fresh token per pointer gesture; keyboard bursts share a token for
    // 600ms (held arrows feel like one continuous adjustment)
    const now = Date.now();
    if (opacityToken == null || now - opacityTokenAt > 600) {
      opacityToken = `opacity-${now}-${Math.random().toString(36).slice(2, 8)}`;
    }
    opacityTokenAt = now;
    return opacityToken;
  };
  opacityRange.addEventListener("pointerdown", () => {
    opacityToken = `opacity-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    opacityTokenAt = Date.now();
  });
  opacityRange.addEventListener("input", () => {
    const v = Number(opacityRange.value);
    opacityValue.textContent = `${v}%`;
    runCommand("layers.set-opacity", { value: v, coalesce: opacityGesture() });
  });
  opacityRange.addEventListener("change", () => {
    const v = Number(opacityRange.value);
    opacityValue.textContent = `${v}%`;
    // final commit rides the SAME token (merges with the gesture's entry)
    runCommand("layers.set-opacity", { value: v, coalesce: opacityToken ?? opacityGesture() });
    opacityToken = null;
  });
  blendSelect.addEventListener("change", () => {
    runCommand("layers.set-blend", { value: blendSelect.value });
  });

  // ═══ filter bar ═══
  const typeSelect = el("select", { class: "ly-select ly-filter-type" }) as HTMLSelectElement;
  for (const [value, label] of [
    ["", "All Types"],
    ["rect", "Rect"],
    ["circle", "Circle"],
    ["triangle", "Triangle"],
    ["group", "Groups"],
  ] as const) {
    const opt = el("option", { value });
    opt.textContent = label;
    typeSelect.appendChild(opt);
  }
  typeSelect.addEventListener("change", () => {
    filters.setValue("type", typeSelect.value || null);
    renderList();
  });

  const colorSelect = el("select", { class: "ly-select ly-filter-color" }) as HTMLSelectElement;
  colorSelect.addEventListener("change", () => {
    filters.setValue("color", colorSelect.value || null);
    renderList();
  });

  const labelSelect = el("select", { class: "ly-select ly-filter-label" }) as HTMLSelectElement;
  labelSelect.addEventListener("change", () => {
    filters.setValue("label", labelSelect.value || null);
    renderList();
  });

  const clearBtn = el("button", { class: "ly-clear", title: "Clear filters" });
  clearBtn.appendChild(svg("x"));
  clearBtn.addEventListener("click", () => {
    filters.clearAll();
    renderFilters();
    renderList();
  });

  const filterBar = el("div", { class: "ly-bar ly-bar-filter" });
  filterBar.append(
    el("span", { class: "ly-fl" }, ["FILTER"]),
    typeSelect,
    colorSelect,
    labelSelect,
    clearBtn,
  );
  root.appendChild(filterBar);

  // ═══ the reusable list (with the specialized template) ═══
  const listHost = el("div", { class: "ly-list-host" });
  root.appendChild(listHost);

  host.replaceChildren(root);

  // ---- the specialized row template (app content inside reusable rows) ----
  // CLICK-ON-NAME RENAME: `pendingRenameId` marks the node whose NEXT
  // rendered row swaps the name span for an inline input (the selection
  // click re-renders the list; the marker survives it). Committing runs
  // the layers.rename command (renames the SELECTED layer — the click
  // selects it).
  let pendingRenameId: string | null = null;
  const template = {
    renderLayerRow: (rowHost: HTMLElement, node: LayerNode, helpers: LayerRowHelpers): void => {
      renderRowContent(rowHost, node, layers.getVisual(node.id), helpers);
    },
    renderGroupRow: (rowHost: HTMLElement, node: LayerNode, helpers: LayerRowHelpers): void => {
      renderRowContent(rowHost, node, null, helpers);
    },
  };

  /** Aggregate visual state of a group's descendant LAYERS. */
  function groupAggregate(nodeId: string): { allHidden: boolean; allLocked: boolean; any: boolean } {
    let layersCount = 0;
    let hidden = 0;
    let locked = 0;
    const walk = (pid: string): void => {
      for (const child of layers.state.nodes) {
        if (child.parentId !== pid) continue;
        if (child.kind === "group") walk(child.id);
        else {
          const v = layers.getVisual(child.id);
          if (!v) continue;
          layersCount += 1;
          if (!v.visible) hidden += 1;
          if (v.locked) locked += 1;
        }
      }
    };
    walk(nodeId);
    return { allHidden: layersCount > 0 && hidden === layersCount, allLocked: layersCount > 0 && locked === layersCount, any: layersCount > 0 };
  }

  function renderRowContent(
    rowHost: HTMLElement,
    node: LayerNode,
    visual: LayerVisualData | null,
    helpers: LayerRowHelpers,
  ): void {
    const isGroup = node.kind === "group";

    // -- col 1: actions --
    const c1 = el("div", { class: "ly-c1" });
    if (visual) {
      // LAYER eye + lock (single-node toggles through commands)
      const eye = el("button", {
        class: `ly-vt${visual.visible ? "" : " hid"}`,
        title: visual.visible ? "Hide" : "Show",
        "data-layer-action": "eye",
      });
      eye.innerHTML = visual.visible ? IC.eye : IC.eyeoff;
      eye.addEventListener("click", (e) => {
        e.stopPropagation();
        runCommand("layers.toggle-visibility", { nodeId: node.id });
      });
      c1.appendChild(eye);

      const lock = el("button", {
        class: `ly-lk${visual.locked ? " on" : ""}`,
        title: visual.locked ? "Unlock" : "Lock",
        "data-layer-action": "lock",
      });
      lock.innerHTML = visual.locked ? IC.lock : IC.unlock;
      lock.addEventListener("click", (e) => {
        e.stopPropagation();
        runCommand("layers.toggle-lock", { nodeId: node.id });
      });
      c1.appendChild(lock);
    } else if (isGroup) {
      // GROUP eye + lock — aggregate state, cascade through commands
      // (template `toggleVis`/`toggleLock` parity: the group's new state
      // applies to every descendant layer)
      const agg = groupAggregate(node.id);
      const eye = el("button", {
        class: `ly-vt${agg.allHidden ? " hid" : ""}`,
        title: agg.allHidden ? "Show group" : "Hide group",
        "data-layer-action": "eye",
      });
      eye.innerHTML = agg.allHidden ? IC.eyeoff : IC.eye;
      eye.addEventListener("click", (e) => {
        e.stopPropagation();
        runCommand("layers.toggle-visibility", { nodeId: node.id });
      });
      c1.appendChild(eye);

      const lock = el("button", {
        class: `ly-lk${agg.allLocked ? " on" : ""}`,
        title: agg.allLocked ? "Unlock group" : "Lock group",
        "data-layer-action": "lock",
      });
      lock.innerHTML = agg.allLocked ? IC.lock : IC.unlock;
      lock.addEventListener("click", (e) => {
        e.stopPropagation();
        runCommand("layers.toggle-lock", { nodeId: node.id });
      });
      c1.appendChild(lock);
    }
    if (isGroup) {
      const chev = el("button", {
        class: "ly-vt",
        title: node.expanded ? "Collapse" : "Expand",
        "data-layer-action": "expand",
      });
      chev.innerHTML = node.expanded ? IC.chevD : IC.chevR;
      chev.addEventListener("click", (e) => {
        e.stopPropagation();
        runCommand("layers.toggle-expanded", { nodeId: node.id, expanded: !node.expanded });
      });
      c1.appendChild(chev);
    }

    // -- col 2: thumbnail --
    const c2 = el("div", { class: "ly-c2" });
    const thumb = el("div", { class: `ly-th${isGroup ? " gt" : ""}` });
    if (!isGroup && visual) {
      thumb.classList.add(`ly-th-${visual.shapeType}`);
      thumb.style.background = shapeThumbBackground(visual);
      thumb.appendChild(svg(visual.shapeType as "rect" | "circle" | "triangle"));
      thumb.title = visual.shapeType;
    } else if (isGroup) {
      thumb.appendChild(svg("group"));
    }
    c2.appendChild(thumb);

    // -- col 3: info (the name is CLICK-RENAMEABLE — click it once and an
    //    inline input takes its place; the type sub-title rides along) --
    const c3 = el("div", { class: "ly-c3" });
    const typeLabel = visual ? visual.shapeType : "group";
    if (pendingRenameId === node.id) {
      // the INLINE RENAME input (data-layer-action — the component ignores
      // row clicks inside it)
      const input = el("input", {
        type: "text",
        class: "ly-ln-input",
        value: node.name,
        "aria-label": `Rename ${node.name}`,
        maxlength: "120",
        "data-layer-action": "rename",
      }) as HTMLInputElement;
      c3.appendChild(input);
      // focus after mount (the row is still being built)
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
      const commit = (): void => {
        pendingRenameId = null;
        const name = input.value.trim();
        if (name.length > 0 && name !== node.name) {
          runCommand("layers.rename", { name });
        } else {
          // nothing changed — re-render to restore the name span
          layers.mutate(() => {});
        }
      };
      input.addEventListener("blur", commit, { once: true });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") input.blur();
        if (e.key === "Escape") {
          input.value = node.name;
          input.blur();
        }
        e.stopPropagation();
      });
      input.addEventListener("click", (e) => e.stopPropagation());
    } else {
      const name = el("div", { class: "ly-ln" }, [node.name]);
      name.title = `${node.name} — click to rename`;
      // the original TYPE sub-title beside the name label (what the object
      // is, independent of the renameable display name)
      name.appendChild(
        el("span", { class: "ly-ln-type", "aria-hidden": "true" }, [typeLabel]),
      );
      // CLICK ON THE NAME starts the rename: select the row first (the
      // component's own click selection is suppressed by the stopPropagation
      // — we run it through the template helpers so the re-render rebuilds
      // this row with the input in place)
      name.addEventListener("click", (e) => {
        e.stopPropagation();
        pendingRenameId = node.id;
        helpers.select(node.id, {
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
        });
        // the selection re-render rebuilds the row with the input; when the
        // row was ALREADY selected (no state change → no re-render) the
        // input never mounts — force one re-render on the next frame
        requestAnimationFrame(() => {
          if (
            pendingRenameId === node.id &&
            rowHost.isConnected &&
            rowHost.querySelector(".ly-ln") != null
          ) {
            layers.mutate(() => {});
          }
        });
      });
      c3.appendChild(name);
    }
    const rowLabels = isGroup ? layers.getGroupVisual(node.id).labels : (visual?.labels ?? []);
    if (visual) {
      const meta = el("div", { class: "ly-lm" }, [
        `${visual.opacity}%  ${LAYER_BLEND_LABELS[visual.blendMode]}`,
      ]);
      c3.appendChild(meta);
    } else if (isGroup) {
      const count = layers.state.nodes.filter((n) => n.parentId === node.id).length;
      const gv = layers.getGroupVisual(node.id);
      const parts = [`${count} item${count === 1 ? "" : "s"}`];
      if (gv.opacity !== 100) parts.push(`${gv.opacity}%`);
      if (gv.blendMode !== "source-over") parts.push(LAYER_BLEND_LABELS[gv.blendMode]);
      c3.appendChild(el("div", { class: "ly-lm" }, [parts.join("  ")]));
    }
    if (rowLabels.length > 0) {
      const tags = el("div", { class: "ly-ltags" });
      for (const label of rowLabels) {
        tags.appendChild(el("span", { class: "ly-tb" }, [label]));
      }
      c3.appendChild(tags);
    }

    // -- col 4: detail grid --
    const c4 = el("div", { class: "ly-c4" });
    const typeCell = el("div", { class: "ly-c4-cell", title: visual ? visual.shapeType : "group" });
    typeCell.innerHTML = visual
      ? IC[visual.shapeType as "rect" | "circle" | "triangle"]
      : IC.group;
    const groupOpacity = isGroup ? layers.getGroupVisual(node.id).opacity : null;
    const alphaCell = el("div", {
      class: `ly-c4-cell${
        (visual != null && visual.opacity < 100) || (groupOpacity != null && groupOpacity < 100) ? " active" : ""
      }`,
      title: visual
        ? `Opacity: ${visual.opacity}%`
        : groupOpacity != null
          ? `Group opacity: ${groupOpacity}%`
          : "",
    });
    alphaCell.innerHTML = IC.alpha;
    const fxCell = el("div", { class: "ly-c4-cell", title: "Effects" });
    fxCell.innerHTML = IC.fx;
    fxCell.style.opacity = "0.25";
    const maskCell = el("div", { class: "ly-c4-cell", title: "Mask" });
    maskCell.innerHTML = IC.mask;
    maskCell.style.opacity = "0.25";
    c4.append(typeCell, alphaCell, fxCell, maskCell);

    // -- color-tag accent (rows; the group BOX accent is applied after
    //    render by applyGroupBoxAccents — the template host isn't attached
    //    to its box yet when this runs) --
    const colorTag = isGroup ? layers.getGroupVisual(node.id).colorTag : (visual?.colorTag ?? null);
    if (colorTag) {
      rowHost.style.setProperty("--ly-tag", colorTag);
      rowHost.classList.add("tagged");
    } else {
      rowHost.style.setProperty("--ly-tag", "transparent");
    }

    rowHost.append(c1, c2, c3, c4);
  }

  // ---- list mounting / re-render (filter changes remount) ----
  let listDispose: (() => void) | null = null;
  const viewWithContext: LayersViewContext = {
    ...view,
    getNodeFilter: () => nodeFilter(),
  };

  /** Apply group color-tag accents to the reusable group boxes. The row
   *  template runs BEFORE the row is attached to its `.layer-group` box, so
   *  the app applies the box-level accent after every render (app-driven
   *  styling of reusable structure — template `.grp-box` --c-tag parity). */
  function applyGroupBoxAccents(): void {
    for (const node of layers.state.nodes) {
      if (node.kind !== "group") continue;
      const box = listHost.querySelector(`.layer-group[data-id="${node.id}"]`);
      if (box instanceof HTMLElement) {
        box.style.setProperty("--ly-tag", layers.getGroupVisual(node.id).colorTag ?? "transparent");
      }
    }
  }

  function renderList(): void {
    listDispose?.();
    listDispose = null;
    if (disposed) return;
    listDispose = mountLayersView(viewWithContext, template, listHost);
    applyGroupBoxAccents();
  }

  // ---- properties / filters / manage-boxes rendering ----
  /** The selection's visual entries: LAYER visuals + GROUP visuals. */
  function selectionVisuals(): { visuals: LayerVisualData[]; groupIds: string[] } {
    const sel = new Set(layers.state.selectedIds);
    const visuals: LayerVisualData[] = [];
    const groupIds: string[] = [];
    for (const node of layers.state.nodes) {
      if (!sel.has(node.id)) continue;
      if (node.kind === "layer") {
        const v = layers.getVisual(node.id);
        if (v) visuals.push(v);
      } else {
        groupIds.push(node.id);
      }
    }
    return { visuals, groupIds };
  }

  function renderProps(): void {
    const { visuals, groupIds } = selectionVisuals();
    const hasSelection = visuals.length + groupIds.length > 0;

    // Per-node OWN compositing values — layers carry their visual, groups
    // carry their own group visual (the cascade onto descendants is applied
    // at board render time; the group keeps a single source of truth).
    const sel = new Set(layers.state.selectedIds);
    const own: Array<{ opacity: number; blendMode: LayerBlendMode }> = [];
    const names: string[] = [];
    for (const node of layers.state.nodes) {
      if (!sel.has(node.id)) continue;
      names.push(node.name);
      if (node.kind === "layer") {
        const v = layers.getVisual(node.id);
        if (v) own.push({ opacity: v.opacity, blendMode: v.blendMode });
      } else {
        const g = layers.getGroupVisual(node.id);
        own.push({ opacity: g.opacity, blendMode: g.blendMode });
      }
    }

    const uniqueNames = [...new Set(names)];
    nameInput.value = uniqueNames.length === 1 ? uniqueNames[0] : "";
    nameInput.placeholder = uniqueNames.length > 1 ? "(multiple)" : "–";

    if (own.length > 0) {
      const opacities = [...new Set(own.map((o) => o.opacity))];
      opacityRange.value = String(opacities.length === 1 ? opacities[0] : 100);
      opacityValue.textContent = `${opacities.length === 1 ? opacities[0] : "–"}%`;
      const blends = [...new Set(own.map((o) => o.blendMode))];
      blendSelect.value = blends.length === 1 ? blends[0] : "source-over";
    } else {
      opacityRange.value = "100";
      opacityValue.textContent = "100%";
      blendSelect.value = "source-over";
    }
    // groups edit their own opacity/blend like layers (no disabling)
    opacityRange.disabled = own.length === 0;
    blendSelect.disabled = own.length === 0;

    // Labels summary: union of the selection's labels (chips)
    labelsSummary.replaceChildren();
    if (!hasSelection) {
      labelsSummary.appendChild(el("span", { class: "ly-dim" }, ["none"]));
    } else {
      const all = new Set<string>();
      for (const v of visuals) for (const l of v.labels) all.add(l);
      for (const gid of groupIds) for (const l of layers.getGroupVisual(gid).labels) all.add(l);
      if (all.size === 0) {
        labelsSummary.appendChild(el("span", { class: "ly-dim" }, ["none"]));
      } else {
        for (const l of [...all].slice(0, 4)) {
          labelsSummary.appendChild(el("span", { class: "ly-lchip" }, [l.length > 6 ? `${l.slice(0, 5)}…` : l]));
        }
        if (all.size > 4) labelsSummary.appendChild(el("span", { class: "ly-dim" }, [`+${all.size - 4}`]));
      }
    }

    // Color summary: the single shared tag or None
    colorSummary.replaceChildren();
    if (!hasSelection) {
      colorSummary.appendChild(el("span", { class: "ly-dim" }, ["none"]));
    } else {
      const tags = new Set<string>();
      for (const v of visuals) if (v.colorTag) tags.add(v.colorTag);
      for (const gid of groupIds) {
        const t = layers.getGroupVisual(gid).colorTag;
        if (t) tags.add(t);
      }
      if (tags.size === 1) {
        const [c] = [...tags];
        const swatch = el("span", { class: "ly-csw", style: `background:${c}` });
        colorSummary.append(swatch, el("span", { class: "ly-chex" }, [c]));
      } else {
        colorSummary.appendChild(el("span", { class: "ly-dim" }, ["none"]));
      }
    }
  }

  /** The two manage boxes (template `_renderBox` — label & color variants). */
  function renderBoxes(): void {
    // ---- labels box ----
    labelList.replaceChildren();
    const addRow = el("div", { class: "ly-ag" });
    addRow.textContent = "+";
    addRow.title = "Add label";
    addRow.addEventListener("click", () => {
      const input = el("input", { class: "ly-cin", type: "text", placeholder: "Label name…", maxlength: "16" }) as HTMLInputElement;
      const ok = el("button", { class: "ly-cc", title: "Add" });
      ok.appendChild(svg("check"));
      const submit = (): void => {
        const value = input.value.trim();
        if (value && !knownLabels.has(value)) knownLabels.add(value);
        renderBoxes();
        // template parity: a single selection without labels gains the new one
        const { visuals, groupIds } = selectionVisuals();
        if (visuals.length === 1 && groupIds.length === 0 && visuals[0].labels.length === 0) {
          runCommand("layers.toggle-label", { label: value });
        }
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") submit();
      });
      ok.addEventListener("click", submit);
      addRow.replaceChildren(input, ok);
      addRow.classList.add("editing");
      input.focus();
    });
    labelList.appendChild(addRow);

    // "None" — clears every label from the selection
    const selLabelIds = (): { visuals: LayerVisualData[]; groupIds: string[] } => selectionVisuals();
    const noneRow = (active: boolean, onPick: () => void, onDelete?: () => void): HTMLElement => {
      const row = el("div", { class: `ly-mi${active ? " on" : ""}` });
      const label = el("span", { class: "ly-mi-label" });
      row.appendChild(label);
      row.addEventListener("click", onPick);
      if (onDelete) {
        const del = el("span", { class: "ly-mx", title: "Remove" });
        del.textContent = "×";
        del.addEventListener("click", (e) => {
          e.stopPropagation();
          onDelete();
        });
        row.appendChild(del);
      }
      return row;
    };

    const selInfo = selLabelIds();
    const noneActive = selInfo.visuals.length + selInfo.groupIds.length === 0
      || (selInfo.visuals.every((v) => v.labels.length === 0) && selInfo.groupIds.every((g) => layers.getGroupVisual(g).labels.length === 0));
    const noneLabelRow = noneRow(noneActive, () => {
      const { visuals, groupIds } = selectionVisuals();
      if (visuals.length + groupIds.length === 0) return;
      if (visuals.some((v) => v.labels.length > 0) || groupIds.some((g) => layers.getGroupVisual(g).labels.length > 0)) {
        // clear through commands (one per node — the doc engine wraps them in
        // a transaction when routed via clearLabels…; here we toggle each)
        const anyLabeled = [...visuals.map((v) => v.labels), ...groupIds.map((g) => layers.getGroupVisual(g).labels)]
          .some((ls) => ls.length > 0);
        if (anyLabeled) runCommand("layers.clear-labels");
      }
    });
    noneLabelRow.firstChild?.replaceWith(el("span", { class: "ly-mi-label" }, ["None"]));
    labelList.appendChild(noneLabelRow);

    for (const label of knownLabels) {
      const { visuals, groupIds } = selectionVisuals();
      const active = visuals.length + groupIds.length > 0
        && visuals.every((v) => v.labels.includes(label))
        && groupIds.every((g) => layers.getGroupVisual(g).labels.includes(label));
      const row = noneRow(active, () => runCommand("layers.toggle-label", { label }), () => {
        knownLabels.delete(label);
        renderBoxes();
      });
      (row.firstChild as HTMLElement).replaceWith(el("span", { class: "ly-mi-label" }, [label]));
      labelList.appendChild(row);
    }

    // ---- colors box ----
    colorList.replaceChildren();
    const addColorRow = el("div", { class: "ly-ag ly-ag-color" });
    addColorRow.textContent = "+";
    addColorRow.title = "Add color";
    addColorRow.addEventListener("click", () => {
      // template color picker: preview + hue + lightness sliders
      const preview = el("div", { class: "ly-cpv" });
      const hue = el("input", { class: "ly-cp-range ly-cp-hue", type: "range", min: "0", max: "360", value: "30" }) as HTMLInputElement;
      const lit = el("input", { class: "ly-cp-range ly-cp-lit", type: "range", min: "0", max: "100", value: "50" }) as HTMLInputElement;
      const add = el("button", { class: "ly-cc ly-cc-add", title: "Add color" });
      add.textContent = "+ Add Color";
      const update = (): void => {
        const hex = hslToHex(Number(hue.value), 100, Number(lit.value));
        preview.style.background = hex;
        lit.style.background = `linear-gradient(to right, hsl(${hue.value},100%,0%), hsl(${hue.value},100%,50%), hsl(${hue.value},100%,100%))`;
      };
      hue.addEventListener("input", update);
      lit.addEventListener("input", update);
      update();
      add.addEventListener("click", () => {
        const hex = hslToHex(Number(hue.value), 100, Number(lit.value));
        if (!knownColors.includes(hex)) knownColors.push(hex);
        renderBoxes();
        // template parity: a single selection without a tag gains the new color
        const { visuals, groupIds } = selectionVisuals();
        if (visuals.length === 1 && groupIds.length === 0 && !visuals[0].colorTag) {
          runCommand("layers.set-color-tag", { value: hex });
        }
      });
      addColorRow.replaceChildren(preview, hue, lit, add);
      addColorRow.classList.add("editing");
    });
    colorList.appendChild(addColorRow);

    const noneColorRow = noneRow(
      selectionVisuals().visuals.every((v) => !v.colorTag)
        && selectionVisuals().groupIds.every((g) => !layers.getGroupVisual(g).colorTag),
      () => runCommand("layers.set-color-tag", { value: null }),
    );
    noneColorRow.firstChild?.replaceWith(el("span", { class: "ly-mi-label" }, ["None"]));
    colorList.appendChild(noneColorRow);

    for (const color of knownColors) {
      const { visuals, groupIds } = selectionVisuals();
      const active = visuals.length + groupIds.length > 0
        && visuals.every((v) => v.colorTag === color)
        && groupIds.every((g) => layers.getGroupVisual(g).colorTag === color);
      const row = noneRow(active, () => runCommand("layers.set-color-tag", { value: color }), () => {
        const i = knownColors.indexOf(color);
        if (i >= 0) knownColors.splice(i, 1);
        renderBoxes();
      });
      const label = el("span", { class: "ly-mi-label" });
      label.append(
        el("span", { class: "ly-mi-sw", style: `background:${color}` }),
        el("span", {}, [color]),
      );
      (row.firstChild as HTMLElement).replaceWith(label);
      colorList.appendChild(row);
    }
  }

  function renderFilters(): void {
    typeSelect.value = String(filters.getValue("type") ?? "");
    // color options: All + palette + in-use tags
    const currentColor = String(filters.getValue("color") ?? "");
    colorSelect.replaceChildren(
      el("option", { value: "" }, ["All Colors"]),
    );
    const inUse = new Set<string>();
    for (const v of layers.visuals.values()) if (v.colorTag) inUse.add(v.colorTag);
    for (const g of layers.groupVisuals.values()) if (g.colorTag) inUse.add(g.colorTag);
    for (const color of [...TAG_COLORS, ...inUse].filter((c, i, a) => a.indexOf(c) === i)) {
      const opt = el("option", { value: color }, [color]);
      colorSelect.appendChild(opt);
    }
    colorSelect.value = currentColor;
    // label options: All + known labels
    const currentLabel = String(filters.getValue("label") ?? "");
    labelSelect.replaceChildren(el("option", { value: "" }, ["All Labels"]));
    const labels = new Set<string>(knownLabels);
    for (const v of layers.visuals.values()) for (const l of v.labels) labels.add(l);
    for (const label of labels) {
      labelSelect.appendChild(el("option", { value: label }, [label]));
    }
    labelSelect.value = currentLabel;
  }

  // ---- subscriptions ----
  // NOTE: the list is mounted FIRST (renderList below subscribes the
  // reusable component), and only THEN does the panel subscribe — so on
  // every state change the list rebuilds its rows first and the panel's
  // group-box accent pass (which queries the fresh DOM) runs after it.
  renderProps();
  renderFilters();
  renderBoxes();
  renderList();
  const unsub = layers.onStateChange(() => {
    if (disposed) return;
    refreshKnown();
    renderProps();
    renderFilters();
    if (openBox) renderBoxes();
    applyGroupBoxAccents();
  });

  // close the type dropdown on outside clicks
  const onDocClick = (e: MouseEvent): void => {
    if (!(e.target as HTMLElement).closest(".ly-add-split")) {
      typeDd.classList.remove("open");
    }
  };
  document.addEventListener("click", onDocClick);

  return () => {
    disposed = true;
    unsub();
    document.removeEventListener("click", onDocClick);
    listDispose?.();
    listDispose = null;
    host.replaceChildren();
  };
}

/** Thumbnail background per shape type (geometry hint + shape color). */
function shapeThumbBackground(visual: LayerVisualData): string {
  return `color-mix(in srgb, ${visual.colorTag ?? "#D9FF66"} 45%, transparent)`;
}
