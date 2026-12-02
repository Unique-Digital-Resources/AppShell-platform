/**
 * Reusable UI (vanilla) — Component-Demos Gallery: TEAM & WORLD demos
 * ====================================================================
 * The seven TEAM-AND-WORLD demos: kanban, gantt, period calendar, the
 * world-map orb, the cascading geo lists, the avatar and badge
 * atoms and the marquee. Every demo mounts the REAL reusable component
 * (or, for the building blocks, calls the pure factories) against local
 * canned data — a small digital-art studio of users, roles and tasks —
 * whose mutators (moveCard / moveBar / movePeriod / select …) mutate the
 * local arrays and notify the subscribers exactly once per change, so
 * the components stay fully functional.
 *
 * The kanban + gantt card/bar content renders through a custom
 * TeamTaskCardTemplate that composes the reusable avatar, badge and
 * marquee building blocks inside it (the house embedded-template
 * pattern — see application/team-app/team-task-template.ts).
 *
 * The geo demos share one canned region tree whose ids are REAL ids of
 * the vendor world-map asset + the foundation's WORLD_REGIONS (verified
 * against public/vendor/svg-world-map/world-states-provinces.svg), so
 * the orb's drill highlighting works exactly like in the team app.
 *
 * Architecture position: shared/reusable-ui/vanilla/gallery (demo
 * assembly over the reusable team-task / calendar / world-map
 * components).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04
 * §12 (UI Interaction Lifecycle), §18 (UI Integration Contract).
 */

import { el } from "../docking/dom";
import { mountKanban } from "../team-task/kanban";
import { mountGantt } from "../team-task/gantt";
import { createAvatar, createAvatarStack } from "../team-task/avatar";
import { createBadge } from "../team-task/badge";
import { mountMarquee } from "../team-task/marquee";
import type {
  GanttBar,
  GanttContext,
  GanttPhase,
  KanbanCard,
  KanbanColumn,
  KanbanContext,
  TaskRoleView,
  TeamUserView,
} from "../team-task/context";
import { mountPeriodCalendar } from "../calendar/period-calendar";
import type { CalendarPeriod, PeriodCalendarContext } from "../calendar/context";
import { mountWorldMapOrb } from "../world-map/world-map-orb";
import { mountGeoLists } from "../world-map/geo-lists";
import type { GeoRegionView, GeoSelection, WorldMapContext } from "../world-map/context";
import { createNotifier, type ComponentDemo } from "./types";

// ─── Shared plumbing ──────────────────────────────────────────────────────────

/**
 * Append the demo wrapper to `host` and return its definite-height body
 * (a column-flex `.cg-demo` around a `.cg-fill`).
 */
function demoBody(host: HTMLElement): HTMLElement {
  const body = el("div", { class: "cg-fill" });
  host.appendChild(el("div", { class: "cg-demo" }, [body]));
  return body;
}

/** Standard demo dispose: stop the component, then clear the host. */
function clearOnDispose(host: HTMLElement, dispose: () => void): () => void {
  return () => {
    dispose();
    host.replaceChildren();
  };
}

// ─── Canned studio data (users, roles, tasks) ─────────────────────────────────

/** The demo studio's users (avatar colors are data, not theme). */
const USERS: readonly TeamUserView[] = [
  { id: "tu1", name: "Layla Hassan", color: "#ff6b6b", roleIds: ["r1", "r3"] },
  { id: "tu2", name: "Omar Farouk", color: "#ffd43b", roleIds: ["r2"] },
  { id: "tu3", name: "Mariam Ali", color: "#e879f9", roleIds: ["r1"] },
  { id: "tu4", name: "Yusuf Adeyemi", color: "#63e6be", roleIds: ["r2", "r4"] },
  { id: "tu5", name: "Sara Kim", color: "#ffa8a8", roleIds: ["r3"] },
];

/** The demo studio's roles (badge colors are data). */
const ROLES: readonly TaskRoleView[] = [
  { id: "r1", label: "Digital Art", color: "#e879f9" },
  { id: "r2", label: "Dev", color: "#38d9a9" },
  { id: "r3", label: "Management", color: "#ffd43b" },
  { id: "r4", label: "QA", color: "#ff8787" },
];

/** One canned task (the card / bar / period content). */
interface DemoTask {
  id: string;
  title: string;
  description: string;
  columnId: string;
  phaseId: string;
  order: number;
  startDay: number;
  endDay: number;
  assigneeIds: string[];
  color: string;
}

