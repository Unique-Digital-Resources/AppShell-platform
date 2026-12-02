/**
 * Reusable UI (vanilla) — Dock Smart Position Menu
 * =================================================
 *
 * The SMART POSITION MENU opened by the corner buttons of docks and tabs
 * bars: a FIXED-position floating menu — exactly like the shell's context
 * menu — that carries the docking COMMAND BUTTONS instead of app commands.
 *
 * Why a floating menu (and not the old inline corner popup): the inline
 * popup expanded FROM the corner INSIDE the dock, so its usable size and
 * orientation were bound by the dock's own dimensions (tiny docks clipped
 * it, collapsed strips flipped it, narrow panels squeezed it). The smart
 * menu floats OVER ALL UI regardless of any dock's dimensions: it is
 * appended to `document.body`, positioned `fixed` at the anchor corner,
 * viewport-clamped, and closed by the same dismissal discipline as the
 * context menu (outside pointerdown in capture phase, Escape, wheel,
 * window blur, resize).
 *
 * Entries are provided as a FACTORY so KEEP-OPEN rows (auto-collapse,
 * capability toggles) can rebuild the whole menu in place — their checked
 * states and labels re-derive from the live context after every click, and
 * the menu keeps its position. The callers (dock-corner-bar for panels /
 * floats / embed hosts, dock-node-view for tabs groups) own WHICH commands
 * appear; this module owns presentation + positioning + dismissal.
 *
 * Architecture position: shared/reusable-ui/vanilla/docking (presentation).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

/** One actionable row of the smart position menu. */
export interface SmartMenuItem {
  kind: "action";
  /** Row label. */
  label: string;
  /** Tooltip (defaults to the label). */
  title?: string;
  /** Inline SVG glyph (16px, currentColor) rendered before the label. */
  icon?: string;
  /** Toggle rows render a leading check glyph while ON. */
  checked?: boolean;
  /** Danger rows (Close) render red. */
  danger?: boolean;
  /** Inert rows render dimmed + unclickable. */
  disabled?: boolean;
  /** KEEP-OPEN rows rebuild the menu in place instead of closing it
   *  (toggles whose visible state changes — auto-collapse, capabilities). */
  keepOpen?: boolean;
  /** Run the command (the menu closes itself after the click). */
  onClick?: () => void;
}

/** The drag-initiating row ("Drag to reposition") — keeps the corner
 *  button's HTML5 drag affordance: the row itself is the drag grip. */
export interface SmartMenuDragItem {
  kind: "drag";
  label: string;
  title?: string;
  icon?: string;
  /** dragstart handler (initiates the dock drag session). */
  onDragStart: (e: DragEvent) => void;
  /** dragend handler (ends the dock drag session). */
  onDragEnd: (e: DragEvent) => void;
}

export type SmartMenuEntry = SmartMenuItem | SmartMenuDragItem | { kind: "sep" };

/** Vertical gap between the anchor and the menu (px). */
const ANCHOR_GAP = 6;
/** Viewport keep-out margin (px). */
const VIEWPORT_MARGIN = 8;

/**
 * Open the smart position menu anchored at `anchor` (the corner toggle
 * button). `buildEntries` is re-invoked for every keep-open click so the
 * menu's contents re-derive from the live context. Returns a close
 * function; the menu also closes itself on any dismissal event. Only ONE
 * smart menu is ever open — opening a new one closes the previous.
 */
