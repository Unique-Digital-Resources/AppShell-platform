# FILE-GUIDE — Read Only What Your Task Needs

The repo is ~14k lines. **Never explore it wholesale.** Find your task below,
read ONLY the listed files (in order), then implement. Line counts are
approximate so you can budget reading.

Legend: ★ = read fully · ◐ = skim (headers + key functions) · ✎ = the file you
will most likely EDIT.

---

## 1. Understand the current state

| Task | Read |
|---|---|
| "What exists / what's next?" | ★ `AGENT/CHECKPOINT.md` |
| "How does the architecture map to folders?" | ★ `AGENT/ARCHITECTURE.md` |
| "The big idea" | ★ `docs/01-short-introduction.md` |

## 2. Docking domain (headless logic)

| Task | Read |
|---|---|
| Add a docking operation (e.g. a new reparenting mode) | ★ `shared/domain-foundation/src/environments/docking/operations.ts` (583) ★ `.../types.ts` (200) ◐ `.../normalization.ts` ◐ `.../validation.ts` ✎ then `application/command-system/commands.ts` (add spec+handler) ✎ |
| Add a new node type (besides panel/row/col/tabs/embed) | ★ `.../types.ts` ★ `.../model.ts` ★ `.../operations.ts` ★ `.../normalization.ts` ◐ `.../validation.ts` ◐ `.../serialization.ts` — then EVERY switch over `node.type` in `shared/reusable-ui/vanilla/docking/dock-node-view.ts` + `drop-overlay.ts`, plus `treeToString` in `docking-root.ts` (follow the checklist in `/home/z/docking-clone/DOCKING_SYSTEM_SPEC.md` §17 "Adding a New Dock Type" if that repo is still cloned) |
| Add a capability flag (like `resizable`) | ★ `.../types.ts` (CapabilityName + can/isMovable) ◐ `.../operations.ts` (guard sites) ◐ `.../serialization.ts` (parse `!flag`) ✎ `shared/reusable-ui/vanilla/docking/dock-corner-bar.ts` (CAP_DEFS + toggle) |
| Change tree import/export format | ★ `.../serialization.ts` only |
| Domain bug: "operation rejected / tree invalid" | ★ `.../operations.ts` (apply pipeline) ★ `.../validation.ts` ★ `.../normalization.ts` |

**Docking domain path shorthand** (used above):
`shared/domain-foundation/src/environments/docking/`

## 2b. Timeline domain (animation track editor)

| Task | Read |
|---|---|
| Domain path shorthand | `shared/domain-foundation/src/environments/animation-track/` |
| Add a timeline op / change rules | ★ `…/animation-track/operations.ts` ★ `…/animation-track/types.ts` ◐ `…/normalization.ts` ◐ `…/validation.ts` ✎ then engine `application/domain-engine/animation-track-engine.ts` (execute pipeline) |
| Timeline serialization (JSON/compact) | ★ `…/animation-track/serialization.ts` only |
| Playback / playhead / transport behavior | ★ `application/domain-engine/animation-track-engine.ts` (mutatePlayhead channel) ◐ `shared/reusable-ui/vanilla/track-editor/track-editor-view.ts` (rAF loop, toolbar) |
| Keyframe channels (per-property kf) | ★ `…/animation-track/types.ts` (Keyframe.channel) ◐ `…/serialization.ts` (compact trailing word) ✎ `document-engine.applyAnimation` (per-channel eval) |
| Channeled keyframes on CLIP tracks (audio props) | ★ `…/animation-track/validation.ts` + `…/normalization.ts` (channel required, unchanneled dropped) ◐ `…/operations.ts` ✎ `document-engine.addKeyframeForAudio` |
| Audio domain foundation (model/ops/round-trip) | ★ `shared/domain-foundation/src/environments/audio/` ◐ `application/domain-engine/audio-engine.ts` (wraps it: history/no-op/coalescing) |
| Item tracks (track per object) | ★ `application/domain-engine/document-engine.ts` (ensureItemTracks, itemTrackOfLayer, auto-key, record flow) ★ `application/domain-engine/graphics-document.ts` (reconcileItemTracks migration) ◐ `application/composition/web-application.ts` (AddTrack/RemoveTrack policy) |
| Timeline content (default + migration) | ★ `application/domain-engine/graphics-document.ts` (DEFAULT_GRAPHICS_DOCUMENT + reconcileItemTracks) |