/** The six canned tasks (three columns / three phases, days 0–30). */
const TASKS: readonly DemoTask[] = [
  {
    id: "tk1",
    title: "Key art pass",
    description: "Paint the hero key art for the announce beat — silhouette-first, two-tone lighting, then the full 4K render.",
    columnId: "doing",
    phaseId: "ph1",
    order: 0,
    startDay: 0,
    endDay: 7,
    assigneeIds: ["tu1", "tu3"],
    color: "#ff8787",
  },
  {
    id: "tk2",
    title: "Moodboard research",
    description: "Collect references for the spring capsule and tag them by mood axis in the reference library.",
    columnId: "todo",
    phaseId: "ph1",
    order: 1,
    startDay: 2,
    endDay: 6,
    assigneeIds: ["tu3"],
    color: "#a9e34b",
  },
  {
    id: "tk4",
    title: "UI component port",
    description: "Port the twelve remaining HUD components onto the shared design-system tokens with contrast checks.",
    columnId: "doing",
    phaseId: "ph2",
    order: 1,
    startDay: 10,
    endDay: 18,
    assigneeIds: ["tu2", "tu4"],
    color: "#ffd43b",
  },
  {
    id: "tk6",
    title: "Shader graph refactor",
    description: "Split the monolith terrain shader into composable nodes behind a feature flag until the capture suite is green.",
    columnId: "todo",
    phaseId: "ph2",
    order: 0,
    startDay: 12,
    endDay: 24,
    assigneeIds: ["tu2"],
    color: "#e879f9",
  },
  {
    id: "tk8",
    title: "Perf profiling",
    description: "Profile the full campaign on all three target tiers and re-run the suite every night until RC holds the frame budget.",
    columnId: "done",
    phaseId: "ph3",
    order: 0,
    startDay: 26,
    endDay: 34,
    assigneeIds: ["tu4"],
    color: "#63e6be",
  },
  {
    id: "tk9",
    title: "Trailer cut",
    description: "Cut the one-minute announce trailer from the capture playlist and sync every cut to the licensed track's stems.",
    columnId: "done",
    phaseId: "ph3",
    order: 1,
    startDay: 22,
    endDay: 30,
    assigneeIds: ["tu1", "tu5"],
    color: "#fcc2d7",
  },
];

/** The assignee user views of one task. */
const assigneesOf = (task: DemoTask): TeamUserView[] =>
  task.assigneeIds
    .map((id) => USERS.find((u) => u.id === id))
    .filter((u): u is TeamUserView => u != null);

/** "D+3–9" — the day-range chip label. */
const dayRangeLabel = (task: DemoTask): string =>
  `D+${task.startDay}–${Math.max(task.endDay, task.startDay)}`;

// ─── The custom card template (kanban cards + gantt bars) ─────────────────────

/**
 * Build a card template over a fresh task lookup: the kanban card is a
 * title + role badges + avatar stack + day chip + ellipsized
 * description; the gantt bar renders the compact single-line variant.
 */
function taskCardTemplate(tasks: () => DemoTask[]): {
  renderTask(taskId: string, host: HTMLElement): void;
  users(): TeamUserView[];
  roles(): TaskRoleView[];
} {
  return {
    renderTask: (taskId, host) => {
      const task = tasks().find((t) => t.id === taskId);
      if (!task) {
        host.appendChild(el("div", { class: "cg-tt-missing" }, [`Task ${taskId}`]));
        return;
      }
      const assignees = assigneesOf(task);

      // the gantt's bar content host is a 24px strip — render compact
      const compact = host.classList.contains("gt-bar-content");
      if (compact) {
        const title = el("span", { class: "cg-tt-title cg-tt-title-compact" }, [task.title]);
        title.style.color = "#101014"; // contrast over the light bar data color
        host.append(
          title,
          createAvatarStack(assignees, { size: 15, max: 3, showInitials: false }),
          el("span", { class: "cg-tt-days" }, [dayRangeLabel(task)]),
        );
        return;
      }

      const badges = el("div", { class: "cg-tt-badges" });
      const seenRoles = new Set<string>();
      for (const assignee of assignees) {
        for (const roleId of assignee.roleIds) {
          if (seenRoles.has(roleId)) continue;
          seenRoles.add(roleId);
          const role = ROLES.find((r) => r.id === roleId);
          if (role) badges.appendChild(createBadge(role, { size: "sm" }));
        }
      }
      const meta = el("div", { class: "cg-tt-meta" });
      meta.appendChild(createAvatarStack(assignees, { size: 22, max: 4 }));
      meta.appendChild(el("span", { class: "cg-tt-days" }, [dayRangeLabel(task)]));

      host.appendChild(
        el("div", { class: "cg-tt-card" }, [
          el("div", { class: "cg-tt-title" }, [task.title]),
          badges,
          meta,
          el("div", { class: "cg-tt-desc", title: task.description }, [task.description]),
        ]),
      );
    },
    users: () => [...USERS],
    roles: () => [...ROLES],
  };
}