export function openSmartPositionMenu(
  ownerKey: string,
  anchor: HTMLElement,
  buildEntries: () => SmartMenuEntry[],
): () => void {
  closeSmartPositionMenu();

  const menu = document.createElement("div");
  menu.className = "dock-smart-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Dock position commands");

  let disposed = false;
  const removeListeners = (): void => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("wheel", onWheel, { capture: true } as EventListenerOptions);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("resize", onResize);
  };
  const close = (): void => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(livenessRaf);
    removeListeners();
    menu.remove();
    if (activeMenu === close) {
      activeMenu = null;
      activeOwner = null;
    }
    document.dispatchEvent(new CustomEvent("smartmenuclose", { detail: { ownerKey } }));
  };

  /** (Re)build the menu's rows from the entries factory. */
  const renderEntries = (): void => {
    menu.replaceChildren();
    for (const entry of buildEntries()) {
      if (entry.kind === "sep") {
        const sep = document.createElement("div");
        sep.className = "smart-sep";
        sep.setAttribute("aria-hidden", "true");
        menu.appendChild(sep);
        continue;
      }
      if (entry.kind === "drag") {
        const row = document.createElement("div");
        row.className = "smart-row smart-row-drag";
        row.draggable = true;
        row.setAttribute("role", "menuitem");
        row.setAttribute("tabindex", "0");
        row.title = entry.title ?? entry.label;
        row.setAttribute("aria-label", entry.label);
        if (entry.icon) row.appendChild(glyphHolder(entry.icon));
        row.appendChild(labelSpan(entry.label));
        row.appendChild(hintSpan());
        row.addEventListener("dragstart", (e: DragEvent) => entry.onDragStart(e));
        row.addEventListener("dragend", (e: DragEvent) => {
          entry.onDragEnd(e);
          close();
        });
        menu.appendChild(row);
        continue;
      }
      const row = document.createElement("button");
      row.type = "button";
      row.className =
        "smart-row" +
        (entry.danger ? " smart-danger" : "") +
        (entry.disabled ? " smart-disabled" : "") +
        (entry.checked != null ? " smart-toggle" : "");
      row.setAttribute("role", "menuitem");
      row.title = entry.title ?? entry.label;
      row.setAttribute("aria-label", entry.label);
      row.disabled = entry.disabled === true;
      if (entry.checked != null) row.setAttribute("aria-checked", String(entry.checked));
      if (entry.checked != null) {
        const check = document.createElement("span");
        check.className = "smart-check";
        check.textContent = entry.checked ? "✓" : "";
        row.appendChild(check);
      }
      if (entry.icon) row.appendChild(glyphHolder(entry.icon));
      row.appendChild(labelSpan(entry.label));
      row.addEventListener("click", () => {
        if (row.disabled) return;
        entry.onClick?.();
        if (entry.keepOpen) renderEntries(); // state re-derives in place
        else close();
      });
      menu.appendChild(row);
    }
  };
  renderEntries();

  document.body.appendChild(menu);

  /* ---- positioning: fixed at the anchor, viewport-clamped ---- */
  menu.style.visibility = "hidden";
  const rect = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  // prefer below the anchor, aligned to the anchor's LEFT edge; flip up and
  // align right when the viewport would clip
  let left = rect.left;
  if (left + mw > window.innerWidth - VIEWPORT_MARGIN) left = rect.right - mw;
  left = Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - mw - VIEWPORT_MARGIN));
  let top = rect.bottom + ANCHOR_GAP;
  if (top + mh > window.innerHeight - VIEWPORT_MARGIN) {
    top = rect.top - mh - ANCHOR_GAP; // open upward instead
  }
  top = Math.max(VIEWPORT_MARGIN, top);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.visibility = "";

  /* ---- dismissal discipline (context-menu parity) ---- */
  const onPointerDown = (event: PointerEvent): void => {
    // CAPTURE + POINTERDOWN: dock wrappers and the live canvas editors call
    // stopPropagation() on mousedown and/or preventDefault() on pointerdown
    // (a prevented pointerdown suppresses the compatibility mouseup/mousedown
    // entirely) — only a capture-phase pointer listener reliably sees every
    // click. Clicks INSIDE the menu (its buttons) do not close it here; clicks
    // on the ANCHOR toggle are left to the toggle's own click handler (it
    // flips the menu open/closed without the close-then-reopen flicker).
    const target = event.target;
    if (target instanceof Element) {
      if (target.closest(".dock-smart-menu") != null) return;
      if (anchor.contains(target)) return;
    }
    close();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  const onWheel = (): void => close();
  const onBlur = (): void => close();
  const onResize = (): void => close();

  document.addEventListener("pointerdown", onPointerDown, true); // capture
  document.addEventListener("keydown", onKeyDown, true); // capture
  document.addEventListener("wheel", onWheel, { capture: true, passive: true });
  window.addEventListener("blur", onBlur);
  window.addEventListener("resize", onResize);

  /* ---- liveness: close when the OWNING dock disappears from the DOM ----
   * A tree re-render rebuilds every corner bar (the anchor detaches but the
   * dock wrapper re-exists immediately); a close/delete/undo removes the
   * wrapper for good — the menu must not outlive its dock. One query per
   * frame while open (menus are short-lived). */
  let livenessRaf = 0;
  const escapedOwner = typeof CSS !== "undefined" && CSS.escape != null ? CSS.escape(ownerKey) : ownerKey;
  const liveness = (): void => {
    if (disposed) return;
    if (document.querySelector(`[data-dock-wrapper][data-id="${escapedOwner}"]`) == null) {
      close();
      return;
    }
    livenessRaf = requestAnimationFrame(liveness);
  };
  livenessRaf = requestAnimationFrame(liveness);

  activeMenu = close;
  activeOwner = ownerKey;
  return close;
}

/** The close function of the currently open smart menu (null when none). */
let activeMenu: (() => void) | null = null;
/** The owner key of the currently open smart menu (null when none). */
let activeOwner: string | null = null;

/** Is a smart position menu currently open for this owner (dock id)? Used by
 *  freshly rebuilt corner buttons to render their open (✕) state — a tree
 *  re-render recreates the toggle while the menu lives on. */
export function isSmartMenuOpenFor(ownerKey: string): boolean {
  return activeOwner === ownerKey;
}

/** Close the open smart menu, if any. */
export function closeSmartPositionMenu(): void {
  activeMenu?.();
}

/* ---- tiny DOM helpers (local — this module must not depend on dom.ts so
 *  it stays trivially portable) ---- */

function glyphHolder(svg: string): HTMLElement {
  const holder = document.createElement("span");
  holder.className = "smart-ic";
  holder.setAttribute("aria-hidden", "true");
  holder.innerHTML = svg;
  return holder;
}

function labelSpan(label: string): HTMLElement {
  const span = document.createElement("span");
  span.className = "smart-label";
  span.textContent = label;
  return span;
}

function hintSpan(): HTMLElement {
  const span = document.createElement("span");
  span.className = "smart-hint";
  span.setAttribute("aria-hidden", "true");
  span.textContent = "⠿";
  return span;
}
