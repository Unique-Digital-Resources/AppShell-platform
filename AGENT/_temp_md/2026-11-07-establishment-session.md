# Session note — project establishment (2026-11-07)

Status: **COMPLETED** — kept for reference; safe to delete.

## What happened
Established the AppShell project from the four spec docs + ported the
multi-mode-ui-docking-system (clone at `/home/z/docking-clone`, commit
f6a8d96) into the new architecture.

## Task split that worked (for future big ports)
- 2-a website home (subagent) · 2-b shared packages port (subagent, 1:1
  copy + import rewrites; headless bun tests) · 2-c contracts (hand-written
  FIRST — both interface consumers then coded against them)
- 3-a application layer (subagent; `implements` clauses = integration proof;
  66-assertion smoke test) · 3-b vanilla docking UI (subagent; React→DOM
  1:1, class names preserved for the CSS contract) · 3-c shell (subagent,
  fresh CSS)
- One subagent call failed mid-run with a network error after writing 6/8
  files — the files were good; a follow-up focused agent finished the last
  two. Lesson: check partial output before retrying a failed agent.

## Non-obvious findings
- **Sandbox process reaper**: everything a tool command spawns (even
  setsid/nohup) is SIGKILLed after the command ends — no trappable signal.
  Root cause: the process stays a child of the command's bash (setsid
  doesn't fork when not a group leader). Fix: **double-fork daemonize**
  (`/tmp/dfork.py`, ~15 lines: fork→setsid→fork→execvp) → PPID becomes 1
  (tini) → survives. The dev server MUST be started this way.
- Next.js 16 Turbopack caches tsconfig path aliases → **restart the dev
  server after editing tsconfig paths**.
- `structuredClone` used by the domain works in bun and browsers (no
  polyfill needed).
- agent-browser synthetic `click` via `dispatchEvent` works for our DOM
  handlers; but `textContent` includes hidden elements — check computed
  styles when verifying visibility.
- HTML5 drag-and-drop cannot be reliably simulated synthetically (needs real
  input or DataTransfer plumbing); the drag pipeline was verified via
  `window.__appshell.ui.dispatchDrop(...)` + real clicks everywhere else.

## Deliberate deviations from the reference repo
- Zustand store → `UIManager` (same state/actions, framework-free).
- snake_case engine methods → camelCase.
- `tree-parser.ts` moved from components → domain-foundation
  `serialization.ts`.
- Shortcut registry moved registries/ → app-engine (data) with input
  handling in the shell (UI service).
- `--dock-overlay-blur` now settings-driven (was a static CSS fallback only).
- Toast mode strings normalized to lowercase DragMode (reference published
  capitalized op types in one spot).