// ─── `kanban` — the drag-and-drop task board (DOM) ────────────────────────────

const kanbanDemo: ComponentDemo = {
  id: "kanban",
  label: "Kanban Board",
  subtitle: "Drag-and-drop task cards across status columns with avatars and badges",
  family: "team-world",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="5.4" height="16" rx="1.4"/><rect x="9.4" y="4" width="5.4" height="16" rx="1.4"/><rect x="15.8" y="4" width="5.4" height="16" rx="1.4"/><path d="M5.7 9h1M5.7 12h1M12 9h1M12 12h1M18.3 9h1" opacity="0.6"/></svg>`,
  canvas: false,
  mount(host) {
    const columns: KanbanColumn[] = [
      { id: "todo", label: "To Do", color: "#ffd43b" },
      { id: "doing", label: "Doing", color: "#6496ff" },
      { id: "done", label: "Done", color: "#a9e34b" },
    ];
    const tasks: DemoTask[] = TASKS.map((t) => ({ ...t }));
    let selectedCardId: string | null = "tk1";
    const notifier = createNotifier();
    const cards = (): KanbanCard[] =>
      tasks.map((t) => ({ id: t.id, columnId: t.columnId, order: t.order }));

    const ctx: KanbanContext = {
      getColumns: () => columns.map((c) => ({ ...c })),
      getCards: cards,
      onStateChange: (cb) => notifier.subscribe(cb),
      moveCard: (cardId, columnId, order) => {
        const task = tasks.find((t) => t.id === cardId);
        if (!task) return;
        const target = tasks
          .filter((t) => t.columnId === columnId && t.id !== cardId)
          .sort((a, b) => a.order - b.order);
        task.columnId = columnId;
        target.splice(Math.max(0, Math.min(order, target.length)), 0, task);
        for (let i = 0; i < target.length; i++) target[i].order = i;
        notifier.notify();
      },
      cardTemplate: taskCardTemplate(() => tasks),
      getSelectedCardId: () => selectedCardId,
      selectCard: (cardId) => {
        selectedCardId = cardId;
        notifier.notify();
      },
    };
    const dispose = mountKanban(ctx, demoBody(host));
    return clearOnDispose(host, dispose);
  },
};

// ─── `gantt` — the day-ruler timeline (DOM) ───────────────────────────────────

const ganttDemo: ComponentDemo = {
  id: "gantt",
  label: "Gantt Chart",
  subtitle: "Day-ruler timeline with phase bands, bar drags and resize handles",
  family: "team-world",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18" opacity="0.5"/><rect x="4" y="8" width="9" height="3.4" rx="1.2" fill="currentColor" stroke="none" opacity="0.85"/><rect x="8" y="13" width="10" height="3.4" rx="1.2" fill="currentColor" stroke="none" opacity="0.55"/><rect x="14" y="18" width="6" height="3.4" rx="1.2" fill="currentColor" stroke="none" opacity="0.35"/><path d="M9 3v18M15 3v18" opacity="0.25"/></svg>`,
  canvas: false,
  mount(host) {
    const phases: GanttPhase[] = [
      { id: "ph1", label: "Concept", color: "#b197fc" },
      { id: "ph2", label: "Production", color: "#63e6be" },
      { id: "ph3", label: "Polish", color: "#ffa8a8" },
    ];
    const tasks: DemoTask[] = TASKS.map((t) => ({ ...t }));
    let selectedBarId: string | null = null;
    const notifier = createNotifier();
    const bars = (): GanttBar[] =>
      tasks.map((t) => ({
        id: t.id,
        phaseId: t.phaseId,
        order: t.order,
        startDay: t.startDay,
        endDay: t.endDay,
        color: t.color,
      }));

    const ctx: GanttContext = {
      getPhases: () => phases.map((p) => ({ ...p })),
      getBars: bars,
      getDayRange: () => {
        const starts = tasks.map((t) => t.startDay);
        const ends = tasks.map((t) => t.endDay);
        return {
          // clamp at 0 so the ruler's first label is "D+0", not "D+-2"
          firstDay: Math.max(0, Math.min(...starts) - 2),
          lastDay: Math.max(...ends) + 2,
        };
      },
      onStateChange: (cb) => notifier.subscribe(cb),
      reorderBar: (id, order) => {
        const task = tasks.find((t) => t.id === id);
        if (!task) return;
        const phase = tasks
          .filter((t) => t.phaseId === task.phaseId && t.id !== id)
          .sort((a, b) => a.order - b.order);
        phase.splice(Math.max(0, Math.min(order, phase.length)), 0, task);
        for (let i = 0; i < phase.length; i++) phase[i].order = i;
        notifier.notify();
      },
      moveBar: (id, startDay, endDay) => {
        const task = tasks.find((t) => t.id === id);
        if (!task) return;
        task.startDay = startDay;
        task.endDay = Math.max(endDay, startDay);
        notifier.notify();
      },
      barTemplate: taskCardTemplate(() => tasks),
      getSelectedBarId: () => selectedBarId,
      selectBar: (barId) => {
        selectedBarId = barId;
        notifier.notify();
      },
    };
    const dispose = mountGantt(ctx, demoBody(host));
    return clearOnDispose(host, dispose);
  },
};

