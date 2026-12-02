# Cross-platform application architecture

The architecture should be treated as a reusable application ecosystem, not simply a website with desktop and mobile versions.

The central idea is:

> Build the application independently of its delivery platform, with reusable foundations underneath, platform capabilities alongside it, and different interfaces or integrations on top of the same application logic.

This gives us four important properties:

1. Platform independence: the same application logic works on web, desktop, mobile, and offline environments.
2. Reusability: App Engine, Domain Foundation, and Reusable UI Components can be shared between future applications.
3. Extensibility: plugins can extend multiple architectural layers without coupling them together.
4. Accessibility: the application can be used through its GUI, headless APIs, other applications, or AI agents.

I'll distinguish the previously established AppShell decisions from the additional architecture needed for this larger system.

## 1. Overall architecture

# Experience & Integration Layer

How users, applications and agents interact with the app

Web UI

Browser

Desktop UI

Local app

Mobile UI

Mobile app

Headless API

No GUI

MCP Server

AI agents

External API

Integrations

## Frontend / UI Layer

Reusable UI Components

Framework-specific reusable components

UI Manager

App-specific UI coordination

UI Services

Themes · Shortcuts · Command surfaces · Layout · State presentation

## Application Core

App-specific Domain Engine

Application behavior, workflows, state and execution

Reusable Domain Foundation

Headless domain models, rules, relations and environments

App Engine

Lifecycle, commands, tasks, plugins, history, services and persistence infrastructure

## Platform Layer

Web

Desktop

Mobile

Storage · Authentication · Assets · Filesystem · Networking · Notifications · Native capabilities

Conceptual architecture. Platform adapters provide capabilities to the core; the core must not depend on a particular platform.

Important: The Platform Layer is not the application core's parent or replacement. It provides implementations of capabilities that the application can request through defined interfaces.

## 2. Core reusable packages

These are the three most important reusable packages. They should be independently maintained and versioned.

1\. App Engine

Reusable across applications

Generic application runtime and infrastructure.

- Lifecycle and application runtime.
- Command and task execution infrastructure.
- Undo/redo, history and transactions.
- Signals and event infrastructure.
- Scheduler and task pool.
- Plugin loading, lifecycle and permissions.
- Persistence and configuration infrastructure.
- IPC and inter-process communication.
- Error handling and panic isolation.
- Service registration and capability access.

2\. Domain Foundation

Reusable across applications

Headless domain models, rules and reusable environments.

- Common domain types and identifiers.
- Properties, definitions and constraints.
- Relations and their effects on related properties.
- Validation and normalization.
- Domain operations and reusable mechanisms.
- Serialization contracts.
- Reusable environments such as Canvas2D, Timeline, Layers, NodeGraph, Table, TextEditor and Viewport3D.
- Domain-specific structural environments such as Docking.

3\. Reusable UI Components

Reusable across applications

Framework-specific implementations of reusable visual components.

- Buttons, inputs, menus and toolbars.
- Panels, tabs and docking interfaces.
- Tables, trees and lists.
- Node graph and canvas components.
- Timeline, layers and editors.
- Color pickers and property editors.
- Viewport and interaction components.
- Reusable component styling and theme integration.

### Important distinction

| Package           | Owns                                 | Does not own                   |
| ----------------- | ------------------------------------ | ------------------------------ |
| App Engine        | Runtime mechanisms                   | Application business logic     |
| Domain Foundation | Reusable domain structures and rules | UI or application workflows    |
| Domain Engine     | Actual app behavior                  | Generic runtime infrastructure |
| Reusable UI       | Visual components                    | Application-specific decisions |
| UI Manager        | Actual app UI coordination           | Domain truth or business rules |

One important principle from our previous AppShell discussions: Domain Foundation environments are headless.

For example, a NodeGraph environment defines nodes, connections, constraints and operations. Its UI component decides how to draw them, select them, drag them and display their handles.

The same applies to Docking: the foundation owns logical layout and operations, while the frontend owns rendering, geometry, hit-testing and drag/drop.

## 3. Application-specific layers

Every new application combines the reusable packages with its own implementations.

## Actual Application

Domain Engine

Application-specific behavior, workflows, execution and state.

Examples: document management, image processing, editing operations, project workflows.

UI Manager

Application-specific UI composition and coordination.

Screens, panels, workspaces, toolbars, menus, command surfaces and component registration.

Platform Integration

