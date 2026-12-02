/**
 * Reusable UI (vanilla) — Dock Tree Editor (the floating DEV PANEL's body)
 * ==================================================================
 *
 * The interactive editor of the docking layout tree — mounted inside the
 * FLOATING dev-panel window (docking-root's createDevPanel) and living
 * OUTSIDE the docking tree by design: it edits the tree, so it must never
 * be a node in it. Renders every node of the layout as an indented row and
 * provides TOTAL-FREEDOM editing, all routed through the
 * {@link DockingViewContext}:
 *
 *   - rows: kind icon, label (panels carry their name; groups their type),
 *     id chip, flexGrow, and hover actions;
 *   - POINTER DRAG on the handle:
 *       · between sibling rows (drop line) → insert at that position
 *         (Adopt into the shared parent — works for row/col children and
 *         tabs alike, across parents);
 *       · ONTO a row's body → INTO that node: a row/col/tabs/embed node
 *         ADOPTS the dragged dock as its child/tab; a PANEL row becomes
 *         the ANCHOR of a new ROW parent — {panel, dragged} wrapped in a
 *         row container at the panel's slot ("the other becomes its
 *         parent, row parenting by default");
 *   - parent-type editing: the type button cycles row → col → tabs → row
 *     (full parenting-type conversion, in place); the bar button cycles
 *     a tabs group's bar side; ⤓ dissolves (unwraps) a container;
 *   - rename: double-click a panel row (inline input);
 *   - close (✕) any node; click a row to focus its dock;
 *   - import/export: the compact tree format through the context's
 *     serialization hooks;
 *   - add-panel presets: the host app's list (label + contentType) —
 *     mounted through ctx.addPanel.
 *
 * The component never imports a domain engine — it is a pure view over the
 * DockingViewContext, exactly like the docking surface itself.
 *
 * Architecture position: shared/reusable-ui/vanilla/docking (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import type {
  BarSide,
  ContentType,
  DockId,
  DockNode,
  EdgeRegion,
} from "@shared/domain-foundation";
import { find } from "@shared/domain-foundation";
import type { DockingViewContext } from "./context";
import { applyStyles, cls, el, svgEl } from "./dom";
import "../styles/docking.css";

// ─── options ─────────────────────────────────────────────────────────────────

/** One add-panel preset button (the host app's live content types). */
export interface DockTreeAddPreset {
  label: string;
  contentType: ContentType;
  minW?: number;
  minH?: number;
}

export interface DockTreeEditorOptions {
  /** Buttons for the "add panel" grid (omitted → the grid is hidden). */
  addPanelPresets?: readonly DockTreeAddPreset[];
  /** Hide the editor's own title row's title + id badge (the floating dev
   *  panel window chrome already carries them). The help + import/export
   *  buttons stay. */
  compactHead?: boolean;
}

// ─── row model ───────────────────────────────────────────────────────────────

type ParentKind = "root" | "row" | "col" | "tabs" | "embed-center" | "embed-zone" | "embed-float";

interface TreeRow {
  node: DockNode;
  depth: number;
  parentId: DockId | null;
  parentKind: ParentKind;
  /** child index within a row/col/tabs parent (−1 under embed zones/floats). */
  index: number;
  /** embed zone edge label (embed-zone parents). */
  zone?: EdgeRegion;
  hasChildren: boolean;
}

/** Flatten the layout into display rows (depth-first). */
function computeRows(root: DockNode): TreeRow[] {
  const rows: TreeRow[] = [];
  const pushNode = (
    node: DockNode,
    depth: number,
    parentId: DockId | null,
    parentKind: ParentKind,
    index: number,
    zone?: EdgeRegion,
  ): void => {
    const hasChildren =
      node.type === "row" || node.type === "col"
        ? node.children.length > 0
        : node.type === "tabs"
          ? node.children.length > 0
          : node.type === "embed"
            ? node.centerNode != null || Object.values(node.zones).some((z) => z != null) || node.floats.length > 0
            : false;
    rows.push({ node, depth, parentId, parentKind, index, zone, hasChildren });
    switch (node.type) {
      case "row":
      case "col":
      case "tabs":
        node.children.forEach((c, i) => pushNode(c, depth + 1, node.id, node.type, i));
        break;
      case "embed":
        // the WRAPPED center node first (a float-embedded parent keeps its
        // whole subtree as the host's center content)
        if (node.centerNode) {
          pushNode(node.centerNode, depth + 1, node.id, "embed-center", -1);
        }
        for (const edge of ["top", "bottom", "left", "right"] as EdgeRegion[]) {
          const z = node.zones[edge];
          if (z) pushNode(z, depth + 1, node.id, "embed-zone", -1, edge);
        }
        node.floats.forEach((f) => pushNode(f.node, depth + 1, node.id, "embed-float", -1));
        break;
      default:
        break;
    }
  };
  pushNode(root, 0, null, "root", -1);
  return rows;
}

