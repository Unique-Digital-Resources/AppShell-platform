# user_data — Runtime User Data Location

Placeholder for the spec's `user_data/` concept (docs/01 §9): the location
where runtime configuration and user data live in a real deployment
(settings files, custom shortcuts, themes, saved workspaces, plugin data).

Today the web target persists settings through the **platform storage
capability** (browser localStorage, keys prefixed `appshell:` — see
`application/platform/web/web-platform.ts` and
`shared/app-engine/src/persistence.ts`). When file-based user data is
introduced (desktop target, or OPFS on web), platform adapters will resolve
this folder's physical path — the application core must not hardcode it.

Expected layout once populated (per docs/01 §6):

    user_data/
    ├── settings/      # general, appearance, language, platform, storage
    ├── shortcuts/     # user key bindings
    ├── themes/        # user themes / token overrides
    ├── workspaces/    # saved docking layouts
    └── plugin_data/   # per-plugin persistent data (ownership per plugin)
