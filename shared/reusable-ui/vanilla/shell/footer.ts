/**
 * Reusable UI (vanilla) — Status Footer
 * ======================================
 *
 * Port of the docking-clone page footer: a slim status bar at the bottom of
 * the application view showing the engine runtime state (accent dot),
 * history position (+ unsaved marker), and registry counts. Updates come
 * from the ShellContext engine read model via `onStateChange`.
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (presentation).
 */

import type { ShellContext } from "./context";
import { h } from "./dom";
import { mountNotificationCenter } from "./notifications";

/**
 * Mounts the `.app-statusbar` footer into `host` and keeps its contents in
 * sync with the engine read model. When the context carries a notification
 * feed, the status bar's start cluster hosts the notification center (the
 * bell + its popover). Returns a dispose function.
 */
export function mountFooter(ctx: ShellContext, host: HTMLElement): () => void {
  const runtime = h("span", "status-runtime");
  const history = h("span");
  const unsaved = h("span", "status-unsaved", "• unsaved");
  unsaved.hidden = true;
  const commands = h("span");
  const shortcuts = h("span");
  const themes = h("span");

  const statusStart = h(
    "span",
    "status-state",
    h("span", "status-dot", "●"),
    " ",
    runtime,
  );

  const footer = h(
    "footer",
    "app-statusbar",
    statusStart,
    h("span", "status-history", history, unsaved),
    commands,
    shortcuts,
    themes,
    h(
      "span",
      "statusbar-meta",
      "App Engine · Domain Foundation · Domain Engine · Vanilla UI",
    ),
  );

  // the notification center (bell + popover) rides the status bar's start
  // cluster — absent feed hides it entirely
  let disposeBell: (() => void) | null = null;
  const feed = ctx.notifications?.() ?? null;
  if (feed) {
    disposeBell = mountNotificationCenter(feed, statusStart);
  }

  function update(): void {
    const info = ctx.engineInfo();
    runtime.textContent = info.runtimeState;
    history.textContent = `history ${info.historyPosition}/${info.historyCount} `;
    unsaved.hidden = !info.isDirty;
    commands.textContent = `commands ${info.commandCount}`;
    shortcuts.textContent = `shortcuts ${info.shortcutCount}`;
    themes.textContent = `themes ${info.themeCount}`;
  }

  update();
  const unsubscribe = ctx.onStateChange(update);

  host.append(footer);

  return () => {
    unsubscribe();
    disposeBell?.();
    disposeBell = null;
    footer.remove();
  };
}
