/**
 * Reusable UI (vanilla) — Dock corner bar
 * ==========================================
 *
 * The AUTO-HIDING toggle at the top-right (or top-left for row/col groups)
 * corner of each dock (panels, embed hosts, embed floats). Hidden until the
 * owning dock is hovered or keyboard-focused (CSS: `.dock-corner-bar` stays
 * `opacity: 0; pointer-events: none` until `.lc-panel:hover` /
 * `:focus-within` / `.menu-open` reveal it — see docking.css).
 *
 *   - ⋮ toggle: click → the SMART POSITION MENU (a fixed floating menu over
 *     all UI, context-menu-style, carrying the docking command buttons —
 *     drag-to-reposition, collapse, auto-collapse, close, capability
 *     toggles); Ctrl+Click → multi-select toggle; Shift+Click → sibling
 *     range-select; drag (when movable) → reparent. The old INLINE corner
 *     popup is gone — the smart menu replaced it (its geometry was bound by
 *     the dock's own dimensions; the smart menu floats freely).
 *   - optional ✥ move button (embed floats only — repositions the float).
 *
 * The menu's entries re-derive LIVE from the context (collapsed state,
 * auto-collapse set, capability flags) so KEEP-OPEN rows (toggles) rebuild
 * their checked states in place. A tree re-render rebuilds the bar; the
 * menu survives (it lives on document.body) and `isSmartMenuOpenFor` lets
 * the fresh toggle render its open (✕) state; the `smartmenuclose` document
 * event flips it back.
 *
 * Architecture position: shared/reusable-ui/vanilla/docking.
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import type { CapabilityName, DockId } from "@shared/domain-foundation";
import { find } from "@shared/domain-foundation";
import type { DockNode } from "@shared/domain-foundation";
import type { DockCaps, DockingViewContext } from "./context";
import { applyStyles, el } from "./dom";
import { endDrag, initiateDrag } from "./drag-mode";
import {
  closeSmartPositionMenu,
  isSmartMenuOpenFor,
  openSmartPositionMenu,
  type SmartMenuEntry,
} from "./smart-position-menu";

export interface DockCornerBarOptions {
  dockId: DockId;
  collapsed: boolean;
  /** Parent flex direction — drives the collapsed bar orientation. */
  parentDir?: "row" | "col";
  /** When provided (floats only), a ✥ move button is shown beside the toggle. */
  onMoveStart?: (e: MouseEvent) => void;
  /** Which corner to pin the bar to ("right" default; row/col groups use "left"). */
  cornerSide?: "left" | "right";
  /** Current capability flags — toggles in the smart menu + movable/collapsible
   *  derivation. Re-derived live while the menu is open. */
  caps?: DockCaps;
}

/** Capability toggle metadata (labels shown in the smart menu). */
const CAP_DEFS: { key: CapabilityName; label: string; title: string }[] = [
  { key: "embeddable", label: "Embeddable", title: "Embeddable — can be embedded into another dock" },
  { key: "tabbable", label: "Tabbable", title: "Tabbable — can be added as a tab" },
  { key: "swappable", label: "Swappable", title: "Swappable — can be swapped (center zone)" },
  { key: "resizable", label: "Resizable", title: "Resizable — can be resized via splitter" },
  { key: "collapsible", label: "Collapsible", title: "Collapsible — can be collapsed" },
  { key: "renameable", label: "Renameable", title: "Renameable — name can be edited (tab label / panel header)" },
];

/* ---- inline style constants (the toggle + move button) ---- */

const toggleStyle: Record<string, string> = {
  width: "18px",
  height: "18px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: "5px",
  background: "var(--dock-header-bg)",
  border: "1px solid var(--dock-border)",
  color: "var(--dock-fg-muted)",
  cursor: "grab",
  fontSize: "11px",
  lineHeight: "1",
  opacity: "0.55",
  transition: "opacity 120ms ease, background 120ms ease",
};

const moveStyle: Record<string, string> = { ...toggleStyle, cursor: "move" };

/* ---- smart menu glyphs (16px, currentColor) ---- */

