# AGENT — Start Here

This folder is the **operating manual for AI agents (and humans) working on this
repository**. It tells you what the project is, which files you actually need
to read for a given task (never the whole repo), and where the current state
of the work is recorded.

> **If you only read one file, make it `CHECKPOINT.md`.**
> It answers: what is established, what is next, what must be checked.

---

## What this project is

**AppShell** is a modular cross-platform application architecture implemented
in TypeScript, plus its first application: a multi-mode docking workspace.
The architecture is defined by four specification documents (copies live in
`docs/`):

| Doc | Content |
|---|---|
| `docs/01-short-introduction.md` | The idea, layers, packages, structure (read this first — ~15 min) |
| `docs/02-formal-architecture-specification.md` | Layers, ownership boundaries, dependency rules, invariants |
| `docs/03-contract-and-state-model-specification.md` | Transactions, events/persistence, plugin isolation, sync model |
| `docs/04-system-interaction-and-lifecycle-specification.md` | Startup/shutdown, command/query lifecycles, scenarios |

Core idea: **one application core** (App Engine + Domain Foundation + Domain
Engine), **many delivery platforms** (web today; desktop/mobile/headless are
future targets), **many interfaces** (GUI, command palette, keyboard, context
menu — and later headless API / MCP), **reusable foundations shared across
future applications**.

## Repository map (the only folders that matter)

```
/home/z/my-project/
├── AGENT/                     ← you are here (agent operating manual)
│   ├── README.md              ← project orientation + reading order (this file)
│   ├── ARCHITECTURE.md        ← spec-concept → repo-location mapping
│   ├── FILE-GUIDE.md          ← task → files-to-read (avoids reading the whole repo)
│   ├── CONVENTIONS.md         ← code rules, dependency direction, naming
│   ├── CHECKPOINT.md          ← ★ WHAT IS ESTABLISHED / WHAT IS NEXT / WHAT TO CHECK
│   └── _temp_md/              ← scratch notes for work sessions (read its README)
│
├── docs/                      ← the four architecture specification documents
│
├── shared/                    ← REUSABLE packages (spec: shared/)
│   ├── app-engine/            ← generic runtime: commands, events, history,
│   │                             config, tasks, shortcuts, persistence (pure TS)
│   ├── domain-foundation/     ← headless domain: environments/docking (pure TS)
│   └── reusable-ui/           ← vanilla TS UI components + styles + themes
│       └── vanilla/
│           ├── contracts.ts   ← UI integration contracts (SettingsReader, …)
│           ├── docking/       ← docking UI components + DockingViewContext
│           ├── shell/         ← menu bar, palette, settings, context menu, …
│           └── styles/        ← docking.css, shell.css
│
├── application/               ← THIS application (spec: application/)
│   ├── domain-engine/         ← owns the authoritative docking layout, undo/redo
│   ├── command-system/        ← command specs + handlers + settings schema
│   ├── frontend/              ← ui-manager.ts (implements the UI contracts)
│   ├── platform/web/          ← web platform adapter (storage capability, …)
│   └── composition/           ← web-application.ts (composition root)
│
├── website/                   ← website functionality (spec: website/)
│   └── frontend/home/         ← home page (hero + "Open Application" card)
│
├── targets/                   ← deployment entry points (spec: targets/)
│   └── web/bootstrap.ts       ← page mounts: mountWebsiteView (/) + mountApplicationView (/app)
│
├── src/app/                   ← Next.js host (ONLY mount shims)
│   ├── page.tsx               ← route `/`  → mountWebsiteView
│   └── app/page.tsx           ← route `/app` → mountApplicationView
├── user_data/                 ← runtime user data location (documented placeholder)
├── prisma/, db/               ← unused so far (available for website backend)
└── package.json, tsconfig.json, …
```

**Deliberately unused legacy scaffold**: `src/lib/db.ts`, `src/components/ui/*`
and `src/hooks/*` (shadcn) were removed — this project's UI is **vanilla
TypeScript** by decision (see `CONVENTIONS.md`).

## Reading order for a new agent

1. `AGENT/CHECKPOINT.md` (current state — 3 minutes)
2. `docs/01-short-introduction.md` (the idea — 15 minutes)
3. `AGENT/ARCHITECTURE.md` (where each concept lives in this repo)
4. `AGENT/FILE-GUIDE.md` (open only the files your task needs)
5. `AGENT/CONVENTIONS.md` (before writing any code)

## How to run & verify

```bash
bun run dev        # Next.js dev server on :3000 (logs tee'd to dev.log)
bun run lint       # eslint (config is lenient; still must pass)
bunx tsc --noEmit -p tsconfig.json   # full type check

# URL model (multi-page site, real page navigation):
#   http://localhost:3000/     → website home page
#   http://localhost:3000/app  → the docking application
```

Verification checklist before considering any change done lives in
`CHECKPOINT.md` §"What to check".

## Golden rules (short version)

1. **Never read the whole repo** — use `FILE-GUIDE.md`.
2. **Respect dependency direction** (see `CONVENTIONS.md`): `shared/` never
   imports `application/` or `website/`; UI components only talk through the
   contracts; the domain foundation stays headless.
3. **All UI is vanilla TS** — no React components except the single mount
   shim `src/app/page.tsx`, no UI frameworks, no Tailwind utility classes.
4. **Commands are first-class** — new user-facing operations get registered
   in the command registry so palette/menus/shortcuts all expose them.
5. **Update `CHECKPOINT.md`** when you establish something new, and keep
   `_temp_md/` notes for anything half-done.
