/**
 * Reusable UI (vanilla) — Layers View (list component)
 * =======================================================
 *
 * The reusable layer-list component: renders the layer/group rows and group
 * isolation boxes from the layer-tree domain state, owns selection clicks
 * (plain / ctrl / shift), HTML5 drag & drop reordering with the
 * separator-line + drop-into-group affordances, and group collapse — all
 * delegated to the foundation operations through the view context.
 *
 * The CONTENT of every row (visibility/locking buttons, thumbnails, names,
 * tags, detail grids) is rendered by the specialized `LayerRowTemplate`
 * the application embeds — this component only owns the structural divs
 * (the "layers and groups divs").
 *
 * Ported from the LayerStudio Pro layers-panel reference
 * (upload/Layers.html — `_render` / `_renderItem` / `_createLayerElement`
 * structural parts, `_initDrag` / `_computeDrop` / `_applyDrop` / `_click`),
 * re-architected onto the layer-tree domain foundation.
 *
 * Every mount returns a dispose function that removes all listeners and
 * created DOM (no leaks across docking re-renders).
 *
 * Architecture position: shared/reusable-ui/vanilla/layers (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04
 * §12 (UI Interaction Lifecycle), §18 (UI Integration Contract).
 */

import "../styles/layers.css";
import {
  childrenOfParenting,
  findLayerNode,
  layerDescendantsOf,
  visibleLayerNodes,
  type LayerNode,
  type LayerTreeOperation,
  type LayerTreeState,
} from "@shared/domain-foundation";
import { el } from "../docking/dom";
import type {
  LayerRowHelpers,
  LayerRowTemplate,
  LayerSelectModifiers,
  LayersViewContext,
} from "./context";

/** What a computed drop means (source template `dropInfo`). */
interface DropInfo {
  type: "separator" | "intoGroup";
  /** Insert before this sibling (null = append at end of the parent block). */
  beforeId: string | null;
  parentId: string | null;
  /** Separator y position within the list (separator drops only). */
  y?: number;
}

/**
 * Mount the layers list into `host` (a docking panel body or any block
 * container). Returns a dispose function that unsubscribes, removes the
 * document-level drag listeners and clears the host.
 */
