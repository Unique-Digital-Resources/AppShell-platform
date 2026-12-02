/**
 * Reusable UI (vanilla) — Dock Context Menu
 * ==========================================
 *
 * A right-click inside the docking canvas (`.dock-canvas`) opens a fixed menu
 * at the (viewport-clamped) pointer position. When the click hits a dock
 * wrapper, that dock is focused first and the menu gains dock-scoped entries:
 *
 *   - collapse / close + per-dock minimum sizes (the `min:WxH` sizing props)
 *
 * The menu keeps its TOP LEVEL SHORT (DCC convention — Blender / Godot style):
 * only immediate, high-frequency actions render as direct rows (dock actions,
 * Undo/Redo, and — in the Track Editor context — the "Add Audio Track…"
 * recovery command). Every MAIN CATEGORY of commands collapses into a flyout
 * SUBMENU (▸), organized as the UNIVERSAL contextual-command system — the
 * same categories in EVERY application of this deployment:
 *
 *   - "Dock: …" — the commands bound to the SELECTED DOCK's content type
 *     (exactly the set the keyboard handler accepts while a dock of that
 *     type is focused). Inside the flyout, commands sharing a MENU GROUP
 *     (CommandInfo.menuGroup — e.g. the 3D context's "Objects · Add" /
 *     "Views" / "Gizmo") collapse further into NESTED sub-submenus, so a
 *     long context stays scannable (Objects ▸ add / edit, Views ▸ view
 *     presets + camera + framing, …).
 *   - "Selected: …" — the app-defined SELECTED ITEM commands (what is
 *     selected in the current dock; cross-environment property commands)
 *   - "Process in other docks" — the CROSS-DOCK RELATIONS: the same
 *     selected item as a PROCESSING item in the app's other docks
 *     (reveal / focus / edit there — app-provided via relationsSection)
 *
 *   - "Layout" — the app-provided "add dock" options (board / track editor /
 *     layers / nodes graph / color picker — one entry per dockable live
 *     panel content type) + the generic add-panel + layout reset
 *   - "View" / "Document" / "Theme" — the shared command set
 *
 * The menu is rebuilt from the read models on every open and closed on any
 * interaction outside it — the outside listeners run in the CAPTURE phase on
 * POINTERDOWN (canvas editors like the color wheel / 3D viewport call
 * preventDefault() on pointerdown, which suppresses compatibility mouse
 * events; a mousedown listener would never fire for clicks inside them and
 * the menu would stay open), so `stopPropagation()` calls inside dock panels
 * or the live editors cannot shield them either.
 *
 * FLYOUTS NEST: a flyout's rows may themselves be submenu triggers — the
 * open flyouts form a CHAIN (opening one closes everything deeper than its
 * own level); hover-open / grace-close delays and the keyboard arrows walk
 * the chain one level at a time, exactly like the top level.
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (presentation).
 */

import { can, type DockId, type DockNode } from "@shared/domain-foundation";
import type { CommandInfo } from "../contracts";
import type { ShellContext } from "./context";
import { h } from "./dom";

/** Depth-first search for a dock node by id (layout is a plain tree). */
function findNode(layout: DockNode, id: DockId): DockNode | null {
  if (layout.id === id) return layout;
  switch (layout.type) {
    case "row":
    case "col":
    case "tabs":
      for (const child of layout.children) {
        const found = findNode(child, id);
        if (found) return found;
      }
      return null;
    case "embed": {
      if (layout.centerNode) {
        const found = findNode(layout.centerNode, id);
        if (found) return found;
      }
      const zones = [
        layout.zones.top,
        layout.zones.bottom,
        layout.zones.left,
        layout.zones.right,
      ];
      for (const zone of zones) {
        if (zone) {
          const found = findNode(zone, id);
          if (found) return found;
        }
      }
      for (const float of layout.floats) {
        const found = findNode(float.node, id);
        if (found) return found;
      }
      return null;
    }
    default:
      return null;
  }
}

/** Resolve the single content type a dock node represents (through the
 *  active tab of tabs groups); row/col groups have no single content. */
function contextOfNode(node: DockNode | null): string | null {
  if (!node) return null;
  switch (node.type) {
    case "panel":
    case "embed":
      return node.contentType;
    case "tabs":
      return contextOfNode(node.children[node.activeTab] ?? null);
    default:
      return null;
  }
}

