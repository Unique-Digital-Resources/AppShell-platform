# Task 11-AGENT-E — Team-Users-Tasks Application (application/team-app)

## Scope (files created — NOTHING else touched; all under application/team-app/)

| File | Lines | What |
|---|---|---|
| `foundation-engine.ts` | 246 | Generic `FoundationEngine<S, Op>` over any of the three foundations |
| `seed.ts` | 251 | Digital-art-studio seed (roles/users/phases/10 tasks + 2 tables + geo) |
| `team-document.ts` | 212 | JSON document codec + `TEAM_DOCUMENT_STORAGE_KEY` + default dock layout |
| `document-engine.ts` | 207 | `TeamDocumentEngine` — debounced persistence owner + restore |
| `settings-schema.ts` | 50 | `TEAM_SETTINGS_SCHEMA` (ui.* copied verbatim) + re-exported Settings |
| `commands.ts` | 406 | `registerTeamCommands` + `TEAM_COMMAND_SPECS` (17 commands) |
| `team-task-template.ts` | 160 | The app's task-card template (badges/avatars/marquee, leak-guarded) |
| `team-task-template.css` | 76 | `.ttc-*` styles (theme vars only, data colors inline) |
| `composition.ts` | 553 | `createTeamApplication` — the full assembly + teardown |

Imports used (nothing new outside team-app): `@shared/app-engine`
(Bootstrap/ConfigStore/ShortcutRegistry/commandDefinition/makeHistoryEntry),
`@shared/domain-foundation` (the three environments' apply/clone/error
helpers + docking parse/serialize/find + `regionsOfParent`),
`@shared/reusable-ui` (the five mount functions + avatar/badge/marquee +
themes + `el`), siblings: `command-system/settings-schema` (Settings class
REUSED, not duplicated), `frontend/ui-manager`,
`domain-engine/{docking-domain-engine,undo-coordinator}`,
`platform/web/web-platform`.

## FoundationEngine design (1 paragraph)

One class parameterized in both state and op (`FoundationEngine<S, Op>`)
drives any foundation through a hooks adapter (`apply`/`clone`/
`errorToString`/`signal`) — everything else is the ColorsEngine machinery
lifted verbatim: `execute(op, {coalesceKey})` clones pre, applies through
the foundation's canonical pipeline, clones post, suppresses no-ops
(JSON deep-equality), appends a history entry carrying
`transactionId`+`coalesceKey`, and on displacement (coalesced top entry)
keeps the ORIGINAL step's preState so a whole gesture rewinds as one step;
failures roll back an open transaction (the DockingDomainEngine
discipline) and leave the state untouched (the foundation already
guarantees that on its candidate clone). Undo/redo participate through
`UndoParticipant` with an id-keyed `executedSteps` registry of full
pre/post snapshots (immune to cross-engine interleaving on the shared
history store); `compactHistory` prunes steps whose entries the store
truncated; `restore(next)` adopts a clone + marker entry (never
replayable); `markSaved` keys its persisted position BY SIGNAL so the four
engines never overwrite each other's marker; `mutate` is the transient
no-history write path. Signal names: `team-task.changed`, `table.changed`
(both tables), `geo.changed`.

## How table panel binding works

Both stock table-editor panels ("Team Members" / "Geo Locations") share
ONE content type, so `panelContent["table-editor"](host, panelId)` binds
panel IDs to table kinds via a composition-level
`tableBindings: Map<DockId, "members"|"geo">`: the first unbound table
panel to mount claims "members" (if unclaimed), the next "geo"; bound
panels keep their kind across dock re-renders because the binding is only
released in the panel's DISPOSE when `find(layout.root, panelId)` no
longer resolves — i.e. the panel was actually closed (a re-render's
unmount/remount still finds the panel in the already-committed new
layout, keeping the binding). Any EXTRA table dock (both kinds claimed)
mounts a fresh TRANSIENT `FoundationEngine<TableState>` seeded from
`createTableState()` — not persisted, not in undo — deleted from a
`transientTables` map in the panel's dispose. Every table view context is
built by one `makeTableContext(engine)` factory mapping the
`TableEditorContext` onto foundation ops (SetCell/ResizeColumn with
coalesce passthrough, AddRow/AddColumn with `tr{n}`/`tc{n}` ids minted
from `state.nextId + 1`).

