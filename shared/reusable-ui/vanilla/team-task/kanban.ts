/**
 * Reusable UI (vanilla) — TeamTask KANBAN BOARD
 * ==============================================
 * The TEAM-TASK kanban, ported from the original platform repo's
 * single-file KanbanBoard component
 * (ui-components-clone/src/lib/components/kanban/kanban.ts) against the
 * house KanbanContext contract:
 *
 *   - HORIZONTAL lane layout (vertical card stacks side by side) with a
 *     color-dot column header (data color), an uppercase title, a count
 *     pill and a COLLAPSE CHEVRON — the original repo's column collapse:
 *     a collapsed lane folds into a slim vertical rail (rotated title +
 *     count) that stays a drop target (drops append at the end);
 *   - cards sorted by `order` inside each column; the card BODY comes
 *     from `ctx.cardTemplate.renderTask(cardId, body)` when present,
 *     else a generic placeholder card (the house embedded-template
 *     split — the reusable board owns the drag, the app owns content);
 *   - CARD SELECTION: click / right-click / Enter selects the card
 *     (ctx.selectCard — shared app-wide so other docks reveal the same
 *     item; the selected card renders with an accent ring);
 *   - HTML5 drag & drop exactly like the original: draggable cards that
 *     dim while dragged (opacity .45), column bodies as drop zones that
 *     highlight the lane (accent border + tint), a drop POSITION
 *     computed against the non-dragging cards' midpoints, and a pulsing
 *     3px insertion indicator (the original's "drop preview");
 *   - on drop → ONE `ctx.moveCard(cardId, columnId, order)` where
 *     `order` is the 0-based compact insertion index among the
 *     remaining cards of the target column;
 *   - keyboard alternative (the original's): cards are focusable;
 *     ArrowUp/Down reorder within the column, ArrowLeft/Right hop to
 *     the previous/next column (appended at its end); Enter/Space are
 *     harmless no-ops;
 *   - re-renders on `ctx.onStateChange`, but NEVER during an HTML5 drag
 *     (the house rendering-model rule — a rebuild cancels the drag; the
 *     render is deferred to dragend instead);
 *   - the dispose function unsubscribes and clears the host (all
 *     listeners live on nodes inside the host, so they die with the DOM).
 *
 * Original props NOT modeled by the context and dropped (see the port
 * record): vertical board layout, add-item / item limits, card layouts
 * (compact/standard/detailed), the Move popover, delete requests,
 * read-only/disabled modes, event emitter.
 *
 * Architecture position: shared/reusable-ui/vanilla/team-task (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18;
 * docs/04 §12 (UI Interaction Lifecycle).
 */

import "../styles/team-task.css";
import { el, cls } from "../docking/dom";
import type { KanbanCard, KanbanColumn, KanbanContext } from "./context";

/**
 * Mount a kanban board bound to `ctx` inside `host`.
 * Returns a dispose function removing every listener and all DOM.
 */
