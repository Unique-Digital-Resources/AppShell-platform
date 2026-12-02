/**
 * Reusable UI (vanilla) — Auto-hide Overlay Scrollbars
 * =====================================================
 *
 * Replaces EVERY native scrollbar inside the scoped host with thin overlay
 * thumbs that auto-hide: invisible while idle, fading in when the scroller is
 * hovered or scrolled, draggable like a real scrollbar. Covers the docks and
 * their content, the dev panel, the settings panel, the command palette, the
 * track editor panes — everything scrollable under the scope.
 *
 * How it works
 * ------------
 *   1. The scope element (`.osb-scope`, the app shell root) hides all native
 *      scrollbars via CSS (`scrollbar-width: none` + `::-webkit-scrollbar {
 *      display: none }`). Scrolling itself is untouched.
 *   2. A single fixed, pointer-events:none LAYER on <body> hosts every thumb.
 *      Thumbs are positioned over their scroller's edge from geometry read
 *      via getBoundingClientRect — nothing is ever inserted into the tracked
 *      elements, so the docking system's DOM invariants (wrapper/splitter
 *      child ordering, per-view DOM queries) are never disturbed. This also
 *      makes it work for elements that cannot host children (textareas).
 *   3. A MutationObserver (childList + subtree + class/style attributes)
 *      rescans the scope on every DOM change (rAF-debounced) — docks are
 *      re-rendered wholesale, panels open/close, content grows/shrinks; the
 *      registry attaches to new scrollers and detaches from stale ones.
 *   4. Per scroller: a passive scroll listener (rAF-throttled geometry update
 *      + a 700ms "flash" that keeps the thumb visible), hover enter/leave, a
 *      ResizeObserver for box changes, and pointer-capture thumb dragging.
 *
 * z-index: the layer (z 25) sits BELOW sticky site chrome (the website's
 * `.ash-header`, z 30) and every dialog/menu overlay (z >= 60) but above
 * ordinary page content (z < 20) — so a thumb can never paint over higher
 * chrome, not even for the single frame its geometry lags a sticky
 * element's viewport movement. On top of the paint order, a thumb is only
 * ever SHOWN while its scroller's own surface is the TOPMOST hit at the
 * thumb's location (see `surfaceIsTop` — a hit test through the layer), so
 * thumbs never paint over covering chrome: a floating dock over a docked
 * dock, the corner-bar smart menu, the settings popup's backdrop, the
 * command palette, … all suppress the covered scrollers' thumbs. Thumb
 * geometry is clamped to each scroller's VISIBLE region (intersected with
 * every clipping ancestor — see `visibleBox`) and away from OCCLUDER
 * GUARDS (sticky site chrome named by the caller via `guardSelectors` —
 * see `guardRects`/`visibleSpan`), so thumbs never render outside the
 * dock or panel the scroller lives in (never over splitters / neighboring
 * docks), and never under the sticky site nav while it covers the
 * scroller.
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (presentation
 * service). Styling: the `.osb-*` rules at the end of shell.css.
 */

/** px distance the thumb keeps from the scroller's edge. Kept clearly
 * INSIDE the scroller so thumbs never read as sitting on the surrounding
 * layout chrome (panel borders, splitters, adjacent docks). */
const THUMB_INSET = 4;
/** Minimum thumb length (px) so tiny scrollers stay grabbable. */
const THUMB_MIN_LENGTH = 28;
/** Thumb thickness (px) — matches the `.osb-thumb-v/-h` CSS. Kept slim
 *  (the "even a little bit thinner" pass): 5px reads as a hairline rail
 *  while staying grabbable. */
const THUMB_THICKNESS = 5;
/** How long a thumb stays visible after the last scroll (ms). */
const FLASH_MS = 700;

/** Chrome guard for one tracked scroller: the dock corner bar (⋮) floating
 * over the scroller's top corner, if any. The thumb track is clamped below
 * it so the thumb never overlays the bar ("inside the content only").
 * Resolved lazily; re-resolved when a wholesale tree rebuild replaced the
 * previous bar element. */
