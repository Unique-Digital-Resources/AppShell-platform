# Cross-Platform Application Architecture
## Formal Architecture Specification — Draft v1.0

## 1. Architecture Vision

The system is a modular, cross-platform application architecture designed to support applications that can operate independently of the websites, services, or ecosystems associated with them.

An application built on this architecture should be able to operate in multiple environments:

- Web browsers.
- Desktop operating systems.
- Mobile devices.
- Headless environments.
- Embedded environments inside other applications.
- External integrations and AI-agent environments.

The application must support offline operation wherever its functionality permits, while allowing optional connections to remote services, cloud storage, authentication providers, and externally hosted assets.

The architecture separates reusable infrastructure from application-specific functionality, allowing multiple applications to share and independently upgrade their foundational packages.

### Primary architectural goals

1. **Platform independence:** Application behavior must not depend directly on a particular operating system or runtime.
2. **Offline-first operation:** Local functionality must not require a remote server unless the operation explicitly depends on a remote resource.
3. **Modularity:** Each subsystem must have a clearly defined responsibility and communication boundary.
4. **Reusability:** Generic infrastructure must be usable by multiple independent applications.
5. **Extensibility:** Plugins and integrations must extend functionality without requiring modifications to foundational packages.
6. **Headless capability:** Core application functionality must be accessible without a graphical interface.
7. **Integration capability:** External applications, services, and AI agents must interact through stable public contracts.
8. **Independent evolution:** Shared packages must be versioned and upgraded independently of consuming applications.

---

## 2. Architectural Principles

### 2.1 Separation of Responsibilities

Each architectural layer owns a specific category of functionality.

A layer must not implement responsibilities belonging to another layer merely because doing so is convenient.

### 2.2 Dependency Direction

Dependencies must follow a controlled direction.

Higher-level application-specific systems may depend on lower-level reusable systems. Reusable systems must not depend on the applications that consume them.

### 2.3 Contract-Based Communication

Subsystems communicate through explicit interfaces and contracts rather than accessing one another's internal implementation.

### 2.4 Platform Abstraction

Application logic must interact with platform capabilities through abstract contracts.

Platform-specific implementations provide those capabilities without exposing platform-specific details to the domain logic.

### 2.5 Optional Capabilities

Authentication, cloud storage, remote assets, synchronization, and native services are capabilities that can be provided by an environment.

They are not mandatory dependencies of the entire application.

### 2.6 Single Source of Truth

Each piece of information must have a clearly defined owner.

For example:

- Domain data belongs to the Domain Engine.
- Runtime execution state belongs to the App Engine.
- Visual presentation state belongs to the UI system.
- Persistent storage belongs to storage providers.
- Account identity belongs to identity providers.

Other systems may maintain representations or caches, but they must not become competing authorities.

### 2.7 Extensibility Through Contracts

Plugins, platform adapters, and external integrations must extend the application through public contracts.

They must not require unrestricted access to internal implementation details.

---

## 3. Overall Architecture

The architecture is divided into five primary layers.

1. Experience and Integration Layer.
2. Frontend and UI Layer.
3. Application Core Layer.
4. Platform and Infrastructure Layer.
5. External Systems.

### 3.1 Logical Architecture

```text
┌──────────────────────────────────────────────────────────┐
│                EXPERIENCE & INTEGRATION                  │
│                                                          │
│   Web UI   Desktop UI   Mobile UI   Headless Interfaces  │
│                                                          │
│        Public API     CLI     MCP / Agent Interfaces     │
└──────────────────────────┬───────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────┐
│                    FRONTEND & UI                          │
│                                                          │
│             Application UI Manager                       │
│                                                          │
│   Reusable UI Components   UI Services   Themes          │
│                                                          │
│   Workspaces / Layout / Selection / Focus / Input        │
└──────────────────────────┬───────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────┐
│                    APPLICATION CORE                       │
│                                                          │
│                  Application Composition                 │
│                                                          │
│   Application Domain Engine                              │
│                                                          │
│   Reusable Domain Foundation                             │
│                                                          │
│   App Engine                                              │
│                                                          │
│   Plugin Engine / Commands / Queries / Events            │
└──────────────────────────┬───────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────┐
│               PLATFORM & INFRASTRUCTURE                  │
│                                                          │
│   Web Adapter   Desktop Adapter   Mobile Adapter          │
│                                                          │
│   Storage   Identity   Assets   Network   Device APIs    │
└──────────────────────────┬───────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────┐
│                    EXTERNAL SYSTEMS                       │
│                                                          │
│   Website Services   Cloud Storage   Remote Assets       │
│   Authentication     External APIs   Other Applications  │
└──────────────────────────────────────────────────────────┘
```

This diagram represents logical responsibilities, not mandatory physical processes or deployment boundaries.

