# ARCHITECTURE — Spec Concepts → Repository Locations

How the four specification documents map onto what is actually built here.
Read alongside `docs/01-short-introduction.md` (the conceptual tree) — this
file tells you where each concept *physically lives* and how faithfully it is
implemented **today** (see `CHECKPOINT.md` for status/deferred items).

## The five layers (docs/02 §3) → this repo

| Spec layer | Repo location | Status |
|---|---|---|
| Experience & Integration | `targets/web/bootstrap.ts` (web page mounts: `/` home, `/app` application) + future `targets/{desktop,mobile,headless}` | web only |
| Frontend / UI | `shared/reusable-ui/vanilla/**` (components, shell, styles, themes) + `application/frontend/ui-manager.ts` (UI Manager) | established |
| Application Core | `application/domain-engine/`, `application/command-system/`, `application/composition/`, `shared/domain-foundation/`, `shared/app-engine/` | established (docking domain only) |
| Platform | `application/platform/web/web-platform.ts` (web adapter: storage capability) | minimal web adapter |
| External Systems | — (future: website backend services, cloud, MCP) | not started |

## The three reusable packages (docs/01 §2, docs/02 §4)

### `shared/app-engine` — generic runtime (reusable, headless)
| Spec responsibility | File |
|---|---|
| Command execution infrastructure | `src/commands.ts` (CommandRegistry, CommandExecutor, definitions) |
| Event & signal infrastructure | `src/events.ts` (EventBus + SignalBus, panic-isolated) |
| Undo/redo + execution history | `src/history.ts` (HistoryStore, TransactionManager) |
| Runtime configuration | `src/configuration.ts` (Config, ConfigSchema, ConfigStore, Preferences) |
| Persistence contracts | `src/persistence.ts` (StorageBackend + memory/localStorage impls) |
| Task scheduling | `src/tasks.ts` (TaskManager, cancellation, progress) |
| Shortcut registry (data) | `src/shortcuts.ts` (KeyChord, parseChord, bindings — input handling lives in the UI shell) |
| Lifecycle | `src/index.ts` (AppEngine: created→initialized→running→stopped→disposed; Bootstrap) |

### `shared/domain-foundation` — headless domain (reusable)
| Spec responsibility | File |
|---|---|
| Docking environment (types, operations, validation, normalization) | `src/environments/docking/{types,model,operations,validation,normalization,error}.ts` |
| Docking serialization contract | `src/environments/docking/serialization.ts` (compact-text + JSON tree import/export) |
| Animation-track (timeline) environment — tracks/clips/keyframes/playback state, 11 ops, round-trip serialization | `src/environments/animation-track/` (types, model, operations, normalization, validation, error, serialization) |
| Canvas-2d (board) environment — shapes/selection/view/settings, 7 ops, pure lattice/align/snap geometry, round-trip serialization | `src/environments/canvas-2d/` (+ `geometry.ts`) |
| Layer-tree environment — nodes/parenting/structural ops | `src/environments/layer-tree/` + `src/relations/parenting.ts` (generic parenting) + `src/utilities/filtering.ts` |
| Audio environment — clip objects/volume/pitch, synth fallback | `src/environments/audio/` |
| Node-graph environment — nodes/typed sockets/links, cycle-safe, 8 ops | `src/environments/node-graph/` (**deferred enhancements** — see `CHECKPOINT.md` NEXT item 0: collapsible nodes, groups/frames, link rerouting, more node kinds, minimap, copy/paste, …) |
| Color environment — hex/rgb/hsl/hsv math + palettes/swatches, 8 ops | `src/environments/color/` |
| Team-task environment — users/roles(phases)/tasks (priority, phase+order, day period, assignees), 13 ops | `src/environments/team-task/` |
| Table-grid environment — spreadsheet model (columns/rows/cells), 8 ops | `src/environments/table-grid/` |
| Geo environment — the generated WORLD REGIONS tree (continent→country→province) + drill selection + locations | `src/environments/geo/` (+ `scripts/gen-world-regions.ts` generator) |
| Canvas-2d gradient fills — `ShapeItem.gradient` (2–16 sorted stops, `grad n pos "color"…` codec) | `src/environments/canvas-2d/` |
| World-3d environment — the 3D WORLD (Blender-parity Z-up convention): scene objects (kind/transform/size/color/visibility) on the UNORDERED scene-tree relation, turntable camera state, 3D calculations (`math3d.ts`: vectors, Euler-XYZ matrices matching three.js, TRS + hierarchical world matrices, world AABBs, framing distances, ray intersections), 9 ops, compact + JSON round-trip | `src/environments/world-3d/` (types, math3d, model, operations, normalization, validation, error, serialization) |
| Scene-tree relation — the UNORDERED sibling of parenting (sibling order is NOT domain data: deterministic display order derives from sort keys, no layout pass, order-insensitive equality) | `src/relations/scene-tree.ts` |
| Future environments (text_editor) | siblings of the above — not started |