Connects the application to actual platform capabilities.

Web, desktop, mobile, storage, authentication, assets and networking.

Application Composition

Assembles and configures all the above packages.

Startup, dependency registration, plugin discovery and application profiles.

I would introduce a distinct Application Composition responsibility rather than placing all assembly code inside Domain Engine or UI Manager.

This is the application-specific composition root: it connects reusable packages and selects the actual implementations.

## 4. Platform layer

This is one of the most important additions to the architecture.

The application must not directly assume that a filesystem, browser storage, native notifications or cloud service exists.

Instead, define platform-independent capability contracts and implement them separately.

## Platform capability model

Application / App Engine

Requests capabilities through common interfaces

Platform Capability Contracts

Storage · Assets · Identity · Network · Notifications · Device

Web

Browser APIs, IndexedDB, website assets, web auth

Desktop

Filesystem, native storage, OS services

Mobile

App storage, permissions, device services

### Main platform subcomponents

| Component          | Responsibility                                    |
| ------------------ | ------------------------------------------------- |
| Storage Adapter    | Local files, browser storage, databases           |
| Asset Provider     | Bundled, website-hosted and downloaded assets     |
| Identity Provider  | Authentication and user identity                  |
| Cloud Provider     | Cloud storage and synchronization                 |
| Network Adapter    | HTTP, connectivity and network state              |
| Device Services    | Notifications, clipboard, camera, etc.            |
| Permission Manager | Platform permissions and capability availability  |
| Platform Lifecycle | Suspension, resume, shutdown and device lifecycle |
| Update Provider    | Application and resource update mechanisms        |

### Your authentication and storage example

The architecture should support this behavior:

## Access modes

Local desktop/mobile

Offline capable

- Anonymous local use
- Local storage
- Bundled assets
- Optional login
- Cloud access after login

Web

Login required

- Website assets
- Browser local storage
- Cloud storage after authentication
- Online services
- Offline cache where supported

Example resource resolution

1. Application requests an asset.
2. Asset Provider checks bundled/local resources.
3. If unavailable, it checks permitted cached resources.
4. If online and authorized, it retrieves the website asset.
5. It may cache the resource for future offline use, according to policy.

I would separate three concepts:

- Identity: who is using the application?
- Authorization: which resources and operations can they access?
- Storage: where is their data physically stored?

Being logged in should not mean that all data must be stored remotely.

Also, offline synchronization needs explicit conflict-resolution policies, versioning and sync status. A local edit should not silently overwrite a newer cloud edit.

## 5. Contextual Commands & Actions Registry

Core architectural component

Yes. This should be a first-class system, not something implemented independently inside menus, toolbars and keyboard handlers.

Your Blender API comparison is particularly relevant.

The system should allow a command to be defined once and exposed through multiple interfaces.

## One command, multiple interfaces

Command / Action Registry

Definitions · Parameters · Context rules · Availability · Execution

Context Menu

Available actions for selection

Command Palette

Searchable commands

Keyboard Shortcuts

Configured key bindings

Toolbars & Menus

Visible action buttons

AI Agents

Discoverable actions

External Integrations

Programmatic invocation

App Engine Command Execution

Validation · Execution · Transactions · History · Events

### Suggested subcomponents

| Component             | Responsibility                                |
| --------------------- | --------------------------------------------- |
| Command Registry      | Registers and identifies commands             |
| Action Definitions    | Defines parameters, descriptions and behavior |
| Context Resolver      | Determines current application context        |
| Availability Resolver | Checks whether commands are enabled           |
| Selection Context     | Provides selected objects/items               |
| Active Context        | Provides active editor, document or workspace |
| Shortcut Registry     | Maps keyboard combinations to command IDs     |
| Shortcut Resolver     | Handles focus, context and conflicts          |
| Command Dispatcher    | Sends commands to App Engine                  |
| Command Discovery     | Makes commands searchable and discoverable    |

### Example command definition

A theoretical command:

Delete Selected Items

Command ID: items.delete

Undoable

Selection required

Context requirements

- At least one selected item.
- Current document is editable.
- User has permission to delete.

  Available through
- Context menu.
- Command palette.
- Keyboard shortcut.
- AI agent command interface.

  Execution
- Validate context.
- Execute deletion operation.
- Record history.
- Publish resulting events.

The key design decision:

The registry defines what can be done. The UI defines how users discover and invoke it. App Engine executes it.