// ─── `period-calendar` — the period-marking month grid (DOM) ──────────────────

const periodCalendarDemo: ComponentDemo = {
  id: "period-calendar",
  label: "Period Calendar",
  subtitle: "Month calendar with period bands, intersections, day icons and markers",
  family: "team-world",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><rect x="5.6" y="12.6" width="8.4" height="6.4" rx="1.2" fill="currentColor" stroke="none" opacity="0.4"/><rect x="10.4" y="12.6" width="5" height="6.4" rx="1.2" fill="currentColor" stroke="none" opacity="0.22"/></svg>`,
  canvas: false,
  mount(host) {
    const periods: CalendarPeriod[] = [
      { id: "tk1", label: "Key art pass", startDay: 0, endDay: 7, color: "#ff8787" },
      { id: "tk4", label: "UI component port", startDay: 10, endDay: 18, color: "#ffd43b" },
      { id: "tk9", label: "Trailer cut", startDay: 24, endDay: 30, color: "#63e6be" },
    ];
    const dayIcons: Record<number, string> = {
      3: "flag",
      12: "star",
      26: "bolt",
    };
    let selectedPeriodId: string | null = null;
    let selectedDay: number | null = null;
    let nextPeriod = 1;
    const notifier = createNotifier();

    const ctx: PeriodCalendarContext = {
      getPeriods: () => periods.map((p) => ({ ...p })),
      getDayIcons: () => ({ ...dayIcons }),
      onStateChange: (cb) => notifier.subscribe(cb),
      selectDay: (day) => {
        selectedDay = day;
        selectedPeriodId = periods.find((p) => p.startDay <= day && day <= p.endDay)?.id ?? null;
        notifier.notify();
      },
      selectPeriod: (id) => {
        selectedPeriodId = id;
        selectedDay = null;
        notifier.notify();
      },
      getSelectedPeriodId: () => selectedPeriodId,
      getSelectedDay: () => selectedDay,
      createPeriod: (startDay, endDay) => {
        const colors = ["#ffd43b", "#ff8787", "#a9e34b", "#63e6be", "#b197fc"];
        nextPeriod += 1;
        periods.push({
          id: `p${nextPeriod}`,
          label: `New period ${nextPeriod}`,
          startDay,
          endDay,
          color: colors[(nextPeriod - 1) % colors.length],
        });
        notifier.notify();
      },
      movePeriod: (id, startDay, endDay) => {
        const period = periods.find((p) => p.id === id);
        if (!period) return;
        period.startDay = startDay;
        period.endDay = Math.max(endDay, startDay);
        notifier.notify();
      },
      setDayMarker: (day, iconId) => {
        if (iconId == null) delete dayIcons[day];
        else dayIcons[day] = iconId;
        notifier.notify();
      },
    };
    const dispose = mountPeriodCalendar(ctx, demoBody(host));
    return clearOnDispose(host, dispose);
  },
};

// ─── The shared geo tree (the orb + the lists) ────────────────────────────────

/**
 * The canned region tree — ids are REAL: the continent ids ("c-eu"…),
 * the ISO alpha-2 country ids and the ISO subdivision province ids the
 * vendor world-map asset carries as data attributes, so the orb's drill
 * highlighting works exactly like in the team app. Europe carries the
 * full cascade (4 countries, Germany's 3 provinces).
 */
const CONTINENTS: readonly GeoRegionView[] = [
  { id: "c-eu", name: "Europe" },
  { id: "c-na", name: "North America" },
  { id: "c-af", name: "Africa" },
  { id: "c-as", name: "Asia" },
  { id: "c-sa", name: "South America" },
];

const COUNTRIES: Readonly<Record<string, readonly GeoRegionView[]>> = {
  "c-eu": [
    { id: "DE", name: "Germany" },
    { id: "FR", name: "France" },
    { id: "IT", name: "Italy" },
    { id: "ES", name: "Spain" },
  ],
  "c-na": [
    { id: "US", name: "United States" },
    { id: "CA", name: "Canada" },
  ],
  "c-af": [{ id: "EG", name: "Egypt" }],
  "c-as": [{ id: "JP", name: "Japan" }],
  "c-sa": [{ id: "BR", name: "Brazil" }],
};

const PROVINCES: Readonly<Record<string, readonly GeoRegionView[]>> = {
  DE: [
    { id: "DE-BE", name: "Berlin" },
    { id: "DE-BY", name: "Bavaria" },
    { id: "DE-HH", name: "Hamburg" },
  ],
  FR: [{ id: "FR-J", name: "Île-de-France" }],
  IT: [{ id: "IT-65", name: "Abruzzo" }],
  US: [
    { id: "US-NY", name: "New York" },
    { id: "US-TX", name: "Texas" },
  ],
  EG: [{ id: "EG-ALX", name: "Al Iskandarīyah" }],
};

/** The demo's pinned studio sites (markers on the orb). */
const LOCATIONS = [
  { id: "gl1", name: "Cairo HQ", regionId: "EG" },
  { id: "gl2", name: "Berlin Outpost", regionId: "DE-BE" },
  { id: "gl3", name: "NY Studio", regionId: "US-NY" },
];

/**
 * Build a fresh geo context (its own selection + notifier) — the orb and
 * the lists demos each mount one; they never share state, exactly like
 * two docks over two engines.
 */
function createGeoDemoContext(): WorldMapContext {
  const selection: GeoSelection = { continentId: "c-eu", countryId: "DE", provinceId: null };
  const notifier = createNotifier();
  return {
    getContinents: () => CONTINENTS.map((c) => ({ ...c })),
    getCountries: (continentId) =>
      (COUNTRIES[continentId] ?? []).map((c) => ({ ...c })),
    getProvinces: (countryId) => (PROVINCES[countryId] ?? []).map((p) => ({ ...p })),
    getSelection: () => ({ ...selection }),
    onSelectionChange: (cb) => notifier.subscribe(cb),
    select: (step) => {
      // GeoSelectionStep semantics: an explicit key clears that level and
      // every deeper one; absent keys keep their current value.
      if ("continentId" in step) {
        selection.continentId = step.continentId ?? null;
        selection.countryId = null;
        selection.provinceId = null;
      }
      if ("countryId" in step) {
        selection.countryId = step.countryId ?? null;
        selection.provinceId = null;
      }
      if ("provinceId" in step) {
        selection.provinceId = step.provinceId ?? null;
      }
      notifier.notify();
    },
    getLocations: () => LOCATIONS.map((l) => ({ ...l })),
  };
}

// ─── `world-map` — the circular world-map orb (SVG/DOM) ───────────────────────

const worldMapDemo: ComponentDemo = {
  id: "world-map",
  label: "World Map Orb",
  subtitle: "Stylized globe instrument — wrap-around pan, rulers and location selection",
  family: "team-world",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.4"/><path d="M3.6 12h16.8M12 3.6c2.6 2.4 2.6 14.4 0 16.8M12 3.6c-2.6 2.4-2.6 14.4 0 16.8"/><circle cx="15.8" cy="8.6" r="1.4" fill="currentColor" stroke="none"/></svg>`,
  canvas: false,
  minHeight: 230,
  mount(host) {
    const dispose = mountWorldMapOrb(createGeoDemoContext(), demoBody(host));
    return clearOnDispose(host, dispose);
  },
};

