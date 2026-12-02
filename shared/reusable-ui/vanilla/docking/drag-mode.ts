/**
 * Reusable UI (vanilla) — Drag mode plumbing
 * ============================================
 *
 * Module-level replacements for the React hooks in
 * multi-mode-ui-docking-system's `use-drag-mode.ts`:
 *
 *   - `modeFromMods`            — modifier keys → DragMode (clamped by caps)
 *   - `initiateDrag`            — dragstart handler (useDragSource port)
 *   - `endDrag`                 — dragend handler (useDragEnd port)
 *   - `installDragModeTracking` — live modifier tracking (useDragMode port)
 *   - `installGlobalDragHandlers` — allow-drop + fallback drop reset
 *
 * Mode semantics (unchanged): default = insert, Ctrl = tab, Shift = embed;
 * clamped by the source dock's capabilities (!tabbable → no tab mode,
 * !embeddable → no embed mode).
 *
 * CRITICAL (kept from the React version): the `setDrag({active:true,…})` call
 * and the `.dragging-src` dim class are deferred to requestAnimationFrame —
 * a synchronous state update during dragstart cancels HTML5 drags in several
 * browsers (the browser must capture the drag ghost first).
 *
 * Architecture position: shared/reusable-ui/vanilla/docking.
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import type { DockId, DockNode, DragMode } from "@shared/domain-foundation";
import { can, find } from "@shared/domain-foundation";
import type { DockingViewContext } from "./context";
import { computeExcludeIds } from "./drop-overlay";

/**
 * Modifier keys → drag mode, clamped by the source dock's capabilities.
 *   default = insert (green), Ctrl = tab (blue), Shift = embed (orange).
 */
export function modeFromMods(
  shift: boolean,
  ctrl: boolean,
  srcNode?: DockNode | null,
): DragMode {
  if (shift && can(srcNode, "embeddable")) return "embed";
  if (ctrl && can(srcNode, "tabbable")) return "tab";
  return "insert";
}

/** Monotonic drag-SESSION token. The drag state activation is rAF-deferred
 *  (browser ghost capture — see header); a drag that ends or is CANCELED
 *  within that one-frame window must invalidate the pending activation, or
 *  the drag state (drop overlays, mode badge) would resurrect with no drag
 *  running. `beginDragSession` is called synchronously in dragstart;
 *  `endDrag`/`cancelDrag` bump the token.
 *
 *  Why a module variable and not a context field: every drag source
 *  (panels, tab grips, corner bars, the smart menu's drag row) shares this
 *  module, and the tree-editor's own row-drag system is unaffected. */
let dragSession = 0;

/** Open a new drag session (call SYNCHRONOUSLY in dragstart); the returned
 *  token guards the rAF-deferred activation. */
export function beginDragSession(): number {
  return ++dragSession;
}

/** Is `session` still the current drag session (not ended / canceled)? */
export function isDragSessionCurrent(session: number): boolean {
  return session === dragSession;
}

/**
 * Begin an HTML5 drag for a dock (port of `useDragSource`):
 * sets the data transfer payload, computes mode + exclude ids from the
 * current layout, and defers both the drag-state update and the source dim
 * class to the next frame (browser ghost capture — see header). The
 * deferred activation is guarded by the drag-session token so a cancel
 * landing inside that one-frame window cannot resurrect the drag state.
 */