Do not put command business logic inside UI components.

Also, commands should support more than keyboard shortcuts. They need parameters, validation, permissions, execution results, cancellation where applicable, and undo/redo policies.

### Keyboard configuration

Keyboard shortcuts should reference command IDs rather than contain their own execution logic.

Example configuration:

```
shortcuts:
  - command: items.delete
    keys: [Delete]
    context: selection

  - command: document.save
    keys: [Ctrl, S]
    context: document

  - command: view.zoom_in
    keys: [Ctrl, Plus]
    context: viewport
```

The resolver should account for:

- Global versus local shortcuts.
- Active editor and focused component.
- Current selection.
- User overrides.
- Shortcut conflicts and priorities.
- Platform-specific key differences.
- Multiple keyboard layouts.

This also means the command registry can work in headless mode without any keyboard system.

## 6. Themes and UI configuration

These should be separate systems. A theme defines appearance; user configuration defines preferences and behavior.

## Theme architecture

## Light

Panel

Surface and text colors

Accent

## Dark

Panel

Surface and text colors

Accent

Theme Package

- Theme metadata.
- Design tokens.
- Light mode.
- Dark mode.
- Optional additional modes.
- Component-specific styling.
- Directionality: LTR / RTL.

### Theme structure

```
themes/
├── forge/
│   ├── theme.yaml
│   ├── tokens/
│   │   ├── colors.yaml
│   │   ├── typography.yaml
│   │   ├── spacing.yaml
│   │   ├── borders.yaml
│   │   └── elevation.yaml
│   ├── light/
│   │   └── overrides.yaml
│   ├── dark/
│   │   └── overrides.yaml
│   └── assets/
│
├── another-theme/
│
└── theme_registry/
```

A theme should not require recompiling the application. The theme loader should read and validate its definitions at runtime.

This matches our previous configuration preference: editable configuration files, including keyboard shortcuts and themes, without rebuilding the application.

### User configuration

Keep user configuration separate from application defaults and theme definitions.

```
user_config/
├── settings/
│   ├── general.yaml
│   ├── appearance.yaml
│   ├── language.yaml
│   ├── platform.yaml
│   └── storage.yaml
│
├── shortcuts/
│   └── bindings.yaml
│
├── workspaces/
│   └── default.yaml
│
├── plugins/
│   └── enabled.yaml
│
└── profiles/
```

Responsibilities:

| Component               | Responsibility                             |
| ----------------------- | ------------------------------------------ |
| Settings Manager        | Loads and updates preferences              |
| Configuration Resolver  | Merges defaults and user overrides         |
| Shortcut Configuration  | User-defined key bindings                  |
| Theme Configuration     | Selected theme and mode                    |
| Workspace Configuration | Saved UI layouts                           |
| Profile Manager         | Multiple user configurations               |
| Configuration Storage   | Persists settings through platform storage |

Recommended configuration precedence:

1. Built-in defaults.
2. Application defaults.
3. Platform defaults.
4. User configuration.
5. Temporary session overrides.

The resolver should not allow user preferences to override security restrictions or mandatory application policies.

## 7. Plugin architecture

Your plugin idea is correct: a plugin should be able to contribute to multiple layers.

A plugin should not be restricted to being a UI extension.

## Plugin architecture

Plugins Engine — App Engine

Discovery · Loading · Lifecycle · Dependencies · Permissions · Unloading

Plugin Package

UI Extension

Components, panels, menus

Domain Extension

Models, rules, operations

App Extension

Commands, tasks, services

Platform Extension

Storage, devices, APIs

Integration Extension

External services, APIs

Agent Extension

MCP tools and resources

### Plugin internal structure

```
plugins/
└── example_plugin/
    ├── manifest.yaml
    ├── dependencies.yaml
    │
    ├── domain/
    │   ├── definitions/
    │   ├── operations/
    │   └── relations/
    │
    ├── app/
    │   ├── commands/
    │   ├── tasks/
    │   └── services/
    │
    ├── ui/
    │   ├── components/
    │   ├── panels/
    │   └── menus/
    │
    ├── platform/
    │   └── adapters/
    │
    ├── integrations/
    │
    └── agents/
```

Not every plugin needs every directory.

### Plugin rules

