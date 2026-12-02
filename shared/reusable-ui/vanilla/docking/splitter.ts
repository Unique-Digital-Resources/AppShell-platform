/**
 * Reusable UI (vanilla) — Splitters & connection dots
 * =====================================================
 *
 * Port of multi-mode-ui-docking-system's `Splitter.tsx`:
 *
 *   - `createSplitter`      — the drag handle between two row/col siblings.
 *     Uses absolute-delta math (snapshot at mousedown, never cumulative) so
 *     there is no drift. Normalizes ALL sibling wrappers' flexGrow to pixel
 *     sizes before the drag (batch-read-then-batch-write to avoid layout
 *     thrashing), clamps with the docks' actual minW/minH while keeping the
 *     prev+next total constant (so a min-clamp stops the resize instead of
 *     cascading into other siblings), mirrors flexGrow into the authoritative
 *     layout through `ctx.mutateLayout`, and syncs from the engine on release.
 *
 *   - `createConnectionDots` — a fixed overlay layer with a dot at every
 *     junction of `.lc-splitter` elements (h×v crosses, T-junctions and
 *     end-to-end alignments, TOL = 6px). Dragging a dot resizes all linked
 *     splitters together with the same normalization + min-clamp discipline.
 *
 * Layout reads for capability/min-size checks use the context's layout mirror
 * (identical to the authoritative layout between operations); ALL writes go
 * through `ctx.mutateLayout`, never direct mutation.
 *
 * Architecture position: shared/reusable-ui/vanilla/docking.
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import type { DockId } from "@shared/domain-foundation";
import { can, find } from "@shared/domain-foundation";
import type { DockingViewContext } from "./context";
import { applyStyles, el, trackMouseDrag } from "./dom";
import { effectiveMinH, effectiveMinW, type DockSizingPolicy } from "./sizing";

/** Child elements of a flex container that are dock wrappers. */
function wrapperChildren(container: HTMLElement): HTMLElement[] {
  return Array.from(container.children).filter(
    (c) => (c as HTMLElement).dataset?.dockWrapper === "true",
  ) as HTMLElement[];
}

// --------------------------------------------------------------------------
// Splitter
// --------------------------------------------------------------------------

/**
 * The splitter between child `prevIdx` and `nextIdx` of container
 * `containerId`. `orientation` is the splitter bar orientation: "vertical"
 * bars separate row children (drag horizontally), "horizontal" bars separate
 * col children (drag vertically) — identical to the React component. The
 * `policy` carries the docking system's general minimum sizes; the clamp per
 * dock is its own minW/minH when set, else the general minimum.
 */
