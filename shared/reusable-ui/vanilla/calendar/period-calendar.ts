/**
 * Reusable UI (vanilla) — Period Marking Calendar
 * ================================================
 * A month-grid calendar where PERIODS (inclusive [startDay, endDay] epoch-day
 * ranges, each with a color) tint their days, and single days can carry an
 * ICON marker that replaces the day number. Design informed by the reference
 * repo's calendar (6x7 Sunday-start month matrix, dimmed spillover days,
 * today highlight, prev/next/Today navigation) and periodic-range (colored
 * value ranges + markers on a track) components.
 *
 * INTERACTIVITY (the direct-manipulation layer — every gesture is enabled
 * only when the context provides the matching hook):
 *   - day click ............ selects the day (ctx.selectDay + highlight)
 *   - day Alt+click ........ cycles the day's ICON marker (ctx.setDayMarker:
 *                            none → star → heart → … → check → none)
 *   - drag across days ..... live range preview → ctx.createPeriod(min, max)
 *   - drag a period band ... moves the whole period (ctx.movePeriod)
 *   - drag a band's END .... resizes that end (ctx.movePeriod, one coalesce
 *                            key per gesture = one undo step)
 *   - band click ........... selects the period (ctx.selectPeriod + ring);
 *                            right-click also selects (context-menu reveal)
 *
 * The VIEW anchors to the DATA: on mount the viewed month is today's when
 * any period is near today, else the nearest period's month (a document
 * whose periods all live in January must not open on an empty November).
 * When the app's SELECTED PERIOD id changes (revealed from another dock),
 * the calendar navigates to that period's month.
 *
 * Layering model for days carrying MULTIPLE periods:
 *   - 1–3 periods → horizontal split-bands stacked in the cell's bottom band
 *     zone (each band = one period color, full cell width, flush with the
 *     cell edges so consecutive days of the same period read as ONE
 *     continuous range; the range's first/last day rounds off as caps);
 *   - 4+ periods → the band zone becomes a striped block (a data-driven
 *     inline repeating-linear-gradient of every period color) with one
 *     transparent hit strip per period, so each period stays clickable.
 * Bands are sorted by (startDay asc, endDay desc) so a NESTING period keeps
 * a stable slot across its days.
 *
 * The component owns presentation + the viewed month + its gesture state
 * (local closures — NOT domain state); the app owns periods/icons/selection
 * through the `PeriodCalendarContext`. Day math is epoch-day based (day 0 =
 * 2026-01-01 UTC — helpers from ./context).
 *
 * Architecture position: shared/reusable-ui/vanilla/calendar (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04 §12.
 */

import "../styles/calendar.css";
import { hexLuminance } from "@shared/domain-foundation";
import {
  dateToEpochDay,
  epochDayToDate,
  type CalendarPeriod,
  type PeriodCalendarContext,
} from "./context";
import { el, cls, trackMouseDrag, type MouseDragSession } from "../docking/dom";

// --------------------------------------------------------------------------
// Icons (inline SVG glyphs — the component's own day-marker glyph set)
// --------------------------------------------------------------------------

/** Day-icon glyph set: epoch-day icon ids from `getDayIcons()` map here.
 * Unknown ids fall back to `DAY_ICON_DOT`. */
const DAY_ICON_SVGS: Record<string, string> = {
  star: `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/></svg>`,
  heart: `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 13.8C4.2 11.2 1.8 8.9 1.8 6.3 1.8 4.4 3.2 3 4.9 3c1.2 0 2.3.6 3.1 1.7C8.8 3.6 9.9 3 11.1 3c1.7 0 3.1 1.4 3.1 3.3 0 2.6-2.4 4.9-6.2 7.5z"/></svg>`,
  check: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 8.6l3.4 3.4 7-8.2"/></svg>`,
  flag: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 1.8v12.4"/><path d="M3.5 2.6h8.6l-1.7 3 1.7 3H3.5z" fill="currentColor" stroke="none"/></svg>`,
  bolt: `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M9.2 1.5L3.3 9h3.4l-1 5.5L12.7 7H9.4z"/></svg>`,
  note: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 11.8V3.6l7-1.6v8"/><circle cx="4" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="11" cy="10.2" r="2" fill="currentColor" stroke="none"/></svg>`,
};