/** Human label for a content context (docking content type). */
function contextLabel(context: string): string {
  switch (context) {
    case "track-editor":
      return "Track Editor";
    case "board":
      return "Board";
    case "layers":
      return "Layers";
    case "node-graph":
      return "Node Graph";
    case "board-tools":
      return "Board Tools";
    case "color-wheel":
      return "Color Wheel";
    case "color-circle":
      return "Color Circle";
    case "color-ramp":
      return "Color Ramp";
    case "color-ranges":
      return "Color Ranges";
    case "kanban":
      return "Kanban";
    case "gantt":
      return "Gantt";
    case "period-calendar":
      return "Period Calendar";
    case "table-editor":
      return "Table Editor";
    case "world-map":
      return "World Map";
    case "geo-lists":
      return "Geo Lists";
    case "scene-3d":
      return "3D Viewport";
    case "scene-tree":
      return "Scene Tree";
    case "scene-modifiers":
      return "3D Modifiers";
    case "vector-effects":
      return "Vector Effects";
    default:
      return context
        .split("-")
        .map((part) => (part.length > 0 ? part[0].toUpperCase() + part.slice(1) : part))
        .join(" ");
  }
}

interface ContextAction {
  kind: "action";
  label: string;
  commandId: string;
  data?: unknown;
  disabled?: boolean;
  /** Leading check glyph (e.g. the active theme in the Theme submenu). */
  checked?: boolean;
}

/** A flyout submenu — ONE category (or menu group) of commands. Its entries
 *  may recursively contain further submenus (sub-sub categories). */
interface ContextSubmenu {
  kind: "submenu";
  label: string;
  entries: SubEntry[];
}

type ContextEntry =
  | ContextAction
  | ContextSubmenu
  | { kind: "sep" }
  | { kind: "minsize" }
  | { kind: "rename" };

/** Entries allowed inside a flyout: actions, separators + NESTED submenus. */
type SubEntry = ContextAction | ContextSubmenu | { kind: "sep" };

/** Hover delay before a flyout opens (keeps pointer travel from opening
 *  submenus accidentally) and grace delay before an open one closes (lets
 *  the pointer travel from the trigger row to the flyout). */
const OPEN_DELAY_MS = 60;
const CLOSE_DELAY_MS = 220;

/** One open flyout in the chain: its trigger row, element and depth
 *  (top-level rows are level 0; a level-L trigger opens a depth-L+1 flyout
 *  whose rows are at level L+1). */
interface OpenFlyout {
  row: HTMLButtonElement;
  flyout: HTMLElement;
  depth: number;
}

/**
 * Installs the context-menu listeners (document-level) and mounts menu
 * elements into `host` on demand. Returns a dispose function.
 */