- Plugins Engine is owned by App Engine.
- Plugins declare which extension points they use.
- Plugin sections communicate through defined contracts.
- UI plugins register components and command surfaces.
- Domain plugins register definitions, operations and rules.
- App plugins register commands, tasks and services.
- Platform plugins provide capability implementations.
- Plugin permissions are checked before accessing protected capabilities.
- Dependencies and compatibility are validated before activation.

A plugin can extend multiple layers, but should not bypass their ownership boundaries.

For example, a UI plugin should invoke a domain operation through the application's command execution path, not directly modify internal domain state.

## 8. Headless architecture and AI agents

This is a fundamental requirement, not an optional feature.

The application should remain fully functional without initializing its UI.

## Multiple application entry points

Shared Application Runtime

App Engine + Domain Foundation + Domain Engine

GUI Runtime

UI Manager + Reusable UI + Platform

Headless Runtime

Commands + Tasks + APIs

Integration Runtime

External applications and services

Agent Runtime

Agent-facing interfaces and tools

### What headless should mean

A headless application can:

- Initialize without a window or frontend.
- Load and manipulate application data.
- Execute registered commands and operations.
- Run background tasks.
- Access permitted storage and services.
- Save, load and export projects.
- Expose its capabilities through APIs.
- Be embedded into another application.

It must not depend on UI components to execute domain operations.

### MCP as a higher-level integration

Yes. MCP is a very suitable option, but I would make it an independent integration layer.

MCP should not become part of App Engine or Domain Foundation.

## MCP integration architecture

## AI Agent / MCP Client

MCP Server

Tools · Resources · Prompts · Discovery

Agent Integration Adapter

Translates MCP requests into application requests

Command Registry + Application Services

Same execution and permission policies as other interfaces

Domain Engine + App Engine

### What MCP can expose

| MCP capability | Example                                         |
| -------------- | ----------------------------------------------- |
| Tools          | Create document, modify object, export project  |
| Resources      | Project state, available objects, documentation |
| Prompts        | Guided workflows and task templates             |

### Website services and MCP

There are two different things to expose:

A. Local application MCP

An agent connects to a running desktop or headless application and operates on its local project.

B. Website/service MCP

An agent connects to a website-hosted MCP server and accesses authorized cloud services, user assets, account information or remote projects.

These can share command and service contracts, but they have different execution environments and authentication requirements.

For example:

One application, two MCP endpoints

Local MCP

Local files, local project, offline operations and installed plugins.

Website MCP

Cloud projects, account permissions, remote assets and website services.

The two endpoints should use the same application-level command definitions where applicable.

However, MCP is not the entire AI integration strategy. Also expose a stable programmatic API and machine-readable command descriptions so non-MCP agents and other applications can integrate.

Security is essential: remote agents must never automatically inherit local filesystem access, user credentials or unrestricted plugin permissions.

## 9. Proposed complete project structure

This is a conceptual structure, not tied to Rust, JavaScript or any particular language.

I recommend separating reusable packages from actual application implementations and platform targets.

