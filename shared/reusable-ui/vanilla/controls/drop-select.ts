/**
 * Reusable UI (vanilla) — Drop Select (the custom selection list)
 * ================================================================
 * The DROP SELECTION LIST: the custom replacement for the browser's native
 * `<select>` — a themed trigger button (the current option's label + a
 * chevron) that opens a floating listbox. The menu is appended to
 * `document.body` (position fixed to the trigger's rect, flipping above it
 * when the viewport's bottom is near) so no `overflow: hidden` host can clip
 * it; it closes on selection, Escape, an outside pointerdown, or focus
 * leaving the control. The keyboard drives it like a native select: the
 * arrows move the active option, Enter/Home/End act, typing jumps to the
 * first matching label.
 *
 * The component owns NO selection state: the context reads and writes it
 * (the house contract) — the same shape the settings rows' enumerated
 * options use, so this atom drops in wherever the native select stood. The
 * `ctl-select:sync` DOM event re-reads the context (the settings panel's
 * in-place value sync dispatches it), so external changes repaint the
 * trigger's label without a rebuild.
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

/** One selectable option. */
export interface SelectOption {
  value: string;
  label: string;
}

/** The drop-select context — the embedding owns the selection. */
export interface DropSelectContext {
  getOptions(): SelectOption[];
  getValue(): string;
  onValueChange(cb: () => void): () => void;
  setValue(value: string): void;
}

/* ------------------------------------------------------------------ */
/* Mount                                                              */
/* ------------------------------------------------------------------ */

/**
 * Mount the drop selection list into `host` (the trigger fills it). Returns
 * a dispose function that closes the menu, removes every listener and
 * clears the host.
 */