For example, a desktop application may combine several layers in one executable, while a web application may distribute some responsibilities across a browser and remote services.

---

## 4. Shared Architecture Packages

The architecture establishes three primary reusable packages.

### 4.1 App Engine

**Responsibility:** Provide generic application runtime infrastructure.

The App Engine manages application execution without understanding the meaning or business rules of a particular application.

Its responsibilities include:

- Application lifecycle management.
- Runtime initialization and shutdown.
- Command execution infrastructure.
- Task scheduling and task execution.
- Undo and redo infrastructure.
- Execution history.
- Event and signal infrastructure.
- Plugin lifecycle and management.
- Service registration and resolution.
- Permission and capability enforcement infrastructure.
- Runtime configuration.
- Persistence infrastructure contracts.
- Inter-process communication infrastructure.
- Error handling and panic isolation.
- Runtime diagnostics.
- Resource and execution management.

The App Engine provides mechanisms through which application functionality can be executed, coordinated, observed, and extended.

**It does not own:**

- Application-specific business rules.
- Application-specific data models.
- Domain operations.
- UI rendering.
- Platform-specific implementations.
- Website communication logic.
- AI reasoning or agent behavior.

The App Engine must remain independent of any particular Domain Engine or frontend framework.

### 4.2 Domain Foundation

**Responsibility:** Provide reusable domain-level structures, definitions, and mechanisms.

The Domain Foundation contains reusable concepts that can be shared by different applications.

Its responsibilities may include:

- Common domain types.
- Identifiers and references.
- Definitions and schemas.
- Properties and attributes.
- Relationships and constraints.
- Validation mechanisms.
- Normalization mechanisms.
- Reusable domain operations.
- Serialization contracts.
- Generic document and resource structures.
- Shared domain environments.

Potential reusable environments include:

- Canvas 2D.
- Timeline.
- Layers.
- Node Graph.
- Table.
- Text Editor.
- 3D Viewport.

These environments describe reusable domain concepts and structures, not necessarily their graphical implementations.

**It does not own:**

- Application-specific business logic.
- Application workflows.
- Runtime lifecycle management.
- UI rendering.
- Platform APIs.
- Remote services.
- Plugin execution management.

The Domain Foundation must not become a mandatory intermediary through which every application accesses the App Engine.

### 4.3 Reusable UI Components

**Responsibility:** Provide reusable visual and interactive components.

This package contains framework-specific implementations of reusable UI components.

Examples include:

- Buttons and inputs.
- Menus and context menus.
- Toolbars.
- Panels and tabs.
- Docking components.
- Trees and lists.
- Tables.
- Node graph editors.
- Canvas components.
- Timeline components.
- Layer panels.
- Text editors.
- Color pickers.
- 3D viewport components.

The package may have separate implementations for different frontend frameworks.

Its component contracts should remain consistent where practical, even when their internal implementations differ.

**It does not own:**

- Application-specific workflows.
- Domain business rules.
- Application lifecycle.
- Persistent application data.
- Platform authentication.
- Application-specific workspace composition.

Reusable UI components should receive data and behavior through explicit properties, callbacks, bindings, and integration contracts.

---

## 5. Application-Specific Systems

These systems implement the functionality of an individual application.

### 5.1 Domain Engine

**Responsibility:** Own the actual application domain.

The Domain Engine defines what the application does and what its data means.

Its responsibilities include:

- Application-specific data models.
- Business rules.
- Domain entities.
- Domain relationships.
- Domain operations.
- Application-specific validation.
- Domain state transitions.
- Application workflows.
- Application-specific command definitions and handlers.
- Application-specific query definitions.
- Application-specific domain events.

The Domain Engine uses reusable structures from the Domain Foundation and generic execution infrastructure from the App Engine.

It must not depend on a particular graphical frontend.

### 5.2 UI Manager

**Responsibility:** Coordinate and compose the graphical experience of the application.

The UI Manager connects the application's domain functionality to reusable UI components.

Its responsibilities include:

- Screen and panel composition.
- Workspace definitions.
- Application-specific menus.
- Toolbar composition.
- Context menu composition.
- Command palette integration.
- UI context collection.
- Selection presentation.
- Focus coordination.
- Layout management.
- View-state management.
- Component registration.
- UI-level event handling.

The UI Manager decides how the application is presented.

It does not own domain rules or independently execute domain operations.

### 5.3 Application Services

**Responsibility:** Coordinate application-level processes that do not belong to the generic runtime or domain model.

Examples include:

- Application-level synchronization.
- Remote asset coordination.
- Import and export workflows.
- Account-related application behavior.
- Project management workflows.
- Application update coordination.
- Background application processes.

Application Services may coordinate several lower-level capabilities to fulfill an application-level requirement.

They must not duplicate generic functionality already owned by the App Engine or platform adapters.

### 5.4 Application Composition

