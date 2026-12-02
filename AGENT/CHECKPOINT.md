# CHECKPOINT — Project Status

> **This is the canonical status file.** Update it whenever something is
> established, deferred, or discovered. In-progress work gets a note in
> `_temp_md/` (see below); once finished, fold the result into this file and
> delete the note.
>
> Last updated: **2026-11-23 (session 26)** — "WEBSITE REDESIGN + THEME
> EDITOR EVERYWHERE + COMPONENTS GALLERY: (1) NEW shared/reusable-ui/
> vanilla/gallery/ — 23 LIVE component demos in 4 families (colors,
> editors, team-world, shell-docking) mounting the REAL reusable
> components over canned contexts/state factories (Tier A/B/C; docking +
> shell are themed miniatures); `demosForApp(ids)` scopes the catalog to
> one app (id-matched + the whole shell family). (2) WEBSITE became a
> real multi-page site: new shared chrome (website/frontend/shared/
> site-chrome.ts + site.css — sticky nav: Home/Theme Editor/Components/
> Documentation[coming soon]/Roadmap + the prominent DOWNLOAD button,
> footer, section factory); `/` REDESIGNED (hero + established-apps band:
> category tabs | vertical-scroll 3-col app grid | selected app's real
> SCREENSHOT with overlay info box — name/desc/repo/stars/forks all
> 'coming soon' — and the circular logo ring riding the box's top edge;
> screenshots in public/screenshots/) + explore band; the ORIGINAL design
> archived at `/archive` (moved to website/frontend/legacy-home/,
> mountLegacyHomePage — self-contained, unmaintained). (3) NEW
> `/theme-editor` — daisyUI-generator-style THREE-PANE page (theme select
> list | token category editor w/ mode toggle + reset | live NON-
> INTERACTIVE preview columns of every demo); edits flow through a
> bootstrap adapter (createThemeEditorApi) into the SAME ThemeRegistry +
> localStorage keys the apps use (appshell:ui.theme_id/theme_mode/
> theme_overrides — set_active/loadOverrides dance mirrored from
> ui-manager), applyThemeToDocument live; canvas demos re-mount on paint
> signature change, DOM demos follow the CSS vars; bootstrap's
> applyPersistedTheme now ALSO loads token overrides so every page
> follows custom tokens. (4) NEW `/components` — master-detail gallery
> (family-grouped list rail | LIVE INTERACTIVE preview + caption) over
> the whole catalog. (5) NEW `/documentation` (architecture explorer + the four spec docs +
> download card) and `/roadmap` (Now→Next→Future phases, every item
> tagged with part badges: App Engine/Domain Foundation/Domain Engines/
> Reusable UI/API-MCP/AI Agents/Platforms/Website; future = agents USE
> apps, BUILD on the core, in-chat interactive visuals). (6) IN-APP
> settings Theme tab REWORKED to the same three-pane layout (compact
> theme rows w/ swatch + mode chips | token categories | preview columns
> of THIS APP's demos via demosForApp(ctx.uiComponents ids), hosts
> pointer-events:none; canvas re-mount on themePaint signature in
> sync()); old theme-card/mockup/palette code + CSS removed. GOTCHA
> recorded: a grid of internally-scrolling panes needs
> grid-template-rows: minmax(0,1fr) — auto rows stretch to content and
> blow the dialog open. Website pages NEVER import outside website/
> (bootstrap injects capabilities via adapters; GalleryEntry/ThemeEditorApi
> are page-local structural types). VERIFIED: tsc + eslint clean; all 6
> routes 200; browser round-trips — website token edit (radius 8→16
> live + persisted in the app format), theme switch + per-theme override
> restore, app shows the website-made edit ('Corner radius 16' + reset
> worked), gallery master-detail switching, in-app 3-pane + theme
> switch; 390px no-overflow on /, /theme-editor, /components, /roadmap;
> VLM visual checks pass.
>
> ---
>
> **2026-11-23 (session 25)** — "OBJECT-LIFECYCLE NAMING FIX +
> GRADIENT STOP-ID PRESERVATION + FULL AUDIT VERIFICATION: the
> RESURRECTION bug (remove a rect, add a rect, 'the same rect returns')
> was root-caused to TWO defects in `nextShapeLayerName` (document-engine):
> (1) the name-scan regex was built from a template literal
> `` new RegExp(`^${label} (\d+)$`) `` whose `\d` collapses to a literal
> 'd' — NO name ever matched, so the scan never saw 'Rect 1'..'Rect N';
> (2) `shapeNameHighWater.set(shapeType, max)` stored `max`, NOT `max+1` —
> the high-water NEVER advanced. Consecutive adds minted DUPLICATE layer
> names ('Rect 1', 'Rect 1', …) at the IDENTICAL cascade spot
> ((count-1)*24 → same 80,150 after a delete), which read as the removed
> object returning. Duplicate names ALSO mis-bound the legacy NAME-keyed
> track resolution in ensureItemTracks/itemTrackOfLayer — the surviving
> same-named layer claimed the deleted one's track, its keyframes
> re-animated the shape, and the 'displacement of other shapes/groups' +
> 'tracks not removed with the object' perceptions. FIXED: the regex is
> string-built ('^' + label + ' ([0-9]+)$'), the high-water stores the
> ISSUED number, nextShapeLayerName returns {name, number}, and the add
> cascade keys on the SHAPE'S OWN sequence number wrapped every 8
> (((number-1)%8)*24 — the global layer-count cascade recycled the exact
> spot after a delete). VERIFIED in-browser: Rect 1 @-40,30, Rect 2
> @-16,54, delete+re-add → Rect 3 @8,78 (never a reuse). SECOND FIX:
> `normalizeItemGradient` (canvas-2d/normalization.ts) rebuilt stops as
> {position,color} — STRIPPING the stop `id` on every board operation;
> the seeded stable ids (gsN) vanished, gradient channels fell back to
> INDEX-derived keys (gs0/gs1 — reshuffling whenever a stop is added or
> removed, colliding across shapes). FIXED: the id survives
> normalization; the document now round-trips 'grad 2 gs1 0 … gs2 1 …'
> with the session-unique ids. AUDIT VERIFICATION (browser-verified, no
> code change needed — session 24 state): alpha drives real opacity
> (drag → 50% layer opacity, shape visibly faded, the former ×100/÷100
> scale bug fixed); solid ⇄ linear ⇄ radial switching works live AND
> persists (dormant stops kept in solid; 'shading' token only written
> when it differs from the stops-derived default); the Fill GROUP model
> is correct in the track editor (fillModeOfTrack + gradient.{stopId}.*
> channels + Position (Local) sub-groups) and the obj-props dock
> (SOLID → Fill>Color; GRADIENT → Fill>Gradient Points>Point N>(Color +
> Position (Local))); Position (Local) carries the track dots,
> Position (Global) is a derived read-only view with none; record-on-edit
> works at any playhead (drag at t=2.11s on a t=0-keyframed x recorded
> kf 2.11 + applied the move — no lock); radial swatches save as
> 'filltype \"radial\"' with stops + axis; the color wheel/circle grids
> and range/ramp markers are WHITE (rgba(255,255,255,…) everywhere);
> removing a layer cascades its track + keyframes away (layers-delete AND
> board-delete paths); the track editor's remove-track button removes the
> whole track with a tombstone (no empty-row resurrection on later board
> edits). NOTE: the timeline/obj-props 'Record X' on an EMPTY track
> creates the track lazily (ensureItemTracks defensive repair) — expected.
>
> ---
>
> **2026-11-21 (session 24)** — "WHOLE-ANIMATION MANAGEMENT +
> FREE GRADIENT GIZMO + COLOR-AS-GROUP TRACK EDITOR + COMBINED FILLS DOCK
> (old ramp/ranges docks RETIRED) + CONCENTRIC SHAPE GRIDS + SETTINGS MAIN
> TITLES REMOVED + SPLITTER-INPUT MIN PLUMBING: the TIMELINE now owns a LIST
> OF WHOLE ANIMATIONS (TimelineAnimation — each its own complete timeline
> state; AnimationTrackEngine.listAnimations/switchAnimation/addAnimation/
> removeAnimation/renameAnimation + onAnimationsChange; the constructor state
> is "an1"/Main) — the TRACK EDITOR toolbar renders the ANIMATION cluster
> (selection menu + create button + remove button behind a VERIFY POPUP; the
> last animation can never be removed; TrackEditorAnimations contract in
> track-editor/context.ts) and the board / 3D viewport / props docks follow
> the ACTIVE animation (undo/redo restore INTO the step's animation). The
> document format gained [animations] + per-animation [timeline.{id}] /
> [anim.{id}] dot-namespaced sections (section names now allow dots;
> single-"Main" documents keep the legacy [timeline]/[anim] shape; the doc
> engine derives per-animation animLinks and saves the active id; audio
> track links validate against the UNION of all animations' tracks). The
> BOARD GRADIENT GIZMO is now FREE (Illustrator/Inkscape): the axis endpoints
> and radial center are UNCLAMPED (they may sit anywhere on the board; the
> document gaxis/grad-center/grad-radius validation relaxed accordingly),
> the gizmo is drawn + hit-tested INDEPENDENT of the lattice display mode,
> and its handles take PRIORITY over the resize/rotate handles. The
> standalone COLOR RAMP + COLOR RANGES DOCKS ARE GONE (content types
> unregistered, commands removed, mount functions deleted; a boot migration
> converts persisted color-ramp/color-ranges panels into Color Fills; the
> COMBINED fills dock owns both components behind the solid/linear/radial
> toggle). The TRACK EDITOR's groupChannels now gives every multi-unit group
> its FULL membership (Color = hue/lightness/contrast/alpha always; Position
> = x/y or position.x/y/z; Camera; Audio) so the COLOR group never degrades
> into a bare unit row — consistent with the props dock and the gradient
> per-stop groups. The WHEEL SHAPE GRIDS are CONCENTRIC REPETITIONS OF THE
> SHAPE'S OWN OUTLINE from the same center (square: nested squares + the 8
> symmetry axes; triangle: homothetic nested triangles about the centroid +
> the 3 medians; snapping lands on outline×axis nodes — snapShapeSv's square
> uses the Chebyshev radius, the triangle the homothetic scale about the
> centroid). The COLOR CIRCLE's dots-mode grid is DENSITY-GUARDED (rings
> only carry dots that fit) with dark-halo dots (readable over the brightest
> hues). SETTINGS: the main section TITLES are REMOVED (the tab rail names
> the sections; pure-title sticky heads deleted — they stacked into each
> other and broke the other sticky tops), SettingDefinition carries min/max
> (number inputs clamp), and the theme editor's sticky head is the
> mode-toggle row itself. Smoke test: 181 commands.
>
> ---
>
> **2026-11-19 (session 23)** — "SMART POSITION MENU +
> CORNER AUTO-HIDE + UI COMPONENTS SETTINGS TAB + SPLITTER THICKNESS +
> SHORTCUTS SETTINGS TAB + COLOR WHEEL SNAP/GRID + TRACK EDITOR PROP
> GROUPS + SELECTION SYNC FIX: the corner buttons of docks and tabs bars
> are AUTO-HIDDEN (revealed on dock hover / keyboard focus / while their
> menu is open) and their click now opens the SMART POSITION MENU — a
> fixed-position floating menu (context-menu discipline: capture-phase
> outside pointerdown, Escape, wheel, blur, resize dismissal; keep-open
> rows rebuild in place; rAF liveness closes it when its dock disappears)
> carrying the docking COMMAND BUTTONS (drag-to-reposition grip row,
> collapse, auto-collapse, close, the five capability toggles; tabs bars:
> combine/collapse/auto-collapse/close) — its geometry is independent of
> any dock's dimensions (the old inline corner popups are GONE). SETTINGS
> gained two tabs: UI COMPONENTS (a selection list of the app's reusable
> components — icon + name + use-case subtitle — beside each component's
> PREVIEW + its settings/options, options rendered as SEGMENTED toggle
> groups; the registry is app-provided through ShellContext.uiComponents —
> 15 graphics entries incl. the Docking UI with a workspace mockup, 7 team
> entries) and SHORTCUTS (every command grouped by category with
> searchable, clickable rebind chips — click, press the combo, applies
> live; Backspace clears, Escape cancels; displaces the chord's previous
> owner; persists under the hidden `shortcuts.bindings` setting and
> re-applies at boot; Reset-all restores every default). UI docking
> settings gained `ui.splitter_thickness` (0 = theme value, overrides
> --dock-spl live). The COLOR WHEEL gained "always snap to grid" (hue
> picks + keyboard steps lock to a 24-division polar grid) + "grid style"
> (dots | lines drawn over the hue ring). The TRACK EDITOR now applies
> the OBJECT-PROPERTIES PROP-GROUP MODEL: a track's channels (units)
> group into Position/Rotation/Scale/Opacity/Fill/Camera/Audio (+
> trailing Other; groupChannels in track-editor/context.ts) — one group
> header + merged summary lane per multi-unit group with per-group
> collapse chevrons and a RECORD-ALL button (the objprops group
> register-all dot mirrored), single-unit groups collapse to the unit
> row, unit labels strip the group prefix (position.x → "X"). SELECTION
> SYNC FIXED (the 'objprops stuck on the vector object' bug): dock
> wrappers now also focus on POINTERUP (the 3D viewport/board canvases
> preventDefault their pointerdown, which SUPPRESSES the compatibility
> mouseup — focus never moved on canvas clicks before), and the
> object-properties family rule is LAST-SELECTION-WINS (a tracker diffs
> both engines' selection state; when both selections coexist the most
> recently CHANGED one owns the panel) — E2E-verified: vector → 3D
> click → panel flips to the scene object → vector click → flips back.
> tsc + eslint clean, smoke 94/94 (37 setting definitions), all verify
> scripts ALL PASS, dev.log clean, mobile 390px no overflow, browser
> errors empty."

### Previous sessions

