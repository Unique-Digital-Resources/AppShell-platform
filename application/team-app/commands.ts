/**
 * Team Application — Commands
 * =================================
 * Command definitions + handlers + registration for the TEAM app. Mirrors
 * the graphics app's command-system/commands.ts structure, with the BASE
 * DOCKING COMMANDS coming from the SHARED module
 * (`../command-system/docking-commands`) — the same insert / tab / embed /
 * close / collapse / tabs-operations / add-panel handlers the graphics app
 * registers, so every docking-surface affordance (corner-bar ✕, drag-to-
 * reparent, the context menu's Close/Collapse, per-dock min sizes, tab
 * operations) works identically in both applications. On top of those, the
 * team app registers:
 *
 *   - the eight shared `app.*` shell commands (undo/redo, palette,
 *     settings, dev panel, theme cycle/set, reset layout) — mirrored 1:1;
 *   - one add-dock command per live content type (world map / geo lists /
 *     calendar / kanban / gantt / table editor) built from the shared
 *     placement factory;
 *   - `tasks.add-task` / `tasks.remove-last` (demo convenience routes
 *     through the team-task foundation engine — one undo step each).
 *
 * Every user-facing operation is a registered command (docs/01 §5: "one
 * command, multiple interfaces"); commands are fire-and-forget intents
 * whose feedback flows through the EventBus (`app.toast`).
 *
 * Architecture position: application/team-app (application-specific
 * commands; docs/02 §5.1).
 * Spec: docs/02-formal-architecture-specification.md §8 (Command and Action
 * Architecture), §8.5 (Shortcut Architecture), §9.1 (Commands); docs/04 §5
 * (Command Execution Flow).
 */

import {
  type AppEngine,
  type CommandHandler,
  type CommandResult,
  type CommandInput,
  type ShortcutRegistry,
} from "@shared/app-engine";
import {
  type ContentType,
  type DockId,
  type DockNode,
  type DragMode,
  type GeoOperation,
  type GeoState,
  type TableOperation,
  type TableState,
  type TaskPriority,
  type TeamTaskOperation,
  type TeamTaskState,
} from "@shared/domain-foundation";
import { applyThemeToDocument, type ThemeRegistry } from "@shared/reusable-ui/vanilla/docking/themes";
import type { DockingDomainEngine } from "../domain-engine/docking-domain-engine";
import type { UndoCoordinator } from "../domain-engine/undo-coordinator";
import type { FoundationEngine } from "./foundation-engine";
import {
  BASE_DOCKING_COMMAND_SPECS,
  createDockingCommandHandlers,
  makeAddDockPanelHandler,
  makeDevTreeToggleHandler,
  registerCommandSpecs,
  type CommandSpec,
} from "../command-system/docking-commands";
import type { Settings } from "../command-system/settings-schema";
import { asSettingsReader } from "../command-system/settings-schema";
import type { UIManager } from "../frontend/ui-manager"; // type-only: avoids a module cycle

/** Everything the team command handlers need (bound as closures). */
export interface TeamCommandDeps {
  engine: AppEngine;
  domain: DockingDomainEngine;
  /** Cooperative multi-resource undo/redo (docking + tasks + tables + geo). */
  undo: UndoCoordinator;
  /** The team-task foundation engine (users/roles/phases/tasks). */
  tasks: FoundationEngine<TeamTaskState, TeamTaskOperation>;
  /** The geo foundation engine (selection + pinned sites). */
  geo: FoundationEngine<GeoState, GeoOperation>;
  /** The team-members table foundation engine. */
  membersTable: FoundationEngine<TableState, TableOperation>;
  /** The geo-locations table foundation engine. */
  geoTable: FoundationEngine<TableState, TableOperation>;
  ui: UIManager;
  settings: Settings;
  themes: ThemeRegistry;
  shortcuts: ShortcutRegistry;
  /** The SHARED TASK SELECTION (view-level, app-wide): the item the item
   *  commands (delete / priority) and the reveal commands act on. */
  selection: { get(): string | null; set(id: string | null): void };
}

// ---------- command input shapes ----------

export interface ThemeInput {
  themeId: string;
}

function asTheme(data: unknown): ThemeInput {
  return data as ThemeInput;
}

// ---------- handler factory ----------

/** Build the team command set bound to the engine/domain/registry bundle.
 *  The BASE docking commands come from the shared module; everything below
 *  is the team app's own routing. */