**Responsibility:** Assemble all required systems into a functioning application.

Application Composition is the application's composition root.

It connects:

- App Engine.
- Domain Foundation.
- Domain Engine.
- Platform implementations.
- Application Services.
- Plugins.
- Command and query registrations.
- Frontend and UI Manager.
- External integration interfaces.

It also defines which capabilities and implementations are used in each deployment environment.

For example, the same application may be composed with:

- Browser storage and web authentication.
- Desktop filesystem storage and optional account authentication.
- Mobile storage and native device capabilities.
- Headless execution without a graphical interface.

Application Composition configures and connects systems. It must not become another location for application business logic.

---

## 6. Platform and Infrastructure Layer

### 6.1 Purpose

The Platform Layer provides implementations of capabilities required by the application.

It isolates platform-specific functionality from the rest of the architecture.

### 6.2 Platform Capabilities

The architecture should define contracts for the following capability categories:

| Capability | Responsibility |
|---|---|
| Storage | Read and write persistent data |
| Asset Source | Retrieve local or remote assets |
| Identity | Establish and manage user identity |
| Authorization | Determine permitted operations |
| Network | Communicate with remote systems |
| Filesystem | Access native files and directories |
| Device Services | Access platform-specific device capabilities |
| Notifications | Deliver platform notifications |
| Platform Lifecycle | Respond to platform startup, suspension and shutdown |
| Secure Storage | Store sensitive credentials and secrets |

Not every platform must implement every capability.

Capabilities should be discoverable and their availability should be explicit.

### 6.3 Platform Implementations

**Web:**

- Browser storage.
- Browser filesystem capabilities where supported.
- Website-provided authentication.
- Browser networking.
- Website-hosted assets.
- Browser lifecycle and permissions.

**Desktop:**

- Native filesystem.
- Local databases.
- Native secure storage.
- Operating system services.
- Optional cloud authentication and networking.

**Mobile:**

- Application-local storage.
- Native device APIs.
- Mobile permissions.
- Secure credential storage.
- Optional remote services.

### 6.4 Platform Independence Rule

Application-specific domain functionality must not directly call browser, operating system, or mobile APIs.

Instead:

```text
Domain / Application Request
          │
          ▼
Platform Capability Contract
          │
          ▼
Platform Implementation
          │
          ▼
Browser / OS / Device API
```

This permits the application to use different implementations without changing its domain behavior.

---

## 7. External Systems and Integrations

### 7.1 External Ownership

Websites, cloud providers, authentication servers, remote asset repositories, and third-party services are external systems.

They are not part of the application's internal architecture.

The application may communicate with them through integration adapters.

### 7.2 Integration Adapters

An Integration Adapter translates application requests into the protocols and contracts required by an external system.

Its responsibilities include:

- Authentication protocol integration.
- API communication.
- Request and response conversion.
- Remote asset retrieval.
- Error translation.
- Remote service capability mapping.
- Connection management.

### 7.3 Website Integration

An application associated with a website remains independent of that website.

The website may provide:

- Account authentication.
- Cloud storage.
- Remote assets.
- Online project services.
- Subscription features.
- Collaboration services.
- Other account-dependent functionality.

The application owns its integration code, but the website owns its remote services and resources.

The application must remain capable of using locally available functionality when those external services are unavailable.

---

## 8. Command and Action Architecture

### 8.1 Purpose

The command architecture provides a unified way to discover and execute application operations.

An operation should be defined once and made available through different interaction methods.

For example, the same operation may be invoked through:

- Context menus.
- Command palettes.
- Keyboard shortcuts.
- Toolbars.
- Application menus.
- CLI.
- Public APIs.
- MCP tools.
- Other integrations.

### 8.2 Ownership

The architecture separates command definition from command execution infrastructure and visual presentation.

| System | Responsibility |
|---|---|
| Domain Engine | Defines application-specific operations and handlers |
| App Engine | Provides generic command execution infrastructure |
| Action Registry | Stores action metadata and discoverability information |
| Context Resolver | Resolves current application and interaction context |
| Availability Resolver | Determines whether an action is available |
| UI Manager | Connects actions to visual interaction surfaces |
| Reusable UI | Provides generic menus, toolbars and command palette components |
| Integration Layer | Exposes permitted operations to external consumers |

### 8.3 Action Definition

An action definition should describe:

- Stable action identifier.
- Display name and description.
- Parameters.
- Applicable contexts.
- Availability requirements.
- Required permissions.
- Invocation target.
- Result description.
- Undo and redo policy.
- Cancellation behavior.
- Discoverability metadata.

### 8.4 Contextual Availability

Action availability may depend on:

- Active document.
- Selected objects.
- Active item.
- Current workspace.
- Current tool.
- Application mode.
- User permissions.
- Platform capabilities.
- Current execution state.

