/**
 * Reusable UI (vanilla) — Menu Bar
 * ==================================
 *
 * Port of docking-clone `src/components/shell/MenuBar.tsx` to pure DOM:
 * a top bar with a brand mark, fixed File/Edit/View/Help menus (each entry
 * executes a registered command through the ShellContext — "one command,
 * multiple interfaces") and a "← Website" back button.
 *
 * Menu behavior ported 1:1: click toggles a dropdown, hovering another
 * trigger while a menu is open switches menus, click-outside and Escape
 * close, and undo/redo disabled states track the engine read model.
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (presentation).
 * Spec: docs/02-formal-architecture-specification.md §8.1; docs/01 §5.
 */

import type { ShellContext } from "./context";
import type { CommandInfo } from "../contracts";
import { h, parseSvg } from "./dom";

/** Brand mark: 2×2 rounded-squares grid in the theme accents. */
const BRAND_LOGO =
  `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">` +
  `<rect x="2" y="2" width="9.2" height="9.2" rx="2.4" fill="var(--dock-ci)"/>` +
  `<rect x="12.8" y="2" width="9.2" height="9.2" rx="2.4" fill="var(--dock-ct)"/>` +
  `<rect x="2" y="12.8" width="9.2" height="9.2" rx="2.4" fill="var(--dock-ce)"/>` +
  `<rect x="12.8" y="12.8" width="9.2" height="9.2" rx="2.4" fill="var(--dock-fg-muted)"/>` +
  `</svg>`;

interface MenuAction {
  kind: "action";
  label: string;
  /** Registered command id (used for the kbd chip lookup + execution). */
  commandId?: string;
  /** Command input payload (e.g. add-panel needs label/contentType). */
  data?: unknown;
  /** Fallback kbd hint when the registry carries no shortcut for the id. */
  shortcutHint?: string;
  /** Optional muted sub-label (command description). */
  description?: string;
  /** Evaluated at render time from the engine read model. */
  disabled?: (ctx: ShellContext) => boolean;
  /** Custom action (only "Back to Website" — navigation, not a command). */
  run?: (ctx: ShellContext) => void;
  danger?: boolean;
}

type MenuEntry = MenuAction | { kind: "sep" };

interface MenuDef {
  label: string;
  entries: MenuEntry[];
}

/** Fixed menu structure — execution always goes through the command pipeline. */
const MENUS: MenuDef[] = [
  {
    label: "File",
    entries: [
      {
        kind: "action",
        label: "Add Panel…",
        commandId: "docking.add-panel",
        data: { label: "Panel", contentType: "panel" },
        description: "Add a new panel to the layout",
      },
      { kind: "sep" },
      { kind: "action", label: "Reset Layout", commandId: "app.reset-layout" },
    ],
  },
  {
    label: "Edit",
    entries: [
      {
        kind: "action",
        label: "Undo",
        commandId: "app.undo",
        shortcutHint: "Ctrl+Z",
        disabled: (ctx) => !ctx.engineInfo().canUndo,
      },
      {
        kind: "action",
        label: "Redo",
        commandId: "app.redo",
        shortcutHint: "Ctrl+Shift+Z",
        disabled: (ctx) => !ctx.engineInfo().canRedo,
      },
      { kind: "sep" },
      {
        kind: "action",
        label: "Settings…",
        commandId: "app.settings.open",
        shortcutHint: "Ctrl+,",
      },
    ],
  },
  {
    label: "View",
    entries: [
      { kind: "action", label: "Toggle Dev Panel", commandId: "app.toggle-dev-panel" },
      { kind: "action", label: "Toggle Theme", commandId: "app.toggle-theme" },
      { kind: "sep" },
      {
        kind: "action",
        label: "Command Palette…",
        commandId: "app.command-palette.open",
        shortcutHint: "Ctrl+K",
      },
    ],
  },
  {
    label: "Help",
    entries: [
      {
        kind: "action",
        label: "Back to Website",
        description: "Return to the website home page",
        run: (shell) => shell.navigateToWebsite(),
      },
    ],
  },
];

/** Command lookup by id (for shortcut chips). */
function commandIndex(ctx: ShellContext): Map<string, CommandInfo> {
  const map = new Map<string, CommandInfo>();
  for (const command of ctx.commands()) map.set(command.id, command);
  return map;
}

/**
 * Mounts the top menu bar into `host`. Returns a dispose function that
 * removes every listener and the bar itself.
 */