const ICON_GRIP =
  `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">` +
  `<circle cx="4" cy="3" r="1.2"/><circle cx="12" cy="3" r="1.2"/>` +
  `<circle cx="4" cy="8" r="1.2"/><circle cx="12" cy="8" r="1.2"/>` +
  `<circle cx="4" cy="13" r="1.2"/><circle cx="12" cy="13" r="1.2"/>` +
  `</svg>`;
const ICON_COLLAPSE =
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">` +
  `<line x1="4" y1="8" x2="12" y2="8"/>` +
  `</svg>`;
const ICON_EXPAND =
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">` +
  `<line x1="4" y1="8" x2="12" y2="8"/><line x1="8" y1="4" x2="8" y2="12"/>` +
  `</svg>`;
const ICON_AUTO =
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M8 2.2L13.8 8 8 13.8 2.2 8z"/>` +
  `</svg>`;
const ICON_CLOSE =
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">` +
  `<line x1="4" y1="4" x2="12" y2="12"/><line x1="12" y1="4" x2="4" y2="12"/>` +
  `</svg>`;

/** The six capability flags of a node, defaults on (undefined = true). */
function capsOfNode(node: DockNode | null): DockCaps {
  if (!node) {
    return { embeddable: true, tabbable: true, swappable: true, resizable: true, collapsible: true, renameable: true };
  }
  const flags = node as unknown as Record<CapabilityName, boolean | undefined>;
  return {
    embeddable: flags.embeddable !== false,
    tabbable: flags.tabbable !== false,
    swappable: flags.swappable !== false,
    resizable: flags.resizable !== false,
    collapsible: flags.collapsible !== false,
    renameable: flags.renameable !== false,
  };
}