The Context Resolver provides the relevant context, while the Availability Resolver evaluates whether an action can be invoked.

### 8.5 Shortcut Architecture

Keyboard shortcuts are references to action identifiers, not independent operation implementations.

The shortcut system should support:

- Global shortcuts.
- Contextual shortcuts.
- Focus-sensitive shortcuts.
- User customization.
- Conflict detection.
- Platform-specific key mapping.
- Default shortcut profiles.

---

## 9. Communication Contracts

All major subsystems must communicate through explicit contracts.

The architecture establishes the following communication mechanisms.

### 9.1 Commands

A command represents a request to perform an operation that may change application or domain state.

Examples:

- Create document.
- Delete item.
- Move object.
- Import asset.
- Save project.

Commands must pass through the appropriate execution infrastructure and permission checks.

### 9.2 Queries

A query represents a read-only request for information.

Examples:

- Retrieve document metadata.
- List available objects.
- Get current selection information.
- Retrieve project status.

Queries must not modify authoritative domain state.

### 9.3 Events and Signals

Events represent facts that have already occurred.

Examples:

- Document created.
- Object deleted.
- Project saved.
- Plugin loaded.
- Synchronization completed.

Events allow other systems to react without directly depending on the implementation that produced them.

### 9.4 Subscriptions

Subscriptions allow a consumer to receive updates when relevant information changes.

Examples:

- UI updates when document state changes.
- External clients observe project changes.
- Background services observe synchronization status.

Subscriptions must support controlled lifetime and cleanup.

### 9.5 Read Models

Read Models provide consumer-friendly representations of application data.

They may combine information from several domain sources without changing the authoritative domain state.

Different consumers may require different representations:

- Graphical interface.
- CLI.
- Public API.
- MCP tools.
- External applications.

### 9.6 Snapshots

A Snapshot represents a consistent view of application or domain state at a particular point.

Snapshots may be used for:

- Persistence.
- Recovery.
- Export.
- Embedding.
- External inspection.
- Version comparison.

Snapshots must have explicit serialization and versioning rules.

### 9.7 Communication Rule

A consumer should communicate through the contract appropriate to its intention:

| Intention | Contract |
|---|---|
| Change state | Command |
| Read information | Query |
| Observe completed changes | Event |
| Receive ongoing updates | Subscription |
| Obtain consistent state | Snapshot |
| Present information | Read Model |

---

## 10. State Ownership

The architecture distinguishes several types of state.

| State Category | Owner | Examples |
|---|---|---|
| Domain State | Domain Engine | Document contents, objects, relationships |
| Runtime State | App Engine | Active tasks, execution history, lifecycle |
| UI State | UI Manager | Panels, focus, layout, visual selection |
| Session State | Application Session | Active user, session context, temporary preferences |
| Configuration State | Configuration System | User settings, shortcuts, profiles |
| Persistence State | Storage Provider | Stored records, files and snapshots |
| Synchronization State | Application Services | Pending changes, conflicts, remote versions |

### 10.1 State Separation

UI selection is not automatically domain selection.

The UI Manager may maintain temporary visual selection and translate it into domain references when invoking an operation.

Similarly, a cached Read Model is not the authoritative domain state.

### 10.2 State Persistence

Each state category must define whether it is:

- Temporary.
- Session-persistent.
- User-persistent.
- Domain-persistent.
- Remotely synchronized.

Not every state category must be stored.

---

## 11. Storage, Offline Operation and Synchronization

### 11.1 Storage Abstraction

The application interacts with storage through storage contracts.

Implementations may include:

- Browser databases.
- Native filesystem storage.
- Local databases.
- Remote object storage.
- Cloud document storage.

The application must not assume that every environment provides the same storage capabilities.

### 11.2 Offline-First Operation

The application must distinguish between:

- Operations that can be completed locally.
- Operations that require remote access.
- Operations that can be queued for later synchronization.
- Operations that are unavailable without authentication or network access.

Local operation should not require an account unless the application explicitly defines that requirement for a particular deployment.

### 11.3 Synchronization

Synchronization is an application-level process, not a synonym for storage.

It coordinates local and remote state.

A synchronization system should account for:

- Local change tracking.
- Remote change tracking.
- Version information.
- Pending operations.
- Retry and recovery.
- Conflict detection.
- Conflict resolution.
- Synchronization status.
- Partial failures.

### 11.4 Data Ownership

Every persistent resource should have an identifiable owner and storage authority.

For example:

- Local project: locally owned.
- Cloud project: remotely owned or coordinated.
- Cached remote asset: externally owned, locally cached.

A cache must not be treated as the authoritative source unless explicitly defined.

---

## 12. Identity, Authentication and Authorization

### 12.1 Identity

Identity establishes who a user or service is.

It may be provided by:

- A website account.
- An external identity provider.
- A local application profile.
- A service identity.

### 12.2 Authentication