export function initiateDrag(ctx: DockingViewContext, e: DragEvent, srcId: DockId): void {
  if (e.dataTransfer) {
    e.dataTransfer.setData("text/plain", srcId);
    e.dataTransfer.effectAllowed = "move";
  }
  const layout = ctx.getLayout();
  const srcNode = find(layout, srcId)?.node;
  const mode = modeFromMods(e.shiftKey, e.ctrlKey || e.metaKey, srcNode);
  const exceptIds = computeExcludeIds(layout, srcId);
  const session = beginDragSession();
  requestAnimationFrame(() => {
    if (!isDragSessionCurrent(session)) return; // canceled within the frame
    ctx.setDrag({ active: true, srcId, exceptIds, mode });
  });
  // dim the source in the next frame (so the browser ghost is captured first).
  // The dim lands on the DRAGGED DOCK'S OWN wrapper — looked up BY ID, not by
  // the event path: a tab-bar grip's closest wrapper is the whole GROUP (the
  // bar lives in the group element), and dimming the group would (a) dim the
  // wrong dock and (b) give the group's wrapper an opacity stacking context
  // that scopes its parent-overlay's z-index BELOW the ancestors' panels —
  // inverting the z-layers over the group's whole territory. The dragged
  // subtree is excluded from drop targets anyway, so ITS stacking context is
  // harmless. Fallback: the event-path wrapper (the source dock of a
  // background tab is not in the DOM).
  // capture the event target synchronously — currentTarget is nulled after
  // the dispatch completes (the rAF below runs later)
  const target = e.currentTarget as HTMLElement | null;
  requestAnimationFrame(() => {
    if (!isDragSessionCurrent(session)) return; // canceled within the frame
    const byId = document.querySelector<HTMLElement>(
      `[data-dock-wrapper="true"][data-id="${srcId}"]`,
    );
    const wrapper = byId ?? (target?.closest(".embed-float, [data-dock-wrapper]") as HTMLElement | null) ?? null;
    if (wrapper) wrapper.classList.add("dragging-src");
  });
}

/** End a drag — restore opacity + clear drag state (port of `useDragEnd`).
 *  Also invalidates any rAF-deferred activation of the same session. */
export function endDrag(ctx: DockingViewContext, e: DragEvent): void {
  dragSession++; // a drag ended — no deferred activation may run after it
  const target = e.currentTarget as HTMLElement | null;
  if (target) {
    const wrapper = target.closest("[data-dock-wrapper]");
    if (wrapper) wrapper.classList.remove("dragging-src");
  }
  // also clear any stale dim on other wrappers
  document.querySelectorAll(".dragging-src").forEach((n) => n.classList.remove("dragging-src"));
  ctx.setDrag({ active: false, srcId: null, exceptIds: new Set(), mode: "insert" });
}

/**
 * CANCEL an in-flight docking drag (Esc / right-click — see
 * `installDragCancellation`): resets the drag state, the source dim and,
 * through onUiStateChange, the drop overlay layer, the mode badge and the
 * drag-active flags — synchronously. The OS drag session itself cannot be
 * aborted programmatically; it becomes a NO-OP: the overlay layer hosting
 * every drop target is removed, and the zone handlers re-check the LIVE
 * drag state at drop time, so releasing the pointer commits nothing (the
 * global drop handler just resets again).
 */
export function cancelDrag(ctx: DockingViewContext): void {
  if (!ctx.getDrag().active) return;
  dragSession++; // invalidate any rAF-deferred activation of this session
  document.querySelectorAll(".dragging-src").forEach((n) => n.classList.remove("dragging-src"));
  ctx.setDrag({ active: false, srcId: null, exceptIds: new Set(), mode: "insert" });
}

/**
 * Make the docking drag CANCELABLE mid-flight:
 *
 *   - ESC — keydown is not delivered reliably during HTML5 drags (Chrome
 *     keeps it for the native drag cancel). Where it IS delivered (Firefox,
 *     some setups) we cancel explicitly; where it is not, the BROWSER
 *     cancels the drag natively on Escape (dragend fires → `endDrag`
 *     resets the state — the same result).
 *   - RIGHT CLICK — mouse events are not delivered during a drag session,
 *     but `dragover` keeps firing and its `buttons` mask carries the live
 *     button state: the right button pressed mid-drag (buttons & 2) cancels.
 *     A `contextmenu` that still fires mid-drag (some platforms) cancels
 *     instead of opening a menu over the drop overlays.
 *
 * Returns an unsubscribe function removing every listener.
 */