```
Application/
│
├── shared/
│   │
│   ├── app_engine/                 # Reusable runtime
│   │   ├── lifecycle/
│   │   ├── commands/
│   │   ├── tasks/
│   │   ├── events/
│   │   ├── history/
│   │   ├── scheduler/
│   │   ├── plugins/
│   │   ├── services/
│   │   ├── persistence/
│   │   ├── configuration/
│   │   ├── permissions/
│   │   └── ipc/
│   │
│   ├── domain_foundation/          # Reusable headless domain
│   │   ├── core/
│   │   ├── definitions/
│   │   ├── properties/
│   │   ├── relations/
│   │   ├── validation/
│   │   ├── operations/
│   │   ├── serialization/
│   │   └── environments/
│   │       ├── canvas_2d/
│   │       ├── docking/
│   │       ├── layers/
│   │       ├── node_graph/
│   │       ├── table/
│   │       ├── text_editor/
│   │       ├── timeline/
│   │       └── viewport_3d/
│   │
│   └── reusable_ui/
│       ├── design_tokens/
│       ├── components/
│       ├── templates/
│       ├── themes/
│       └── implementations/
│           ├── freya/
│           ├── dioxus/
│           ├── leptos/
│           ├── svelte/
│           ├── vue/
│           ├── solid/
│           └── vanilla/
│
├── application/
│   │
│   ├── composition/
│   │   ├── bootstrap/
│   │   ├── registration/
│   │   └── dependencies/
│   │
│   ├── domain_engine/
│   │   ├── state/
│   │   ├── operations/
│   │   ├── workflows/
│   │   ├── commands/
│   │   ├── queries/
│   │   ├── handlers/
│   │   └── services/
│   │
│   ├── command_system/
│   │   ├── registry/
│   │   ├── definitions/
│   │   ├── context/
│   │   ├── availability/
│   │   ├── dispatcher/
│   │   └── discovery/
│   │
│   ├── frontend/
│   │   ├── ui_manager/
│   │   │   ├── application_shell/
│   │   │   ├── navigation/
│   │   │   ├── workspaces/
│   │   │   ├── panels/
│   │   │   ├── menus/
│   │   │   ├── toolbars/
│   │   │   └── component_registry/
│   │   │
│   │   ├── command_surfaces/
│   │   │   ├── context_menu/
│   │   │   ├── command_palette/
│   │   │   └── shortcut_manager/
│   │   │
│   │   └── ui_services/
│   │       ├── theme_manager/
│   │       ├── layout_manager/
│   │       ├── localization/
│   │       └── ui_state/
│   │
│   ├── platform/
│   │   ├── contracts/
│   │   ├── web/
│   │   │   ├── storage/
│   │   │   ├── assets/
│   │   │   ├── authentication/
│   │   │   └── networking/
│   │   ├── desktop/
│   │   │   ├── filesystem/
│   │   │   ├── assets/
│   │   │   └── native_services/
│   │   └── mobile/
│   │       ├── storage/
│   │       ├── permissions/
│   │       └── device_services/
│   │
│   ├── services/
│   │   ├── authentication/
│   │   ├── cloud_storage/
│   │   ├── synchronization/
│   │   ├── remote_assets/
│   │   └── api_client/
│   │
│   ├── integrations/
│   │   ├── external_apis/
│   │   └── mcp/
│   │       ├── server/
│   │       ├── tools/
│   │       ├── resources/
│   │       └── prompts/
│   │
│   └── plugins/
│       ├── registry/
│       ├── loader/
│       └── installed/
│
├── user_data/
│   ├── settings/
│   ├── shortcuts/
│   ├── themes/
│   ├── workspaces/
│   ├── profiles/
│   └── plugin_data/
│
├── assets/
│   ├── icons/
│   ├── images/
│   ├── fonts/
│   └── defaults/
│
├── website/
│   ├── frontend/
│   ├── backend/
│   ├── authentication/
│   ├── cloud_services/
│   ├── asset_hosting/
│   └── website_mcp/
│
├── targets/
│   ├── web/
│   ├── desktop/
│   ├── mobile/
│   └── headless/
│
├── tests/
├── documentation/
└── deployment/
```

A few structural distinctions:

- `shared/` contains independently reusable packages.
- `application/` contains implementations belonging to this particular application.
- `website/` contains server-side website functionality, not the application core.
- `targets/` contains executable entry points and deployment-specific assembly.
- `user_data/` represents runtime configuration and data locations; actual paths are resolved by the platform.

The tree is intentionally illustrative. Some services may eventually become separate packages, especially if they need independent deployment.

## 10. Dependency and ownership rules

The most important thing is preventing circular dependencies.

## Dependency direction

Targets & Integrations

Web · Desktop · Mobile · Headless · MCP

Application Composition

UI Manager · Domain Engine · Platform Adapters

App Engine + Domain Foundation

Reusable runtime and domain infrastructure

Language / Runtime / OS

Conceptual dependency direction, with platform contracts and dependency injection allowing implementations to be supplied from outside the core.

Some additional rules:

1. Domain Foundation must not depend on Domain Engine.
2. Domain Foundation must not depend on UI.
3. App Engine must not depend on application-specific domains.
4. Reusable UI Components must not depend on a particular application's Domain Engine.
5. UI Manager can depend on application-specific domain interfaces and reusable UI packages.
6. Platform adapters implement platform-independent contracts.
7. MCP adapters invoke application capabilities rather than implementing business logic.
8. Plugins must use declared extension points and permissions.

## 11. The shared-package update strategy

This is particularly important because you want improvements to shared packages to reach older applications.

I would treat this as a shared package ecosystem, not merely copied folders between projects.

## Shared package lifecycle

Shared Source Repository

App Engine · Domain Foundation · Reusable UI

Application A

Consumes shared packages

Application B

Consumes shared packages

Application C

Consumes shared packages

Shared Package Update