interface ChromeGuard {
  /** The `.dock-corner-bar` element (null when the scroller is not inside a
   *  dock panel — settings/dev/palette scrollers have no guard). */
  bar: HTMLElement | null;
  /** Which panel corner the bar is pinned to. */
  side: "left" | "right";
  /** Set once a resolve returned null — stop re-resolving (panels without a
   *  collapsible/movable bar still render the toggle, so null is rare). */
  resolved: boolean;
}

interface Tracked {
  /** The scrollable element (never mutated). */
  el: HTMLElement;
  /** Vertical thumb (in the layer) — null while the element can't scroll Y. */
  vThumb: HTMLElement;
  /** Horizontal thumb (in the layer) — null while the element can't scroll X. */
  hThumb: HTMLElement;
  /** Last measured geometry (used by the drag math). */
  v: { trackLen: number; thumbLen: number; scrollRange: number } | null;
  h: { trackLen: number; thumbLen: number; scrollRange: number } | null;
  /** rAF handle for the throttled scroll geometry update. */
  rafId: number | null;
  /** Flash hide timer. */
  hideTimer: number | null;
  hover: boolean;
  dragging: boolean;
  /** Corner-bar chrome guard (see {@link ChromeGuard}). */
  guard: ChromeGuard;
  onScroll: () => void;
  onEnter: () => void;
  onLeave: () => void;
  ro: ResizeObserver;
}

/** Options for {@link installOverlayScrollbars}. */
export interface OverlayScrollbarOptions {
  /** CSS selectors for OCCLUDER GUARDS: elements a thumb must never
   *  overlap — sticky site chrome like the website's `.ash-header`. Their
   *  bounding rects are re-read on every geometry update (sticky elements
   *  move with the viewport while their page scrolls, so a cached rect
   *  would lag a frame behind) and the track spans are clamped out from
   *  under them — a track fully covered by a guard hides its thumb. Guards
   *  not intersecting a scroller's rect are ignored, so guards elsewhere
   *  on the page cost nothing. */
  guardSelectors?: string[];
}

/**
 * Installs the overlay-scrollbar system on `scope`. Native scrollbars are
 * hidden for the whole subtree (the `.osb-scope` class), scrollers are
 * discovered automatically, and thumbs render in a fixed layer on
 * <body>. `opts.guardSelectors` names occluder chrome (e.g. a sticky site
 * header) that thumbs are clamped away from. Returns a dispose function
 * removing everything again.
 */
