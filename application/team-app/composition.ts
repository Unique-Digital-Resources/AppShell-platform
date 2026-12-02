/**
 * Team Application — Composition Root
 * =========================================
 * The composition root for the TEAM-USERS-TASKS application — the second
 * application over the same app engine, docking system and theming (docs/02
 * §5.4). Assembles the platform adapter, the app engine, the TEAM document
 * (parsed first — the source of truth), the generic foundation engines
 * (team-task / two tables / geo), the document engine (persistence owner),
 * the user-modifiable registries, the UI manager, the team command
 * registration, the theme application — and owns the teardown path.
 *
 * Assembly order mirrors the graphics composition (each step annotated):
 * platform → document load/parse → runtime/engine → domain engines (seeded
 * FROM the document) → document engine (debounced autosave) → undo
 * coordinator → registries/config → view contexts → panel content → UI →
 * command registration → theme → activation.
 *
 * Application Composition configures and connects systems; it must not
 * become another location for application business logic (docs/02 §5.4).
 *
 * Architecture position: application/team-app (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.4 (Application
 * Composition), §6.4 (Platform Independence Rule); docs/04 §3.2 (Startup
 * Sequence), §3.3 (Detailed Startup Stages), §4.4 (Shutdown Sequence).
 */

import { Bootstrap, ConfigStore, ShortcutRegistry, type AppEngine, LogService, NotificationService, PluginRegistry } from "@shared/app-engine";
import {
  applyGeoOperation,
  applyTableOperation,
  applyTeamTaskOperation,
  cloneGeoState,
  cloneTableState,
  cloneTeamTaskState,
  createTableState,
  find,
  geoErrorToString,
  parseDockTree,
  regionsOfParent,
  tableErrorToString,
  teamTaskErrorToString,
  TASK_PRIORITY_ORDER,
  type DockId,
  type DockLayout,
  type DockNode,
  type GeoError,
  type GeoOperation,
  type GeoState,
  type TableError,
  type TableOperation,
  type TableState,
  type TaskPriority,
  type TeamTaskError,
  type TeamTaskOperation,
  type TeamTaskState,
} from "@shared/domain-foundation";
import { applyThemeToDocument, ThemeRegistry } from "@shared/reusable-ui/vanilla/docking/themes";
import type { PanelContentRegistry } from "@shared/reusable-ui/vanilla/docking/context";
import type { DockTreeAddPreset } from "@shared/reusable-ui/vanilla/docking/dock-tree-editor";
import type { AppShellOptions } from "@shared/reusable-ui/vanilla/shell/app-shell";
import { stripDockTreePanels } from "../command-system/docking-commands";
import type {
  LayoutAddition,
  AppSwitcherInfo,
  ContextualRelationsSection,
} from "@shared/reusable-ui/vanilla/shell/context";
import { mountKanban } from "@shared/reusable-ui/vanilla/team-task/kanban";
import { mountGantt } from "@shared/reusable-ui/vanilla/team-task/gantt";
import type { KanbanContext, GanttContext } from "@shared/reusable-ui/vanilla/team-task/context";
import { mountPeriodCalendar } from "@shared/reusable-ui/vanilla/calendar/period-calendar";
import type { PeriodCalendarContext } from "@shared/reusable-ui/vanilla/calendar/context";
import { mountTableEditor } from "@shared/reusable-ui/vanilla/table-editor/table-editor-view";
import type { TableEditorContext } from "@shared/reusable-ui/vanilla/table-editor/context";
import { mountWorldMapOrb } from "@shared/reusable-ui/vanilla/world-map/world-map-orb";
import { mountGeoLists } from "@shared/reusable-ui/vanilla/world-map/geo-lists";
import type { WorldMapContext } from "@shared/reusable-ui/vanilla/world-map/context";
import { DockingDomainEngine } from "../domain-engine/docking-domain-engine";
import { UndoCoordinator } from "../domain-engine/undo-coordinator";
import { registerTeamCommands } from "./commands";
import { createTeamUiComponents } from "./ui-components";
import { applyPersistedShortcutBindings } from "../command-system/shortcut-persistence";
import { TEAM_SETTINGS_SCHEMA, Settings } from "./settings-schema";
import { TeamDocumentEngine } from "./document-engine";
import {
  defaultTeamDocument,
  defaultTeamDockLayout,
  parseTeamDocument,
  TEAM_DOCUMENT_STORAGE_KEY,
  type TeamDocumentData,
} from "./team-document";
import { FoundationEngine, type FoundationEngineHooks } from "./foundation-engine";
import { createTeamTaskTemplate } from "./team-task-template";
import { UIManager } from "../frontend/ui-manager";
import { WebPlatformAdapter } from "../platform/web/web-platform";
import { attachObservabilityBridge } from "../domain-engine/observability-bridge";
import { UI_ACCESSIBILITY_PLUGIN } from "@shared/reusable-ui/vanilla/plugins/ui-accessibility";