Key domain rules (docs/01 §2 "Important distinction"): the foundation owns
logical layout + operations; the UI owns rendering, geometry, hit-testing and
drag/drop. The docking tree here is pure TypeScript — no DOM anywhere.

### `shared/reusable-ui` — vanilla implementation
| Spec responsibility | File |
|---|---|
| Component contracts (integration boundary) | `vanilla/contracts.ts`, `vanilla/docking/context.ts` (incl. panel-content registry), `vanilla/shell/context.ts` |
| Docking components | `vanilla/docking/{docking-root,dock-node-view,drop-overlay,splitter,dock-corner-bar,drag-mode,icons,dom}.ts` |
| Animation track editor component | `vanilla/track-editor/{context,track-editor-view}.ts` + `vanilla/styles/track-editor.css` |
| 2D board component (canvas) | `vanilla/board/{context,board-view}.ts` + `vanilla/styles/board.css` |
| Shell / command surfaces | `vanilla/shell/{app-shell,menu-bar,command-palette,settings-panel,context-menu,keyboard-shortcuts,footer}.ts` |
| Themes (data + document application) | `vanilla/docking/themes.ts` (ThemeRegistry, 4 themes, --dock-* CSS vars) |
| Styling | `vanilla/styles/{docking,shell,track-editor,board,layers,node-graph,color,viewport-3d}.css` |
| 3D viewport component (three.js, Blender-style grid floor) — Z-up turntable (MMB/Alt+LMB orbit, Shift pan, wheel ZOOM-TO-CURSOR, Ctrl+MMB zoom-drag, touch orbit/pinch), the shader grid floor (fwidth-antialiased minor/major lines, red X + green Y axes, adaptive power-of-ten decade crossfades, radial distance fade), persp⇄ortho toggle, axis navigation gizmo, object meshes + empties (plain-axes crosses), accent-outline selection, LMB raycast picking, numpad-style keys (1/3/7/5/./Home/Del) | `vanilla/world-3d/{context,viewport-3d}.ts` + `vanilla/styles/viewport-3d.css` |
| Scene tree outliner component — the UNORDERED scene tree in deterministic display order; click/ctrl/shift selection, dblclick inline rename, twisty collapse, visibility eye; scrolls with the shell's overlay scrollbars | `vanilla/world-3d/scene-tree-view.ts` |

## Application-specific systems (docs/02 §5)