## Marquee leak guard

`mountMarquee`'s rAF loop runs until dispose, but kanban/gantt re-renders
detach card hosts via `replaceChildren` with NO dispose callback (read +
confirmed in marquee.ts — no `isConnected` self-check). The template
therefore (1) renders a STATIC ellipsized description line first, (2)
lazily mounts the live marquee on the card host's FIRST `pointerenter`
(`{once:true}` — gantt bars never mount it at all since `.gt-bar-content`
is `pointer-events: none`), and (3) once live, a 1.5s watchdog
`setInterval` checks `host.isConnected` and disposes the marquee
(cancelling its rAF) shortly after any re-render detaches the card. No
permanently leaked rAF loops; at most one interval per hovered card,
self-terminating on detach.

## Verification

- `bunx tsc --noEmit -p tsconfig.json 2>&1 | grep -v "examples/\|skills/"` → **EMPTY** (clean).
- `bunx eslint application/team-app` → **clean** (exit 0).
- Default dock tree validated by parsing once under bun before finalizing
  (nextId 12, perfect round-trip through `treeToCompactString`).
- Headless smoke test (throwaway `/tmp/team-smoke.ts`, memory backend via
  WebPlatformAdapter's bun fallback, **deleted after running**):
  **53 passed, 0 failed** — seed layout (col root, nextId 12, all 7 stock
  panels), seed content (6/4/3/10, day ranges within 0..45, tables 6/3
  rows, geo Africa/Egypt + 3 locations), one op per engine + independent
  undo/redo through the coordinator (each engine restores its own), burst
  coalescing (2 ops + same key = 1 history entry; one undo rewinds the
  whole burst), commands (tasks.add-task defaults incl. days 30–34 medium
  #ffd43b, tasks.remove-last, docking.add-kanban → "Kanban 2" uniquified
  label + undo, docking.add-table-editor beside d2, app.set-theme →
  settings persist; 17 commands, 5 default shortcuts, 17 ui.* settings),
  persistence (exportDocument force-persists a fresh install; a row added
  via the engine lands in storage after the 400ms debounce; the saved text
  re-parses), restore (doc.restore(default) resets every section), and
  dispose (signal + event subscriber counts drop to 0; post-dispose calls
  inert).

## Composition order (mirrors graphics web-application.ts)

platform → engine (Bootstrap) → document load (persisted wins, parse
failure → default) → DockingDomainEngine(+markSaved) → UndoCoordinator(+
domain) → 4× FoundationEngine(+markSaved,+participant) →
TeamDocumentEngine → Settings/ThemeRegistry(mode+theme restore)/
ShortcutRegistry → view contexts (geoCtx/kanbanCtx/ganttCtx/calendarCtx/
2 table contexts + cardTemplate) → panelContent (6 types, table binding)
→ layoutAdditions (6 entries with right-clicked dock as target) →
UIManager(+defaultTeamDockLayout) → registerTeamCommands →
applyThemeToDocument → `window.__teamshell` hook → dispose
(ui.dispose → doc.dispose → engine.dispose → transient/binding maps
cleared → hook deleted).

## Notes for the next agent (targets wiring)

- The team app is NOT yet reachable from any page (by design — "targets
  imports YOU"): mount via `createTeamApplication({ appSwitcher })` from
  `@application/team-app/composition` in `targets/web/bootstrap.ts`
  (probably behind an app-switcher route/param like `/team`).
- `window.__teamshell` exposes
  `{application, engine, domain, tasks, membersTable, geoTable, geo, doc, ui}`
  for console verification (graphics keeps `__appshell`; no collision).
- The two stock table panels get members/geo by MOUNT ORDER (left-to-right
  DOM order of the tabs); extra table docks are scratch spaces.
- `tasks.add-task` places new tasks in the FIRST phase at its end, days
  [30,34], medium, #ffd43b — one undo step.