**2026-11-16 (session 19)** — "DOCKING v1 RESTORED +
TABS-CHILDREN REPOSITION OVERLAY + FLOATING RESIZABLE DEV PANEL +
TAG PERSISTENCE FIX + SCENE-TREE FILTERS + COMPASS v2 (graphics app):
the total-freedom docking rework was REJECTED by the user ('not
suitable') — the v1 docking foundation + reusable UI were RESTORED from
`backup/docking-system-v1/` (dock-node-view / docking-root / drop-overlay
/ docking.css / types.ts; the four ADDITIVE tree-editor ops —
Adopt/MoveChild/FlipContainer/UnwrapContainer — and the five ctx methods
stay, they never touched drag UX) + the requested ONE addition:
TABS-CHILDREN REPOSITIONING — dragging a tab child over its OWN group
now shows the group's tabs-split overlay (like the embedded dock's
overlay) with FIXED semantics: group edges = 'Out ↑↓←→' (tear out
beside the group — applyInsert learned (a) a root-target wrap escape
and (b) a same-parent SPLICE-WITHOUT-UNWRAP so detach() no longer
dissolves the 2-tab group before the split lands), group center =
'As Tab' (re-append at end, applyTab same splice fix), sibling edges =
'Beside …' (split beside the active sibling — 2-tab groups dissolve
into a clean parent-level split), sibling center = 'Swap' (tab
reorder); the sibling target RETARGETS away from the drag source (the
active tab drags onto its first non-source sibling); external drags
keep v1 behavior 100% — E2E verified all five cell kinds + tab-bar
reorder + undo) + the DEV PANEL is FLOATING again (outside the docking
tree by design — it edits the tree): a draggable (header) + RESIZABLE
(E/S/SE handles, 260×240 min, viewport-clamped) window hosting the
interactive dock-tree editor (compact head; per-app add-panel presets
flow composition → bootstrap `shellOptions` → mountAppShell →
DockingRootOptions.devPanel); the 'dock-tree' panel kind is GONE
(union entry removed, both apps' registrations + add-dev-tree commands
removed, `app.toggle-dev-panel` flips the ui.show_dev_panel setting
again, `stripDockTreePanels` migration removes legacy dock-tree docks
from persisted layouts at boot) + TAG LOSS FIXED (root cause: the
DocumentEngine never subscribed to tagging.onStateChange — tags only
reached storage when ANOTHER engine changed, so a tag added last
vanished on reload/app-switch; reproduced live, fixed with the
subscription + importDocument now restores world3d/vectorFx/tags too
(previously silently skipped) + the scene-tree twisty is TRANSIENT
(World3dEngine.setExpanded — view state, never an undo step, Blender
parity; collapse entries no longer sit between a tag edit and Ctrl+Z)
— E2E: tag → reload → survives) + SCENE-TREE FILTERS (header funnel
toggles a bar: name substring + type select + tag select + ✕ clear;
matches + ancestor chains stay visible, expansion gates bypassed
while filtering like Blender's outliner, count shows visible/total,
twisty dims while filter-locked) + COMPASS v2 (SMALLER: 148→104px,
86px narrow docks; the REAL geometry is the click target — edges are
hit-stroked SEGMENTS along the projected cube edges (no midpoint
dots), vertices are hit-diamond CORNER markers; the roll ruler
AUTO-SNAPS to its 15° ticks while dragging — E2E: 40° drag → −45°)";
previous: session 16 "3D WORLD DOMAIN FOUNDATION
+ UNORDERED SCENE-TREE RELATION + THREE.JS 3D VIEWPORT DOCK (graphics
app): `world-3d` environment (Z-up Blender-parity convention; scene
objects with kind/transform/size/color on the new UNORDERED scene-tree
relation — parenting WITHOUT sibling order, unlike the layers editor's
ordered stack; `math3d.ts` 3D calculations: Euler-XYZ matrices matching
three.js, hierarchical world matrices, world AABBs, framing, ray
intersections; turntable camera state; 9 ops; compact+JSON round-trip)
+ the reusable three.js VIEWPORT component (Blender-style GRID FLOOR
re-derived from public behavior, no source consulted: fwidth-AA
minor/major lines, red X + green Y axes, adaptive power-of-ten decade
crossfades, radial fade; zoom-TO-CURSOR; turntable orbit MMB/Alt+LMB,
Shift pan, Ctrl+MMB zoom-drag, touch orbit/pinch; persp⇄ortho; axis
gizmo with click-to-view + drag-to-orbit; numpad keys 1/3/7/5/./Home;
LMB raycast picking with accent-outline selection; empties as
plain-axes crosses) + the SCENE TREE outliner dock (display order from
the relation's sort keys, click/ctrl/shift selection, dblclick rename,
twisty collapse, visibility eye) + World3dEngine (UndoParticipant,
coalesced transform gestures) + [scene3d] document codec + 27 new
scene3d.* commands (98→125, smoke refreshed) + the contextual-command
FAMILY rule (focused 3D dock + 3D selection → the scene3d Selected/
Process sections in the universal context menu) + default layout row
(Scene Tree + 3D Viewport)"; previous: session 15 "UNIVERSAL NATIVE-SCROLLBAR
KILL (src/app/globals.css: `* { scrollbar-width: none !important }` +
`::-webkit-scrollbar { display: none !important }` — an UNBEATABLE global
rule so no component stylesheet can ever reintroduce a builtin scrollbar;
the per-component native-scrollbar styling that tied `.osb-scope` on
specificity and won by source order is REMOVED from table-editor /
team-task / calendar / layers / layers-panel css — E2E: zero computed-
scrollbar offenders on /, /graphics-app and /teams-app, 22 overlay thumbs
live); CALENDAR INTERACTIVITY + VISIBLE MARKINGS (the view now ANCHORS TO
THE DATA — today only when a period is within ±45 days, else the nearest
period's month, so a January-period document never opens on an empty
November; day click selects the day + the covering task; band click
selects the period (accent rings); DRAG ACROSS DAYS creates a period
(AddTask, one undo step); DRAG A BAND moves it, DRAG ITS CAPS resizes it
(one coalesced UpdateTask per gesture, live range preview + floating
chip); Alt+click cycles a day's icon marker (SetDayMarker op — new
`dayMarkers` state on the team-task foundation, persisted + undoable;
manual markers override the derived per-task start-day icons); reveal
navigation: a CROSS-DOCK-selected period navigates the view to its month
(gated: local day-clicks keep the view); KANBAN COLUMN COLLAPSE (chevron →
slim rotated-label rail that stays a drop target) + CARD SELECTION
(click/right-click/Enter — shared app-wide selection); GANTT BAR RESIZE
HANDLES (start/end edges, live preview, one moveBar per gesture) + ZOOM
(−/+/Fit, 8–64px/day, grid scrolls when zoomed) + TODAY marker line +
BAR SELECTION; SPREADSHEET EXCEL GRADE (range selection anchor+focus —
mouse drag / Shift+click / Shift+arrows / row+column+corner header clicks
/ Ctrl+A; Delete clears the range with ONE coalesce key; MERGED CELLS —
new table-grid `merges` state + MergeCells/UnmergeCells ops (index-
shifting bookkeeping on Add/RemoveColumn, subsume-inside/overlap-error,
normalization de-overlap first-wins); CELL COLORS — new `cellColors` state
+ SetCellColor op + an 8-swatch toolbar palette; FORMULAS — a pure
tokenizer+parser+evaluator in the component (=SUM/AVERAGE/MIN/MAX/COUNT,
+ - * / unary-, parens, A1 refs, ranges in args, #VALUE!/#DIV/0!/
#SYNTAX!/#CYCLE!, recursion through formulas, depth cap 32); toolbar +
status bar (active-cell ref + fx + Sum/Avg/Min/Max/Count of the
selection); click now SELECTS — editing starts via dblclick/F2/typing);
UNIVERSAL CONTEXTUAL COMMANDS (the context menu's three MAIN CATEGORIES
in every app: `Dock: <type>` — the selected dock's bound commands
(team: tasks.add/remove-task are kanban-contextual now; labels title-
cased), `Selected: <item>` — the item commands (team: 4 priority +
delete-selected on the SHARED TASK SELECTION — a view-level selection
store driving kanban card + gantt bar + calendar period rings), and NEW
`Process "<item>" in` — CROSS-DOCK RELATIONS (ShellContext.relationsSection
+ UIManager provider; team: Reveal in Kanban/Gantt/Calendar commands that
focus+tab-activate the target dock (the current dock's own entry
omitted); graphics: Reveal in Layers / Edit Color in Wheel / Show in Node
Graph) — graphics command count 95→98, smoke expectations refreshed)";
previous: session 14 "NAMED APP ROUTES
(`/graphics-app` + `/teams-app` — one mount shim per app in src/app, the
bootstrap's APPLICATIONS registry carries each app's own path, the
Application menu + home cards navigate with real page loads, and the old
`/app` permanently redirects to the persisted app); SHARED BASE DOCKING
COMMANDS (application/command-system/docking-commands.ts — insert/tab/
embed/close/collapse/tabs-ops/add-panel extracted from the graphics
command module, registered by BOTH apps — fixes 'cannot close, reposition
or change min size of any dock in the teams-app': the corner-bar ✕,
drag-reparent drops and the context-menu rows all execute through
docking.* commands that the team app simply never registered); WORLD MAP
= 2dMapOrb INSTRUMENT (world-map-orb.ts + world-map.css rebuilt as the
faithful port of the reference — globe disc with the wrap-around strip
pan (x wraps, y clamps ±85°, inertia), atmosphere + light overlays,
dashed day/night ring with the ROTATING SUN + time-of-day palettes
(DAY/MORNING/SUNSET/EVENING/NIGHT — the reference's theme toggles
deliberately dropped), 360-tick CIRCULAR LONGITUDE RULER + labels every
30°, HORIZONTAL LATITUDE RULER (-90…90 with accent zero) sliding with the
center latitude, the THUMB indicator on the ring, selection → ANIMATED
PAN + active marker (mainland-bbox heuristic, LNG_X0=466 calibration —
the stylized asset draws Greenwich ~10°W of the geometric position),
click-to-drill + hover + pinned-location markers kept; NO zoom — the
reference has none); OVERLAY SCROLLBARS ON THE WEBSITE (the home page
scrolls inside its own `.ash-viewport` with installOverlayScrollbars
scoped to the host; html/body overflow:hidden — NO native browser
scrollbar anywhere on any page)";
previous: session 13 "EMBED-HOST CONTENT FIX (the
embed center now mounts the host panel's own live component behind the
zones/floats — `.embed-center` in dock-node-view + docking.css; only
component-less hosts fall back to the flat embed-bg); COLOR
RECORD-ON-EDIT (editing an animated shape's color now update-or-CREATES
the color keyframe at the playhead — After Effects semantics — fixing
'first color keyframe freezes the shape's color/gradient';
setShapeColorOfLayer routes to the mediated path whenever the item track
animates color, and the SetItems auto-key arm creates the missing
keyframe); PER-APP HOME CARDS + DEEP LINKS (`/app?app=graphics|team` —
readRequestedAppId in targets/web/bootstrap.ts persists the choice; the
home page renders one card per hosted app with a kanban+gantt team
mockup); smoke-test count expectations refreshed (95 commands)";
previous: session 12 "COLOR SYSTEM FIXES
(lag: debounced saves + frame-coalesced gestures; shapes-not-interacting:
gradient-wins rendering + graph-driver color writes + multi-apply;
active-swatch identity ring; GRADIENT swatches; BOARD TOOLS zoom/fit dock)
+ the TEAM-USERS-TASKS APP: a second application over the same engine /
docking / theming (three new foundations — team-task, table-grid, geo
with the generated WORLD REGIONS tree; six reusable components —
world-map ORB, geo lists, period calendar, kanban, gantt, table editor;
the TeamTask template with avatars/badges/marquee; the multi-APP
SWITCHER in the shell)";
previous: session 11 "COLOR DOCKS REWORK: one
previous: session 10 "ADD-DOCK Layout options (context-menu Layout
submenu adds board / track editor / layers / nodes graph / color-picker
docks; multi-instance-safe live view actions)"; session 9 "DIGITAL
COLORS foundation (color math + swatches/palettes + the
wheel/circle/ramp/ranges editors + picker TABS + shape-color +
color-keyframe animation)"; session 8 "NODES-GRAPH vertical slice
(foundation + engine + reusable board-wrapped UI + app template +
[graph] codec) + update-only auto-key"; session 7 "Blender/Godot-style
per-property SUB-ROWS + keyframe-shape Templates + the audio domain
foundation (volume/pitch animation on the audio's own track)"
(session 6 "item tracks (one per object) + group compositing +
auto-key"; session 5 "history coalescing + no-op suppression, group-tag
area tint, cross-env item commands + scale, and the AUDIO processed-object
family (waveform track template)"; session 4 "command-driven layers +
timeline→board animation + the gesture-reset fix"; session 3 "layers
editor + graphics document"; session 2 "timeline + board vertical slices,
multi-engine undo"; 2026-11-07: establishment)

---

## ✅ ESTABLISHED (what exists and works)

### Session 23 — smart position menu, corner auto-hide, UI components + shortcuts settings tabs, wheel snap/grid, track editor prop groups, selection sync fix

- **SMART POSITION MENU** (`docking/smart-position-menu.ts` + `dock-corner-bar.ts`
  + `dock-node-view.ts` tabs cluster + `docking.css`): the corner buttons of
  docks (panels/embeds/floats) and tabs bars now open a FIXED-position
  floating menu (z 300, document.body) carrying the docking COMMAND BUTTONS
  — drag-to-reposition (a draggable grip row that initiates the dock drag
  and closes the menu so it never covers the drop overlays), collapse,
  auto-collapse, close, the five capability toggles; tabs bars add
  "Combine with parent tabs group". Dismissal = the context-menu
  discipline (capture-phase pointerdown outside, Escape, wheel, blur,
  resize); KEEP-OPEN rows (auto-collapse, capabilities) rebuild the whole
  menu from the LIVE context after every click; a rAF liveness loop closes
  the menu when its dock's wrapper disappears; `isSmartMenuOpenFor` +
  the `smartmenuclose` document event let freshly rebuilt corner buttons
  re-derive their ✕ state across tree re-renders; clicks on the ANCHOR
  toggle are left to the toggle's own handler (no close-reopen flicker).
  The old inline corner popups (dock-corner-bar's popup + the tabs
  buildCornerPopup) are GONE.
- **CORNER AUTO-HIDE** (docking.css): `.dock-corner-bar` and
  `.tabs-corner-cluster` sit at `opacity:0; pointer-events:none` until the
  owning dock is hovered (`.lc-panel:hover > …`, `.lc-tabs:hover …`),
  keyboard-focused (`:focus-within`) or their menu is open
  (`.menu-open`). Float elements now carry `data-dock-wrapper/data-id`
  (the menu's liveness check + consistent querying).
- **SETTINGS: UI COMPONENTS TAB** (`settings-panel.ts` +
  `contracts.ts UiComponentInfo` + `ShellContext.uiComponents?()` +
  `ui-manager.ts` + `application/frontend/ui-component-gallery.ts` +
  `application/team-app/ui-components.ts`): a selection list (icon + name
  + use-case subtitle) beside the selected component's PREVIEW (rebuilt
  whenever its settings values change) and its option rows — enumerated
  options render as SEGMENTED toggle groups, not selects. The graphics app
  registers 15 components (docking UI with a live workspace mockup whose
  splitter honors `ui.splitter_thickness`, color wheel/circle/ramp/ranges
  with reflective canvas previews, board, board tools, track editor,
  layers, node graph, 3D viewport, scene tree, effects stack, object
  properties, color picker); the team app registers 7 (docking + kanban,
  gantt, period calendar, table editor, world-map orb, geo lists). The
  tab renders only while the app registers components.
- **SETTINGS: SHORTCUTS TAB** (`settings-panel.ts` +
  `ShellContext.setShortcutBinding?/resetShortcutBindings?` +
  `ui-manager.ts` + `command-system/shortcut-persistence.ts`): every
  command (grouped by category, searchable by name/id/category) with a
  clickable chip — click → "Press keys…" → the next key combo applies
  LIVE through the ShortcutRegistry (displacing the chord's previous
  owner); Backspace/Delete clears, Escape cancels, clicking the listening
  chip cancels. Overrides persist under the hidden `shortcuts.bindings`
  setting (`{commandId: chord}`, "" = cleared default) and
  `applyPersistedShortcutBindings` re-applies them at boot AFTER command
  registration bound the defaults (both compositions). Reset-all drops
  every binding and rebinds the registered defaults. E2E: rebound the
  palette Ctrl+K → Ctrl+Alt+K (old chord dead, new chord opens, survives
  reload, Reset-all restores).
- **SPLITTER THICKNESS** (`ui.splitter_thickness` setting, 0 = the theme's
  own `splitterWidth`): `applyThemeToDocument` resolves `--dock-spl` from
  the setting; lives in the Docking tab (both apps' schemas — the team
  schema also gained the previously missing `ui.drop_box_padding` +
  `ui.level_margin` for parity) and in the Docking UI component's options.
- **COLOR WHEEL SNAP/GRID** (`colors.wheel_snap` + `colors.wheel_grid_style`
  settings → `ColorWheelOptions.snap/gridStyle`): "always snap to grid"
  locks ring drags AND keyboard hue steps to a 24-division (15°) polar
  grid; "grid style" draws the grid over the hue ring as radial LINES or
  DOTS (drawn into the cached wheel layer — its key includes snap+style).
  E2E: ~50° ring drag → hue 45° exactly.
- **TRACK EDITOR PROP GROUPS** (`track-editor/context.ts groupChannels` +
  `TrackChannelGroup` + `channelUnitLabel` + `renderGroupLabel` template
  hook; `track-editor-view.ts` grouped sub-rows; `track-template.ts` unit
  labels + group RECORD-ALL): a track's channels (UNIT values) group into
  the canonical prop groups — Position {x,y,position.*}, Rotation, Scale,
  Opacity, Fill {color,hue,lightness,contrast,alpha}, Camera {focal,
  fisheye}, Audio {volume,pitch} + trailing "Other" — mirroring the
  object-properties dock's group model (the prop-group rule: a value
  formed by child unit values is a GROUP; the system deals mainly with
  the units). Multi-unit groups render a header row (chevron + name +
  count + record-all that records every unit at the playhead) + a MERGED
  summary lane + the unit rows beneath (deeper indent, unit labels:
  position.x → "X"); single-unit groups collapse to the plain unit row.
  Per-group collapse = a class flip on the label+lane sub-containers
  (`.ate-chan-sub.ate-group-collapsed`), no re-render; track-level
  collapse generalized to `> :not(.ate-track-label/.ate-track-row)`.
- **SELECTION SYNC FIX** (the reported bug: select in the board, then
  select in the 3D viewport → objprops stuck on the vector object):
  (a) dock wrappers (panel/tabs/embed) now ALSO focus on `pointerup` —
  the 3D viewport and board canvases `preventDefault()` their pointerdown,
  which suppresses the compatibility mouseup, so wrapper mouseup-only
  focus never fired for canvas clicks (E2E: canvas click now focuses the
  scene-3d dock); (b) `objectPropertiesContext.getFamily` is
  LAST-SELECTION-WINS — a tracker diffs `world3d.selectedIds` and
  `layers.selectedIds` on every state change; when both selections exist
  (they are separate engines' state — neither clears the other) the most
  recently CHANGED one owns the panel; with exactly one selection that
  one wins; with none the last family stays. The old focused-dock-context
  rule + the sticky object-properties exception are GONE. E2E: vector →
  scene-tree/viewport 3D selection → panel flips to the scene object →
  new vector selection → flips back.
- **Smoke test**: 37 setting definitions (was 33 — +splitter_thickness,
  +wheel_snap, +wheel_grid_style, +shortcuts.bindings); 94/94.

### Session 22 — overlay 4-edge rework, root reparent, col-bottom, color prop-group model, object-properties panel fixes
- **PARENT-FRAME OVERLAY** (`drop-overlay.ts` + `docking.css`): parents at
  every level render FOUR EDGE LINES (no labels, no circles, the old
  side-boxes are gone) + a full-bleed GAP CATCHER. Children's boxes are
  padded inward (`--dock-drop-pad`) so gaps open between them — the gaps
  carry SWITCHING (tab) / FLOAT-EMBEDDING (embed) semantics; edges
  POSITION TO THE PARENT. Z-layering: parents 40+depth, boxes 60+depth.
  The tabs-bar strip overlay keeps its own "＋ Tab" affordance.
- **ROOT REPARENT**: root-edge drops wrap {root, dock} in a NEW parent at
  the root place (applyInsert root-wrap path). Session-22 fix: a row/col
  root whose axis matches the edge ADOPTS directly (no redundant
  `col(col(...), dock)` wrapper) — `attachParentEdgeHandlers` checks the
  axis before choosing adopt vs wrap.
- **COL-BOTTOM + AUTO-SCROLL**: the bottom edge strip adopts as last
  child; the last child's box bottom-zone inserts below it;
  `installDragAutoScroll` (scroll-nav.ts) scrolls the innermost
  `.lc-scroll-clip` toward the pointer during dock drags (arrow
  navigators hide while dragging via `.dock-canvas.drag-active`).
- **COLOR PROP-GROUP MODEL** (`color-store.ts` + `color-tool-panels.ts`):
  the color is a PROPS BUNDLE (h/s/l + contrast, alpha beside); sliders
  write only their own channel (`colors.set-props`), wheel/circle write
  the pure color with EXACT HSV floats (`colors.set-pure`) preserving
  contrast; only external colors re-derive the bundle. E2E: lightness
  drag keeps hue exact, hue steps keep lightness exact, wheel-ring drags
  keep lightness/contrast exact.
- **OBJECT-PROPERTIES PANEL** (`object-properties-panel.ts` +
  composition context): prop-GROUPS for the active object by family
  (scene3d/vector); per-field register dots + group register-all dots
  (SOME state) through `item/scene3d.animate-keyframe` +
  `*.unregister-channel`; SIGNATURE-GATED render (deferred while an
  input is focused) — fixed the "unable to edit nor register" bug.
- **Ops quirk**: `ui.dispatchDrop()` bypasses the edge-strip DOM handler
  (the domain applyInsert path); to test the strip flow, dispatch a
  synthetic `drop` Event on the `.lc-pdz-*` element while the drag state
  is active.
- **UNDO/REDO SELF-HEAL FIX (session 22, found via the stale smoke test)**:
  the reconciliation self-heals — `ensureItemTracks` / `ensureScene3dTracks`
  (timeline SetTracks) and `ensurePickerBindings` (colors Bind/Add/Remove
  Palette) — used to APPEND history entries when they fired OUTSIDE a user
  transaction (the world3d undo listener materializing lazy scene3d tracks
  synchronously during undo, the deferred microtask re-pairing pickers),
  which TRUNCATED the redo stack right after every undo ("redo available
  after undo" broke). Fix: a `silent` option on the timeline + colors
  engines' execute (apply + notify, NO history append) and the doc engine
  passes `{ silent: !inTransaction() }` — recording stays ON inside
  mediated user transactions (add-layer + its track stays single-undo;
  the picker close mediation intact). Smoke test 94/94, all verify
  scripts ALL PASS, browser-verified: add-panel → undo → REDO AVAILABLE
  → redo restores; register-dot keyframes still record + undo.

### Session 19 — docking v1 restored, tabs-children reposition, floating dev panel, tag fix, outliner filters, compass v2
- **DOCKING v1 RESTORE**: the total-freedom/level-aware rework (session 18)
  was rejected ("docking system not suitable"). Restored from
  `backup/docking-system-v1/`: `dock-node-view.ts`, `docking-root.ts`,
  `drop-overlay.ts`, `docking.css`, domain `types.ts` (the "dock-tree"
  ContentType left the union). KEPT from the rework (purely additive, no
  drag-UX impact): the four tree-editor ops in `operations.ts`
  (Adopt/MoveChild/FlipContainer/UnwrapContainer), the five ctx methods
  (adoptDock/moveChild/flipContainer/unwrapContainer/setDockLabel),
  `dock-tree-editor.ts` itself, and the `.dte-*` css.
- **TABS-CHILDREN REPOSITION** ("children docks of a tabbed dock able to
  reposition in relation to each other in same parent… overlay just as how
  that in embedded dock"): the TabGrip no longer excludes its parent
  group's overlay — dragging a tab child over its OWN group activates the
  tabs-split overlay with FIXED per-cell semantics (drop-overlay.ts:
  `srcIsChildOfTabs` + per-cell mode overrides): group edges **Out ←→↑↓**
  (insert split beside the group), group center **As Tab** (re-append at
  end + activate), sibling edges **Beside …** (insert beside the active
  sibling), sibling center **Swap** (insert center = tab reorder). The
  sibling target RETARGETS away from the source (active-tab drags fall
  back to the first non-source sibling; no sibling ⇒ standard variant).
  Domain fixes that made it work: `applyInsert` gained a root-target wrap
  escape (splitting beside a ROOT tabs group) and a same-parent
  SPLICE-WITHOUT-UNWRAP in both applyInsert + applyTab (plain detach()
  unwraps a 1-child group, dissolving the target before the drop lands).
  External drags keep v1 behavior 100% (labels + modes unchanged).
- **FLOATING DEV PANEL**: `docking-root.ts`'s `createDevPanel` is a
  draggable (header, viewport-clamped) + RESIZABLE (E/S/SE handles,
  260×240 min) fixed window hosting `mountDockTreeEditor` (compactHead);
  visibility rides `ui.show_dev_panel` (✕ / settings row /
  app.toggle-dev-panel — now a plain setting flip). Per-app add-panel
  presets flow composition `shellOptions` → bootstrap → mountAppShell →
  `DockingRootOptions.devPanel`. Legacy cleanup: `stripDockTreePanels`
  migration at boot (both apps), registrations + `docking.add-dev-tree`
  removed, ui-manager unchanged.
- **TAG PERSISTENCE FIX** (user: "after collapsing or change dock of scene
  tree, the tags removed"): reproduced live — the DocumentEngine never
  subscribed to `tagging.onStateChange`, so tags reached storage only when
  ANOTHER engine changed (a world3d collapse or docking move queued the
  save that happened to include them; a tag added LAST was never saved and
  died on reload/app-switch). Fixes: the subscription; importDocument now
  restores world3d + vectorFx + tags (were silently skipped); the outliner
  twisty is TRANSIENT (`World3dEngine.setExpanded` — view state, no undo
  step, Blender parity, so collapse entries never sit between a tag edit
  and Ctrl+Z). E2E: add tag → reload → survives; both app boots clean.
- **SCENE-TREE FILTERS** (type · name · tag): header funnel toggles a
  filter bar (name input + kind select + tag select + ✕ clear). Matches +
  their ancestor chains stay visible; expansion gates are BYPASSED while
  filtering (Blender outliner parity — matches reveal under collapsed
  parents); the count reads "visible/total"; the twisty dims + locks
  while a filter is active; tag options rebuild with the vocabulary.
- **COMPASS v2**: 148→104px (86px on narrow docks); the REAL geometry is
  selectable — 12 edges as hit-stroked projected SEGMENTS (`.vp3d-cube-edge`
  = fat transparent hit line + visible core), 8 vertices as hit-DIAMOND
  corner markers (no abstract dots); ring roll AUTO-SNAPS to the 15° ticks
  while dragging; cube half-size 26→30 + label fonts bumped for the
  smaller footprint.

### Session 16 — 3D world foundation, unordered scene-tree relation, three.js viewport + outliner docks
- **WORLD-3D DOMAIN FOUNDATION** ("make new reusable domain foundation for
  3d world and its related calculations with 3d viewport environment"):
  `shared/domain-foundation/src/environments/world-3d/` — Z-up convention
  (Blender-parity: the ground grid is XY, world up is +Z; the viewport
  renders it 1:1). `types.ts` (SceneObject with kind empty/cube/sphere/
  cylinder/cone/torus/plane — EVERY kind may carry children, a scene graph
  is a transform hierarchy — Transform3 TRS with XYZ Euler DEGREES matching
  three.js Euler 'XYZ', Camera3dState turntable, CAMERA_LIMITS), `math3d.ts`
  (the "related calculations": vector algebra, column-major Mat4 with the
  verbatim three.js makeRotationFromEuler 'XYZ' formula, mat4FromTRS,
  hierarchical worldMatrixOf/worldPositionOf through the UNORDERED parent
  chain, localAabbOf/worldAabbOf/subtreeAabbOf/sceneBounds, framingDistance,
  rayPlane/rayGround/raySphere intersects, turntableEye), `model.ts`
  (factories + issueSceneObjectId "so{n}" + visibleSceneRows + name
  suggestions), 9 operations (AddObject…SetExpanded; ReparentObjects has NO
  positional argument — any legal adoption is ONE parentId rewrite),
  normalization (NO layout pass — array order is storage noise in an
  unordered tree; camera clamps; numeric/color repair), validation, error
  union, compact serialization (`view az el dist tx ty tz fov persp|ortho` +
  `obj "id" kind "name" [parent/pos/rot/scale/size/color/hidden/collapsed]`,
  order-insensitive; the writer emits deterministic name order for stable
  diffs) + JSON round-trip.
- **UNORDERED SCENE-TREE RELATION** ("for scene tree make reusable tree
  relation, where it is like parenting but order doesnt matter unlike that
  in layers editor"): `relations/scene-tree.ts` — the deliberate sibling of
  `parenting.ts`. Sibling order carries NO meaning: ordered queries
  (orderedSceneChildrenOf/RootsOf/DescendantsOf/orderedSceneForest) derive
  display order from SORT KEYS (bySceneId default, byNameThenId for
  named nodes), `sameSceneTree` is order-INSENSITIVE equality,
  `normalizeSceneTree` performs NO contiguous-DFS layout (the layers
  relation's flattenByParenting has no counterpart here), cycle-safe
  adoption checks (canSceneAdopt), validation + repair parity with
  parenting.ts. Registered in the relations barrel + the domain-foundation
  index (viewport_3d removed from the "future" list).
- **THREE.JS 3D VIEWPORT** (the reusable ui component; "use three.js, and
  add it to a dock in the graphics app"; "grid floor with similar or even
  exact 1-1 visual and mechanism of rendering and zooming as that in
  blender… without checking original source code"): three@0.187 +
  @types/three installed; `vanilla/world-3d/viewport-3d.ts` (~1.2k lines)
  + `Viewport3dContext` (getWorld/onWorldChange/selectObjects/setCamera/
  runCommand/onThemeChange) + `Viewport3dActions` (viewPreset/
  toggleProjection/frame/getCamera — the live-actions slot discipline).
  GRID FLOOR = a ShaderMaterial floor quad: analytically anti-aliased lines
  (pristine-grid fwidth method — one crisp pixel at any zoom), minor every
  1 unit + major every 10 with ADAPTIVE power-of-ten decades (ABSOLUTE
  decade selection from a comfort target — self-healing, never sticks; the
  fractional position in the decade drives the minor-fade-out / sub-grid-
  fade-in crossfades), red X-axis + green Y-axis lines, radial distance
  fade around the view center (the infinite-floor dissolve), the quad
  follows the target snapped to the major grid. ZOOM = dollies toward the
  world point UNDER THE CURSOR (ground-plane anchored, target-depth
  fallback above the horizon — the point stays fixed under the cursor,
  persp AND ortho). NAVIGATION = turntable (azimuth/elevation, poles
  clamped ±89.9°) via MMB drag or Alt+LMB (emulate 3-button), Shift+MMB
  pan (speed scales with zoom), Ctrl+MMB vertical zoom-drag, touch
  (1-finger orbit, 2-finger pinch-zoom-to-midpoint + pan). Smooth-view
  FLIGHTS (240ms ease-out) for presets/framing; axis GIZMO top-right
  (click a ball = snap to that axis view, drag = orbit, negative dots
  dimmed, behind-balls faded). PERSP⇄ORTHO toggle (frustum from
  distance·tan(fov/2) — framing preserved). OBJECTS: kind→geometry 1:1
  (cylinder/cone rotated to stand on Z; torus lies flat on XY; plane IS
  the ground plane), hierarchy via Object3D nesting (three composes the
  unordered tree), MeshStandardMaterial flat-shaded cubes/cones, empties
  as Blender plain-axes crosses with per-vertex axis colors (sRGB→linear
  converted), SELECTION = accent edge outlines (active brighter than
  selected) + emissive tint, LMB raycast picking (subtree-aware,
  distance-relative line threshold for empties; Ctrl/Shift multi).
  KEYBOARD (canvas focus): 1/3/7 axis views (Ctrl = opposite), 5
  projection, . frame selected, Home frame all, Delete → command. THEME:
  colors resolve from --board-bg/--board-grid/--dock-ce/--vp3d-axis-* CSS
  vars (setStyle/setRGB with SRGBColorSpace for correct linear working
  space; re-resolved on theme change; empties rebuilt for the new palette).
  Camera echo-suppression: the component pushes its interactions through
  ctx.setCamera (transient, persisted by autosave like the 2D board view)
  and adopts EXTERNAL camera changes only (commands/undo).
- **SCENE TREE OUTLINER DOCK** (`vanilla/world-3d/scene-tree-view.ts` +
  `SceneTreeContext`): renders the unordered tree in deterministic display
  order (name, then id — derived by the relation's sort keys, never array
  position); rows = twisty (any kind with children) + kind glyph + name +
  visibility eye; click/ctrl/shift-range selection (active follows), dbl
  inline rename (scene3d.rename command), twisty → scene3d.set-expanded
  (undoable), eye → scene3d.toggle-visibility; rows under hidden ancestors
  dim; the list scrolls with the shell's auto-hide OVERLAY scrollbars.
- **APP WIRING**: `World3dEngine` (application/domain-engine/
  world3d-engine.ts — the LayersEngine discipline: foundation pipeline ops
  + history entries keyed by id, coalesceKey transform gestures, transient
  mutate for selection/camera, restore/markSaved/isDirty, UndoParticipant);
  [scene3d] codec in graphics-document.ts (GraphicsDocumentData/Input +
  parse through the foundation's compact codec + writer in name order;
  DEFAULT scene: Stage empty root → Cube (rotated, purple) with a Torus
  child on top, Sphere, Column (tall cylinder), Cone, Ground Patch —
  colors from the document palette); document engine autosave subscription;
  default layout row 2 = Scene Tree + 3D Viewport docks (ContentType
  "scene-3d"/"scene-tree" + icons + tab dots); panel-content factories
  with viewport live-action slots (multi-instance safe).
- **COMMANDS (98→125)**: docking.add-scene-3d/add-scene-tree; scene3d.
  add-{empty,cube,sphere,cylinder,cone,torus,plane} (floor-sitting spawn,
  parented under the ACTIVE object when exactly one is selected);
  duplicate-selected (whole subtrees, one transaction, Ctrl+Shift+D);
  delete-selected; rename/toggle-visibility/set-expanded (data-driven,
  hidden); parent-to-active + clear-parent (the unordered relation — one
  parentId rewrite, cycle-checked); select-all/deselect-all; view-front/
  right/top/user + toggle-projection + frame-selected (Ctrl+Shift+P)/
  frame-all (routed through the live viewport when mounted, else the
  domain math mutates the persisted camera); reveal.in-3d-viewport /
  reveal.in-scene-tree (focus + tab-activate + frame). TDZ FIX: the
  scene3d handler helpers must be FUNCTION DECLARATIONS (const arrows
  after the handlers' return never initialize — "Cannot access
  'sceneToast' before initialization").
- **CONTEXTUAL FAMILY RULE**: `selectionFamily()` resolves the FOCUSED
  dock's content type (uiRef.activeContext() — lazy ref, the provider
  closures run post-init): scene-3d/scene-tree + non-empty world3d
  selection → the 3D family, else the layer⇄board family. The context
  menu's `Selected:` section and the `Process "<item>" in` relations
  section both follow it (3D relations: Reveal & Frame in 3D Viewport /
  Reveal in Scene Tree, the current dock's own entry omitted).
- **E2E (agent-browser)**: default boot = 7 objects + camera 45/30/14 +
  "grid 1 m"; outliner click → selection sync → viewport HUD active name;
  wheel zoom-to-cursor (target tracks the anchor); MMB orbit (azimuth−48°
  for +120px, elevation−24° for −60px — world-follows-cursor); LMB pick +
  Ctrl toggle; delete → undo restores the subtree; add-cube/view-top/
  frame-all; eye toggle + rename + parent-to-active + 3× undo; context
  menu over the viewport shows Dock: Scene 3d / Selected: Cube (6
  commands + shortcuts) / Process "Cube" in → Reveal in Scene Tree;
  VLM screenshot check: grid + red/green axes + all 5 solid kinds + gizmo
  ✓; teams-app regression ✓; tsc clean, eslint clean, verify-item-tracks
  29/29, verify-runtime-flows ALL PASS, smoke 94/94 (expectations
  refreshed: seedNextId 19 by LABEL-resolved dock ids, 125 commands,
  17 bindings).

### Session 15 — universal scrollbars, calendar interactivity, kanban/gantt features, Excel-grade tables, universal contextual commands
- **UNIVERSAL NATIVE-SCROLLBAR KILL** ("still u didnt replace default/builtin
  scrollers… should be universal or global across all apps' ui"): root cause —
  the component stylesheets still styled NATIVE scrollbars (`.ted-scroll`,
  `.kb-columns`, `.kb-col-body`, `.gt-scroll`, `.pc-body`, `.layers-list`,
  `.ly-mg` all carried `scrollbar-width: thin` / `::-webkit-scrollbar`
  rules) and being imported AFTER shell.css they tied `.osb-scope *` on
  specificity and won by source order. Fix: an UNBEATABLE global rule in
  globals.css (`* { scrollbar-width: none !important; -ms-overflow-style:
  none !important }` + `*::-webkit-scrollbar { display: none !important }`)
  that no present or future component css can override, plus every one of
  those styling rules REMOVED (replaced by comments pointing at the global
  system). E2E: zero elements with a non-`none` computed scrollbar-width on
  all three routes; the overlay system's thumbs still render (22 live on
  the teams app); the document itself never scrolls.
- **CALENDAR = INTERACTIVE + MARKINGS VISIBLE** ("the calendar doesnt have
  the interactivity features nor appllyed the days marking/highlighting"):
  the seed periods (days 0–45) sat in January/February 2026 while the view
  opened on TODAY (November) — an apparently empty, static grid. The view
  now ANCHORS TO THE DATA (today only when a period lies within ±45 days,
  else the nearest period edge month) + the full gesture set: day click →
  day highlight + the covering task selected; band/strip click → period
  selection rings; DRAG across empty days → live dashed range preview +
  floating chip → `createPeriod` (team wiring: ONE AddTask — title
  `Period D+46–D+50`, cycled data color, first phase, becomes the
  selection); DRAG a band → move the period (grab-offset preserved); DRAG
  the start/end CAP → resize; Alt+click a day → CYCLE its icon marker
  (star→heart→flag→bolt→note→check→cleared) through the NEW team-task
  `dayMarkers: Record<day,string>` state + `SetDayMarker` op (manual
  markers layer OVER the derived per-task start-day icons; persisted in
  the team document; undo/redo verified). CROSS-DOCK REVEAL: when the
  shared selection picks a period from another dock, the calendar
  navigates to its month (title-before-grid ordering fixed; local day
  clicks keep the view — gated on the app's day selection being null).
  Interaction hint line lists only the enabled gestures.
- **KANBAN + GANTT missing repo features** ("collapsing in kanban and
  resizing in gantt… maybe there more potentials"): kanban — the original
  repo's COLUMN COLLAPSE (header chevron folds the lane into a 40px
  vertical rail: dot, rotated label, count pill, expand chevron; the rail
  stays a DROP TARGET — drops append at the lane end) + CARD SELECTION
  (click / right-click / Enter — accent ring; right-click feeds the dock
  context menu's item categories); gantt — the original repo's RESIZE
  HANDLES (8px start/end edge grips, hover-revealed, day-snapped, min one
  day, clamped to the visible range, live width preview, ONE coalesced
  moveBar per gesture) + ZOOM (toolbar in the axis spacer: −/+/Fit,
  8–64px per day, grid scrolls when the zoomed schedule outgrows the
  host; `fit` stretches as before) + the TODAY marker (dashed accent line
  across the grid + axis tag whenever today lies in the visible range) +
  BAR SELECTION (mousedown selects for both buttons — right-click feeds
  the context menu; the selection re-render is drag-safe: beginDrag
  re-resolves the bar element).
- **SPREADSHEET EDITOR = EXCEL GRADE** ("multi-selection, merge/dismerge,
  coloring, calculations… just like ms excel") — domain: the table-grid
  foundation gained `merges: TableMerge[]` (origin rowId+colIndex, spans;
  normalization bounds-clamps/de-overlaps first-wins, validation checks
  disjointness) and `cellColors: Record<"rowId|col", #rrggbb>` + the ops
  `MergeCells` (subsumes fully-inside merges, errors on partial overlap),
  `UnmergeCells`, `SetCellColor` (null clears); Add/RemoveColumn SHIFT
  merge origins + color keys, RemoveRow drops its merges/colors — all
  persisted through the existing JSON codec (legacy documents back-fill
  to empty). View (subagent-built, 1873 lines, house conventions): RANGE
  SELECTION (anchor+focus; mouse-drag via trackMouseDrag+elementFromPoint,
  Shift+click/arrows, row/column/corner header clicks select full rows/
  columns/all, Ctrl+A; Delete clears every ORIGIN cell with ONE coalesce
  key; covered merge squares are skipped), MERGED rendering (`.ted-row`
  display:contents + explicit inline grid-row/column placement of every
  cell; covered cells not rendered; clicking a merged region selects its
  origin), the TOOLBAR ([Merge cells] [Unmerge] + 8 data-color swatches +
  clear — disabled states for impossible actions), the STATUS BAR (A1
  ref + fx + Sum/Avg/Min/Max/Count over the selection's DISPLAY values),
  and the FORMULA ENGINE (pure tokenizer + recursive-descent parser +
  evaluator: `=SUM(A1:B3)`, AVERAGE/AVG, MIN, MAX, COUNT, `+ - * /`, unary
  minus, parentheses, case-insensitive refs; errors #VALUE! #DIV/0!
  #SYNTAX! #CYCLE! with a visiting set + depth cap 32; recursion through
  formula cells; float-dust cleaning). Editing now starts ONLY via
  double-click / F2 / typing a printable char (plain click SELECTS — the
  Excel model); Enter moves down, Tab moves right. E2E: drag-select 3×2,
  merge (grid-column `2 / span 2`, grid-row `2 / span 3`, 18→13 cells,
  domain 1→0 on unmerge), swatch tint (domain + inline render), typed
  12/8/16 + `=SUM(D1:D3)` → display 36 with the formula class, stats
  `Sum 36 · Avg 12 · Min 8 · Max 16 · Count 3`.
- **UNIVERSAL CONTEXTUAL COMMANDS** ("main categories… by what current
  selected dock and what current select items in it and the relations
  between other docks for same selected item as a processing item…
  universal or global across all apps"): the dock context menu now builds
  THE SAME THREE MAIN CATEGORIES in every application — ① `Dock: <Type>`
  (the commands bound to the selected dock's content type; labels
  title-cased for every team/graphics content type in both the menu and
  the palette's context chip), ② `Selected: <item>` (the app's item
  commands), ③ NEW `Process "<item>" in` (ShellContext.relationsSection +
  a UIManager provider — the selected item as a PROCESSING item in the
  app's other docks). TEAM app: a view-level SHARED TASK SELECTION store
  (selection bus; kanban card + gantt bar + calendar period all render
  the same selection; contexts subscribe to task changes AND the
  selection bus) + `tasks.delete-selected`, 4× `tasks.set-priority-*`
  (the item category) + `tasks.reveal-in-kanban/gantt/calendar` (find the
  first dock of the content type THROUGH TAB GROUPS, activate its tab,
  focus it — the current dock's own entry is omitted, missing docks
  disable theirs) + `tasks.add-task`/`remove-last` are now kanban-
  contextual (the Dock category). GRAPHICS app: `reveal.in-layers` /
  `reveal.in-color-wheel` / `reveal.in-node-graph` (+ the same relations
  section on the layer selection) — command count 95→98 (smoke-test
  expectations refreshed; 93/93 pass). E2E: right-click a selected kanban
  card → all three categories; Reveal in Calendar navigated the calendar
  February→January with rings on the task + the gantt bar + kanban card;
  graphics right-click a layer → Dock: Layers + Selected: Note + Process
  "Note" in; Edit Color in Wheel focused the Color Wheel dock.
- Verification: tsc + eslint clean; smoke 93/93 (98 commands);
  verify-runtime-flows + verify-item-tracks ALL PASS; agent-browser E2E
  on /, /graphics-app, /teams-app (all interactions above executed for
  real — drags with real mouse events, undo/redo of SetDayMarker,
  reveal focus/navigation); VLM visual pass on the teams app (calendar
  bands + hint, kanban chevrons, gantt zoom toolbar, table toolbar +
  swatches, NO native scrollbars, no glitches); agent-browser errors
  empty; dev.log clean. Two UX fixes found + fixed DURING E2E: the
  calendar reveal-navigation wrote the title before navigating (title/
  grid desync), and a local day-click triggered reveal navigation (now
  gated to cross-dock selections).

### Session 14 — named app routes, shared docking commands, the 2dMapOrb instrument, website overlay scrollbars
- **NAMED APP ROUTES** ("each app has its own name in the link like
  website/graphics-app, website/teams-app"): new thin mount shims
  `src/app/graphics-app/page.tsx` + `src/app/teams-app/page.tsx` (each
  `mountApplicationView(host, appId)` — exactly ONE app per route);
  `targets/web/bootstrap.ts`'s APPLICATIONS registry now carries each app's
  `path`, `appSwitcher.switchTo` navigates with `location.assign` (real
  page loads — the in-shell unmount/remount switcher is gone), each mount
  persists the last-used app id, and the legacy `/app` shim permanently
  redirects (`location.replace`) to the persisted/default app's route. The
  home cards navigate to the named routes (APP_PATHS map in home-page.ts).
- **SHARED BASE DOCKING COMMANDS** ("cannot close, reposition or change
  min size of any dock in the teams-app"): root cause — the reusable
  docking surface executes its affordances through `docking.*` COMMANDS
  (corner-bar ✕ + context-menu Close → `docking.close`; drag-reparent
  drops → `docking.insert/.tab/.embed`; collapse → `docking.toggle-
  collapse`; tabs ops → set-active-tab/reorder/combine/bar-side) and the
  team app registered only `app.*` + `docking.add-*` — every structural
  command was a silent no-op (runCommand on a missing handler returns
  null). Fix: `application/command-system/docking-commands.ts` extracts
  the base handlers + specs + the add-dock placement factory
  (uniquePanelLabel / resolveNewPanelOp / makeAddDockPanelHandler) + a
  common `registerCommandSpecs` loop; the graphics commands module now
  spreads those handlers (its color-picker close mediation moved into a
  `mediateClose` hook) and the team app registers [BASE_DOCKING_COMMAND_
  SPECS, …TEAM_COMMAND_SPECS]. Min-size inputs were already direct
  (`view().setMinSize`) and splitter drags are mutateLayout — both worked;
  only the command-routed actions were dead. E2E-verified in the browser:
  corner-bar ✕ closes the gantt dock (6→5 panels), undo restores,
  dispatchDrop reorders the bottom row, context-menu min inputs write
  minW 300→420.
- **WORLD MAP = the 2dMapOrb INSTRUMENT** ("that is how should be the
  circular map component, without its theme toggles, with the svg map u
  got"): `world-map-orb.ts` + `world-map.css` Part 1 fully rebuilt as the
  faithful port of the reference upload — layered instrument inside a
  space-gradient stage: (1) the GLOBE disc (border-radius 50%, inset
  sphere shadow) with the strip rendered TWICE for wrap-around panning
  (drag: x wraps modulo strip width, y clamps to the ±85.05° band;
  velocity-decay inertia; `wmo-instant` kills the chrome transitions
  during gestures so the sun doesn't rubber-band), atmosphere color
  overlay (multiply) + light sheen (overlay); (2) the dashed day/night
  ring with the SUN rotor — rotation = (localHour-12)·15 from the center
  longitude's solar time, refreshed on every pan + every 60s, with the
  reference's five time-of-day palettes (sun color/glow, map CSS filter,
  atmosphere tint, label DAY/MORNING/SUNSET/EVENING/NIGHT — always on; the
  reference's TIME/DARK/LIGHT toggle buttons deliberately dropped);
  (3) the CIRCULAR LONGITUDE RULER — 360 ticks (major every 10°), accent
  labels every 30°, rebuilt per size; (4) the HORIZONTAL LATITUDE RULER —
  a 90%-width 40px strip across the middle, ticks −90…+90 (labels every
  10°, accent zero), sliding with the center latitude (px/deg scaled from
  the instrument size); (5) the THUMB rotor on the ring at −centerLng
  (continuous longitude — no wrap jumps; drop line into the globe).
  Domain wiring unchanged (WorldMapContext): selection → highlight +
  ANIMATED PAN (650ms ease-out, shortest-path longitude) to the region's
  mainland-bbox center + pulsing ACTIVE marker; pinned locations as
  wrap-around markers; click-to-drill + hover + Escape/arrow keys kept.
  NEW calibration constant `LNG_X0 = 466`: the stylized vendor asset
  draws Greenwich ~10° west of the geometric 555.6 (verified against
  GB/ES/DZ/KE/CN anchors), so the dial's 0°/thumb/sun readouts align with
  the DRAWN map (Kenya reads 39.8° vs real 37.9; Egypt 35.3 vs 30.8 —
  ±5° from the art's own per-country quirks). Dropped from the old orb:
  zoom (the reference has none), the breadcrumb chips and the hint line
  (the geo-lists dock is the drill UI). The default team layout's World
  Map dock min bumped to 340×360. E2E: instrument renders with 360 ring
  ticks + 181 lat ticks + sun + NIGHT palette; slow drag −100px = exactly
  +24.1°; fast fling coasts (inertia); Kenya click in geo lists pans +
  re-markers; VLM-verified visually.
- **OVERLAY SCROLLBARS ON THE WEBSITE** ("no builtin/default browser's
  scrollbars — the auto-hide overlay scrollbar as in the first app"):
  the home page now scrolls inside its own `.ash-viewport` (100dvh,
  overflow-y auto, created by `mountWebsiteView` in the bootstrap) with
  `installOverlayScrollbars` scoped to the MOUNT HOST (the scope's
  querySelectorAll only finds DESCENDANT scrollers — scoping to the
  viewport itself would hide its native scrollbar without ever rendering
  a thumb); `html, body { overflow: hidden }` in globals.css so the
  document itself never scrolls; `.ash-page` min-height now 100% of the
  viewport (sticky header + footer-at-bottom preserved). E2E: viewport
  scrolls 3427>900px internally, thumb fades in on scroll, no native
  scrollbar, no document scroll, 390px no overflow.
- Verification: tsc + eslint clean; smoke 93/93 (95 commands unchanged —
  the extraction moved handlers, not the registered set); verify-runtime-
  flows + verify-item-tracks ALL PASS; agent-browser E2E (all four routes
  200: `/` + `/graphics-app` + `/teams-app` + `/app`→redirect; both home
  cards deep-link; Application menu switches by navigation; graphics app
  boots 12 docks with the board; teams-app close/reposition/min-size all
  work; VLM visual passes on home + the map instrument; agent-browser
  errors empty; dev.log clean).

### Session 13 — embed-host content, color record-on-edit, per-app home cards
- **EMBED-HOST CONTENT FIX** ("embedding a dock into another loses the
  parent's content"): the embed host's center now mounts the host panel's
  OWN live component (`.embed-center` — `embedView` in
  `shared/reusable-ui/vanilla/docking/dock-node-view.ts` +
  `docking.css`), BEHIND the zones (z2) / corner dots (z4) / floats (z5).
  The old always-on flat `embed-bg` (icon + label) remains only as the
  fallback for hosts with NO registered component (e.g. promoted tabs
  groups). Collapsed strips hide the center via the existing
  `.col-h/.col-v .embed-inner { display: none }`. Verified: center-float
  embed + left-zone embed keep the board live behind the wheel/graph
  docks, undo demotes back to the plain panel.
- **COLOR RECORD-ON-EDIT** ("after creating the FIRST color keyframe the
  shape's color/gradient can't be changed"): root cause — a color edit
  with the playhead NOT on a color keyframe wrote only the AUTHORED base
  while the animated override kept rendering the old color (auto-key was
  strictly update-only). Fix (After Effects semantics — editing an
  animated property records at the current time): `setShapeColorOfLayer`
  routes through the mediated `executeBoardOp` whenever the item track
  ANIMATES the color channel (locked tracks fall back to the plain base
  write), and the SetItems arm of `autoKeyAnimatedProperties` now
  update-or-CREATES the color keyframe at the playhead (creation gated on
  the channel already being animated — plain recolors of unanimated
  shapes still never create keyframes, and geometry auto-key stays
  update-only). Single undo group per edit (SetItems + keyframe write in
  one transaction). Gradient shapes were already correct (gradient-wins
  render props + active-stop writes) and were re-verified end-to-end.
- **PER-APP HOME CARDS + DEEP LINKS**: the website home page now renders
  ONE CARD PER HOSTED APP (Graphics Editor with the docking mockup;
  Team Tasks with a new pure-CSS kanban+gantt mockup —
  `ash-appcards` grid, two-up ≥980px with stacked card internals).
  Cards navigate to `/app?app=graphics|team`; `readRequestedAppId` in
  `targets/web/bootstrap.ts` honors + PERSISTS the choice (plain /app
  reopens the last app; the shell's Application menu keeps working).
- **Smoke-test refresh**: command-count expectations 94→95 (stale from
  session 12's board-tools command).
- Verification: tsc + eslint clean (src/shared/application/website/
  targets), smoke 93/93, verify-item-tracks + verify-runtime-flows ALL
  PASS, agent-browser E2E (real wheel drag records the kf; embed keeps
  the board; both deep links boot the right app; 390px no overflow on
  /, /app?app=graphics, /app?app=team; VLM visual passes; dev.log clean).

### Session 12a — graphics app fixes & additions
- **LAG FIX (color drags)**: document saves are now TRAILING-DEBOUNCED
  (400ms, `scheduleDocumentSave`/`flushDocumentSave` in document-engine —
  flushed on import/export/dispose) instead of a full serialize+storage
  write per pointermove; the three shape-color write paths dropped their
  redundant full-board `structuredClone` (the op pipeline shallow-clones
  into the commit); ALL continuous color gestures (wheel/circle/ramp/
  sliders — `runCoalescedGesture` in color-store) run the command pipeline
  at most ONCE PER ANIMATION FRAME (latest-wins; discrete writes flush any
  pending gesture write first).
- **SHAPES-NOT-INTERACTING FIX**: (1) GRADIENT fills now WIN over the
  animated/graph-driven "color" render override (`itemRenderProps` skips
  the color override for gradient shapes — the ramp owns the fill; the
  solid color stays the animated base); (2) GRAPH-DRIVEN colors write INTO
  the value node feeding the shape node's color socket
  (`colorValueDriverOfLayer` + the colors.set-current driver path — the
  graph output wins over the authored base, so base-only writes were
  invisible); (3) colors.set-current applies to EVERY selected layer
  (multi-select recolors all of them).
- **ACTIVE SWATCH RING**: explicit identity tracking (`activeSwatch` in
  color-store — the grid's `isActiveSwatch` WINS over color-equality
  matching; swatch clicks set it AFTER their write, non-swatch color
  writes clear it) + the grids re-render on current-color/active-swatch
  changes too (the ring used to go stale — palette state alone drove
  re-renders).
- **GRADIENT SWATCHES**: `Swatch.gradient` (2–16 sorted stops, canonical
  hex; a gradient swatch's base color = its first stop) through the whole
  stack — foundation ops (signature-based no-duplicate rule:
  `swatchSignature`), normalization/validation, the [colors] codec
  (`grad "pos:hex;…"` modifier), the grid (CSS linear-gradient cells +
  corner-notch marker + middle-stop-aware icon contrast), the swatches
  panel (" Gradient swatch" save button, visible while the selection holds
  a gradient) + apply semantics (clicking a gradient swatch →
  colors.set-gradient + activate stop 0).
- **BOARD TOOLS DOCK** (`board-tools` content type + docking.add-board-tools
  + Layout entry): responsive zoom/fit controls — −/＋ step buttons, live
  editable % (input + slider 10–800), Fit All / Fit Selection / 1:1
  (content-centered reset), live viewport×shapes status; new
  BoardViewActions zoomIn/zoomOut/setZoomPercent/resetView/viewportSize
  (canvas-center-anchored, same math as the wheel zoom); controls disable
  with a hint while no board view is mounted (live-actions registry change
  events + a ResizeObserver keep the status fresh across dock re-renders).
- **Defensive**: ensurePickerBindings pairs unbound palettes with unbound
  picker panels by NAME first, then positionally (crossing-proof).

### Session 12b — the TEAM-USERS-TASKS app (a second application)
- **NEW FOUNDATIONS** (`shared/domain-foundation/src/environments/`, all
  mirroring the color pipeline + outcome/undo shape):
  - `team-task/` — users (avatar color + roleIds) / roles (badges) /
    phases (gantt bands) / tasks (title, LONG description = marquee,
    priority = kanban lanes, phaseId+order, inclusive startDay/endDay on
    the shared epoch-day axis, assignees, period color); 13 ops.
  - `table-grid/` — columns (label/width) + labeled rows + string cells;
    SetCell/AddRow/RemoveRow/AddColumn/RemoveColumn/RenameColumn/
    RenameRow/ResizeColumn.
  - `geo/` — the static WORLD REGIONS tree (GENERATED by
    `scripts/gen-world-regions.ts` from the local SVG world map +
    country-data + ISO 3166-2: 7 continents / 239 countries / 3857
    provinces, ids matching the SVG's paths) + the mutable drill selection
    + pinned locations; SelectRegion/AddLocation/RemoveLocation.
- **NEW REUSABLE COMPONENTS** (`shared/reusable-ui/vanilla/`):
  - `world-map/world-map-orb.ts` — the CIRCULAR map orb: local SVG asset
    (fetched once, module-cached, served from `public/vendor/svg-world-map/`),
    stripped to classed paths, rendered TWICE in a wrap-around track
    (drag = spin), wheel/button zoom 1–3×, 3-level drill highlighting
    (continent → country+provinces → province) with breadcrumb, location
    pins via getBBox, event delegation (no per-path listeners).
  - `world-map/geo-lists.ts` — cascading Continent/Country/Province lists
    (each opens when its parent is selected; ✕ clears a level + deeper).
  - `calendar/period-calendar.ts` — month grid, nav/today, period day
    tints with INTERSECTION layering (stacked bands), day ICONS replacing
    numbers, today ring, out-month spillover.
  - `team-task/{avatar,badge,marquee,kanban,gantt}.ts` — faithful ports
    from the platform repo (avatar + overlay stacks, badge variants/sizes,
    seamless rAF marquee with reduced-motion static fallback, HTML5-dnd
    kanban with midpoint drop + insertion indicator + arrow-key moves,
    gantt with day ruler + phase bands + dominant-axis drag: day-snapped
    time-move (coalesced) / row-reorder) + the TeamTask TEMPLATE
    (`application/team-app/team-task-template.ts` composes them: title,
    role badges, assignee avatar stack, description marquee).
  - `table-editor/table-editor-view.ts` — the spreadsheet: pointerdown
    cell editing (Enter/Tab/arrows/Escape, printable-char start),
    per-cell-session coalesce keys, header dblclick rename, column resize
    drag, +row/+col affordances.
- **THE APP** (`application/team-app/`): `foundation-engine.ts` (a GENERIC
  ColorsEngine-style engine over any of the three foundations —
  coalescing, no-op suppression, id-keyed full-snapshot undo), 4 engine
  instances (tasks / membersTable / geoTable / geo) + UndoCoordinator,
  JSON team document (own storage key, debounced save, restore), own
  ui.*-only settings schema (same keys — shared theming), own command set
  (app.* + six add-dock commands + tasks.add/remove), the six view
  contexts + panel registry (table docks bind members/geo positionally;
  extras get transient scratch tables), seeded demo studio (6 users /
  4 roles / 3 phases / 10 tasks / 3 geo locations / 2 tables).
- **MULTI-APP SWITCHER**: `AppSwitcherInfo` on ShellContext → the shell's
  "Application" menu (current = disabled + "running"); `targets/web/
  bootstrap.ts` hosts an APPLICATIONS registry (graphics / team) —
  switching disposes app + shell and composes the next one in the same
  host, choice persisted (`appshell:active_app`); UIManager gained
  optional `appSwitcher` + `defaultLayout` constructor deps (Reset Layout
  uses the app's own default).

### Color docks rework: one dock per component + settings + gradients (session 11)
- **ONE DOCK PER COLOR COMPONENT** (the user's rework): the picker tab no
  longer bundles all four editors — each component is its own dockable
  panel with its own content type + add-dock command: `color-wheel`
  (docking.add-color-wheel), `color-circle` (…-circle), `color-ramp`
  (…-ramp), `color-ranges` (…-ranges); `color-picker` is now purely the
  SWATCHES GROUP tab (header rename/remove/add + current-color row + the
  reusable swatch grid instance — one grid, instanced per tab, tab label
  = the group's renamable name through the docking SetLabel op).
  Context-menu Layout options list ALL of them: Board / Track Editor /
  Layers / Nodes Graph / Color Wheel / Color Circle / Color Ramp / Color
  Ranges / Swatches Group Tab (labels auto-uniquify: "Color Wheel 2").
  The DEFAULT seed's third row = the pickers tabs group + a colors TOOLS
  tabs group (Wheel/Ramp/Ranges/Circle as tabs — each draggable out).
- **FAITHFUL COMPONENT PORTS** (`shared/reusable-ui/vanilla/colors/`,
  from `Unique-Digital-Resources/my_ui_components_platform`):
  - `color-wheel.ts` — the ColorWheelPicker 1:1: shape modes
    TRIANGLE/SQUARE/DISK/NONE (barycentric per-pixel triangle with 2×2
    supersampling, inscribed-square + clipped-disk 3-layer gradients,
    solid disc), conic hue wheel + 720-segment fallback, wheel
    thickness/spacing/size, rotateShape, cached layers, halo/ring/dot
    markers, pointer+keyboard, dock-aware scale-to-fit.
  - `harmony.ts` + `color-circle.ts` — the Adobe-Color-style circle: 9
    harmony rules, numbered markers (base accent + locks), radial links,
    dots/lines snap grid, base-drag rotation + saturation scaling; the
    BASE color IS the current color; an actions surface
    (addColor/addColorOnLine/removeColor/toggleLock/getEntries/rules)
    feeds the dock's chips row (click a chip = apply its color).
  - `color-ramp.ts` — the multi-stop gradient bar: rounded multi-stop
    gradient + capsule thumbs (canvas-drawn), click-empty = ADD a stop
    (interpolated color), drag = reposition (tracked by id across
    setStops round-trips), double-click = remove (min 2 / max 16),
    keyboard arrows/Home/End/Delete; the ACTIVE thumb renders with the
    lemon accent ring.
  - `color-range.ts` — the 1D slider: hue/lightness/contrast/alpha
    tracks (spectrum, black↔base↔white, checkerboard+alpha), cached
    track, capsule thumb + result-color dot, keyboard; the RANGES dock
    stacks four (labels + value readouts; hue/lightness write HSL,
    contrast is a RELATIVE black↔white nudge around the color captured
    at gesture start, ALPHA edits the selected layer's opacity through
    layers.set-opacity).
- **COMPONENT OPTIONS AS APP SETTINGS** (`colors.*` keys, 14 new): wheel
  shape/size/thickness/spacing/rotate; circle harmony/size/snapping/
  grid-mode/grid-divisions/show-links; ramp thickness/orientation; range
  thickness. `SettingDefinition.options` (UI Integration Contract) +
  `ConfigPropertyDefinition.options` (app-engine) render SELECT controls;
  the settings panel gained a COLORS tab; every mounted instance reads
  options through `ColorOptionsContext` (getOptions/onOptionsChange) and
  re-renders live (settings writes go through ui.settingsWriter so all
  instances + the circle dock's harmony select stay in sync).
- **SHAPE GRADIENT FILLS** (the ramp IS the gradient editor): canvas-2d
  `ShapeItem.gradient?: ShapeGradientStop[] | null` (position 0–1 +
  canonical hex; normalize: sorted/clamped/deduped, 2..16 stops else
  null; validation invariants; JSON + compact `grad n pos "color"…` +
  `[layers]` `grad` modifier round-trips). The board painter fills with
  a left→right linear gradient across the local bbox; the animated
  "color" override still wins over the gradient. The ACTIVE STOP is
  "the current color to process in the system": selecting a gradient
  shape sets current color := active stop's color (index rides the
  color-store); EVERY editor writes into the active stop
  (colors.set-current routes gradient shapes to
  doc.setShapeGradientStopColor); activating a thumb sets the current
  color (colors.activate-stop); solid shapes show a FLAT working pair —
  adding a stop converts the shape to a gradient; "Solid"/"Gradient"
  buttons convert both ways (colors.set-solid = clear + recolor in ONE
  transaction). New doc-engine methods: selectedShapeGradient /
  singleSelectedLayerId / setShapeGradientOfLayer /
  setShapeGradientStopColor / onBoardChange / onLayersChange /
  layerOpacity.
- **Verified working (browser E2E, 2026-11-13 session 11)**: fresh boot
  shows the colors tools tabs group; each tab mounts its component
  (wheel/circle/ramp/ranges-×4) · REAL mouse wheel-ring drag recolors
  the selected shape (#b9a0ff→#c7ffa0), ramp click adds a stop →
  "Gradient · 3 stops", wheel drag with a gradient active writes ONLY
  the active stop (others + solid base untouched), clicking another
  thumb re-targets, hue slider writes the active stop, alpha slider
  tracks the layer's real opacity (0.80) · harmony chips apply their
  colors; the harmony select (dock) rebuilds the palette live through
  the settings writer · Settings ▸ Colors shows 14 rows + selects;
  wheel shape triangle→square re-renders live (VLM verified both) ·
  context menu Layout lists all 9 add entries; Add Color Wheel →
  "Color Wheel 2" beside the Board, undo removes, redo restores ·
  swatches: save (dup → jumps to front, no dupes), add-group → third
  tab, rename → TAB TITLE follows · gradient + tabs + settings persist
  across reload · mobile 390px 0px overflow · agent-browser errors
  empty · dev.log clean. Headless: smoke 93/93 (94 commands; gradient
  add/activate/write/undo/set-solid/document-round-trip assertions;
  nextId 16), verify-item-tracks + verify-runtime-flows ALL PASS, tsc +
  eslint clean.

### Project foundation
- **Architecture implemented per the four specs** (`docs/01–04`): shared
  packages (`shared/app-engine`, `shared/domain-foundation`,
  `shared/reusable-ui`), application layer (`application/`), website
  (`website/`), web target (`targets/web`), thin Next.js host (`src/app`).
  ~20k lines TS/CSS. Full map: `AGENT/ARCHITECTURE.md`.
- **tsconfig path aliases**: `@shared/*`, `@application/*`, `@website/*`,
  `@targets/*` (+ legacy `@/*` → `src/*`).
- **shadcn scaffold removed** (`src/components/ui`, `src/hooks`) — UI is
  vanilla TS by decision. `src/lib/db.ts` + prisma kept dormant for the
  future website backend.
- **Spec documents copied** to `docs/` with numbered names.

### Domain foundations — environments (headless, pure TS)
Ported from [my_ui_components_platform](https://github.com/Unique-Digital-Resources/my_ui_components_platform)
(cloned to /home/z/ui-components-clone):
- **animation-track** (`shared/domain-foundation/src/environments/animation-track/`,
  ~1.4k lines): TimelineState (tracks/clips/keyframes + duration/playhead/
  playing/loop/speed/snap/pps), 11 ops (AddTrack…SetTracks) with the
  docking-style apply pipeline, normalization, validation, JSON + compact
  round-trip. NO selection in the domain (view state, like docking).
- **canvas-2d** (`…/environments/canvas-2d/`, ~1.5k lines): BoardState
  (ShapeItems + selectedIds + view + settings), 7 ops (AddShape…SetItems),
  pure geometry (lattices, AABB, align/distribute, snap, bounds), JSON +
  compact round-trip. Selection IS domain state here (ops need it).
- Both exported from the domain-foundation barrel; zero export collisions.

### Website (route `/`)
- Home page (`website/frontend/home/`): sticky header + nav, hero, **the app
  card** ("Open Application" — a real page link to `/app`, keyboard
  accessible), five-layer architecture stack, 3 package cards, 4 property
  cards, docs section, sticky footer. Fully responsive; shares `--dock-*`
  theming with the app (persisted theme applied on the website too).

### Docking application (route `/app`)
Ported from
[Unique-Digital-Resources/multi-mode-ui-docking-system](https://github.com/Unique-Digital-Resources/multi-mode-ui-docking-system)
(commit f6a8d96, cloned to `/home/z/docking-clone` — may be deleted someday)
and re-architected to this project's concepts:
- **Domain Foundation** (`shared/domain-foundation/.../docking/`): pure-TS
  port, 1:1 behavior — node types (panel/row/col/tabs/embed), 9 operations
  (Insert/Tab/Embed/Close/SetCollapsed/SetActiveTab/ReorderTab/CombineTabs/
  SetTabBarSide), normalization to fixpoint, validation, error taxonomy,
  compact-text + JSON serialization. Headless — verified by bun-level tests.
- **Domain Engine** (`application/domain-engine/`): owns the authoritative
  layout, canonical execute pipeline, REAL undo/redo (pre/post trees),
  transactions, restore-with-validation, dirty tracking.
- **App Engine** (`shared/app-engine/`): commands, events+signals, history,
  config (schema + persistence), tasks, shortcut registry — 1:1 port,
  framework-free.
- **UI Manager** (`application/frontend/ui-manager.ts`): implements
  `DockingViewContext` + `ShellContext`; mirrors domain → vanilla UI;
  routes actions through the command pipeline; drag/focus/selection/
  auto-collapse/toast/palette/settings state. `navigateToWebsite()` is a
  real page navigation back to `/`.
- **Vanilla docking UI** (`shared/reusable-ui/vanilla/docking/`): full
  React→vanilla port — recursive renderer (panels, splits, tabs w/ reorder +
  bar resize + tear-out grips, embed hosts w/ zones + corner dots + floats w/
  8-dir resize), 3 drop-overlay variants, splitters + connection dots,
  corner bars (⋮ popup: grip/−/◇/✕/E/T/S/R/C), modifier-key drag modes
  (insert/tab/embed with capability clamping), dev panel (tree view,
  import/export, add-panel buttons, draggable).
- **Mouse-drag sessions — `trackMouseDrag`** (`docking/dom.ts`): the single
  sanctioned helper for every drag handle (splitter, connection dots, tab-bar
  resize, embed zone handles, corner dots, float move/resize, dev-panel
  drag). Self-terminating: a buttonless `mousemove` ends the session (heals
  releases that happen OUTSIDE the document/iframe — the "splitter keeps
  sliding after you let go" bug), plus document-leave-without-button and
  window-blur endings. Raw `document.addEventListener("mousemove"/
  "mouseup")` pairs are forbidden in new code.
- **Shell** (`shared/reusable-ui/vanilla/shell/`): menu bar (File/Edit/View/
  Help + ← Website), command palette (Ctrl+K, 32 commands, keyboard driven),
  settings panel (4 themes + 15 generated setting rows + reset), context
  menu (right-click), global shortcuts, status footer.
- **Command system**: palette/menus/context menu/shortcuts all consume the
  same registry (65 commands today — see the session-5 section; 14 default
  shortcuts).
- **Theming**: 4 themes (midnight/graphite/paper/carmine), runtime
  `--dock-*` variables, persisted via settings (`appshell:ui.theme_id` in
  localStorage).
- **Composition** (`application/composition/web-application.ts`): startup
  order per docs/04 §3.2; `window.__appshell` debug handle (now exposes
  timeline + board engines too); full dispose.
- **Multi-engine undo** (`application/domain-engine/undo-coordinator.ts`):
  the shared app-engine HistoryStore now serves THREE domain engines.
  Steps are keyed by history-ENTRY ID (position indexing breaks when
  engines interleave appends); `UndoCoordinator.undo/redo` moves the global
  cursor once and dispatches the entry group to every `UndoParticipant`
  (docking + timeline + board), each restoring its own pre/post states.
  `app.undo`/`app.redo` + the UI Manager route through the coordinator.
  DockingDomainEngine was refactored to the id-keyed scheme accordingly.
- **Panel content components** (roadmap item done): the docking view
  context gained `createPanelContent(contentType, host, panelId)`; the
  composition registers a content-type → factory map ("track-editor" →
  mountTrackEditor, "board" → mountBoard); dock panels with those content
  types mount the LIVE component instead of the icon+label placeholder
  (floats too). The docking surface collects + disposes content components
  on every tree re-render/unmount.

### Content vertical slices (session 2)
Each follows the full architecture: domain foundation → domain engine
(app-engine-integrated, undoable) → reusable UI component (vanilla):
- **Animation track editor** — engine `application/domain-engine/
  animation-track-engine.ts` + seed (5 tracks: 3 keyframe + 2 clip); view
  `shared/reusable-ui/vanilla/track-editor/` + `styles/track-editor.css`
  (port of the source: toolbar transport, ruler canvas, grid lines,
  keyframe diamonds, clips w/ resize handles, playhead overlay, playback
  rAF, keyboard; drags via trackMouseDrag, view-local selection,
  per-gesture undoable commits, transient playhead channel).
- **2D board** — engine `application/domain-engine/board-engine.ts` + seed
  (3 shapes); view `shared/reusable-ui/vanilla/board/` +
  `styles/board.css` (single-canvas port: pan/space-drag, wheel zoom
  toward cursor, multi-select + rubber band, rotate + 8-handle resize with
  drift compensation, align/distribute via geometry helpers, theme-aware
  colors read from --dock-* at render time; drags via trackMouseDrag,
  gesture commits = ONE op each).
- Both displayed as dock content in the seed layout (`/app` boots with
  Animation + Board + Chart + Notes); 12 new palette commands
  (timeline.*, board.*); board view actions (add-at-center/fit) exposed to
  commands via the composition's onReady hook.
- **Web platform adapter**: storage capability (localStorage w/ memory
  fallback) + capability reporting.

### Entry & routing — multi-page site
- **Real pages, not a hash SPA**: `/` (home) and `/app` (application) are
  separate documents. `targets/web/bootstrap.ts` exports one mount function
  per page — `mountWebsiteView` / `mountApplicationView` — and the Next.js
  routes are thin shims: `src/app/page.tsx` and `src/app/app/page.tsx`.
  Navigation between them is plain link navigation (card → `/app` via
  `location.assign`, menubar/back → `/`). Each page composes/disposes
  exactly what it needs; the persisted theme is pre-applied on both.
- **Seed layout** (`application/domain-engine/seed.ts`): col root with two
  rows — Animation (track-editor) + Board (board) on top, Chart + Notes
  below. Ids d1..d7.

### Layers editor + graphics document (session 3)
Full vertical slice for the layers panel (ported from upload/Layers.html —
panel/list/script only, the raster board was NOT ported), plus the
human-readable document that makes every editor stateful:
- **Domain foundation — new module groups + environment**:
  - `relations/` (generic parenting relation: children/roots/subtrees/
    ancestry, canAdopt cycle guard, DFS layout, validation, normalization).
    Exported as `childrenOfParenting` in the barrel (docking keeps the
    historical `childrenOf` binding).
  - `utilities/filtering.ts` (generic named-slot FilterSet with AND
    semantics — reusable by any system; per the layer-editor split,
    filtering is a general utility, NOT part of the environment).
  - `environments/layer-tree/` (types/model/ops/normalization/validation/
    error/serialization): LayerNode {id,kind,parentId,expanded}, flat
    top-first canonical order with contiguous child blocks, 7 structural
    ops (AddNode/RemoveNodes/MoveNode/GroupNodes/UngroupNodes/SetExpanded/
    RenameNode) through the canonical pipeline, JSON + compact brace
    round-trip. SCOPE: only creating/removing/reordering/grouping (+rename/
    collapse) — visibility/blend/lock/labels/colorTag are APP domain.
- **App engine — documents.ts** (the generic document parsing system):
  tokenizer (words/strings/numbers, `//` comments), sectioned parser
  (`!format vN` header + `[section]` + entries keeping raw AND tokens),
  canonical printer, DocumentBuilder. Round-trip safe.
- **App domain engines**:
  - `layers-engine.ts` — LayersEngine (UndoParticipant): structural ops via
    the foundation + the app visuals map (LayerVisualData: shapeId link,
    shapeType, visible, locked, opacity, blendMode, labels, colorTag) with
    PatchVisual ops; full-snapshot undo; selection transient.
  - `graphics-document.ts` — the app's document codec: [meta] [layers]
    (tree + visuals + embedded shape geometry, `WxH` compact sizes)
    [board] (view+settings) [timeline]/[docking] (verbatim compact embeds)
    + DEFAULT_GRAPHICS_DOCUMENT (replaces ALL former fixed seeds —
    board-seed/animation-track-seed/seed.ts deleted) + defaultDockLayout().
  - `document-engine.ts` — GraphicsDocumentEngine (source-of-truth
    coordinator): mediated board/layer-tree ops keep the layer↔shape 1:1
    link + z-order (board items = reversed layer order) inside ONE
    transaction (single undo group); microtask self-healing diffs after
    undo/redo; hiddenShapeIds() feeds the board's optional hiddenItemIds()
    contract (layer visibility hides board shapes without board state
    churn); selection mirrors layers→board; autosave to platform storage
    (`graphics_document` key) → the document survives reloads;
    import/export/reset.
- **Reusable UI**: `vanilla/layers/` (context.ts contract with the
  embedded-specialized-template pattern — the component owns ONLY the
  layer/group divs, selection clicks, HTML5 drag&drop with separator-line +
  drop-into-group zones, collapse; the app template renders all row
  content) + `styles/layers.css` (structural, --dock-* themed).
- **App frontend**: `layers-panel.ts/.css` (action bar w/ add-type
  dropdown, properties — name/opacity/blend/tag swatches/label chips,
  filter bar on the foundation FilterSet, the specialized row template:
  eye/lock/chevron/thumbnail/name/meta/tags/detail-grid) +
  `document-dialog.ts/.css` (import/export modal).
- **Composition**: boots from the persisted-or-default document → seeds
  docking+layers+board+timeline FROM it → the document engine mediates the
  board/layers view contexts (single-undo transactions) → "layers"
  ContentType mounts the panel. Undo coordinator now serves FOUR engines.
  11 new commands (8 layers.* + 3 document.*) — 43 total, 14 shortcuts
  (Ctrl+G group).
- **Board view**: optional `hiddenItemIds()` context hook (render +
  hit-test + rubber band skip hidden items) — generic, app-driven.

### Command-driven layers + timeline→board animation (session 4)
- **trackMouseDrag is now CAPTURE-phase** — dock panels call
  `stopPropagation()` on mouseup (focus handling), which silently swallowed
  every gesture END inside live dock content: board drags "reset
  themselves", track-editor keyframe drags were discarded. All
  document-level drag listeners register with `{ capture: true }`.
- **Document engine** gained: BIDIRECTIONAL selection sync (layer rows are
  the object selection; selecting a group selects its whole subtree's
  shapes on the board — group drags move children; board-originated
  selections map back onto their layers; snapshot-based origin detection +
  re-entrancy guard), `lockedShapeIds()` (board hit-tests skip locked), and
  the **[anim] link system**: keyframe tracks interpolate at the playhead
  (`evalKeyframesAt` — linear/ease/ease-in/ease-out/step/hold) and expose
  VIEW-LEVEL overrides (`itemTransformOverride` x/y/rotation; animated
  opacity through `itemRenderProps`) so the authored geometry stays clean.
  `addAnimationForLayer` seeds a linked track from the current value.
- **Graphics document**: new `[anim]` section (`anim "trK" "lyN"
  "prop"`), group `tag`/`tags` modifiers (group visuals map in the layers
  engine — PatchGroupVisual, undoable), DEFAULT doc seeds linked tracks
  ("Note · x", "Triangle · rotation", "Circle · opacity" + Sections clips).
- **Layers panel**: the two COLLAPSIBLE manage boxes (template
  `lbBox`/`colBox` port — None rows, per-item active + × delete, add-label
  input, hue+lightness color picker), group header eye/lock buttons with
  AGGREGATE state + cascade, group color-tag accent on the isolation box
  (applied post-render — the row template runs before attachment), Labels |
  Color split row. **Every mutation runs through commands** (58 total):
  `layers.add/move/toggle-expanded/toggle-visibility{nodeId}/toggle-lock{
   nodeId}/rename/set-opacity/set-blend/set-color-tag/toggle-label/
  clear-labels/move-up/move-down` + `timeline.animate-x/y/rotation/opacity`.
  Data-driven routes are `hidden: true` (registered, absent from palette/
  context menu); `context: "layers"` routes appear in the Layers dock's
  context menu.
- **Board view contracts** (optional, app-driven): `lockedItemIds`,
  `itemRenderProps` (opacity → globalAlpha, blend → globalCompositeOperation
  — pixel-verified exact), `itemTransformOverride` (animation for rendering
  AND interaction; gestures snapshot EFFECTIVE items).

### History discipline + audio objects + cross-env item commands (session 5)
- **App-engine history COALESCING** (`shared/app-engine/src/history.ts`):
  `HistoryEntry.coalesceKey` + `append` returns `{ displaced }` — a new entry
  landing on top of an entry with the SAME key (same transaction scope)
  REPLACES it; the executing engine re-keys its step registry keeping the
  ORIGINAL pre-state, so one continuous gesture (opacity slider drag, 8
  inputs + change) records ONE undo step rewinding to the pre-gesture value
  (verified: 60 → 18 in one entry; undo → 60, redo → 18). Tokens are minted
  per gesture in the layers panel (`pointerdown` → token; keyboard bursts
  share one for 600 ms) and ride the command input
  (`layers.set-opacity { value, coalesce }`).
- **NO-OP SUPPRESSION in every engine**: operations that change nothing
  record no history — layers (snapshot JSON-equal), timeline (state
  JSON-equal), board (state JSON-equal), audio. The track editor's drag
  commits also short-circuit fully-clamped gestures (keyframe at the end,
  clip pinned at max start → 0 entries). Verified in-browser.
- **Safe transaction rollback**: `rewindLastGroup(txId)` in docking/board/
  timeline engines rewinds ONLY when the top history entry belongs to the
  rolled-back transaction (a tx that appended nothing — all ops failed or
  were no-op-suppressed — must not eat an earlier action). Rollback also
  fires only when the transaction CLOSED (depth hit 0).
- **Batch visual ops**: `LayersEngine.executeVisualOps` commits a batch of
  PatchVisual/PatchGroupVisual as ONE history entry (multi-selection slider
  = one step); the document engine's helpers (opacity/blend/tag/labels/
  cascades) build batches instead of per-node transactions.
- **Group color tag tints the CHILDREN AREA** (template `.grp-box` parity):
  `.layer-group` background = tag color 25% over the base (via a
  linear-gradient layer so untagged boxes are unchanged); child rows inside
  groups render at 35% card alpha so the parent tag color shows through
  (nested groups stack visually). The panel's accent pass now re-applies on
  EVERY state change (it re-subscribed AFTER the list mount, so the list
  rebuilds first) — tag changes re-tint the box live (verified #7b1fa2 →
  #f57c00 without remount).
- **Cross-environment SELECTION commands** (`item.*`, 65 commands total —
  `timeline.animate-*` removed, replaced): the shell context gained
  `selectionSection?()`; the context menu renders a "Selected: <name>"
  section (Toggle Item Visibility / Lock, Animate Item: X/Y/Rotation/
  Scale/Opacity, Group, Ungroup, Delete) whenever the document's object
  selection (layers ⇄ board mirror) is non-empty — right-clicking the board
  canvas AND the layers editor offer the SAME app-defined property commands.
  The menu is scroll-clamped (max-height 100vh).
- **Scale as an animatable property**: `AnimProperty` adds "scale";
  `ANIMATABLE_PROPERTIES` registry in graphics-document.ts (key/label/
  readValue/applyOverride — future item props plug in there); unified
  `animOverrides` map (x/y/rotation/scale/opacity) replaces the split
  transforms/opacity maps; the board contract's
  `itemTransformOverride` carries `scale?` and `effectiveItems` scales
  width/height around the item pivot (render + interaction). Verified
  pixel-exact: Circle bbox 101px → 141px = 1.4× at the scrubbed playhead.
- **AUDIO processed objects** (the second object family beside the shapes;
  image/video follow the same pattern later):
  - `application/domain-engine/audio-engine.ts` — AudioEngine
    (UndoParticipant): AudioObject { id, name, duration, trackId, volume,
    muted, peaks[] } with AddAudio/RemoveAudio/PatchAudio ops, no-op
    suppression + coalescing (volume), restore() for imports.
  - Graphics document `[audio]` section:
    `audio "au1" "Demo Audio" 7.5 track "tr16" volume 80 peaks "…"` (parse
    validates the clip-track link; emit skips dead links). The DEFAULT doc
    seeds a "Demo Audio" (79 speech-like peaks) + its clip track tr16.
  - Track editor LANE TEMPLATE (reusable contract): `ctx.laneTemplate`
    { ownsClip, clipResizable, renderClipContent } — the component keeps
    positioning/selection/drag; the app renders the clip body. Audio clips
    are MOVE-ONLY (resize handles hidden + resize gestures vetoed) and
    re-render their content on zoom changes.
  - `application/frontend/audio-lane.ts/.css` — the specialized template:
    DAW-style mirrored waveform canvas (peaks → per-pixel max columns,
    dpr-aware), name/volume badge, `.al-muted` dimming. `pickAudioFile()`
    imports through the Web Audio API (decode → downsampled peaks, ~10/s,
    40–600 buckets) with a synthesized fallback when decoding fails
    (verified: fake mp3 → "voiceover" 6 s object + track + waveform).
  - Mediation (document engine + composition): addAudioObject (track +
    object in ONE tx), removeAudioOfTrack (both sides in ONE tx — the track
    trash button and clip deletion route here), the track's eye button on
    audio tracks = MUTE (SetTrackMeta.visible → PatchAudio.muted, tracked
    visible stays true so the row doesn't double-dim), orphan pruning in the
    sync microtask. `audio.add` (visible, track-editor context) /
    `audio.toggle-mute` / `audio.set-volume` / `audio.remove` commands.
  - Audio state changes re-render the track editor (composed subscription)
    and persist through the document (verified across reload).

### Per-property sub-rows + keyframe-shape Templates + audio domain foundation (session 7)
- **HYBRID OBJECT TRACKS (animation-track foundation)**: a CLIP track may
  carry CHANNELLED keyframes — the track is ONE processed object's timeline
  row (its clips place it in time; its channeled keyframes animate its
  properties). Keyframe tracks stay keyframe-only. Validation: clip-track
  keyframes require a channel; normalization drops unchanneled ones;
  AddKeyframe/Move/Set/Remove ops now work on clip tracks; the compact
  writer emits `kf` lines inside clip-track bodies (the parser always
  accepted both).
- **AUDIO DOMAIN FOUNDATION** (`shared/domain-foundation/src/environments/
  audio/` — types/model/operations/normalization/validation/serialization/
  error, exported from the barrel): AudioObject {id,name,duration,trackId,
  volume 0–100, PITCH filter 50–200 (100 = natural — first of the audio
  filter parameters), muted, peaks} + AudioState + Add/Remove/Patch ops
  through the canonical clone→mutate→normalize→validate→commit pipeline
  with outcomes; compact (`audio <nextId>` / `object …` lines) + JSON
  round-trips. The app's AudioEngine now WRAPS the foundation (like the
  timeline engine) keeping its history/no-op/coalescing machinery and
  re-exporting the model types.
- **Per-property SUB-ROWS (reusable track editor — Blender dope-sheet /
  Godot animation-editor model)**: a track's main row is the merged SUMMARY
  lane (all keyframes at the same row when collapsed, each keeping its
  property's shape); a chevron expands it into one 24px sub-row per
  animated property (distinct value channel with ≥1 keyframe), in both the
  label column and the lane area. Collapse = a class flip on per-track
  label/lane groups (instant, no re-render). Expansion state is view-local
  but routed through NEW optional context hooks (`isTrackExpanded`/
  `setTrackExpanded`) — the composition persists it so undo/redo dock
  re-render remounts don't lose it (verified). One keyframe renders in BOTH
  the summary row and its sub-row; drag previews move every instance
  (twins), selection toggles all instances, and the zoom fast-path
  repositions trackArea-wide (sub-rows included — root preserved, waveform
  redrawn, pixel-verified).
- **KEYFRAME-SHAPE TEMPLATE (reusable contract)**: `ctx.keyframeTemplate`
  { renderKeyframe(trackId, kf, markerEl), renderChannelLabel?(trackId,
  channel, labelEl) } — the same embedded-specialized-template pattern as
  the layers row template and the audio lane template. The component keeps
  positioning/channel-tint (now both `--ate-kf-chan-color` and `color` so
  currentColor glyphs inherit it)/tooltip/selection/drag; the app renders
  the glyph. `channelColor` moved to context.ts (shared).
- **App template** (`application/frontend/track-template.ts`): per-property
  glyph registry — x ▶, y ▲, rotation ⟳ arc, scale ■, opacity ◆, volume ●,
  pitch ▼ (diamond fallback, all currentColor → channel-tinted) + sub-row
  labels from the animatable-property registries with a Godot-style
  record-at-playhead button (◆+) running the new data-driven commands
  `item.animate-keyframe {layerId, property}` / `audio.animate-keyframe
  {trackId, property}` (68 commands total).
- **AUDIO property animation**: AUDIO_ANIMATABLE_PROPERTIES registry
  (volume/pitch — future filters plug in there) + AudioAnimOverride;
  `addKeyframeForAudio(trackId, property)` records/re-records at the
  playhead on the audio's OWN track (effective value seeds); applyAnimation
  interpolates audio channels into `audioAnimOverrides`; `audioEffectives(
  audioId)` exposes the effective volume/pitch/muted + animated set. The
  waveform badge shows the LIVE effective volume while scrubbing (mounted-
  badge registry + onAnimationChange subscription; ◆ marks animated) and
  the clip carries per-property ANIMATE buttons (● volume / ▼ pitch) — the
  entry point for audio animation. [audio] codec + default doc gained
  `pitch` (default 100 omitted) and the Demo Audio track seeds volume
  keyframes (100@1 → 55@4.5 ease → 90@8.4).
- **Audio keyframes on the audio track ride existing machinery**: document
  round-trip ([timeline] embeds the kfs inside the clip track), undo/redo,
  RemoveTrack→removeAudioOfTrack, prev/next-key jumps include them, and
  deleteSelected removes keyframes AND clips per track.

### Nodes-graph vertical slice + update-only auto-key (session 8)
- **AUTO-KEY IS UPDATE-ONLY (user request)**: board edits on items whose
  track animates a property now RE-RECORD only the keyframe that already
  sits at the playhead — a keyframe is NEVER auto-created (auto-key OFF,
  DCC semantics). Moving an animated item at a keyframe-less playhead
  changes the authored geometry; the keyframed animation still renders
  (verified: move @5s → 3 x-kfs stay [0,4,8], authored x=400, override
  x=247.5 = exact ease interpolation; move @4s → kf@4 value updates to
  310, count stays 3). `verify-runtime-flows` updated accordingly.
- **NODE-GRAPH DOMAIN FOUNDATION**
  (`shared/domain-foundation/src/environments/node-graph/` — types/model/
  operations/normalization/validation/serialization/error, exported from
  the barrel): headless graph model (GraphNode {kind, name, x, y, typed
  input/output sockets, opaque JSON payload}, GraphLink output→input,
  NodeGraphState {nodes, links, view, settings, nextId}) whose VIEWPORT
  REUSES the canvas-2d board types (BoardView/BoardSettings). 8 ops
  (AddNode/RemoveNodes[cascades links]/MoveNodes/PatchNode/AddLink
  [REPLACES an occupied input, DCC semantics]/RemoveLink/RemoveLinks/
  SetNodes) through the canonical pipeline; normalization (dead links
  dropped, one-link-per-input last-wins, JSON-safe payloads, view clamp,
  counter above every nd/ln id); validation (unique ids, socket refs,
  type equality, single input link, ACYCLIC via Kahn); JSON round-trip.
  ContentType union gained "node-graph".
- **REUSABLE NODE-GRAPH UI** (`shared/reusable-ui/vanilla/node-graph/` +
  `styles/node-graph.css`): a REAL reusable component (NOT a template)
  that MOUNTS THE BOARD UI COMPONENT as its WRAPPER PARENT — the board
  renders the themed grid/pan/zoom environment from the GRAPH's own
  view/settings (items always empty; display-only context adapter), the
  graph layers DOM node cards + SVG bezier links on top. Gestures (all
  via trackMouseDrag): node drag (live DOM preview + link redraw, ONE
  MoveNodes commit; unselected node drags alone, selected drags the
  selection), link drag from output sockets (bezier preview, compatible
  inputs highlighted, drop-nearest → AddLink), rubber band select, click/
  shift-click selection, alt-click disconnect, Delete removes links +
  removable nodes (template-gated), arrows nudge (Shift ×10), middle/
  space-drag pan, wheel zoom toward cursor, Escape clears. fit-on-mount
  guarded against 0×0 docks (rAF retry ≤90 frames). App-template contract
  (NodeGraphTemplate: nodeRows / renderRowContent / renderHeaderExtras /
  isNodeRemovable) follows the embedded-specialized-template pattern.
- **APP DOMAIN (node kinds = the app's graphics manipulations)**:
  `animatable-registry.ts` (EXTRACTED leaf module — the shape+audio
  property registries; graphics-document re-exports) +
  `node-kinds.ts` (shape nodes: one per layer, DERIVED — payload binds
  layerId; sockets = ANIMATABLE_PROPERTIES with an INPUT (driving) and
  OUTPUT (effective value) per property; value nodes: constant source;
  math nodes: add/subtract/multiply/divide/min/max) +
  `node-graph-engine.ts` (AppEngine-wrapped: id-keyed undo steps, no-op
  suppression, coalescing, transactions, restore, 6th undo participant).
- **GRAPH ↔ ANIMATION ↔ BOARD mediation** (document-engine):
  `ensureShapeNodes()` keeps one shape node per layer (same-tx with
  layer/board ops + deferred self-heal; rename/sockets refresh; layer
  delete kills node+links — verified same-tx add/rename/delete + undo).
  `evaluateGraphInto()` runs LAST in applyAnimation: value nodes →
  payload; math → op(a,b) with IDENTITY fallbacks (multiply → 1);
  shape outputs = connected input ?? keyframe/authored base (KEYFRAMED
  values flow from the track editor INTO the graph); DRIVEN shape inputs
  OVERRIDE keyframes (Blender-driver semantics) merged into
  animOverrides → the board renders graph-driven x/y/rotation/scale/
  opacity through the existing override contracts. Live output cache
  (`graphOutputValue`) + `effectiveShapeValue`/`isPropertyAnimated` feed
  the template rows (mounted-cell registry updates on animation change).
- **[graph] DOCUMENT SECTION**: `view/grid` + `node "id" kind "name" x y
  <kind payload mods>` + `link "node:socket" "node:socket"` lines; sockets
  NEVER persist (rebuilt from the kind registry — new animatable props
  appear in old documents); parse-time `reconcileGraphNodes` (same
  invariant as ensureShapeNodes) + writer; DEFAULT doc seeds 5 shape
  nodes + a Value 1.6 → Circle scale link; the default layout's bottom
  row gains a "Graph" node-graph panel. Old persisted docs (no [graph])
  boot with cascade-positioned shape nodes. 74 commands (+ graph.add-
  value/add-math/fit [Ctrl+Shift+G] contextual, set-value/set-op hidden
  data routes), 15 shortcuts.
- **APP TEMPLATES**: `frontend/node-graph-template.ts/.css` — shape rows
  (label + ◆ keyframed marker + LIVE effective value), value row (inline
  number editor, one history entry per gesture via coalesce tokens), math
  rows (op picker + live A/B/result), header color chips from the board
  shapes. `frontend/board-graphics.ts` — the app's SHAPE PAINTER as the
  new optional `BoardViewContext.itemDrawTemplate` (the component keeps
  the transform stack + selection stroke; the app owns its item graphics;
  built-in painter stays as the generic fallback) — "current shapes
  editing and graphics as app-specific" per the architecture split.
- **Verified working (browser E2E, 2026-11-11 session 8)**: fresh boot
  mounts the Graph panel with the board wrapper + 6 nodes + the seeded
  link (VLM-reviewed: rows/values/sockets/wire all render); auto-fit
  once per session (survives dock remounts — view lives in domain
  state); REAL mouse node drag commits ONE MoveNodes (undo restores);
  REAL mouse link drag Circle.x → Rect.x drives Rect's board position
  (undo/redo round-trips, redo-tail truncation verified); Delete removes
  a value node + its link (Circle scale override falls back to null);
  shape nodes survive Delete (follow their layers); palette commands
  graph.add-value/add-math contextual (activeContext node-graph); inline
  value editor 1→2.5 live-drives Circle scale 2.5 through a Multiply
  node (identity fallback for unwired b); cycle links rejected by the
  domain; wheel zoom + board-follows verified; everything persists
  across reload ([graph] in the saved document); document.reset restores
  the pristine seeded graph; mobile 390px no overflow; agent-browser
  errors empty; tsc + eslint clean; smoke 72/72; verify scripts ALL PASS.

### Add-dock Layout options + multi-instance-safe live actions (session 10)
- **ADD-DOCK COMMANDS** (4 new, visible — Docking category; 87 commands
  total): `docking.add-board` / `add-track-editor` / `add-layers` /
  `add-node-graph` via one `addDockPanel` factory. Each inserts a NEW panel
  of a LIVE content type with per-type minimums (board 260×200,
  track-editor 300×160, layers 240×220, node-graph 280×200) and an
  AUTO-UNIQUIFIED label ("Board", "Board 2", … — `uniquePanelLabel` walks
  the live layout). The generic `docking.add-panel` was refactored onto the
  same resolver.
- **TARGET RESOLVER** (`resolveNewPanelOp` in commands.ts): explicit target
  (the context menu's right-clicked dock) → the FOCUSED dock (palette path)
  → the root container's LAST child. A target that IS the root can't be
  split by Insert — a lone panel/embed/tabs root gets the new panel as a
  TAB (foundation `Tab` Case D wraps; tabs roots append as a new tab);
  stale ids fall through to the next anchor instead of failing.
- **CONTEXT-MENU LAYOUT OPTIONS** (reusable shell): `ShellContext`
  gained the optional hook `layoutAdditions?(dockId): LayoutAddition[]`
  ({label, commandId, data?}) + UIManager provider pass-through; the
  Layout submenu renders the app additions FIRST (each carrying the
  right-clicked dock as `{targetId}`), then the generic Add Panel
  (Ctrl+N) + Reset Layout. The app composition supplies one entry per
  mountable live content type: Add Board/Track Editor/Layers/Nodes Graph
  Panel + Add Color Picker Tab (`colors.add-picker` — docks + binds the
  palette in one transaction; lands in the pickers TABS group).
- **MULTI-INSTANCE-SAFE LIVE ACTIONS** (composition): every mounted
  Board / Nodes Graph panel owns a SLOT `{actions}`;
  `liveBoardActions`/`liveGraphActions` always resolve from the newest
  still-mounted slot, so adding several instances and closing any of them
  never leaves a stale/disposed handle (verified: 2 boards → close one →
  `board.fit-all` still works).
- **Verified working (browser E2E, 2026-11-13 session 10)**: context menu
  on Board → Layout ▸ lists Add Board/Track Editor/Layers/Nodes Graph
  Panel + Add Color Picker Tab + Add Panel + Reset Layout · Add Nodes
  Graph from the Board context → panel inserted BESIDE the right-clicked
  dock, live graph component (6 nodes) in BOTH graph panels · Add Board
  from the Layers context → "Board 2" beside Layers, canvas-live,
  fit-all OK with both, Close one → fit-all still OK (slot fallback),
  undo restores · Add Track Editor + Layers ("Layers 2") live-mounted ·
  Add Color Picker Tab → "Picker 3" third tab in the pickers group with
  palette bound, ONE undo removes tab + palette together · everything
  persists across reload (6 added docks, all multi-instance content
  mounted: 2 boards canvas-live, 2 graphs × 6 nodes, 2 track editors,
  2 layers panels) · palette execution (focused-dock fallback) adds
  "Layers 3", undo removes · Reset Layout restores the seed and persists
  (picker bindings d10/d11 intact) · mobile 390px 0px horizontal overflow
  · agent-browser errors empty · dev.log clean. Headless: smoke 79/79
  (87 commands; add-dock + uniquified-label + undo assertions),
  verify-item-tracks + verify-runtime-flows ALL PASS, tsc + eslint clean.
  (AGENT/ARCHITECTURE.md stale environment/command-count rows refreshed;
  the nodes-graph ENHANCEMENTS deferral stays recorded in NEXT item 0.)

### Digital colors foundation + picker tabs + color animation (session 9)
- **COLOR DOMAIN FOUNDATION** (`shared/domain-foundation/src/environments/
  color/`): (1) pure COLOR MATH — hex ⇄ rgb ⇄ hsl ⇄ hsv, canonical
  "#rrggbb", luminance, the 0xRRGGBB keyframe encoding + per-channel
  RGB-space lerp (`lerpEncodedColors` — packed-integer lerp would bleed
  channels); (2) the SWATCH/PALLETTE model — renameable palettes bound to
  docking panels (picker tabs), swatches with icon markers, 8 ops
  (Add/Remove/Rename/BindPalette + Add/Remove/Move/SetSwatchIcon) through
  the canonical pipeline. The NO-DUPLICATE rule is an AddSwatch semantic:
  saving an existing color MOVES its swatch to the first index (no second
  copy; a provided icon fills a missing one).
- **REUSABLE COLOR UI** (`shared/reusable-ui/vanilla/colors/` +
  `styles/color.css`): FOUR editors over one `ColorEditorContext`
  (getColor/onColorChange/setColor-with-coalesce): the MULTI-MODE WHEEL
  (hue ring + inner square, SV ⇄ SL mode toggle), the hue CIRCLE (ring +
  current-color disc), the lightness RAMP (black→hue→white strip), and
  the RANGES (RGB 0–255 + HSL sliders + numeric inputs, per-gesture
  coalesce tokens); + the responsive SWATCH GRID (`SwatchGridContext`) —
  auto-fill cells, current-color ring, centered ICON markers (8-glyph
  curated set, contrast-aware), HTML5 drag-reorder with drop indicator,
  per-swatch remove × + icon chooser popover. All canvas components guard
  0×0 docks (mount-before-layout).
- **APP ENGINES**: `colors-engine.ts` (ColorsEngine, 7th UndoParticipant —
  constructor NORMALIZES so nextId sits above parsed cp/sw ids: the
  boot-counter bug, found in-browser). `color-store.ts` (the app's
  CURRENT COLOR as a leaf store — every editor instance shares it; the
  composition keeps it following the single-selection's shape fill and
  reflects shape-color/animation changes back). `colors-panel.ts` (one
  picker TAB: editors strip + current-color row + hex input + save
  button + the grid + picker management: rename ✎ / remove / + picker).
- **PICKER TABS (the "tabs container")**: content type "color-picker";
  each palette binds ONE panel (payload panelId); the DEFAULT doc seeds
  Swatches (9 swatches, 4 icon-marked) + Palette (9-step hue ramp) in a
  tabs group (third layout row + Notes). `ensurePickerBindings` (doc
  engine, deferred sync): unbinds dead refs, pairs unbound palettes ⇄
  unbound panels POSITIONALLY, removes still-unbound palettes (a picker
  IS its tab), creates palettes for unbound panels. RENAMES run through
  the new docking foundation op **SetLabel** (panels only; tab titles
  follow). CLOSING a picker panel is MEDIATED (docking.close command:
  Close + RemovePalette in ONE tx — one undo restores the tab AND the
  palette; prevents the self-heal/undo loop).
- **SHAPE-COLOR INTEGRATION**: `colors.set-current` (data-driven) sets
  the current color + writes it onto the single selected shape via
  `doc.setShapeColorOfLayer` — plain recolors run as direct coalesced
  board SetItems (one gesture = ONE undo step, verified in-browser:
  3-step wheel drag → 1 entry); recolors at an animated playhead run as
  a mediated tx (SetItems + the color-keyframe re-record, update-only
  auto-key now diffing SetItems color changes). Selecting a shape feeds
  its fill into every editor; swatch clicks apply their color; the grid
  rings the matching swatch.
- **COLOR ANIMATION (the 6th animatable property)**: ANIMATABLE_PROPERTIES
  += "color" (readValue encodes 0xRRGGBB; applyOverride decodes into
  AnimOverride.color) — sockets/rows appear in shape NODES automatically
  (live color chips: header + row, registered as live cells), the
  sub-row gets a ◍ glyph + record ◆+, the context menu gains
  "Record Item Keyframe: Color", and `evalColorKeyframesAt` interpolates
  per RGB channel under the same transition curves (verified EXACT:
  #000000→#ffffff linear gives #404040/#808080/#bfbfbf at 1.25/2.5/3.75).
  The board renders the override through `BoardItemRenderProps.color`
  (fillStyle override before the app painter). RECORD semantics refined
  (all properties): CREATING a keyframe records the AUTHORED value (the
  user's just-made change wins over the running animation); RE-RECORDING
  keeps the EFFECTIVE value. BoardEngine.execute gained coalesceKey opts
  (displacement-aware, original pre-state kept).
- **[colors] DOCUMENT SECTION**: `palette "cp1" "Name" panel "d10" {
  swatch "sw1" "#d9ff66" icon "star" … }` (parse + emit; panel refs
  advisory — the self-healing re-binds; verified across reloads where
  layout id shifts re-paired palettes positionally). 83 commands (+
  colors.add-picker visible; 7 hidden data routes + item.animate-color),
  15 shortcuts.
- **Verified working (browser E2E, 2026-11-11 session 9)**: fresh boot
  shows the Swatches/Palette tabs with the full editor strip (VLM
  reviewed: wheel+SV toggle, circle, ramp, sliders, hex, save, grid with
  star/heart/check/bolt markers) · selecting Circle feeds #b9a0ff into
  all editors + rings the matching swatch · swatch click applies
  #ff858b (board + hex + preview + ring) · REAL wheel-ring drag → ONE
  history entry, undo restores · slider edit applies live ·
  add-swatch + duplicate → jumps to front (10→10, first=#ffc4ff, no
  dupes) · rename → palette + TAB TITLE update · remove-picker closes
  the tab + drops the palette; add-picker tabs into the group + binds;
  undo restores both · ui.closeDock on a picker = mediated (palette gone
  with the tab; ONE undo brings both back) · color keyframes record +
  scrub interpolates (#ff0000→#800080→#0000ff exact) with the node-graph
  chips following live · persistence across reload (palette + swatches +
  re-binding) · document.reset restores the pristine pickers · mobile
  390px no overflow · agent-browser errors empty · dev.log clean.
  Headless: smoke 72/72 (83 commands, nextId 12, tabs-layout assertions),
  verify-item-tracks + verify-runtime-flows ALL PASS, tsc + eslint clean.

### Item tracks (one per object) + group compositing + auto-key (session 6)
- **KEYFRAME CHANNELS (foundation)**: `Keyframe.channel: string | null` —
  the value property a keyframe transitions ("x"/"rotation"/…). One track
  carries the keyframes of EVERY animated property of its object. Compact
  format: `kf "id" time value transition [channel]` (channel = trailing
  word; "kf"/"clip" excluded so line boundaries stay unambiguous); JSON
  reader/normalization/validation cover it (channel regex
  `/^[A-Za-z][\w.-]{0,31}$/`). New foundation op `SetKeyframeValue`
  (record/re-record flow). `createKeyframe(state, time, value, channel?)`.
- **ITEM-TRACK MODEL (the track set is DERIVED from the objects)**: every
  shape layer owns exactly ONE keyframe track (named + owner = layer name,
  ordered by the layer stack), audio objects own their clip tracks (after
  the item tracks), and NOTHING else — free-standing/example tracks don't
  exist. Bindings are POSITIONAL (layer i ⇄ keyframe track i; see
  `itemTrackOfLayer`/`layerOfItemTrack` in document-engine) — no link map
  to keep undo-consistent because both engines restore inside the same
  undo group. `ensureItemTracks()` enforces the invariant (one `SetTracks`
  op per diff) inside mediated layer/board transactions (single undo with
  the user's action) and in the deferred sync (self-heal, no-op when
  aligned). Layer add/remove/rename/group → tracks follow in the same tx
  (verified: undo removes layer + track together).
- **Document migration (parse-time, idempotent)**:
  `reconcileItemTracks()` in graphics-document.ts — legacy 3-token
  `[anim]` links (`anim tr ly property`) stamp the property as the channel
  of that track's unchanneled keyframes; multiple legacy tracks per layer
  MERGE into the layer's single track; orphan keyframe tracks and
  non-audio clip tracks (the old "Sections" example) are DROPPED; layers
  without tracks get empty ones (ids from nextId); tracks reorder to layer
  order; the link list is rebuilt from the final positional binding. The
  OLD persisted document in a user's localStorage migrates on boot
  (verified in-browser). Writer emits 2-token `anim "tr" "ly"` lines;
  `[meta] name` is now ALWAYS explicitly quoted (single-word names
  previously failed re-parse). Default doc rewritten: 6 tracks (Note·x,
  Circle·opacity, Triangle·rotation, Rect, Background, Demo Audio) + 5
  links + `group "gr1" … opacity 90`.
- **Per-channel animation eval**: `applyAnimation()` groups each item
  track's keyframes by channel and interpolates each through
  ANIMATABLE_PROPERTIES. Structural timeline changes (not just playhead
  moves) now recompute overrides immediately — keyframe drags/adds
  auto-key results live-update the board.
- **RECORD flow** (`item.animate-*` commands, renamed "Record Item
  Keyframe: …"; `doc.addKeyframeForLayer`): upserts a keyframe at the
  playhead on the layer's item track (existing kf within 1 ms for the same
  channel → SetKeyframeValue; else AddKeyframe with the channel). Value =
  the EFFECTIVE one (animated override when present, else authored).
- **AUTO-KEY on board edits** (`autoKeyAnimatedProperties` in
  executeBoardOp): MoveShapes/TransformShapes on items whose track already
  animates x/y/rotation re-record at the playhead (scale records the mean
  w/h ratio against the pre-gesture item); plain items keep authored
  geometry; locked tracks skipped. Verified: move @5 s → kf added, scrub
  interpolates.
- **GROUP compositing (non-isolated cascade, SVG/CSS semantics)**:
  `GroupVisualData` gains `opacity` + `blendMode` (patch/validate/document
  format `group … opacity 90 blend multiply`). The layers panel enables
  the opacity slider + blend select for GROUP selections (mixed too) and
  shows group rows' own values; `setOpacityOnSelected`/
  `setBlendModeOnSelected` patch each node's own visual kind. Board render
  props cascade: alpha = own × ∏ ancestor group opacities; composite = own
  blend if ≠ source-over else nearest ancestor group blend. Verified:
  group 40% → Circle alpha 0.32; multiply inherits; undo restores.
- **Track-editor policy (mediated execute in web-application.ts)**:
  AddTrack(keyframe) → guidance toast (tracks are item-owned);
  AddTrack(clip) → routes to `audio.add` (import); RemoveTrack on an item
  track → clears its keyframes ("item tracks follow their items"); audio
  track removal → audio object removal (unchanged). The toolbar buttons
  stay (generic component) but explain the model. Commands
  `timeline.add-keyframe-track`/`add-clip-track` redirect the same way.
- **Channeled keyframe UI (reusable track editor)**: `.ate-kf-chan` tints
  each diamond with a deterministic channel color (string hash → hsl) +
  tooltip `channel @ time = value`; the zoom fast-path deep-equality canon
  includes channels. CSS in track-editor.css.

### Verified working (browser E2E, 2026-11-10 session 7)
fresh reset: 6 track groups, chevrons on exactly the 4 tracks with animated
properties (Note/Circle/Triangle/Demo Audio — none on Rect/Background), all
collapsed with every keyframe merged on the main row INCLUDING the 3 volume
markers sitting on the Demo Audio waveform clip · expanding (instant class
flip) reveals 24px sub-rows — X (green ▶), Rotation (pink ⟳), Volume
(orange ●) — with registry labels, color dots and ◆+ record buttons · badge
live-updates while scrubbing (playhead 4.5 → “Demo Audio · ◆55%”,
audioEffectives exact) · clip ANIMATE buttons start pitch animation
(keyframe at playhead on the audio's own track + pitch sub-row appears
live) · sub-row ◆+ records shape keyframes (Note x @2s → [0,2,4,8]) · undo
removes the recorded keyframe AND the sub-row, redo restores · real mouse
drag on a SUB-ROW marker commits 2→3.5s with BOTH instances (summary +
sub-row) repositioned to 350px · zoom slider 100→200: root element
PRESERVED, both instances + clip width (1500px) + waveform bitmap updated
trackArea-wide · selection click syncs both instances · expansion state
survives undo/redo dock remounts (composition-level persistence hooks) ·
everything persists across reload ([timeline] carries kfs inside the clip
track; effective volume 87.14% = exact linear interpolation at playhead 2)
· audio foundation round-trips (compact + JSON) and clamps (volume 500→100,
pitch 999→200, peaks −4/120/abc → 0/100/dropped) · agent-browser errors
empty · mobile 390px no overflow · dev.log clean. Headless: composition
smoke 72/72 (68 commands) · verify-item-tracks + verify-runtime-flows ALL
PASS · tsc + eslint clean.

### Verified working (browser E2E, 2026-11-09 session 6)
fresh boot: 6 tracks named after items, channel-tinted diamonds, waveform
intact · OLD persisted document migrates on reload (Sections/orphans gone,
legacy links → channels) · group selected → opacity slider ENABLED at 90,
drag to 40 = ONE history entry + Circle alpha 0.32 · blend select multiply →
descendants inherit · 2× undo restores · record via context menu
("Selected: Triangle" → Record Rotation) re-records without duplicates ·
board move @5 s auto-keys x, scrub to 4 s interpolates 40 · trash on item
track clears keyframes with toast · reload persists recorded keyframes ·
`document.reset` restores the pristine default · VLM screenshot review
confirmed layout/track list/waveform (scripts/verify-item-tracks.ts +
scripts/verify-runtime-flows.ts ALL PASS; smoke-test 72/72).

### Verified working (browser E2E, 2026-11-09 session 5)
fresh reset boots the Demo Audio track + waveform canvas + "80%" badge ·
opacity slider drag = ONE history entry (60→18; undo→60, redo→18) ·
fully-clamped keyframe/clip drags record 0 entries · no-op PatchVisual = 0
entries · group tag tints the children area (#7b1fa2 gradient layer, child
rows 35% alpha) and RE-TINTS LIVE on tag change (1 entry) · selection
context menu shows "Selected: Circle" with 10 item commands in BOTH the
board and the layers environments · Toggle Item Visibility executed from
the board's menu hides the shape (hiddenShapeIds) · `item.animate-scale`
creates "Circle · Scale" (1→1.8) and scrubbing to 1 s renders the override
`{scale: 1.4}` with a pixel-measured 141/101 = 1.4× bbox · audio eye = mute
(both directions, badge MUTED/80%, clip dims, persists across reload) ·
waveform redraws on zoom (750 → 1650 px bitmap = 7.5 s × 220 pps exact) ·
audio clip drag commits 1 → 1.5 s (link intact, duration kept) and
undo/redo round-trips · trash removes track + object + waveform in one
step, ONE undo restores all · `audio.add` with a fake file → synth fallback
object + track + second waveform · command count 65 (7 item.*, 4 audio.*,
timeline.animate-* gone) · mobile 390px no overflow · agent-browser errors
empty (one robustness fix: context-menu `closest` guards non-Element
targets) · dev.log clean. Headless: composition smoke 72/72 · tsc + eslint
clean · round-trip/coalescing/no-op/mediation verification script all
passed.

### Verified working (browser E2E, 2026-11-09 session 4)
clean boot (3 anim links) · **board item drag COMMITS** (MoveShapes — the
"resets itself" bug fixed by capture-phase trackMouseDrag) · **board
selection persists after click/drag AND maps into the layers selection**
(lattice stays — bidirectional mirror) · locked Background cannot be
grabbed · rotate gesture commits (0→90°) · **track-editor keyframe drag
commits** (MoveKeyframe 4→4.4s) · group eye cascades (hides/shows ly2/3/4),
group lock cascades · manage boxes: label toggle (FX on Note), color pick,
add-label flow, mutual exclusion · group box accent --ly-tag=#7b1fa2 ·
layer opacity PIXEL-VERIFIED on the board (Note 60% → (255,232,203) exact;
Circle 80% → (199,179,255) exact) · playhead scrub drives the board (Note
x override = exact interpolation; screenshot-diff confirms movement) ·
`timeline.animate-y` creates the linked "Rect · y" track + link + override ·
Ctrl+G groups · context menu shows the Layers section (12 commands) ·
palette hides data routes, shows Animate Layer:* with the track editor
focused · undo/redo of opacity/blend/group-tag verified · mobile 390px no
overflow · agent-browser errors empty · dev.log clean. Headless:
composition smoke 72/72 · document-engine behaviors 19/19 · tsc + eslint
clean.

### Verified working (browser E2E, 2026-11-08 sessions 1–3)
Session 3 (layers + document boot/import/export/autosave/reload) and
sessions 1–2 (multipage, docking drags, ghost-drag self-heal, cross-engine
undo) — covered by the session-4 pass where still applicable; the generic
demo timeline tracks are gone (replaced by [anim]-linked tracks).

---

## 🔜 NEXT (roadmap, in recommended order)

### Bugs (user-reported, older — not re-confirmed in session 4)
0. **Overlay scrollers overflow onto splitters/adjacent docks** and
   **dock content min-height not applied correctly** — reported before the
   layers work (tracking note: `AGENT/_temp_md/2026-11-08-user-reported-bugs.md`);
   possibly the same root cause (dock container sizing/overflow).
   Reproduce → fix → re-verify.

### Near term — complete the docking app
0. **NODES-GRAPH enhancements (deferred by user decision, session 8 —
   "nodes graph needs a lot of enhancements, but we will do that later")**:
   collapsible/expandable node bodies (sockets stay connectable when
   collapsed), node groups/frames + comment nodes, link rerouting
   (drag midpoint, alt-click detach-and-drag), connect-to-empty-canvas →
   offers a new value node, more node kinds (time, noise, oscillator,
   color sources — synergy with the color foundation), node search /
   palette (add-node searchable menu), minimap, copy/paste + duplicate,
   trackpad pan (ctrl+wheel) + horizontal zoom gestures, wire style
   options (bezier tension/step), per-node input inline constants
   (fallback value per input socket shown when unconnected), shape-node
   rows sortable/collapsible when many properties, keyframe-value tooltip
   color swatch for the "color" channel, undo/redo of rubber-band
   multi-select, zoom-to-selection. Also the known UX gap: keyframe
   VALUES are numeric-only in tooltips/sub-rows.
1. **HTML5 drag E2E hardening** — manual pass of grip-drag → overlay →
   drop for insert/tab/embed + floats AND the layers-row drag&drop
   (separator + into-group zones) in a real browser (synthetic DnD is
   unreliable in automation; the mediation is verified headlessly only).
2. **Animation niceties** — keyframe VALUE editing UI (values are
   record/document-import-only today — update-only auto-key at an
   existing keyframe covers the direct-manipulation flow), per-track
   enable/mute affecting the override, easing picker per keyframe
   (transition is editable only via the document today).
3. **Audio follow-ups** — actual PLAYBACK (Web Audio scheduling at the
   playhead through the effective volume/pitch), richer authored-value UI
   for volume/pitch (sliders — the record/animation flow and the effective
   badge exist), audio layers in the layers editor, waveform trim (resize =
   start/end offsets inside the asset).
4. **Timeline/board feature gaps** — track editor has no horizontal pan
   or zoom wheel; board latticeDisplay/transformMode toggles have no UI.
5. **Layers polish** — richer thumbnails (actual shape geometry),
   merge-down (needs a raster concept).
6. **Document niceties** — document-name command, named workspaces
   (user_data), export-to-file download in the dialog.

### Mid term — architecture completion
5. **Queries contract** (docs/02 §9.2) — formal read-model layer for
   external consumers (today reads go through context getters).
6. **Plugin Engine skeleton** (docs/03 §4) — in-process trusted plugins +
   manifest + capability permissions first; isolated/out-of-process later.
7. **Headless target** (`targets/headless/`) — drive the DomainEngine +
   commands without UI (proves the headless invariant; docs/02 §16).
8. **Website backend** — Prisma models + API routes under `src/app/api/`
   (website/backend per spec §website); auth comes later (NextAuth
   available).
9. **User configuration files** (docs/01 §6) — editable config files
   (shortcuts, themes, workspaces) loaded at runtime; `user_data/` layout.

### Long term — platform expansion (spec docs/02 §26)
10. Desktop target (Tauri/Electron shell over the same composition) ·
11. Synchronization coordinator + change records (docs/03 §5) ·
12. MCP adapter exposing the command registry as tools (docs/02 §17) ·
13. More Domain Foundation environments (node_graph, layers, table,
    text_editor, viewport_3d — animation-track + canvas-2d are DONE).

---

## 🔍 WHAT TO CHECK (verification checklist)

**Before starting work:** read this file + the FILE-GUIDE rows for your task.

**While working:** keep `bunx tsc --noEmit` and eslint green for your folders.

**Before declaring done:**
1. `bunx eslint src shared application website targets` — no new findings.
2. `bunx tsc --noEmit -p tsconfig.json` — no errors outside `examples/`,
   `skills/`.
3. Dev server running & log clean: `tail -20 dev.log` (no errors/warnings;
   successful `GET / 200`).
4. Browser: load `/` (home renders, footer sticks), click card → `/app`
   (real navigation; menubar + panels + statusbar render), run one palette
   command, one undo, one splitter drag. Check `agent-browser errors` is
   empty.
5. Mobile width (390px): no horizontal overflow on either view.
6. Update this file (ESTABLISHED/NEXT) + clean up your `_temp_md/` note.

**Ops — dev server (sandbox quirk):** processes started by agent commands
are reaped when the command ends. The server must be started
**double-forked** so it re-parents to PID 1:
```bash
python3 /home/z/dfork.py bash -c 'cd /home/z/my-project && exec bun run dev'
# dfork.py is persisted at /home/z/dfork.py (also copy in /tmp/dfork.py);
# recreate if missing: ~15 lines — fork→setsid→fork→execvp, stdio→/dev/null
```
Health: `curl -s localhost:3000 -o /dev/null -w "%{http_code}"` should be 200.
If port 3000 is dead after a crash: `pkill -f next-server` then re-run above.

**Known quirks / gotchas:**
- `treeToCompactString`/`parseDockTree` live in domain-foundation
  `serialization.ts` (moved out of the UI during the port).
- The Zustand store from the reference repo became `UIManager`; method names
  snake_case→camelCase (`execute_docking`→`executeDocking` etc.).
- The site is **multi-page**: `/` and `/app` are separate Next.js routes
  (`src/app/page.tsx`, `src/app/app/page.tsx`). Adding a page = new route
  folder + one `mount…View` export in `targets/web/bootstrap.ts`. Do NOT
  reintroduce hash-based view routing.
- **All mouse drags must use `trackMouseDrag`** (`docking/dom.ts`) — and
  its document-level listeners are CAPTURE-phase since session 4: dock
  panels stopPropagation() mouseup in the bubble phase, and a bubble-phase
  listener never sees a gesture end inside live dock content (the
  "board drag resets itself" bug). Never add raw mousemove/mouseup pairs.
- Command specs drive registration: a handler without a spec never
  registers. Data-driven routes (argument in the command input) use
  `hidden: true` specs — registered for panels, invisible to the palette
  and context menu.
- **History discipline** (session 5): continuous gestures pass a coalesce
  token through the command input → the engine appends with a
  `coalesceKey` → the store replaces the top entry (engine keeps the
  ORIGINAL pre-state). Engines suppress no-op operations entirely (JSON
  pre/post equality) — never append an entry for an unchanged state, and
  never rely on rollback rewinding a transaction that recorded nothing
  (`rewindLastGroup` checks the top entry's tx id). New engines (audio)
  MUST implement both guards.
- Group-box color accents are applied AFTER render from the app panel
  (`applyGroupBoxAccents`) — the row template runs before its row is
  attached to the `.layer-group` box, so `closest()` cannot find the box
  during template rendering.
- `examples/` and `skills/` have pre-existing tsc errors — ignore them.
- The docking seed is gone: the default layout lives in
  DEFAULT_GRAPHICS_DOCUMENT's [docking] section (defaultDockLayout());
  resetLayout parses it. Parsed compact layouts issue ids TOP-DOWN (d1 =
  root container), unlike the old hand-built seed (d1 = first panel).
- The persisted `appshell:graphics_document` in localStorage IS the app
  state — when changing DEFAULT_GRAPHICS_DOCUMENT during development, run
  `window.__appshell.doc.resetDocument()` (or clear the key) to see the new
  default.
- Live dock components must stretch: `.lc-panel-body` centers
  shrink-to-fit children (generic placeholder parity), so mounted
  components need width: 100% (board + layers panels do).
- The agent-browser eval OUTPUT channel eats the 2-char sequence `[m`
  ("[meta]" prints as "eta]") — a harness display artifact, not a data bug;
  verify with charCodeAt when in doubt.
- Theme variables have THREE definition sites (runtime `themes.ts`, fallback
  `:root` blocks in `docking.css` + `home.css`) — keep in sync when changing
  defaults.

---

## 📁 _temp_md (scratch notes)

`AGENT/_temp_md/` holds **ephemeral working notes** for in-progress sessions:
findings, partial plans, debug traces, decisions not yet folded into this
checkpoint. Conventions (see its README): one file per work session, named
`NNNN-topic.md`; delete or fold into CHECKPOINT when done. Current notes:
`2026-11-07-establishment-session.md` (the port session log — safe to delete
once no longer needed).

---

## Session additions (theming depth, observability, plugins, vector studio)

- **Theme tokens**: `ThemeColors` grew boardSubGrid, viewportBackground/Grid/SubGrid,
  worldOrbAccent/Ocean/Land/Space (+ `--board-subgrid`, `--vp3d-*`, `--wmo-*` vars;
  board view + viewport-3d resolve them per render). TWO NEW THEMES: `aurora`
  (padded 18/12, radius 14, connected tabs) + `flatline` (pad/gap/radius ALL 0,
  monospace) — the wide spectrum demos.
- **Real token effects**: `.setting-toggle` (switch track AND knob radius from the
  radius token; gap-driven inset/knob/track size), `.setting-seg` group padding from
  the PADDING token, `.lc-tab`/`.lc-tabs-bar` via `--dock-tab-pad-y/x` +
  `--dock-tab-bar-pad` (both derive from the tokens in docking.css :root).
- **Custom tokens (element inspect)**: `docking/custom-tokens.ts` — per theme+mode
  element-scoped CSS overrides (`appshell:ui.theme_custom_tokens`), applied by
  `applyThemeToDocument` through ONE `<style data-appshell="custom-tokens">`.
  The theme editor's Inspect toggle selects elements in the preview hosts → dialog
  of computed CSS props → edits upsert tokens (site- AND app-wide).
- **Observability**: domain-foundation `src/observability/` (model), app-engine
  `notifications.ts`/`logging.ts` (services), `domain-engine/observability-bridge.ts`
  (toasts→notifications+logs, settings logging). Status footer bell
  (`shell/notifications.ts`, `.snc-*`) opens the popover (Notifications | Logs).
- **Plugin system**: app-engine `plugins.ts` (PluginRegistry: register/enable/
  settings persist under `appshell:plugins`); built-in `ui-accessibility`
  (`reusable-ui/vanilla/plugins/ui-accessibility.ts`) watches :root style mutations
  (debounced) and publishes WCAG contrast findings (text/grid/sub-grid/accents vs
  thresholds, both configurable). Settings panel gains the PLUGINS tab:
  collapsible boxes (enable switch + own settings rows). Both apps wire it via
  UIManager deps {notifications, logs, pluginRegistry}.
- **Board foundation layout mechanisms**: `Justify` op (row/column, AABB-spanning
  equal gaps — geometry.ts `justifyItems`) + 10 commands (`board.align-*` ×6,
  `board.distribute-h/v`, `board.justify-row/column`, menuGroups
  Align/Distribute/Justify, context "board").
- **SHIFT relation snapping** (board-view): while SHIFT is held during move/resize,
  edges/centers snap to other items' edges/centers (independent of snap settings),
  drawing dashed accent guide gizmos (view-local `snapGuides`, cleared on end).
- **Vector studio** (`/vector-app`, id "vector"): `application/vector-app/`
  config + `createWebApplication` opts {dockLayout, documentKey, devPanelPresets};
  TWO docks (board grow:5 + board-tools grow:1 — the dock text grammar gained a
  `grow:N` token, parser AND writer). Own storage key `vector_document`
  (GraphicsDocumentEngine `storageKey` opt). Fresh installs take the custom
  layout; the legacy layout migrations are SKIPPED for focused apps.
- **Board tools responsiveness**: single-line strip — `data-orient="h|v"` from
  the dock's aspect (ResizeObserver): horizontal row in wide docks, vertical
  column in tall side docks (fix applies to graphics + vector apps).
- The home page gained the Vector Studio app card (`/screenshots/vector-app.png`).

## Session additions (docking rules page, focused-vector scope, polish)

- **BINDING DOCKING RULES SUB-PAGE**: the Documentation page gained a second
  LIVE sub-page — "UI Docking System — Rules & Specs"
  (`website/frontend/docs/docking-rules.ts`, section id `docking-rules`): a
  filterable catalog of 14 numbered rules (R-1…R-14: structure / interaction /
  presentation / contribution) with rationale + enforcement refs.
  **Agents contributing to this project MUST follow it** — a change breaking
  any rule is wrong regardless of how well it renders.
- **THE SINGLE-CHILD RULE (R-3/R-2)**: a container (row/col/tabs) with exactly
  ONE child now dissolves — the child moves up into its slot (grow share
  inherited); at the ROOT the child becomes the root (panel roots are legal).
  A tabs group exists ONLY with ≥2 members: closing one of two tabs moves the
  survivor to the higher parent — never a lone tab in a tabs group. Changed:
  `docking/normalization.ts` (tabs join row/col collapse) + `model.ts`
  maybeUnwrap (root unwraps for single children).
- **Vector studio = FOUR docks + focused command scope**: seed
  `col{row{Layers | Vector Board | col{Vector Effects / Vector Tools}}}` —
  `VECTOR_DOCK_LAYOUT` in vector-config.ts, storage key bumped to
  `vector_document_v2` (re-seeds fresh; pre-v2 docs are not migrated).
  `vector-scope.ts` `VECTOR_APP_SCOPE` (contentTypes [board, layers,
  vector-effects, board-tools], categories [App, Docking, Document, Board,
  Layers, Vector Effects, Item], commandIds [reveal.in-layers,
  reveal.in-vector-effects]) flows through `createWebApplication` opts
  .commandScope → scoped selection/relations/layout providers +
  `UIManager` deps.commandFilter (commands() filters the palette, the context
  menu rows, the shortcut display). Reset Layout now restores the FOCUSED app's
  own seed (defaultLayout from opts.dockLayout) — never the graphics default.
- **Notification center smart positioning** (`shell/notifications.ts`): the
  popover mounts hidden, renders, MEASURES, then places viewport-clamped at the
  bell (left-aligned, opens upward) — context-menu parity; wheel-outside +
  resize dismissal added (list-internal scroll never dismisses).
- **Tools dock STRICT single line** (`board-tools-panel.css`): vertical docks =
  one item per row (groups dissolve into the column — no wrap, no 2-per-row
  grid); horizontal docks = one row (status rides the row's end). Applies to
  graphics + vector apps alike.

## Session additions (site/docs polish, modes, board tools, renameable, builder app)

- **Overlay scrollers never overlap the site nav** (`shell/overlay-scrollbars.ts` + shell.css): `.osb-layer` z-index 2147483000 → 25 (below the nav's 30, above page content; dialogs ≥ 60 still cover thumbs), plus `installOverlayScrollbars(host, { guardSelectors })` — live guard rects (`.ash-header` on website pages) clamp each thumb track inside `updateGeometry`; bootstrap passes the site header selector.
- **Rich contrast logs** (`plugins/ui-accessibility.ts` + themes.ts): every PAIR carries `consumers` (component types + states, derived from real CSS var usage) + `sampleSelectors`; the notification/log messages are now multi-line: pair + ratio + thresholds, the raw fg/bg color prop values, affected component types/states, theme name+id+mode (`root.dataset.themeId/themeName` — new), and dock parent paths (`root > col > tabs > …` walked from `[data-dock-wrapper]`, labels via the new `data-label`). Dedupe key kept explicit and stable.
- **`renameable` dock capability** (sixth flag, R-4/R-8/R-13 compliant): `BaseNode.renameable` + CapabilityName; `applySetLabel` guard; `resolveSource` passthrough; serialization JSON-parse/`parseCapabilities`/`capsSuffix` round-trip `!renameable`; `DockCaps` + CAP_DEFS + `capsOfNode`/`nodeCaps` + the 6th bit in `dockTreeSignature`; tab dblclick rename now gated; dock wrappers carry `data-label`; context menu gains an inline "Rename…" input row (`docking.set-label`). The ⋯ smart menu has the Renameable toggle.
- **User-defined THEME MODES** (more than dark/light): `ThemeMode = string`; `Theme.customModes?: ThemeModeDefinition[] {id,label,colors}` persisted under `appshell:ui.theme_custom_modes` (registry self-loads — both website and app paths); `ThemeOverrideSet`/`CustomTokenSet` became mode-keyed Records (old JSON still parses); registry CRUD `addCustomMode/renameCustomMode/removeCustomMode` (removing the active mode falls back to base); theme editor: per-mode buttons with hover rename/✕ + a `+ Add mode` dialog (seeds from the current palette); custom-token VALUE editing now uses SUITABLE components (color → swatch + picker + hex + alpha spinner; number → spinner + unit select) plus an explicit "+ Add custom token" form; in-app settings mode toggle iterates the live mode list (modeLabels).
- **Documentation became a docs SITE** (`website/frontend/docs/`): sticky side pages menu (Overview / Structure / Rules & Specifications → UI Docking Rules & Specs + the four SPEC markdowns as pages) with lazy page builds, `#hash` deep links + hashchange, mobile chip bar; the architecture custom graph moved to its own Structure page inside an ISOLATED box (`.docs-island`); SPECs render via `marked` (public/specs/*.md copies, `.docs-md` typography over --dock-* vars).
- **Board tools dock = board foundation command groups** (graphics + vector): icon buttons (inline SVG) for Selection (select-all NEW / clear / invert-selection NEW), Align ×6, Distribute ×2, Justify ×2, Grid (toggle-grid NEW with last-mode memory + grid-dots/grid-lines NEW with pressed states) + minimap toggle NEW; pressed states mirror live board state; panel label in the vector seed is now "Board Tools".
- **Board MINIMAP** (`board-view.ts` + board.css): `.board-minimap` overlay (content-AABB + viewport rect, drag-to-pan); visibility = the `board.minimap_visible` app setting (settings row + board tools toggle + live re-render via onSettingsChange wiring in the composition).
- **Vertical zoom slider**: `.btp-slider` renders vertically (`writing-mode: vertical-lr; direction: rtl`, slider-vertical fallback) while the dock is vertical; horizontal unchanged.
- **NEW APP — Application Builder** (`/builder-app`, id "builder"): a UI-applications builder on the nodes-graph foundation + property groups/units. `application/builder-app/` (kinds/config/scope/seed/panels/css); 37 domain-defined node kinds in 4 categories — Layout (docking layout: tabs/col/row parent, embed-host, direct dock w/ css+content inputs; css layout: flow-row/col, grid, absolute), Reusable UI components (10 from the gallery catalog), Foundations (utilities/relations/11 environments), Objects (Object node with 4 group inputs; prop-group with 6 unit inputs; prop-unit with unit/channel payload) — over 6 typed socket kinds (layout/css/component/foundation/group/unit); 3 docks: Application Graph (builder-graph, template with per-socket rows + connection cells + category chips), Node Palette (44 add buttons → hidden `builder.add-node` data route), Node Inspector (selection-driven: name/payload editors + live CONNECTIONS); `NodeGraphActions` gained `getSelectedNodeIds/onSelectionChange`; sockets rebuild via `rebuildNodeSockets`; [graph] text format round-trips builder payloads as one quoted JSON token; NEW `defaultDocument` composition opt (clean builder seed doc — the graphics default self-healing would re-pollute a graph-only seed); home page gained the builder app card + screenshot.

## Session additions (Applications API as framework library — humans + AI agents)

- **The layered Applications API stack** (explicit API BLOCKS between the layers):
  `shared/app-engine/src/api.ts` `createAppEngineApi(engine)` (layer 1 — commands/events/history/config + the FOUNDATION REGISTRY, `app.foundation.changed` bridging);
  `shared/domain-foundation/src/api/` (layer 2 — `createBoardFoundation()`/`createNodeGraphFoundation()`: authoritative state, raw pipeline ops, high-level customization methods, snapshot undo/redo, compact/JSON round-trips, change stream, manifest);
  `application/app-api/` (layer 3 — `createVectorToolApi`/`createBuilderToolApi` UPPER tool APIs over the foundations, every op also a registered engine command; `headless.ts` `createHeadlessApp(kind)` assembles engine+foundation+tool+scene+observability with NO UI — the framework library entry).
- **The scene language** (`shared/scene-language/`): CSS-like minimal-diff script — grammar `scene [name] { kind name { prop: value; } remove kind name; }`; values (number/vector/color/enum/bool/string); identity by name/singleton/props (links = from/to endpoints); semantics: edit-existing-touches-only-declared-props, create-fills-defaults, remove-missing-is-noop, untouched-elements-untouched, parse-fails-closed, per-statement reports with positions; `printScene` emits ONLY non-default values. Scene profiles (`application/app-api/scene-profiles.ts`): vector (board singleton + shapes) + builder (graph singleton + kind-typed nodes with payload-as-props + links).
- **Consumers**: website **API Console** page (`/api-console` — script editor, examples, live session state, report badges, minimal scene print, canvas preview (shapes+grid / nodes+links), kinds + tool-methods reference, harnesses band; backend = live `createHeadlessApp` sessions via `targets/web/api-console-api.ts`); **HTTP** `/api/appshell` (GET manifest / POST apply+print, stateless, base=state chaining, logs in response — service block in `targets/web/appshell-api.ts`); **CLI** `bun run cli -- apps|kinds|example|print|apply|diff|state` with `--base` session files (`cli/appshell.ts` + `docs/examples/*.scene`); docs site page **Applications API & Scene Language** (`website/frontend/docs/api-page.ts`, side-menu "Pages" group) + home explore card + nav link.
- Fixes en route: node-graph foundation `connect` counter bumps the shared `nextId` (the normalization's idCounter regex doesn't count `ln` ids — ids now issue monotonically like the app engine); scene report `ok` now false on APPLY-time failures too.