/** Fallback glyph for unknown icon ids — a plain dot. */
const DAY_ICON_DOT = `<svg viewBox="0 0 16 16" fill="currentColor"><circle cx="8" cy="8" r="3.2"/></svg>`;

/** The Alt+click marker cycle (… → check → CLEARED → star → …). */
const MARKER_CYCLE = ["star", "heart", "flag", "bolt", "note", "check"] as const;

const ICON_PREV = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.2L5.2 8l4.8 4.8"/></svg>`;
const ICON_NEXT = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.2L10.8 8 6 12.8"/></svg>`;

// --------------------------------------------------------------------------
// Constants & pure helpers
// --------------------------------------------------------------------------

/** Sunday-start week (the reference calendar's default `weekStart: 0`). */
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const WEEKDAY_LONG = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** Always 6 week rows → a stable grid height (42 cells), like the reference. */
const GRID_WEEKS = 6;

/** Max periods rendered as solid split-bands before switching to stripes. */
const MAX_BANDS = 3;

/** How far from today a period may sit before the view anchors to the data
 * instead (± this many days counts as "near today"). */
const ANCHOR_NEAR_DAYS = 45;

/** The user's LOCAL today mapped onto the calendar's UTC epoch-day axis. */
function todayEpochDay(): number {
  const now = new Date();
  return dateToEpochDay(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

/** Short "Feb 3" label for one epoch day. */
function shortDayLabel(day: number): string {
  const date = epochDayToDate(day);
  return `${MONTH_NAMES[date.getUTCMonth()].slice(0, 3)} ${date.getUTCDate()}`;
}

/** Mint a per-gesture coalesce key (one undo step per drag). */
function coalesceKey(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Mount the period-marking calendar into `host`. Returns a dispose function
 * that unsubscribes from the context, cancels any drag and removes ALL
 * created DOM (every listener lives on nodes inside the removed tree).
 */
export function mountPeriodCalendar(
  ctx: PeriodCalendarContext,
  host: HTMLElement,
): () => void {
  let disposed = false;
  let dragSession: MouseDragSession | null = null;
  let deferredRender = false;

  // ---- local VIEW state (closures — never domain state) ----
  /** The last day the user selected in THIS component (the navigation
   * anchor: "current selection or today"). Null until a day is clicked. */
  let lastSelectedDay: number | null = null;
  /** The currently viewed month (UTC year + month index). */
  let viewYear: number;
  let viewMonth: number;
  /** The selected-period id last seen (reveal navigation fires on CHANGE). */
  let lastSeenSelectedPeriod: string | null = null;

  /** The anchor day for the initial view: today when any period is NEAR
   *  today, else the nearest period edge — a document whose periods all
   *  live in January must not open on an empty November grid. */
  const dataAnchorDay = (): number => {
    const today = todayEpochDay();
    const periods = ctx.getPeriods();
    if (periods.length === 0) return today;
    const minStart = Math.min(...periods.map((p) => p.startDay));
    const maxEnd = Math.max(...periods.map((p) => p.endDay));
    if (today >= minStart - ANCHOR_NEAR_DAYS && today <= maxEnd + ANCHOR_NEAR_DAYS) return today;
    return today < minStart ? minStart : Math.max(maxEnd, minStart);
  };

  {
    const anchor = epochDayToDate(dataAnchorDay());
    viewYear = anchor.getUTCFullYear();
    viewMonth = anchor.getUTCMonth();
  }

  // ---- persistent DOM shell (built once; only the grid re-renders) ----
  const root = el("div", { class: "pc-root" });
  const header = el("div", { class: "pc-header" });
  const titleEl = el("span", { class: "pc-title", "aria-live": "polite" });
  const nav = el("div", { class: "pc-nav", role: "group", "aria-label": "Month navigation" });

  const prevBtn = el("button", {
    type: "button",
    class: "pc-nav-btn",
    title: "Previous month",
    "aria-label": "Previous month",
  });
  prevBtn.innerHTML = ICON_PREV;
  prevBtn.addEventListener("click", () => {
    viewMonth -= 1;
    if (viewMonth < 0) {
      viewMonth = 11;
      viewYear -= 1;
    }
    render();
  });

  const todayBtn = el("button", { type: "button", class: "pc-today-btn" }, ["Today"]);
  todayBtn.addEventListener("click", () => {
    const today = epochDayToDate(todayEpochDay());
    viewYear = today.getUTCFullYear();
    viewMonth = today.getUTCMonth();
    render();
  });

  const nextBtn = el("button", {
    type: "button",
    class: "pc-nav-btn",
    title: "Next month",
    "aria-label": "Next month",
  });
  nextBtn.innerHTML = ICON_NEXT;
  nextBtn.addEventListener("click", () => {
    viewMonth += 1;
    if (viewMonth > 11) {
      viewMonth = 0;
      viewYear += 1;
    }
    render();
  });

  nav.append(prevBtn, todayBtn, nextBtn);
  header.append(titleEl, nav);

  const body = el("div", { class: "pc-body" });
  const weekdays = el("div", { class: "pc-weekdays", role: "row", "aria-hidden": "true" });
  for (const label of WEEKDAY_SHORT) {
    weekdays.appendChild(el("div", { class: "pc-weekday", role: "columnheader" }, [label]));
  }
  const grid = el("div", {
    class: "pc-grid",
    role: "grid",
    "aria-label": "Period calendar",
  });
  body.append(weekdays, grid);
  root.append(header, body);

  /** The interaction hint line (only the enabled gestures are listed). */
  const hints: string[] = [];
  if (ctx.createPeriod) hints.push("drag days to add a period");
  if (ctx.movePeriod) hints.push("drag bands to move · ends to resize");
  if (ctx.setDayMarker) hints.push("Alt+click a day to mark it");
  if (hints.length > 0) {
    root.appendChild(el("div", { class: "pc-hint", "aria-hidden": "true" }, [hints.join("  ·  ")]));
  }

  /** The floating range chip shown during create/move/resize drags. */
  const dragChip = el("div", { class: "pc-drag-chip", "aria-hidden": "true" });
  dragChip.style.display = "none";
  host.replaceChildren(root);

  // ---- drag state (one gesture at a time) ----

  type DragState =
    | { kind: "range"; anchorDay: number; moved: boolean }
    | {
        kind: "period";
        periodId: string;
        mode: "move" | "resize-start" | "resize-end";
        origStart: number;
        origEnd: number;
        preview: { start: number; end: number };
        moved: boolean;
      };

  let dragState: DragState | null = null;

  /** The calendar cell under a viewport point (null outside the grid). */
  const dayFromPoint = (x: number, y: number): number | null => {
    const target = document.elementFromPoint(x, y);
    const cell = target instanceof Element ? target.closest<HTMLElement>(".pc-cell") : null;
    if (!cell) return null;
    const day = Number(cell.dataset.day);
    return Number.isFinite(day) ? day : null;
  };

  /** The [min, max] day range currently covered by the preview (null = none). */
  const previewRange = (): { start: number; end: number } | null => {
    const ds = dragState;
    if (ds == null) return null;
    if (ds.kind === "range") {
      return ds.moved ? { start: ds.anchorDay, end: ds.anchorDay } : null;
    }
    return ds.moved ? ds.preview : null;
  };

  /** Apply/clear the live preview highlight + range chip (idempotent —
   *  called after every render too, so a re-render never wipes it). */
  const applyPreview = (clientX?: number, clientY?: number): void => {
    grid.querySelectorAll(".pc-cell-drag").forEach((n) => n.classList.remove("pc-cell-drag"));
    const range = previewRange();
    if (range == null) {
      dragChip.style.display = "none";
      return;
    }
    const start = Math.min(range.start, range.end);
    const end = Math.max(range.start, range.end);
    for (const cell of grid.querySelectorAll<HTMLElement>(".pc-cell")) {
      const day = Number(cell.dataset.day);
      if (day >= start && day <= end) cell.classList.add("pc-cell-drag");
    }
    // the chip follows the pointer
    const days = end - start + 1;
    const ds = dragState;
    const verb =
      ds != null && (ds.kind === "range" || (ds.kind === "period" && ds.periodId === "__create__"))
        ? "Add period"
        : ds?.kind === "period" && ds.mode !== "move"
          ? "Resize"
          : "Move";
    dragChip.textContent = `${verb}: ${shortDayLabel(start)} – ${shortDayLabel(end)} · ${days} day${days === 1 ? "" : "s"}`;
    dragChip.style.display = "block";
    if (clientX != null && clientY != null) {
      dragChip.style.left = `${clientX + 12}px`;
      dragChip.style.top = `${clientY - 30}px`;
    }
  };

  // ---- rendering ----

  /** Deterministic band order: earlier starts first, longer (nesting)
   *  ranges before shorter ones — stable across a period's days. */
  const coveringPeriods = (periods: CalendarPeriod[], day: number): CalendarPeriod[] =>
    periods
      .filter((p) => p.startDay <= day && day <= p.endDay)
      .sort(
        (a, b) =>
          a.startDay - b.startDay ||
          b.endDay - a.endDay ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );

  /** Build the band zone for one day cell. */
  const renderBands = (
    periods: CalendarPeriod[],
    day: number,
    selectedPeriodId: string | null,
  ): HTMLElement => {
    const bands = el("div", { class: "pc-cell-bands" });
    if (periods.length <= MAX_BANDS) {
      for (const period of periods) {
        const isStart = day === period.startDay;
        const isEnd = day === period.endDay;
        const band = el("div", {
          class: cls(
            "pc-band",
            isStart && "pc-band-start",
            isEnd && "pc-band-end",
            period.id === selectedPeriodId && "pc-band-selected",
            ctx.movePeriod && (isStart || isEnd || periods.length === 1) && "pc-band-grab",
          ),
          title: period.label,
        });
        band.style.background = period.color; // data-driven color (inline)
        if (period.id === selectedPeriodId) {
          band.style.borderColor = period.color;
        }
        attachBandGestures(band, period, day, isStart ? "start" : isEnd ? "end" : "none");
        // bonus: a subtle label on the period's first day — only when the
        // day carries a single period (the one band is tall enough to host)
        if (periods.length === 1 && isStart) {
          const label = el("span", { class: "pc-band-label" }, [period.label]);
          // contrast-aware text color — pure helper from domain-foundation
          label.style.color = hexLuminance(period.color) > 0.55 ? "#101014" : "#ffffff";
          attachBandGestures(label, period, day, "none");
          band.appendChild(label);
        }
        bands.appendChild(band);
      }
    } else {
      // 4+ periods: striped zone (inline gradient of ALL period colors) +
      // one transparent hit strip per period (each still selects its period)
      bands.classList.add("pc-cell-bands-many");
      let offset = 0;
      const stops = periods.map((p) => {
        const stop = `${p.color} ${offset}px ${offset + 5}px`;
        offset += 5;
        return stop;
      });
      bands.style.background = `repeating-linear-gradient(-45deg, ${stops.join(", ")})`;
      bands.title = periods.map((p) => p.label).join(" · ");
      for (const period of periods) {
        const strip = el("div", {
          class: cls("pc-strip", period.id === selectedPeriodId && "pc-band-selected"),
          title: period.label,
        });
        attachBandGestures(strip, period, day, "none");
        bands.appendChild(strip);
      }
    }
    return bands;
  };

  const render = (): void => {
    if (disposed) return;
    // never rebuild while a drag owns live preview geometry — the drag is
    // document-level (safe), but the preview classes must survive: defer
    // renders to drag end and re-apply the preview afterwards
    if (dragSession != null) {
      deferredRender = true;
      return;
    }

    const periods = ctx.getPeriods();
    const dayIcons = ctx.getDayIcons();
    const today = todayEpochDay();
    const selectedDay = ctx.getSelectedDay?.() ?? lastSelectedDay;
    const selectedPeriodId = ctx.getSelectedPeriodId?.() ?? null;

    // REVEAL NAVIGATION (BEFORE the title is written — the title must match
    // the grid this render paints): a (newly) selected period outside the
    // viewed month navigates the view to its start month. Only for
    // CROSS-DOCK reveals — a local day click keeps the view (the app's day
    // selection is null exactly when the selection came from another dock;
    // the calendar's own band clicks already sit in the viewed month).
    if (selectedPeriodId !== lastSeenSelectedPeriod) {
      lastSeenSelectedPeriod = selectedPeriodId;
      const daySelection = ctx.getSelectedDay != null ? ctx.getSelectedDay() : null;
      const revealed = periods.find((p) => p.id === selectedPeriodId);
      if (revealed && daySelection == null) {
        const start = epochDayToDate(Math.min(revealed.startDay, revealed.endDay));
        viewYear = start.getUTCFullYear();
        viewMonth = start.getUTCMonth();
      }
    }

    titleEl.textContent = `${MONTH_NAMES[viewMonth]} ${viewYear}`;

    // first cell of the matrix: the Sunday on/before the 1st of the month
    const firstOfMonth = new Date(Date.UTC(viewYear, viewMonth, 1));
    const gridStartDay = dateToEpochDay(firstOfMonth) - firstOfMonth.getUTCDay();

    grid.replaceChildren();
    for (let week = 0; week < GRID_WEEKS; week++) {
      const row = el("div", { class: "pc-week", role: "row" });
      for (let dow = 0; dow < 7; dow++) {
        const day = gridStartDay + week * 7 + dow;
        const date = epochDayToDate(day);
        const year = date.getUTCFullYear();
        const month = date.getUTCMonth();
        const dateNum = date.getUTCDate();
        const inMonth = month === viewMonth;
        const isToday = day === today;
        const isSelectedDay = day === selectedDay;

        const covering = coveringPeriods(periods, day);

        const cell = el("div", {
          class: cls(
            "pc-cell",
            !inMonth && "pc-cell-out",
            isSelectedDay && "pc-cell-selected",
          ),
          "data-day": String(day),
          role: "gridcell",
        });

        // the day button: full-cell hit area, icon marker OR day number
        const hit = el("button", {
          type: "button",
          class: cls("pc-hit", isToday && "pc-cell-today"),
          "aria-label": `${WEEKDAY_LONG[date.getUTCDay()]}, ${MONTH_NAMES[month]} ${dateNum}, ${year}`,
          "aria-current": isToday ? "date" : undefined,
          "aria-selected": isSelectedDay ? "true" : undefined,
          title: covering.length > 0 ? covering.map((p) => p.label).join(" · ") : undefined,
        });
        const iconId = dayIcons[day];
        if (iconId !== undefined) {
          const glyph = el("span", { class: "pc-cell-icon", "aria-hidden": "true" });
          glyph.innerHTML = DAY_ICON_SVGS[iconId] ?? DAY_ICON_DOT;
          hit.appendChild(glyph);
        } else {
          hit.appendChild(el("span", { class: "pc-cell-num" }, [String(dateNum)]));
        }
        hit.addEventListener("click", (e) => {
          // Alt+click cycles the day's icon marker (when the app allows it)
          if (e.altKey && ctx.setDayMarker) {
            e.preventDefault();
            e.stopPropagation();
            cycleDayMarker(day, iconId);
            return;
          }
          lastSelectedDay = day;
          ctx.selectDay?.(day);
        });
        hit.addEventListener("mousedown", (e) => onDayMouseDown(e, day));
        cell.appendChild(hit);

        if (covering.length > 0) {
          cell.appendChild(renderBands(covering, day, selectedPeriodId));
        }
        row.appendChild(cell);
      }
      grid.appendChild(row);
    }
  };

  /** Alt+click marker cycling: none → star → … → check → none. */
  const cycleDayMarker = (day: number, currentIcon: string | undefined): void => {
    if (!ctx.setDayMarker) return;
    const index = currentIcon != null ? MARKER_CYCLE.indexOf(currentIcon as (typeof MARKER_CYCLE)[number]) : -1;
    if (index < 0 || index === MARKER_CYCLE.length - 1) {
      ctx.setDayMarker(day, index < 0 ? MARKER_CYCLE[0] : null);
    } else {
      ctx.setDayMarker(day, MARKER_CYCLE[index + 1]);
    }
  };

  // ---- gesture: drag across empty days → create a period ----

  const onDayMouseDown = (e: MouseEvent, day: number): void => {
    if (e.button !== 0 || disposed || dragSession != null) return;
    if (!ctx.createPeriod) return; // plain clicks still select (click event)
    e.preventDefault(); // no text selection during the range drag

    dragState = { kind: "range", anchorDay: day, moved: false };
    dragChip.remove();
    root.appendChild(dragChip);
    let range: { start: number; end: number } | null = null;

    dragSession = trackMouseDrag({
      move: (ev) => {
        const over = dayFromPoint(ev.clientX, ev.clientY);
        const ds = dragState;
        if (ds == null || ds.kind !== "range" || over == null) return;
        if (over !== ds.anchorDay) ds.moved = true;
        if (ds.moved) {
          range = { start: Math.min(ds.anchorDay, over), end: Math.max(ds.anchorDay, over) };
          // a live create preview reuses the period-preview plumbing
          dragState = { ...ds, moved: true };
          applyPreviewForRange(range, ev.clientX, ev.clientY);
        }
      },
      end: (reason) => {
        dragSession = null;
        const ds = dragState;
        dragState = null;
        clearPreview();
        if (disposed || reason === "cancel" || ds == null) {
          flushDeferred();
          return;
        }
        if (ds.kind === "range" && ds.moved && range != null && ctx.createPeriod) {
          ctx.createPeriod(Math.min(range.start, range.end), Math.max(range.start, range.end));
        }
        flushDeferred();
      },
    });
  };

  /** Paint an arbitrary live range (create drags) + position the chip. */
  const applyPreviewForRange = (range: { start: number; end: number }, x: number, y: number): void => {
    // reuse applyPreview's painting by stashing the range in a fake state
    const backup = dragState;
    dragState = {
      kind: "period",
      periodId: "__create__",
      mode: "move",
      origStart: range.start,
      origEnd: range.end,
      preview: { ...range },
      moved: true,
    };
    applyPreview(x, y);
    dragState = backup;
  };

  const clearPreview = (): void => {
    grid.querySelectorAll(".pc-cell-drag").forEach((n) => n.classList.remove("pc-cell-drag"));
    dragChip.style.display = "none";
    dragChip.remove();
  };

  const flushDeferred = (): void => {
    if (deferredRender) {
      deferredRender = false;
      render();
    }
  };

  // ---- gesture: drag a band → move the period / drag an end → resize ----

  const attachBandGestures = (
    target: HTMLElement,
    period: CalendarPeriod,
    day: number,
    cap: "none" | "start" | "end",
  ): void => {
    target.addEventListener("mousedown", (e) => {
      // plain left click = select; right click selects too (context-menu
      // reveal from another dock); both stopPropagation (never the day)
      if (e.button !== 0 && e.button !== 2) return;
      e.stopPropagation();
      ctx.selectPeriod?.(period.id);
      if (e.button !== 0 || disposed || dragSession != null || !ctx.movePeriod) return;
      e.preventDefault();

      const mode: "move" | "resize-start" | "resize-end" =
        cap === "start" ? "resize-start" : cap === "end" ? "resize-end" : "move";
      const origStart = Math.min(period.startDay, period.endDay);
      const origEnd = Math.max(period.startDay, period.endDay);
      /** Where inside the period the grab happened (days from the start) —
       *  keeps the bar under the cursor while moving. */
      const grabOffset = Math.max(0, Math.min(origEnd - origStart, day - origStart));
      const key = coalesceKey("pc-move");
      dragChip.remove();
      root.appendChild(dragChip);

      const state: Extract<DragState, { kind: "period" }> = {
        kind: "period",
        periodId: period.id,
        mode,
        origStart,
        origEnd,
        preview: { start: origStart, end: origEnd },
        moved: false,
      };
      dragState = state;

      dragSession = trackMouseDrag({
        move: (ev) => {
          const over = dayFromPoint(ev.clientX, ev.clientY);
          if (over == null) return;
          let start = origStart;
          let end = origEnd;
          if (mode === "move") {
            // the pointer keeps its grab offset inside the period
            start = over - grabOffset;
            end = start + (origEnd - origStart);
          } else if (mode === "resize-start") {
            start = Math.min(over, origEnd);
            end = origEnd;
          } else {
            start = origStart;
            end = Math.max(over, origStart);
          }
          if (start !== state.preview.start || end !== state.preview.end) {
            state.moved = true;
            state.preview = { start, end };
            applyPreview(ev.clientX, ev.clientY);
          }
        },
        end: (reason) => {
          dragSession = null;
          dragState = null;
          clearPreview();
          if (disposed || reason === "cancel" || !state.moved) {
            flushDeferred();
            return;
          }
          ctx.movePeriod?.(
            state.periodId,
            Math.min(state.preview.start, state.preview.end),
            Math.max(state.preview.start, state.preview.end),
            key,
          );
          flushDeferred();
        },
      });
    });
  };

  const unsubscribe = ctx.onStateChange(render);
  render();

  return () => {
    disposed = true;
    dragSession?.cancel();
    dragSession = null;
    unsubscribe();
    host.replaceChildren();
  };
}