function createTeamCommandHandlers(deps: TeamCommandDeps): Record<string, CommandHandler> {
  const { domain, undo, settings, themes } = deps;
  const settingsReader = asSettingsReader(settings);

  /** Add-dock command factory (the shared placement + uniquifying helper):
   *  inserts a NEW panel of a live content type beside the resolved target
   *  dock, label auto-uniquified ("Kanban", "Kanban 2", …). */
  const addDockPanel = (spec: {
    label: string;
    contentType: ContentType;
    minW?: number;
    minH?: number;
  }): CommandHandler => makeAddDockPanelHandler(domain, deps.ui, spec);

  // the BASE docking command set (insert / tab / embed / close / collapse /
  // tabs operations / add-panel) — identical to the graphics app's
  const dockingHandlers = createDockingCommandHandlers({
    engine: deps.engine,
    domain,
    ui: deps.ui,
  });

  return {
    ...dockingHandlers,

    "app.undo": {
      execute(): CommandResult {
        if (!undo.canUndo()) return { success: false, error: "nothing to undo" };
        undo.undo();
        return { success: true };
      },
    },
    "app.redo": {
      execute(): CommandResult {
        if (!undo.canRedo()) return { success: false, error: "nothing to redo" };
        undo.redo();
        return { success: true };
      },
    },
    "app.command-palette.open": {
      execute(): CommandResult {
        domain.eventBus.publish({ type: "app.command-palette.open" });
        return { success: true };
      },
    },
    "app.settings.open": {
      execute(): CommandResult {
        domain.eventBus.publish({ type: "app.settings.open" });
        return { success: true };
      },
    },
    // the DEV PANEL: a FLOATING dock-tree editor window outside the docking
    // tree — the toggle flips the ui.show_dev_panel setting and the docking
    // surface's dev-panel reconciler applies the visibility
    "app.toggle-dev-panel": makeDevTreeToggleHandler(domain, deps.ui, {
      get: (key, fallback) => String(settings.get(key, fallback) ?? fallback),
      set: (key, value) => settings.set(key, value),
    }),
    "app.toggle-theme": {
      execute(): CommandResult {
        const all = themes.all();
        const idx = all.findIndex((t) => t.id === themes.activeId);
        const next = all[(idx + 1) % all.length];
        themes.set_active(next.id);
        settings.set("ui.theme_id", next.id);
        applyThemeToDocument(themes, settingsReader);
        domain.eventBus.publish({ type: "app.toast", payload: { label: `theme: ${next.name}`, mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "app.set-theme": {
      execute(input: CommandInput): CommandResult {
        const { themeId } = asTheme(input.data);
        if (!themes.set_active(themeId)) return { success: false, error: "unknown theme" };
        settings.set("ui.theme_id", themeId);
        applyThemeToDocument(themes, settingsReader);
        domain.eventBus.publish({ type: "app.toast", payload: { label: `theme: ${themes.activeTheme.name}`, mode: "insert" as DragMode } });
        return { success: true };
      },
    },
    "app.reset-layout": {
      execute(): CommandResult {
        domain.eventBus.publish({ type: "app.reset-layout" });
        return { success: true };
      },
    },

    // ---- docking add-panel routes (the generic add-panel + one command
    //      per live content type; handlers from the shared factory) ----
    // ---- add-dock commands (context menu Layout options + palette) ----
    "docking.add-world-map": addDockPanel({ label: "World Map", contentType: "world-map", minW: 240, minH: 240 }),
    "docking.add-geo-lists": addDockPanel({ label: "Geo Lists", contentType: "geo-lists", minW: 220, minH: 260 }),
    "docking.add-period-calendar": addDockPanel({ label: "Calendar", contentType: "period-calendar", minW: 220, minH: 260 }),
    "docking.add-kanban": addDockPanel({ label: "Kanban", contentType: "kanban", minW: 300, minH: 260 }),
    "docking.add-gantt": addDockPanel({ label: "Gantt", contentType: "gantt", minW: 320, minH: 260 }),
    "docking.add-table-editor": addDockPanel({ label: "Table", contentType: "table-editor", minW: 260, minH: 200 }),

    // ---- team-task routes (demo convenience through the foundation) ----
    "tasks.add-task": {
      execute(): CommandResult {
        const state = deps.tasks.state;
        const phase = state.phases[0];
        if (!phase) return { success: false, error: "no phases" };
        const order = state.tasks.filter((t) => t.phaseId === phase.id).length;
        const id = `tk${state.nextId + 1}`;
        const r = deps.tasks.execute({
          type: "AddTask",
          task: {
            id,
            title: "New Task",
            description:
              "Freshly created task — assign owners in the members table, drag it to a priority lane on the kanban, and pull its bar on the gantt to plan the working window. The description scrolls in the marquee whenever the card is hovered.",
            priority: "medium" as TaskPriority,
            phaseId: phase.id,
            order,
            startDay: 30,
            endDay: 34,
            assigneeIds: [],
            color: "#ffd43b",
          },
        });
        if (!r.ok) return { success: false, error: r.error.message };
        deps.engine.eventBus.publish({
          type: "app.toast",
          payload: { label: `added task ${r.outcome.label.replace("add task ", "")}`, mode: "insert" },
        });
        return { success: true };
      },
    },
    "tasks.remove-last": {
      execute(): CommandResult {
        const state = deps.tasks.state;
        const last = state.tasks[state.tasks.length - 1];
        if (!last) return { success: false, error: "no tasks" };
        const r = deps.tasks.execute({ type: "RemoveTask", id: last.id });
        if (!r.ok) return { success: false, error: r.error.message };
        deps.engine.eventBus.publish({
          type: "app.toast",
          payload: { label: `removed task ${last.title}`, mode: "insert" },
        });
        return { success: true };
      },
    },

    // ---- SELECTED-TASK item commands (the context menu's item category) ----

    "tasks.delete-selected": {
      execute(): CommandResult {
        const id = deps.selection.get();
        const task = deps.tasks.state.tasks.find((t) => t.id === id);
        if (!task) return { success: false, error: "no task selected" };
        const r = deps.tasks.execute({ type: "RemoveTask", id: task.id });
        if (!r.ok) return { success: false, error: r.error.message };
        deps.selection.set(null);
        deps.engine.eventBus.publish({
          type: "app.toast",
          payload: { label: `deleted task ${task.title}`, mode: "insert" },
        });
        return { success: true };
      },
    },
    ...(["urgent", "high", "medium", "low"] as const).reduce<
      Record<string, CommandHandler>
    >((acc, priority) => {
      acc[`tasks.set-priority-${priority}`] = {
        execute(): CommandResult {
          const id = deps.selection.get();
          const task = deps.tasks.state.tasks.find((t) => t.id === id);
          if (!task) return { success: false, error: "no task selected" };
          const r = deps.tasks.execute({
            type: "UpdateTask",
            id: task.id,
            patch: { priority: priority as TaskPriority },
          });
          if (!r.ok) return { success: false, error: r.error.message };
          deps.engine.eventBus.publish({
            type: "app.toast",
            payload: { label: `${task.title} → ${priority}`, mode: "insert" },
          });
          return { success: true };
        },
      };
      return acc;
    }, {}),

    // ---- CROSS-DOCK REVEAL commands (the relations category): the
    //      selected task as a processing item in its other docks ----
    ...revealCommand("tasks.reveal-in-kanban", "kanban", "Kanban"),
    ...revealCommand("tasks.reveal-in-gantt", "gantt", "Gantt"),
    ...revealCommand("tasks.reveal-in-calendar", "period-calendar", "Calendar"),
  };

  /** Find the first dock of a content type in the CURRENT layout (looking
   *  through tab groups — remembering the owning group + tab index so the
   *  reveal can ACTIVATE the tab before focusing). */
  function findDockOfType(
    contentType: ContentType,
  ): { dockId: DockId; groupId: DockId | null; tabIndex: number | null } | null {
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
    return walk(deps.domain.dockingLayout.root, null);
  }

  /** One reveal command: focus (and tab-activate) the first dock of the
   *  content type; the shared selection drives what it shows. */
  function revealCommand(
    commandId: string,
    contentType: ContentType,
    label: string,
  ): Record<string, CommandHandler> {
    return {
      [commandId]: {
        execute(): CommandResult {
          const id = deps.selection.get();
          if (id == null) return { success: false, error: "no task selected" };
          if (!deps.tasks.state.tasks.some((t) => t.id === id)) {
            return { success: false, error: "selected task no longer exists" };
          }
          const found = findDockOfType(contentType);
          if (!found) return { success: false, error: `no ${label} dock open` };
          if (found.groupId != null && found.tabIndex != null) {
            deps.ui.setActiveTab(found.groupId, found.tabIndex);
          }
          deps.ui.setFocused(found.dockId);
          return { success: true };
        },
      },
    };
  }
}

// ---------- definitions ----------

export type { CommandSpec } from "../command-system/docking-commands";

export const TEAM_COMMAND_SPECS: CommandSpec[] = [
  // app (mirrored)
  { id: "app.undo", name: "Undo", description: "Undo the last change (any workspace)", category: "App", defaultShortcut: "Ctrl+Z", icon: "undo" },
  { id: "app.redo", name: "Redo", description: "Redo the next change (any workspace)", category: "App", defaultShortcut: "Ctrl+Shift+Z", icon: "redo" },
  { id: "app.command-palette.open", name: "Open Command Palette", description: "Open the command palette", category: "App", defaultShortcut: "Ctrl+K", icon: "search" },
  { id: "app.settings.open", name: "Open Settings", description: "Open the settings dialog", category: "App", defaultShortcut: "Ctrl+,", icon: "settings" },
  { id: "app.toggle-dev-panel", name: "Toggle Dev Panel", description: "Show or hide the floating docking tree editor", category: "App", icon: "panel-right" },
  { id: "app.toggle-theme", name: "Toggle Theme", description: "Cycle to the next theme", category: "App", icon: "palette" },
  { id: "app.set-theme", name: "Set Theme", description: "Switch to a specific theme", category: "App" },
  { id: "app.reset-layout", name: "Reset Layout", description: "Restore the default docking layout", category: "App", icon: "rotate-ccw" },
  // docking — the team app's per-content-type add-dock commands (the BASE
  // docking command specs, including the generic docking.add-panel, live in
  // ../command-system/docking-commands and are registered alongside these)
  { id: "docking.add-world-map", name: "Add World Map Panel", description: "Dock a new world map orb panel beside the target dock", category: "Docking", icon: "circle" },
  { id: "docking.add-geo-lists", name: "Add Geo Lists Panel", description: "Dock a new cascading geo lists panel beside the target dock", category: "Docking", icon: "square-stack" },
  { id: "docking.add-period-calendar", name: "Add Calendar Panel", description: "Dock a new period calendar panel beside the target dock", category: "Docking", icon: "square" },
  { id: "docking.add-kanban", name: "Add Kanban Panel", description: "Dock a new kanban priority board beside the target dock", category: "Docking", icon: "layers" },
  { id: "docking.add-gantt", name: "Add Gantt Panel", description: "Dock a new gantt phase chart beside the target dock", category: "Docking", icon: "plus" },
  { id: "docking.add-table-editor", name: "Add Table Editor Panel", description: "Dock a new spreadsheet editor panel beside the target dock", category: "Docking", icon: "square" },
  // team tasks — the add/remove pair is bound to the KANBAN dock (the
  // context menu's "Dock: Kanban" category; the palette hides them outside
  // a kanban focus, mirroring the graphics app's board/layers commands)
  { id: "tasks.add-task", name: "Add Task", description: "Add a new task to the first phase (medium priority, days 30-34)", category: "Tasks", icon: "plus", context: "kanban" },
  { id: "tasks.remove-last", name: "Remove Last Task", description: "Remove the most recently added task (demo convenience)", category: "Tasks", icon: "x", context: "kanban" },
  // selected-task item commands (the context menu's item category)
  { id: "tasks.delete-selected", name: "Delete Selected Task", description: "Delete the currently selected task (kanban card / gantt bar / calendar period)", category: "Tasks", icon: "x" },
  { id: "tasks.set-priority-urgent", name: "Set Priority: Urgent", description: "Move the selected task to the Urgent lane", category: "Tasks" },
  { id: "tasks.set-priority-high", name: "Set Priority: High", description: "Move the selected task to the High lane", category: "Tasks" },
  { id: "tasks.set-priority-medium", name: "Set Priority: Medium", description: "Move the selected task to the Medium lane", category: "Tasks" },
  { id: "tasks.set-priority-low", name: "Set Priority: Low", description: "Move the selected task to the Low lane", category: "Tasks" },
  // cross-dock reveal commands (the relations category)
  { id: "tasks.reveal-in-kanban", name: "Reveal Selected Task in Kanban", description: "Focus the kanban board on the selected task", category: "Tasks" },
  { id: "tasks.reveal-in-gantt", name: "Reveal Selected Task in Gantt", description: "Focus the gantt chart on the selected task", category: "Tasks" },
  { id: "tasks.reveal-in-calendar", name: "Reveal Selected Task in Calendar", description: "Navigate the calendar to the selected task's period", category: "Tasks" },
];

/** Register all team application commands + bind their default shortcuts:
 *  the SHARED base docking commands (close / reposition / collapse / tabs
 *  operations / add-panel — the same set the graphics app registers) plus
 *  the team app's own spec table. */
export function registerTeamCommands(deps: TeamCommandDeps): void {
  const handlers = createTeamCommandHandlers(deps);
  registerCommandSpecs(deps.engine, deps.shortcuts, [...BASE_DOCKING_COMMAND_SPECS, ...TEAM_COMMAND_SPECS], handlers);
}
