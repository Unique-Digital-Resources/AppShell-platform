/**
 * Team-Task Domain Foundation — Type Model
 * ============================================
 * Headless PRODUCT-TASK & TEAMS MANAGEMENT domain (the "team-task"
 * environment): team USERS (with ROLES — the badges), task PHASES (the
 * gantt bands) and TASKS (title, long description, priority — the kanban
 * lanes, phase + order + period — the gantt bars/calendar periods,
 * assignees — the avatars, and a period color).
 *
 * Days: `startDay`/`endDay` are inclusive integers counted from the app's
 * epoch (2026-01-01 UTC — see the calendar context's CALENDAR_EPOCH_UTC);
 * the calendar, the gantt and this model share one day axis.
 *
 * Follows the domain-foundation conventions (mirrors color / audio):
 *   - Stable, opaque counter-issued ids ("tu{n}" users, "tr{n}" roles,
 *     "ph{n}" phases, "tk{n}" tasks).
 *   - Operations are value-type discriminated unions applied through
 *     `applyTeamTaskOperation` (clone → mutate → normalize → validate).
 *   - Outcomes carry inverse data for undo. NO DOM, no rendering.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

/** Task priority — the kanban lanes, urgent first. */
export type TaskPriority = "urgent" | "high" | "medium" | "low";

/** The priority lane order (index 0 = leftmost / most urgent). */
export const TASK_PRIORITY_ORDER: readonly TaskPriority[] = ["urgent", "high", "medium", "low"];

/** One TEAM USER (an avatar: name + stable color + roles). */
export interface TeamUser {
  /** Stable opaque id, e.g. "tu1". */
  id: string;
  name: string;
  /** Avatar color, canonical "#rrggbb". */
  color: string;
  /** Role ids the user carries (must reference existing roles). */
  roleIds: string[];
}

/** One ROLE — a user's discipline (the badges: digital art, dev,
 *  management, …). */
export interface TaskRole {
  id: string;
  label: string;
  /** Badge color, canonical "#rrggbb". */
  color: string;
}

/** One PHASE — the gantt's row bands. */
export interface TaskPhase {
  id: string;
  label: string;
  /** Band color, canonical "#rrggbb". */
  color: string;
}

/** One TASK. */
export interface TeamTask {
  id: string;
  title: string;
  /** The LONG description (the marquee). */
  description: string;
  priority: TaskPriority;
  /** The phase the task belongs to (must reference an existing phase). */
  phaseId: string;
  /** Order within the phase (0 first; gaps allowed — normalization
   *  compacts them). */
  order: number;
  /** Inclusive period start (epoch days). */
  startDay: number;
  /** Inclusive period end (>= startDay). */
  endDay: number;
  /** Assignee user ids (must reference existing users). */
  assigneeIds: string[];
  /** Period color, canonical "#rrggbb" (calendar tint / gantt bar). */
  color: string;
}

/** Engine state. */
export interface TeamTaskState {
  users: TeamUser[];
  roles: TaskRole[];
  phases: TaskPhase[];
  tasks: TeamTask[];
  /** MANUAL day markers for the period calendar: epoch-day (as a string
   *  key) → icon id (an opaque UI glyph id such as "star"/"flag" — the
   *  foundation treats it as an opaque 1–24 char token). Layered ON TOP
   *  of the derived per-task start-day icons by the app. */
  dayMarkers: Record<string, string>;
  /** Monotonic id counter, part of state. */
  nextId: number;
}

/** Defensive caps. */
export const MAX_TEAM_USERS = 256;
export const MAX_TEAM_ROLES = 64;
export const MAX_TASK_PHASES = 64;
export const MAX_TEAM_TASKS = 2048;

/** Defensive cap for a task's long description (normalization truncates
 *  beyond this; parity with the table-grid cell-text cap). */
export const MAX_TASK_DESCRIPTION = 4096;
/** Defensive cap on manual day markers. */
export const MAX_DAY_MARKERS = 4096;
/** Max length of a day-marker icon id (opaque UI token). */
export const MAX_DAY_MARKER_ICON = 24;
