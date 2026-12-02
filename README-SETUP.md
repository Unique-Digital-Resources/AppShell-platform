# AppShell — Project Source Archive

Clean source export of the AppShell project (Next.js mount host + vanilla
TypeScript application architecture). Regenerable machine output has been
removed to keep this archive small.

## What is excluded (all regenerable / machine output)

| Excluded                 | Size    | How to regenerate                        |
| ------------------------ | ------- | ---------------------------------------- |
| `node_modules/`          | ~1.2 GB | `bun install`                            |
| `.next/`                 | ~210 MB | `bun run dev` (or `bun run build`)       |
| `.git/`                  | ~77 MB  | Auto-checkpoint history of the sandbox (UUID-named commits incl. committed screenshots); not part of the source |
| `tool-results/`          | ~68 MB  | Tool/verification screenshots and logs   |
| `skills/`                | ~3.3 MB | Sandbox environment skill definitions (gitignored infra) |
| `gui-editor-source.zip`  | ~2.6 MB | Superseded earlier export                |
| `download/`, `dev.log`, `.zscripts/dev.pid` | — | Machine output / logs |

Everything else is included verbatim: `src/`, `public/` (incl. `public/vendor/svg-world-map`), `application/`, `shared/`, `website/`, `targets/`, `prisma/`, `db/` (SQLite file with data), `mini-services/`, `scripts/`, `AGENT/`, `agent-ctx/`, `backup/`, `docs/`, `tests/`, `examples/`, `upload/`, `user_data/`, `.zscripts/` and all root config files.

## Restore and run

Requirements: [Bun](https://bun.sh) (v1+). Node.js 20+ works too if you prefer
npm — but `bun.lock` pins Bun-resolved versions.

```bash
bun install        # regenerates node_modules (~1.2 GB)
bun run dev        # starts Next.js on http://localhost:3000
```

First dev start also regenerates `.next/` (~210 MB) and `next-env.d.ts`.

### Prisma / database (optional)

The Next.js scaffold includes Prisma with a SQLite database at
`db/custom.db` (schema: `prisma/schema.prisma`, Users/Posts demo models).
`.env` in this archive uses a portable path:

```bash
DATABASE_URL="file:../db/custom.db"   # relative to prisma/schema.prisma
```

If your Prisma version resolves it differently, use an absolute path:
`DATABASE_URL="file:/ABS/PATH/TO/db/custom.db"`. If you do not touch
`src/lib/db.ts`, the database is inert — the AppShell application itself is
vanilla TypeScript and does not use Prisma.

### Routes

- `/` — website home (landing page with per-app cards)
- `/graphics-app` — the Graphics Editor application (boards, tracks, layers,
  node graph, color system, keyframes)
- `/teams-app` — the Team Tasks application
- `/api` — health route (mount-host scaffold)

## Where to look first

- `AGENT/README.md`, `AGENT/ARCHITECTURE.md`, `AGENT/FILE-GUIDE.md` —
  in-project agent documentation and current checkpoint state
- `docs/01…04 *.md` — the four specification documents
  (introduction, formal architecture, contract & state model, system
  interaction & lifecycle)
- `agent-ctx/` — per-task engineering reports from the build sessions
- `targets/web/bootstrap.ts` — deployment entry point (route → view map)

## Sandbox-only files (not needed locally)

- `Caddyfile` — gateway config used by the cloud sandbox this was developed
  in; a local run does not need it.
- `.zscripts/` — sandbox build/start helper scripts (kept for reference).
- `mini-services/` — currently empty; reserved for side services
  (see `examples/websocket` for a socket.io reference setup).