export function installOverlayScrollbars(
  scope: HTMLElement,
  opts: OverlayScrollbarOptions = {},
): () => void {
  scope.classList.add("osb-scope");
  // the occluder-guard selector list lives here for the whole install
  // lifetime (see OverlayScrollbarOptions.guardSelectors)
  const guardSelectors = opts.guardSelectors ?? [];

  const layer = document.createElement("div");
  layer.className = "osb-layer";
  document.body.appendChild(layer);

  const tracked = new Map<HTMLElement, Tracked>();
  let scanRaf: number | null = null;
  let disposed = false;

  /* ---- thumb plumbing ---- */

  function makeThumb(axis: "v" | "h"): HTMLElement {
    const thumb = document.createElement("div");
    thumb.className = `osb-thumb osb-thumb-${axis}`;
    thumb.style.display = "none";
    thumb.setAttribute("aria-hidden", "true");
    return thumb;
  }

  /** Show a thumb (only meaningful when its geometry is active). */
  function showThumb(t: Tracked, axis: "v" | "h"): void {
    const thumb = axis === "v" ? t.vThumb : t.hThumb;
    if (thumb.style.display !== "none") thumb.classList.add("osb-show");
  }

  function hideThumb(t: Tracked, axis: "v" | "h"): void {
    (axis === "v" ? t.vThumb : t.hThumb).classList.remove("osb-show");
  }

  /** Keep the thumb visible for FLASH_MS after the last interaction. */
  function flash(t: Tracked): void {
    showThumb(t, "v");
    showThumb(t, "h");
    if (t.hideTimer != null) window.clearTimeout(t.hideTimer);
    t.hideTimer = window.setTimeout(() => {
      t.hideTimer = null;
      if (!t.hover && !t.dragging) {
        hideThumb(t, "v");
        hideThumb(t, "h");
      }
    }, FLASH_MS);
  }

  /* ---- geometry ---- */

  /** The scroller's rect intersected with every clipping ancestor's rect —
   *  the VISIBLE box. getBoundingClientRect alone returns the element's full
   *  border box even when an ancestor (`.lc-container-wrapper`, `.lc-panel`,
   *  `.lc-tabs`… all `overflow: hidden`) clips it: a panel held at its
   *  min-height inside a group that cannot satisfy it extends past the
   *  group's visible boundary, and a thumb anchored to the raw rect would
   *  render onto the splitters and neighboring docks. Thumbs must only ever
   *  appear inside the region the user can actually see. */
  function visibleBox(el: HTMLElement, rect: DOMRect): { left: number; top: number; right: number; bottom: number } {
    let left = rect.left;
    let top = rect.top;
    let right = rect.right;
    let bottom = rect.bottom;
    let anc = el.parentElement;
    while (anc && anc !== document.body) {
      const cs = getComputedStyle(anc);
      // any non-visible overflow on either axis clips the subtree
      if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
        const ar = anc.getBoundingClientRect();
        if (ar.width > 0 && ar.height > 0) {
          if (ar.left > left) left = ar.left;
          if (ar.top > top) top = ar.top;
          if (ar.right < right) right = ar.right;
          if (ar.bottom < bottom) bottom = ar.bottom;
        }
      }
      anc = anc.parentElement;
    }
    return { left, top, right, bottom };
  }

  /** Current bounding rects of the guard-selector matches that intersect
   *  the scroller `rect`. Guards elsewhere on the page (no overlap with
   *  the scroller) cannot occlude its thumbs and are dropped. */
  function guardRects(rect: DOMRect): DOMRect[] {
    const out: DOMRect[] = [];
    for (const sel of guardSelectors) {
      for (const g of document.querySelectorAll<HTMLElement>(sel)) {
        const gr = g.getBoundingClientRect();
        if (gr.width <= 0 || gr.height <= 0) continue;
        if (gr.right <= rect.left || gr.left >= rect.right) continue;
        if (gr.bottom <= rect.top || gr.top >= rect.bottom) continue;
        out.push(gr);
      }
    }
    return out;
  }

  /** The track span [start, end] minus every occluder interval — the span
   *  a thumb may occupy. Occluders are the guard rects projected onto the
   *  track's axis (a sticky header eats the top band of a page scroller's
   *  track); a track fully under guards returns null (thumb hidden).
   *  Keeps the LONGEST surviving segment — chrome in the middle of a track
   *  is rare, and the longest remainder is the span users can grab. */
  function visibleSpan(
    start: number,
    end: number,
    occluders: Array<{ lo: number; hi: number }>,
  ): { start: number; end: number } | null {
    let spans: Array<{ start: number; end: number }> = [{ start, end }];
    for (const oc of occluders) {
      const split: Array<{ start: number; end: number }> = [];
      for (const s of spans) {
        if (oc.hi <= s.start || oc.lo >= s.end) {
          split.push(s);
          continue;
        }
        if (oc.lo > s.start) split.push({ start: s.start, end: oc.lo });
        if (oc.hi < s.end) split.push({ start: oc.hi, end: s.end });
      }
      spans = split;
    }
    let best: { start: number; end: number } | null = null;
    for (const s of spans) {
      if (s.end - s.start <= 0) continue;
      if (best == null || s.end - s.start > best.end - best.start) best = s;
    }
    return best;
  }

  /** Resolve the corner-bar chrome guard for a scroller: the `.dock-corner-bar`
   *  floating over the scroller's panel corner, when the scroller lives
   *  inside a dock panel. Non-dock scrollers (settings, palette, dev panel)
   * get a null guard. */
  function resolveGuard(el: HTMLElement): ChromeGuard {
    const panel = el.closest<HTMLElement>(".lc-panel");
    const bar = panel?.querySelector<HTMLElement>(".dock-corner-bar") ?? null;
    if (!panel || !bar) return { bar: null, side: "right", resolved: true };
    // which corner the bar occupies — geometry-based (immune to inline-style
    // quirks when the bar switches sides between renders)
    const pr = panel.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    const side: "left" | "right" = br.left - pr.left < pr.right - br.right ? "left" : "right";
    return { bar, side, resolved: true };
  }

  /** Is the scroller's own surface the TOPMOST hit at (x, y)? Thumbs render
 *  only while it is — anything covering the scroller there (a floating
 *  dock, the corner-bar smart menu, the settings/command-palette popup, a
 *  drop-overlay panel) suppresses the thumb. The fixed layer itself is
 *  pointer-events:none and its thumbs are filtered out, so the hit test
 *  sees the real surface stack. */
  function surfaceIsTop(el: HTMLElement, x: number, y: number): boolean {
    if (typeof document.elementsFromPoint !== "function") return true;
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
    const hits = document.elementsFromPoint(x, y);
    for (const hit of hits) {
      if (hit === layer || layer.contains(hit)) continue; // our own thumbs
      return hit === el || el.contains(hit);
    }
    return false;
  }

  /** Top offset (viewport px) the vertical thumb track must start below —
   *  clears the ⋮ corner bar when the thumb's column runs under it. */
  function guardTop(t: Tracked, scrollerRight: number): number {
    if (!t.guard.resolved) t.guard = resolveGuard(t.el);
    let bar = t.guard.bar;
    if (!bar) return -Infinity;
    if (!bar.isConnected) {
      // tree rebuild replaced the bar — re-resolve once
      t.guard = resolveGuard(t.el);
      bar = t.guard.bar;
      if (!bar) return -Infinity;
    }
    // a right-pinned bar guards the right-edge thumb column; left-pinned
    // bars (row/col groups) never share it
    if (t.guard.side !== "right") return -Infinity;
    const barRect = bar.getBoundingClientRect();
    if (scrollerRight < barRect.left) return -Infinity;
    return barRect.bottom + 3;
  }

  /** Recompute one tracked scroller's thumb positions + drag metrics. */
  function updateGeometry(t: Tracked): void {
    const el = t.el;
    const rect = el.getBoundingClientRect();
    // thumbs live only inside the scroller's VISIBLE (clipped) region —
    // see visibleBox
    const vis = visibleBox(el, rect);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // occluder guard rects are re-read EVERY update: sticky guards move
    // with the viewport while their page scrolls, so a cached rect would
    // lag a frame behind and let a thumb flash over the chrome
    const guards = guardRects(rect);

    // ---- vertical ----
    const scrollRangeV = el.scrollHeight - el.clientHeight;
    const visH = vis.bottom - vis.top;
    if (scrollRangeV > 1 && visH >= THUMB_MIN_LENGTH + 8) {
      // px from the viewport's right edge to the thumb column (inset from
      // the scroller's visible right edge) — guards crossing the column
      // horizontally occlude the vertical track span
      const right = Math.max(0, vw - vis.right + THUMB_INSET);
      const span = visibleSpan(
        Math.max(vis.top, 0, guardTop(t, vis.right)),
        Math.min(vis.bottom, vh),
        guards
          .filter((g) => g.left < vw - right && g.right > vw - right - THUMB_THICKNESS)
          .map((g) => ({ lo: g.top, hi: g.bottom })),
      );
      const trackTop = span?.start ?? 0;
      const trackBottom = span?.end ?? 0;
      const trackLen = trackBottom - trackTop;
      if (trackLen >= 24) {
        const thumbLen = Math.max(
          THUMB_MIN_LENGTH,
          Math.round((trackLen * el.clientHeight) / el.scrollHeight),
        );
        const maxOffset = trackLen - thumbLen;
        const ratio = Math.min(1, Math.max(0, el.scrollTop / scrollRangeV));
        const top = trackTop + Math.round(ratio * maxOffset);
        // show only while the scroller's own surface is the top hit at the
        // thumb's center — never over a covering floating dock / menu /
        // popup (skipped while dragging the thumb itself)
        const uncovered =
          t.dragging || surfaceIsTop(el, vw - right - THUMB_THICKNESS / 2, top + thumbLen / 2);
        if (uncovered) {
          t.vThumb.style.display = "";
          t.vThumb.style.top = `${top}px`;
          t.vThumb.style.right = `${right}px`;
          t.vThumb.style.height = `${thumbLen}px`;
          t.v = { trackLen, thumbLen, scrollRange: scrollRangeV };
        } else {
          t.vThumb.style.display = "none";
          t.v = null;
        }
      } else {
        t.vThumb.style.display = "none";
        t.v = null;
      }
    } else {
      t.vThumb.style.display = "none";
      t.v = null;
    }

    // ---- horizontal ----
    const scrollRangeH = el.scrollWidth - el.clientWidth;
    const visW = vis.right - vis.left;
    if (scrollRangeH > 1 && visW >= THUMB_MIN_LENGTH + 8) {
      // px from the viewport's bottom edge to the thumb row (inset from
      // the scroller's visible bottom edge; clamps to the viewport edge
      // when the scroller overflows) — guards crossing the row vertically
      // occlude the horizontal track span
      const bottom = Math.max(0, vh - vis.bottom + THUMB_INSET);
      const span = visibleSpan(
        Math.max(vis.left, 0),
        Math.min(vis.right, vw),
        guards
          .filter((g) => g.top < vh - bottom && g.bottom > vh - bottom - THUMB_THICKNESS)
          .map((g) => ({ lo: g.left, hi: g.right })),
      );
      const trackLeft = span?.start ?? 0;
      const trackRight = span?.end ?? 0;
      const trackLen = trackRight - trackLeft;
      if (trackLen >= 24) {
        const thumbLen = Math.max(
          THUMB_MIN_LENGTH,
          Math.round((trackLen * el.clientWidth) / el.scrollWidth),
        );
        const maxOffset = trackLen - thumbLen;
        const ratio = Math.min(1, Math.max(0, el.scrollLeft / scrollRangeH));
        const left = trackLeft + Math.round(ratio * maxOffset);
        // show only while the scroller's own surface is the top hit at the
        // thumb's center — never over a covering floating dock / menu /
        // popup (skipped while dragging the thumb itself)
        const uncovered =
          t.dragging || surfaceIsTop(el, left + thumbLen / 2, vh - bottom - THUMB_THICKNESS / 2);
        if (uncovered) {
          t.hThumb.style.display = "";
          t.hThumb.style.left = `${left}px`;
          t.hThumb.style.bottom = `${bottom}px`;
          t.hThumb.style.width = `${thumbLen}px`;
          t.h = { trackLen, thumbLen, scrollRange: scrollRangeH };
        } else {
          t.hThumb.style.display = "none";
          t.h = null;
        }
      } else {
        t.hThumb.style.display = "none";
        t.h = null;
      }
    } else {
      t.hThumb.style.display = "none";
      t.h = null;
    }
  }

  /* ---- thumb dragging (pointer capture) ---- */

  function wireThumbDrag(t: Tracked, thumb: HTMLElement, axis: "v" | "h"): void {
    thumb.addEventListener("pointerdown", (e: PointerEvent) => {
      const geo = axis === "v" ? t.v : t.h;
      if (!geo || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      // pointer capture keeps events flowing to the thumb while the pointer
      // is over other elements; window-level listeners below work either way
      try {
        thumb.setPointerCapture(e.pointerId);
      } catch {
        // synthetic / revoked pointers — the window listeners still work
      }
      t.dragging = true;
      thumb.classList.add("osb-dragging");
      const el = t.el;
      const pointerId = e.pointerId;
      const startPos = axis === "v" ? e.clientY : e.clientX;
      const startScroll = axis === "v" ? el.scrollTop : el.scrollLeft;
      const trackRange = Math.max(1, geo.trackLen - geo.thumbLen);

      const onMove = (ev: PointerEvent): void => {
        if (ev.pointerId !== pointerId) return;
        const delta = (axis === "v" ? ev.clientY : ev.clientX) - startPos;
        const next = startScroll + (delta * geo.scrollRange) / trackRange;
        if (axis === "v") el.scrollTop = next;
        else el.scrollLeft = next;
        // the scroller's scroll listener updates geometry + flashes
      };
      const onUp = (ev: PointerEvent): void => {
        if (ev.pointerId !== pointerId) return;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        t.dragging = false;
        thumb.classList.remove("osb-dragging");
        flash(t); // schedule the auto-hide from release
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    });
  }

  /* ---- attach / detach ---- */

  function attach(el: HTMLElement): void {
    const vThumb = makeThumb("v");
    const hThumb = makeThumb("h");
    layer.append(vThumb, hThumb);

    const t: Tracked = {
      el,
      vThumb,
      hThumb,
      v: null,
      h: null,
      rafId: null,
      hideTimer: null,
      hover: false,
      dragging: false,
      guard: { bar: null, side: "right", resolved: false },
      onScroll: () => {
        if (t.rafId == null) {
          t.rafId = requestAnimationFrame(() => {
            t.rafId = null;
            updateGeometry(t);
          });
        }
        flash(t);
      },
      onEnter: () => {
        t.hover = true;
        updateGeometry(t); // geometry may be stale (scroller moved)
        showThumb(t, "v");
        showThumb(t, "h");
      },
      onLeave: () => {
        t.hover = false;
        if (!t.dragging) {
          hideThumb(t, "v");
          hideThumb(t, "h");
        }
      },
      ro: new ResizeObserver(() => updateGeometry(t)),
    };

    el.addEventListener("scroll", t.onScroll, { passive: true });
    el.addEventListener("mouseenter", t.onEnter);
    el.addEventListener("mouseleave", t.onLeave);
    t.ro.observe(el);
    wireThumbDrag(t, vThumb, "v");
    wireThumbDrag(t, hThumb, "h");

    tracked.set(el, t);
    updateGeometry(t);
  }

  function detach(t: Tracked): void {
    if (t.rafId != null) cancelAnimationFrame(t.rafId);
    if (t.hideTimer != null) window.clearTimeout(t.hideTimer);
    t.el.removeEventListener("scroll", t.onScroll);
    t.el.removeEventListener("mouseenter", t.onEnter);
    t.el.removeEventListener("mouseleave", t.onLeave);
    t.ro.disconnect();
    t.vThumb.remove();
    t.hThumb.remove();
    tracked.delete(t.el);
  }

  /* ---- scroller discovery ---- */

  /** Cheap pre-filter (layout reads only), then an overflow check. */
  function isScrollable(el: HTMLElement): boolean {
    // quick reject: no overflow in either axis (avoids getComputedStyle for
    // the vast majority of elements)
    if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) {
      return false;
    }
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    const scrolls = (o: string): boolean => o === "auto" || o === "scroll" || o === "overlay";
    if (scrolls(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) return true;
    if (scrolls(cs.overflowX) && el.scrollWidth > el.clientWidth + 1) return true;
    return false;
  }

  /** Rescan the scope: attach new scrollers, detach stale ones, refresh
   *  geometry for everyone (content size changes don't fire the element's
   *  own ResizeObserver). */
  function scan(): void {
    scanRaf = null;
    if (disposed) return;

    for (const t of [...tracked.values()]) {
      if (!t.el.isConnected || !isScrollable(t.el)) detach(t);
    }
    // skip the scope's own subtree walk when it is not rendered yet
    if (scope.isConnected) {
      const candidates = scope.querySelectorAll<HTMLElement>("*");
      for (const el of candidates) {
        if (tracked.has(el)) continue;
        if (isScrollable(el)) attach(el);
      }
    }
    for (const t of tracked.values()) updateGeometry(t);
  }

  function scheduleScan(): void {
    if (scanRaf != null || disposed) return;
    scanRaf = requestAnimationFrame(scan);
  }

  /* ---- global triggers ---- */

  const observer = new MutationObserver(scheduleScan);
  observer.observe(scope, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style"],
  });

  const onWindowResize = (): void => {
    for (const t of tracked.values()) updateGeometry(t);
  };
  window.addEventListener("resize", onWindowResize);

  // splitter drags / embed resizes dispatch this continuously — thumbs must
  // follow scrollers that move or resize with the layout
  const onLayoutMove = (): void => {
    for (const t of tracked.values()) updateGeometry(t);
  };
  window.addEventListener("dock:layout-move", onLayoutMove);

  // initial scan (the scope is already attached to the document when the
  // shell installs this after appending its root)
  scheduleScan();

  /* ---- dispose ---- */

  return () => {
    disposed = true;
    if (scanRaf != null) cancelAnimationFrame(scanRaf);
    observer.disconnect();
    window.removeEventListener("resize", onWindowResize);
    window.removeEventListener("dock:layout-move", onLayoutMove);
    for (const t of [...tracked.values()]) detach(t);
    layer.remove();
    scope.classList.remove("osb-scope");
  };
}
