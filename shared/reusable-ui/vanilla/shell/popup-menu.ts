/**
 * Reusable UI (vanilla) — Canvas Popup Menu
 * ===========================================
 * A lightweight CONTEXT MENU for canvas-based editors (the color ramp, the
 * board's gradient gizmo) that need RIGHT-CLICK menus for their pointer-
 * addressable parts. Styled by the shared shell menu classes
 * (`.dock-context-menu` / `.menu-row`) so it reads as the same menu system
 * as the dock context menu — but standalone: no command registry, entries
 * are plain actions.
 *
 * Behavior mirrors the dock context menu: fixed position at the (viewport-
 * clamped) pointer, closes on any pointerdown outside (CAPTURE phase —
 * canvas editors call preventDefault() on pointerdown, which suppresses
 * compatibility mouse events; a mousedown listener would never fire for
 * clicks inside them), on Escape, on window blur, and after any entry runs.
 * Keyboard: arrow keys walk the rows, Enter/Space runs the focused row.
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (presentation).
 */

/** One entry: an action row, a disabled row, a danger row, or a separator. */
export type PopupMenuEntry =
  | {
      kind?: "action";
      /** Row label. */
      label: string;
      /** Secondary line under the label (optional). */
      hint?: string;
      /** Renders the row in the danger style (destructive actions). */
      danger?: boolean;
      /** Disabled rows render inert. */
      disabled?: boolean;
      /** Runs on click/Enter. */
      run: () => void;
    }
  | { kind: "sep" };

/**
 * Open the popup menu at the viewport position. Returns a close function
 * (idempotent). The menu mounts into document.body (fixed positioning).
 */
export function openPopupMenu(x: number, y: number, entries: PopupMenuEntry[]): () => void {
  let menu: HTMLElement | null = null;

  const close = (): void => {
    if (menu == null) return;
    document.removeEventListener("pointerdown", onOutside, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", close);
    menu.remove();
    menu = null;
  };

  const onOutside = (e: Event): void => {
    if (menu != null && e.target instanceof Node && menu.contains(e.target)) return;
    close();
  };

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      close();
      e.stopPropagation();
      return;
    }
    if (menu == null) return;
    const rows = [...menu.querySelectorAll<HTMLButtonElement>("button.menu-row:not(:disabled)")];
    if (rows.length === 0) return;
    const current = rows.indexOf(document.activeElement as HTMLButtonElement);
    let next = current;
    if (e.key === "ArrowDown") next = (current + 1 + rows.length) % rows.length;
    else if (e.key === "ArrowUp") next = (current - 1 + rows.length) % rows.length;
    else if (e.key === "Enter" || e.key === " ") {
      if (current >= 0) {
        rows[current].click();
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    rows[next]?.focus();
  };

  const build = (): HTMLElement => {
    const root = document.createElement("div");
    root.className = "dock-context-menu";
    root.setAttribute("role", "menu");
    root.tabIndex = -1;
    for (const entry of entries) {
      if (entry.kind === "sep") {
        const sep = document.createElement("div");
        sep.className = "menu-sep";
        sep.setAttribute("role", "separator");
        root.appendChild(sep);
        continue;
      }
      const row = document.createElement("button");
      row.type = "button";
      row.className = `menu-row${entry.danger ? " menu-row-danger" : ""}`;
      row.setAttribute("role", "menuitem");
      const label = document.createElement("span");
      label.className = "menu-label";
      label.textContent = entry.label;
      row.appendChild(label);
      if (entry.hint != null) {
        const hint = document.createElement("span");
        hint.className = "menu-sub";
        hint.textContent = entry.hint;
        row.appendChild(hint);
      }
      if (entry.disabled) {
        row.disabled = true;
        row.classList.add("disabled");
      } else {
        row.addEventListener("click", () => {
          close();
          entry.run();
        });
        // keep the menu open while hovering rows (the outside listener
        // ignores pointerdowns INSIDE the menu; row clicks close it)
        row.addEventListener("pointerdown", (e) => e.stopPropagation());
      }
      root.appendChild(row);
    }
    return root;
  };

  menu = build();
  document.body.appendChild(menu);
  // viewport-clamped placement (measure after mount, then place)
  const rect = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.focus();

  // outside interactions close it — CAPTURE phase so preventDefault() in
  // canvas editors cannot shield them (the same discipline as the dock
  // context menu)
  document.addEventListener("pointerdown", onOutside, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", close);

  return close;
}