export function mountKanban(ctx: KanbanContext, host: HTMLElement): () => void {
  let disposed = false;

  // ---- HTML5 drag state (closures — the house rule for gesture state) ----
  let dragCardId: string | null = null;
  let dragTargetColumnId: string | null = null;
  let dragTargetPos: number | null = null;
  let dragActive = false; // true between dragstart and dragend
  let deferredRender = false;

  /** The card that should regain focus after a keyboard-driven re-render. */
  let focusCardId: string | null = null;

  /** COLLAPSED lanes (component-local view state — survives re-renders,
   *  never domain state; the original repo's per-column `collapsed`). */
  const collapsedColumns = new Set<string>();

  const root = el("div", { class: "kb-root" });
  const columnsRow = el("div", {
    class: "kb-columns",
    role: "list",
    "aria-label": "Kanban board columns",
  });
  root.appendChild(columnsRow);
  host.replaceChildren(root);

  const cardEls = new Map<string, HTMLElement>();

  // ---- context reads (fresh per call — the app owns the data) ----

  const orderedCards = (columnId: string): KanbanCard[] =>
    ctx
      .getCards()
      .filter((card) => card.columnId === columnId)
      .sort((a, b) => a.order - b.order);

  // ---- rendering ----

  const render = (): void => {
    if (disposed) return;
    // NEVER rebuild the tree during an HTML5 drag (it cancels the drag);
    // remember the request and flush it on dragend.
    if (dragActive) {
      deferredRender = true;
      return;
    }
    cardEls.clear();
    columnsRow.replaceChildren();

    const columns = ctx.getColumns();
    const cards = ctx.getCards();
    for (const column of columns) {
      columnsRow.appendChild(renderColumn(column, cards));
    }

    if (columns.length === 0) {
      columnsRow.appendChild(
        el("div", { class: "kb-empty" }, ["No columns — connect a KanbanContext."]),
      );
    }

    if (focusCardId != null) {
      const target = cardEls.get(focusCardId);
      if (target) requestAnimationFrame(() => target.focus());
    }
  };

  const renderColumn = (column: KanbanColumn, allCards: KanbanCard[]): HTMLElement => {
    const inColumn = allCards
      .filter((card) => card.columnId === column.id)
      .sort((a, b) => a.order - b.order);

    // ---- COLLAPSED lane: a slim vertical rail (still a drop target) ----
    if (collapsedColumns.has(column.id)) {
      return renderCollapsedColumn(column, inColumn.length);
    }

    const header = el("div", { class: "kb-col-head" });
    const dot = el("span", { class: "kb-col-dot", "aria-hidden": "true" });
    dot.style.background = column.color; // data color
    const collapse = el("button", {
      type: "button",
      class: "kb-col-collapse",
      title: "Collapse column",
      "aria-label": `Collapse ${column.label} column`,
      "aria-expanded": "true",
    });
    collapse.innerHTML = ICON_CHEVRON_LEFT;
    collapse.addEventListener("click", () => {
      collapsedColumns.add(column.id);
      render();
    });
    header.append(
      dot,
      el("span", { class: "kb-col-title" }, [column.label]),
      el("span", { class: "kb-col-count", "aria-label": `${inColumn.length} cards` }, [
        String(inColumn.length),
      ]),
      collapse,
    );

    const body = el("div", {
      class: "kb-col-body",
      role: "list",
      "aria-label": `${column.label} cards`,
    });
    if (inColumn.length === 0) {
      body.appendChild(el("div", { class: "kb-empty" }, ["Drop cards here"]));
    } else {
      const selectedCardId = ctx.getSelectedCardId?.() ?? null;
      for (const card of inColumn) {
        const cardEl = renderCard(card, column, card.id === selectedCardId);
        body.appendChild(cardEl);
        cardEls.set(card.id, cardEl);
      }
    }

    attachColumnDropHandlers(body, column.id);

    const section = el(
      "section",
      {
        class: "kb-column",
        "data-column-id": column.id,
        role: "listitem",
        "aria-label": `${column.label} column, ${inColumn.length} cards`,
      },
      [header, body],
    );
    return section;
  };

  /** The COLLAPSED lane rail: dot + rotated title + count; clicking
   *  expands, dropping appends the card at the lane's end. */
  const renderCollapsedColumn = (column: KanbanColumn, count: number): HTMLElement => {
    const rail = el("section", {
      class: "kb-column kb-column-collapsed",
      "data-column-id": column.id,
      role: "listitem",
      "aria-label": `${column.label} column (collapsed), ${count} cards`,
      title: `${column.label} — ${count} card${count === 1 ? "" : "s"} (collapsed)`,
    });
    const dot = el("span", { class: "kb-col-dot", "aria-hidden": "true" });
    dot.style.background = column.color;
    const expand = el("button", {
      type: "button",
      class: "kb-col-expand",
      title: "Expand column",
      "aria-label": `Expand ${column.label} column`,
      "aria-expanded": "false",
    });
    expand.innerHTML = ICON_CHEVRON_RIGHT;
    expand.addEventListener("click", (e) => {
      e.stopPropagation();
      collapsedColumns.delete(column.id);
      render();
    });
    const label = el("span", { class: "kb-col-rail-label" }, [column.label]);
    const countPill = el("span", { class: "kb-col-count" }, [String(count)]);
    rail.append(dot, label, countPill, expand);

    // still a drop target — a drop appends at the lane's END
    rail.addEventListener("dragenter", (e) => {
      if (dragCardId == null) return;
      e.preventDefault();
      rail.classList.add("kb-drop-target");
    });
    rail.addEventListener("dragover", (e) => {
      if (dragCardId == null) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      rail.classList.add("kb-drop-target");
      dragTargetColumnId = column.id;
      dragTargetPos = orderedCards(column.id).filter((c) => c.id !== dragCardId).length;
    });
    rail.addEventListener("dragleave", () => {
      if (dragTargetColumnId === column.id) {
        rail.classList.remove("kb-drop-target");
        dragTargetColumnId = null;
        dragTargetPos = null;
      }
    });
    rail.addEventListener("drop", (e) => {
      if (dragCardId == null) return;
      e.preventDefault();
      e.stopPropagation();
      const cardId = dragCardId;
      const targetColumnId = dragTargetColumnId ?? column.id;
      const targetPos =
        dragTargetPos ?? orderedCards(targetColumnId).filter((c) => c.id !== cardId).length;
      dragCardId = null;
      dragTargetColumnId = null;
      dragTargetPos = null;
      rail.classList.remove("kb-drop-target");
      ctx.moveCard(cardId, targetColumnId, targetPos);
    });
    return rail;
  };

  const renderCard = (
    card: KanbanCard,
    column: KanbanColumn,
    selected: boolean,
  ): HTMLElement => {
    const cardEl = el("div", {
      class: cls("kb-card", selected && "kb-card-selected"),
      "data-card-id": card.id,
      role: "listitem",
      tabindex: "0",
      draggable: "true",
      "aria-selected": selected ? "true" : undefined,
      "aria-label": `Card ${card.id} in ${column.label}, position ${card.order + 1}`,
    });

    if (ctx.cardTemplate) {
      // the app's Template renders the card body (it composes the
      // reusable avatar / badge / marquee components inside)
      const body = el("div", { class: "kb-card-body" });
      ctx.cardTemplate.renderTask(card.id, body);
      cardEl.appendChild(body);
    } else {
      // generic placeholder — never an empty card (the original's
      // missing-template fallback discipline)
      cardEl.append(
        el("div", { class: "kb-card-title" }, [`Task ${card.id}`]),
        el("div", { class: "kb-card-sub" }, [
          "Generic card — connect a cardTemplate to render this task.",
        ]),
      );
    }

    cardEl.addEventListener("dragstart", (e) => onCardDragStart(e, card));
    cardEl.addEventListener("dragend", () => onCardDragEnd(card));
    cardEl.addEventListener("keydown", (e) => onCardKeyDown(e, card));
    // SELECTION: click (after any drag — HTML5 drops suppress click),
    // right-click (before the dock context menu opens) and Enter/Space
    cardEl.addEventListener("click", () => ctx.selectCard?.(card.id));
    cardEl.addEventListener("contextmenu", () => ctx.selectCard?.(card.id));
    return cardEl;
  };

  // ---- HTML5 drag & drop (ported mechanics) ----

  const onCardDragStart = (e: DragEvent, card: KanbanCard): void => {
    dragCardId = card.id;
    dragTargetColumnId = null;
    dragTargetPos = null;
    dragActive = true;
    deferredRender = false;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      try {
        // some engines require setData for the drag to actually start
        e.dataTransfer.setData("text/plain", card.id);
      } catch {
        /* the local dragCardId carries the payload */
      }
    }
    cardEls.get(card.id)?.classList.add("kb-dragging");
  };

  const onCardDragEnd = (card: KanbanCard): void => {
    cardEls.get(card.id)?.classList.remove("kb-dragging");
    clearDropPreview();
    dragCardId = null;
    dragTargetColumnId = null;
    dragTargetPos = null;
    dragActive = false;
    // a state change landed mid-drag → render now that it is safe
    if (deferredRender) {
      deferredRender = false;
      render();
    }
  };

  const attachColumnDropHandlers = (body: HTMLElement, columnId: string): void => {
    body.addEventListener("dragenter", (e) => {
      if (dragCardId == null) return;
      e.preventDefault();
      updateDropTarget(columnId, e);
    });
    body.addEventListener("dragover", (e) => {
      if (dragCardId == null) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      updateDropTarget(columnId, e);
    });
    body.addEventListener("dragleave", (e) => {
      if (dragCardId == null) return;
      // only clear when leaving the column body entirely (not a child)
      const related = e.relatedTarget;
      if (related instanceof Node && body.contains(related)) return;
      if (dragTargetColumnId === columnId) {
        clearDropPreview();
        dragTargetColumnId = null;
        dragTargetPos = null;
      }
    });
    body.addEventListener("drop", (e) => {
      if (dragCardId == null) return;
      e.preventDefault();
      e.stopPropagation();
      const targetColumnId = dragTargetColumnId ?? columnId;
      const fallback = orderedCards(targetColumnId).filter((c) => c.id !== dragCardId)
        .length;
      const targetPos = dragTargetPos ?? fallback;
      const cardId = dragCardId;
      clearDropPreview();
      // reset BEFORE the write so a synchronous onStateChange render is
      // at most deferred (dragActive) — never lost
      dragCardId = null;
      dragTargetColumnId = null;
      dragTargetPos = null;
      ctx.moveCard(cardId, targetColumnId, targetPos);
    });
  };

  const updateDropTarget = (columnId: string, e: DragEvent): void => {
    // highlight the hovered lane
    for (const columnEl of columnsRow.querySelectorAll(".kb-column")) {
      columnEl.classList.remove("kb-drop-target");
      if (
        columnEl instanceof HTMLElement &&
        columnEl.getAttribute("data-column-id") === columnId
      ) {
        columnEl.classList.add("kb-drop-target");
      }
    }
    dragTargetColumnId = columnId;
    dragTargetPos = computeDropPosition(e, columnId);
    renderDropPreview(columnId, dragTargetPos);
  };

  /** The insertion index among the target column's NON-dragging cards
   * (0-based, compact) — the original's midpoint walk. */
  const computeDropPosition = (e: DragEvent, columnId: string): number => {
    const body = columnsRow.querySelector(
      `.kb-column[data-column-id="${cssEscape(columnId)}"] .kb-col-body`,
    );
    if (!(body instanceof HTMLElement)) return 0;
    const cards = Array.from(
      body.querySelectorAll<HTMLElement>(".kb-card:not(.kb-dragging)"),
    );
    for (let i = 0; i < cards.length; i++) {
      const rect = cards[i].getBoundingClientRect();
      if (e.clientY < rect.top + rect.height / 2) return i;
    }
    return cards.length;
  };

  const renderDropPreview = (columnId: string, position: number): void => {
    clearDropPreview();
    const body = columnsRow.querySelector(
      `.kb-column[data-column-id="${cssEscape(columnId)}"] .kb-col-body`,
    );
    if (!(body instanceof HTMLElement)) return;
    // the indicator replaces the empty-lane affordance
    body.querySelector(".kb-empty")?.remove();

    const indicator = el("div", { class: "kb-drop-ind", "aria-hidden": "true" });
    const cards = Array.from(
      body.querySelectorAll<HTMLElement>(".kb-card:not(.kb-dragging)"),
    );
    if (position <= 0) {
      body.insertBefore(indicator, body.firstChild);
    } else if (position >= cards.length) {
      body.appendChild(indicator);
    } else {
      body.insertBefore(indicator, cards[position]);
    }
  };

  const clearDropPreview = (): void => {
    root.querySelectorAll(".kb-drop-ind").forEach((node) => node.remove());
    root.querySelectorAll(".kb-drop-target").forEach((node) =>
      node.classList.remove("kb-drop-target"),
    );
    // re-add the empty-lane affordance where a preview removed it
    for (const column of ctx.getColumns()) {
      const body = columnsRow.querySelector(
        `.kb-column[data-column-id="${cssEscape(column.id)}"] .kb-col-body`,
      );
      if (!(body instanceof HTMLElement)) continue;
      const hasCards = body.querySelector(".kb-card:not(.kb-dragging)");
      const hasEmpty = body.querySelector(".kb-empty");
      if (!hasCards && !hasEmpty) {
        body.appendChild(el("div", { class: "kb-empty" }, ["Drop cards here"]));
      }
    }
  };

  // ---- keyboard alternative (ported from the original's onCardKeyDown) ----

  const onCardKeyDown = (e: KeyboardEvent, card: KanbanCard): void => {
    // don't intercept typing inside template-provided inputs
    const target = e.target;
    if (target instanceof HTMLElement && target.closest("input, textarea, select")) {
      return;
    }
    const list = orderedCards(card.columnId);
    const index = list.findIndex((c) => c.id === card.id);

    switch (e.key) {
      case "Enter":
      case " ":
        // select the focused card (the shared app-wide selection)
        e.preventDefault();
        ctx.selectCard?.(card.id);
        break;
      case "ArrowUp":
        e.preventDefault();
        if (index > 0) {
          focusCardId = card.id;
          ctx.moveCard(card.id, card.columnId, index - 1);
        }
        break;
      case "ArrowDown":
        e.preventDefault();
        if (index >= 0 && index < list.length - 1) {
          focusCardId = card.id;
          ctx.moveCard(card.id, card.columnId, index + 1);
        }
        break;
      case "ArrowLeft":
      case "ArrowRight": {
        e.preventDefault();
        const columns = ctx.getColumns();
        const colIndex = columns.findIndex((c) => c.id === card.columnId);
        const step = e.key === "ArrowRight" ? 1 : -1;
        const next = columns[colIndex + step];
        if (next) {
          focusCardId = card.id;
          ctx.moveCard(card.id, next.id, orderedCards(next.id).length);
        }
        break;
      }
      default:
        break;
    }
  };

  // track the focused card so re-renders restore focus
  root.addEventListener("focusin", (e) => {
    const target = e.target;
    const cardEl =
      target instanceof Element ? target.closest("[data-card-id]") : null;
    focusCardId = cardEl?.getAttribute("data-card-id") ?? null;
  });

  // ---- lifecycle ----

  const unsubscribe = ctx.onStateChange(render);
  render();

  return () => {
    disposed = true;
    unsubscribe();
    // every remaining listener lives on nodes inside `root`
    host.replaceChildren();
  };
}

/** CSS.escape with a fallback for engines without it (ids are app data). */
function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

/** Chevron glyphs for the column collapse / expand affordances. */
const ICON_CHEVRON_LEFT = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5L5.5 8l4.5 4.5"/></svg>`;
const ICON_CHEVRON_RIGHT = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5L10.5 8 6 12.5"/></svg>`;
