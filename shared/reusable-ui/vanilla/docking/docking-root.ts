/**
 * Reusable UI (vanilla) — Docking surface root
 * ==============================================
 *
 * Port of multi-mode-ui-docking-system's `DockingRoot.tsx`: mounts the
 * `.dock-canvas` (rendered tree + connection-dots layer + mode badge + toast
 * + dev panel) into a host element and wires the view-context subscriptions:
 *
 *   - onLayoutChange  → full tree re-render via `renderDockNode` (the tree is
 *     rebuilt wholesale; interaction state lives in per-render closures).
 *   - onUiStateChange → imperative updates ONLY (drop overlays, mode badge,
 *     toast, focus/selection classes). CRITICAL: re-rendering the layout tree
 *     when drag state changes would cancel the HTML5 drag — the React version
 *     isolated these subscriptions into leaf components for exactly that
 *     reason; here they never touch the tree at all.
 *   - onSettingsChange → re-render (embed padding, connection dots, …) and
 *     re-sync the dev panel visibility.
 *
 * Drag-mode tracking (live modifier keys → drag mode) and the global
 * dragover/drop handlers are installed once per mount — ports of the
 * `useDragMode` / `useGlobalDragHandlers` hooks.
 *
 * Architecture position: shared/reusable-ui/vanilla/docking (reusable
 * presentation, framework-free). Ported from the React components in
 * multi-mode-ui-docking-system (DOM output 1:1).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import type { DockingViewContext } from "./context";
import { applyStyles, el, trackPointerDrag } from "./dom";
import { MODE_ICONS } from "./icons";
import { installDragModeTracking, installGlobalDragHandlers, installDragCancellation } from "./drag-mode";
import { createOverlayLayerController } from "./drop-overlay";
import { installDragAutoScroll, syncScrollNavs, syncClipCrossFill, installCrossFillSync } from "./scroll-nav";
import { createConnectionDots } from "./splitter";
import { applyFlexGrowPatch, dockTreeSignature, renderDockNode } from "./dock-node-view";
import { resolveSizingPolicy, type DockSizingPolicy } from "./sizing";
import { mountDockTreeEditor, type DockTreeAddPreset } from "./dock-tree-editor";

/** Dev-panel settings writes are routed through the host application. */
export interface DockingRootOptions {
  setSetting?: (key: string, value: string | number | boolean) => void;
  /** GENERAL minimum width (px) for all docks. Overrides the
   *  `ui.min_panel_width` setting when provided; individual docks can still
   *  override it with their own `minW` (0 = inherit this general minimum). */
  minDockWidth?: number;
  /** GENERAL minimum height (px) for all docks. Overrides the
   *  `ui.min_panel_height` setting when provided. */
  minDockHeight?: number;
  /** The FLOATING dev panel (the dock-tree editor): buttons for its
   *  "add panel" grid, supplied by the host application (its live content
   *  types). Omitted → the grid is hidden. */
  devPanel?: { addPanelPresets?: readonly DockTreeAddPreset[] };
}

/**
 * Mounts the docking surface into `host` and returns a dispose function that
 * unsubscribes everything, disposes the connection-dots layer and clears the
 * host again.
 */