/** Build the `.dock-corner-bar` element for one dock. */
export function createDockCornerBar(ctx: DockingViewContext, opts: DockCornerBarOptions): HTMLElement {
  const { dockId, parentDir, onMoveStart } = opts;
  const cornerSide = opts.cornerSide ?? "right";

  // ---- local ui state (closure — recreated each render, like React state) ----
  // a tree re-render rebuilds the bar while its smart menu may live on —
  // derive the initial open state from the menu registry so the fresh
  // toggle renders ✕ until the menu closes.
  let open = isSmartMenuOpenFor(dockId);

  const collapsed0 = opts.collapsed;
  // collapsed orientation: "v" = vertical bar (col-h), "h" = horizontal (col-v)
  const collapsedDir: "v" | "h" | null =
    collapsed0 && parentDir === "row" ? "v" : collapsed0 && parentDir === "col" ? "h" : null;

  const bar = el("div", { class: "dock-corner-bar" });

  const applyBarStyle = () => {
    const hPos = cornerSide === "left" ? { left: "3px" } : { right: "3px" };
    applyStyles(
      bar,
      collapsedDir === "v"
        ? { position: "absolute", top: "3px", ...hPos, zIndex: "11", display: "flex", flexDirection: "column", alignItems: "center", gap: "2px" }
        : collapsedDir === "h"
          ? { position: "absolute", top: "3px", ...hPos, zIndex: "11", display: "flex", flexDirection: "row", alignItems: "center", gap: "2px" }
          : { position: "absolute", top: "3px", ...hPos, zIndex: "9", display: "flex", flexDirection: cornerSide === "left" ? "row-reverse" : "row", alignItems: "center", gap: "2px" },
    );
  };
  applyBarStyle();

  /** Live node lookup (the smart menu's entries re-derive on every rebuild). */
  const liveNode = (): DockNode | null => find(ctx.getLayout(), dockId)?.node ?? null;

  /** The smart position menu's entries — the docking COMMAND BUTTONS. */
  const buildEntries = (): SmartMenuEntry[] => {
    const node = liveNode();
    const collapsed = node?.collapsed ?? collapsed0;
    const caps = node ? capsOfNode(node) : (opts.caps ?? capsOfNode(null));
    const collapsible = caps.collapsible;
    const movable = caps.embeddable || caps.tabbable || caps.swappable;
    const autoCollapseOn = ctx.getAutoCollapseIds().has(dockId);

    const entries: SmartMenuEntry[] = [];
    if (movable) {
      entries.push({
        kind: "drag",
        label: "Drag to reposition",
        icon: ICON_GRIP,
        title: "Drag the dock to reposition it (hold Ctrl = tab mode, Shift = embed mode)",
        onDragStart: (e) => {
          initiateDrag(ctx, e, dockId);
          closeSmartPositionMenu(); // the menu must not float over the drop overlays
        },
        onDragEnd: (e) => endDrag(ctx, e),
      });
    }
    if (collapsible) {
      entries.push({
        kind: "action",
        label: collapsed ? "Expand" : "Collapse",
        icon: collapsed ? ICON_EXPAND : ICON_COLLAPSE,
        onClick: () => ctx.toggleCollapse(dockId),
      });
    }
    entries.push({
      kind: "action",
      label: "Auto-collapse",
      icon: ICON_AUTO,
      checked: autoCollapseOn,
      keepOpen: true,
      title: "Auto-collapse — expand on hover, collapse on leave",
      onClick: () => ctx.toggleAutoCollapse(dockId),
    });
    entries.push({
      kind: "action",
      label: "Close",
      icon: ICON_CLOSE,
      danger: true,
      onClick: () => ctx.closeDock(dockId),
    });
    if (opts.caps) {
      entries.push({ kind: "sep" });
      for (const { key, label, title } of CAP_DEFS) {
        const on = caps[key];
        entries.push({
          kind: "action",
          label,
          title: title + (on ? " (ON)" : " (OFF — click to enable)"),
          checked: on,
          keepOpen: true,
          onClick: () => ctx.setCapability(dockId, key, !on),
        });
      }
    }
    return entries;
  };

  /** The ⋯/✕ toggle — built once, updated in place when the menu toggles
   *  (rebuilding it would break the rAF-deferred `.dragging-src` lookup that
   *  runs after the dragstart handler has already closed the menu). */
  const toggle = el("button", {
    class: "dock-corner-toggle",
    draggable: "true",
    title: "Click: position menu · Ctrl: multi-select · Shift: range-select · Drag: reparent",
  });
  applyStyles(toggle, toggleStyle);
  toggle.addEventListener("dragstart", (e: DragEvent) => initiateDrag(ctx, e, dockId));
  toggle.addEventListener("dragend", (e: DragEvent) => {
    endDrag(ctx, e);
    setOpen(false);
  });
  toggle.addEventListener("click", (e: MouseEvent) => {
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey) {
      ctx.toggleSelect(dockId);
      return;
    }
    if (e.shiftKey) {
      ctx.rangeSelect(dockId);
      return;
    }
    if (ctx.getSelectedIds().size > 0) ctx.clearSelection();
    // plain click — toggle the smart position menu
    if (open) {
      closeSmartPositionMenu();
      setOpen(false);
    } else {
      openSmartPositionMenu(dockId, toggle, buildEntries);
      setOpen(true);
    }
  });

  /** Reconcile the toggle's appearance with the menu state. */
  const setOpen = (v: boolean): void => {
    open = v;
    toggle.textContent = open ? "✕" : "⋮";
    applyStyles(toggle, {
      background: open ? "var(--dock-bg-muted)" : "var(--dock-header-bg)",
      color: open ? "var(--dock-fg)" : "var(--dock-fg-muted)",
      opacity: open ? "1" : "0.55",
    });
    bar.classList.toggle("menu-open", open);
  };
  setOpen(open);

  /** A menu opened by a PREVIOUS bar instance (same dock) closes → sync this
   *  toggle back to ⋮. Self-cleaning: the listener detaches once the bar is
   *  gone with a tree rebuild. */
  const onMenuCloseElsewhere = (event: Event): void => {
    if (!bar.isConnected) {
      document.removeEventListener("smartmenuclose", onMenuCloseElsewhere);
      return;
    }
    const detail = (event as CustomEvent<{ ownerKey?: string }>).detail;
    if (detail?.ownerKey === dockId && open) setOpen(false);
  };
  document.addEventListener("smartmenuclose", onMenuCloseElsewhere);

  // ---- render: [move button?] + toggle ----
  if (onMoveStart) {
    const moveBtn = el("button", {
      class: "dock-corner-move",
      title: "Drag to move within parent",
    }, ["✥"]);
    applyStyles(moveBtn, moveStyle);
    moveBtn.addEventListener("mousedown", onMoveStart);
    bar.appendChild(moveBtn);
  }
  bar.appendChild(toggle);

  return bar;
}
