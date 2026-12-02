/**
 * Reusable UI (vanilla) — Period Calendar Context
 * ==================================================
 * The UI Integration Contract for the PERIOD MARKING CALENDAR — a
 * month-grid calendar where PERIODS (start day, end day + a color) tint
 * their day ranges. Periods may NEST or INTERSECT (a day cell can carry
 * several periods' tints) and SINGLE DAYS can carry an ICON marker that
 * replaces the day number.
 *
 * The component owns the month grid, the month navigation (local view
 * state), weekday headers, today's highlight, the period tint layers AND
 * the direct-manipulation gestures (day selection, day-range dragging,
 * period move/resize drags, day-marker cycling); the app owns the period
 * data + what every gesture MEANS (each edit hook below is OPTIONAL —
 * a context that omits one simply disables that gesture).
 *
 * Days are integers counted from the app's EPOCH (day 0) — the same axis
 * the gantt uses; the component converts to year/month/day for display
 * (epoch = 2026-01-01, UTC).
 *
 * Architecture position: shared/reusable-ui/vanilla/calendar (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04 §12.
 */

/** One marked period: every day in [startDay, endDay] (inclusive) tints
 * with `color`. Periods may overlap/intersect — intersecting days layer
 * their tints (the component decides the layering, e.g. a diagonal split
 * or stacked bands). */
export interface CalendarPeriod {
  id: string;
  label: string;
  startDay: number;
  endDay: number;
  /** Tint color ("#rrggbb"). */
  color: string;
}

/** The period-calendar contract. */
export interface PeriodCalendarContext {
  /** All periods (fresh clone per read; may overlap). */
  getPeriods(): CalendarPeriod[];
  /** Single-day ICON markers: epoch-day → icon id (replaces the day
   * number in that cell). The component owns the glyph rendering. */
  getDayIcons(): Record<number, string>;
  /** Periods or day icons changed (edits, undo/redo). */
  onStateChange(cb: () => void): () => void;
  /** The user clicked a day cell (null = no-op when the app doesn't care). */
  selectDay?(day: number): void;
  /** The user clicked a period's band (its label row). */
  selectPeriod?(id: string): void;
  /** The app's CURRENTLY SELECTED period (rendered with a selection ring);
   *  when the id CHANGES, the calendar navigates to its month (reveal). */
  getSelectedPeriodId?(): string | null;
  /** The app's CURRENTLY SELECTED day (rendered highlighted). */
  getSelectedDay?(): number | null;
  /** The user dragged a range of empty days and released — create a new
   *  period over [startDay, endDay] (inclusive). Absent = creating is
   *  disabled (day-range drags only select). */
  createPeriod?(startDay: number, endDay: number): void;
  /** The user dragged an existing period (move) or one of its end caps
   *  (resize) — one coalesced write per gesture (one undo step). */
  movePeriod?(id: string, startDay: number, endDay: number, coalesceKey?: string): void;
  /** The user Alt+clicked a day — set its icon marker (`iconId` from the
   *  component's glyph cycle) or clear it (null). Absent = marker editing
   *  is disabled. */
  setDayMarker?(day: number, iconId: string | null): void;
}

/** The epoch the calendar's day numbers count from (2026-01-01 UTC). */
export const CALENDAR_EPOCH_UTC = Date.UTC(2026, 0, 1);

/** Convert a Date (UTC) to an epoch-day index. */
export function dateToEpochDay(date: Date): number {
  return Math.floor((date.getTime() - CALENDAR_EPOCH_UTC) / 86400000);
}

/** Convert an epoch-day index to a UTC Date. */
export function epochDayToDate(day: number): Date {
  return new Date(CALENDAR_EPOCH_UTC + day * 86400000);
}