export function mountDockingRoot(
  ctx: DockingViewContext,
  host: HTMLElement,
  options?: DockingRootOptions,
): () => void {
  const canvas = el("div", { class: "dock-canvas" });

  // sizing policy — the GENERAL minimum sizes for all docks (explicit mount
  // props win over the ui.min_panel_* settings). Re-resolved on every tree
  // render so live settings changes take effect; per-dock minimums live on
  // the nodes themselves (minW/minH, 0 = inherit this general minimum).
  const sizingOptions = options ?? {};
  const policy = (): DockSizingPolicy => resolveSizingPolicy(ctx, sizingOptions);

  // 1. rendered tree — a display:contents wrapper so the root dock container
  //    participates directly in the canvas flex layout (React rendered it as
  //    a direct child of .dock-canvas); rebuilt wholesale per layout change.
  const treeContainer = el("div");
  applyStyles(treeContainer, { display: "contents" });

  // 2. connection-dots layer (fixed overlay; manages its own subscriptions)
  const dots = createConnectionDots(ctx, policy());

  // 2b. the DROP OVERLAY LAYER — ONE layer over the whole canvas holding
  //     every drag overlay as z-ordered solid panels (parents LOW, lowest
  //     children HIGHEST; own tree-derived layout, tabs bars ignored)
  const overlayLayer = createOverlayLayerController(ctx, canvas);

  // 3. mode badge + toast (fixed overlays; class/content updates only)
  const modeBadge = el("div", { class: "mode-badge" });
  const toastEl = el("div", { class: "toast" });

  // 4. dev panel (the FLOATING dock-tree editor — outside the docking tree
  //    by design: it edits the tree, so it must never be a node in it)
  const devPanel = createDevPanel(ctx, options ?? {});

  canvas.append(treeContainer, dots.element, modeBadge, toastEl, devPanel.element);
  host.appendChild(canvas);

  let lastToastId: number | null = null;

  /**
   * Imperative UI-state sync (drag, focus, selection, toast) — never
   * re-renders the tree (that would cancel an in-flight HTML5 drag).
   */
  const updateUiState = (): void => {
    // (0) drag-active class — hides the scroll navigators while a dock drag
    //     runs (their buttons would swallow drag events at the container
    //     edges, exactly where the parent-edge drop strips live)
    canvas.classList.toggle("drag-active", ctx.getDrag().active);

    // (a) the drop overlay LAYER — mounted/positioned while a dock drag
    //     runs (its own tree-derived layout: parent solid panels in the low
    //     z-order layers, the lowest children's box grids in the highest),
    //     removed when the drag ends
    overlayLayer.sync();

    // (b) mode badge — visible while dragging (when ui.drag_hints is on)
    const drag = ctx.getDrag();
    if (drag.active && ctx.getSettings().getBool("ui.drag_hints", true)) {
      modeBadge.className = `mode-badge mode-${drag.mode} show`;
      modeBadge.textContent = `${MODE_ICONS[drag.mode]} ${drag.mode}`;
    } else {
      modeBadge.className = "mode-badge";
    }

    // (c) toast — rebuild the label span only when a new toast id arrives
    const toast = ctx.getToast();
    if (toast) {
      if (toast.id !== lastToastId) {
        lastToastId = toast.id;
        toastEl.replaceChildren(el("span", { class: `hl mode-${toast.mode}` }, [toast.label]));
      }
      toastEl.classList.add("show");
    } else {
      toastEl.classList.remove("show");
    }

    // (d) focus + multi-selection highlight classes on every dock wrapper
    //     (single pass — remove-then-add collapsed into class toggles)
    const focusedId = ctx.getFocusedId();
    const selectedIds = ctx.getSelectedIds();
    canvas.querySelectorAll<HTMLElement>("[data-dock-wrapper]").forEach((wrapper) => {
      const id = wrapper.dataset["id"];
      wrapper.classList.toggle("dock-active", id != null && focusedId != null && id === focusedId);
      wrapper.classList.toggle("dock-selected", id != null && selectedIds.has(id));
    });
  };

  /** Signature of the last FULLY rendered tree (null before the first
   *  render) — the sizing fast path's change detector. */
  let lastTreeSig: string | null = null;

  /** Capture every scroll clip's scroll offset, keyed by its owning dock
   *  wrapper's id — the tree rebuild replaces the clip elements wholesale,
   *  which would otherwise reset every scrolled container to its top (a
   *  drop into the BOTTOM of a tall col visibly "jumping" back up). */
  const captureClipScrolls = (): Map<string, { top: number; left: number }> => {
    const out = new Map<string, { top: number; left: number }>();
    canvas.querySelectorAll<HTMLElement>(".lc-scroll-clip").forEach((clip) => {
      if (clip.scrollTop === 0 && clip.scrollLeft === 0) return;
      const owner = clip.closest<HTMLElement>("[data-dock-wrapper]");
      const key = owner?.dataset["id"];
      if (key != null) out.set(key, { top: clip.scrollTop, left: clip.scrollLeft });
    });
    return out;
  };

  /** Re-apply captured scroll offsets onto the freshly built clips (clamped
   *  by the browser to the new scroll extent). */
  const restoreClipScrolls = (saved: Map<string, { top: number; left: number }>): void => {
    if (saved.size === 0) return;
    canvas.querySelectorAll<HTMLElement>(".lc-scroll-clip").forEach((clip) => {
      const owner = clip.closest<HTMLElement>("[data-dock-wrapper]");
      const key = owner?.dataset["id"];
      const off = key != null ? saved.get(key) : undefined;
      if (off) {
        clip.scrollTop = off.top;
        clip.scrollLeft = off.left;
      }
    });
  };

  /** Full tree rebuild (layout change / settings change). Panel content
   *  components mounted by the previous render are disposed first.
   *
   *  SIZING FAST PATH: when the new tree's STRUCTURAL SIGNATURE is unchanged
   *  (only flexGrow moved — a splitter / connection-dot release), the live
   *  DOM already carries the new sizes (the gesture applied them inline) —
   *  rebuilding would unmount + remount every panel content (the 3D
   *  viewport, the color wheel: a one-frame flicker). Instead only the
   *  inline flexGrow values are patched in place. `force` bypasses the
   *  check (settings changes re-render for embed padding / min sizes). */
  const renderTree = (force = false): void => {
    const sig = dockTreeSignature(ctx.getLayout());
    if (!force && sig === lastTreeSig) {
      applyFlexGrowPatch(canvas, ctx.getLayout());
      requestAnimationFrame(() => dots.recompute());
      return;
    }
    lastTreeSig = sig;
    const savedScrolls = captureClipScrolls();
    for (const dispose of contentDisposers.splice(0)) dispose();
    treeContainer.replaceChildren(
      renderDockNode(ctx, ctx.getLayout(), true, undefined, contentDisposers, policy()),
    );
    restoreClipScrolls(savedScrolls);
    // A layout change MID-DRAG (a drop re-parenting the dragged dock) must
    // keep the dropped dock in view: restore the old scroll offsets first,
    // then bring the source wrapper into view inside every clip that needs
    // it (the newly landed child at the bottom of a tall col, the far end
    // of a wide row, …).
    const drag = ctx.getDrag();
    if (drag.active && drag.srcId != null) {
      const srcEl = canvas.querySelector<HTMLElement>(
        `[data-dock-wrapper="true"][data-id="${drag.srcId}"]`,
      );
      if (srcEl) {
        // immediate (restore pass) + settled (fonts/content can still shift
        // the layout by a few px once panel content mounts)
        srcEl.scrollIntoView({ block: "nearest", inline: "nearest" });
        requestAnimationFrame(() => srcEl.scrollIntoView({ block: "nearest", inline: "nearest" }));
      }
    }
    // recompute the junction dots + sync the scroll navigators + the
    // cross-axis fills once the new layout has settled (fresh navigators
    // need their initial pass)
    requestAnimationFrame(() => {
      dots.recompute();
      syncScrollNavs(canvas);
      syncClipCrossFill(canvas);
    });
    // a re-render while a drag is active must immediately re-lay-out the
    // overlay layer for the freshly changed tree (a drop re-parents the
    // dragged dock mid-drag, before dragend tears the layer down)
    if (ctx.getDrag().active) overlayLayer.sync();
  };

  const unsubLayout = ctx.onLayoutChange(() => renderTree());
  const unsubUiState = ctx.onUiStateChange(updateUiState);
  const unsubSettings = ctx.onSettingsChange(() => {
    // FORCED rebuild — settings feed the render itself (embed padding,
    // general minimum sizes, component options), which the structural
    // signature cannot see
    renderTree(true);
    devPanel.sync();
  });

  // drag-mode tracking + global drop handling (ports of the React hooks)
  const untrackDragMode = installDragModeTracking(ctx);
  const unglobalDrag = installGlobalDragHandlers(ctx);
  // drag CANCELLATION — Esc / right-click abort an in-flight reposition
  // (resets the drag state + overlays; the released drag becomes a no-op)
  const uncancelDrag = installDragCancellation(ctx);
  // drag AUTO-SCROLL — scrolling the scroll clips toward the pointer while
  // a dock drag hovers near their edges (the arrow navigators hide during
  // drags; without this the far ends of overflowing containers are
  // unreachable mid-drag). The overlay LAYER is scroll-immune by design —
  // its geometry derives from the TREE (flexGrow shares, level margins),
  // not from the scrolled DOM — and it re-lays-out on window resize
  // (drop-overlay.ts owns that listener while a drag runs). The fixed-
  // position CONNECTION DOTS own their scroll/resize/dock:layout-move
  // listeners (splitter.ts).
  const unautoScroll = installDragAutoScroll(ctx);
  // CROSS-AXIS FILL — keeps every scroll clip's children stretched to the
  // clip's full content extent on the cross axis ("all expand together":
  // a root row whose tabs-group child is taller than the viewport must
  // expand BOTH children, not just the overflowing one)
  const uncrossFill = installCrossFillSync(ctx, canvas);

  // dispose functions of panel content components mounted by the current
  // tree render (drained on every re-render and on unmount)
  const contentDisposers: Array<() => void> = [];

  renderTree();
  updateUiState();

  return () => {
    unsubLayout();
    unsubUiState();
    unsubSettings();
    untrackDragMode();
    unglobalDrag();
    uncancelDrag();
    unautoScroll();
    uncrossFill();
    overlayLayer.dispose();
    dots.dispose();
    devPanel.dispose();
    for (const dispose of contentDisposers.splice(0)) dispose();
    host.replaceChildren();
  };
}