| Spec system | File | Notes |
|---|---|---|
| Domain Engine (docking) | `application/domain-engine/docking-domain-engine.ts` | Owns authoritative DockLayout; executes operations through the clone→mutate→normalize→validate→commit pipeline; real undo/redo via pre/post trees keyed by history-entry id; transactions |
| Domain Engine (animation track) | `application/domain-engine/animation-track-engine.ts` + `animation-track-seed.ts` | Owns authoritative TimelineState; undoable structural ops + transient playhead/state channels; togglePlay/nextKey/prevKey/addTrack helpers |
| Domain Engine (2D board) | `application/domain-engine/board-engine.ts` + `board-seed.ts` | Owns authoritative BoardState; undoable ops + transient mutate (selection/view/settings); align/distribute/addShape helpers |
| Undo coordinator | `application/domain-engine/undo-coordinator.ts` | Cooperative multi-engine undo/redo over the shared HistoryStore — UndoParticipant interface, id-keyed dispatch |
| Command definitions (app) | `application/command-system/commands.ts` | 94 registered commands (`docking.*`, `app.*`, `timeline.*`, `board.*`, `layers.*`, `item.*`, `audio.*`, `graph.*`, `colors.*`, `document.*`) — the "one command, multiple interfaces" registry (docs/01 §5) |
| Settings schema (app) | `application/command-system/settings-schema.ts` | 16 `ui.*` + 14 `colors.*` properties (component options with `options` selects), persisted through platform storage |
| UI Manager | `application/frontend/ui-manager.ts` | Implements `DockingViewContext` + `ShellContext`; mirrors the domain layout; routes actions through the command pipeline; owns drag/focus/selection/toast state; delegates panel content to the composition-registered registry |
| Platform Integration | `application/platform/web/web-platform.ts` | Storage capability (localStorage w/ memory fallback) + capability reporting |
| Application Composition | `application/composition/web-application.ts` |
| Team app (second application) | `application/team-app/composition.ts` (+ foundation-engine, team-document, document-engine, commands, seed, team-task-template) | Same app engine / docking shell / theming; four FoundationEngine instances (team-task, 2× tables, geo) over its own JSON document |
| Multi-app switcher | `targets/web/bootstrap.ts` (APPLICATIONS registry) + `AppSwitcherInfo` on ShellContext | The shell's "Application" menu; switching = dispose + recompose in the same host | The composition root: platform → engines (docking + timeline + board) → undo coordinator → settings/themes/shortcuts → view-context adapters + panel-content registry → UI manager → command registration → theme application (docs/04 §3.2 order) |

## Website (docs/01 §9 `website/`)

| Part | File |
|---|---|
| Frontend (home page + app card) | `website/frontend/home/{home-page.ts,home.css}` |
| Frontend host — home page route `/` | `src/app/page.tsx` (mount shim → `mountWebsiteView`) + `src/app/{layout.tsx,globals.css}` |
| Frontend host — application route `/app` | `src/app/app/page.tsx` (mount shim → `mountApplicationView`) |
| Backend / auth / cloud / MCP | not started (Next.js API routes under `src/app/api/` are the natural home; Prisma is available) |

## Communication contracts (docs/02 §9) — implemented today

| Contract | Where | Notes |
|---|---|---|
| Command | app-engine `commands.ts` + ui-manager `executeCommand` | All user-facing mutations |
| Query | read models via context getters (`getLayout`, `engineInfo`, `commands`) | read-only, no state change |
| Event | app-engine `events.ts` (EventBus) | `app.toast`, `app.settings.changed`, … |
| Signal | app-engine `events.ts` (SignalBus) | `docking.changed` drives UI re-render |
| Snapshot / serialization | domain-foundation `serialization.ts` | compact text + JSON |
| Subscriptions | `onLayoutChange` / `onUiStateChange` / `onStateChange` | controlled lifetime via unsubscribe |

## State ownership (docs/02 §10) — who owns what here

| State | Owner |
|---|---|
| Docking tree (authoritative) | `DockingDomainEngine` (via Domain Foundation operations) |
| Timeline state (tracks/clips/kfs/playback) | `AnimationTrackEngine` (selection = view state in the component) |
| Board state (shapes/view/settings + selection) | `BoardEngine` |
| Shared undo history | app-engine HistoryStore via `UndoCoordinator` (id-keyed per-engine steps) |
| Layout mirror / drag / focus / selection / toast | `UIManager` (UI state — never authoritative) |
| Settings / theme id | `ConfigStore` (persisted via platform storage) |
| Runtime (history, commands, tasks) | `AppEngine` |

## Deployment profile (docs/02 §26)

Current profile = **Web**: browser UI, localStorage, no remote services, no
authentication. The composition root is the only place that would change for
another profile.

## What the architecture explicitly defers (docs/03 "first implementation")

The Contract & State-Model spec recommends starting simple. Aligned with that,
this repo implements: single-resource transactions (clone+validate+commit),
resource revisions via history position, in-memory event bus + signals, no
outbox, no plugins yet, no sync. The deferral list and next steps live in
`CHECKPOINT.md`.
