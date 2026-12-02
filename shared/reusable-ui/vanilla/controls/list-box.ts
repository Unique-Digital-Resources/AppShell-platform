/**
 * Reusable UI (vanilla) — List Box (the multi-selection list)
 * ============================================================
 * The LIST BOX: the multi-select twin of the drop selection list — the
 * options stay OPEN in a bordered, scrollable themed column, and every item
 * TOGGLES on click: a plain click selects an unselected item and deselects
 * a selected one (no modifier discipline needed — selection is always
 * freely editable). The keyboard operates it like a native multi-select
 * listbox: the arrows move an internal cursor, Space toggles the cursor
 * item, Ctrl+A toggles-everything, and Home/End jump the cursor. Selected
 * items render with the accent tint + check glyph.
 *
 * The component owns NO selection state: the context reads and writes it
 * (the house contract) — one `toggle(value, selected)` write per user
 * action, so an embedding can coalesce undo exactly like every other
 * control.
 *
 * Architecture position: shared/reusable-ui/vanilla/controls (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/docking.css";
import "./controls.css";
import { el } from "../docking/dom";

/* ------------------------------------------------------------------ */
/* Contract                                                           */
/* ------------------------------------------------------------------ */

/** One list item. */
export interface ListItem {
  value: string;
  label: string;
}

/** The list-box context — the embedding owns the selection set. */
export interface ListBoxContext {
  getItems(): ListItem[];
  isSelected(value: string): boolean;
  onSelectionChange(cb: () => void): () => void;
  /** One write per toggle (value × its new selected state). */
  setSelected(value: string, selected: boolean): void;
}

/* ------------------------------------------------------------------ */
/* Mount                                                              */
/* ------------------------------------------------------------------ */

/**
 * Mount the multi-selection list box into `host`. Returns a dispose
 * function that removes every listener and clears the host.
 */
export function mountListBox(
  ctx: ListBoxContext,
  host: HTMLElement,
  options?: { label?: string; height?: string },
): () => void {
  let destroyed = false;
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, fn: (event: Event) => void): void => {
    target.addEventListener(type, fn);
    cleanups.push(() => target.removeEventListener(type, fn));
  };

  const root = el("ul", {
    class: "ctl-listbox",
    role: "listbox",
    "aria-multiselectable": "true",
    tabindex: "0",
    "aria-label": options?.label ?? "Options",
  });
  if (options?.height) root.style.height = options.height;
  host.replaceChildren(root);

  /** The keyboard cursor's item index (−1 before the first interaction). */
  let cursor = -1;

  /** Paint the full list (cheap item counts — a full re-render is correct
   *  and keeps external selection changes visible instantly). */
  const render = (): void => {
    if (destroyed) return;
    const items = ctx.getItems();
    if (cursor >= items.length) cursor = items.length - 1;
    root.replaceChildren();
    items.forEach((item, index) => {
      const selected = ctx.isSelected(item.value);
      const option = el("li", {
        class: "ctl-listbox-item",
        id: `ctl-listbox-opt-${index}`,
        role: "option",
        "aria-selected": String(selected),
        "data-value": item.value,
        "data-cursor": index === cursor ? "true" : undefined,
      }, [
        el("span", { class: "ctl-listbox-check", "aria-hidden": "true" }, ["✓"]),
        el("span", { class: "ctl-listbox-label" }, [item.label]),
      ]);
      if (selected) option.classList.add("is-selected");
      if (index === cursor) option.classList.add("is-cursor");
      listen(option, "click", () => {
        cursor = index;
        ctx.setSelected(item.value, !ctx.isSelected(item.value));
      });
      root.append(option);
    });
  };

  /* ---- keyboard: arrows move the cursor, Space toggles it ---- */

  listen(root, "keydown", (event) => {
    const e = event as KeyboardEvent;
    if (destroyed) return;
    const items = ctx.getItems();
    if (items.length === 0) return;
    let handled = false;
    switch (e.key) {
      case "ArrowDown":
        cursor = Math.min(items.length - 1, cursor + 1);
        handled = true;
        break;
      case "ArrowUp":
        cursor = Math.max(0, cursor < 0 ? 0 : cursor - 1);
        handled = true;
        break;
      case "Home":
        cursor = 0;
        handled = true;
        break;
      case "End":
        cursor = items.length - 1;
        handled = true;
        break;
      case " ": {
        e.preventDefault();
        if (cursor < 0) cursor = 0;
        const item = items[cursor];
        ctx.setSelected(item.value, !ctx.isSelected(item.value));
        return;
      }
      case "a":
      case "A":
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const allSelected = items.every((item) => ctx.isSelected(item.value));
          for (const item of items) ctx.setSelected(item.value, !allSelected);
          return;
        }
        return;
      default:
        return;
    }
    if (handled) {
      e.preventDefault();
      render();
      const focused = root.children[cursor] as HTMLElement | undefined;
      focused?.scrollIntoView({ block: "nearest" });
    }
  });

  const unsubscribe = ctx.onSelectionChange(() => render());
  render();
  // focus the list itself (the cursor travels inside it)
  root.setAttribute("tabindex", "0");

  return () => {
    destroyed = true;
    unsubscribe();
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    host.replaceChildren();
  };
}