export function createSplitter(
  ctx: DockingViewContext,
  orientation: "vertical" | "horizontal",
  containerId: DockId,
  prevIdx: number,
  nextIdx: number,
  policy: DockSizingPolicy,
): HTMLElement {
  const splitter = el("div", { class: `lc-splitter ${orientation}`, "aria-hidden": "true" });

  splitter.addEventListener("mousedown", (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const container = splitter.parentElement;
    if (!container) return;
    const wrappers = wrapperChildren(container);
    const prevEl = wrappers[prevIdx];
    const nextEl = wrappers[nextIdx];
    if (!prevEl || !nextEl) return;
    // if either adjacent dock is collapsed, the splitter is inert — the
    // collapsed dock has a fixed 34px size (flex: 0 0 34px !important) so
    // resizing it has no effect and only cascades weirdly to other docks
    const prevCollapsed = prevEl.classList.contains("col-h") || prevEl.classList.contains("col-v");
    const nextCollapsed = nextEl.classList.contains("col-h") || nextEl.classList.contains("col-v");
    if (prevCollapsed || nextCollapsed) return;
    // if either adjacent dock is not resizable, the splitter is inert
    const layout = ctx.getLayout();
    const containerNode = find(layout, containerId)?.node ?? null;
    const kids =
      containerNode && (containerNode.type === "row" || containerNode.type === "col" || containerNode.type === "tabs")
        ? containerNode.children
        : null;
    const prevNode = kids ? (kids[prevIdx] ?? null) : null;
    const nextNode = kids ? (kids[nextIdx] ?? null) : null;
    if (!can(prevNode, "resizable") || !can(nextNode, "resizable")) return;
    const isRow = orientation === "vertical";
    const startPos = isRow ? e.clientX : e.clientY;

    // NORMALIZE all siblings' flexGrow to their current pixel sizes BEFORE
    // the drag starts — without this, siblings with the default flexGrow=1
    // get squeezed to near-zero when the two resized docks receive large
    // pixel-based values. CRITICAL: batch-read ALL sizes FIRST, then
    // batch-write (interleaved reads force synchronous reflows and return
    // wrong sizes).
    const allSizes = wrappers.map((w) => (isRow ? w.offsetWidth : w.offsetHeight));
    ctx.mutateLayout((l) => {
      wrappers.forEach((wrapper, i) => {
        wrapper.style.flexGrow = String(allSizes[i]);
        const wid = wrapper.dataset.id;
        if (wid) {
          const wnode = find(l.root, wid)?.node;
          if (wnode) wnode.flexGrow = allSizes[i];
        }
      });
    });
    const prevSize = isRow ? prevEl.offsetWidth : prevEl.offsetHeight;
    const nextSize = isRow ? nextEl.offsetWidth : nextEl.offsetHeight;
    const start = { pos: startPos, prevSize, nextSize };
    splitter.classList.add("resizing");
    document.body.style.cursor = isRow ? "ew-resize" : "ns-resize";

    trackMouseDrag({
      move: (ev) => {
        const totalD = (isRow ? ev.clientX : ev.clientY) - start.pos;
        // Keep the total flexGrow constant (prevSize + nextSize) so the flex
        // container doesn't redistribute excess to OTHER siblings when one
        // dock reaches its minimum — the resize STOPS instead of cascading.
        // Clamp at each dock's EFFECTIVE minimum (its own minW/minH when set,
        // else the general minimum from the sizing policy).
        const totalSize = start.prevSize + start.nextSize;
        const prevMin = isRow ? effectiveMinW(prevNode, policy) : effectiveMinH(prevNode, policy);
        const nextMin = isRow ? effectiveMinW(nextNode, policy) : effectiveMinH(nextNode, policy);
        const maxPrev = Math.max(prevMin, totalSize - nextMin);
        const newPrev = Math.max(prevMin, Math.min(maxPrev, start.prevSize + totalD));
        const newNext = totalSize - newPrev;
        prevEl.style.flexGrow = String(newPrev);
        nextEl.style.flexGrow = String(newNext);
        // mirror to the authoritative layout so re-renders preserve proportions
        ctx.mutateLayout((l) => {
          const found = find(l.root, containerId)?.node;
          if (found && (found.type === "row" || found.type === "col" || found.type === "tabs")) {
            if (found.children[prevIdx]) found.children[prevIdx].flexGrow = newPrev;
            if (found.children[nextIdx]) found.children[nextIdx].flexGrow = newNext;
          }
        });
        // notify connection dots to reposition in real-time
        window.dispatchEvent(new CustomEvent("dock:layout-move"));
      },
      end: () => {
        splitter.classList.remove("resizing");
        document.body.style.cursor = "";
        ctx.syncFromEngine();
      },
    });
  });

  return splitter;
}

// --------------------------------------------------------------------------
// Connection dots
// --------------------------------------------------------------------------

export interface ConnectionDotsLayer {
  /** The fixed, pointer-events:none overlay layer (append to the canvas). */
  element: HTMLElement;
  /** Schedule a recomputation on the next animation frame. */
  recompute: () => void;
  /** Remove all listeners + dots. */
  dispose: () => void;
}

/**
 * Junction dots at every intersection of `.lc-splitter` elements. Dragging a
 * dot resizes all linked splitters together (60/80px minimum clamps come from
 * the actual dock nodes). Port of the React `ConnectionDots` component; the
 * recompute triggers (layout change, window resize, "dock:layout-move", and
 * any SCROLL — junctions move when their scroll clip scrolls) are
 * all deferred to the next animation frame so layout is settled before
 * measuring.
 */
