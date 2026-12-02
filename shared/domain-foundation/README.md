# @shared/domain-foundation

Reusable, headless domain structures shared across applications (pure
TypeScript — no React, no DOM, no three.js). Ships the domain environments
(docking, animation-track, canvas-2d, layer-tree, audio, node-graph, color,
team-task, table-grid, geo, world-3d), the generic tree relations
(`parenting` — ORDERED, the layers editor's stack; `scene-tree` — UNORDERED,
the 3D scene graph where sibling order carries no meaning) and the filtering
utility. Each environment follows one discipline: types, model, operations
(clone → mutate → normalize → validate → commit), normalization, validation,
errors, and the compact text/JSON serialization contract.

## Must not depend on

Domain Engines, UI (React/DOM), platform APIs, application-specific logic —
and not on `@shared/app-engine` (this package is strictly lower-level; all
imports must be package-internal relative paths). Future environments
(text_editor) live as siblings of `src/environments/docking/`. See
`docs/02-formal-architecture-specification.md` §4.2 and §23.2.