## 2c. Board domain (2D canvas)

| Task | Read |
|---|---|
| Domain path shorthand | `shared/domain-foundation/src/environments/canvas-2d/` |
| Add a board op / change rules | ★ `…/canvas-2d/operations.ts` ★ `…/canvas-2d/types.ts` ◐ `…/normalization.ts` ◐ `…/validation.ts` ✎ then engine `application/domain-engine/board-engine.ts` |
| Lattice / rotate / resize / align / snap math | ★ `…/canvas-2d/geometry.ts` (pure functions; verified against the source) |
| Board serialization | ★ `…/canvas-2d/serialization.ts` only |
| Canvas rendering / gestures (pan, zoom, rubber band, handles) | ★ `shared/reusable-ui/vanilla/board/board-view.ts` (the big one) ◐ `…/board/context.ts` |
| Board seed content | ★ `application/domain-engine/board-seed.ts` |

**Multi-engine undo (any domain):** ★ `application/domain-engine/undo-coordinator.ts` (UndoParticipant contract) + the engine's `applyUndoEntries/applyRedoEntries`. New engines MUST key steps by history-entry id — position indexing breaks when engines interleave appends.

## 3. App Engine (generic runtime)

| Task | Read |
|---|---|
| Add a command (generic infra behavior) | ◐ `shared/app-engine/src/commands.ts` ✎ `application/command-system/commands.ts` (that's where app commands go — the engine only provides the registry) |
| Change keyboard shortcut defaults / bindings | ★ `shared/app-engine/src/shortcuts.ts` ◐ `application/command-system/commands.ts` (COMMAND_SPECS defaultShortcut values) |
| History / undo behavior | ★ `shared/app-engine/src/history.ts` ★ `application/domain-engine/docking-domain-engine.ts` |
| Settings persistence / storage | ★ `shared/app-engine/src/persistence.ts` ★ `shared/app-engine/src/configuration.ts` ◐ `application/platform/web/web-platform.ts` |
| Events vs signals (when to use which) | ★ `shared/app-engine/src/events.ts` ◐ `AGENT/CONVENTIONS.md` §events |

## 4. Application wiring

| Task | Read |
|---|---|
| "How does a button click become a domain change?" | ★ `application/frontend/ui-manager.ts` (711 — the heart) ◐ `application/command-system/commands.ts` ◐ `application/domain-engine/docking-domain-engine.ts` |
| Add a new user-facing command (palette + menus + shortcut) | ★ `application/command-system/commands.ts` ✎ (add to COMMAND_SPECS + createCommandHandlers + optional defaultShortcut) — palette/menus/shortcuts pick it up AUTOMATICALLY from the registry |
| Wire a new UIManager action into the UI contract | ★ `shared/reusable-ui/vanilla/docking/context.ts` ✎ (add method) ★ `application/frontend/ui-manager.ts` ✎ (implement) + the component(s) that call it |
| Add a new content component to docks (new ContentType) | ★ `shared/reusable-ui/vanilla/docking/context.ts` (PanelContentRegistry) ✎ domain `ContentType` union (`…/docking/types.ts`) ✎ `shared/reusable-ui/vanilla/docking/icons.ts` (contentIcon case) ✎ then create the component under `shared/reusable-ui/vanilla/<name>/` + register in `application/composition/web-application.ts` (`panelContent` map) ✎ |
| Change startup composition / add a subsystem | ★ `application/composition/web-application.ts` ◐ `docs/04` §3.2 (startup order) |
| Add another platform (desktop/mobile) | ★ `application/composition/web-application.ts` ★ `application/platform/web/web-platform.ts` — create a sibling adapter + composition, and a new `targets/<platform>/` entry |

## 5. Docking UI (vanilla components)

| Task | Read |
|---|---|
| Understand the render model (rebuild vs targeted update) | ★ `shared/reusable-ui/vanilla/docking/docking-root.ts` (348) ★ `shared/reusable-ui/vanilla/docking/context.ts` |
| Panel / tabs / embed rendering, collapsed labels | ★ `shared/reusable-ui/vanilla/docking/dock-node-view.ts` (1280 — the big one) |
| Drop overlays (3×3 grid, embed split, tabs split) | ★ `shared/reusable-ui/vanilla/docking/drop-overlay.ts` |
| Splitters + connection dots | ★ `shared/reusable-ui/vanilla/docking/splitter.ts` |
| Any mouse-drag handle (new splitter/grip/handle) | ★ `shared/reusable-ui/vanilla/docking/dom.ts` (`trackMouseDrag` — the ONLY sanctioned drag-session helper; raw `document.addEventListener("mousemove"/"mouseup")` pairs are a bug: they ghost-drag when the mouse is released outside the iframe) |
| Per-dock controls (auto-hiding ⋯ toggle → SMART POSITION MENU) | ★ `shared/reusable-ui/vanilla/docking/dock-corner-bar.ts` ★ `…/docking/smart-position-menu.ts` (the floating menu itself: entries factory, keep-open rebuilds, liveness) ◐ `…/docking/dock-node-view.ts` (the tabs-bar corner cluster) ◐ `…/styles/docking.css` (`.dock-smart-*`, `.smart-*`, the auto-hide rules) |
| Drag modes (insert/tab/embed, modifier clamping) | ★ `shared/reusable-ui/vanilla/docking/drag-mode.ts` |
| Restyle the docking workspace | ★ `shared/reusable-ui/vanilla/styles/docking.css` (862) — class names are a CONTRACT with the TS components |

## 5b. Track editor + board components

| Task | Read |
|---|---|
| Track editor behavior/DOM/interactions | ★ `shared/reusable-ui/vanilla/track-editor/track-editor-view.ts` (~1180 — incl. per-property sub-rows + collapse groups) ◐ `…/context.ts` (contract: lane/keyframe templates, expansion persistence) |
| Per-property sub-rows / prop GROUPS / unit labels | ★ `…/track-editor-view.ts` (`groupChannels` usage in `renderLabelGroup`/`renderRowGroup`, `renderGroupLabel`/`renderGroupRow`, `setGroupExpanded`) ★ `…/context.ts` (`groupChannels`, `TrackChannelGroup`, `channelUnitLabel`, `renderGroupLabel` template hook) ◐ `…/styles/track-editor.css` (`.ate-chan-*`, `.ate-group-*`, `.ate-collapsed`, `.ate-group-collapsed`) |
| Keyframe shape designs + sub-row labels (app template) | ★ `application/frontend/track-template.ts` (glyph registry + record buttons) ◐ `shared/reusable-ui/vanilla/track-editor/context.ts` (TrackKeyframeTemplate) |
| Audio waveform clip content / animate buttons | ★ `application/frontend/audio-lane.ts` ◐ `…/audio-lane.css` |
| Track editor styling | ★ `shared/reusable-ui/vanilla/styles/track-editor.css` (`.ate-*` classes, --ate-* vars mapped to --dock-*) |
| Board rendering/gestures | ★ `shared/reusable-ui/vanilla/board/board-view.ts` (~1470 — canvas pipeline + gesture math) ◐ `…/context.ts` |
| Board styling | ★ `shared/reusable-ui/vanilla/styles/board.css` (minimal; colors read from --dock-* at render time) |
| Both: source-of-truth ports | The original components live at `/home/z/ui-components-clone/src/lib/components/{animation-track-editor,board}/` (may be deleted someday) |

## 5c. Color components (wheel / circle / ramp / ranges / swatches grid)

| Task | Read |
|---|---|
| All color contexts (ColorEditorContext, per-component options, ColorRampContext active-stop, ColorRangeContext) | ★ `shared/reusable-ui/vanilla/colors/context.ts` |
| The multi-shape wheel (triangle/square/disk/none, thickness/spacing/size/rotate) | ★ `…/colors/color-wheel.ts` (ported from the platform repo's ColorWheelPicker) |
| The harmony circle + rules engine | ★ `…/colors/color-circle.ts` + `…/colors/harmony.ts` (Adobe-Color-style; base = current color; actions surface for the chips row) |
| The gradient ramp (multi-stop, add/drag/remove, ACTIVE stop) | ★ `…/colors/color-ramp.ts` (the shape gradient editor) |
| The 1D range slider (hue/lightness/contrast/alpha) | ★ `…/colors/color-range.ts` + COLOR_RANGE_SPEC in `…/context.ts` |
| The swatches grid (the picker-tab content) | ★ `…/colors/picker-grid.ts` (responsive, drag-reorder, icon markers) |
| The app DOCKS (one per component + the swatches-group tab) | ★ `application/frontend/color-tool-panels.ts` (wheel/circle/ramp/ranges) ◐ `application/frontend/colors-panel.ts` (swatches group) ◐ `…/color-store.ts` (current color + ACTIVE gradient stop) |
| Component options as app settings (Colors tab) | ★ `application/command-system/settings-schema.ts` (`colors.*` keys) ◐ `shared/reusable-ui/vanilla/shell/settings-panel.ts` (Colors tab + selects) |
| Shape gradient model (stops, `grad` codec, painter) | ★ `shared/domain-foundation/src/environments/canvas-2d/types.ts` (ShapeGradientStop) ◐ `…/{normalization,validation,serialization}.ts` ◐ `board-view.ts` renderItem ◐ `application/domain-engine/document-engine.ts` (setShapeGradientOfLayer / setShapeGradientStopColor / selectedShapeGradient) |
| Colors styling | ★ `shared/reusable-ui/vanilla/styles/color.css` (`.col-*`) ◐ `application/frontend/colors-panel.css` (`.clp-*`, `.ctp-*`) |
| Source-of-truth ports | The originals live at `Unique-Digital-Resources/my_ui_components_platform` → `src/lib/components/color-{wheel,circle,ramp,range}/` + `src/lib/components/color-wheel/color-utils.ts` |

## 5d. Team-task app components (kanban / gantt / calendar / table / world map)

| Task | Read |
|---|---|
| All team-task view contexts (avatars/badges/marquee options, Kanban/Gantt contracts, TeamTaskCardTemplate) | ★ `shared/reusable-ui/vanilla/team-task/context.ts` |
| Kanban board (HTML5 dnd, midpoint drop, moveCard) | ★ `…/team-task/kanban.ts` ◐ `…/styles/team-task.css` (.kb-*) |
| Gantt (day ruler, phase bands, dominant-axis bar drags) | ★ `…/team-task/gantt.ts` (.gt-*) |
| Avatar / badge / marquee building blocks | ★ `…/team-task/{avatar,badge,marquee}.ts` |
| Period calendar (period tints w/ intersections, day icons) | ★ `…/calendar/period-calendar.ts` + `…/calendar/context.ts` (epoch-day helpers) |
| Spreadsheet editor (cell editing, keyboard nav, resize) | ★ `…/table-editor/table-editor-view.ts` + `…/table-editor/context.ts` |
| World map orb (local SVG asset, wrap-around spin, drill) | ★ `…/world-map/world-map-orb.ts` ◐ `public/vendor/svg-world-map/` (the asset) |
| Geo cascading lists | ★ `…/world-map/geo-lists.ts` |
| Team-task / table-grid / geo foundations | ★ `shared/domain-foundation/src/environments/{team-task,table-grid,geo}/` — the geo region tree is GENERATED (`bun run scripts/gen-world-regions.ts`, never hand-edit `world-regions.ts`) |
| The team app's engines (generic FoundationEngine) + document + commands + composition + seed | ★ `application/team-app/{foundation-engine,team-document,document-engine,commands,composition,seed,team-task-template}.ts` |
| The multi-app switcher (shell "Application" menu) | ★ `targets/web/bootstrap.ts` (APPLICATIONS registry) ◐ `shared/reusable-ui/vanilla/shell/context.ts` (AppSwitcherInfo) ◐ `application/frontend/ui-manager.ts` (appSwitcher/defaultLayout deps) |

## 6. Shell (menus, palette, settings)

| Task | Read |
|---|---|
| Menu bar items | ★ `shared/reusable-ui/vanilla/shell/menu-bar.ts` ✎ |
| Command palette behavior | ★ `shared/reusable-ui/vanilla/shell/command-palette.ts` ✎ |
| Settings panel rows | ★ `shared/reusable-ui/vanilla/shell/settings-panel.ts` ◐ `application/command-system/settings-schema.ts` ✎ (rows are generated from the schema) |
| Settings UI COMPONENTS tab (component list + previews + options) | ★ `…/shell/settings-panel.ts` (the tab) ★ `application/frontend/ui-component-gallery.ts` (graphics registry + preview builders) ◐ `application/team-app/ui-components.ts` (team registry) ◐ `shared/reusable-ui/vanilla/contracts.ts` (`UiComponentInfo`) |
| Settings SHORTCUTS tab (rebind chips + persistence) | ★ `…/shell/settings-panel.ts` (the tab) ★ `application/command-system/shortcut-persistence.ts` (boot apply + persist) ◐ `…/shell/context.ts` (`setShortcutBinding?`/`resetShortcutBindings?`) ◐ `application/frontend/ui-manager.ts` |
| Context menu items | ★ `shared/reusable-ui/vanilla/shell/context-menu.ts` ✎ |
| Global shortcuts | ★ `shared/reusable-ui/vanilla/shell/keyboard-shortcuts.ts` |
| Status footer | ★ `shared/reusable-ui/vanilla/shell/footer.ts` |
| Shell styling | ★ `shared/reusable-ui/vanilla/styles/shell.css` ✎ |

## 7. Website

| Task | Read |
|---|---|
| Site-wide chrome (nav + download button, footer, sections) | ★ `website/frontend/shared/site-chrome.ts` + `site.css` |
| Home page content/sections | ★ `website/frontend/home/home-page.ts` ✎ |
| Home page styling | ★ `website/frontend/home/home.css` ✎ |
| Theme editor page (`/theme-editor`) | ★ `website/frontend/theme-editor/theme-editor-page.ts` — the backend adapter lives in `targets/web/bootstrap.ts` (`createThemeEditorApi`) |
| Components gallery page (`/components`) | ★ `website/frontend/components/components-page.ts` |
| Docs (`/documentation`) / Roadmap (`/roadmap`) pages | ★ `website/frontend/docs/`, `website/frontend/roadmap/` |
| The ARCHIVED first home design (`/archive`) | ★ `website/frontend/legacy-home/legacy-home-page.ts` (self-contained, unmaintained) |
| Live component demos (the gallery catalog) | ★ `shared/reusable-ui/vanilla/gallery/` (23 demos, 4 families; `demosForApp(ids)` scopes to one app) |
| Add a website section | the page's own `-page.ts` + `.css` (pages build DOM in section order) |
| Navigation / routing between site pages and apps | ★ `targets/web/bootstrap.ts` (page mounts) ◐ `src/app/<route>/page.tsx` shims — real page links (`location.assign`), NOT hash routing |

## 8. Theming

| Task | Read |
|---|---|
| Add a theme | ★ `shared/reusable-ui/vanilla/docking/themes.ts` (DEFAULT_THEMES) ✎ |
| Change theme variables usage | ★ `themes.ts` + ◐ both CSS files (`--dock-*` variables) |
| Theme settings tab (in-app, three-pane) | ★ `shared/reusable-ui/vanilla/shell/settings-panel.ts` (`buildThemeTabBody`) + `styles/shell.css` (`.theme3-*`) |
| Why is a color wrong? | themes.ts (runtime vars) → `:root` fallbacks at top of `docking.css` AND `site.css` → inline styles in components |

## 9. Cross-cutting

| Task | Read |
|---|---|
| "Where is X?" for any symbol | `grep -rn "symbolName" shared application website targets src --include="*.ts*"` — then open only the hits |
| Verification before finishing work | ★ `AGENT/CHECKPOINT.md` §"What to check" |
| Deciding where new code belongs | ★ `AGENT/CONVENTIONS.md` |

---

## Files you should almost NEVER need to open

- `src/app/**` — 5 files, ~120 lines; only touched when a page mount itself breaks (`page.tsx` `/`, `app/page.tsx` `/app`, `layout.tsx`, `globals.css`)
- `src/lib/db.ts`, `prisma/**`, `db/**` — dormant website-backend plumbing
- `bun.lock`, `package.json` deps beyond what you're adding
- `.next/**`, `dev.log` (read only the tail, see CHECKPOINT)
- `examples/**`, `skills/**`, `tests/**`, `download/**`, `upload/**` — sandbox artifacts, not project code

## The 10 files that matter most (if you must prioritize)

1. `application/frontend/ui-manager.ts` — how everything is wired
2. `application/command-system/commands.ts` — the command surface
3. `application/domain-engine/docking-domain-engine.ts` — domain ownership
4. `shared/domain-foundation/src/environments/docking/operations.ts` — domain rules
5. `shared/reusable-ui/vanilla/docking/context.ts` — the UI integration contract
6. `shared/reusable-ui/vanilla/docking/dock-node-view.ts` — the renderer
7. `shared/reusable-ui/vanilla/docking/docking-root.ts` — the render model
8. `application/composition/web-application.ts` — assembly order
9. `targets/web/bootstrap.ts` — entry + routing
10. `shared/app-engine/src/commands.ts` — command infrastructure

### Session additions (see CHECKPOINT tail)
- `shared/domain-foundation/src/observability/` — notification/log MODEL.
- `shared/app-engine/src/{notifications,logging,plugins}.ts` — services + plugin registry.
- `shared/reusable-ui/vanilla/plugins/ui-accessibility.ts` — the built-in accessibility plugin.
- `shared/reusable-ui/vanilla/shell/notifications.ts` — status-bar bell + popover.
- `shared/reusable-ui/vanilla/docking/custom-tokens.ts` — element-scoped custom tokens.
- `application/domain-engine/observability-bridge.ts` — event→observability bridge.
- `application/vector-app/vector-config.ts` + `src/app/vector-app/page.tsx` — the focused vector app.
- Board layout: `justifyItems` (canvas-2d geometry), `board.align-*|distribute-*|justify-*` commands, SHIFT snap + guides in board-view.
- Dock text grammar: `grow:N` (parser + writer in docking serialization).
- `application/vector-app/vector-scope.ts` — the focused app's COMMAND SCOPE (contentTypes/categories/commandIds + commandInScope) — the vector studio's listings keep only the four vector docks' commands.
- `website/frontend/docs/docking-rules.ts` — the BINDING "UI Docking System Rules & Specs" sub-page (R-1…R-14); contributors MUST follow it — see CHECKPOINT tail.
- **Applications API stack (headless framework library)**: ★ `application/app-api/headless.ts` (createHeadlessApp — the assembly) ★ `application/app-api/tool-api.ts` (the UPPER tool APIs) ★ `shared/scene-language/src/{engine,parser}.ts` (the CSS-like scene language: diff + print) ★ `shared/domain-foundation/src/api/` (foundation API blocks) ◐ `shared/app-engine/src/api.ts` (engine API block) ◐ `application/app-api/scene-profiles.ts` (the per-app kind tables + change appliers). Consumers: ◐ `cli/appshell.ts`, ◐ `targets/web/appshell-api.ts` + `src/app/api/appshell/route.ts` (HTTP), ◐ `targets/web/api-console-api.ts` + `website/frontend/api-console/` (the console page). Example scripts: `docs/examples/*.scene`.
- Docking single-child rule: `docking/normalization.ts` + `model.ts` maybeUnwrap (containers/tabs with one child dissolve — a tabs group needs ≥2 members; root unwraps too).
