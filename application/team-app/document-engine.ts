/**
 * Team Application — Document Engine (persistence owner)
 * ===========================================================
 * The LIGHTWEIGHT source-of-truth coordinator for the team app. The
 * graphics app's GraphicsDocumentEngine mediates five engines with
 * self-healing syncs, bidirectional selection mirrors and animation links;
 * this app's sections are INDEPENDENT (no cross-engine invariants), so the
 * document engine is only the PERSISTENCE OWNER:
 *
 *   - subscribe to every foundation engine's onStateChange + the shared
 *     `docking.changed` signal;
 *   - every change schedules a save with a 400ms TRAILING DEBOUNCE (the
 *     gantt drag / table typing bursts re-serialize once per gesture, not
 *     once per event — same discipline as GraphicsDocumentEngine's
 *     queueSync → scheduleDocumentSave pipeline, minus the reconcile);
 *   - flush the pending save on export and dispose (no lost writes);
 *   - `restore(text)` swaps every section back in through each engine's
 *     restore gate (markers, not replayable history).
 *
 * Architecture position: application/team-app (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §5.4 (Application Composition); docs/03 §history, §document.
 */

import {
  parseDockTree,
  treeToCompactString,
  type DockLayout,
  type GeoOperation,
  type GeoState,
  type TableOperation,
  type TableState,
  type TeamTaskOperation,
  type TeamTaskState,
} from "@shared/domain-foundation";
import type { AppEngine, StorageBackend } from "@shared/app-engine";
import type { DockingDomainEngine } from "../domain-engine/docking-domain-engine";
import type { FoundationEngine } from "./foundation-engine";
import { buildTeamDocument, parseTeamDocument, TEAM_DOCUMENT_STORAGE_KEY } from "./team-document";

/** Trailing debounce for document saves (ms) — one save per burst. */
const TEAM_SAVE_DEBOUNCE_MS = 400;

/** What a restore reports back. */
export type TeamDocumentResult = { ok: true } | { ok: false; error: string };

export interface TeamDocumentEngineDeps {
  engine: AppEngine;
  /** The team-task foundation engine (users/roles/phases/tasks). */
  tasks: FoundationEngine<TeamTaskState, TeamTaskOperation>;
  /** The team-members table foundation engine. */
  membersTable: FoundationEngine<TableState, TableOperation>;
  /** The geo-locations table foundation engine. */
  geoTable: FoundationEngine<TableState, TableOperation>;
  /** The geo foundation engine (selection + pinned sites). */
  geo: FoundationEngine<GeoState, GeoOperation>;
  /** The docking domain engine (the shared layout owner). */
  docking: DockingDomainEngine;
  /** Platform storage (null = in-memory only). */
  storage: StorageBackend | null;
  /** The document text the composition booted from. */
  documentText: string;
  /** The document name. */
  name: string;
}

export class TeamDocumentEngine {
  private readonly engine: AppEngine;
  private readonly tasks: TeamDocumentEngineDeps["tasks"];
  private readonly membersTable: TeamDocumentEngineDeps["membersTable"];
  private readonly geoTable: TeamDocumentEngineDeps["geoTable"];
  private readonly geo: TeamDocumentEngineDeps["geo"];
  private readonly docking: DockingDomainEngine;
  private readonly storage: StorageBackend | null;
  private documentName: string;
  private currentText: string;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly disposers: Array<() => void> = [];
  private destroyed = false;

  constructor(deps: TeamDocumentEngineDeps) {
    this.engine = deps.engine;
    this.tasks = deps.tasks;
    this.membersTable = deps.membersTable;
    this.geoTable = deps.geoTable;
    this.geo = deps.geo;
    this.docking = deps.docking;
    this.storage = deps.storage;
    this.documentName = deps.name;
    this.currentText = deps.documentText;

    // every section change + every docking change schedules one debounced
    // save (microtask batching is unnecessary — no cross-engine healing;
    // the trailing debounce already collapses the bursts)
    this.disposers.push(
      this.tasks.onStateChange(() => this.scheduleSave()),
      this.membersTable.onStateChange(() => this.scheduleSave()),
      this.geoTable.onStateChange(() => this.scheduleSave()),
      this.geo.onStateChange(() => this.scheduleSave()),
    );
    const signalId = this.engine.signalBus.subscribe("docking.changed", () => this.scheduleSave());
    this.disposers.push(() => this.engine.signalBus.unsubscribe(signalId));
  }

  dispose(): void {
    // flush any trailing debounced save BEFORE tearing down (a pending
    // gesture save must not be lost when the app unmounts)
    this.flushSave();
    this.destroyed = true;
    for (const d of this.disposers) d();
    this.disposers.length = 0;
  }

  // ─── read models ────────────────────────────────────────────────────────

  get name(): string {
    return this.documentName;
  }

  /** The current document text (updated by every settled save). */
  get documentText(): string {
    return this.currentText;
  }

  // ─── export / restore ───────────────────────────────────────────────────

  /** Serialize NOW (cancelling any pending debounce) and return the text. */
  exportDocument(): string {
    // cancel any trailing debounce — the forced save below is the freshest
    this.flushSave();
    this.saveDocument(true);
    return this.currentText;
  }

  /** Replace the whole document: every engine restores its section, the
   *  docking layout restores, the current text + name update, and the
   *  result persists immediately. */
  restore(text: string): TeamDocumentResult {
    const parsed = parseTeamDocument(text);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const data = parsed.data;

    this.tasks.restore(data.tasks);
    this.membersTable.restore(data.membersTable);
    this.geoTable.restore(data.geoTable);
    this.geo.restore(data.geo);

    if (data.dockingText.trim().length > 0) {
      try {
        const layout: DockLayout = parseDockTree(data.dockingText);
        this.docking.restoreDocking(layout);
      } catch {
        // an unparseable docking section keeps the current layout
      }
    }

    this.documentName = data.name;
    this.currentText = text;
    this.persist();
    this.engine.eventBus.publish({ type: "team-document.restored", payload: { name: data.name } });
    return { ok: true };
  }

  // ─── debounced persistence ──────────────────────────────────────────────

  /** Trailing debounce: the serialize + storage write waits for the
   *  gesture to settle — one save per burst instead of one per event. */
  private scheduleSave(): void {
    if (this.destroyed) return;
    if (this.saveTimer != null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (!this.destroyed) this.saveDocument();
    }, TEAM_SAVE_DEBOUNCE_MS);
  }

  /** Run a pending debounced save NOW (export / dispose). */
  private flushSave(): void {
    if (this.saveTimer != null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  }

  private saveDocument(force = false): void {
    const text = buildTeamDocument({
      name: this.documentName,
      tasks: this.tasks.state,
      membersTable: this.membersTable.state,
      geoTable: this.geoTable.state,
      geo: this.geo.state,
      dockingText: treeToCompactString(this.docking.dockingLayout.root),
    });
    if (!force && text === this.currentText) return;
    this.currentText = text;
    this.persist();
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.save(TEAM_DOCUMENT_STORAGE_KEY, this.currentText);
    } catch {
      // storage unavailable — the document stays in memory only
    }
  }
}
