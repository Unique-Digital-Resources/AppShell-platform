# @shared/app-engine

Generic, framework-free application runtime infrastructure (pure TypeScript,
headless — no React, no DOM). Owns the `AppEngine` composition root plus its
subsystems: commands (registry/executor), tasks, configuration
(schema/store/preferences), events & signals, history (undo/redo +
transactions), persistence backends (memory + guarded localStorage),
metadata, and the keyboard-shortcut registry.

## Must not depend on

`@shared/domain-foundation`, Domain Engines, UI (React/DOM/CSS), platform
APIs, or application-specific logic. Imports must be package-internal
(relative paths) only. See `docs/02-formal-architecture-specification.md`
§4.1 and §23.2.