export function installDragCancellation(ctx: DockingViewContext): () => void {
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || !ctx.getDrag().active) return;
    e.preventDefault();
    e.stopPropagation();
    cancelDrag(ctx);
  };
  const onDragOver = (e: DragEvent): void => {
    if (!ctx.getDrag().active || (e.buttons & 2) === 0) return;
    cancelDrag(ctx);
  };
  const onContextMenu = (e: MouseEvent): void => {
    if (!ctx.getDrag().active) return;
    e.preventDefault();
    cancelDrag(ctx);
  };
  window.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("dragover", onDragOver, true);
  document.addEventListener("contextmenu", onContextMenu, true);
  return () => {
    window.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("dragover", onDragOver, true);
    document.removeEventListener("contextmenu", onContextMenu, true);
  };
}

/**
 * Live drag-mode tracking (port of `useDragMode`, without React).
 *
 * During an active HTML5 drag Chrome does NOT reliably deliver keydown/keyup
 * to the page, so `liveShift`/`liveCtrl` would go stale. The ORIGINAL system
 * solves this with a `document.dragover` listener — it fires continuously
 * during the drag AND carries reliable modifier state. That listener is the
 * primary mode tracker here; window keydown/keyup/blur listeners and an rAF
 * poll loop (only while the drag is active) are fallbacks, exactly like the
 * hook's three effects.
 *
 * The rAF poll is started/stopped from `onUiStateChange` (the vanilla
 * equivalent of the hook re-running when `drag.active` flips).
 *
 * Returns an unsubscribe function removing every listener.
 */
export function installDragModeTracking(ctx: DockingViewContext): () => void {
  const liveShift = { current: false };
  const liveCtrl = { current: false };
  let rafId: number | null = null;

  const applyMode = () => {
    const drag = ctx.getDrag();
    if (!drag.active) return;
    const srcNode = drag.srcId ? (find(ctx.getLayout(), drag.srcId)?.node ?? null) : null;
    const m = modeFromMods(liveShift.current, liveCtrl.current, srcNode);
    if (m !== drag.mode) ctx.setDrag({ mode: m });
  };

  // fallback listeners — always attached (they also feed the dragover tracker)
  const onKey = (e: KeyboardEvent) => {
    liveShift.current = e.shiftKey;
    liveCtrl.current = e.ctrlKey || e.metaKey;
    applyMode();
  };
  const onBlur = () => {
    liveShift.current = false;
    liveCtrl.current = false;
    if (ctx.getDrag().active) ctx.setDrag({ mode: "insert" });
  };
  // PRIMARY tracker — dragover fires continuously during HTML5 drag with
  // reliable shiftKey/ctrlKey state (unlike keydown).
  const onDragOver = (e: DragEvent) => {
    liveShift.current = e.shiftKey;
    liveCtrl.current = e.ctrlKey || e.metaKey;
    applyMode();
  };

  const poll = () => {
    applyMode();
    rafId = requestAnimationFrame(poll);
  };
  const startPoll = () => {
    if (rafId == null) rafId = requestAnimationFrame(poll);
  };
  const stopPoll = () => {
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };
  const onUiState = () => {
    if (ctx.getDrag().active) startPoll();
    else stopPoll();
  };

  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);
  window.addEventListener("blur", onBlur);
  document.addEventListener("dragover", onDragOver);
  const unsubUi = ctx.onUiStateChange(onUiState);
  onUiState(); // start immediately if a drag is somehow already active

  return () => {
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("keyup", onKey);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("dragover", onDragOver);
    stopPoll();
    unsubUi();
  };
}

/**
 * Global dragover (allow drop) + fallback drop reset (port of
 * `useGlobalDragHandlers`). The drop handler resets drag state when the
 * pointer lands outside any registered zone.
 */
export function installGlobalDragHandlers(ctx: DockingViewContext): () => void {
  const onDragOver = (e: DragEvent) => {
    e.preventDefault(); // allow drop
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  };
  const onDrop = (e: DragEvent) => {
    // if we land outside any registered zone, reset drag state
    e.preventDefault();
    ctx.setDrag({ active: false, srcId: null, exceptIds: new Set(), mode: "insert" });
    document.querySelectorAll(".dragging-src").forEach((n) => n.classList.remove("dragging-src"));
  };
  document.addEventListener("dragover", onDragOver);
  document.addEventListener("drop", onDrop);
  return () => {
    document.removeEventListener("dragover", onDragOver);
    document.removeEventListener("drop", onDrop);
  };
}
