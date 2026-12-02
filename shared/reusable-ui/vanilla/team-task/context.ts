/**
 * Reusable UI (vanilla) — TeamTask View Contexts
 * =================================================
 * The UI Integration Contracts for the TEAM-TASK family of reusable
 * components (the app's "TeamTask" Template and the editors that render it):
 *
 *   - VIEW MODELS — `TeamUserView` / `TaskRoleView` / `TaskPhaseView` /
 *     `TeamTaskView`: the JSON-safe shapes the app feeds every component
 *     (users = avatars, roles = badges, phases = gantt bands, tasks = the
 *     cards/bars/periods).
 *   - `TeamTaskCardTemplate` — the Template hook the kanban + gantt call to
 *     render ONE task's content (the app composes the reusable avatar /
 *     badge / marquee components inside it — structure vs. specialization).
 *   - `KanbanContext` — the kanban board contract (columns = task
 *     PRIORITIES; drag between columns re-prioritizes).
 *   - `GanttContext` — the gantt chart contract (phases = row bands; bars =
 *     tasks with order + period).
 *
 * The reusable components (avatar, badge, marquee, kanban, gantt) never
 * touch the domain engine or the application — only these contracts.
 *
 * Architecture position: shared/reusable-ui/vanilla/team-task (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2 (UI Manager
 * connects actions to visual surfaces), §14; docs/04 §12 (UI Interaction
 * Lifecycle), §18 (UI Integration Contract).
 */

// ─── View models (the app's TeamTask data as components render it) ──────────

/** One TEAM USER — avatars render from this (initials + stable color);
 * overlay avatars stack several. */
export interface TeamUserView {
  id: string;
  name: string;
  /** Stable avatar color ("#rrggbb"). */
  color: string;
  /** Role ids the user carries (badges render from the role registry). */
  roleIds: string[];
}

/** One ROLE (a user's discipline — digital art, dev, management, …) —
 * badges render from this. */
export interface TaskRoleView {
  id: string;
  label: string;
  color: string;
}

/** One PHASE — the gantt's row bands (tasks group inside their phase). */
export interface TaskPhaseView {
  id: string;
  label: string;
  color: string;
}

/** Task priority — the kanban's columns (urgent → low). */
export type TaskPriority = "urgent" | "high" | "medium" | "low";

/** One TASK — the card (kanban) / bar (gantt) / period (calendar) the
 * template renders. `startDay`/`endDay` are inclusive days counted from the
 * app's epoch (day 0), so the calendar and gantt share one day axis. */
export interface TeamTaskView {
  id: string;
  title: string;
  /** The long description — the marquee text. */
  description: string;
  priority: TaskPriority;
  phaseId: string;
  /** Order within the phase (gantt rows; kanban cards in a column). */
  order: number;
  startDay: number;
  endDay: number;
  assigneeIds: string[];
  /** The period color (calendar day tint / gantt bar). */
  color: string;
}

// ─── Avatar / badge / marquee (standalone reusable components) ──────────────

/** Avatar options (the original component's). */
export interface AvatarOptions {
  /** Diameter in CSS px. */
  size: number;
  /** Circular (default) or squared with rounded corners. */
  shape: "circle" | "rounded";
  /** Show the user's initials (default) — or nothing (color dot only). */
  showInitials: boolean;
}

/** Badge options (the original component's). */
export interface BadgeOptions {
  size: "sm" | "md" | "lg";
  variant: "solid" | "soft" | "outline";
}

/** Marquee options (the original component's). */
export interface MarqueeOptions {
  /** Scroll speed (px per second). */
  speed: number;
  direction: "left" | "right";
  /** Pause the scroll while the pointer hovers. */
  pauseOnHover: boolean;
}

// ─── The TeamTask card Template (kanban cards + gantt bars) ─────────────────

/**
 * The Template hook: render ONE task's content into `host` (the card body /
 * the bar label). The reusable kanban/gantt own the drag/drop/geometry; the
 * APP owns what a task looks like — it composes the reusable avatar, badge
 * and marquee components here (the house embedded-template pattern).
 */
export interface TeamTaskCardTemplate {
  renderTask(taskId: string, host: HTMLElement): void;
  /** The registries the template reads (avatars + badges + phases). */
  users(): TeamUserView[];
  roles(): TaskRoleView[];
}

// ─── Kanban (columns = task priorities) ──────────────────────────────────────

/** One kanban column (a priority lane). */
export interface KanbanColumn {
  id: string;
  label: string;
  color: string;
}

/** One kanban card placement (the task the template renders). */
export interface KanbanCard {
  id: string;
  columnId: string;
  order: number;
}

/**
 * The kanban contract. The component owns the columns' DOM, card dragging
 * (HTML5 or pointer — the component decides, matching the original),
 * placeholder + drop indication; the app owns the data + what a drop means.
 */
export interface KanbanContext {
  getColumns(): KanbanColumn[];
  getCards(): KanbanCard[];
  onStateChange(cb: () => void): () => void;
  /** The user dropped a card into `columnId` at `order` (one discrete
   * write — the app records one undo step). */
  moveCard(cardId: string, columnId: string, order: number): void;
  /** Render one card's body through the app's Template. Absent = the
   * component's generic card (title placeholder). */
  cardTemplate?: TeamTaskCardTemplate;
  /** The app's CURRENTLY SELECTED card (rendered with a selection ring);
   * shared across docks so kanban/gantt/calendar reveal the same item. */
  getSelectedCardId?(): string | null;
  /** The user clicked (or right-clicked / focused + Enter) a card — select
   * it app-wide. Absent = selection is disabled. */
  selectCard?(cardId: string | null): void;
}

// ─── Gantt (phases = row bands; bars = tasks) ────────────────────────────────

/** One gantt phase band (a group of task rows). */
export interface GanttPhase {
  id: string;
  label: string;
  color: string;
}

/** One gantt bar (a task's order + period inside a phase). */
export interface GanttBar {
  id: string;
  phaseId: string;
  order: number;
  /** Inclusive day range (day 0 = the app's epoch). */
  startDay: number;
  endDay: number;
  color: string;
}

/**
 * The gantt contract. The component owns the day-axis ruler, phase bands,
 * bars, drag-to-reorder (vertical) and drag-to-move (horizontal); the app
 * owns the data + the writes.
 */
export interface GanttContext {
  getPhases(): GanttPhase[];
  getBars(): GanttBar[];
  /** The visible day window (the app derives it from its tasks; the
   * component renders the ruler from firstDay..lastDay). */
  getDayRange(): { firstDay: number; lastDay: number };
  onStateChange(cb: () => void): () => void;
  /** The user dragged a bar to a new ORDER inside its phase. */
  reorderBar(id: string, order: number): void;
  /** The user dragged a bar through time (coalesced per gesture). */
  moveBar(id: string, startDay: number, endDay: number, coalesceKey?: string): void;
  /** Render one bar's content through the app's Template. Absent = the
   * component's generic bar label. */
  barTemplate?: TeamTaskCardTemplate;
  /** The app's CURRENTLY SELECTED bar (rendered with a selection ring);
   * shared across docks so kanban/gantt/calendar reveal the same item. */
  getSelectedBarId?(): string | null;
  /** The user clicked (or right-clicked / focused) a bar — select it
   * app-wide. Absent = selection is disabled. */
  selectBar?(barId: string | null): void;
}