// ─── icons ───────────────────────────────────────────────────────────────────

function icon(children: SVGElement[]): SVGElement {
  const svg = svgEl("svg", {
    class: "dte-i",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.8",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  for (const c of children) svg.appendChild(c);
  return svg;
}

const P = (d: string): SVGElement => svgEl("path", { d });

function kindIcon(node: DockNode): SVGElement {
  switch (node.type) {
    case "panel":
      return icon([svgEl("rect", { x: "4", y: "4", width: "16", height: "16", rx: "3" })]);
    case "row":
      return icon([
        svgEl("rect", { x: "3", y: "5", width: "7.5", height: "14", rx: "2" }),
        svgEl("rect", { x: "13.5", y: "5", width: "7.5", height: "14", rx: "2" }),
      ]);
    case "col":
      return icon([
        svgEl("rect", { x: "5", y: "3", width: "14", height: "7.5", rx: "2" }),
        svgEl("rect", { x: "5", y: "13.5", width: "14", height: "7.5", rx: "2" }),
      ]);
    case "tabs":
      return icon([
        P("M4 7.5a2 2 0 0 1 2-2h5l2 2.5h5a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"),
      ]);
    case "embed":
      return icon([
        svgEl("rect", { x: "4", y: "4", width: "16", height: "16", rx: "3", "stroke-dasharray": "3 2.4" }),
      ]);
  }
}

const unwrapIcon = (): SVGElement => icon([P("M4 12h16M9 7l-5 5 5 5M15 7l5 5-5 5")]);
const closeIcon = (): SVGElement => icon([P("M6 6l12 12M18 6L6 18")]);
const barSideIcon = (): SVGElement => icon([P("M4 6h16M7 12h10M9 18h6")]);
const handleIcon = (): SVGElement =>
  icon([
    svgEl("circle", { cx: "9.5", cy: "6", r: "1.4", fill: "currentColor", stroke: "none" }),
    svgEl("circle", { cx: "14.5", cy: "6", r: "1.4", fill: "currentColor", stroke: "none" }),
    svgEl("circle", { cx: "9.5", cy: "12", r: "1.4", fill: "currentColor", stroke: "none" }),
    svgEl("circle", { cx: "14.5", cy: "12", r: "1.4", fill: "currentColor", stroke: "none" }),
    svgEl("circle", { cx: "9.5", cy: "18", r: "1.4", fill: "currentColor", stroke: "none" }),
    svgEl("circle", { cx: "14.5", cy: "18", r: "1.4", fill: "currentColor", stroke: "none" }),
  ]);

// ─── component ───────────────────────────────────────────────────────────────

/**
 * Mount the dock-tree editor into `host` (the floating dev-panel window's
 * body). Returns a dispose function removing listeners and DOM.
 *
 * MULTI-SELECTION: Ctrl+Click toggles a row in the SHARED dock selection
 * (the same model the corner-bar toggles drive — the surface highlights the
 * docks with .dock-selected), Shift+Click range-selects same-parent rows,
 * plain Click focuses and clears. Right-click opens the REPOSITION context
 * menu: with 2+ rows selected it offers "reposition to <parent type>" —
 * a new row/col/tabs/embed parent is created and the selected docks move
 * into it, at the first member's slot (direction/orientation options per
 * parent type: row/col order, tabs bar side, embed host + zone).
 */
export function mountDockTreeEditor(
  ctx: DockingViewContext,
  host: HTMLElement,
  options?: DockTreeEditorOptions,
): () => void {
  let destroyed = false;
  /** The import/export area is open. */
  let ioOpen = false;
  /** The row being renamed inline (panel rows only). */
  let renamingId: DockId | null = null;
  /** The open reposition context menu (right-click) — null when closed. */
  let contextMenu: { el: HTMLElement; removeOutside: () => void } | null = null;

  const root = el("div", { class: "dte-root" });

  // ---- header ----
  const head = el("div", { class: cls("dte-head", options?.compactHead && "dte-head-compact") });
  const title = el("span", { class: "dte-title" }, ["Dock Tree"]);
  const idBadge = el("span", { class: "dte-id" }, ["#0"]);
  const ioBtn = el("button", { type: "button", class: "dte-hbtn", title: "Import / Export layout" }, ["⇄"]);
  const helpBtn = el(
    "button",
    {
      type: "button",
      class: "dte-hbtn",
      title: "Drag the handle: between rows = insert there · onto a row = INTO that node (a panel row becomes the anchor of a new ROW parent). The type button cycles parenting row→col→tabs · bar cycles tab side · ⤓ unwraps · double-click renames.",
    },
    ["?"],
  );
  if (options?.compactHead) {
    head.append(helpBtn, ioBtn);
  } else {
    head.append(title, idBadge, helpBtn, ioBtn);
  }
  root.appendChild(head);

  // ---- import / export area (hidden by default) ----
  const ioArea = el("div", { class: "dte-io" });
  ioArea.style.display = "none";
  const ioRow = el("div", { class: "dte-io-row" });
  const exportBtn = el("button", { type: "button", class: "dte-btn" }, ["Export current"]);
  const loadBtn = el("button", { type: "button", class: "dte-btn dte-btn-accent" }, ["Load pasted"]);
  ioRow.append(exportBtn, loadBtn);
  const ioError = el("div", { class: "dte-io-error" });
  ioError.style.display = "none";
  const textarea = el("textarea", {
    class: "dte-io-text",
    "aria-label": "Layout text (compact or JSON)",
  }) as HTMLTextAreaElement;
  textarea.placeholder =
    'Paste a tree here. Compact format:\ncol {\n  row {\n    panel "Chart" chart\n    panel "Table" table\n  }\n  panel "Notes" text\n}\n\n…or JSON: {"type":"col","children":[...]}';
  ioArea.append(ioRow, textarea, ioError);
  root.appendChild(ioArea);

  ioBtn.addEventListener("click", () => {
    ioOpen = !ioOpen;
    ioArea.style.display = ioOpen ? "flex" : "none";
  });
  exportBtn.addEventListener("click", () => {
    textarea.value = ctx.exportLayout();
    ioError.style.display = "none";
  });
  loadBtn.addEventListener("click", () => {
    const err = ctx.importLayout(textarea.value);
    if (err) {
      ioError.textContent = `⚠ ${err}`;
      ioError.style.display = "";
    } else {
      ioError.style.display = "none";
      ioOpen = false;
      ioArea.style.display = "none";
    }
  });

  // ---- add-panel presets ----
  const presets = options?.addPanelPresets;
  if (presets && presets.length > 0) {
    const grid = el("div", { class: "dte-add" });
    for (const preset of presets) {
      const btn = el("button", { type: "button", class: "dte-add-btn", title: `Add ${preset.label} panel` }, [
        `+ ${preset.label}`,
      ]);
      btn.addEventListener("click", () => {
        ctx.addPanel(preset.label, preset.contentType, undefined, {
          minW: preset.minW ?? 0,
          minH: preset.minH ?? 0,
        });
      });
      grid.appendChild(btn);
    }
    root.appendChild(grid);
  }

  // ---- the tree list ----
  const list = el("div", { class: "dte-list", role: "tree", "aria-label": "Docking layout tree" });
  root.appendChild(list);
  host.replaceChildren(root);

  // ── drag session ──────────────────────────────────────────────────────────
  interface DragSession {
    id: DockId;
    /** ids of the dragged subtree — never valid drop targets. */
    subtree: Set<DockId>;
    /** current drop target descriptor (recomputed per pointermove). */
    target:
      | { kind: "into"; rowId: DockId }
      | { kind: "insert"; parentId: DockId; toIndex: number; beforeRowId: DockId | null }
      | null;
    pointerId: number;
  }
  let drag: DragSession | null = null;
  let dropLine: HTMLElement | null = null;

  const rowById = (id: DockId): HTMLElement | null =>
    list.querySelector<HTMLElement>(`.dte-row[data-id="${cssEscape(id)}"]`);

  const showDropLine = (beforeRowId: DockId | null, parentId: DockId | null): void => {
    if (dropLine == null) dropLine = el("div", { class: "dte-drop", "aria-hidden": "true" });
    dropLine.setAttribute("data-parent", parentId ?? "");
    if (beforeRowId == null) {
      list.appendChild(dropLine);
    } else {
      const rowEl = rowById(beforeRowId);
      if (rowEl) list.insertBefore(dropLine, rowEl);
      else list.appendChild(dropLine);
    }
  };

  const clearDropFeedback = (): void => {
    if (dropLine != null) {
      dropLine.remove();
      dropLine = null;
    }
    list.querySelectorAll(".dte-row.drop-into").forEach((n) => n.classList.remove("drop-into"));
  };

  /** Compute the drop target under a pointer Y (row-relative bands). */
  const computeTarget = (clientY: number): DragSession["target"] => {
    if (drag == null) return null;
    const rows = Array.from(list.querySelectorAll<HTMLElement>(".dte-row"));
    for (const rowEl of rows) {
      const rect = rowEl.getBoundingClientRect();
      if (clientY < rect.top || clientY > rect.bottom) continue;
      const id = rowEl.dataset["id"];
      if (id == null || drag.subtree.has(id)) return null; // over the source — nothing
      const rel = (clientY - rect.top) / Math.max(1, rect.height);
      const row = rowsById.get(id);
      if (row == null) return null;
      // middle band → INTO this node
      if (rel > 0.3 && rel < 0.7) {
        return { kind: "into", rowId: id };
      }
      // edge bands → insertion among its siblings (array parents only)
      if (row.parentKind === "row" || row.parentKind === "col" || row.parentKind === "tabs") {
        const parentId = row.parentId as DockId;
        const before = rel <= 0.3;
        let toIndex = before ? row.index : row.index + 1;
        // same-parent removal shifts later indexes by one
        const srcFound = find(ctx.getLayout(), drag.id);
        if (srcFound?.parent?.id === parentId) {
          const fromIdx = srcFound.idx;
          if (typeof fromIdx === "number" && fromIdx < toIndex) toIndex -= 1;
        }
        return {
          kind: "insert",
          parentId,
          toIndex,
          beforeRowId: before ? id : nextSiblingRowId(id),
        };
      }
      // embed zone/float or root parent — only the INTO band applies
      return rel > 0.3 && rel < 0.7 ? { kind: "into", rowId: id } : null;
    }
    // below every row → append into the LAST row's parent, or the root
    const lastRow = rows[rows.length - 1];
    const lastId = lastRow?.dataset["id"];
    if (lastId != null) {
      const row = rowsById.get(lastId);
      if (row && (row.parentKind === "row" || row.parentKind === "col" || row.parentKind === "tabs")) {
        const parentId = row.parentId as DockId;
        let toIndex = row.index + 1;
        const srcFound = find(ctx.getLayout(), drag.id);
        if (srcFound?.parent?.id === parentId) {
          const fromIdx = srcFound.idx;
          if (typeof fromIdx === "number" && fromIdx < toIndex) toIndex -= 1;
        }
        return { kind: "insert", parentId, toIndex, beforeRowId: null };
      }
    }
    return null;
  };

  const nextSiblingRowId = (id: DockId): DockId | null => {
    const rowEl = rowById(id);
    let sib = rowEl?.nextElementSibling as HTMLElement | null;
    while (sib) {
      if (sib.classList.contains("dte-row")) return sib.dataset["id"] ?? null;
      sib = sib.nextElementSibling as HTMLElement | null;
    }
    return null;
  };

  const updateDrag = (clientY: number): void => {
    if (drag == null) return;
    const target = computeTarget(clientY);
    drag.target = target;
    clearDropFeedback();
    if (target == null) return;
    if (target.kind === "into") {
      rowById(target.rowId)?.classList.add("drop-into");
    } else {
      showDropLine(target.beforeRowId, target.parentId);
    }
  };

  const endDrag = (commit: boolean): void => {
    if (drag == null) return;
    const session = drag;
    drag = null;
    clearDropFeedback();
    rowById(session.id)?.classList.remove("dte-dragging");
    if (!commit || session.target == null) return;
    const t = session.target;
    if (t.kind === "into") {
      const row = rowsById.get(t.rowId);
      if (row == null) return;
      const node = row.node;
      if (node.type === "row" || node.type === "col" || node.type === "tabs" || node.type === "embed") {
        // INTO a container / group / embed host (adopt as child / tab / float)
        ctx.adoptDock(session.id, node.id);
      } else {
        // a PANEL row — the panel becomes the ANCHOR of a new ROW parent:
        // {panel, dragged} wrapped in a row container at the panel's slot
        // ("row parenting by default"; the type button then converts that
        // parent to col or tabs in place)
        ctx.dispatchDrop(session.id, node.id, "right", "insert");
      }
      return;
    }
    ctx.adoptDock(session.id, t.parentId, t.toIndex);
  };

  // ── reposition context menu (right-click on a row) ────────────────────────

  /** Close the open context menu (if any). */
  const closeContextMenu = (): void => {
    if (contextMenu == null) return;
    contextMenu.removeOutside();
    contextMenu.el.remove();
    contextMenu = null;
  };

  /** One context-menu entry (section header, command button or hint). */
  type MenuEntry =
    | { kind: "header"; label: string }
    | { kind: "item"; label: string; title?: string; disabled?: boolean; run: () => void }
    | { kind: "hint"; label: string };

  /** The selected rows' nodes in TREE order (DFS of the current layout). */
  const selectedInTreeOrder = (): DockNode[] => {
    const sel = ctx.getSelectedIds();
    if (sel.size === 0) return [];
    const picked: DockNode[] = [];
    const walk = (n: DockNode): void => {
      if (sel.has(n.id)) picked.push(n);
      switch (n.type) {
        case "row":
        case "col":
        case "tabs":
          n.children.forEach(walk);
          return;
        case "embed":
          if (n.centerNode) walk(n.centerNode);
          for (const z of Object.values(n.zones)) if (z) walk(z);
          n.floats.forEach((f) => walk(f.node));
          return;
        default:
          return;
      }
    };
    walk(ctx.getLayout());
    return picked;
  };

  /**
   * Build + show the reposition context menu at the pointer. The command
   * section appears when 2+ rows are selected: "reposition to <parent
   * type>" with the direction/orientation options each parent kind offers
   * (row/col: the members' order; tabs: the bar side; embed: which zone the
   * second member docks into — the first panel/tabs member hosts).
   */
  const openContextMenu = (anchorRow: TreeRow, ev: MouseEvent): void => {
    ev.preventDefault();
    ev.stopPropagation();
    // right-clicking an UNselected row makes it the sole selection (a
    // selected row keeps the multi-selection intact)
    if (!ctx.getSelectedIds().has(anchorRow.node.id)) {
      ctx.clearSelection();
      ctx.toggleSelect(anchorRow.node.id);
    }
    const members = selectedInTreeOrder();
    const embedHost = members.find((m) => m.type === "panel" || m.type === "tabs") ?? null;
    const hostLabel = embedHost ? nodeLabel(embedHost) : null;

    const entries: MenuEntry[] = [];
    if (members.length >= 2) {
      entries.push({ kind: "header", label: `Reposition ${members.length} docks` });
      entries.push({ kind: "item", label: "to Row · A → Z order", title: "New row parent, members in tree order (left to right)", run: () => ctx.repositionDocks({ docks: members.map((m) => m.id), parent: "row", order: "forward" }) });
      entries.push({ kind: "item", label: "to Row · Z → A order", title: "New row parent, reversed member order", run: () => ctx.repositionDocks({ docks: members.map((m) => m.id), parent: "row", order: "reverse" }) });
      entries.push({ kind: "item", label: "to Col · top → bottom", title: "New col parent, members in tree order (top to bottom)", run: () => ctx.repositionDocks({ docks: members.map((m) => m.id), parent: "col", order: "forward" }) });
      entries.push({ kind: "item", label: "to Col · bottom → top", title: "New col parent, reversed member order", run: () => ctx.repositionDocks({ docks: members.map((m) => m.id), parent: "col", order: "reverse" }) });
      entries.push({ kind: "header", label: "to Tabs · bar" });
      for (const side of ["top", "right", "bottom", "left"] as const) {
        entries.push({ kind: "item", label: `bar ${side}`, title: `New tabs group with the bar on the ${side}`, run: () => ctx.repositionDocks({ docks: members.map((m) => m.id), parent: "tabs", barSide: side }) });
      }
      entries.push({
        kind: "header",
        label: embedHost ? `to Embed · ${hostLabel} hosts` : "to Embed (needs a panel/tabs member)",
      });
      for (const zone of ["top", "bottom", "left", "right"] as const) {
        entries.push({
          kind: "item",
          label: `${zone} zone`,
          title: embedHost
            ? `Promote ${hostLabel} to the embed host; the next member docks into its ${zone} zone, the rest float`
            : "No panel/tabs member can host an embed",
          disabled: embedHost == null,
          run: () => ctx.repositionDocks({ docks: members.map((m) => m.id), parent: "embed", zone }),
        });
      }
    } else {
      entries.push({ kind: "hint", label: "Ctrl+Click / Shift+Click rows to select 2+ docks," });
      entries.push({ kind: "hint", label: "then right-click for reposition commands" });
    }
    entries.push({ kind: "header", label: nodeLabel(anchorRow.node) });
    entries.push({ kind: "item", label: "Focus", title: "Focus this dock", run: () => ctx.setFocused(anchorRow.node.id) });
    entries.push({ kind: "item", label: "Close", title: "Close this dock", run: () => ctx.closeDock(anchorRow.node.id) });

    // ---- build the popup (fixed to the viewport at the pointer) ----
    closeContextMenu();
    const menu = el("div", { class: "dte-menu", role: "menu", "aria-label": "Dock tree commands" });
    for (const entry of entries) {
      if (entry.kind === "header") {
        menu.appendChild(el("div", { class: "dte-menu-header", role: "presentation" }, [entry.label]));
      } else if (entry.kind === "hint") {
        menu.appendChild(el("div", { class: "dte-menu-hint", role: "presentation" }, [entry.label]));
      } else {
        const btn = el("button", {
          class: cls("dte-menu-item", entry.disabled && "dte-menu-item-disabled"),
          type: "button",
          role: "menuitem",
          title: entry.title ?? entry.label,
          ...(entry.disabled ? { disabled: "true" } : {}),
        }, [entry.label]);
        if (!entry.disabled) {
          btn.addEventListener("click", () => {
            closeContextMenu();
            entry.run();
          });
        }
        menu.appendChild(btn);
      }
    }
    document.body.appendChild(menu);
    // clamp to the viewport
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    const x = Math.max(6, Math.min(window.innerWidth - mw - 6, ev.clientX));
    const y = Math.max(6, Math.min(window.innerHeight - mh - 6, ev.clientY));
    applyStyles(menu, { left: `${x}px`, top: `${y}px` });
    // close on outside pointerdown (capture — rows stopPropagation mousedowns)
    const onOutside = (e: PointerEvent): void => {
      if (!menu.contains(e.target as Node)) closeContextMenu();
    };
    document.addEventListener("pointerdown", onOutside, true);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") closeContextMenu();
    };
    document.addEventListener("keydown", onKey, true);
    contextMenu = {
      el: menu,
      removeOutside: () => {
        document.removeEventListener("pointerdown", onOutside, true);
        document.removeEventListener("keydown", onKey, true);
      },
    };
  };

  // ── rendering ─────────────────────────────────────────────────────────────

  /** Rows by id for the CURRENT render (drag targeting reads them). */
  let rowsById = new Map<DockId, TreeRow>();

  const nodeLabel = (node: DockNode): string => {
    switch (node.type) {
      case "panel":
      case "embed":
        return node.label;
      case "tabs":
        return `Tabs (${node.children.length})`;
      case "row":
        return `Row (${node.children.length})`;
      case "col":
        return `Col (${node.children.length})`;
    }
  };

  const kindTitle = (node: DockNode): string => {
    switch (node.type) {
      case "panel":
        return `panel · ${node.contentType}`;
      case "embed":
        return `embed · ${node.contentType}`;
      case "tabs":
        return `tabs · bar ${node.barSide}`;
      case "row":
        return "row container";
      case "col":
        return "col container";
    }
  };

  const render = (): void => {
    if (destroyed) return;
    if (drag != null) endDrag(false); // the tree changed under a drag — cancel
    const layoutRoot = ctx.getLayout();
    if (!options?.compactHead) idBadge.textContent = `#${ctx.getNextId()}`;
    const scrollTop = list.scrollTop;
    const focusedId = ctx.getFocusedId();
    const selectedIds = ctx.getSelectedIds();
    list.replaceChildren();
    rowsById = new Map();

    const rows = computeRows(layoutRoot);
    for (const row of rows) {
      rowsById.set(row.node.id, row);
      list.appendChild(buildRow(row, focusedId, selectedIds));
    }
    list.scrollTop = scrollTop;
  };

  const buildRow = (row: TreeRow, focusedId: DockId | null, selectedIds: ReadonlySet<DockId>): HTMLElement => {
    const node = row.node;
    const isFocused = focusedId === node.id;
    const isSelected = selectedIds.has(node.id);
    const rowEl = el("div", {
      class: cls("dte-row", isFocused && "focused", isSelected && "selected"),
      role: "treeitem",
      "data-id": node.id,
      "data-kind": node.type,
      "aria-selected": isSelected ? "true" : "false",
    });
    rowEl.style.paddingLeft = `${4 + row.depth * 14}px`;

    // drag handle
    const handle = el("button", {
      type: "button",
      class: "dte-handle",
      title: "Drag: between rows = insert there · onto a row = into that node",
      "aria-label": `Reorder ${nodeLabel(node)}`,
    });
    handle.appendChild(handleIcon());
    handle.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || drag != null) return;
      ev.preventDefault();
      const subtree = new Set<DockId>([node.id]);
      const walkIds = (n: DockNode): void => {
        switch (n.type) {
          case "row":
          case "col":
          case "tabs":
            n.children.forEach((c) => {
              subtree.add(c.id);
              walkIds(c);
            });
            break;
          case "embed":
            for (const z of Object.values(n.zones)) if (z) {
              subtree.add(z.id);
              walkIds(z);
            }
            n.floats.forEach((f) => {
              subtree.add(f.node.id);
              walkIds(f.node);
            });
            break;
          default:
            break;
        }
      };
      walkIds(node);
      drag = { id: node.id, subtree, target: null, pointerId: ev.pointerId };
      rowEl.classList.add("dte-dragging");
      try {
        handle.setPointerCapture(ev.pointerId);
      } catch {
        /* best-effort capture */
      }
    });
    handle.addEventListener("pointermove", (ev) => {
      if (drag == null || ev.pointerId !== drag.pointerId) return;
      updateDrag(ev.clientY);
    });
    const release = (ev: PointerEvent): void => {
      if (drag == null || ev.pointerId !== drag.pointerId) return;
      endDrag(true);
    };
    handle.addEventListener("pointerup", release);
    handle.addEventListener("pointercancel", () => {
      if (drag == null) return;
      endDrag(false);
    });
    rowEl.appendChild(handle);

    // kind icon
    const iconHost = el("span", { class: "dte-icon", title: kindTitle(node) });
    iconHost.appendChild(kindIcon(node));
    rowEl.appendChild(iconHost);

    // label / rename input
    if (renamingId === node.id && node.type === "panel") {
      const input = el("input", {
        class: "dte-rename",
        type: "text",
        value: node.label,
        "aria-label": `Rename ${node.label}`,
      }) as HTMLInputElement;
      rowEl.appendChild(input);
      const commit = (): void => {
        const name = input.value.trim();
        renamingId = null;
        if (name.length > 0 && name !== node.label) ctx.setDockLabel(node.id, name);
        else render();
      };
      input.addEventListener("keydown", (ev) => {
        ev.stopPropagation();
        if (ev.key === "Enter") commit();
        else if (ev.key === "Escape") {
          renamingId = null;
          render();
        }
      });
      input.addEventListener("blur", commit);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    } else {
      const name = el("span", { class: "dte-name" }, [nodeLabel(node)]);
      name.title = `${nodeLabel(node)} · ${node.id} · ${kindTitle(node)}`;
      rowEl.appendChild(name);
    }

    // id + flexGrow chips
    rowEl.appendChild(el("span", { class: "dte-chip" }, [node.id]));
    rowEl.appendChild(el("span", { class: "dte-chip dte-chip-grow" }, [String(Math.round(node.flexGrow))]));

    // zone label (embed zone children) / center label (a wrapped parent —
    // the float-embedded parent kept as the host's center content)
    if (row.zone != null) {
      rowEl.appendChild(el("span", { class: "dte-chip dte-chip-zone" }, [row.zone]));
    } else if (row.parentKind === "embed-center") {
      rowEl.appendChild(el("span", { class: "dte-chip dte-chip-zone" }, ["center"]));
    }

    // hover actions
    const actions = el("span", { class: "dte-actions" });
    if (node.type === "row" || node.type === "col" || node.type === "tabs") {
      // PARENTING-TYPE cycle: row → col → tabs → row (full parenting-type
      // editing — not just the row⇄col flip)
      const next = node.type === "row" ? "col" : node.type === "col" ? "tabs" : "row";
      const typeBtn = el("button", {
        type: "button",
        class: "dte-abtn dte-abtn-type",
        title: `Parenting type: ${node.type.toUpperCase()} — click to convert to ${next.toUpperCase()} (same children, same slot)`,
        "aria-label": "Cycle parenting type",
      });
      typeBtn.appendChild(kindIcon(node));
      typeBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        ctx.convertContainer(node.id, next);
      });
      actions.appendChild(typeBtn);
    }
    if (node.type === "tabs") {
      const bar = el("button", {
        type: "button",
        class: "dte-abtn",
        title: "Cycle tab bar side",
        "aria-label": "Cycle tab bar side",
      });
      bar.appendChild(barSideIcon());
      bar.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const order: BarSide[] = ["top", "right", "bottom", "left"];
        const cur = find(ctx.getLayout(), node.id);
        const side = cur?.node.type === "tabs" ? cur.node.barSide : "top";
        const next = order[(order.indexOf(side) + 1) % order.length];
        ctx.setTabBarSide(node.id, next);
      });
      actions.appendChild(bar);
    }
    if (
      (node.type === "row" || node.type === "col" || node.type === "tabs") &&
      row.parentKind !== "root" &&
      row.parentKind !== "embed-center" &&
      row.parentKind !== "embed-zone" &&
      row.parentKind !== "embed-float"
    ) {
      const unwrap = el("button", {
        type: "button",
        class: "dte-abtn",
        title: "Unwrap (dissolve into its place)",
        "aria-label": "Unwrap container",
      });
      unwrap.appendChild(unwrapIcon());
      unwrap.addEventListener("click", (ev) => {
        ev.stopPropagation();
        ctx.unwrapContainer(node.id);
      });
      actions.appendChild(unwrap);
    }
    const closeBtn = el("button", {
      type: "button",
      class: "dte-abtn dte-abtn-close",
      title: "Close this dock",
      "aria-label": `Close ${nodeLabel(node)}`,
    });
    closeBtn.appendChild(closeIcon());
    closeBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      ctx.closeDock(node.id);
    });
    actions.appendChild(closeBtn);
    rowEl.appendChild(actions);

    // focus + selection + rename + the reposition context menu
    rowEl.addEventListener("click", (ev) => {
      if ((ev.target as HTMLElement).closest("button, input")) return;
      if (ev.ctrlKey || ev.metaKey) {
        ctx.toggleSelect(node.id);
        return;
      }
      if (ev.shiftKey) {
        ctx.rangeSelect(node.id);
        return;
      }
      if (ctx.getSelectedIds().size > 0) ctx.clearSelection();
      ctx.setFocused(node.id);
    });
    rowEl.addEventListener("contextmenu", (ev) => {
      if ((ev.target as HTMLElement).closest("button, input")) return;
      openContextMenu(row, ev);
    });
    rowEl.addEventListener("dblclick", (ev) => {
      ev.stopPropagation();
      if (node.type === "panel" || node.type === "embed") {
        renamingId = node.id;
        render();
      }
    });

    return rowEl;
  };

  // Escape cancels a drag
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key === "Escape" && drag != null) endDrag(false);
  };
  document.addEventListener("keydown", onKey, true);

  const unsubLayout = ctx.onLayoutChange(render);
  const unsubUi = ctx.onUiStateChange(render); // focus/selection highlights

  render();

  return () => {
    if (destroyed) return;
    destroyed = true;
    endDrag(false);
    closeContextMenu();
    document.removeEventListener("keydown", onKey, true);
    unsubLayout();
    unsubUi();
    host.replaceChildren();
  };
}

/** Escape an id for use inside a CSS attribute selector. */
function cssEscape(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}