export function createConnectionDots(
  ctx: DockingViewContext,
  policy: DockSizingPolicy = { minW: 60, minH: 60 },
): ConnectionDotsLayer {
  const layer = el("div");
  applyStyles(layer, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "50" });
  let rafId: number | null = null;

  const compute = () => {
    rafId = null;
    layer.replaceChildren();
    if (!ctx.getSettings().getBool("ui.show_connection_dots", true)) return;

    const splitters = Array.from(document.querySelectorAll<HTMLElement>(".lc-splitter"));
    const vertical = splitters.filter((s) => s.classList.contains("vertical"));
    const horizontal = splitters.filter((s) => s.classList.contains("horizontal"));
    type Junction = { x: number; y: number; splitters: HTMLElement[] };
    const junctions = new Map<string, Junction>();

    const addJunction = (x: number, y: number, splitterEl: HTMLElement) => {
      const key = `${Math.round(x)},${Math.round(y)}`;
      const j = junctions.get(key) ?? { x, y, splitters: [] };
      if (!j.splitters.includes(splitterEl)) j.splitters.push(splitterEl);
      junctions.set(key, j);
    };

    const cx = (r: DOMRect) => r.left + r.width / 2;
    const cy = (r: DOMRect) => r.top + r.height / 2;
    const TOL = 6;

    // h × v cross / T-junction — the dot sits at the intersection center
    for (const v of vertical) {
      for (const h of horizontal) {
        const vr = v.getBoundingClientRect();
        const hr = h.getBoundingClientRect();
        // vertical splitter's center x within horizontal's x-span (±tol)
        const xInRange = cx(vr) >= hr.left - TOL && cx(vr) <= hr.right + TOL;
        // horizontal splitter's center y within vertical's y-span (±tol)
        const yInRange = cy(hr) >= vr.top - TOL && cy(hr) <= vr.bottom + TOL;
        if (xInRange && yInRange) {
          addJunction(cx(vr), cy(hr), v);
          addJunction(cx(vr), cy(hr), h);
        }
      }
    }
    // v-v end-to-end (same center x, one's bottom meets other's top)
    for (let i = 0; i < vertical.length; i++) {
      for (let j = i + 1; j < vertical.length; j++) {
        const a = vertical[i].getBoundingClientRect();
        const b = vertical[j].getBoundingClientRect();
        if (Math.abs(cx(a) - cx(b)) <= TOL) {
          const ab = Math.abs(a.bottom - b.top);
          const ba = Math.abs(b.bottom - a.top);
          if (ab <= TOL) {
            const my = (a.bottom + b.top) / 2;
            addJunction(cx(a), my, vertical[i]);
            addJunction(cx(b), my, vertical[j]);
          } else if (ba <= TOL) {
            const my = (b.bottom + a.top) / 2;
            addJunction(cx(a), my, vertical[i]);
            addJunction(cx(b), my, vertical[j]);
          }
        }
      }
    }
    // h-h end-to-end (same center y, one's right meets other's left)
    for (let i = 0; i < horizontal.length; i++) {
      for (let j = i + 1; j < horizontal.length; j++) {
        const a = horizontal[i].getBoundingClientRect();
        const b = horizontal[j].getBoundingClientRect();
        if (Math.abs(cy(a) - cy(b)) <= TOL) {
          const ar = Math.abs(a.right - b.left);
          const ra = Math.abs(b.right - a.left);
          if (ar <= TOL) {
            const mx = (a.right + b.left) / 2;
            addJunction(mx, cy(a), horizontal[i]);
            addJunction(mx, cy(b), horizontal[j]);
          } else if (ra <= TOL) {
            const mx = (b.right + a.left) / 2;
            addJunction(mx, cy(a), horizontal[i]);
            addJunction(mx, cy(b), horizontal[j]);
          }
        }
      }
    }

    for (const j of junctions.values()) {
      if (j.splitters.length < 2) continue;
      const dot = el("div", { class: "conn-dot" });
      dot.style.left = `${j.x}px`;
      dot.style.top = `${j.y}px`;
      // dots must capture pointer events even though the layer is pointer-events:none
      dot.style.pointerEvents = "auto";
      const hasV = j.splitters.some((s) => s.classList.contains("vertical"));
      const hasH = j.splitters.some((s) => s.classList.contains("horizontal"));
      dot.style.cursor = hasV && hasH ? "move" : hasV ? "ew-resize" : "ns-resize";
      dot.title = "Drag to resize all connected splitters";
      dot.addEventListener("mousedown", (e) => startConnDrag(ctx, e as MouseEvent, j.splitters, policy));
      layer.appendChild(dot);
    }
  };

  const schedule = () => {
    if (rafId != null) return;
    rafId = requestAnimationFrame(() => compute());
  };

  const unsubLayout = ctx.onLayoutChange(schedule);
  window.addEventListener("resize", schedule);
  window.addEventListener("dock:layout-move", schedule);
  // SCROLL tracking: junctions live inside scrollable clips — scrolling a
  // clip (wheel, arrows, drag auto-scroll) moves the splitters under the
  // pointer while the dots layer is FIXED; without this the intersection
  // points sit at stale viewport positions until the next layout change.
  // (scroll events do not bubble, but the CAPTURE phase reaches document.)
  document.addEventListener("scroll", schedule, { capture: true, passive: true });
  schedule();

  return {
    element: layer,
    recompute: schedule,
    dispose: () => {
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      unsubLayout();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("dock:layout-move", schedule);
      document.removeEventListener("scroll", schedule, { capture: true } as EventListenerOptions);
      layer.replaceChildren();
    },
  };
}

/**
 * Drag a connection dot — resize every splitter that meets at the junction.
 * Port of the React `startConnDrag`: sibling normalization across all
 * affected containers (per container: batch-read, then batch-write), per-
 * splitter min clamps from the actual dock nodes, non-resizable docks are
 * skipped, constant prev+next totals, live "dock:layout-move" dispatches and
 * a final `syncFromEngine()`.
 */