export function mountDropSelect(
  ctx: DropSelectContext,
  host: HTMLElement,
  options?: { label?: string; width?: string; disabled?: boolean },
): () => void {
  let destroyed = false;
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, fn: (event: Event) => void): void => {
    target.addEventListener(type, fn);
    cleanups.push(() => target.removeEventListener(type, fn));
  };

  /** The floating listbox (null while closed). */
  let menu: HTMLElement | null = null;
  /** The highlighted option's index while open (for aria + Enter). */
  let activeIndex = -1;

  const trigger = el("button", {
    class: "ctl-select",
    type: "button",
    role: "combobox",
    "aria-haspopup": "listbox",
    "aria-expanded": "false",
    "aria-label": options?.label ?? "Select an option",
  }) as HTMLButtonElement;
  if (options?.width) trigger.style.width = options.width;
  if (options?.disabled) {
    trigger.disabled = true;
    trigger.classList.add("is-disabled");
  }
  const valueLabel = el("span", { class: "ctl-select-value" }, ["\u00a0"]);
  const chevron = el("span", { class: "ctl-select-chevron", "aria-hidden": "true" }, ["▾"]);
  trigger.append(valueLabel, chevron);
  host.replaceChildren(trigger);

  /** The option list resolved against the live context. */
  const currentOptions = (): SelectOption[] => ctx.getOptions();

  /** Paint the trigger's label from the context's value. */
  const paint = (): void => {
    if (destroyed) return;
    const value = ctx.getValue();
    const found = currentOptions().find((option) => option.value === value);
    valueLabel.textContent = found ? found.label : value;
    trigger.setAttribute("aria-controls", menu ? `${menuId}` : `${menuId}`);
    const selected = found ? currentOptions().indexOf(found) : -1;
    if (selected >= 0) activeIndex = selected;
  };

  /** The menu's DOM id (unique per instance). */
  const menuId = `ctl-select-menu-${Math.random().toString(36).slice(2, 9)}`;

  /** Close the floating menu (idempotent). */
  const closeMenu = (): void => {
    if (menu) {
      menu.remove();
      menu = null;
    }
    activeIndex = -1;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-activedescendant");
  };

  /** Highlight the option at `index` inside the open menu. */
  const highlight = (index: number): void => {
    if (!menu) return;
    const items = Array.from(menu.querySelectorAll<HTMLElement>(".ctl-select-option"));
    const bounded = items.length === 0 ? -1 : Math.max(0, Math.min(index, items.length - 1));
    activeIndex = bounded;
    items.forEach((item, i) => {
      item.classList.toggle("is-active", i === bounded);
      item.setAttribute("aria-selected", String(i === bounded));
      if (i === bounded) {
        item.scrollIntoView({ block: "nearest" });
        trigger.setAttribute("aria-activedescendant", item.id);
      }
    });
  };

  /** Select the option at `index` and close. */
  const choose = (index: number): void => {
    const list = currentOptions();
    const option = list[index];
    closeMenu();
    if (option) ctx.setValue(option.value);
    trigger.focus();
  };

  /** Position the floating menu against the trigger's rect (flip up when
   *  the viewport's bottom runs out of room for it). */
  const positionMenu = (): void => {
    if (!menu) return;
    const rect = trigger.getBoundingClientRect();
    const ESTIMATED_ITEM = 30;
    const itemCount = currentOptions().length;
    const estHeight = Math.min(240, itemCount * ESTIMATED_ITEM + 8);
    const flip = rect.bottom + estHeight > window.innerHeight && rect.top > estHeight;
    menu.style.left = `${Math.max(8, rect.left)}px`;
    menu.style.top = flip ? "" : `${rect.bottom + 4}px`;
    menu.style.bottom = flip ? `${window.innerHeight - rect.top + 4}px` : "";
    menu.style.minWidth = `${Math.max(120, rect.width)}px`;
  };

  /** Open the floating listbox (fresh DOM every open — simple + correct). */
  const openMenu = (): void => {
    if (destroyed || menu || trigger.disabled) return;
    menu = el("ul", {
      class: "ctl-select-menu",
      id: menuId,
      role: "listbox",
      "aria-label": options?.label ?? "Options",
    });
    const list = currentOptions();
    const value = ctx.getValue();
    list.forEach((option, index) => {
      const item = el("li", {
        class: "ctl-select-option",
        id: `${menuId}-opt-${index}`,
        role: "option",
        "aria-selected": String(option.value === value),
        "data-value": option.value,
      }, [option.label]);
      item.classList.toggle("is-selected", option.value === value);
      if (option.value === value) activeIndex = index;
      listen(item, "pointerdown", (event) => {
        event.preventDefault(); // keep the trigger's focus for the close
        choose(index);
      });
      item.addEventListener("mousemove", () => highlight(index)); // removed with the menu
      menu!.append(item);
    });
    document.body.append(menu);
    positionMenu();
    trigger.setAttribute("aria-expanded", "true");
    highlight(activeIndex);
  };

  /** Toggle from the trigger click. */
  listen(trigger, "click", () => {
    if (menu) closeMenu();
    else openMenu();
  });

  /* ---- keyboard: closed → open + navigate; open → navigate + choose ---- */

  listen(trigger, "keydown", (event) => {
    const e = event as KeyboardEvent;
    if (destroyed) return;
    const list = currentOptions();
    if (list.length === 0) return;
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp":
      case "Enter":
      case " ":
        e.preventDefault();
        if (!menu) {
          openMenu();
          highlight(e.key === "ArrowUp" ? list.length - 1 : activeIndex >= 0 ? activeIndex : 0);
        } else if (e.key === "Enter" || e.key === " ") {
          choose(activeIndex);
        } else {
          highlight(activeIndex + (e.key === "ArrowDown" ? 1 : -1));
        }
        break;
      case "Escape":
        if (menu) {
          e.preventDefault();
          closeMenu();
        }
        break;
      case "Home":
        if (menu) {
          e.preventDefault();
          highlight(0);
        }
        break;
      case "End":
        if (menu) {
          e.preventDefault();
          highlight(list.length - 1);
        }
        break;
      case "Tab":
        if (menu) closeMenu(); // leaving the control closes the popup
        break;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          // type-ahead: jump to the first label starting with the typed char
          const typed = e.key.toLowerCase();
          const found = list.findIndex((option) =>
            option.label.toLowerCase().startsWith(typed),
          );
          if (found >= 0) {
            e.preventDefault();
            if (menu) highlight(found);
            else {
              openMenu();
              highlight(found);
            }
          }
        }
        break;
    }
  });

  /* ---- outside click closes (a document capture listener) ---- */

  const onOutside = (event: Event): void => {
    if (!menu || destroyed) return;
    const target = event.target as Node | null;
    if (target && (menu.contains(target) || trigger.contains(target))) return;
    closeMenu();
  };
  document.addEventListener("pointerdown", onOutside, true);
  cleanups.push(() => document.removeEventListener("pointerdown", onOutside, true));

  listen(window, "resize", () => closeMenu());
  listen(window, "blur", () => closeMenu());

  /* ---- external value sync (the settings panel dispatches this) ---- */

  listen(trigger, "ctl-select:sync", () => paint());

  const unsubscribe = ctx.onValueChange(() => paint());
  paint();

  return () => {
    destroyed = true;
    closeMenu();
    unsubscribe();
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    host.replaceChildren();
  };
}
