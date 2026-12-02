/**
 * Reusable UI (vanilla) — Keyboard Shortcuts
 * ===========================================
 *
 * Port of docking-clone `src/components/shell/KeyboardShortcuts.tsx` 1:1:
 * a single window keydown listener that matches the event against the
 * shortcut bindings exposed by the ShellContext (backed by the app engine's
 * shortcut registry) and executes the bound command. Bindings are re-read
 * on every keydown so live rebindings take effect immediately.
 *
 * Dock-targeting commands receive the currently focused dock id as input.
 *
 * Contextual commands (a `context` on their definition, e.g. board or
 * track-editor commands) only fire while the focused dock's content matches
 * that context — the same gating the command palette and context menu apply.
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (input service).
 * Spec: docs/02-formal-architecture-specification.md §8.5.
 */

import { eventMatchesChord } from "@shared/app-engine";

import type { ShellContext } from "./context";

/** Commands that operate on the focused dock. */
const DOCK_TARGET_COMMANDS = [
  "docking.close",
  "docking.collapse",
  "docking.expand",
  "docking.toggle-collapse",
];

/**
 * Installs the global keyboard-shortcut handler on `window`.
 * Returns a dispose function that removes the listener.
 */
export function installKeyboardShortcuts(ctx: ShellContext): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    // don't intercept while typing in an input/textarea/contenteditable …
    const target = event.target as HTMLElement | null;
    const typing =
      target !== null &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable);
    // … except Ctrl/Cmd+K, which may still open the palette
    if (typing && !(event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey))) {
      return;
    }

    // contextual gating: commands that declare a content context (e.g.
    // "board", "track-editor") only run while the focused dock matches it
    const active = ctx.activeContext();

    for (const binding of ctx.shortcutBindings()) {
      if (eventMatchesChord(event, binding.chord)) {
        const required = ctx.commandContext(binding.commandId);
        if (required && required !== active) continue; // not in context — skip
        event.preventDefault();
        const needsTarget = DOCK_TARGET_COMMANDS.includes(binding.commandId);
        const data = needsTarget ? { dockId: ctx.view().getFocusedId() } : undefined;
        ctx.executeCommand(binding.commandId, data);
        return;
      }
    }
  };

  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
}