export function mountContextMenu(ctx: ShellContext, host: HTMLElement): () => void {
  let menu: HTMLElement | null = null;

  /* ---- flyout state (all empty while no menu is open) ---- */

  /** The chain of currently open flyouts (outermost first). */
  let openChain: OpenFlyout[] = [];
  /** Submenu definitions by trigger row (rebuilt on every open). */
  const submenuDefs = new Map<HTMLButtonElement, ContextSubmenu>();
  let openTimer: number | null = null;
  let closeTimer: number | null = null;
  let closeTimerMinDepth = 0;

  function cancelOpenTimer(): void {
    if (openTimer != null) {
      window.clearTimeout(openTimer);
      openTimer = null;
    }
  }

  function cancelCloseTimer(): void {
    if (closeTimer != null) {
      window.clearTimeout(closeTimer);
      closeTimer = null;
    }
  }

  /** Remove every open flyout at `minDepth` or deeper (synchronously). */
  function closeFlyoutsFrom(minDepth: number): void {
    while (openChain.length > 0 && openChain[openChain.length - 1].depth >= minDepth) {
      const top = openChain.pop() as OpenFlyout;
      top.flyout.remove();
      top.row.setAttribute("aria-expanded", "false");
    }
  }

  /** Close flyouts at `minDepth`+ after the grace delay (cancelled when the
   *  pointer reaches any open panel — or a submenu row — in time). */
  function scheduleCloseFlyouts(minDepth: number): void {
    cancelCloseTimer();
    if (openChain.length === 0) return;
    closeTimerMinDepth = minDepth;
    closeTimer = window.setTimeout(() => {
      closeTimer = null;
      closeFlyoutsFrom(closeTimerMinDepth);
    }, CLOSE_DELAY_MS);
  }

  function close(): void {
    cancelOpenTimer();
    cancelCloseTimer();
    closeFlyoutsFrom(1);
    menu?.remove();
    menu = null;
    submenuDefs.clear();
  }

  /** Shortcut chips by command id (from the command read model). */
  function shortcutIndex(): Map<string, string> {
    const map = new Map<string, string>();
    for (const command of ctx.commands()) {
      if (command.shortcut) map.set(command.id, command.shortcut);
    }
    return map;
  }

  /** One number input bound to one of the per-dock minimum sizes. */
  function buildMinInput(
    dockId: DockId,
    node: DockNode,
    axis: "w" | "h",
  ): HTMLElement {
    const general = ctx
      .view()
      .getSettings()
      .getNumber(axis === "w" ? "ui.min_panel_width" : "ui.min_panel_height", 60);
    const input = h("input", "menu-input") as HTMLInputElement;
    input.type = "number";
    input.min = "0";
    input.step = "10";
    input.value = String(axis === "w" ? node.minW : node.minH);
    // 0 = inherit the general minimum — surface it as the placeholder
    input.placeholder = `auto (${general})`;
    input.setAttribute("aria-label", axis === "w" ? "Minimum width (px)" : "Minimum height (px)");
    input.title = `Per-dock minimum ${axis === "w" ? "width" : "height"} in px. Empty or 0 inherits the general minimum (${general}px).`;
    input.addEventListener("input", () => {
      const raw = input.value.trim();
      const w = axis === "w" ? (raw === "" ? 0 : Math.max(0, Number(raw) || 0)) : node.minW;
      const hEl = menu?.querySelector<HTMLInputElement>(".menu-input[data-axis=h]");
      const hRaw = hEl?.value.trim() ?? String(node.minH);
      const h = axis === "h" ? (hRaw === "" ? 0 : Math.max(0, Number(hRaw) || 0)) : node.minH;
      ctx.view().setMinSize(dockId, w, h);
    });
    // keep the menu open while editing (the input IS part of the menu)
    input.addEventListener("pointerdown", (e) => e.stopPropagation());
    input.dataset.axis = axis;
    return input;
  }

  /** One text input renaming a PANEL dock — commits through the
   *  `docking.set-label` command on Enter/blur; Escape cancels. Gated by
   *  the `renameable` capability (the op pipeline guards too). */
  function buildRenameInput(dockId: DockId, node: DockNode): HTMLElement {
    const before = node.type === "panel" ? node.label : "";
    const input = h("input", "menu-input") as HTMLInputElement;
    input.type = "text";
    input.value = before;
    input.placeholder = before;
    input.maxLength = 120;
    input.setAttribute("aria-label", `Rename ${before}`);
    input.title = "Enter to apply · Escape to cancel";
    let done = false; // one commit per edit (Enter/blur fire together)
    const commit = (): void => {
      if (done || !input.isConnected) return; // Escape closed the menu — cancel
      done = true;
      const next = input.value.trim();
      if (next !== "" && next !== before) {
        ctx.executeCommand("docking.set-label", { dockId, label: next });
      }
    };
    input.addEventListener("keydown", (ev: KeyboardEvent) => {
      ev.stopPropagation();
      if (ev.key === "Enter") {
        ev.preventDefault();
        commit();
        close();
      }
      // Escape is handled by the document-level capture listener — it
      // closes the menu; the blur it triggers defers below, lands AFTER
      // the input is detached and commits nothing (cancel).
    });
    // DEFERRED blur commit: a blur and the menu-closing Escape keydown can
    // fire in the same task (blur first); the microtask runs after the
    // close, when a detached input means "the edit was cancelled", while a
    // real blur (focus moved to another row of the still-open menu) still
    // commits.
    input.addEventListener("blur", () => {
      if (done) return;
      queueMicrotask(commit);
    });
    // keep the menu open while editing (the input IS part of the menu)
    input.addEventListener("pointerdown", (e) => e.stopPropagation());
    return input;
  }

  /* ---- row builders ---- */

  /** One executable command row. `level` > 0 rows (inside a flyout) carry
   *  the leading check gutter; hovering a plain row schedules the grace
   *  close of every flyout DEEPER than its own level. */
  function buildActionRow(
    entry: ContextAction,
    shortcuts: Map<string, string>,
    level: number,
  ): HTMLButtonElement {
    const row = h("button", "menu-row") as HTMLButtonElement;
    row.type = "button";
    row.setAttribute("role", "menuitem");
    row.dataset.level = String(level);
    if (entry.disabled) {
      row.disabled = true;
      row.classList.add("disabled");
    }
    if (level > 0) row.append(h("span", "menu-check", entry.checked ? "✓" : ""));
    row.append(h("span", "menu-label", entry.label));
    const shortcut = shortcuts.get(entry.commandId);
    if (shortcut) row.append(h("kbd", "menu-kbd", shortcut));
    row.addEventListener("mouseenter", () => {
      // moving onto a plain action: flyouts deeper than this row's level are
      // no longer wanted (grace-delayed — the pointer may be crossing rows
      // towards a flipped-open flyout on the other side)
      cancelOpenTimer();
      scheduleCloseFlyouts(level + 1);
    });
    row.addEventListener("click", () => {
      if (entry.disabled) return;
      close();
      ctx.executeCommand(entry.commandId, entry.data);
    });
    return row;
  }

  /** One flyout trigger row ("Category ▸") at `level` — its flyout opens at
   *  depth level+1 after the hover delay (closing anything deeper first). */
  function buildSubmenuRow(entry: ContextSubmenu, level: number): HTMLButtonElement {
    const row = h("button", "menu-row menu-row-sub") as HTMLButtonElement;
    row.type = "button";
    row.setAttribute("role", "menuitem");
    row.setAttribute("aria-haspopup", "menu");
    row.setAttribute("aria-expanded", "false");
    row.dataset.level = String(level);
    row.append(h("span", "menu-label", entry.label));
    row.append(h("span", "menu-caret", "▸"));
    submenuDefs.set(row, entry);
    row.addEventListener("mouseenter", () => {
      cancelCloseTimer();
      cancelOpenTimer();
      if (openChain.length > 0 && openChain[openChain.length - 1].row === row) return;
      openTimer = window.setTimeout(() => {
        openTimer = null;
        openFlyoutAt(row);
      }, OPEN_DELAY_MS);
    });
    row.addEventListener("mouseleave", () => cancelOpenTimer());
    row.addEventListener("click", () => {
      if (openChain.length > 0 && openChain[openChain.length - 1].row === row) {
        closeFlyoutsFrom(level + 1);
        return;
      }
      openFlyoutAt(row);
    });
    return row;
  }

  /** Build a flyout panel for a submenu definition at `depth` — its rows
   *  live at level `depth` and may be nested submenu triggers themselves. */
  function buildFlyout(def: ContextSubmenu, shortcuts: Map<string, string>, depth: number): HTMLElement {
    const flyout = h("div", "dock-context-menu dock-context-submenu");
    flyout.setAttribute("role", "menu");
    flyout.dataset.depth = String(depth);
    flyout.addEventListener("mouseenter", () => {
      cancelOpenTimer();
      cancelCloseTimer();
    });
    flyout.addEventListener("mouseleave", () => scheduleCloseFlyouts(depth));
    for (const sub of def.entries) {
      if (sub.kind === "sep") {
        flyout.append(h("div", "menu-sep"));
        continue;
      }
      if (sub.kind === "submenu") {
        flyout.append(buildSubmenuRow(sub, depth));
        continue;
      }
      flyout.append(buildActionRow(sub, shortcuts, depth));
    }
    return flyout;
  }

  /** Open (or replace) the flyout for a trigger row, positioned beside the
   *  panel that owns the row (the menu root, or the parent flyout). */
  function openFlyoutAt(row: HTMLButtonElement): void {
    const def = submenuDefs.get(row);
    if (!def || !menu) return;
    const level = Number(row.dataset.level ?? "0");
    const depth = level + 1;
    if (openChain.length > 0 && openChain[openChain.length - 1].row === row) return;
    cancelOpenTimer();
    cancelCloseTimer();
    closeFlyoutsFrom(depth);
    if (def.entries.length === 0) return;

    const flyout = buildFlyout(def, shortcutIndex(), depth);
    // fixed positioning: flyouts escape every panel's overflow clipping and
    // never contribute to a scroll area. Appended to the menu root so the
    // outside-click / dispose paths keep working unchanged — nesting is a
    // CHAIN of sibling panels, not nested DOM.
    flyout.style.position = "fixed";
    flyout.style.visibility = "hidden";
    menu.append(flyout);

    // position beside the OWNING panel (root menu or the parent flyout),
    // top-aligned with the trigger row; flips at the viewport edges
    const owner = row.closest<HTMLElement>(".dock-context-menu") ?? menu;
    const rowRect = row.getBoundingClientRect();
    const ownerRect = owner.getBoundingClientRect();
    const fw = flyout.offsetWidth;
    const fh = flyout.offsetHeight;
    let left = ownerRect.right + 4;
    if (left + fw > window.innerWidth - 8) left = ownerRect.left - fw - 4;
    left = Math.max(8, left);
    const top = Math.max(8, Math.min(rowRect.top - 5, window.innerHeight - fh - 8));
    flyout.style.left = `${left}px`;
    flyout.style.top = `${top}px`;
    flyout.style.visibility = "";

    row.setAttribute("aria-expanded", "true");
    openChain.push({ row, flyout, depth });
  }

  /** Focus the first actionable row of a menu level. */
  function focusFirstRow(scope: HTMLElement): void {
    scope.querySelector<HTMLElement>(":scope > button.menu-row:not(:disabled)")?.focus();
  }

  /* ---- keyboard navigation (arrows across the focused level) ---- */

  function handleMenuKeyDown(event: KeyboardEvent): void {
    if (!menu) return;
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // the panel that owns the focus: the menu root or the flyout containing
    // it (flyouts carry the same .dock-context-menu class)
    const targetPanel = focused?.closest<HTMLElement>(".dock-context-menu") ?? menu;
    const rows = [
      ...targetPanel.querySelectorAll<HTMLButtonElement>(":scope > button.menu-row:not(:disabled)"),
    ];
    if (rows.length === 0) return;
    const idx = focused ? rows.indexOf(focused as HTMLButtonElement) : -1;

    switch (event.key) {
      case "ArrowDown":
        rows[idx === -1 ? 0 : (idx + 1) % rows.length]?.focus();
        event.preventDefault();
        break;
      case "ArrowUp":
        rows[idx === -1 ? rows.length - 1 : (idx - 1 + rows.length) % rows.length]?.focus();
        event.preventDefault();
        break;
      case "Home":
        rows[0]?.focus();
        event.preventDefault();
        break;
      case "End":
        rows[rows.length - 1]?.focus();
        event.preventDefault();
        break;
      case "ArrowRight": {
        const row = focused?.closest<HTMLButtonElement>("button.menu-row-sub");
        if (row) {
          openFlyoutAt(row);
          const deepest = openChain[openChain.length - 1];
          if (deepest) focusFirstRow(deepest.flyout);
          event.preventDefault();
        }
        break;
      }
      case "ArrowLeft": {
        if (targetPanel !== menu) {
          // close the flyout that owns the focus, return to its trigger row
          const depth = Number(targetPanel.dataset.depth ?? "1");
          const entry = openChain.find((o) => o.depth === depth) ?? null;
          closeFlyoutsFrom(depth);
          entry?.row.focus();
          event.preventDefault();
        }
        break;
      }
    }
  }

  /* ---- menu assembly ---- */

  /** Registry-named action entries for a fixed command-id list. */
  function commandEntries(byId: Map<string, CommandInfo>, ids: string[]): SubEntry[] {
    const out: SubEntry[] = [];
    for (const id of ids) {
      const command = byId.get(id);
      if (!command) continue;
      out.push({ kind: "action", label: command.name, commandId: id });
    }
    return out;
  }

  /**
   * Action entries from a command list, hierarchically organized:
   *   - commands sharing a MENU GROUP (CommandInfo.menuGroup) collapse into
   *     ONE nested submenu per group label (wherever its members appear in
   *     the sorted list — the group collects them);
   *   - ungrouped commands stay flat rows with a separator wherever the
   *     command CATEGORY changes.
   */
  function groupedByCategory(listed: CommandInfo[]): SubEntry[] {
    const out: SubEntry[] = [];
    const groups = new Map<string, ContextSubmenu>();
    let prev: string | null = null;
    let lastWasGroup = false;
    for (const command of listed) {
      const groupName = command.menuGroup?.trim() || null;
      if (groupName != null) {
        if (!lastWasGroup && out.length > 0) out.push({ kind: "sep" });
        let group = groups.get(groupName);
        if (!group) {
          group = { kind: "submenu", label: groupName, entries: [] };
          groups.set(groupName, group);
          out.push(group);
        }
        group.entries.push({ kind: "action", label: command.name, commandId: command.id });
        lastWasGroup = true;
        prev = command.category;
        continue;
      }
      if (lastWasGroup || (prev != null && command.category !== prev)) out.push({ kind: "sep" });
      out.push({ kind: "action", label: command.name, commandId: command.id });
      lastWasGroup = false;
      prev = command.category;
    }
    return out;
  }

  function openAt(x: number, y: number, dockId: DockId | null): void {
    close();

    const view = ctx.view();
    const info = ctx.engineInfo();
    const shortcuts = shortcutIndex();
    const byId = new Map(ctx.commands().map((c) => [c.id, c]));

    const entries: ContextEntry[] = [];
    let node: DockNode | null = null;
    if (dockId) {
      node = findNode(view.getLayout(), dockId);
      const collapsed = node?.collapsed ?? false;
      entries.push({
        kind: "action",
        label: collapsed ? "Expand" : "Collapse",
        commandId: "docking.toggle-collapse",
        data: { dockId },
      });
      entries.push({ kind: "action", label: "Close", commandId: "docking.close", data: { dockId } });
      entries.push({ kind: "sep" });
      // per-dock minimum sizes (min:WxH props)
      entries.push({ kind: "minsize" });
      // inline rename — panels only (SetLabel is a panel operation), gated
      // by the renameable capability
      if (node?.type === "panel" && can(node, "renameable")) {
        entries.push({ kind: "rename" });
      }
      entries.push({ kind: "sep" });
    }

    // universal direct actions — the highest-frequency pair stays top level
    entries.push({ kind: "action", label: "Undo", commandId: "app.undo", disabled: !info.canUndo });
    entries.push({ kind: "action", label: "Redo", commandId: "app.redo", disabled: !info.canRedo });

    const context = contextOfNode(node);

    // THE audio recovery command — direct and top-level in the Track Editor
    // context (a removed audio track is re-added with one click; the file
    // import runs through the app's audio.add command)
    if (context === "track-editor" && byId.has("audio.add")) {
      entries.push({ kind: "sep" });
      entries.push({ kind: "action", label: "Add Audio Track…", commandId: "audio.add" });
    }

    // ── MAIN CATEGORY 1 — THE SELECTED DOCK ──────────────────────────────
    // the commands bound to the dock's content type (their shortcuts are
    // exactly the ones the keyboard handler accepts while a dock of this
    // type is focused), grouped by menu group / category. `audio.add` stays
    // top level above, so it is not duplicated here; hidden data-driven
    // routes never render in menus.
    if (context) {
      const contextual = ctx
        .commands()
        .filter(
          (c) =>
            c.context === context &&
            !c.hidden &&
            !(context === "track-editor" && c.id === "audio.add"),
        );
      if (contextual.length > 0) {
        entries.push({ kind: "sep" });
        entries.push({
          kind: "submenu",
          label: `Dock: ${contextLabel(context)}`,
          entries: groupedByCategory(contextual),
        });
      }
    }

    // ── MAIN CATEGORY 2 — THE SELECTED ITEM(S) ──────────────────────────
    // the app-defined selection property commands (cross-environment:
    // board item, layer, task, …), grouped by category / menu group
    const selection = ctx.selectionSection?.() ?? null;
    if (selection && selection.commandIds.length > 0) {
      const listed = selection.commandIds
        .map((id) => byId.get(id))
        .filter((c): c is CommandInfo => c != null);
      if (listed.length > 0) {
        entries.push({ kind: "sep" });
        entries.push({ kind: "submenu", label: selection.header, entries: groupedByCategory(listed) });
      }
    }

    // ── MAIN CATEGORY 3 — CROSS-DOCK RELATIONS ─────────────────────────
    // the same selected item as a PROCESSING item in the app's other
    // docks (reveal / focus / edit there — app-provided)
    const relations = ctx.relationsSection?.(dockId) ?? null;
    if (relations && relations.entries.length > 0) {
      entries.push({ kind: "sep" });
      entries.push({
        kind: "submenu",
        label: relations.header,
        entries: relations.entries.map((entry) => ({
          kind: "action" as const,
          label: entry.label,
          commandId: entry.commandId,
          data: entry.data,
          disabled: entry.disabled,
        })),
      });
    }

    entries.push({ kind: "sep" });

    // shared command categories, one submenu each
    // LAYOUT submenu — the app-provided "add dock" options first, CATEGORIZED
    // into nested submenus by each addition's optional `group` (e.g. Colors /
    // Properties & Animation / 3D / Vector — additions without a group stay
    // flat rows on top), then the generic add-panel and the layout reset.
    const layoutEntries: SubEntry[] = [];
    const additions = ctx.layoutAdditions?.(dockId) ?? [];
    // ungrouped additions first — flat rows in their original order
    for (const addition of additions) {
      if (addition.group != null) continue;
      layoutEntries.push({
        kind: "action",
        label: addition.label,
        commandId: addition.commandId,
        data: addition.data,
      });
    }
    // grouped additions — one nested submenu per group, in first-appearance
    // order; inside a category the redundant "Add … Panel" affixes are
    // trimmed so the rows read "Color Wheel", not "Add Color Wheel Panel"
    const groups: { name: string; items: typeof additions }[] = [];
    for (const addition of additions) {
      if (addition.group == null) continue;
      const last = groups[groups.length - 1];
      if (last && last.name === addition.group) last.items.push(addition);
      else groups.push({ name: addition.group, items: [addition] });
    }
    for (const group of groups) {
      layoutEntries.push({
        kind: "submenu",
        label: group.name,
        entries: group.items.map((addition) => ({
          kind: "action" as const,
          label: addition.label.replace(/^Add\s+/, "").replace(/\s+Panel$/, ""),
          commandId: addition.commandId,
          data: addition.data,
        })),
      });
    }
    if (layoutEntries.length > 0) layoutEntries.push({ kind: "sep" });
    layoutEntries.push(...commandEntries(byId, ["docking.add-panel"]));
    layoutEntries.push({ kind: "sep" });
    layoutEntries.push(...commandEntries(byId, ["app.reset-layout"]));
    entries.push({ kind: "submenu", label: "Layout", entries: layoutEntries });
    const viewEntries = commandEntries(byId, [
      "app.command-palette.open",
      "app.settings.open",
      "app.toggle-dev-panel",
    ]);
    if (viewEntries.length > 0) {
      entries.push({ kind: "submenu", label: "View", entries: viewEntries });
    }
    const documentEntries = commandEntries(byId, [
      "document.export",
      "document.import",
      "document.reset",
    ]);
    if (documentEntries.length > 0) {
      entries.push({ kind: "submenu", label: "Document", entries: documentEntries });
    }

    // theme switcher — one entry per registered theme (active one checked)
    const themeEntries: SubEntry[] = ctx.themes().map((theme) => ({
      kind: "action" as const,
      label: theme.name,
      commandId: "app.set-theme",
      data: { themeId: theme.id },
      checked: theme.id === ctx.activeThemeId(),
    }));
    if (themeEntries.length > 0) {
      themeEntries.push({ kind: "sep" });
      themeEntries.push(...commandEntries(byId, ["app.toggle-theme"]));
      entries.push({ kind: "submenu", label: "Theme", entries: themeEntries });
    }

    /* ---- render ---- */

    const element = h("div", "dock-context-menu");
    element.setAttribute("role", "menu");
    // focusable container (never outlined): focusing it on open makes the
    // arrow-key navigation below work immediately without pre-selecting any
    // row (the VS Code / Radix menu behavior)
    element.tabIndex = -1;
    element.addEventListener("keydown", handleMenuKeyDown);
    element.addEventListener("mouseleave", () => scheduleCloseFlyouts(1));
    for (const entry of entries) {
      if (entry.kind === "sep") {
        element.append(h("div", "menu-sep"));
        continue;
      }
      if (entry.kind === "minsize") {
        if (!dockId || !node) continue;
        const row = h(
          "div",
          "menu-row menu-row-input",
          h("span", "menu-label", "Min size"),
          buildMinInput(dockId, node, "w"),
          h("span", "menu-input-sep", "×"),
          buildMinInput(dockId, node, "h"),
        );
        element.append(row);
        continue;
      }
      if (entry.kind === "rename") {
        if (!dockId || !node) continue;
        const row = h(
          "div",
          "menu-row menu-row-input",
          h("span", "menu-label", "Rename…"),
          buildRenameInput(dockId, node),
        );
        element.append(row);
        continue;
      }
      if (entry.kind === "submenu") {
        element.append(buildSubmenuRow(entry, 0));
        continue;
      }
      element.append(buildActionRow(entry, shortcuts, 0));
    }

    // keep the menu inside the viewport (clone sizing estimate)
    const rows = entries.filter((e) => e.kind !== "sep").length;
    const seps = entries.length - rows;
    const width = 230;
    const height = rows * 30 + seps * 9 + 10;
    const left = Math.max(8, Math.min(x, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - height - 8));
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;

    host.append(element);
    element.focus({ preventScroll: true });
    menu = element;
  }

  /* ---- document listeners ---- */

  const onContextMenu = (event: MouseEvent): void => {
    // the target is not always an Element (document-level dispatches) —
    // guard `closest` before treating the click as ours
    if (!(event.target instanceof Element)) return;
    const target = event.target;
    // clicks outside the docking canvas are not ours — but still close an
    // open menu (the browser may show its own menu)
    if (!target.closest(".dock-canvas")) {
      close();
      return;
    }
    event.preventDefault();
    const wrapper = target.closest<HTMLElement>("[data-dock-wrapper]");
    const dockId = (wrapper?.dataset.id ?? wrapper?.dataset.dockId ?? null) as DockId | null;
    const resolved = dockId ?? ctx.view().getFocusedId();
    if (resolved) ctx.view().setFocused(resolved);
    openAt(event.clientX, event.clientY, resolved);
  };

  // Any pointerdown outside the menu closes it — even inside the dock the
  // menu was opened in. CAPTURE phase + POINTERDOWN (not mousedown): dock
  // wrappers and the live canvas editors (board, color wheel, 3D viewport)
  // call stopPropagation() on mousedown and/or preventDefault() on
  // pointerdown — a prevented pointerdown SUPPRESSES the compatibility
  // mousedown entirely, so only a capture-phase pointer listener reliably
  // sees every click. Flyouts carry the same `.dock-context-menu` class, so
  // clicks inside them count as inside the menu.
  // NOTE: the event target is not always an Element — guard `closest`.
  const onPointerDown = (event: PointerEvent): void => {
    if (!menu) return;
    const target = event.target;
    const inside = target instanceof Element && target.closest(".dock-context-menu") != null;
    if (!inside) close();
  };

  // Scrolling anywhere (wheel or touch scroll) also dismisses the menu.
  const onWheel = (): void => {
    if (menu) close();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!menu) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      // one level at a time: the deepest flyout closes first
      if (openChain.length > 0) {
        closeFlyoutsFrom(openChain[openChain.length - 1].depth);
        return;
      }
      close();
    }
  };

  const onBlur = (): void => {
    if (menu) close();
  };

  // Fixed-positioned flyouts go stale on viewport changes — dismiss.
  const onResize = (): void => {
    if (menu) close();
  };

  document.addEventListener("contextmenu", onContextMenu);
  document.addEventListener("pointerdown", onPointerDown, true); // capture
  document.addEventListener("wheel", onWheel, { capture: true, passive: true });
  document.addEventListener("keydown", onKeyDown, true); // capture
  window.addEventListener("blur", onBlur);
  window.addEventListener("resize", onResize);

  return () => {
    close();
    document.removeEventListener("contextmenu", onContextMenu);
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("wheel", onWheel, { capture: true } as EventListenerOptions);
    document.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("resize", onResize);
  };
}