// --------------------------------------------------------------------------
// Dev panel — the FLOATING dock-tree editor window
// --------------------------------------------------------------------------

interface DevPanelHandle {
  /** The `.dev-panel` element (append to the canvas). */
  element: HTMLElement;
  /** Re-apply the ui.show_dev_panel setting to the element's visibility. */
  sync(): void;
  /** Remove the layout subscription + the tree editor. */
  dispose(): void;
}

/** Default/min window geometry (px). */
const DEV_PANEL_DEFAULT_W = 340;
const DEV_PANEL_DEFAULT_H = 430;
const DEV_PANEL_MIN_W = 260;
const DEV_PANEL_MIN_H = 240;

/**
 * Dev panel — a FLOATING, DRAGGABLE, RESIZABLE window that hosts the
 * interactive DOCK TREE EDITOR (drag rows to reorder/reparent, parent-type
 * editing, rename, import/export, add-panel presets). It lives OUTSIDE the
 * docking tree: the tree editor edits the layout, so it must never be a
 * dock inside it. Visibility rides the `ui.show_dev_panel` setting (the ✕
 * button, the settings row and `app.toggle-dev-panel` all write it);
 * position/size are visual-only window state (clamped to the viewport).
 */
function createDevPanel(ctx: DockingViewContext, options: DockingRootOptions): DevPanelHandle {
  const panel = el("div", { class: "dev-panel", role: "dialog", "aria-label": "Docking tree editor" });
  applyStyles(panel, { width: `${DEV_PANEL_DEFAULT_W}px`, height: `${DEV_PANEL_DEFAULT_H}px` });
  const header = el("div", { class: "dev-panel-header" });
  const body = el("div", { class: "dev-panel-body" });

  // ---- header: grip mark, title, #nextId, collapse/expand, ✕ hide ----
  const gripMark = el("span", { class: "dev-panel-grip", "aria-hidden": "true" }, ["⠿"]);
  const title = el("span", { class: "dev-panel-title" }, ["Docking Tree"]);
  const idSpan = el("span", { class: "dev-panel-id" }, ["#0"]);
  const hideBtn = el("button", {
    class: "cmd-btn dev-panel-hide",
    type: "button",
    title: "Hide the dev panel (ui.show_dev_panel)",
    "aria-label": "Hide dev panel",
  }, ["✕"]);
  hideBtn.addEventListener("click", () => {
    if (options.setSetting) {
      // routed through the host application (publishes settings-changed →
      // the visibility re-sync below applies it)
      options.setSetting("ui.show_dev_panel", false);
    } else {
      panel.style.display = "none"; // no settings writer — hide locally
    }
  });
  header.append(gripMark, title, idSpan, hideBtn);
  panel.append(header, body);

  // ---- the interactive dock-tree editor (fills the window body) ----
  const disposeEditor = mountDockTreeEditor(ctx, body, {
    compactHead: true,
    addPanelPresets: options.devPanel?.addPanelPresets,
  });

  // ---- window dragging by the header (ignore clicks on buttons) ----
  // POINTER events (not mouse): the handler preventDefaults the pointerdown
  // to stop text selection, which per spec SUPPRESSES the compatibility
  // mouse events — a mouse-based drag session would never see a move.
  header.addEventListener("pointerdown", (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest("button, input, .dte-io")) return;
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const rect = panel.getBoundingClientRect();
    const ox = rect.left;
    const oy = rect.top;
    trackPointerDrag({
      move: (ev) => {
        const maxX = window.innerWidth - 80;
        const maxY = window.innerHeight - 40;
        panel.style.left = `${Math.max(-rect.width + 80, Math.min(maxX, ox + ev.clientX - startX))}px`;
        panel.style.top = `${Math.max(0, Math.min(maxY, oy + ev.clientY - startY))}px`;
        panel.style.right = "auto";
        panel.style.bottom = "auto";
      },
      end: () => {
        // position is visual-only (fixed panel) — nothing to sync
      },
    });
  });

  // ---- window RESIZING: bottom-right corner handle + south/east edges ----
  const makeResize = (cls: string, mode: "se" | "e" | "s"): HTMLElement => {
    const handle = el("div", {
      class: cls,
      role: "separator",
      "aria-orientation": mode === "e" ? "vertical" : "horizontal",
      "aria-label": "Resize dev panel",
    });
    handle.addEventListener("pointerdown", (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = panel.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const startW = rect.width;
      const startH = rect.height;
      // POINTER events — the preventDefault above suppresses mouse events
      trackPointerDrag({
        move: (ev) => {
          if (mode === "se" || mode === "e") {
            panel.style.width = `${Math.max(DEV_PANEL_MIN_W, Math.min(window.innerWidth - rect.left - 4, startW + ev.clientX - startX))}px`;
          }
          if (mode === "se" || mode === "s") {
            panel.style.height = `${Math.max(DEV_PANEL_MIN_H, Math.min(window.innerHeight - rect.top - 4, startH + ev.clientY - startY))}px`;
          }
        },
        end: () => {
          // size is visual-only — nothing to sync
        },
      });
    });
    return handle;
  };
  panel.append(
    makeResize("dev-panel-resize dev-panel-resize-e", "e"),
    makeResize("dev-panel-resize dev-panel-resize-s", "s"),
    makeResize("dev-panel-resize dev-panel-resize-se", "se"),
  );

  // ---- keep the #nextId badge in sync with layout changes ----
  const refresh = (): void => {
    idSpan.textContent = `#${ctx.getNextId()}`;
  };
  const unsub = ctx.onLayoutChange(refresh);
  refresh();

  const sync = (): void => {
    panel.style.display = ctx.getSettings().getBool("ui.show_dev_panel", true) ? "" : "none";
  };
  sync();

  return {
    element: panel,
    sync,
    dispose: () => {
      unsub();
      disposeEditor();
    },
  };
}
