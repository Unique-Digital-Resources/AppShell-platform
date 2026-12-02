# Task 8-AGENT-B — Kanban + Gantt + Avatar / Badge / Marquee port (reusable-ui/team-task)

## Scope (files created — nothing else touched)

1. `shared/reusable-ui/vanilla/team-task/avatar.ts` (NEW, 148 lines) —
   `createAvatar(user, opts?)` + `createAvatarStack(users, opts? & {max})`.
2. `shared/reusable-ui/vanilla/team-task/badge.ts` (NEW, 80 lines) —
   `createBadge(role, opts?)`.
3. `shared/reusable-ui/vanilla/team-task/marquee.ts` (NEW, 135 lines) —
   `mountMarquee(text, host, opts?)` → dispose.
4. `shared/reusable-ui/vanilla/team-task/kanban.ts` (NEW, 421 lines) —
   `mountKanban(ctx, host)` → dispose (HTML5 DnD port).
5. `shared/reusable-ui/vanilla/team-task/gantt.ts` (NEW, 496 lines) —
   `mountGantt(ctx, host)` → dispose (pointer-drag port).
6. `shared/reusable-ui/vanilla/styles/team-task.css` (NEW, 630 lines) —
   ALL styles, prefixes `.tta-* / .ttb-* / .ttm-* / .kb-* / .gt-*`,
   every theme color/size from `--dock-*` vars with literal fallbacks
   (accent = `--dock-ci`); data colors (user/role/phase/bar/column) are
   inline styles per the house rule.

Contracts (`team-task/context.ts`) consumed UNCHANGED. Imports only
`@shared/domain-foundation` pure helpers (`normalizeHexColor`,
`hexLuminance`), `../docking/dom` (`el`, `cls`, `trackMouseDrag`), and
`../calendar/context` (`epochDayToDate`). CSS imported once per entry
file (`import "../styles/team-task.css"` — bundler-deduped).

## What was ported (source of truth: ui-components-clone src/lib/components/*)

- **avatar** (`avatar.ts` → original `.av-*`): initials derivation
  (single word → first 2 chars, multi-word → first+last initials),
  colored disc from `user.color`, contrast-aware initials via
  `hexLuminance > 0.55` (same threshold as picker-grid), circle/rounded
  shapes, size-proportional font (size×0.32) and rounded radius
  (size×0.22); stack = negative margins (−size×0.22, original's −8px on
  36px), 2px ring in `--dock-card`, "+N" overflow chip, one combined
  aria-label with hidden discs.
- **badge** (`badge.ts` → original `.bdg-*`): pill + leading
  currentColor dot, exact size metrics (sm 18/9, md 22/11, lg 28/13px);
  color now derived from `role.color` per variant — solid (fill +
  contrast label), soft (color-mix 16% tint + 45% border, the original's
  tinted-variant look), outline (color border+label).
- **marquee** (`marquee.ts` → original `.mq-*`): duplicated content for
  a seamless loop — spacing lives INSIDE each unit so
  `track.scrollWidth/2` is exactly one unit (a flex gap would break the
  wrap); rAF-driven transform (original used a CSS animation; contract
  mandates rAF): left = 0→−U, right = −U→0, offset modular, dt clamped
  100ms; pauseOnHover via mouseenter/leave; prefers-reduced-motion (or
  empty text) → static ellipsized line; dispose cancels rAF + removes
  listeners + clears host.
- **kanban** (`kanban.ts` → original `kanban.ts`, horizontal layout):
  column header trio (color dot / uppercase title / count pill), "Drop
  cards here" dashed empty lanes, HTML5 DnD mechanics 1:1 — draggable
  cards, `effectAllowed/dropEffect = move`, dragging card dimmed to
  .45, column bodies as drop zones with dragenter/over/leave (leave
  ignores child hops), drop position = midpoint walk over
  `.kb-card:not(.kb-dragging)` (clientY), pulsing 3px accent drop
  indicator inserted at the computed index (empty placeholder removed +
  re-added), drop → ONE `ctx.moveCard(cardId, columnId, order)` with the
  0-based compact insertion index; keyboard = the original's
  arrow set (Up/Down reorder in column, Left/Right hop columns at end),
  Enter/Space harmless preventDefault; ARIA list/listitem nesting
  (columns row → column → body → cards); render deferred while
  `dragActive` (house rule: never rebuild during HTML5 drag — flushed on
  dragend); dispose = unsubscribe + host.clear (all listeners on
  per-render nodes).