export function mountMenuBar(ctx: ShellContext, host: HTMLElement): () => void {
  const cleanups: Array<() => void> = [];

  const bar = h("div", "app-menubar");

  /* ---- brand ---- */
  bar.append(
    h(
      "span",
      "menubar-brand",
      parseSvg(BRAND_LOGO),
      h("span", "menubar-word", "AppShell"),
    ),
  );

  /* ---- menus (fixed set + the optional multi-application switcher) ---- */
  const menus: MenuDef[] = [...MENUS];
  {
    const switcher = ctx.appSwitcher?.() ?? null;
    if (switcher && switcher.apps.length > 0) {
      menus.push({
        label: "Application",
        entries: switcher.apps.map((app) => ({
          kind: "action" as const,
          label: app.label,
          description: app.id === switcher.currentId ? "running" : undefined,
          disabled: () => (ctx.appSwitcher?.() ?? null)?.currentId === app.id,
          run: () => {
            ctx.appSwitcher?.()?.switchTo(app.id);
          },
        })),
      });
    }
  }

  /* ---- state ---- */
  let openMenu: string | null = null;
  const dropdowns = new Map<string, HTMLElement>();
  const triggers = new Map<string, HTMLButtonElement>();

  function closeMenu(): void {
    if (!openMenu) return;
    const dropdown = dropdowns.get(openMenu);
    if (dropdown) dropdown.remove();
    triggers.get(openMenu)?.classList.remove("open");
    triggers.get(openMenu)?.setAttribute("aria-expanded", "false");
    openMenu = null;
  }

  function openMenuAt(label: string): void {
    if (openMenu === label) return;
    closeMenu();
    openMenu = label;
    const dropdown = dropdowns.get(label);
    const trigger = triggers.get(label);
    if (dropdown && trigger) {
      renderDropdown(dropdown);
      trigger.parentElement!.append(dropdown);
      trigger.classList.add("open");
      trigger.setAttribute("aria-expanded", "true");
    }
  }

  /** (Re)builds the dropdown rows from the current read model. */
  function renderDropdown(dropdown: HTMLElement): void {
    dropdown.textContent = "";
    const def = menus.find((m) => m.label === openMenu);
    if (!def) return;
    const commands = commandIndex(ctx);
    for (const entry of def.entries) {
      if (entry.kind === "sep") {
        dropdown.append(h("div", "menu-sep"));
        continue;
      }
      const disabled = entry.disabled ? entry.disabled(ctx) : false;
      const row = h("button", "menu-row" + (entry.danger ? " menu-row-danger" : ""));
      row.type = "button";
      row.setAttribute("role", "menuitem");
      if (disabled) row.disabled = true;
      row.append(h("span", "menu-label", entry.label));
      if (entry.description) {
        row.querySelector(".menu-label")!.append(h("span", "menu-sub", entry.description));
      }
      const shortcut =
        (entry.commandId && commands.get(entry.commandId)?.shortcut) || entry.shortcutHint;
      if (shortcut) row.append(h("kbd", "menu-kbd", shortcut));
      row.addEventListener("click", () => {
        if (disabled) return;
        closeMenu();
        if (entry.run) entry.run(ctx);
        else if (entry.commandId) ctx.executeCommand(entry.commandId, entry.data);
      });
      dropdown.append(row);
    }
  }

  /* ---- menus ---- */
  for (const def of menus) {
    const trigger = h(
      "button",
      "menubar-item",
      def.label,
      h("span", "menubar-caret", "▾"),
    ) as HTMLButtonElement;
    trigger.type = "button";
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-expanded", "false");
    trigger.addEventListener("click", () => {
      if (openMenu === def.label) closeMenu();
      else openMenuAt(def.label);
    });
    // hover-open when another menu is already open (clone behavior)
    trigger.addEventListener("mouseenter", () => {
      if (openMenu && openMenu !== def.label) openMenuAt(def.label);
    });

    const dropdown = h("div", "menubar-dropdown");
    dropdown.setAttribute("role", "menu");
    dropdowns.set(def.label, dropdown);
    triggers.set(def.label, trigger);

    bar.append(h("div", "menubar-menu", trigger));
  }

  /* ---- back-to-website button (right side) ---- */
  const back = h("button", "menubar-back", "← Website") as HTMLButtonElement;
  back.type = "button";
  back.title = "Back to the website home page";
  back.addEventListener("click", () => ctx.navigateToWebsite());
  bar.append(back);

  /* ---- global listeners ---- */

  // click-outside closes the open dropdown. CAPTURE phase: dock wrappers
  // stopPropagation() on mousedown — a bubble-phase document listener would
  // never hear clicks inside the docking workspace (same reasoning as the
  // context menu's outside-close).
  const onDocumentMouseDown = (event: MouseEvent): void => {
    if (openMenu && !bar.contains(event.target as Node)) closeMenu();
  };
  document.addEventListener("mousedown", onDocumentMouseDown, true); // capture
  cleanups.push(() => document.removeEventListener("mousedown", onDocumentMouseDown, true));

  // Escape closes the open dropdown
  const onKeyDown = (event: KeyboardEvent): void => {
    if (openMenu && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    }
  };
  document.addEventListener("keydown", onKeyDown);
  cleanups.push(() => document.removeEventListener("keydown", onKeyDown));

  // engine state changed → refresh the open dropdown (undo/redo disabled)
  const unsubscribe = ctx.onStateChange(() => {
    if (openMenu) {
      const dropdown = dropdowns.get(openMenu);
      if (dropdown) renderDropdown(dropdown);
    }
  });
  cleanups.push(unsubscribe);

  host.append(bar);

  return () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    closeMenu();
    bar.remove();
  };
}
