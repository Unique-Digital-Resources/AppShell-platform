/**
 * Reusable UI (vanilla) — Scroll navigators for row/col containers
 * ==================================================================
 *
 * Feature companion of the scrollable `.lc-scroll-clip` containers: small
 * circular chevron buttons pinned to the container wrapper's edges (NOT
 * inside the scroll clip, so they never scroll away with the content) that
 * step-scroll the clip along its stacking axis. Native scrollbars on the
 * clip are hidden by the CSS — these arrows (plus the usual wheel/touch
 * scrolling, which keeps working) are the navigation affordance.
 *
 *   col container → an UP button at the top edge + a DOWN button at the
 *                   bottom edge
 *   row container → a LEFT button at the left edge + a RIGHT button at the
 *                   right edge
 *
 * Each button is visible only while scrolling that direction is possible
 * (`sync()` toggles a `hidden` class). sync runs on the clip's `scroll`
 * event, on a ResizeObserver over the clip (the clip itself resizing), on
 * the global "dock:layout-move" notification (splitter / embed-zone drags
 * resize CONTENT without resizing the clip) and whenever the docking
 * surface rebuilt the tree (`syncScrollNavs` from docking-root's
 * renderTree path — fresh navigators need an initial visibility pass once
 * the new layout has settled).
 *
 * During an active dock drag the whole navigator hides via CSS
 * (`.dock-canvas.drag-active .lc-scroll-nav { display: none }`) — its
 * buttons would otherwise swallow drag events at the container edges,
 * exactly where the parent-edge drop strips live.
 *
 * Architecture position: shared/reusable-ui/vanilla/docking.
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import type { DockingViewContext } from "./context";
import { applyStyles, cls, el, svgEl } from "./dom";

/** Navigator button size (px). */
const NAV_BTN_SIZE = 22;

/** Minimum click-scroll step (px) — a quarter of the visible extent, at
 *  least this far (mirrors common "page" scrolling heuristics). */
const MIN_STEP = 120;

/** Handle returned by {@link createScrollNav}. */
export interface ScrollNavHandle {
  /** The `.lc-scroll-nav` overlay element (append into the container wrapper). */
  element: HTMLElement;
  /** Recompute button visibility from the clip's current scroll state. */
  sync(): void;
  /** Remove all listeners + observers (the element itself is owned by the
   *  tree — the docking surface removes it on the next render). */
  dispose(): void;
}

/** Live handles by navigator element — lets the docking surface sync every
 *  navigator after a tree rebuild without threading handles through the
 *  renderer (the same WeakMap-by-element discipline the overlays use). */
const handlesByElement = new WeakMap<HTMLElement, ScrollNavHandle>();

/** Chevron path per direction (inline SVG, icons.ts' stroke style). */
const CHEVRONS: Record<"up" | "down" | "left" | "right", string> = {
  up: "M6 14l6-6 6 6",
  down: "M6 10l6 6 6-6",
  left: "M14 6l-6 6 6 6",
  right: "M10 6l6 6-6 6",
};

