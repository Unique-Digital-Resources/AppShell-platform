/**
 * Reusable UI (vanilla) — App Shell composition
 * ==============================================
 *
 * Port of the docking-clone application page (`src/app/page.tsx`): the full
 * application view composed out of the shell components and the docking
 * workspace.
 *
 *   ┌─────────────────────────────────────────┐
 *   │ MenuBar (File / Edit / View / Help)     │
 *   ├─────────────────────────────────────────┤
 *   │                                         │
 *   │            DockingRoot                  │
 *   │   (recursive tree + overlays + dev      │
 *   │    panel, mounted into <main>)          │
 *   │                                         │
 *   ├─────────────────────────────────────────┤
 *   │ Status footer (runtime / history / …)   │
 *   └─────────────────────────────────────────┘
 *
 * Overlays (command palette, settings panel, context menu) live inside the
 * same root and manage their own visibility. Applying the theme to the
 * document is the composition's job, not the shell's — this module only
 * mounts UI. Styling is self-contained: both stylesheets are imported here
 * (the bundler dedupes docking.css if the target also imports it).
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (composition).
 * Spec: docs/02-formal-architecture-specification.md §8.1; docs/01 §5.
 */

import "../styles/docking.css";
import "../styles/shell.css";

import type { ShellContext } from "./context";
import { installKeyboardShortcuts } from "./keyboard-shortcuts";
import { mountMenuBar } from "./menu-bar";
import { mountCommandPalette } from "./command-palette";
import { mountSettingsPanel } from "./settings-panel";
import { mountContextMenu } from "./context-menu";
import { mountFooter } from "./footer";
import { installOverlayScrollbars } from "./overlay-scrollbars";
import { mountDockingRoot, type DockingRootOptions } from "../docking/docking-root";

/** Shell mount options — forwarded to the docking workspace. */
export interface AppShellOptions {
  /** Docking-surface props (general dock minimums, settings writes, …). */
  docking?: DockingRootOptions;
}

/**
 * Mounts the complete application shell into `host` and returns a dispose
 * function that unmounts every part, removes all listeners and clears the
 * host again.
 */
export function mountAppShell(ctx: ShellContext, host: HTMLElement, options?: AppShellOptions): () => void {
  const disposers: Array<() => void> = [];

  const root = document.createElement("div");
  root.className = "app-shell";

  // 1. global keyboard shortcuts (window-level)
  disposers.push(installKeyboardShortcuts(ctx));

  // 2. menu bar (header slot)
  const header = document.createElement("header");
  disposers.push(mountMenuBar(ctx, header));
  root.append(header);

  // 3. docking workspace (main slot) — the dev panel's settings writes are
  //    routed through the shell's settings writer; the docking options carry
  //    the general dock minimums (minDockWidth / minDockHeight).
  const main = document.createElement("main");
  disposers.push(
    mountDockingRoot(ctx.view(), main, {
      setSetting: (key: string, value: string | number | boolean) => {
        ctx.settingsWriter().set(key, value);
      },
      ...options?.docking,
    }),
  );
  root.append(main);

  // 4. status footer
  disposers.push(mountFooter(ctx, root));

  // 5. overlays (they manage their own visibility)
  disposers.push(mountCommandPalette(ctx, root));
  disposers.push(mountSettingsPanel(ctx, root));
  disposers.push(mountContextMenu(ctx, root));

  host.append(root);

  // 6. auto-hide overlay scrollbars — installed AFTER the root is attached
  //    so the initial scroller scan sees the rendered docking tree. Covers
  //    every scrollable surface under the shell: docks + their content,
  //    dev panel, settings panel, palette, track editor panes.
  disposers.push(installOverlayScrollbars(root));

  return () => {
    for (const dispose of disposers.splice(0)) dispose();
    root.remove();
    host.replaceChildren();
  };
}