export interface TeamApplication {
  engine: AppEngine;
  /** The notification service (the status-bar bell's feed). */
  notifications: NotificationService;
  /** The log service (the notification center's log view). */
  logs: LogService;
  /** The plugin registry (the Plugins settings tab's source). */
  pluginRegistry: PluginRegistry;
  domain: DockingDomainEngine;
  undo: UndoCoordinator;
  tasks: FoundationEngine<TeamTaskState, TeamTaskOperation>;
  membersTable: FoundationEngine<TableState, TableOperation>;
  geoTable: FoundationEngine<TableState, TableOperation>;
  geo: FoundationEngine<GeoState, GeoOperation>;
  doc: TeamDocumentEngine;
  ui: UIManager;
  settings: Settings;
  themes: ThemeRegistry;
  shortcuts: ShortcutRegistry;
  platform: WebPlatformAdapter;
  /** Shell mount options (the FLOATING dev panel's add-panel presets …). */
  shellOptions: AppShellOptions;
  dispose(): void;
}

/**
 * Assemble the team-users-tasks application for the web platform.
 *
 * @param opts.platform — platform adapter override (tests inject a
 *        memory-backed adapter; default is the real web adapter).
 */
export function createTeamApplication(
  opts?: { platform?: WebPlatformAdapter; appSwitcher?: AppSwitcherInfo },
): TeamApplication {
  // Step 1 — Platform adapter (web): storage + capability detection.
  // (docs/04 §3.2 steps 5–6: initialize platform adapter, register available
  // capabilities — docs/02 §6.4: the core never touches browser APIs itself.)
  const platform = opts?.platform ?? new WebPlatformAdapter();

  // Step 2 — App Engine runtime: commands, tasks, config, history, events,
  // signals. The engine's config (saved history position) persists through
  // the platform storage backend.
  // (docs/04 §3.2 steps 1–2: create runtime, initialize app engine.)
  const engine = Bootstrap.create({ backend: platform.storage });

  // Step 2a — The OBSERVABILITY services (notifications + logs) + the PLUGIN
  // system — the same surfaces the graphics application carries (the
  // status-bar bell / notification center, the log view and the Plugins
  // settings tab with the built-in UI accessibility plugin).
  const notifications = new NotificationService();
  const logs = new LogService();
  const pluginRegistry = new PluginRegistry({
    notifications,
    logs,
    events: engine.eventBus,
    storage: platform.storage,
  });
  const detachObservability = attachObservabilityBridge(engine, notifications, logs);
  pluginRegistry.register(UI_ACCESSIBILITY_PLUGIN);

  // Step 2b — Load the TEAM DOCUMENT (the source of truth). The persisted
  // document wins; a fresh install boots from the default document. Parse
  // failures fall back to the default (never a broken boot).
  const mustParseDefault = (): TeamDocumentData => {
    const r = parseTeamDocument(defaultTeamDocument());
    if (!r.ok) throw new Error(`default team document failed to parse: ${r.error}`);
    return r.data;
  };
  let data: TeamDocumentData;
  let documentText: string;
  const persisted = platform.storage.load(TEAM_DOCUMENT_STORAGE_KEY);
  if (persisted != null) {
    const parsed = parseTeamDocument(persisted);
    if (parsed.ok) {
      data = parsed.data;
      documentText = persisted;
    } else {
      console.warn("[team-document] persisted document failed to parse — falling back to the default:", parsed.error);
      data = mustParseDefault();
      documentText = defaultTeamDocument();
    }
  } else {
    data = mustParseDefault();
    documentText = defaultTeamDocument();
  }

  // Step 3 — Domain Engines, seeded FROM the document. Docking layout first
  // (the docking section; fallback to the default layout), then the mark
  // position-as-saved dance (a fresh application is not dirty).
  // (docs/04 §3.2 steps 7–8: initialize domain foundation + domain engine.)
  let layout: DockLayout = defaultTeamDockLayout();
  if (data.dockingText.trim().length > 0) {
    try {
      layout = parseDockTree(data.dockingText);
    } catch {
      console.warn("[team-document] docking section failed to parse — using the default layout");
    }
  }
  // documents saved while the dev panel was a DOCK lose that panel — the
  // dev panel is a floating window now, never a node in its own tree
  stripDockTreePanels(layout);
  const domain = new DockingDomainEngine(engine, layout);
  domain.markSaved();

  // Step 3b — Undo coordinator over the shared history store. Every domain
  // engine (docking + tasks + both tables + geo) registers as a participant;
  // app.undo / app.redo dispatch to whoever owns the undone entries.
  const undo = new UndoCoordinator(engine);
  undo.addParticipant(domain);

  // Step 3c — The GENERIC foundation engines, one per document section:
  // team-task (users/roles/phases/tasks), the two tables, and geo. Each is
  // seeded from the document, marked position-as-saved, and registered as
  // an undo participant (id-keyed executed steps with full snapshots).
  const tasksHooks: FoundationEngineHooks<TeamTaskState, TeamTaskOperation> = {
    apply: (state, op) => applyTeamTaskOperation(state, op),
    clone: (state) => cloneTeamTaskState(state),
    errorToString: (error) => teamTaskErrorToString(error as TeamTaskError),
    signal: "team-task.changed",
  };
  // one hooks base per environment; the two stock tables get DISTINCT
  // signals ("members-table.changed" / "geo-table.changed") so their
  // markSaved history-position markers never overwrite each other, while
  // transient scratch tables share the generic "table.changed"
  const tableHooks = (signal: string): FoundationEngineHooks<TableState, TableOperation> => ({
    apply: (state, op) => applyTableOperation(state, op),
    clone: (state) => cloneTableState(state),
    errorToString: (error) => tableErrorToString(error as TableError),
    signal,
  });
  const geoHooks: FoundationEngineHooks<GeoState, GeoOperation> = {
    apply: (state, op) => applyGeoOperation(state, op),
    clone: (state) => cloneGeoState(state),
    errorToString: (error) => geoErrorToString(error as GeoError),
    signal: "geo.changed",
  };

  const tasks = new FoundationEngine<TeamTaskState, TeamTaskOperation>(engine, data.tasks, tasksHooks);
  tasks.markSaved();
  undo.addParticipant(tasks);

  const membersTable = new FoundationEngine<TableState, TableOperation>(
    engine,
    data.membersTable,
    tableHooks("members-table.changed"),
  );
  membersTable.markSaved();
  undo.addParticipant(membersTable);

  const geoTable = new FoundationEngine<TableState, TableOperation>(
    engine,
    data.geoTable,
    tableHooks("geo-table.changed"),
  );
  geoTable.markSaved();
  undo.addParticipant(geoTable);

  const geo = new FoundationEngine<GeoState, GeoOperation>(engine, data.geo, geoHooks);
  geo.markSaved();
  undo.addParticipant(geo);

  // Step 3d — The team document engine: the persistence owner. No
  // cross-engine invariants exist (the sections are independent), so there
  // is NO mediation/self-healing — just subscriptions to every engine's
  // state changes + the docking.changed signal feeding a 400ms trailing
  // debounced serialize + storage save (flushed on dispose).
  const doc = new TeamDocumentEngine({
    engine,
    tasks,
    membersTable,
    geoTable,
    geo,
    docking: domain,
    storage: platform.storage,
    documentText,
    name: data.name,
  });

  // Step 4 — User-modifiable registries + configuration: settings live in
  // their own ConfigStore over the platform storage (same ui.* keys as the
  // graphics app — the shared shell's preferences); the theme registry
  // syncs its active theme from the persisted `ui.theme_id`; the shortcut
  // registry starts empty (defaults bound at command registration).
  // (docs/04 §3.2 steps 11–12: register commands/queries, load user config.)
  const settings = new Settings(new ConfigStore(TEAM_SETTINGS_SCHEMA, platform.storage));
  const themes = new ThemeRegistry();
  themes.set_active(settings.get("ui.theme_id", "midnight"));
  // restore the persisted appearance mode — the registry validates the id
  // against the active theme's modes (builtin dark/light and the USER-DEFINED
  // modes it loads itself from its own store) and falls back to the base
  // mode when the persisted id is stale
  themes.setMode(settings.get("ui.theme_mode", "dark"));
  const shortcuts = new ShortcutRegistry();

  // Step 5 — View contexts: the app's adapters binding each reusable
  // component contract onto the foundation engines (the components never
  // touch the engines directly — docs/02 §8.2). Every write routes through
  // the matching foundation engine's `execute` (one undoable step); the
  // graphics app's runCommand indirection is unnecessary here because the
  // team view contexts own no commands of their own.
  // (docs/04 §3.2 step 13: initialize UI.)

  /** Toast helper for view-context write failures. */
  const toastError = (message: string): void => {
    engine.eventBus.publish({ type: "app.toast", payload: { label: message, mode: "insert" } });
  };

  // ---- the SHARED TASK SELECTION (view-level, app-wide) ----
  // The SAME selected task drives the kanban (selected card), the gantt
  // (selected bar), the calendar (selected period + reveal navigation) and
  // the context menu's item/relations categories — one item, every dock.
  // View state by design: selection is not domain data (undo never moves
  // it); components re-render through the selection bus below.
  const selectionListeners = new Set<() => void>();
  let selectedTaskId: string | null = null;
  let selectedDay: number | null = null;
  const notifySelection = (): void => {
    for (const cb of [...selectionListeners]) cb();
  };
  const onSelectionChange = (cb: () => void): (() => void) => {
    selectionListeners.add(cb);
    return () => {
      selectionListeners.delete(cb);
    };
  };
  const setSelectedTask = (id: string | null): void => {
    if (selectedTaskId === id) return;
    selectedTaskId = id;
    notifySelection();
  };
  const setSelectedDay = (day: number | null): void => {
    if (selectedDay === day) return;
    selectedDay = day;
    notifySelection();
  };
  const selectedTask = () => tasks.state.tasks.find((t) => t.id === selectedTaskId) ?? null;
  /** The selection handle handed to the command layer (delete / priority /
   *  reveal commands act on the currently selected task). */
  const selection = {
    get: (): string | null => selectedTaskId,
    set: (id: string | null): void => setSelectedTask(id),
  };

  /** Subscribe to BOTH the task data and the shared selection (every
   *  task-rendering context re-renders on either). */
  const onTasksOrSelection = (cb: () => void): (() => void) => {
    const u1 = tasks.onStateChange(cb);
    const u2 = onSelectionChange(cb);
    return () => {
      u1();
      u2();
    };
  };

  /** Find the first dock of a content type in the CURRENT layout (looking
   *  through tab groups, remembering the owning group + tab index). */
  const findDockOfType = (
    contentType: string,
  ): { dockId: DockId; groupId: DockId | null; tabIndex: number | null } | null => {
    const walk = (
      node: DockNode,
      group: { groupId: DockId; tabIndex: number } | null,
    ): { dockId: DockId; groupId: DockId | null; tabIndex: number | null } | null => {
      switch (node.type) {
        case "panel":
        case "embed":
          return node.contentType === contentType
            ? { dockId: node.id, groupId: group?.groupId ?? null, tabIndex: group?.tabIndex ?? null }
            : null;
        case "tabs": {
          for (let i = 0; i < node.children.length; i++) {
            const found = walk(node.children[i], { groupId: node.id, tabIndex: i });
            if (found) return found;
          }
          return null;
        }
        case "row":
        case "col": {
          for (const child of node.children) {
            const found = walk(child, null);
            if (found) return found;
          }
          return null;
        }
        default:
          return null;
      }
    };
    return walk(domain.dockingLayout.root, null);
  };
  const dockOfTypeExists = (contentType: string): boolean => findDockOfType(contentType) != null;

  /** The content type of a dock id in the current layout (through tabs'
   *  active tabs); null when unknown / no single content. */
  const contentTypeOfDock = (dockId: DockId | null): string | null => {
    if (dockId == null) return null;
    const walk = (node: DockNode): string | null => {
      switch (node.type) {
        case "panel":
        case "embed":
          return node.id === dockId ? node.contentType : null;
        case "tabs": {
          for (const child of node.children) {
            const found = walk(child);
            if (found != null) return found;
          }
          return null;
        }
        case "row":
        case "col": {
          for (const child of node.children) {
            const found = walk(child);
            if (found != null) return found;
          }
          return null;
        }
        default:
          return null;
      }
    };
    return walk(domain.dockingLayout.root);
  };

  // ---- geo (the world-map orb + the geo lists share one contract) ----
  const geoCtx: WorldMapContext = {
    getContinents: () =>
      regionsOfParent(null).map((r) => ({ id: r.id, name: r.name })),
    getCountries: (continentId) =>
      regionsOfParent(continentId).map((r) => ({ id: r.id, name: r.name })),
    getProvinces: (countryId) =>
      regionsOfParent(countryId).map((r) => ({ id: r.id, name: r.name })),
    getSelection: () => ({ ...geo.state.selection }),
    onSelectionChange: (cb) => geo.onStateChange(cb),
    select: (step) => {
      const r = geo.execute({ type: "SelectRegion", step });
      if (!r.ok) toastError(r.error.message);
    },
    getLocations: () => geo.state.locations.map((l) => ({ ...l })),
  };

  // ---- kanban (columns = the task PRIORITIES; data-driven colors) ----
  const PRIORITY_COLORS: Record<TaskPriority, string> = {
    urgent: "#ff8787",
    high: "#ffa8a8",
    medium: "#ffd43b",
    low: "#a9e34b",
  };
  const cardTemplate = createTeamTaskTemplate({ tasks });
  const kanbanCtx: KanbanContext = {
    getColumns: () =>
      TASK_PRIORITY_ORDER.map((p) => ({
        id: p,
        label: p.charAt(0).toUpperCase() + p.slice(1),
        color: PRIORITY_COLORS[p],
      })),
    getCards: () =>
      tasks.state.tasks.map((t) => ({ id: t.id, columnId: t.priority, order: t.order })),
    onStateChange: (cb) => onTasksOrSelection(cb),
    moveCard: (cardId, columnId, order) => {
      // a drop re-prioritizes + repositions in ONE discrete write —
      // UpdateTask patches both fields (one undo step)
      const r = tasks.execute({
        type: "UpdateTask",
        id: cardId,
        patch: { priority: columnId as TaskPriority, order },
      });
      if (!r.ok) toastError(r.error.message);
    },
    cardTemplate,
    getSelectedCardId: () => selectedTaskId,
    selectCard: (cardId) => {
      setSelectedTask(cardId);
      setSelectedDay(null);
    },
  };

  // ---- gantt (phases = row bands; bars = tasks with period + order) ----
  const ganttCtx: GanttContext = {
    getPhases: () => tasks.state.phases.map((p) => ({ id: p.id, label: p.label, color: p.color })),
    getBars: () =>
      tasks.state.tasks.map((t) => ({
        id: t.id,
        phaseId: t.phaseId,
        order: t.order,
        startDay: t.startDay,
        endDay: t.endDay,
        color: t.color,
      })),
    getDayRange: () => {
      const ts = tasks.state.tasks;
      if (ts.length === 0) return { firstDay: 0, lastDay: 30 };
      const starts = ts.map((t) => t.startDay);
      const ends = ts.map((t) => t.endDay);
      return { firstDay: Math.min(...starts) - 2, lastDay: Math.max(...ends) + 2 };
    },
    onStateChange: (cb) => onTasksOrSelection(cb),
    reorderBar: (id, order) => {
      const r = tasks.execute({ type: "UpdateTask", id, patch: { order } });
      if (!r.ok) toastError(r.error.message);
    },
    moveBar: (id, startDay, endDay, coalesceKey) => {
      const r = tasks.execute(
        { type: "UpdateTask", id, patch: { startDay, endDay } },
        coalesceKey != null ? { coalesceKey } : undefined,
      );
      if (!r.ok) toastError(r.error.message);
    },
    barTemplate: cardTemplate,
    getSelectedBarId: () => selectedTaskId,
    selectBar: (barId) => {
      setSelectedTask(barId);
      setSelectedDay(null);
    },
  };

  // ---- period calendar (periods = the tasks; icon markers = manual day
  //      markers layered over derived per-task start-day icons) ----
  const DAY_ICON_CYCLE = ["flag", "star", "bolt", "note", "check", "heart"] as const;
  /** Colors cycled through for calendar-created periods (data colors). */
  const CREATED_PERIOD_COLORS = ["#ffd43b", "#ff8787", "#a9e34b", "#63e6be", "#b197fc", "#ffa8a8"] as const;
  const calendarCtx: PeriodCalendarContext = {
    getPeriods: () =>
      tasks.state.tasks.map((t) => ({
        id: t.id,
        label: t.title,
        startDay: t.startDay,
        endDay: t.endDay,
        color: t.color,
      })),
    getDayIcons: () => {
      // DERIVED: every task's start day carries a stable icon (by index);
      // MANUAL markers (domain state) override the derived ones
      const icons: Record<number, string> = {};
      const ts = tasks.state.tasks;
      for (let i = 0; i < ts.length; i++) {
        icons[ts[i].startDay] = DAY_ICON_CYCLE[i % DAY_ICON_CYCLE.length];
      }
      for (const [key, icon] of Object.entries(tasks.state.dayMarkers)) {
        icons[Number(key)] = icon;
      }
      return icons;
    },
    onStateChange: (cb) => onTasksOrSelection(cb),
    selectDay: (day) => {
      // a day click selects the day AND the first task covering it (the
      // cross-dock selection); empty days clear the task selection
      setSelectedDay(day);
      const covering = tasks.state.tasks.find(
        (t) => t.startDay <= day && day <= t.endDay,
      );
      setSelectedTask(covering?.id ?? null);
    },
    selectPeriod: (id) => {
      setSelectedDay(null);
      setSelectedTask(id);
    },
    getSelectedPeriodId: () => selectedTaskId,
    getSelectedDay: () => selectedDay,
    createPeriod: (startDay, endDay) => {
      // a day-range drag creates a NEW task in the first phase (one
      // undoable AddTask; the new task becomes the selection)
      const state = tasks.state;
      const phase = state.phases[0];
      if (!phase) {
        toastError("no phases — add a phase first");
        return;
      }
      const order =
        state.tasks.filter((t) => t.phaseId === phase.id).reduce((m, t) => Math.max(m, t.order), -1) + 1;
      const id = `tk${state.nextId + 1}`;
      const r = tasks.execute({
        type: "AddTask",
        task: {
          id,
          title: `Period D+${startDay}–D+${endDay}`,
          description:
            "Created by dragging a day range on the calendar. Rename it, drag it to a priority lane on the kanban, and pull its bar on the gantt to plan the working window.",
          priority: "medium" as TaskPriority,
          phaseId: phase.id,
          order,
          startDay,
          endDay,
          assigneeIds: [],
          color: CREATED_PERIOD_COLORS[state.tasks.length % CREATED_PERIOD_COLORS.length],
        },
      });
      if (!r.ok) {
        toastError(r.error.message);
        return;
      }
      setSelectedTask(id);
    },
    movePeriod: (id, startDay, endDay, coalesceKey) => {
      const r = tasks.execute(
        { type: "UpdateTask", id, patch: { startDay, endDay } },
        coalesceKey != null ? { coalesceKey } : undefined,
      );
      if (!r.ok) toastError(r.error.message);
    },
    setDayMarker: (day, iconId) => {
      const r = tasks.execute({ type: "SetDayMarker", day, iconId });
      if (!r.ok) toastError(r.error.message);
    },
  };

  // ---- tables (the spreadsheet editor contract over a table engine) ----
  const makeTableContext = (table: FoundationEngine<TableState, TableOperation>): TableEditorContext => ({
    getColumns: () => table.state.columns.map((c) => ({ id: c.id, label: c.label, width: c.width })),
    getRows: () => table.state.rows.map((r) => ({ id: r.id, label: r.label, cells: [...r.cells] })),
    onStateChange: (cb) => table.onStateChange(cb),
    setCell: (rowId, colIndex, value, coalesceKey) => {
      const r = table.execute(
        { type: "SetCell", rowId, colIndex, value },
        coalesceKey != null ? { coalesceKey } : undefined,
      );
      if (!r.ok) toastError(r.error.message);
    },
    addRow: (afterId) => {
      const id = `tr${table.state.nextId + 1}`;
      const n = table.state.rows.length + 1;
      const r = table.execute({ type: "AddRow", row: { id, label: `Row ${n}`, cells: [] }, afterId });
      if (!r.ok) toastError(r.error.message);
    },
    removeRow: (rowId) => {
      const r = table.execute({ type: "RemoveRow", id: rowId });
      if (!r.ok) toastError(r.error.message);
    },
    addColumn: (at, label) => {
      const id = `tc${table.state.nextId + 1}`;
      const r = table.execute({ type: "AddColumn", column: { id, label, width: 120 }, at });
      if (!r.ok) toastError(r.error.message);
    },
    removeColumn: (colIndex) => {
      const r = table.execute({ type: "RemoveColumn", colIndex });
      if (!r.ok) toastError(r.error.message);
    },
    renameColumn: (colIndex, label) => {
      const r = table.execute({ type: "RenameColumn", colIndex, label });
      if (!r.ok) toastError(r.error.message);
    },
    resizeColumn: (colIndex, width, coalesceKey) => {
      const r = table.execute(
        { type: "ResizeColumn", colIndex, width },
        coalesceKey != null ? { coalesceKey } : undefined,
      );
      if (!r.ok) toastError(r.error.message);
    },
    // ---- Excel-grade capabilities (merges + cell colors) ----
    getMerges: () => table.state.merges.map((m) => ({ ...m })),
    mergeCells: (rowId, colIndex, rowSpan, colSpan) => {
      const r = table.execute({ type: "MergeCells", rowId, colIndex, rowSpan, colSpan });
      if (!r.ok) toastError(r.error.message);
    },
    unmergeCells: (rowId, colIndex) => {
      const r = table.execute({ type: "UnmergeCells", rowId, colIndex });
      if (!r.ok) toastError(r.error.message);
    },
    getCellColors: () => ({ ...table.state.cellColors }),
    setCellColor: (cells, color) => {
      const r = table.execute({ type: "SetCellColor", cells, color });
      if (!r.ok) toastError(r.error.message);
    },
  });
  const membersTableCtx = makeTableContext(membersTable);
  const geoTableCtx = makeTableContext(geoTable);

  // Step 6 — Content-type → live component factory ("app registers content
  // types → component mapping"). Mounted by the docking surface, disposed
  // on re-render/unmount.
  //
  // TABLE PANEL BINDING: the layout's two stock table-editor panels
  // ("Team Members" / "Geo Locations") are indistinguishable at the content
  // type level, so the composition binds PANEL IDS to table KINDS — the
  // first unbound table panel to mount gets "members", the second "geo"
  // (bound panels keep theirs across re-renders — dock re-renders unmount +
  // remount the same panel ids; the binding is only released when the panel
  // no longer exists in the layout, i.e. it was closed). EXTRA table docks
  // (both kinds already bound) mount a fresh TRANSIENT table engine — not
  // persisted, not in undo — disposed with the panel.
  const tableBindings = new Map<string, "members" | "geo">();
  const transientTables = new Map<string, FoundationEngine<TableState, TableOperation>>();

  const panelContent: PanelContentRegistry = {
    "world-map": (host) => mountWorldMapOrb(geoCtx, host),
    "geo-lists": (host) => mountGeoLists(geoCtx, host),
    "period-calendar": (host) => mountPeriodCalendar(calendarCtx, host),
    kanban: (host) => mountKanban(kanbanCtx, host),
    gantt: (host) => mountGantt(ganttCtx, host),
    "table-editor": (host, panelId) => {
      let kind = tableBindings.get(panelId) ?? null;
      if (kind == null) {
        const bound = new Set(tableBindings.values());
        if (!bound.has("members")) kind = "members";
        else if (!bound.has("geo")) kind = "geo";
      }
      if (kind != null) {
        tableBindings.set(panelId, kind);
        const dispose = mountTableEditor(kind === "members" ? membersTableCtx : geoTableCtx, host);
        return () => {
          dispose();
          // keep the binding across re-renders (the panel still exists in
          // the layout); release it only when the panel itself is gone
          if (find(domain.dockingLayout.root, panelId) == null) tableBindings.delete(panelId);
        };
      }
      // both kinds already bound → a fresh transient table (scratch space)
      const transient = new FoundationEngine<TableState, TableOperation>(
        engine,
        createTableState(),
        tableHooks("table.changed"),
      );
      transientTables.set(panelId, transient);
      const dispose = mountTableEditor(makeTableContext(transient), host);
      return () => {
        dispose();
        transientTables.delete(panelId);
      };
    },
    // (the DEV PANEL is not a dock — it is the FLOATING dock-tree editor the
    //  shell mounts through DockingRootOptions.devPanel; see shellOptions)
  };

  /** The app's "add dock" entries for the context menu's Layout submenu: one
   *  per LIVE panel content type the composition can mount. The
   *  right-clicked dock rides along as the insert target so the new panel
   *  lands beside it. */
  const layoutAdditions = (dockId: DockId | null): LayoutAddition[] => {
    const target = dockId != null ? { targetId: dockId } : undefined;
    return [
      { label: "Add World Map Panel", commandId: "docking.add-world-map", data: target },
      { label: "Add Geo Lists Panel", commandId: "docking.add-geo-lists", data: target },
      { label: "Add Calendar Panel", commandId: "docking.add-period-calendar", data: target },
      { label: "Add Kanban Panel", commandId: "docking.add-kanban", data: target },
      { label: "Add Gantt Panel", commandId: "docking.add-gantt", data: target },
      { label: "Add Table Editor Panel", commandId: "docking.add-table-editor", data: target },
      { label: "Add Dock Tree Panel", commandId: "docking.add-dev-tree", data: target },
    ];
  };

  /** The app's SELECTION command section — the context menu's ITEM
   *  category: the commands acting on the CURRENTLY SELECTED TASK (the
   *  shared selection driven by the kanban / gantt / calendar). */
  const selectionSection = (): { header: string; commandIds: string[] } | null => {
    const task = selectedTask();
    if (!task) return null;
    return {
      header: `Selected: ${task.title}`,
      commandIds: [
        "tasks.set-priority-urgent",
        "tasks.set-priority-high",
        "tasks.set-priority-medium",
        "tasks.set-priority-low",
        "tasks.delete-selected",
      ],
    };
  };

  /** The app's CROSS-DOCK RELATIONS section — the context menu's third main
   *  category: the selected task as a PROCESSING item in the app's other
   *  docks (reveal in kanban / gantt / calendar — the entry for the dock
   *  the menu opened on is redundant and omitted). */
  const relationsSection = (dockId: DockId | null): ContextualRelationsSection | null => {
    const task = selectedTask();
    if (!task) return null;
    const ownType = contentTypeOfDock(dockId);
    const entries = [
      { contentType: "kanban", label: "Reveal in Kanban", commandId: "tasks.reveal-in-kanban" },
      { contentType: "gantt", label: "Reveal in Gantt", commandId: "tasks.reveal-in-gantt" },
      {
        contentType: "period-calendar",
        label: "Reveal in Calendar",
        commandId: "tasks.reveal-in-calendar",
      },
    ]
      .filter((target) => target.contentType !== ownType)
      .map((target) => ({
        label: target.label,
        commandId: target.commandId,
        disabled: !dockOfTypeExists(target.contentType),
      }));
    if (entries.length === 0) return null;
    return { header: `Process "${task.title}" in`, entries };
  };

  const ui = new UIManager({
    engine,
    domain,
    settings,
    themes,
    shortcuts,
    panelContent,
    layoutAdditions,
    selectionSection,
    relationsSection,
    appSwitcher: opts?.appSwitcher,
    // the settings panel's UI Components tab: this app's reusable UI
    // component registry (icon + subtitle + preview + owned settings)
    uiComponents: () => createTeamUiComponents(settings),
    defaultLayout: defaultTeamDockLayout,
    // the observability surfaces: the status-bar bell's feed + the Plugins
    // settings tab's collapsible boxes
    notifications,
    logs,
    pluginRegistry,
  });

  // Step 7 — Register all team application commands + default shortcuts.
  // (docs/04 §3.2 step 11: register commands and queries; docs/02 §8.5.)
  registerTeamCommands({
    engine,
    domain,
    undo,
    tasks,
    geo,
    membersTable,
    geoTable,
    ui,
    settings,
    themes,
    shortcuts,
    selection,
  });

  // user-rebound shortcuts (the Shortcuts settings tab) persist under
  // `shortcuts.bindings` — apply them now, AFTER the defaults were bound.
  applyPersistedShortcutBindings(shortcuts, settings);

  // Step 8 — Apply the effective theme tokens to the document (no-op when
  // headless — the theme service guards `document`).
  // (docs/04 §3.2 step 14: activate application.)
  applyThemeToDocument(themes, ui.getSettings());

  const application: TeamApplication = {
    engine,
    notifications,
    logs,
    pluginRegistry,
    domain,
    undo,
    tasks,
    membersTable,
    geoTable,
    geo,
    doc,
    ui,
    settings,
    themes,
    shortcuts,
    platform,
    // the FLOATING dev panel (dock-tree editor) rides the shell's docking
    // options: its "add panel" grid gets this app's live content types
    shellOptions: {
      docking: {
        devPanel: {
          addPanelPresets: [
            { label: "World Map", contentType: "world-map", minW: 240, minH: 240 },
            { label: "Geo Lists", contentType: "geo-lists", minW: 220, minH: 260 },
            { label: "Calendar", contentType: "period-calendar", minW: 220, minH: 260 },
            { label: "Kanban", contentType: "kanban", minW: 300, minH: 260 },
            { label: "Gantt", contentType: "gantt", minW: 320, minH: 260 },
            { label: "Table", contentType: "table-editor", minW: 260, minH: 200 },
          ] satisfies DockTreeAddPreset[],
        },
      },
    },
    dispose: () => {
      // Shutdown sequence: unsubscribe UI first, then the document engine
      // (flushing any trailing debounced save), then dispose the runtime;
      // drop the transient tables + panel bindings; remove the debug hook
      // (docs/04 §4.4).
      pluginRegistry.deactivateAll();
      detachObservability();
      ui.dispose();
      doc.dispose();
      engine.dispose();
      transientTables.clear();
      tableBindings.clear();
      if (typeof window !== "undefined") {
        delete (window as unknown as { __teamshell?: unknown }).__teamshell;
      }
    },
  };

  // Step 9 — Development/verification hook (guarded; never part of the
  // dependency graph). `window.__teamshell` exposes the assembled team
  // application for console inspection and automated verification (the
  // graphics app keeps `__appshell`; the two never collide).
  if (typeof window !== "undefined") {
    (window as unknown as {
      __teamshell?: {
        application: TeamApplication;
        engine: AppEngine;
        domain: DockingDomainEngine;
        tasks: FoundationEngine<TeamTaskState, TeamTaskOperation>;
        membersTable: FoundationEngine<TableState, TableOperation>;
        geoTable: FoundationEngine<TableState, TableOperation>;
        geo: FoundationEngine<GeoState, GeoOperation>;
        doc: TeamDocumentEngine;
        ui: UIManager;
      };
    }).__teamshell = { application, engine, domain, tasks, membersTable, geoTable, geo, doc, ui };
  }

  return application;
}