// ─── `geo-lists` — the cascading region lists (DOM) ───────────────────────────

const geoListsDemo: ComponentDemo = {
  id: "geo-lists",
  label: "Geo Lists",
  subtitle: "Cascading region lists — continents, countries and provinces with counts",
  family: "team-world",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="5.4" height="16" rx="1.4"/><rect x="9.4" y="4" width="5.4" height="16" rx="1.4"/><rect x="15.8" y="4" width="5.4" height="16" rx="1.4"/><path d="M4.4 8h2.6M10.8 8h2.6M17.2 8h2.6M4.4 11.4h2.6M10.8 11.4h2.6" opacity="0.6"/></svg>`,
  canvas: false,
  mount(host) {
    const dispose = mountGeoLists(createGeoDemoContext(), demoBody(host));
    return clearOnDispose(host, dispose);
  },
};

// ─── `avatar` + `badge` — the building blocks (pure factories) ────────────────────

const avatarDemo: ComponentDemo = {
  id: "avatar",
  label: "Avatar",
  subtitle: "The avatar atom — contrast-aware initials, shapes and stacks",
  family: "team-world",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8.5" r="3.4"/><path d="M3.5 19c.7-3 2.9-4.5 5.5-4.5s4.8 1.5 5.5 4.5"/><circle cx="17.5" cy="9" r="2.4" opacity="0.55"/></svg>`,
  canvas: false,
  mount(host) {
    const row = el("div", { class: "cg-cell-row", "aria-label": "Avatars" });
    row.append(
      createAvatar(USERS[0], { size: 40 }),
      createAvatar(USERS[1], { size: 40, shape: "rounded" }),
      createAvatar(USERS[2], { size: 40, showInitials: false }),
      createAvatarStack([USERS[3], USERS[4], USERS[0]], { size: 34, max: 3 }),
    );
    host.appendChild(el("div", { class: "cg-demo" }, [row]));
    // Pure factories — no listeners were attached, nothing to dispose.
    return () => {
      host.replaceChildren();
    };
  },
};

