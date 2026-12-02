/**
 * Team Application — Team Document (codec + default)
 * =======================================================
 * The team app's DOCUMENT FORMAT: a JSON object bundling the five persisted
 * sections — the team-task state (users/roles/phases/tasks), the two table
 * states (team members / geo locations), the geo state (drill selection +
 * pinned sites) and the compact docking tree text. Unlike the graphics
 * app's sectioned text codec (built on the app-engine document parser),
 * every foundation here already ships a JSON round-trip
 * (`teamTaskFromJson` / `tableFromJson` / `geoFromJson` — normalize +
 * validate inside), so the codec is a thin, robust shell over them.
 *
 *   {"name":"Team Studio","tasks":{…},"membersTable":{…},
 *    "geoTable":{…},"geo":{…},"docking":"col { … }"}
 *
 * Missing sections fall back to the SEED defaults; a present-but-invalid
 * section fails the parse (the composition then boots the default
 * document — never a broken state). A broken `docking` text falls back to
 * the default layout (a layout is always recoverable).
 *
 * Architecture position: application/team-app (application-specific
 * document codec).
 * Spec: docs/02-formal-architecture-specification.md §4.2 (Serialization
 * contracts), §5.4 (Application Composition); docs/03 §document.
 */

import {
  geoFromJson,
  parseDockTree,
  tableFromJson,
  teamTaskFromJson,
  type DockLayout,
  type GeoState,
  type TableState,
  type TeamTaskState,
} from "@shared/domain-foundation";
import {
  createDefaultGeoState,
  createDefaultTeamTaskState,
  createGeoTableState,
  createMembersTableState,
} from "./seed";

/** Storage key for the persisted team document. */
export const TEAM_DOCUMENT_STORAGE_KEY = "team_document";

// ─── Default docking layout ──────────────────────────────────────────────────

/** The default layout text (the compact dock-tree format — see the docking
 *  environment's serialization.ts header for the grammar). Top row: the
 *  world-map instrument beside a column of the geo lists + the two tables as
 *  tabs; bottom row: calendar / kanban / gantt over the shared day axis. */
export const DEFAULT_TEAM_DOCKING_TEXT = `col {
  row {
    panel "World Map" world-map min:340x360
    col {
      panel "Geo Lists" geo-lists min:200x260
      tabs "Tables" top {
        panel "Team Members" table-editor min:260x200
        panel "Geo Locations" table-editor min:260x200
      }
    }
  }
  row {
    panel "Calendar" period-calendar min:220x260
    panel "Kanban" kanban min:300x260
    panel "Gantt" gantt min:320x260
  }
}`;

/** The default docking layout (parsed from the fixed default text). */
export function defaultTeamDockLayout(): DockLayout {
  return parseDockTree(DEFAULT_TEAM_DOCKING_TEXT);
}

// ─── Document shape ──────────────────────────────────────────────────────────

/** The parsed document: every section as a live foundation state. */
export interface TeamDocumentData {
  name: string;
  tasks: TeamTaskState;
  membersTable: TableState;
  geoTable: TableState;
  geo: GeoState;
  /** The docking section as compact tree text (empty = default layout). */
  dockingText: string;
}

export type TeamDocumentParseResult =
  | { ok: true; data: TeamDocumentData }
  | { ok: false; error: string };

/** Input shape for {@link buildTeamDocument} (live states in). */
export interface TeamDocumentInput {
  name: string;
  tasks: TeamTaskState;
  membersTable: TableState;
  geoTable: TableState;
  geo: GeoState;
  dockingText: string;
}

// ─── Codec ───────────────────────────────────────────────────────────────────

/** Build the default document text (seed states + default layout). */
export function buildDefaultTeamDocument(): string {
  return buildTeamDocument({
    name: "Team Studio",
    tasks: createDefaultTeamTaskState(),
    membersTable: createMembersTableState(),
    geoTable: createGeoTableState(),
    geo: createDefaultGeoState(),
    dockingText: DEFAULT_TEAM_DOCKING_TEXT,
  });
}

/** The fixed default document (parsed lazily once, then cached — the seed
 *  is static so the parse either always works or is a programming error). */
let defaultDocumentText: string | null = null;
export function defaultTeamDocument(): string {
  if (defaultDocumentText === null) defaultDocumentText = buildDefaultTeamDocument();
  return defaultDocumentText;
}

/** Parse + per-section validate a document text. Missing sections fall
 *  back to the seed defaults; invalid sections fail the parse; a broken
 *  docking section falls back to the default layout. */
export function parseTeamDocument(text: string): TeamDocumentParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: `team document: not JSON (${e instanceof Error ? e.message : String(e)})` };
  }
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "team document: not an object" };
  }
  const obj = raw as Record<string, unknown>;

  const name = typeof obj.name === "string" && obj.name.trim().length > 0 ? obj.name.trim() : "Team Studio";

  // tasks (team-task environment)
  let tasks: TeamTaskState;
  if (obj.tasks == null) {
    tasks = createDefaultTeamTaskState();
  } else {
    const r = teamTaskFromJson(obj.tasks);
    if (!r.ok) return { ok: false, error: r.error };
    tasks = r.state;
  }

  // members table (table-grid environment)
  let membersTable: TableState;
  if (obj.membersTable == null) {
    membersTable = createMembersTableState();
  } else {
    const r = tableFromJson(obj.membersTable);
    if (!r.ok) return { ok: false, error: r.error };
    membersTable = r.state;
  }

  // geo table (table-grid environment)
  let geoTable: TableState;
  if (obj.geoTable == null) {
    geoTable = createGeoTableState();
  } else {
    const r = tableFromJson(obj.geoTable);
    if (!r.ok) return { ok: false, error: r.error };
    geoTable = r.state;
  }

  // geo (geo environment)
  let geo: GeoState;
  if (obj.geo == null) {
    geo = createDefaultGeoState();
  } else {
    const r = geoFromJson(obj.geo);
    if (!r.ok) return { ok: false, error: r.error };
    geo = r.state;
  }

  // docking (compact tree text; broken/missing → the default layout)
  let dockingText = "";
  if (typeof obj.docking === "string" && obj.docking.trim().length > 0) {
    try {
      parseDockTree(obj.docking);
      dockingText = obj.docking;
    } catch {
      dockingText = ""; // fall back to the default layout below
    }
  }
  if (dockingText.length === 0) dockingText = DEFAULT_TEAM_DOCKING_TEXT;

  return { ok: true, data: { name, tasks, membersTable, geoTable, geo, dockingText } };
}

/** Serialize the live states into the document text (fresh clones — the
 *  caller's states are never mutated or retained). */
export function buildTeamDocument(input: TeamDocumentInput): string {
  return JSON.stringify(
    {
      name: input.name,
      tasks: input.tasks,
      membersTable: input.membersTable,
      geoTable: input.geoTable,
      geo: input.geo,
      docking: input.dockingText,
    },
    null,
    2,
  );
}
