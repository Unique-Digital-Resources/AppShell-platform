/**
 * Reusable UI (vanilla) — TeamTask GANTT CHART
 * =============================================
 * The TEAM-TASK gantt, ported from the original platform repo's
 * single-file GanttTimeline component
 * (ui-components-clone/src/lib/components/gantt/gantt.ts) against the
 * house GanttContext contract — the epoch-DAY axis replaces the
 * original's epoch-ms axis (day 0 = 2026-01-01, the calendar's epoch):
 *
 *   - a DAY-AXIS ruler across the top: one gridline per day (every 7th
 *     major), labeled every 7 days with a short date (via the calendar
 *     context's epochDayToDate) plus a "D+n" epoch-day hint; the labels
 *     strip translates with the grid's horizontal scroll (the
 *     original's axis/window/translate pattern);
 *   - PHASE bands (getPhases) as grouped row sections: a fixed label
 *     column (color dot + label + task count) stays put while the day
 *     grid scrolls; each band carries a 3px phase-color accent edge;
 *   - bars (getBars) sit in their phase's rows (one row per unique
 *     order), positioned by startDay..endDay (inclusive) and painted
 *     with the bar's data color; the bar CONTENT comes from
 *     `ctx.barTemplate.renderTask(barId, body)` when present, else a
 *     generic id + day-range label with a contrast-aware text color;
 *   - bar RESIZE HANDLES (the original repo's): each bar carries start /
 *     end edge handles — dragging one changes that period edge (min one
 *     day), live preview, ONE `ctx.moveBar` write per gesture;
 *   - the ZOOM control (day width): −/+ steps and Fit in a toolbar on
 *     the axis row; the grid scrolls horizontally when the zoomed day
 *     width exceeds the host;
 *   - the TODAY marker: an accent line across the grid at the current
 *     day whenever it lies inside the visible range;
 *   - BAR SELECTION: click / right-click / focus selects the bar
 *     (ctx.selectBar — shared app-wide so kanban/calendar reveal the
 *     same item; the selected bar renders with an accent ring);
 *   - dragging a bar uses the house `trackMouseDrag` session: the FIRST
 *     3px of movement locks the mode by the dominant axis —
 *       horizontal → MOVE IN TIME (live preview, snapped to whole days,
 *         clamped to the visible range; on release ONE
 *         `ctx.moveBar(id, newStart, newEnd, coalesceKey)` with the
 *         key minted once per gesture),
 *       vertical → REORDER within the phase (the bar slides across the
 *         rows live; on release `ctx.reorderBar(id, newOrder)` with the
 *         target row's order value);
 *   - keyboard alternative (the original's): bars are focusable;
 *     ArrowLeft/Right shift by one day (one coalesce key per press),
 *     ArrowUp/Down move one row within the phase;
 *   - responsive: the day width stretches to fill narrow containers and
 *     the grid scrolls horizontally once the range exceeds ~22px/day
 *     (works from ~360px hosts); a ResizeObserver re-lays out;
 *   - re-renders on `ctx.onStateChange`, deferred while a drag session
 *     is active; the dispose function cancels any drag, unsubscribes,
 *     disconnects the observer and clears the host.
 *
 * Original props NOT modeled by the context and dropped (see the port
 * record): hour..year scales (ours zooms the DAY width), row change
 * across phases (ours reorders within a phase), progress overlays, axis
 * position (bottom), read-only/disabled modes, event emitter.
 *
 * Architecture position: shared/reusable-ui/vanilla/team-task (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18;
 * docs/04 §12 (UI Interaction Lifecycle).
 */

import "../styles/team-task.css";
import { hexLuminance, normalizeHexColor } from "@shared/domain-foundation";
import { el, cls, trackMouseDrag, type MouseDragSession } from "../docking/dom";
import { dateToEpochDay, epochDayToDate } from "../calendar/context";
import type { GanttBar, GanttContext, GanttPhase } from "./context";

/** The smallest day cell (px) before the grid starts scrolling. */
const MIN_DAY_W = 22;
/** Zoom bounds (px per day) + the zoom step. */
const ZOOM_MIN = 8;
const ZOOM_MAX = 64;
const ZOOM_STEP = 4;
/** One order row's height (px). */
const ROW_H = 34;
/** One bar's height (px). */
const BAR_H = 24;
/** A major gridline + label every N days. */
const MAJOR_EVERY = 7;
/** Pointer travel (px) before a drag locks its axis mode. */
const DRAG_THRESHOLD = 3;
/** Resize handle width (px). */
const HANDLE_W = 8;