- **gantt** (`gantt.ts` → original `gantt.ts`, day scale): epoch-DAY
  axis (day 0 = 2026-01-01 via `epochDayToDate`) — gridline per day,
  major+label every 7 days ("Jan 12" + muted "D+12"); labels strip
  translates with the grid scroll (original's axis pattern), the phase
  label column stays fixed (also vertically synced via
  `side.scrollTop = scroll.scrollTop`); PHASE bands = grouped row
  sections (one row per unique bar `order`), 3px phase-color accent
  edge + side head (dot/label/count); bars absolute-positioned by
  startDay..endDay (inclusive) with `bar.color` fill and contrast-aware
  generic label; bar content via `ctx.barTemplate.renderTask`; dragging
  via **`trackMouseDrag`** (the sanctioned helper) — one session, mode
  locked at 3px travel by dominant axis: horizontal = move-in-time
  (live left/width, `Math.round(dx/dayW)` day snapping, clamped to the
  visible range, ONE coalesce key minted per gesture, single
  `ctx.moveBar(id, s, e, key)` on release), vertical = reorder (live
  bar top across rows, `ctx.reorderBar(id, orders[targetIdx])` on
  release); keyboard arrows (±1 day with per-press coalesce key, ±1
  row); responsive from ~360px (day width stretches to fill via
  rAF-measured layout + ResizeObserver, floor 22px/day then horizontal
  scroll; side column `clamp(84px, 26vw, 160px)`); render deferred while
  a drag session is active; dispose cancels the drag session
  (`disposed` guard prevents any ctx write from the cancelled end
  callback), unsubscribes, disconnects the observer, removes the scroll
  listener, clears host.

## Drag helper used

`trackMouseDrag` from `shared/reusable-ui/vanilla/docking/dom.ts` for
ALL gantt pointer drags (single session per gesture, dominant-axis mode
lock). No raw document mousemove/mouseup pairs anywhere. The kanban
keeps the ORIGINAL's HTML5 drag-and-drop API (draggable + dragstart/
enter/over/leave/drop/dragend) as the task brief allows ("HTML5
drag-and-drop like the original if it uses it").

## Original features deliberately DROPPED (not modeled by the contracts)

- avatar: `src` images + onerror fallback, status dots
  (online/offline/away/busy), "square" shape, xs/sm/lg/xl named sizes
  (context models px size + circle/rounded only).
- badge: semantic variant palette (success/warning/…— replaced by
  data-color variants), `removable` × button + add/remove API + events,
  `icon` slot.
- marquee: vertical directions (up/down), multi-item lists + gap/
  separator config (contract = single text; kept the "•" separator
  between copies).
- kanban: vertical board layout, column collapse / add-item footer /
  item limits (+ invalid-drop red state), cardLayout densities
  (compact/standard/detailed), selection + selected styling, Move
  popover + Move button, delete requests, read-only/disabled modes,
  columnWidth/cardGap/columnGap options, the whole event emitter
  (contract = the 4 methods + template).
- gantt: hour..year scales + zoom/fit/navigate, start/end RESIZE
  handles (contract models move + reorder only), cross-ROW moves (ours
  reorders within a phase), progress overlays, today marker (no "now"
  on the app's epoch-day axis), axis position bottom, read-only/
  disabled, selection, event emitter.
- Both template systems (templateId registries) replaced by the house
  `TeamTaskCardTemplate` hook (`cardTemplate?.renderTask(id, host)`,
  generic placeholder otherwise).

## Integration notes for the follow-up app task

- `mountKanban/mountGantt` fill their host (`height:100%`, floor
  240px) — give the host a definite height (e.g. a dock panel body).
- Kanban cards/gantt bars are `tabindex 0` + arrow-key operable; focus
  is restored across re-renders via the `focusin`-tracked id.
- Gantt `moveBar` writes carry the per-gesture coalesce key
  (`gt-move-{id}-{ts}-{rand}`; keyboard: `gt-key-…` per press) — the
  app's history layer should coalesce on it.
- Gantt bars are clamped to the visible `getDayRange()` while dragging
  (the app derives the range from tasks, so extending a task past the
  range needs an app-side range growth).

## Verification (from /home/z/my-project)

- `bunx tsc --noEmit -p tsconfig.json 2>&1 | grep -v "examples/\|skills/"`
  → EMPTY (zero errors; examples/skills baseline untouched).
- `bunx eslint shared/reusable-ui/vanilla/team-task` → clean (no
  output, exit 0).
- Throwaway bun smoke harness (DOM stub, run outside the repo, deleted
  after): 23/23 checks passed — avatar initials/colors/contrast/shape/
  sizes, stack cap + "+2" chip + overlap var + aria label, badge
  solid/soft/outline paint + sizes + dot+label structure, marquee
  reduced-motion static path + dispose clears host.
- dev.log: server healthy, `/` serves 200 (components not yet mounted
  by any view — no app imports changed).