/** Chevron icon (inline SVG, matching the icons.ts stroke conventions). */
function chevronIcon(dir: "up" | "down" | "left" | "right"): SVGSVGElement {
  // createElementNS("…", "svg") yields an SVGSVGElement at runtime; svgEl's
  // generic signature only knows SVGElement, hence the (sound) narrowing cast.
  const svg = svgEl("svg", {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.6",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  }) as SVGSVGElement;
  svg.appendChild(svgEl("path", { d: CHEVRONS[dir] }));
  return svg;
}

/** Build one navigator button (keyboard-accessible `button` with a chevron). */
function navButton(
  kind: "up" | "down" | "left" | "right",
  label: string,
  onActivate: () => void,
): HTMLButtonElement {
  const btn = el("button", {
    class: cls("lc-nav-btn", `lc-nav-btn-${kind}`),
    type: "button",
    title: label,
    "aria-label": label,
  });
  applyStyles(btn, { width: `${NAV_BTN_SIZE}px`, height: `${NAV_BTN_SIZE}px` });
  btn.appendChild(chevronIcon(kind));
  btn.addEventListener("click", (e: MouseEvent) => {
    e.stopPropagation();
    onActivate();
  });
  return btn;
}

/**
 * Create the arrow-navigator overlay for a scrollable `.lc-scroll-clip`.
 * `dir` is the container's stacking axis — col containers scroll vertically
 * (up/down buttons), row containers horizontally (left/right buttons).
 */
export function createScrollNav(clip: HTMLElement, dir: "row" | "col"): ScrollNavHandle {
  const nav = el("div", { class: cls("lc-scroll-nav", `lc-scroll-nav-${dir}`) });

  /** Scroll step: a quarter of the client extent, never below MIN_STEP. */
  const step = (): number =>
    Math.max(MIN_STEP, Math.round((dir === "col" ? clip.clientHeight : clip.clientWidth) * 0.25));

  const scrollBy = (sign: number): void => {
    const delta = sign * step();
    clip.scrollBy(
      dir === "col" ? { top: delta, behavior: "smooth" } : { left: delta, behavior: "smooth" },
    );
  };

  const back = navButton(
    dir === "col" ? "up" : "left",
    dir === "col" ? "Scroll up" : "Scroll left",
    () => scrollBy(-1),
  );
  const fwd = navButton(
    dir === "col" ? "down" : "right",
    dir === "col" ? "Scroll down" : "Scroll right",
    () => scrollBy(1),
  );
  nav.append(back, fwd);

  let rafId: number | null = null;
  /** Coalesce sync calls to one per frame (scroll/resize/move bursts). */
  const scheduleSync = (): void => {
    if (rafId != null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      sync();
    });
  };

  /** Recompute button visibility from the live scroll state (1px tolerance
   *  for fractional layouts — matches the "can scroll" checks elsewhere). */
  const sync = (): void => {
    if (dir === "col") {
      back.classList.toggle("hidden", !(clip.scrollTop > 0));
      fwd.classList.toggle("hidden", !(clip.scrollTop < clip.scrollHeight - clip.clientHeight - 1));
    } else {
      back.classList.toggle("hidden", !(clip.scrollLeft > 0));
      fwd.classList.toggle("hidden", !(clip.scrollLeft < clip.scrollWidth - clip.clientWidth - 1));
    }
  };

  clip.addEventListener("scroll", scheduleSync, { passive: true });
  const ro = new ResizeObserver(scheduleSync);
  ro.observe(clip);
  // splitter / embed-zone drags dispatch this continuously — content minimums
  // can cross the scroll threshold without the clip itself resizing (the
  // ResizeObserver would not fire). The connection dots listen to the same
  // notification for the same reason.
  window.addEventListener("dock:layout-move", scheduleSync);
  scheduleSync();

  const handle: ScrollNavHandle = {
    element: nav,
    sync,
    dispose: () => {
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      clip.removeEventListener("scroll", scheduleSync);
      ro.disconnect();
      window.removeEventListener("dock:layout-move", scheduleSync);
      handlesByElement.delete(nav);
    },
  };
  handlesByElement.set(nav, handle);
  return handle;
}

/** Sync every navigator under `scope` — called by the docking surface after
 *  a tree rebuild so the freshly created navigators get their initial
 *  visibility pass once the new layout has settled. */
export function syncScrollNavs(scope: ParentNode): void {
  scope.querySelectorAll<HTMLElement>(".lc-scroll-nav").forEach((navEl) => {
    handlesByElement.get(navEl)?.sync();
  });
}

// --------------------------------------------------------------------------
// cross-axis fill — "all expand together" inside a scroll clip
// --------------------------------------------------------------------------

/**
 * CROSS-AXIS FILL: when a scroll clip's content exceeds its CLIENT extent on
 * the CROSS axis (recursive minimums — e.g. a root ROW whose tabs-group child
 * is taller than the viewport after a root-wrap reparent), the overflowing
 * child expands but its SIBLINGS stay at the clip's client size: the row
 * looks broken ("minimized") instead of expanding as one block. This pass
 * measures every clip's NATURAL cross extent (after clearing any previous
 * fill — otherwise the forced minimums would pin the extent forever) and,
 * where it overflows, flags the clip with `data-cross-fill` + the
 * `--clip-cross` variable. The CSS then stretches EVERY child (dock wrappers
 * and splitters alike) to the full content extent via `min-height/min-width`
 * — the whole parent expands together and scrolls as one block.
 *
 * The fill value is by construction >= every child's own minimum (it IS the
 * largest natural extent), so shadowing the per-dock inline minimums is safe.
 */
export function syncClipCrossFill(scope: ParentNode): void {
  const clips = Array.from(scope.querySelectorAll<HTMLElement>(".lc-scroll-clip"));
  // 1) clear every existing fill FIRST (batch) so the measurements below see
  //    the NATURAL extents — a stale fill would keep the extent pinned after
  //    the overflowing child shrinks (active-tab switch, collapse, resize)
  for (const clip of clips) {
    if (clip.dataset.crossFill) {
      delete clip.dataset.crossFill;
      clip.style.removeProperty("--clip-cross");
    }
  }
  // 2) measure + apply where the CROSS axis overflows (row → height, col →
  //    width; the stacking axis scrolls per-child and never needs a fill)
  for (const clip of clips) {
    const dir = clip.dataset.dir === "row" ? "row" : "col";
    if (dir === "row") {
      if (clip.scrollHeight > clip.clientHeight + 1) {
        clip.style.setProperty("--clip-cross", `${clip.scrollHeight}px`);
        clip.dataset.crossFill = "y";
      }
    } else {
      if (clip.scrollWidth > clip.clientWidth + 1) {
        clip.style.setProperty("--clip-cross", `${clip.scrollWidth}px`);
        clip.dataset.crossFill = "x";
      }
    }
  }
}

/**
 * Keep every scroll clip's cross-axis fill in sync with the live layout:
 * layout changes (re-parents, collapses, tab switches), splitter / bar
 * resize gestures ("dock:layout-move"), window resizes and canvas resizes
 * (ResizeObserver) all re-run the (rAF-coalesced) pass.
 */
export function installCrossFillSync(ctx: DockingViewContext, scope: HTMLElement): () => void {
  let rafId: number | null = null;
  const schedule = (): void => {
    if (rafId != null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      syncClipCrossFill(scope);
    });
  };
  const unsubLayout = ctx.onLayoutChange(schedule);
  window.addEventListener("resize", schedule);
  window.addEventListener("dock:layout-move", schedule);
  const ro = new ResizeObserver(schedule);
  ro.observe(scope);
  schedule();
  return () => {
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    unsubLayout();
    window.removeEventListener("resize", schedule);
    window.removeEventListener("dock:layout-move", schedule);
    ro.disconnect();
  };
}