Authentication verifies an identity.

Authentication requirements are deployment policies, not universal requirements of the App Engine.

For example:

- Web deployment may require login.
- Desktop deployment may allow anonymous local use.
- Mobile deployment may support both local and authenticated sessions.
- Headless execution may use service credentials or local authorization policies.

### 12.3 Authorization

Authorization determines what an identity is permitted to do.

It must be evaluated separately from authentication.

Permissions may apply to:

- Application operations.
- Domain resources.
- Plugins.
- Storage capabilities.
- External integrations.
- Remote services.
- Agent interfaces.

### 12.4 Security Boundaries

Local permissions must not automatically grant remote permissions.

Likewise, an AI agent accessing the application through MCP must not inherit unrestricted filesystem, account, or plugin access.

All externally exposed operations must be subject to explicit authorization and capability restrictions.

---

## 13. Plugin Architecture

### 13.1 Purpose

Plugins provide controlled extension mechanisms for the application.

A plugin may extend one or more application areas without modifying the foundational packages.

### 13.2 Plugin Engine Ownership

The App Engine owns the generic Plugin Engine.

Its responsibilities include:

- Plugin discovery.
- Manifest validation.
- Dependency resolution.
- Plugin registration.
- Lifecycle management.
- Capability registration.
- Permission enforcement.
- Plugin isolation policies.
- Loading and unloading.
- Plugin diagnostics.

### 13.3 Plugin Extension Areas

A plugin may provide:

| Extension Area | Examples |
|---|---|
| Domain | Entities, operations, definitions |
| Application | Commands, services, workflows |
| UI | Panels, menus, tools, visual components |
| Platform | Capability implementations |
| Integration | External API adapters |
| Agent | Tool definitions and agent-facing descriptions |

These areas are optional. A plugin does not need to implement all of them.

### 13.4 Plugin Communication

Plugins must interact with the application through registered contracts.

For example:

```text
Plugin UI
   │
   ▼
Application Command Contract
   │
   ▼
App Engine Execution
   │
   ▼
Domain Engine Handler
```

A plugin UI must not directly mutate internal domain state.

### 13.5 Plugin Permissions

Plugins must follow least-privilege principles.

- Permissions must be explicitly declared.
- Sensitive capabilities require authorization.
- Plugin access must be limited to granted capabilities.
- Newly installed plugins must not receive unrestricted access by default.
- Unloading a plugin must release its registered resources and subscriptions.

---

## 14. Frontend and UI Architecture

### 14.1 UI Manager

The UI Manager owns application-specific visual composition and UI coordination.

It should coordinate reusable UI components and application behavior without becoming the owner of domain data.

### 14.2 UI Infrastructure

The UI architecture should provide the following responsibilities, either as subsystems or internal managers:

| Responsibility | Purpose |
|---|---|
| Workspace Manager | Manages application workspaces |
| Layout Manager | Manages panels, docking and layout |
| Focus Manager | Tracks keyboard and interaction focus |
| Selection Manager | Manages visual selection |
| Input Manager | Processes user interaction |
| View State Manager | Manages zoom, viewport and presentation state |
| Component Registry | Registers and resolves UI components |
| Accessibility Manager | Coordinates accessibility behavior |
| Theme Manager | Applies themes and visual tokens |

### 14.3 Reusable UI Boundaries

Reusable components should be independent of application-specific workflows.

They receive their data and behavior from the UI Manager or other explicit integration contracts.

A reusable node graph component, for example, should not know what a particular application's nodes mean.

### 14.4 Framework Independence

The UI architecture should preserve conceptual component contracts across supported frontend frameworks.

The implementation may differ between frameworks, but component purpose, properties, interaction behavior, and layout expectations should remain consistent where possible.

---

## 15. Themes and User Configuration

### 15.1 Theme System

Themes define the visual appearance of the application.

A theme may contain:

- Theme metadata.
- Design tokens.
- Colors.
- Typography.
- Spacing.
- Borders.
- Elevation.
- Component styling.
- Light and dark modes.
- Additional appearance modes.
- Direction and layout adaptations.

A theme should be independently selectable and replaceable.

### 15.2 User Configuration

User configuration stores personal application preferences.

Examples:

- Selected theme.
- Keyboard shortcuts.
- Workspace layouts.
- User preferences.
- Plugin settings.
- Application profiles.
- UI behavior.

Themes define appearance; user configuration determines which appearance and preferences are active.

### 15.3 Configuration Precedence

A configurable value should follow an explicit precedence policy, such as:

1. Built-in defaults.
2. Application defaults.
3. Platform defaults.
4. User configuration.
5. Temporary session overrides.

Security restrictions and authorization policies must never be overridden by ordinary user configuration.

---

## 16. Headless Operation and Embedding

### 16.1 Headless Runtime

The application core must be capable of operating without initializing a graphical frontend.