/** The user's LOCAL today mapped onto the epoch-day axis. */
function todayEpochDay(): number {
  const now = new Date();
  return dateToEpochDay(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

/** Contrast-aware text color for a (data) background color. */
function contrastText(color: string): string {
  return hexLuminance(color) > 0.55 ? "#101014" : "#ffffff";
}

/** Mint a per-gesture coalesce key (one per drag / keypress). */
function coalesceKey(prefix: string, id: string): string {
  return `${prefix}-${id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Mount a gantt chart bound to `ctx` inside `host`.
 * Returns a dispose function removing every listener and all DOM.
 */
export function mountGantt(ctx: GanttContext, host: HTMLElement): () => void {
  let disposed = false;
  let dragSession: MouseDragSession | null = null;
  let deferredRender = false;
  /** The bar that should regain focus after a keyboard-driven re-render. */
  let focusBarId: string | null = null;
  /** User zoom (px per day); null = AUTO-FIT (stretch to the host). */
  let userDayW: number | null = null;

  // ---- day-axis geometry (recomputed per render / layout) ----
  let firstDay = 0;
  let lastDay = 0;
  let totalDays = 1;
  let dayW = MIN_DAY_W;

  const dayX = (day: number): number => (day - firstDay) * dayW;

  // ---- static skeleton: toolbar + axis + body (side labels | scrollable grid) ----
  const root = el("div", { class: "gt-root" });
  const toolbar = el("div", { class: "gt-toolbar", role: "group", "aria-label": "Gantt zoom" });
  const zoomOutBtn = el("button", {
    type: "button",
    class: "gt-zoom-btn",
    title: "Zoom out (smaller days)",
    "aria-label": "Zoom out",
  }, ["−"]);
  const zoomLabel = el("span", { class: "gt-zoom-label", "aria-live": "polite" }, [""]);
  const zoomInBtn = el("button", {
    type: "button",
    class: "gt-zoom-btn",
    title: "Zoom in (larger days)",
    "aria-label": "Zoom in",
  }, ["+"]);
  const fitBtn = el("button", {
    type: "button",
    class: "gt-zoom-btn gt-zoom-fit",
    title: "Fit the schedule to the panel",
    "aria-label": "Fit schedule",
  }, ["Fit"]);
  const applyZoom = (next: number | null): void => {
    userDayW = next;
    zoomLabel.textContent = next == null ? "fit" : `${Math.round(next)}px/d`;
    layout();
  };
  zoomOutBtn.addEventListener("click", () =>
    applyZoom(Math.max(ZOOM_MIN, Math.round((userDayW ?? dayW) - ZOOM_STEP))),
  );
  zoomInBtn.addEventListener("click", () =>
    applyZoom(Math.min(ZOOM_MAX, Math.round((userDayW ?? dayW) + ZOOM_STEP))),
  );
  fitBtn.addEventListener("click", () => applyZoom(null));
  zoomLabel.textContent = "fit";
  toolbar.append(zoomOutBtn, zoomLabel, zoomInBtn, fitBtn);

  const axisLabels = el("div", { class: "gt-axis-labels", "aria-hidden": "true" });
  const axis = el("div", { class: "gt-axis" }, [
    el("div", { class: "gt-axis-spacer" }, [toolbar]),
    el("div", { class: "gt-axis-window" }, [axisLabels]),
  ]);
  const side = el("div", { class: "gt-side" });
  const grid = el("div", { class: "gt-grid" });
  const scroll = el("div", { class: "gt-scroll" }, [grid]);
  const body = el("div", { class: "gt-body" }, [side, scroll]);
  root.append(axis, body);
  host.replaceChildren(root);

  // ---- per-render data snapshot the geometry reads from ----
  const barEls = new Map<string, HTMLElement>();
  const barData = new Map<string, GanttBar>();
  /** phaseId → the sorted unique order values (its rows). */
  const phaseRows = new Map<string, number[]>();
  /** phaseId → the band's pixel height. */
  const phaseHeights = new Map<string, number>();

  const rowIndexOf = (bar: GanttBar): number => {
    const orders = phaseRows.get(bar.phaseId) ?? [];
    const index = orders.indexOf(bar.order);
    return index < 0 ? 0 : index;
  };

  /** Bars are absolutely positioned inside their PHASE BAND (the band is
   * the containing block), so `top` is row-local. */
  const barTop = (rowIndex: number): number =>
    rowIndex * ROW_H + (ROW_H - BAR_H) / 2;

  const positionBarEl = (bar: GanttBar): void => {
    const barEl = barEls.get(bar.id);
    if (!barEl) return;
    const duration = Math.max(bar.endDay, bar.startDay) - bar.startDay + 1;
    barEl.style.left = `${dayX(bar.startDay)}px`;
    barEl.style.width = `${duration * dayW}px`;
    barEl.style.top = `${barTop(rowIndexOf(bar))}px`;
  };

  // ---- rendering ----

  const render = (): void => {
    if (disposed) return;
    // never rebuild while a pointer drag owns live bar geometry
    if (dragSession != null) {
      deferredRender = true;
      return;
    }
    barEls.clear();
    barData.clear();
    phaseRows.clear();
    phaseHeights.clear();

    const phases = ctx.getPhases();
    const bars = ctx.getBars();
    const range = ctx.getDayRange();
    firstDay = Math.trunc(range.firstDay);
    lastDay = Math.max(firstDay, Math.trunc(range.lastDay));
    totalDays = lastDay - firstDay + 1;

    // phase row model (unique sorted orders = the band's rows)
    for (const phase of phases) {
      const orders = [
        ...new Set(bars.filter((b) => b.phaseId === phase.id).map((b) => b.order)),
      ].sort((a, b) => a - b);
      phaseRows.set(phase.id, orders);
      phaseHeights.set(phase.id, Math.max(1, orders.length) * ROW_H);
    }

    side.replaceChildren();
    grid.replaceChildren();
    axisLabels.replaceChildren();

    if (phases.length === 0) {
      grid.appendChild(
        el("div", { class: "gt-empty" }, ["No phases — connect a GanttContext."]),
      );
      requestAnimationFrame(layout);
      return;
    }

    renderSide(phases, bars);
    renderGridLines();
    for (const phase of phases) {
      grid.appendChild(renderPhaseBand(phase, bars));
    }
    renderAxisLabels();

    if (focusBarId != null) {
      const target = barEls.get(focusBarId);
      if (target) requestAnimationFrame(() => target.focus());
    }
    // measure after the DOM is in place (fills narrow hosts)
    requestAnimationFrame(layout);
  };

  /** The fixed label column: one head per phase, spanning its band. */
  const renderSide = (phases: GanttPhase[], bars: GanttBar[]): void => {
    for (const phase of phases) {
      const count = bars.filter((b) => b.phaseId === phase.id).length;
      const head = el("div", {
        class: "gt-phase-head",
        style: `height:${phaseHeights.get(phase.id)}px`,
      });
      const dot = el("span", { class: "gt-phase-dot", "aria-hidden": "true" });
      dot.style.background = phase.color; // data color
      head.append(
        el("div", { class: "gt-phase-top" }, [
          dot,
          el("span", { class: "gt-phase-label" }, [phase.label]),
        ]),
        el("span", { class: "gt-phase-count" }, [
          `${count} task${count === 1 ? "" : "s"}`,
        ]),
      );
      side.appendChild(head);
    }
  };

  /** One faint gridline per day, every 7th major (positioned by layout) —
   *  plus the TODAY marker line (shown when today is in range). */
  const renderGridLines = (): void => {
    for (let day = firstDay; day <= lastDay + 1; day++) {
      const major = day <= lastDay && (day - firstDay) % MAJOR_EVERY === 0;
      grid.appendChild(
        el("div", {
          class: cls("gt-grid-line", major && "gt-grid-line-major"),
          "data-day": String(day),
          "aria-hidden": "true",
        }),
      );
    }
    // the today marker: an accent line across every phase band + a tag
    // on the axis (position/visibility resolved by layout())
    grid.appendChild(
      el("div", {
        class: "gt-today-line",
        title: `Today (D+${todayEpochDay()})`,
        "aria-hidden": "true",
      }),
    );
    axisLabels.appendChild(
      el("div", { class: "gt-today-tag", "aria-hidden": "true" }, ["today"]),
    );
  };

  /** One phase band: the accent edge, its row stack, and its bars. */
  const renderPhaseBand = (phase: GanttPhase, bars: GanttBar[]): HTMLElement => {
    const band = el("div", {
      class: "gt-phase",
      "data-phase-id": phase.id,
      role: "list",
      "aria-label": `${phase.label} phase`,
      style: `height:${phaseHeights.get(phase.id)}px`,
    });
    const accent = el("div", { class: "gt-phase-accent", "aria-hidden": "true" });
    accent.style.background = phase.color; // data color
    band.appendChild(accent);

    const rowCount = Math.max(1, (phaseRows.get(phase.id) ?? []).length);
    for (let i = 0; i < rowCount; i++) {
      const row = el("div", { class: "gt-row", style: `height:${ROW_H}px` });
      band.appendChild(row);
    }

    const selectedBarId = ctx.getSelectedBarId?.() ?? null;
    for (const bar of bars.filter((b) => b.phaseId === phase.id)) {
      const barEl = buildBar(bar, bar.id === selectedBarId);
      band.appendChild(barEl);
      barEls.set(bar.id, barEl);
      barData.set(bar.id, bar);
    }
    return band;
  };

  /** The ruler labels: every 7th day, "Jan 12" + "D+12". */
  const renderAxisLabels = (): void => {
    for (let day = firstDay; day <= lastDay; day += MAJOR_EVERY) {
      const label = el("div", { class: "gt-tick-label", "data-day": String(day) });
      const date = epochDayToDate(day);
      label.append(
        document.createTextNode(
          date.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        ),
        el("span", { class: "gt-tick-day" }, [`D+${day}`]),
      );
      axisLabels.appendChild(label);
    }
  };

  const buildBar = (bar: GanttBar, selected: boolean): HTMLElement => {
    const end = Math.max(bar.endDay, bar.startDay);
    const barEl = el("div", {
      class: cls("gt-bar", selected && "gt-bar-selected"),
      "data-bar-id": bar.id,
      role: "listitem",
      tabindex: "0",
      "aria-selected": selected ? "true" : undefined,
      "aria-label": `Task ${bar.id}, day ${bar.startDay} to day ${end}`,
      title: `${bar.id} · D+${bar.startDay} – D+${end}`,
      style: `height:${BAR_H}px`,
    });
    barEl.style.background = bar.color; // data color

    const content = el("div", { class: "gt-bar-content" });
    if (ctx.barTemplate) {
      // the app's Template renders the bar content (it composes the
      // reusable avatar / badge / marquee components inside)
      ctx.barTemplate.renderTask(bar.id, content);
    } else {
      const label = el("span", { class: "gt-bar-label" }, [
        `${bar.id} · D+${bar.startDay}–D+${end}`,
      ]);
      label.style.color = contrastText(normalizeHexColor(bar.color) ?? bar.color);
      content.appendChild(label);
    }
    barEl.appendChild(content);

    // resize handles (start / end edges) — the original repo's
    const startHandle = el("div", {
      class: "gt-bar-handle gt-handle-start",
      title: `Resize start (day ${bar.startDay})`,
      "aria-hidden": "true",
    });
    const endHandle = el("div", {
      class: "gt-bar-handle gt-handle-end",
      title: `Resize end (day ${end})`,
      "aria-hidden": "true",
    });
    startHandle.style.width = `${HANDLE_W}px`;
    endHandle.style.width = `${HANDLE_W}px`;
    startHandle.addEventListener("mousedown", (e) => beginResize(e, bar, "start"));
    endHandle.addEventListener("mousedown", (e) => beginResize(e, bar, "end"));
    barEl.append(startHandle, endHandle);

    barEl.addEventListener("mousedown", (e) => beginDrag(e, bar));
    barEl.addEventListener("contextmenu", () => ctx.selectBar?.(bar.id));
    barEl.addEventListener("keydown", (e) => onBarKeyDown(e, bar));
    return barEl;
  };

  // ---- geometry pass (fills narrow hosts, repositions everything) ----

  const layout = (): void => {
    if (disposed) return;
    const cw = scroll.clientWidth;
    if (userDayW != null) {
      // USER ZOOM: the day width is exact; the grid scrolls when the
      // zoomed schedule outgrows the host (and simply sits left-aligned
      // with empty space when it is smaller)
      dayW = userDayW;
      const gridW = Math.round(dayW * totalDays);
      grid.style.width = `${gridW}px`;
      axisLabels.style.width = `${gridW}px`;
    } else {
      // AUTO-FIT: stretch day cells to fill the host; scroll once they hit
      // the floor (in the fill branch the grid is exactly the content
      // width, floored so a sub-pixel remainder cannot spawn a scrollbar)
      const fill = cw > 0 && cw / totalDays >= MIN_DAY_W;
      dayW = fill ? cw / totalDays : MIN_DAY_W;
      const gridW = fill ? Math.floor(cw) : MIN_DAY_W * totalDays;
      grid.style.width = `${gridW}px`;
      axisLabels.style.width = `${gridW}px`;
    }

    for (const line of grid.querySelectorAll<HTMLElement>(".gt-grid-line")) {
      const day = Number(line.getAttribute("data-day"));
      if (Number.isFinite(day)) line.style.left = `${dayX(day)}px`;
    }
    for (const label of axisLabels.querySelectorAll<HTMLElement>(".gt-tick-label")) {
      const day = Number(label.getAttribute("data-day"));
      if (Number.isFinite(day)) label.style.left = `${dayX(day)}px`;
    }
    // the TODAY marker (only when today lies inside the visible range)
    const today = todayEpochDay();
    const todayLine = grid.querySelector<HTMLElement>(".gt-today-line");
    const todayTag = axisLabels.querySelector<HTMLElement>(".gt-today-tag");
    const todayVisible = today >= firstDay && today <= lastDay + 1;
    if (todayLine) {
      todayLine.style.display = todayVisible ? "" : "none";
      todayLine.style.left = `${dayX(today)}px`;
    }
    if (todayTag) {
      todayTag.style.display = todayVisible ? "" : "none";
      todayTag.style.left = `${dayX(today)}px`;
    }
    for (const bar of barData.values()) positionBarEl(bar);
  };

  // ---- bar dragging (the sanctioned trackMouseDrag session) ----

  const beginDrag = (e: MouseEvent, bar: GanttBar): void => {
    if (disposed || dragSession != null || (e.button !== 0 && e.button !== 2)) return;
    // selection FIRST (both buttons — a right-click selects for the dock
    // context menu); the re-render is safe: beginDrag re-resolves the
    // bar element afterwards
    ctx.selectBar?.(bar.id);
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection / native drag

    const orders = phaseRows.get(bar.phaseId) ?? [];
    const origRowIdx = rowIndexOf(bar);
    const origStart = bar.startDay;
    const duration = Math.max(bar.endDay, bar.startDay) - bar.startDay;
    const maxStart = Math.max(firstDay, lastDay - duration);
    const startX = e.clientX;
    const startY = e.clientY;
    /** Locked once travel passes the threshold: dominant axis decides. */
    let mode: "time" | "row" | null = null;
    let moved = false;
    let newStart = origStart;
    let pendingOrder: number | null = null;
    // ONE coalesce key per gesture (minted up front, spent on release)
    const key = coalesceKey("gt-move", bar.id);
    const barEl = barEls.get(bar.id);
    barEl?.classList.add("gt-dragging");

    dragSession = trackMouseDrag({
      move: (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!moved) {
          if (Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) {
            return;
          }
          moved = true;
          mode = Math.abs(dx) >= Math.abs(dy) ? "time" : "row";
        }
        if (mode === "time") {
          // snap to whole days; keep the bar inside the visible range
          const deltaDays = Math.round(dx / dayW);
          newStart = Math.min(Math.max(origStart + deltaDays, firstDay), maxStart);
          const newEnd = newStart + duration;
          if (barEl) {
            barEl.style.left = `${dayX(newStart)}px`;
            barEl.style.width = `${(duration + 1) * dayW}px`;
          }
        } else {
          // slide across the phase's rows (live)
          const idx = Math.min(
            Math.max(origRowIdx + Math.round(dy / ROW_H), 0),
            Math.max(0, orders.length - 1),
          );
          if (barEl) barEl.style.top = `${barTop(idx)}px`;
          pendingOrder = orders[idx] ?? bar.order;
        }
      },
      end: () => {
        dragSession = null;
        barEls.get(bar.id)?.classList.remove("gt-dragging");
        if (disposed) return; // torn down mid-gesture: drop everything
        if (moved) {
          if (mode === "time" && newStart !== origStart) {
            ctx.moveBar(bar.id, newStart, newStart + duration, key);
          } else if (mode === "row" && pendingOrder != null && pendingOrder !== bar.order) {
            ctx.reorderBar(bar.id, pendingOrder);
          }
        }
        if (deferredRender) {
          deferredRender = false;
          render();
        }
      },
    });
  };

  // ---- bar RESIZE (drag a start/end edge handle — the original repo's) ----

  const beginResize = (e: MouseEvent, bar: GanttBar, edge: "start" | "end"): void => {
    if (disposed || dragSession != null || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation(); // never also begins a move drag
    ctx.selectBar?.(bar.id);

    const origStart = bar.startDay;
    const origEnd = Math.max(bar.endDay, bar.startDay);
    const startX = e.clientX;
    const key = coalesceKey("gt-resize", bar.id);
    let newStart = origStart;
    let newEnd = origEnd;
    const barEl = barEls.get(bar.id);
    barEl?.classList.add("gt-dragging");

    dragSession = trackMouseDrag({
      move: (ev) => {
        // snap the edge to whole days, clamped to the visible range and
        // to a minimum duration of ONE day
        const deltaDays = Math.round((ev.clientX - startX) / dayW);
        if (edge === "start") {
          newStart = Math.min(Math.max(origStart + deltaDays, firstDay), origEnd);
          newEnd = origEnd;
        } else {
          newEnd = Math.max(Math.min(origEnd + deltaDays, lastDay), origStart);
          newStart = origStart;
        }
        if (barEl) {
          barEl.style.left = `${dayX(newStart)}px`;
          barEl.style.width = `${(newEnd - newStart + 1) * dayW}px`;
        }
      },
      end: (reason) => {
        dragSession = null;
        barEls.get(bar.id)?.classList.remove("gt-dragging");
        if (disposed || reason === "cancel") {
          if (deferredRender) {
            deferredRender = false;
            render();
          }
          return;
        }
        if ((edge === "start" && newStart !== origStart) || (edge === "end" && newEnd !== origEnd)) {
          ctx.moveBar(bar.id, newStart, newEnd, key);
        } else {
          // no-op gesture — restore the authoritative geometry
          positionBarEl(barData.get(bar.id) ?? bar);
        }
        if (deferredRender) {
          deferredRender = false;
          render();
        }
      },
    });
  };

  // ---- keyboard alternative ----

  const onBarKeyDown = (e: KeyboardEvent, bar: GanttBar): void => {
    // don't intercept typing inside template-provided inputs
    const target = e.target;
    if (target instanceof HTMLElement && target.closest("input, textarea, select")) {
      return;
    }
    const duration = Math.max(bar.endDay, bar.startDay) - bar.startDay;
    const maxStart = Math.max(firstDay, lastDay - duration);

    switch (e.key) {
      case "Enter":
      case " ":
        e.preventDefault(); // harmless no-op
        break;
      case "ArrowLeft":
      case "ArrowRight": {
        e.preventDefault();
        const step = e.key === "ArrowRight" ? 1 : -1;
        const newStart = Math.min(Math.max(bar.startDay + step, firstDay), maxStart);
        if (newStart !== bar.startDay) {
          focusBarId = bar.id;
          ctx.moveBar(bar.id, newStart, newStart + duration, coalesceKey("gt-key", bar.id));
        }
        break;
      }
      case "ArrowUp":
      case "ArrowDown": {
        e.preventDefault();
        const orders = phaseRows.get(bar.phaseId) ?? [];
        const idx = orders.indexOf(bar.order);
        const next = e.key === "ArrowDown" ? idx + 1 : idx - 1;
        if (idx >= 0 && next >= 0 && next < orders.length && orders[next] !== bar.order) {
          focusBarId = bar.id;
          ctx.reorderBar(bar.id, orders[next]);
        }
        break;
      }
      default:
        break;
    }
  };

  // ---- scroll sync + responsive relayout ----

  const onScroll = (): void => {
    axisLabels.style.transform = `translateX(${-scroll.scrollLeft}px)`;
    // keep the fixed phase-label column aligned when the grid scrolls
    // vertically too (overflow:hidden boxes scroll programmatically)
    side.scrollTop = scroll.scrollTop;
  };
  scroll.addEventListener("scroll", onScroll);

  let relayoutQueued = false;
  const queueRelayout = (): void => {
    if (relayoutQueued || disposed) return;
    relayoutQueued = true;
    requestAnimationFrame(() => {
      relayoutQueued = false;
      layout();
    });
  };
  const observer =
    typeof ResizeObserver !== "undefined" ? new ResizeObserver(queueRelayout) : null;
  observer?.observe(scroll);

  // track the focused bar so re-renders restore focus
  root.addEventListener("focusin", (e) => {
    const target = e.target;
    const barEl = target instanceof Element ? target.closest("[data-bar-id]") : null;
    focusBarId = barEl?.getAttribute("data-bar-id") ?? null;
  });

  // ---- lifecycle ----

  const unsubscribe = ctx.onStateChange(render);
  render();

  return () => {
    disposed = true;
    dragSession?.cancel();
    dragSession = null;
    unsubscribe();
    observer?.disconnect();
    scroll.removeEventListener("scroll", onScroll);
    host.replaceChildren();
  };
}