// --------------------------------------------------------------------------
// drag auto-scroll — reach the far ends of scrollable containers while
// dragging a dock (the arrow navigators are hidden during drags)
// --------------------------------------------------------------------------

/** Pointer proximity band that triggers auto-scrolling (px from a clip's
 *  scrollable edge). */
const AUTOSCROLL_EDGE = 48;

/** Auto-scroll speed (px per animation frame). */
const AUTOSCROLL_SPEED = 13;

/**
 * DRAG AUTO-SCROLL: while a dock drag runs, hovering near a scrollable
 * `.lc-scroll-clip`'s scrollable edge (col: top/bottom, row: left/right)
 * continuously scrolls that clip toward the pointer — the only way to
 * reach, say, the bottom-most child of a tall col parent mid-drag (the
 * arrow navigators are hidden while a drag runs, and wheel-scrolling is
 * not guaranteed during HTML5 drags). The INNERMOST clip under the pointer
 * that can scroll in the needed direction wins (a nested row inside a
 * scrolled col scrolls on its own axis; the col scrolls on its own).
 */
export function installDragAutoScroll(ctx: DockingViewContext): () => void {
  /** The last drag pointer position (client coords), from the global
   *  dragover stream (capture — fires continuously during HTML5 drags). */
  let pointer: { x: number; y: number } | null = null;
  let rafId: number | null = null;

  const onDragOver = (e: DragEvent): void => {
    pointer = { x: e.clientX, y: e.clientY };
  };
  document.addEventListener("dragover", onDragOver, { capture: true, passive: true });

  const step = (): void => {
    rafId = null;
    if (!ctx.getDrag().active) return;
    const pt = pointer;
    if (pt != null && typeof document.elementsFromPoint === "function") {
      // elementsFromPoint is front-to-back (innermost first)
      const clips = document
        .elementsFromPoint(pt.x, pt.y)
        .filter((n): n is HTMLElement => n instanceof HTMLElement && n.classList.contains("lc-scroll-clip"));
      for (const clip of clips) {
        const rect = clip.getBoundingClientRect();
        let scrolled = false;
        // BOTH axes scroll (recursive minimums can overflow the cross axis
        // too — a tall col group inside a short row parent): try the
        // stacking axis first, then the cross axis.
        const fromLeft = pt.x - rect.left;
        const fromRight = rect.right - pt.x;
        const fromTop = pt.y - rect.top;
        const fromBottom = rect.bottom - pt.y;
        if (fromLeft < AUTOSCROLL_EDGE && clip.scrollLeft > 0) {
          clip.scrollLeft = Math.max(0, clip.scrollLeft - AUTOSCROLL_SPEED);
          scrolled = true;
        } else if (fromRight < AUTOSCROLL_EDGE && clip.scrollLeft < clip.scrollWidth - clip.clientWidth - 1) {
          clip.scrollLeft = Math.min(clip.scrollWidth - clip.clientWidth, clip.scrollLeft + AUTOSCROLL_SPEED);
          scrolled = true;
        }
        if (fromTop < AUTOSCROLL_EDGE && clip.scrollTop > 0) {
          clip.scrollTop = Math.max(0, clip.scrollTop - AUTOSCROLL_SPEED);
          scrolled = true;
        } else if (fromBottom < AUTOSCROLL_EDGE && clip.scrollTop < clip.scrollHeight - clip.clientHeight - 1) {
          clip.scrollTop = Math.min(clip.scrollHeight - clip.clientHeight, clip.scrollTop + AUTOSCROLL_SPEED);
          scrolled = true;
        }
        if (scrolled) break; // one clip per frame — the innermost that can
      }
    }
    rafId = requestAnimationFrame(step);
  };

  // run the loop exactly while a dock drag is active
  const unsubUi = ctx.onUiStateChange(() => {
    if (ctx.getDrag().active) {
      if (rafId == null) rafId = requestAnimationFrame(step);
    } else if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  });
  if (ctx.getDrag().active && rafId == null) rafId = requestAnimationFrame(step);

  return () => {
    document.removeEventListener("dragover", onDragOver, true);
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    unsubUi();
  };
}