A headless application may:

- Load and save domain data.
- Execute commands.
- Process queries.
- Run background tasks.
- Load permitted plugins.
- Access available platform capabilities.
- Import and export resources.
- Expose application functionality through public APIs.

### 16.2 Embedding

The application core should be usable inside another application or software system.

Embedding should rely on stable public contracts rather than private implementation access.

An embedding host may provide:

- Runtime configuration.
- Storage implementations.
- Platform capabilities.
- Authentication context.
- Event consumers.
- Command consumers.
- Application lifecycle control.

### 16.3 GUI and Headless Consistency

GUI and headless environments should use the same underlying domain and application operations.

The difference should be in how functionality is presented and invoked, not in the meaning of the operations.

---

## 17. MCP and AI-Agent Integration

### 17.1 Architectural Position

MCP is an external integration interface.

It is not part of the App Engine, Domain Foundation, or Domain Engine.

An MCP adapter translates agent requests into permitted application operations.

### 17.2 MCP Responsibilities

The adapter may expose:

- Commands as tools.
- Queries as read capabilities.
- Application information as resources.
- Supported workflows as prompts.

### 17.3 Agent Access

Agents should interact through the same public application contracts available to other external consumers.

They must not require direct access to internal domain structures.

### 17.4 Access Profiles

Different access profiles may be provided:

- Local application access.
- Local project access.
- Remote account access.
- Website service access.
- Restricted read-only access.
- Authorized operation access.

Each profile must define its own permissions.

### 17.5 Machine-Readable Contracts

The application should expose machine-readable descriptions of its commands, parameters, queries, permissions, and results.

This allows external tools and AI agents to discover functionality without requiring access to implementation source code.

---

## 18. Application Lifecycle and Composition

### 18.1 Lifecycle Ownership

The App Engine owns generic runtime lifecycle management.

The application composition layer determines which systems participate in that lifecycle.

### 18.2 Application Lifecycle

The lifecycle should follow a controlled sequence:

```text
Create
  │
  ▼
Initialize
  │
  ▼
Register Contracts
  │
  ▼
Resolve Dependencies
  │
  ▼
Load Configuration
  │
  ▼
Initialize Plugins
  │
  ▼
Start Services
  │
  ▼
Start Application
  │
  ▼
Run
  │
  ▼
Stop
  │
  ▼
Dispose
```

Not every application must initialize every subsystem.

For example, headless execution does not need to initialize the UI Manager.

### 18.3 Lifecycle Requirements

Each subsystem must define:

- Initialization requirements.
- Required dependencies.
- Startup behavior.
- Runtime responsibilities.
- Shutdown behavior.
- Resource cleanup.
- Failure handling.

A subsystem must not assume that another subsystem has initialized unless that dependency is explicitly established.

### 18.4 Failure Isolation

A failure in an optional subsystem should not automatically invalidate the entire application.

For example, unavailable cloud synchronization should not prevent a locally usable application from starting.

However, failures in required dependencies must be reported and handled explicitly.

---

## 19. Observability and Diagnostics

The architecture should provide shared mechanisms for monitoring and diagnosing application behavior.

Responsibilities include:

- Structured logging.
- Error reporting.
- Runtime diagnostics.
- Task execution tracing.
- Plugin diagnostics.
- Performance measurements.
- Resource monitoring.
- Lifecycle diagnostics.
- Recovery information.

These mechanisms should work in GUI and headless environments.

Diagnostics must respect privacy and security boundaries and must not expose credentials or sensitive user data.

---

## 20. Internationalization and Accessibility

The architecture should account for localization and accessibility at the appropriate layers.

### Internationalization

- Translatable application text.
- Locale-aware date and number formatting.
- Multiple writing directions.
- RTL and LTR support.
- Locale-dependent presentation.

### Accessibility

- Keyboard navigation.
- Screen-reader support.
- Accessible component semantics.
- Scalable typography.
- High-contrast modes.
- Accessible focus management.

Reusable UI components should provide the underlying accessibility behavior, while the UI Manager ensures application-level composition remains accessible.

---

## 21. Versioning and Data Migration

### 21.1 Shared Package Versioning

The App Engine, Domain Foundation, and Reusable UI Components should be independently versioned.

Applications consume explicit compatible versions.

Updating a shared package does not automatically update every application using it.

Each application must deliberately upgrade, test, and release its dependency changes.

### 21.2 Contract Versioning

The architecture should version externally relevant contracts, including:

- Plugin manifests.
- Command definitions.
- Query schemas.
- Event payloads.
- Serialization formats.
- Public APIs.
- MCP tool schemas.
- Embedding interfaces.

### 21.3 Data Migration

Persisted data must have its own versioning and migration strategy.

A new package version does not guarantee that previously stored documents or application resources remain compatible without migration.

The architecture must support:

- Schema version identification.
- Migration definitions.
- Migration execution.
- Migration failure handling.
- Recovery and backup policies.

---

## 22. Testing Architecture

Testing must verify both individual package correctness and compatibility across architectural boundaries.

### 22.1 Package Tests

- App Engine unit and runtime tests.
- Domain Foundation structure and validation tests.
- Reusable UI component tests.
- Domain Engine behavior tests.

### 22.2 Contract Tests

- App Engine public API contracts.
- Domain Foundation compatibility.
- Platform capability contracts.
- Plugin compatibility.
- Command and query contracts.
- Integration contracts.

### 22.3 Application Tests

- Application composition.
- GUI operation.
- Headless operation.
- Plugin loading.
- Import and export.
- Persistence and recovery.
- Authentication and authorization.

### 22.4 Environment Tests

- Web.
- Desktop.
- Mobile.
- Offline and online transitions.
- Storage failures.
- Synchronization conflicts.
- Missing optional capabilities.

### 22.5 Integration Tests

Verify that the same domain operations behave consistently when invoked through different interfaces, such as GUI, CLI, public API, and MCP.

---

## 23. Dependency Architecture

### 23.1 Primary Dependency Rules

The architecture establishes the following dependency relationships.

```text
                    Application Composition
                       /      |       \
                      /       |        \
                     ▼        ▼         ▼
              Domain Engine  Services  UI Manager
                   │          │          │
                   ▼          ▼          ▼
             Domain Foundation  Platform  Reusable UI
                   \           /
                    \         /
                     ▼       ▼
                       App Engine
```

The diagram is conceptual. The precise dependency direction is defined by the following rules rather than by the visual placement.

### 23.2 Package Dependency Rules

| Package | May Depend On | Must Not Depend On |
|---|---|---|
| App Engine | Generic runtime contracts and minimal foundational utilities | Domain Foundation, Domain Engine, UI, platform-specific APIs |
| Domain Foundation | Generic types and optional App Engine public contracts | Domain Engine, UI, application-specific logic |
| Reusable UI | Framework and UI-level dependencies; reusable presentation contracts | App Engine internals, application-specific Domain Engine |
| Domain Engine | App Engine public APIs, Domain Foundation | UI implementations, concrete platform APIs |
| Platform Adapters | Platform APIs and capability contracts | Application-specific domain behavior |
| Application Services | App Engine, Domain Foundation, Domain Engine, platform capability contracts | UI implementation details |
| UI Manager | Domain Engine public interfaces, App Engine public interfaces, Reusable UI | Platform-specific implementation details |
| Application Composition | All required application packages and implementations | Independent business logic that belongs elsewhere |
| Integrations | Public application contracts, external protocol libraries | Private internal implementation access |
| MCP Adapter | Public APIs, command/query contracts, authorization contracts | Unrestricted direct access to internal state |

### 23.3 Dependency Inversion

Where two systems need to cooperate, the contract should be owned by the appropriate abstraction boundary.

Concrete implementations should depend on contracts rather than forcing foundational packages to depend on application-specific implementations.

### 23.4 No Circular Dependencies

Circular package dependencies are prohibited.

If two packages require shared functionality, that functionality must be moved into an appropriate lower-level contract or reusable package.

---

## 24. Ownership Matrix

This matrix establishes the authoritative owner of each major architectural responsibility.

| Responsibility | Primary Owner |
|---|---|
| Runtime lifecycle | App Engine |
| Generic task execution | App Engine |
| Command execution infrastructure | App Engine |
| Undo/redo infrastructure | App Engine |
| Generic event infrastructure | App Engine |
| Plugin lifecycle | App Engine |
| Reusable domain structures | Domain Foundation |
| Application business rules | Domain Engine |
| Application domain state | Domain Engine |
| Application command definitions | Domain Engine |
| Application queries | Domain Engine |
| Platform capability implementation | Platform Adapters |
| External service communication | Integration Adapters |
| Application-level synchronization | Application Services |
| Application composition | Application Composition |
| Visual component implementation | Reusable UI |
| Application UI composition | UI Manager |
| UI selection and focus | UI Manager |
| Visual themes | Theme System |
| User preferences | Configuration System |
| Agent protocol exposure | MCP Adapter |
| External API exposure | API Adapter |
| Persistent physical storage | Storage Provider |
| Authentication | Identity Provider |
| Authorization enforcement | Shared authorization contracts and their enforcing owners |

The ownership matrix establishes primary responsibility. Other systems may participate through contracts without becoming the owner.

---

## 25. Architectural Package Boundaries

The architecture should be distributed as independently maintained packages.