New version → compatibility checks → application update → rebuild and release

### Recommended approach

| Mechanism            | Purpose                                            |
| -------------------- | -------------------------------------------------- |
| Independent packages | Each reusable foundation has its own release cycle |
| Semantic versioning  | Communicates breaking and compatible changes       |
| Dependency manifests | Each app declares package versions                 |
| Changelogs           | Documents shared changes                           |
| Migration guides     | Explains required application modifications        |
| Compatibility tests  | Checks existing applications against updates       |
| CI integration       | Detects regressions across dependent projects      |

For example:

```
Shared Ecosystem
├── app_engine       0.4.0
├── domain_foundation 0.3.0
└── reusable_ui      0.2.0

Application A
├── app_engine       0.4.0
├── domain_foundation 0.3.0
└── reusable_ui      0.2.0

Application B
├── app_engine       0.3.0
├── domain_foundation 0.2.0
└── reusable_ui      0.2.0
```

When App Engine reaches `0.5.0`, Application A and B can receive the update through their dependency management and CI process.

Important distinction: Updating a shared package does not magically update already-deployed applications. Those applications must consume the new version, pass compatibility checks, rebuild and release.

For your goal, I recommend:

- Shared source repositories or a shared monorepo for development.
- Independently versioned packages for distribution.
- Explicit dependency versions for application releases.
- Automated update detection and migration testing.
- Stable APIs and deprecation policies.

You can also maintain a reference application that continuously tests all shared packages together.

## 12. Final architectural decisions

Here is how I would classify the main components.

| Component                       | Shared?                  | Headless? | App-specific? |
| ------------------------------- | ------------------------ | --------- | ------------- |
| App Engine                      | Yes                      | Yes       | No            |
| Domain Foundation               | Yes                      | Yes       | No            |
| Domain Engine                   | No                       | Yes       | Yes           |
| Reusable UI Components          | Yes                      | No        | No            |
| UI Manager                      | No                       | No        | Yes           |
| Platform Contracts              | Yes                      | Yes       | No            |
| Platform Adapters               | Reusable implementations | Yes       | Sometimes     |
| Command Registry infrastructure | Yes                      | Yes       | No            |
| Command Definitions             | Reusable infrastructure  | Yes       | Yes           |
| Shortcut Manager                | Reusable                 | No        | Configurable  |
| Theme Engine                    | Reusable                 | No        | Configurable  |
| Themes                          | Shareable                | No        | Configurable  |
| User Configuration              | Reusable infrastructure  | Yes       | User-specific |
| Plugins Engine                  | Yes                      | Yes       | No            |
| Individual Plugins              | Shareable                | Depends   | Depends       |
| MCP Adapter                     | Reusable infrastructure  | Yes       | Configurable  |
| Website Services                | No                       | Yes       | Yes           |

## 13. A few architectural principles I would establish

These are the rules that will keep the system maintainable as it grows.

1\. Separate capability from implementation.

The core requests storage; the platform decides how storage works.

2\. Separate definitions from execution.

Commands, operations and workflows have defined contracts and execution paths.

3\. Separate domain from presentation.

UI renders and interacts with domain information without owning its truth.

4\. Make extension points explicit.

Plugins, agents and integrations use documented interfaces rather than internal access.

5\. Offline-first core.

Cloud services enhance the application; they must not become mandatory dependencies of local application functionality.

6\. Independent package evolution.

Shared foundations evolve independently, with compatibility and migration mechanisms.

7\. Agent-accessible by design.

Commands, state queries, operations and permissions should be machine-readable and accessible without requiring GUI interaction.

## 14. What I consider the most important architectural insight

I would not describe this as simply an AppShell-based application.

I would describe it as a Modular Cross-Platform Application Framework with Shared Domain, Runtime and UI Foundations.

It has three independent dimensions:

## The three dimensions

Reusable Foundations

App Engine, Domain Foundation, UI Components.

Execution Environments

Web, Desktop, Mobile, Headless.

Extensions & Access

Plugins, APIs, MCP, external integrations.

## One application identity

Different platforms, interfaces and integrations, sharing the same application capabilities and domain behavior.
- App Engine remains generic and headless.
- Domain Foundation remains reusable and headless.
- Domain Engine contains actual application behavior.
- UI owns rendering and interaction.
- Docking and other environments remain domain structures rather than UI-owned models.
- Commands and tasks provide executable capabilities independently of the frontend.