export function mountLayersView(
  ctx: LayersViewContext,
  template: LayerRowTemplate,
  host: HTMLElement,
): () => void {
  let disposed = false;

  // ---- DOM (the wrapper is ours; the host's own classes are never touched) ----
  const root = el("div", { class: "layers-view" });
  const list = el("div", {
    class: "layers-list",
    role: "listbox",
    "aria-label": "Layers",
  });
  const dragLine = el("div", { class: "layer-drag-line" });
  root.appendChild(list);
  host.replaceChildren(root);

  // ---- view-local drag state (closure state only — never domain) ----
  let dragId: string | null = null;
  let dropInfo: DropInfo | null = null;
  let hoveredGroupRow: HTMLElement | null = null;
  let hoveredGroupBox: HTMLElement | null = null;
  /** Anchor for shift-range selection (last clicked row). */
  let lastClickId: string | null = null;

  // ---- helpers exposed to the specialized template ----
  const helpers: LayerRowHelpers = {
    isSelected: (id) => ctx.getState().selectedIds.includes(id),
    isActive: (id) => ctx.getState().activeId === id,
    toggleExpanded: (id) => {
      const node = findLayerNode(ctx.getState(), id);
      if (!node || node.kind !== "group") return;
      ctx.execute({ type: "SetExpanded", id, expanded: !node.expanded });
    },
    select: (id, modifiers) => applySelection(id, modifiers),
  };

  // ---- selection (source `_click`; selection is transient domain state) ----
  function applySelection(id: string, m: LayerSelectModifiers): void {
    const state = ctx.getState();
    const visible = visibleLayerNodes(state);
    const idx = visible.findIndex((n) => n.id === id);
    if (idx < 0) return;
    const toggle = m.ctrlKey || m.metaKey;

    if (toggle) {
      const sel = new Set(state.selectedIds);
      if (sel.has(id)) {
        sel.delete(id);
        if (state.activeId === id) {
          const remaining = visible.filter((n) => sel.has(n.id));
          ctx.mutate((s) => {
            s.selectedIds = [...sel];
            s.activeId = remaining.length > 0 ? remaining[remaining.length - 1].id : null;
          });
          lastClickId = id;
          return;
        }
        ctx.mutate((s) => {
          s.selectedIds = [...sel];
        });
      } else {
        sel.add(id);
        ctx.mutate((s) => {
          s.selectedIds = [...sel];
          s.activeId = id;
        });
      }
      lastClickId = id;
      return;
    }

    if (m.shiftKey && lastClickId != null) {
      const anchor = visible.findIndex((n) => n.id === lastClickId);
      if (anchor >= 0) {
        const from = Math.min(anchor, idx);
        const to = Math.max(anchor, idx);
        const range = visible.slice(from, to + 1).map((n) => n.id);
        ctx.mutate((s) => {
          s.selectedIds = range;
          s.activeId = id;
        });
        return;
      }
    }

    ctx.mutate((s) => {
      s.selectedIds = [id];
      s.activeId = id;
    });
    lastClickId = id;
  }

  // ---- rendering (full rebuild on every state change — source `_render`) ----
  function activeFilter(): ((node: LayerNode) => boolean) | null {
    return ctx.getNodeFilter?.() ?? null;
  }

  function render(): void {
    const state = ctx.getState();
    const filter = activeFilter();
    list.replaceChildren(dragLine);

    const roots = childrenOfParenting(state.nodes, null);
    const anyVisible = roots.some((n) => !filter || filter(n));
    if (!anyVisible) {
      list.appendChild(
        el("div", { class: "layers-empty" }, ["No layers match filter"]),
      );
      return;
    }
    for (const node of roots) {
      if (!filter || filter(node)) renderItem(node, list, state);
    }
  }

  function renderItem(node: LayerNode, container: HTMLElement, state: LayerTreeState): void {
    if (node.kind === "group" && node.expanded) {
      // Group isolation box: header row + children, then closed by the caller
      const box = el("div", { class: "layer-group", "data-id": node.id, "data-kind": "group" });
      box.appendChild(createRow(node, state, true));
      const filter = activeFilter();
      for (const child of childrenOfParenting(state.nodes, node.id)) {
        if (!filter || filter(child)) renderItem(child, box, state);
      }
      container.appendChild(box);
    } else {
      container.appendChild(createRow(node, state, false));
    }
  }

  function createRow(node: LayerNode, state: LayerTreeState, isGroupHeader: boolean): HTMLElement {
    const isSel = state.selectedIds.includes(node.id);
    const isAct = state.activeId === node.id;
    const row = el("div", {
      class:
        "layer-row" +
        (isSel ? " selected" : "") +
        (isAct ? " active" : "") +
        (isGroupHeader ? " layer-group-header" : ""),
      "data-id": node.id,
      "data-kind": node.kind,
      role: "option",
    });
    row.setAttribute("aria-selected", isSel ? "true" : "false");

    // specialized content (app-specific — the embedded template)
    const content = el("div", { class: "layer-row-content" });
    if (node.kind === "group") template.renderGroupRow(content, node, helpers);
    else template.renderLayerRow(content, node, helpers);
    row.appendChild(content);

    // selection click (skip interactive template elements)
    row.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("[data-layer-action]")) return;
      applySelection(node.id, {
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
      });
    });

    // drag & drop — disabled while a filter is active (source behavior)
    const filterActive = activeFilter() != null;
    if (!filterActive) {
      row.draggable = true;
      row.addEventListener("dragstart", (e) => {
        // defer the ghost-dim class so the browser captures the drag image first
        requestAnimationFrame(() => row.classList.add("dragging"));
        if (e.dataTransfer) {
          e.dataTransfer.setData("text/plain", node.id);
          e.dataTransfer.effectAllowed = "move";
        }
        dragId = node.id;
        dropInfo = null;
      });
      row.addEventListener("dragend", () => {
        row.classList.remove("dragging");
      });
    }
    return row;
  }

  // ---- drag & drop (source `_computeDrop` / `_applyDrop`) ----
  function firstChildId(groupId: string): string | null {
    const state = ctx.getState();
    const child = state.nodes.find((n) => n.parentId === groupId);
    return child ? child.id : null;
  }

  function showLine(y: number): void {
    dragLine.style.display = "block";
    dragLine.style.top = `${y}px`;
  }
  function clearLine(): void {
    dragLine.style.display = "none";
  }
  function showGroupHover(rowEl: HTMLElement | null): void {
    clearGroupHover();
    hoveredGroupRow = rowEl;
    if (rowEl) {
      rowEl.classList.add("drop-target");
      const box = rowEl.closest(".layer-group");
      if (box) {
        box.classList.add("group-box-target");
        hoveredGroupBox = box as HTMLElement;
      }
    }
  }
  function clearGroupHover(): void {
    hoveredGroupRow?.classList.remove("drop-target");
    hoveredGroupRow = null;
    hoveredGroupBox?.classList.remove("group-box-target");
    hoveredGroupBox = null;
  }

  function computeDrop(e: DragEvent): void {
    if (!dragId) return;
    const state = ctx.getState();
    const listRect = list.getBoundingClientRect();
    const mouseY = e.clientY;

    // all visible rows except the dragged one
    const items = Array.from(list.querySelectorAll<HTMLElement>(".layer-row"))
      .map((rowEl) => ({
        rowEl,
        rect: rowEl.getBoundingClientRect(),
        id: rowEl.dataset.id ?? "",
        node: findLayerNode(state, rowEl.dataset.id ?? ""),
      }))
      .filter((x) => x.node && x.id !== dragId);
    if (items.length === 0) return;

    // 1. "into group" zone — middle 50% of any group row (expanded header or
    //    collapsed group card)
    for (const item of items) {
      if (!item.node || item.node.kind !== "group") continue;
      const { top, bottom, height } = item.rect;
      const quarter = height * 0.25;
      if (mouseY > top + quarter && mouseY < bottom - quarter) {
        // prevent dropping a group into its own descendant
        const dragged = findLayerNode(state, dragId);
        if (dragged?.kind === "group") {
          const descIds = new Set(layerDescendantsOf(state, dragId).map((n) => n.id));
          if (descIds.has(item.id)) continue;
        }
        dropInfo = {
          type: "intoGroup",
          parentId: item.id,
          beforeId: firstChildId(item.id),
        };
        clearLine();
        showGroupHover(item.rowEl);
        return;
      }
    }
    clearGroupHover();

    // 2. separator position — above the first item's midpoint
    const first = items[0];
    if (mouseY <= first.rect.top + first.rect.height * 0.5) {
      const y = first.rect.top - listRect.top + list.scrollTop - 1;
      dropInfo = {
        type: "separator",
        beforeId: first.id,
        parentId: first.node?.parentId ?? null,
        y,
      };
      showLine(y);
      return;
    }

    // 3. between items / below the last
    for (let i = 0; i < items.length; i++) {
      const curr = items[i];
      const next = items[i + 1];
      const threshold = next
        ? (curr.rect.bottom + next.rect.top) / 2
        : curr.rect.bottom + 9999;
      if (mouseY <= threshold) {
        const y = curr.rect.bottom - listRect.top + list.scrollTop + 1;
        const beforeId = next ? next.id : null;
        const parentId = beforeId
          ? (findLayerNode(state, beforeId)?.parentId ?? null)
          : (curr.node?.parentId ?? null);
        dropInfo = { type: "separator", beforeId, parentId, y };
        showLine(y);
        return;
      }
    }
  }

  function applyDrop(): void {
    if (!dropInfo || !dragId) return;
    const { beforeId, parentId } = dropInfo;
    const op: LayerTreeOperation = { type: "MoveNode", id: dragId, parentId, beforeId };
    ctx.execute(op); // foundation validates (no cycles / bad siblings)
  }

  // persistent listeners (removed on dispose)
  const onDragOver = (e: DragEvent): void => {
    if (!dragId) return;
    e.preventDefault();
    computeDrop(e);
  };
  const onDragLeave = (e: DragEvent): void => {
    if (!e.relatedTarget || !list.contains(e.relatedTarget as Node)) {
      clearLine();
      clearGroupHover();
    }
  };
  const onDrop = (e: DragEvent): void => {
    e.preventDefault();
    clearLine();
    clearGroupHover();
    if (dropInfo && dragId) applyDrop();
    dragId = null;
    dropInfo = null;
  };
  const onDragEnd = (): void => {
    clearLine();
    clearGroupHover();
    dragId = null;
    dropInfo = null;
    list.querySelectorAll(".dragging").forEach((el2) => el2.classList.remove("dragging"));
  };

  list.addEventListener("dragover", onDragOver);
  list.addEventListener("dragleave", onDragLeave);
  list.addEventListener("drop", onDrop);
  document.addEventListener("dragend", onDragEnd);

  // ---- subscription + first render ----
  const unsubscribe = ctx.onStateChange(() => {
    if (!disposed) render();
  });
  render();

  return () => {
    disposed = true;
    unsubscribe();
    list.removeEventListener("dragover", onDragOver);
    list.removeEventListener("dragleave", onDragLeave);
    list.removeEventListener("drop", onDrop);
    document.removeEventListener("dragend", onDragEnd);
    host.replaceChildren();
  };
}