function startConnDrag(
  ctx: DockingViewContext,
  e: MouseEvent,
  splitters: HTMLElement[],
  policy: DockSizingPolicy,
): void {
  e.preventDefault();
  e.stopPropagation();
  // capture the dot element now — e.currentTarget is nulled after the event
  // handler returns, so it can't be read in the later onUp callback.
  const dot = e.currentTarget as HTMLElement;
  dot.classList.add("dragging");

  // NORMALIZE all siblings in each affected container to pixel-based
  // flexGrow BEFORE the drag starts — same reason as the Splitter: without
  // this, siblings with default flexGrow=1 get squeezed when resized docks
  // get large values.
  const normalizedContainers = new Set<HTMLElement>();
  for (const s of splitters) {
    const container = s.parentElement;
    if (!container || normalizedContainers.has(container)) continue;
    normalizedContainers.add(container);
    const isRow = s.classList.contains("vertical");
    const wrappers = wrapperChildren(container);
    const sizes = wrappers.map((w) => (isRow ? w.offsetWidth : w.offsetHeight));
    ctx.mutateLayout((l) => {
      wrappers.forEach((wrapper, i) => {
        wrapper.style.flexGrow = String(sizes[i]);
        const wid = wrapper.dataset.id;
        if (wid) {
          const wnode = find(l.root, wid)?.node;
          if (wnode) wnode.flexGrow = sizes[i];
        }
      });
    });
  }

  // Per-splitter drag data (prev/next elements, snapshot sizes, actual mins).
  const layout = ctx.getLayout();
  const init = splitters
    .map((s) => {
      const container = s.parentElement;
      if (!container) return null;
      const wrappers = wrapperChildren(container);
      const idx = Array.from(container.children).indexOf(s);
      // wrappers are at even indices interleaved with splitters
      const prevIdx = Math.floor(idx / 2);
      const nextIdx = prevIdx + 1;
      const prevEl = wrappers[prevIdx];
      const nextEl = wrappers[nextIdx];
      const isRow = s.classList.contains("vertical");
      const prevId = prevEl?.dataset.id;
      const nextId = nextEl?.dataset.id;
      const prevNode = prevId ? (find(layout, prevId)?.node ?? null) : null;
      const nextNode = nextId ? (find(layout, nextId)?.node ?? null) : null;
      if (!can(prevNode, "resizable") || !can(nextNode, "resizable")) return null;
      const prevMin = isRow ? effectiveMinW(prevNode, policy) : effectiveMinH(prevNode, policy);
      const nextMin = isRow ? effectiveMinW(nextNode, policy) : effectiveMinH(nextNode, policy);
      return {
        prevEl,
        nextEl,
        isRow,
        pW: isRow ? (prevEl?.offsetWidth ?? 0) : (prevEl?.offsetHeight ?? 0),
        nW: isRow ? (nextEl?.offsetWidth ?? 0) : (nextEl?.offsetHeight ?? 0),
        prevMin,
        nextMin,
        prevId,
        nextId,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const startX = e.clientX;
  const startY = e.clientY;
  trackMouseDrag({
    move: (ev) => {
      // batch the model writes for this move into one mutation
      const writes: { id: DockId; flexGrow: number }[] = [];
      for (const it of init) {
        if (!it.prevEl || !it.nextEl) continue;
        const totalD = it.isRow ? ev.clientX - startX : ev.clientY - startY;
        // Clamp delta so neither dock goes below its ACTUAL minimum.
        // newP + newN = pW + nW (total constant → no cascade).
        const clamped = Math.max(it.prevMin - it.pW, Math.min(totalD, it.nW - it.nextMin));
        const newP = it.pW + clamped;
        const newN = it.nW - clamped;
        it.prevEl.style.flexGrow = String(newP);
        it.nextEl.style.flexGrow = String(newN);
        // mirror to the authoritative layout so re-renders preserve proportions
        if (it.prevId) writes.push({ id: it.prevId, flexGrow: newP });
        if (it.nextId) writes.push({ id: it.nextId, flexGrow: newN });
      }
      if (writes.length > 0) {
        ctx.mutateLayout((l) => {
          for (const w of writes) {
            const n = find(l.root, w.id)?.node;
            if (n) n.flexGrow = w.flexGrow;
          }
        });
      }
      // notify connection dots to reposition in real-time (the intersection
      // point moves as splitters are dragged)
      window.dispatchEvent(new CustomEvent("dock:layout-move"));
    },
    end: () => {
      dot.classList.remove("dragging");
      ctx.syncFromEngine();
    },
  });
}
