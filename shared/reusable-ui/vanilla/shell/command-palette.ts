/**
 * Reusable UI (vanilla) — Command Palette
 * ========================================
 *
 * Port of docking-clone `src/components/shell/CommandPalette.tsx` (cmdk +
 * React) to pure DOM. Fully keyboard-driven: ↑/↓ move the active item
 * (wrapping), Enter executes it, Escape closes; typing filters the command
 * registry by substring over name/description/category with name-prefix
 * matches ranked first.
 *
 * Visibility is driven entirely by the ShellContext (`isPaletteOpen`), so
 * the app decides how the palette is opened (menu entry, shortcut, …).
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (presentation).
 * Spec: docs/01 §5 ("one command, multiple interfaces").
 */

import type { ShellContext } from "./context";
import type { CommandInfo } from "../contracts";
import { h } from "./dom";

/** Filter + rank: prefix matches on the name first, then plain substring. */
function filterCommands(commands: CommandInfo[], query: string): CommandInfo[] {
  const q = query.trim().toLowerCase();
  const scored: { command: CommandInfo; score: number }[] = [];
  for (const command of commands) {
    if (!q) {
      scored.push({ command, score: 1 });
      continue;
    }
    const name = command.name.toLowerCase();
    if (name.startsWith(q)) {
      scored.push({ command, score: 0 });
      continue;
    }
    const matches =
      name.includes(q) ||
      command.description.toLowerCase().includes(q) ||
      command.category.toLowerCase().includes(q);
    if (matches) scored.push({ command, score: 1 });
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      a.command.category.localeCompare(b.command.category) ||
      a.command.name.localeCompare(b.command.name),
  );
  return scored.map((s) => s.command);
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
    case "kanban":
      return "Kanban";
    case "gantt":
      return "Gantt";
    default:
      return context
        .split("-")
        .map((part) => (part.length > 0 ? part[0].toUpperCase() + part.slice(1) : part))
        .join(" ");
  }
}

/**
 * Mounts the command palette overlay into `host`. The overlay stays hidden
 * until the shell reports the palette as open. Returns a dispose function.
 */
export function mountCommandPalette(ctx: ShellContext, host: HTMLElement): () => void {
  const cleanups: Array<() => void> = [];

  /* ---- static structure ---- */

  const input = h("input", "palette-input") as HTMLInputElement;
  input.type = "text";
  input.placeholder = "Type a command…";
  input.spellcheck = false;
  input.autocomplete = "off";
  input.setAttribute("aria-label", "Search commands");

  const list = h("div", "palette-list");
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Commands");

  // context chip — reflects the focused dock's content; contextual commands
  // (Board / Track Editor) are only listed while it matches
  const contextChip = h("span", "palette-context");
  contextChip.style.display = "none";

  const palette = h("div", "palette", input, list, h("div", "palette-footer", contextChip));
  palette.setAttribute("role", "dialog");
  palette.setAttribute("aria-modal", "true");
  palette.setAttribute("aria-label", "Command palette");

  const backdrop = h("div", "palette-backdrop", palette);

  /* ---- state ---- */

  let wasOpen = false;
  let filtered: CommandInfo[] = [];
  let activeIndex = 0;

  function close(): void {
    ctx.setPaletteOpen(false);
  }

  function executeAt(index: number): void {
    const command = filtered[index];
    if (!command) return;
    ctx.executeCommand(command.id);
    ctx.setPaletteOpen(false);
  }

  function setActive(index: number, scroll = false): void {
    activeIndex = index;
    const items = list.querySelectorAll(".palette-item");
    items.forEach((el, i) => {
      const item = el as HTMLElement;
      item.classList.toggle("active", i === activeIndex);
      item.setAttribute("aria-selected", String(i === activeIndex));
    });
    if (scroll) {
      const el = items[activeIndex] as HTMLElement | undefined;
      el?.scrollIntoView({ block: "nearest" });
    }
  }

  function renderList(): void {
    list.textContent = "";
    if (filtered.length === 0) {
      list.append(h("div", "palette-empty", "No commands found."));
      return;
    }
    filtered.forEach((command, i) => {
      const main = h(
        "div",
        "palette-item-main",
        h("div", "palette-item-name", command.name),
        command.description
          ? h("div", "palette-item-desc", command.description)
          : null,
      );
      const item = h("div", "palette-item", main);
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(i === activeIndex));
      if (i === activeIndex) item.classList.add("active");
      if (command.category) item.append(h("span", "palette-cat", command.category));
      if (command.shortcut) item.append(h("kbd", "palette-item-kbd", command.shortcut));
      // mousedown (prevented) keeps focus in the input while clicking
      item.addEventListener("mousedown", (event) => {
        event.preventDefault();
        executeAt(i);
      });
      item.addEventListener("mouseenter", () => setActive(i));
      list.append(item);
    });
  }

  function refresh(): void {
    // contextual gating: commands that declare a content context are only
    // offered while the focused dock's content matches it
    const active = ctx.activeContext();
    const all = ctx.commands();
    filtered = filterCommands(
      all.filter((c) => !c.hidden && (!c.context || c.context === active)),
      input.value,
    );
    if (activeIndex >= filtered.length) activeIndex = Math.max(0, filtered.length - 1);
    renderList();
    // the context chip only appears when the active context actually has
    // contextual commands on offer
    if (active && all.some((c) => c.context === active)) {
      contextChip.textContent = `Context: ${contextLabel(active)} — its commands are available`;
      contextChip.style.display = "";
    } else {
      contextChip.style.display = "none";
    }
  }

  function open(): void {
    input.value = "";
    activeIndex = 0;
    refresh();
    backdrop.classList.add("open");
    input.focus();
  }

  function hide(): void {
    backdrop.classList.remove("open");
  }

  /* ---- input events ---- */

  input.addEventListener("input", () => {
    activeIndex = 0;
    refresh();
  });

  // Palette key handling is self-contained: handled keys never reach the
  // global shortcut handler (which additionally skips INPUT targets).
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      if (filtered.length > 0) setActive((activeIndex + 1) % filtered.length, true);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (filtered.length > 0) {
        setActive((activeIndex - 1 + filtered.length) % filtered.length, true);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      executeAt(activeIndex);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });

  /* ---- backdrop click closes ---- */

  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) close();
  });

  /* ---- shell state ---- */

  const unsubscribe = ctx.onStateChange(() => {
    const openNow = ctx.isPaletteOpen();
    if (openNow && !wasOpen) open();
    else if (!openNow && wasOpen) hide();
    else if (openNow) refresh(); // commands may have changed while open
    wasOpen = openNow;
  });
  cleanups.push(unsubscribe);

  // initial state (mount while already open)
  wasOpen = ctx.isPaletteOpen();
  if (wasOpen) open();

  host.append(backdrop);

  return () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    backdrop.remove();
  };
}