const badgeDemo: ComponentDemo = {
  id: "badge",
  label: "Badge",
  subtitle: "The badge atom — solid, soft and outline role pills in both sizes",
  family: "team-world",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="8" width="15" height="8" rx="4"/><path d="M8.5 12h7" opacity="0.7"/></svg>`,
  canvas: false,
  mount(host) {
    const row = el("div", { class: "cg-cell-row", "aria-label": "Badges" });
    row.append(
      createBadge(ROLES[3], { variant: "solid" }),
      createBadge(ROLES[1], { variant: "soft" }),
      createBadge(ROLES[0], { variant: "outline" }),
      createBadge(ROLES[2], { size: "sm" }),
    );
    host.appendChild(el("div", { class: "cg-demo" }, [row]));
    // Pure factories — no listeners were attached, nothing to dispose.
    return () => {
      host.replaceChildren();
    };
  },
};

// ─── `marquee` — the scrolling text line (DOM + rAF) ──────────────────────────

const marqueeDemo: ComponentDemo = {
  id: "marquee",
  label: "Marquee",
  subtitle: "Seamless scrolling text for long descriptions — hover pauses the run",
  family: "team-world",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5h11"/><path d="M4 15.5h7.5"/><path d="M16.6 12h4.2" opacity="0.85"/><path d="M18.7 9.6l2.4 2.4-2.4 2.4" opacity="0.85"/></svg>`,
  canvas: false,
  mount(host) {
    // a centered row keeps the one-line marquee vertically balanced in
    // the card instead of pinned to its top
    const row = el("div", { class: "cg-cell-row" });
    host.appendChild(el("div", { class: "cg-demo" }, [row]));
    const dispose = mountMarquee(
      "The marquee renders long descriptions as a seamless scrolling line — " +
        "the content is duplicated so the loop wraps invisibly, the speed is " +
        "data-driven, and hovering pauses the run.",
      row,
      { speed: 42, direction: "left", pauseOnHover: true },
    );
    return clearOnDispose(host, dispose);
  },
};

/** The TEAM-AND-WORLD family demos, in gallery display order. */
export const TEAM_DEMOS: readonly ComponentDemo[] = [
  kanbanDemo,
  ganttDemo,
  periodCalendarDemo,
  worldMapDemo,
  geoListsDemo,
  avatarDemo,
  badgeDemo,
  marqueeDemo,
];