| Package | Reusable | Application-Specific | Platform-Specific |
|---|---|---|---|
| App Engine | Yes | No | No |
| Domain Foundation | Yes | No | No |
| Reusable UI | Yes | No | Framework-dependent |
| Domain Engine | No | Yes | No |
| UI Manager | No | Yes | Frontend-dependent |
| Platform Adapters | Reusable contracts and implementations | Application configuration | Yes |
| Application Services | Reusable mechanisms where appropriate | Yes | May use adapters |
| Integration Adapters | Reusable protocol mechanisms | Integration configuration | Sometimes |
| MCP Adapter | Reusable adapter infrastructure | Application tool exposure | Deployment-dependent |

### 25.1 Independent Package Evolution

The reusable packages should be maintained independently of individual applications.

An application should consume them through explicit dependencies rather than copying their source into its own codebase.

### 25.2 Shared Development

The packages may be maintained within one repository or across multiple repositories.

The physical repository organization must not dictate architectural ownership or dependency direction.

### 25.3 Compatibility

Shared packages must define compatibility expectations and release policies.

Applications should be able to upgrade one package without being forced to upgrade every other package simultaneously, provided their declared compatibility requirements are satisfied.

---

## 26. Deployment Profiles

The same architecture should support different deployment configurations.

| Profile | UI | Local Storage | Remote Services | Authentication |
|---|---|---|---|---|
| Web | Browser UI | Browser storage | Optional or required by feature | Deployment policy |
| Desktop | Native UI | Filesystem / local database | Optional | Optional or policy-based |
| Mobile | Native UI | Application storage | Optional | Optional or policy-based |
| Headless | None | Configurable | Optional | Policy-based |
| Embedded | Host-provided | Host-provided or application-provided | Optional | Host or application policy |

A deployment profile determines which implementations and capabilities are available.

It does not redefine the underlying domain model or application behavior.

---

## 27. Architectural Invariants

The following rules must remain true regardless of application type or deployment environment.

1. The App Engine must not depend on a particular application.
2. The Domain Foundation must remain reusable and independent of application-specific business logic.
3. The Domain Engine must not require a graphical frontend.
4. The UI Manager must not become the owner of authoritative domain state.
5. Reusable UI components must not contain application-specific business rules.
6. Platform-specific APIs must be isolated behind capability contracts.
7. External websites and services must remain outside the application's internal ownership boundary.
8. Cloud functionality must not become an implicit requirement for local functionality.
9. Commands must have a consistent execution path regardless of their invocation interface.
10. MCP and other external interfaces must use authorized public contracts.
11. Plugins must operate through declared extension contracts and granted capabilities.
12. Persistent data must have explicit ownership and versioning.
13. Shared packages must be independently versioned.
14. Package dependencies must not form circular relationships.
15. Headless and graphical environments must share the same underlying domain behavior.

---

## 28. Open Architectural Decisions

The following decisions should be resolved before implementation details are finalized.

### 28.1 Runtime Architecture

- Whether the App Engine is synchronous, asynchronous, or supports both.
- Whether application tasks share one runtime or use isolated execution contexts.
- Whether plugin isolation uses in-process boundaries, separate processes, or another mechanism.

### 28.2 Domain Architecture

- Whether domain state is primarily event-driven, snapshot-based, or a combination.
- How domain transactions and consistency are defined.
- How shared Domain Foundation environments are extended.

### 28.3 Storage and Synchronization

- Supported local storage backends.
- Cloud storage abstraction.
- Synchronization ownership and protocol.
- Conflict resolution policies.
- Offline operation queue semantics.

### 28.4 UI Architecture

- Workspace and docking contracts.
- UI Manager boundaries.
- Framework-specific component compatibility.
- Shared theme format.
- Component registration and extension mechanisms.

### 28.5 Security

- Permission granularity.
- Plugin sandboxing.
- Credential management.
- Remote agent access policies.
- Local and remote authorization boundaries.

### 28.6 Distribution

- Monorepo versus separate repositories.
- Package naming and release strategy.
- Compatibility policy.
- Application upgrade and migration policy.

These decisions should be documented separately as they become concrete. They should not be silently assumed by the folder structure.

---

## 29. Final Architectural Definition

The proposed architecture is a modular application foundation in which:

- **App Engine** provides generic runtime and execution infrastructure.
- **Domain Foundation** provides reusable domain structures and mechanisms.
- **Domain Engine** defines application-specific meaning, data, rules, and behavior.
- **Platform Layer** provides environment-specific capabilities.
- **Application Services** coordinate application-level processes.
- **Application Composition** assembles the application for a particular deployment.
- **Reusable UI** provides framework-specific visual components.
- **UI Manager** composes and coordinates the application interface.
- **Integration Adapters** connect external systems.
- **API and MCP Adapters** expose controlled application capabilities to external consumers.

The result is one application core that can support multiple interfaces, platforms, and integration methods without duplicating its domain behavior.

The architecture is intentionally independent of any particular application, website, frontend framework, operating system, cloud provider, or AI system.