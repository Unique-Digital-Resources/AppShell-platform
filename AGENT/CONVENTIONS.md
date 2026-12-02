# CONVENTIONS — Rules That Keep the System Maintainable

Derived from the specs (docs/02 §23 dependency rules, §27 invariants; docs/01
§13 principles). Violating these recreates exactly the decay the architecture
exists to prevent.

## 1. Dependency direction (hard rule)

```
targets/  →  application/  →  shared/  (app-engine, domain-foundation, reusable-ui)
website/     ↓ composition        ↑ contracts only (implements/consumes)
src/app/ → targets/ only
```

- `shared/**` MUST NOT import from `application/`, `website/`, `targets/`, or `src/`.
- `application/**` may import `@shared/*` and siblings within `application/`.
- `targets/**` may import `application/` and `@shared/*`.
- `src/app/**` (the Next.js host) imports `@targets/web/bootstrap` only.
- `shared/reusable-ui` may import from `@shared/domain-foundation` ONLY types
  and pure helpers (`find`, `can`, `isMovable`, `childrenOf`, `cloneNode`) and
  from `@shared/app-engine` ONLY public contracts (`KeyChord`,
  `eventMatchesChord`) — never internals, never mutations.
- **No package may import `website/` except `targets/`.**
- No circular imports. If two modules need shared logic, push it DOWN into
  the appropriate lower package.

## 2. Vanilla UI policy

- UI = vanilla TypeScript + DOM APIs + CSS files. **No React components, no
  JSX, no component frameworks, no Tailwind utility classes in app code.**
  The single exception: `src/app/page.tsx`, a ~30-line mount shim required by
  Next.js.
- Every mount/install function returns a **dispose function** that removes
  all listeners and created DOM. No leaks across view switches.
- Local UI state (popup open, drag-over index, sizes mid-gesture) lives in
  **closures** of factory functions.
- CSS classes are a contract between TS components and the CSS files — never
  rename one side without the other. Docking classes are documented in
  `/home/z/docking-clone/DOCKING_SYSTEM_SPEC.md` §6–§13 (reference repo; the
  authoritative copy of the CSS is `shared/reusable-ui/vanilla/styles/docking.css`).
- Colors/sizes flow through `--dock-*` CSS variables (themeable). No new
  hardcoded colors in components.

## 3. UI integration contracts

- Reusable components NEVER touch the domain engine, the application, or the
  layout directly — only through `DockingViewContext` / `ShellContext`
  (`shared/reusable-ui/vanilla/*/context.ts`).
- **Never mutate the layout from the UI except via `ctx.mutateLayout(...)` +
  `ctx.syncFromEngine()`** (continuous gestures like splitter/float drags).
  Structural changes go through `ctx` actions → commands.
- Adding a context method = edit the contract interface FIRST, then implement
  in `UIManager`, then consume. TypeScript's `implements` is the integration
  proof — keep it compiling.

## 4. Rendering model (docking)

- **Layout change → full tree re-render** (`onLayoutChange`).
- **UI-state change → imperative class/content updates ONLY** (`onUiStateChange`):
  overlays, mode badge, toast, focus/selection classes. **NEVER rebuild the
  tree during an HTML5 drag** — it cancels the drag.
- Direct drag mutations update DOM styles live, domain via `mutateLayout`,
  then ONE `syncFromEngine()` on gesture end.
- `setDrag` during dragstart is deferred to `requestAnimationFrame` (browser
  captures the drag ghost first).

## 5. Commands & events

- **Every user-facing operation is a registered command** (id format
  `area.action`, e.g. `docking.add-panel`, `app.set-theme`). Register in
  `application/command-system/commands.ts` — palette, menus and shortcut
  help then pick it up automatically (docs/01 §5: one command, many surfaces).
- Commands are fire-and-forget intents; results/errors are reported via the
  EventBus (`app.toast`) and signals, not return values.
- **EventBus** = durable-ish notifications between subsystems (`app.*`).
  **SignalBus** = high-frequency UI-driving notifications (`docking.changed`).
  Runtime events are transient — never treat them as persisted state.
- Undo/redo flows through the HistoryStore; an undo IS a new state change —
  never bypass it by swapping snapshots manually.

## 6. Domain foundation rules

- `shared/domain-foundation/**` is **headless and pure**: no DOM, no CSS, no
  React, no fetch, no localStorage. If you need a side effect, it belongs to
  a caller layer.
- Operations are value-type discriminated unions applied through the
  canonical pipeline: clone → mutate → normalize (fixpoint) → validate →
  commit. Never mutate the authoritative layout outside `applyOperation`
  (exception: documented sizing mutations via `mutateLayout`).
- IDs are opaque counter-issued strings (`d1`, `d2`, …), never renumbered.
- Serialization changes must bump/consider format compatibility (both the
  compact text format and JSON are supported).

## 7. Naming & files

- Folders: kebab-case (`domain-engine/`, `web-platform.ts`). Domain/API
  methods: camelCase (`executeDocking`, `restoreDocking` — renamed from the
  reference repo's snake_case during the port; keep camelCase).
- Commands: `docking.<verb-noun>`, `app.<noun-verb>`.
- Every file starts with a header comment: what it is, its **Architecture
  position**, and a **Spec:** reference (see any existing file).
- TS strict mode must pass (`bunx tsc --noEmit`). `any` is tolerated by
  eslint but avoid it in new code.

## 8. Where new code goes (decision table)

| You're adding… | It goes in… |
|---|---|
| A generic runtime capability (any app could use it) | `shared/app-engine/src/<subsystem>.ts` |
| A reusable domain structure/environment | `shared/domain-foundation/src/environments/<env>/` |
| A reusable visual component | `shared/reusable-ui/vanilla/<area>/` |
| This app's business behavior | `application/domain-engine/` |
| This app's command | `application/command-system/commands.ts` |
| This app's UI coordination state | `application/frontend/ui-manager.ts` |
| A platform capability implementation | `application/platform/<platform>/` |
| Website content | `website/frontend/**` |
| A new deployment target | `targets/<target>/` |
| CSS | the matching `styles/*.css` (never inline stylesheets) |
| A new theme | `DEFAULT_THEMES` in `shared/reusable-ui/vanilla/docking/themes.ts` |

## 9. Verification (minimum bar for any change)

1. `bunx eslint <folders you touched>` — clean.
2. `bunx tsc --noEmit -p tsconfig.json` — no NEW errors (pre-existing:
   `examples/`, `skills/` only).
3. Browser-check the affected page (`/` home and/or `/app` application),
   watch `tail dev.log`.
4. Update `AGENT/CHECKPOINT.md` (established/next) and, for multi-session
   work, drop a note in `AGENT/_temp_md/`.

## 10. Sandbox-specific notes

- The site is multi-page: `/` (website home) and `/app` (application) are
  separate Next.js routes — real page navigation between them, no hash
  routing. A new page = new `src/app/<route>/page.tsx` shim + one
  `mount…View` export in `targets/web/bootstrap.ts`.
- The dev server must run detached (double-fork) to survive between agent
  commands: `python3 /tmp/dfork.py bash -c 'cd /home/z/my-project && exec bun run dev'`
  (see CHECKPOINT §ops for details). If `/tmp/dfork.py` is gone, recreate it
  (20 lines, see CHECKPOINT).
- Never `bun run build`. Keep `src/app/**` as thin mount shims only —
  no real logic in route files.
- `window.__appshell` exposes `{ application, engine, domain, ui }` in the
  browser for debugging/verification.
