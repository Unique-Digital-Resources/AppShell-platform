# Cross-Platform Application Architecture
## System Interaction and Lifecycle Specification — Draft v1.0

---

# 1. Purpose

This specification defines the operational behavior of the application architecture.

The previous architecture specification established the system's layers, ownership boundaries, dependencies, and package responsibilities.

This document establishes how those systems interact during actual application execution.

It defines:

1. Application startup and initialization.
2. Application shutdown and recovery.
3. Command discovery and execution.
4. Query and read-model processing.
5. Plugin discovery, loading, activation, and unloading.
6. Data loading, saving, and persistence.
7. Offline operation and cloud synchronization.
8. Authentication and authorization.
9. External API and AI-agent interaction.
10. Error handling, cancellation, and recovery.
11. Runtime state transitions.
12. Cross-platform operational consistency.

The specification describes logical workflows. It does not prescribe a particular programming language, framework, database, communication protocol, or folder structure.

---

# 2. Common Interaction Model

## 2.1 System Participants

The following participants appear throughout the workflows.

| Participant | Responsibility |
|---|---|
| Application Composition | Initializes and connects application systems |
| App Engine | Controls runtime execution and lifecycle |
| Domain Foundation | Provides reusable domain structures |
| Domain Engine | Owns application-specific domain behavior |
| Application Services | Coordinates application-level processes |
| Platform Adapter | Provides platform-specific capabilities |
| Storage Provider | Reads and writes persistent data |
| Plugin Engine | Manages plugin lifecycle and permissions |
| Action Registry | Registers and exposes available operations |
| Context Resolver | Resolves the context of an operation |
| UI Manager | Coordinates graphical interaction |
| Integration Adapter | Communicates with external systems |
| API Adapter | Exposes application functionality externally |
| MCP Adapter | Exposes authorized application capabilities to agents |

These participants represent responsibilities. Several may be implemented inside the same package or process.

## 2.2 Communication Types

All workflows should use a consistent set of interaction types.

| Interaction | Meaning | Expected behavior |
|---|---|---|
| Command | Request to perform an operation | May change state |
| Query | Request for information | Must not change authoritative state |
| Event | Notification of an occurred fact | Published after the relevant occurrence |
| Subscription | Request to receive updates | Remains active until released |
| Capability Request | Request to use an environment-provided capability | Subject to availability and permissions |
| Lifecycle Request | Request to transition a subsystem or runtime | Subject to lifecycle rules |

## 2.3 General Request Flow

```text
External Request
      │
      ▼
Interface Adapter
      │
      ▼
Request Validation
      │
      ▼
Identity / Authorization
      │
      ▼
Application Context Resolution
      │
      ▼
Command or Query Dispatch
      │
      ▼
Domain Engine
      │
      ▼
Result
      │
      ▼
Response / Events
      │
      ▼
Original Consumer
```

Not every request needs authentication, a UI context, or every intermediate step.

The execution pipeline must apply only the checks and processing relevant to that request.

## 2.4 Request Context

Every operation should have an execution context containing the information required to process it.

Conceptually:

```text
Execution Context
├── Request ID
├── Operation ID
├── Origin
├── Identity
├── Permissions
├── Application Profile
├── Session Reference
├── Resource References
├── Cancellation Context
└── Execution Metadata
```

The origin may be:

- UI.
- CLI.
- Public API.
- MCP.
- Plugin.
- Internal application service.

The execution context must be validated by trusted application infrastructure. An external consumer must not be allowed to grant itself permissions by supplying arbitrary context values.

---

# 3. Application Startup Lifecycle

## 3.1 Startup Objective

Startup initializes the application core and the systems required by the selected deployment profile.

The application must not initialize systems that are unnecessary for its current environment.

For example:

- A headless profile does not initialize the graphical frontend.
- A local desktop profile does not require cloud authentication.
- A web profile may require authentication before enabling account-dependent functionality.
- An offline profile must not wait indefinitely for remote services.

## 3.2 Startup Sequence

```text
Application Launch
       │
       ▼
1. Create Runtime
       │
       ▼
2. Initialize App Engine
       │
       ▼
3. Load Application Profile
       │
       ▼
4. Register Generic Contracts
       │
       ▼
5. Initialize Platform Adapter
       │
       ▼
6. Register Available Capabilities
       │
       ▼
7. Initialize Domain Foundation
       │
       ▼
8. Initialize Domain Engine
       │
       ▼
9. Initialize Application Services
       │
       ▼
10. Discover and Load Plugins
       │
       ▼
11. Register Commands and Queries
       │
       ▼
12. Load User Configuration
       │
       ▼
13. Initialize UI (if required)
       │
       ▼
14. Activate Application
       │
       ▼
Application Ready
```

## 3.3 Detailed Startup Stages

### Stage 1 — Runtime Creation

**Owner:** App Engine

Responsibilities:

- Create the runtime instance.
- Establish runtime identity.
- Initialize internal execution infrastructure.
- Prepare lifecycle management.
- Prepare error and diagnostic handling.
- Establish cancellation and shutdown mechanisms.

No application-specific functionality should execute yet.

### Stage 2 — Application Profile Resolution

**Owner:** Application Composition

Determine the current execution profile.

Examples:

- Web.
- Desktop.
- Mobile.
- Headless.
- Embedded.
- Offline.
- Restricted external access.

The profile determines which subsystems and capabilities are required, optional, or unavailable.

### Stage 3 — Generic Contract Registration

**Owner:** App Engine and Application Composition

Register foundational runtime contracts, including:

- Command execution.
- Query execution.
- Event delivery.
- Task execution.
- Plugin management.
- Configuration access.
- Diagnostics.
- Authorization interfaces.

Registration must happen before dependent subsystems initialize.

### Stage 4 — Platform Initialization

**Owner:** Platform Adapter

Initialize the selected environment and discover its available capabilities.

Examples:

- Local storage.
- Filesystem access.
- Browser storage.
- Network access.
- Secure storage.
- Device services.

Each capability must report whether it is available and whether it is currently usable.

An unavailable optional capability must not automatically prevent startup.

### Stage 5 — Domain Initialization

**Owner:** Domain Foundation and Domain Engine

Initialize reusable domain mechanisms, then initialize application-specific domain behavior.

The Domain Engine registers:

- Domain definitions.
- Domain operations.
- Command handlers.
- Query handlers.
- Validation rules.
- Domain event definitions.

The Domain Engine must not require the UI to initialize.

### Stage 6 — Application Services

**Owner:** Application Composition and Application Services

Initialize application-level services and their dependencies.

Examples:

- Asset management.
- Synchronization coordinator.
- Project management.
- Import/export services.

Remote-dependent services may initialize in a disconnected or pending state.

### Stage 7 — Plugin Initialization

**Owner:** Plugin Engine

Discover, validate, resolve, and initialize eligible plugins.

Plugin loading is described in Section 6.

### Stage 8 — Registry Population

**Owner:** App Engine and Application Composition

Register the available commands, queries, actions, and other public capabilities.

Registrations must be validated for identifier conflicts and compatibility.

### Stage 9 — Configuration Loading

**Owner:** Configuration System

Load configuration according to the established precedence:

1. Built-in defaults.
2. Application defaults.
3. Platform defaults.
4. User configuration.
5. Session overrides.

Invalid configuration should be handled without silently replacing unrelated valid settings.

### Stage 10 — UI Initialization

**Owner:** UI Manager

If the selected profile requires a GUI:

- Initialize reusable UI components.
- Register application UI components.
- Load workspace configuration.
- Resolve the active theme.
- Restore eligible UI state.
- Establish input, focus, and selection systems.
- Subscribe to relevant application state updates.

### Stage 11 — Activation

**Owner:** App Engine

The application transitions to its ready state.

At this point:

- Required dependencies are initialized.
- Required registries are populated.
- The selected execution profile is active.
- Required capabilities are available.
- Optional unavailable capabilities are reported.

## 3.4 Startup Failure Policy

Startup failures are classified into three categories.

| Failure Type | Behavior |
|---|---|
| Required subsystem failure | Stop activation and report failure |
| Optional subsystem failure | Continue without that capability |
| Recoverable external failure | Continue in disconnected or degraded mode |

A startup failure must not leave the runtime in a state where it appears ready while required systems remain unusable.

---

# 4. Application Runtime and Shutdown

## 4.1 Runtime States

The application should maintain an explicit lifecycle state.

```text
Created
   │
   ▼
Initializing
   │
   ▼
Ready
   │
   ▼
Running
   │
   ▼
Stopping
   │
   ▼
Stopped
   │
   ▼
Disposed
```

Additional states may include:

- Degraded.
- Suspended.
- Recovering.
- Failed.

These states should be defined according to runtime needs rather than treated as arbitrary status labels.

## 4.2 Running State

While running, the App Engine coordinates:

- Command execution.
- Task scheduling.
- Event delivery.
- Plugin execution.
- Background processes.
- Resource management.
- Runtime diagnostics.

The Domain Engine remains responsible for domain correctness.

The UI Manager remains responsible for graphical interaction.

## 4.3 Suspension and Resume

Platforms such as mobile devices may suspend applications without a normal shutdown.

The runtime should support suspension and resumption.

On suspension:

1. Stop accepting nonessential new work.
2. Preserve or checkpoint recoverable execution state.
3. Flush critical pending persistence operations where possible.
4. Release or pause resources that cannot remain active.
5. Notify participating subsystems.

On resume:

1. Revalidate platform capabilities.
2. Restore eligible runtime state.
3. Reconnect required services.
4. Reconcile external changes where necessary.
5. Resume eligible operations.
6. Notify consumers of updated state.

A suspended application must not assume that its previous network connection or authorization context remains valid.

## 4.4 Shutdown Sequence

```text
Shutdown Request
       │
       ▼
1. Stop Accepting New Work
       │
       ▼
2. Cancel or Finish Active Tasks
       │
       ▼
3. Resolve Pending Commands
       │
       ▼
4. Save Required State
       │
       ▼
5. Stop Application Services
       │
       ▼
6. Unload Plugins
       │
       ▼
7. Release UI Resources
       │
       ▼
8. Stop Platform Services
       │
       ▼
9. Dispose Domain Systems
       │
       ▼
10. Dispose App Engine
       │
       ▼
Stopped
```

## 4.5 Shutdown Requirements

- No new commands should begin after the runtime enters its stopping phase.
- Running tasks must follow their cancellation or completion policies.
- Partially completed operations must not be reported as successfully completed.
- Critical persistence operations must be completed or safely recoverable.
- Plugins must release subscriptions and resources.
- Shutdown must have a bounded waiting policy.
- Failure to complete an optional cleanup operation must not prevent all remaining cleanup.

---

# 5. Command Execution Lifecycle

## 5.1 Objective

Every application operation must follow a consistent execution mechanism, regardless of its origin.

A command may originate from:

- A button.
- A context menu.
- A keyboard shortcut.
- A command palette.
- A CLI request.
- A public API.
- An MCP tool.
- A plugin.
- An internal service.

The invocation method must not determine the meaning of the operation.

## 5.2 Command Execution Flow

```text
Command Invocation
        │
        ▼
1. Receive Request
        │
        ▼
2. Resolve Command Definition
        │
        ▼
3. Validate Parameters
        │
        ▼
4. Build Execution Context
        │
        ▼
5. Check Availability
        │
        ▼
6. Authorize Operation
        │
        ▼
7. Validate Domain Preconditions
        │
        ▼
8. Prepare Execution
        │
        ▼
9. Execute Domain Handler
        │
        ▼
10. Commit or Reject Changes
        │
        ▼
11. Record Execution Result
        │
        ▼
12. Publish Events
        │
        ▼
13. Return Result
```

## 5.3 Detailed Stages

### Stage 1 — Receive Request

**Owner:** Interface Adapter or Internal Caller

Receive the command identifier, parameters, and available request metadata.

The adapter must normalize its input into the application's command contract.

### Stage 2 — Resolve Definition

**Owner:** Command Registry

Find the command definition and verify that it is registered and enabled.

An unknown or unavailable command must be rejected.

### Stage 3 — Parameter Validation

**Owner:** Command Infrastructure and Domain Engine

Validate the request structure and parameter types.

Domain-specific validation remains the responsibility of the Domain Engine.

### Stage 4 — Context Resolution

**Owner:** Context Resolver

Resolve relevant information.

For GUI-originated operations, this may include:

- Active document.
- Selected items.
- Focused panel.
- Current tool.
- Current mode.

For API or MCP requests, the caller must provide explicit resource references where necessary.

A remote consumer must not implicitly inherit a local user's GUI selection.

### Stage 5 — Availability Check

**Owner:** Availability Resolver

Determine whether the operation can be performed in the current context.

Examples:

- An operation requires an active document.
- An operation requires a selected object.
- An operation is unavailable while another exclusive task is running.
- An operation requires an unavailable platform capability.

### Stage 6 — Authorization

**Owner:** Authorization Infrastructure

Verify that the current identity and permission context allow the operation.

Authorization must be checked again at execution time, even if the UI previously displayed the action as available.

### Stage 7 — Domain Preconditions

**Owner:** Domain Engine

Validate application-specific conditions.

Examples:

- The target resource exists.
- The object is editable.
- The requested transformation is valid.
- The operation is permitted in the current domain state.

### Stage 8 — Execution Preparation

**Owner:** App Engine

Prepare the execution environment.

This may include:

- Task registration.
- Cancellation support.
- Execution metadata.
- Transaction coordination.
- Undo/redo preparation.
- Diagnostic context.

### Stage 9 — Domain Execution

**Owner:** Domain Engine

Execute the registered handler.

The App Engine manages execution infrastructure, while the Domain Engine determines what the operation actually does.

### Stage 10 — Commit or Reject

The operation must establish whether its changes are accepted.

For operations that require atomicity, either all intended changes are committed or none are considered committed.

Long-running or externally distributed operations may require explicit intermediate states and compensating actions rather than pretending to be one atomic transaction.

### Stage 11 — Execution Recording

**Owner:** App Engine

Record the execution result according to its policy.

Possible records include:

- Successful execution.
- Failed execution.
- Cancelled execution.
- Partial completion.
- Undo information.
- Timing and diagnostics.

### Stage 12 — Event Publication

Publish events only after the corresponding state changes have reached their defined committed state.

Consumers may then update read models, UI representations, and external subscriptions.

### Stage 13 — Response

Return a structured result.

Conceptually:

```text
Command Result
├── Request ID
├── Command ID
├── Status
├── Result Data
├── Changed Resource References
├── Generated Event References
├── Error Information
└── Execution Metadata
```

The response must distinguish successful completion from acceptance, scheduling, or partial progress.

## 5.4 Command States

Long-running commands should expose explicit states.

```text
Received
   │
   ▼
Validating
   │
   ▼
Authorized
   │
   ▼
Queued
   │
   ▼
Executing
   │
   ├──────────────► Failed
   │
   ├──────────────► Cancelled
   │
   ▼
Committing
   │
   ├──────────────► Failed
   │
   ▼
Completed
```

Not every command needs every state. Short synchronous commands may complete without being externally visible as queued tasks.

## 5.5 Undo and Redo

Undo and redo are execution policies, not universal properties of every command.

A command must declare its behavior.

Possible policies:

- Fully reversible.
- Reversible through a stored inverse operation.
- Reversible through a snapshot.
- Non-reversible.
- Compensatable.
- Not applicable.

An external side effect, such as sending a remote notification, cannot necessarily be undone by restoring local domain state.

The architecture must distinguish domain undo from compensation of external effects.

## 5.6 Cancellation

Cancellation is a request, not an automatic rollback guarantee.

The command handler must define safe cancellation points.

If the operation has already committed an irreversible external effect, cancellation cannot claim that the effect was undone.

---

# 6. Plugin Lifecycle

## 6.1 Plugin States

```text
Discovered
    │
    ▼
Validated
    │
    ▼
Dependencies Resolved
    │
    ▼
Permission Approved
    │
    ▼
Initialized
    │
    ▼
Registered
    │
    ▼
Active
    │
    ▼
Deactivating
    │
    ▼
Unloaded
```

Failure states may include:

- Invalid.
- Incompatible.
- Blocked.
- Failed Initialization.
- Failed Activation.

## 6.2 Plugin Discovery

**Owner:** Plugin Engine

Discover plugins from approved sources.

Potential sources include:

- Application-bundled plugins.
- User-installed plugins.
- Organization-managed plugins.
- Explicitly approved remote plugin repositories.

Discovery does not imply trust, permission, or activation.

## 6.3 Manifest Validation

Validate:

- Plugin identifier.
- Version.
- Manifest format.
- Required application compatibility.
- Required package compatibility.
- Declared extension points.
- Dependencies.
- Requested capabilities.
- Entry points.

Invalid manifests must be rejected before plugin initialization.

## 6.4 Dependency Resolution

Resolve plugin dependencies before activation.

The Plugin Engine must detect:

- Missing dependencies.
- Incompatible versions.
- Dependency cycles.
- Conflicting extension registrations.

A plugin must not activate with unresolved mandatory dependencies.

## 6.5 Permission Approval

Determine whether requested capabilities are permitted.

Examples:

- Access to local files.
- Access to network services.
- Access to remote accounts.
- Registration of application commands.
- Access to specific domain resources.
- Access to external integrations.

Permission grants must be explicit and scoped.

## 6.6 Initialization

Initialize the plugin in a controlled environment.

At this stage, it may:

- Register its internal services.
- Prepare resources.
- Validate its configuration.
- Prepare extension registrations.

It must not expose partially initialized functionality as active.

## 6.7 Registration and Activation

Register the plugin's approved contributions.

Examples:

- Domain definitions.
- Command handlers.
- Application services.
- UI components.
- Menu entries.
- Event subscriptions.
- MCP tool definitions.

Activate the plugin only after its required registrations succeed.

## 6.8 Plugin Failure

If initialization or activation fails:

1. Stop the activation process.
2. Release successfully allocated resources.
3. Remove incomplete registrations.
4. Mark the plugin as failed.
5. Record diagnostics.
6. Keep unrelated plugins and application functionality available where possible.

## 6.9 Plugin Unloading

Unloading must follow a controlled sequence:

1. Mark the plugin as deactivating.
2. Prevent new plugin operations.
3. Cancel or resolve active plugin tasks.
4. Remove its UI contributions.
5. Release event subscriptions.
6. Remove registered commands and services.
7. Release allocated resources.
8. Dispose plugin state.
9. Mark the plugin as unloaded.

If a plugin owns persistent data, unloading it must not automatically delete that data.

---

# 7. Query and Read-Model Lifecycle

## 7.1 Objective

Reading application information must not require executing a state-changing command.

Queries provide a consistent access path for graphical interfaces, APIs, CLI tools, and AI agents.

## 7.2 Query Flow

```text
Query Request
      │
      ▼
Resolve Query Definition
      │
      ▼
Validate Parameters
      │
      ▼
Authorize Access
      │
      ▼
Resolve Resource Scope
      │
      ▼
Execute Query Handler
      │
      ▼
Construct Read Model
      │
      ▼
Return Result
```

## 7.3 Read-Model Responsibilities

A Read Model may:

- Combine related domain information.
- Provide presentation-friendly data.
- Provide summaries.
- Resolve references.
- Expose available capabilities.
- Report execution status.
- Provide pagination and filtering.

A Read Model must not become a separate authority for domain state.

## 7.4 Updates

When relevant domain events occur, subscribed read models may be refreshed or invalidated.

The architecture must define whether each read model is:

- Computed on demand.
- Cached.
- Incrementally updated.
- Materialized and persisted.

The choice depends on performance and consistency requirements.

## 7.5 Consistency

The application must declare the consistency guarantees of its queries.

A query may return:

- A current authoritative view.
- A snapshot-consistent view.
- An eventually consistent projection.

External consumers must be able to distinguish these cases where the difference matters.

---

# 8. Persistence and Saving Lifecycle

## 8.1 Persistence Ownership

The Domain Engine owns the meaning of the data.

The Storage Provider owns the physical storage mechanism.

The App Engine may coordinate generic persistence execution.

The Application Services may coordinate application-specific saving workflows.

These responsibilities must remain distinct.

## 8.2 Save Request Flow

```text
Save Request
     │
     ▼
Resolve Target Resource
     │
     ▼
Check Authorization
     │
     ▼
Validate Domain State
     │
     ▼
Create Consistent Snapshot
     │
     ▼
Prepare Persistence Data
     │
     ▼
Serialize and Version
     │
     ▼
Select Storage Provider
     │
     ▼
Write Data
     │
     ▼
Verify Persistence Result
     │
     ▼
Update Persistence Metadata
     │
     ▼
Publish Save Event
     │
     ▼
Return Save Result
```

## 8.3 Detailed Responsibilities

### Stage 1 — Save Request

A save request identifies:

- The resource to save.
- The target storage location or policy.
- The requested persistence mode.
- Any relevant version or revision information.

### Stage 2 — Authorization

Verify that the caller may save the target resource to the requested destination.

Local write permission does not imply remote write permission.

### Stage 3 — Consistent Snapshot

Create a consistent representation of the domain state.

The snapshot must not contain an arbitrary mixture of data from incompatible points in time.

### Stage 4 — Serialization

Convert the snapshot into a versioned persistence representation.

Serialization must be independent of UI presentation.

### Stage 5 — Storage Resolution

Resolve the appropriate storage provider.

Examples:

- Local file.
- Local database.
- Browser storage.
- Remote storage.

### Stage 6 — Persistence

Write the data using the provider's contract.

The provider must report whether the write was successful and, where supported, provide durable-write confirmation.

### Stage 7 — Metadata Update

Update persistence metadata only when the required write has succeeded.

Examples:

- Saved revision.
- Last successful save.
- Storage reference.
- Persistence status.

### Stage 8 — Event Publication

Publish a save-completed event only after successful persistence.

A failed write must not produce a successful save event.

## 8.4 Save States

```text
Clean
  │
  ▼
Modified
  │
  ▼
Saving
  │
  ├────────────► Save Failed
  │                    │
  │                    ▼
  │                Modified
  │
  ▼
Saved
```

A document may become modified again while a previous snapshot is being saved.

Therefore, successful persistence of one snapshot must not automatically mark newer changes as saved.

The system should track revisions or equivalent change identifiers.

## 8.5 Autosave

Autosave uses the same persistence pipeline as manual save.

The difference is how the request is triggered.

Autosave policies may consider:

- Change frequency.
- Idle periods.
- Resource size.
- Platform limitations.
- Storage availability.
- User configuration.

Autosave must not silently overwrite a newer remote revision without applying the defined concurrency policy.

## 8.6 Recovery

The architecture should support recovery from interrupted persistence operations.

Possible mechanisms include:

- Temporary files.
- Atomic replacement where supported.
- Journals.
- Write-ahead logs.
- Recovery snapshots.
- Versioned records.

The exact mechanism is storage-provider dependent.

---

# 9. Offline Operation and Synchronization Lifecycle

## 9.1 Fundamental Separation

Local persistence and remote synchronization are different operations.

Saving locally means the local storage provider accepted the data.

Synchronization means local and remote states have been reconciled according to a defined policy.

A successful local save does not imply successful synchronization.

## 9.2 Resource States

A locally managed resource may have states such as:

```text
Local Only
    │
    ▼
Pending Upload
    │
    ▼
Synchronizing
    │
    ├──────────────► Conflict
    │
    ├──────────────► Sync Failed
    │
    ▼
Synchronized
```

Other states may include:

- Pending Download.
- Remote Updated.
- Offline Changes.
- Permission Required.
- Remote Unavailable.

## 9.3 Offline Operation Flow

When the network is unavailable:

1. The application detects that remote connectivity is unavailable.
2. The Platform Layer reports the capability state.
3. Application Services switch remote-dependent workflows to offline behavior where supported.
4. Local operations continue if their requirements are satisfied.
5. Local changes are persisted.
6. Synchronizable changes are recorded in the synchronization queue.
7. The application exposes the current synchronization state.
8. Remote-dependent operations are rejected, deferred, or made unavailable according to their policies.

The application must not report remote completion merely because a local operation was queued.

## 9.4 Synchronization Flow

```text
Connectivity Available
        │
        ▼
1. Validate Remote Session
        │
        ▼
2. Resolve Synchronization Scope
        │
        ▼
3. Retrieve Remote Revision
        │
        ▼
4. Compare Local and Remote State
        │
        ▼
5. Identify Pending Changes
        │
        ▼
6. Detect Conflicts
        │
        ├──────────────► Conflict Resolution
        │
        ▼
7. Apply Approved Changes
        │
        ▼
8. Verify Remote Result
        │
        ▼
9. Update Local Synchronization Metadata
        │
        ▼
10. Publish Synchronization Events
```

## 9.5 Synchronization Coordinator

**Owner:** Application Services

The coordinator manages:

- Synchronization scheduling.
- Local change tracking.
- Remote revision retrieval.
- Upload and download orchestration.
- Retry behavior.
- Conflict detection.
- Conflict resolution.
- Synchronization status.
- Recovery from interrupted synchronization.

The coordinator uses storage and network capabilities through their contracts.

## 9.6 Change Tracking

Every synchronizable change must be identifiable.

The synchronization system needs enough information to determine:

- Which resource changed.
- Which revision was changed.
- Which changes are pending.
- Which changes were acknowledged remotely.
- Whether a newer remote version exists.

The architecture must not assume that every storage provider supports the same revision mechanism.

## 9.7 Conflict Detection

A conflict occurs when local and remote changes cannot safely be combined under the resource's consistency rules.

Examples:

- Both sides changed the same property.
- A resource was deleted remotely but edited locally.
- A remote resource was replaced by a newer version.
- Two operations have incompatible ordering requirements.

## 9.8 Conflict Resolution

Possible policies include:

- Automatic merge.
- Domain-specific merge.
- User-assisted resolution.
- Explicit overwrite.
- Duplicate creation.
- Reject and retain local changes.
- Reject and retrieve remote changes.

The resolution policy must be defined by the resource type and application requirements.

A universal last-write-wins policy must not be assumed.

## 9.9 Synchronization Failure

When synchronization fails:

- Preserve locally persisted changes.
- Preserve unresolved synchronization records.
- Report the failure.
- Record retry information.
- Avoid marking the resource synchronized.
- Allow later recovery.

Synchronization retries must be safe against duplicate operations.

Where the remote protocol supports it, use stable operation identifiers or equivalent idempotency mechanisms.

## 9.10 Authentication Expiration

If the remote session expires:

1. Pause operations requiring that session.
2. Preserve local work.
3. Mark the remote capability as requiring authentication.
4. Request authentication when appropriate.
5. Revalidate authorization after authentication.
6. Resume eligible synchronization operations.

---

# 10. Authentication and Authorization Lifecycle

## 10.1 Authentication Flow

```text
Authentication Request
        │
        ▼
Select Identity Provider
        │
        ▼
Initiate Authentication
        │
        ▼
Verify Identity
        │
        ▼
Establish Session
        │
        ▼
Resolve Identity Context
        │
        ▼
Load Applicable Permissions
        │
        ▼
Activate Authorized Capabilities
```

The exact authentication mechanism depends on the platform and identity provider.

## 10.2 Optional Local Authentication

A local application may operate without an authenticated remote account.

In that case:

- Local identity or profile information may be sufficient.
- Local permissions govern local functionality.
- Remote account functionality remains unavailable.
- Cloud operations require an appropriate remote identity.

## 10.3 Permission Evaluation

Authorization should consider:

- Identity.
- Requested action.
- Target resource.
- Resource ownership.
- Granted roles or capabilities.
- Plugin permissions.
- Deployment policy.
- Current session validity.

Permissions must be checked at the actual operation boundary.

## 10.4 Logout

Logout must:

1. Stop new remote operations using the session.
2. Cancel or pause eligible authenticated tasks.
3. Revoke or invalidate session credentials where supported.
4. Release session-scoped resources.
5. Clear sensitive in-memory state.
6. Preserve local data.
7. Reevaluate available capabilities.

Logout must not delete local projects merely because they were previously associated with an account.

---

# 11. External API and AI-Agent Interaction

## 11.1 Integration Principle

External consumers interact with the application through public contracts.

They do not receive direct access to internal implementation state.

The same command and query definitions used by the GUI should be discoverable by external interfaces where their permissions allow.

## 11.2 API Request Flow

```text
External Client
      │
      ▼
API Adapter
      │
      ▼
Request Authentication
      │
      ▼
Authorization
      │
      ▼
Input Validation
      │
      ▼
Command / Query Dispatch
      │
      ▼
Application Core
      │
      ▼
Result Conversion
      │
      ▼
External Response
```

The API Adapter translates transport-specific requests into application contracts.

The application core should not need to understand whether a request originated from HTTP, IPC, or another transport.

## 11.3 MCP Initialization

The MCP Adapter initializes independently of the graphical interface.

Its responsibilities include:

- Establishing the MCP session.
- Exposing approved tools and resources.
- Providing machine-readable descriptions.
- Applying access restrictions.
- Translating MCP requests into application contracts.
- Converting results into MCP-compatible responses.

The MCP Adapter may be hosted locally, remotely, or as part of another integration process.

## 11.4 Agent Discovery Flow

An agent should be able to discover available capabilities.

```text
Agent Connection
       │
       ▼
Establish MCP Session
       │
       ▼
Resolve Access Profile
       │
       ▼
Discover Available Tools
       │
       ▼
Discover Available Resources
       │
       ▼
Read Descriptions and Schemas
       │
       ▼
Select Authorized Capability
```

Only permitted capabilities should be exposed to the agent.

A tool that exists internally does not automatically become available externally.

## 11.5 Agent Command Flow

```text
Agent Tool Request
        │
        ▼
MCP Adapter
        │
        ▼
Validate Tool and Arguments
        │
        ▼
Resolve Agent Identity
        │
        ▼
Authorize Requested Operation
        │
        ▼
Translate to Application Command
        │
        ▼
App Engine
        │
        ▼
Domain Engine
        │
        ▼
Execution Result
        │
        ▼
MCP Result Conversion
        │
        ▼
Agent
```

## 11.6 Agent Query Flow

An agent requesting information uses the query interface.

The application should return structured, appropriately scoped information.

It should not require the agent to inspect internal memory structures, database tables, or private implementation details.

## 11.7 Long-Running Agent Operations

For operations that take significant time:

1. Accept and validate the request.
2. Create an execution task.
3. Return an execution reference when appropriate.
4. Allow authorized status queries.
5. Allow cancellation where supported.
6. Return the final structured result.
7. Publish permitted completion events.

A timeout in the external connection must not automatically imply that the underlying operation was cancelled.

## 11.8 Agent Permissions

Agent access must be scoped independently of the host application's full permissions.

For example:

- Read-only project access.
- Access to selected resources.
- Permission to execute specific commands.
- Permission to use a specific plugin.
- Access to remote website services.

An agent must not inherit unrestricted local filesystem or account access merely because the application has those capabilities.

## 11.9 Agent Result Contract

External command results should distinguish:

- Completed.
- Accepted.
- Queued.
- Running.
- Failed.
- Cancelled.
- Partially completed.
- Requires user intervention.

This prevents an agent from treating an accepted request as a completed operation.

---

# 12. UI Interaction Lifecycle

## 12.1 UI Initialization

The UI Manager initializes after the required application contracts and domain systems are available.

It registers:

- Application panels.
- Workspaces.
- Menus.
- Toolbars.
- Context menus.
- Command palette entries.
- UI subscriptions.

## 12.2 User Interaction Flow

```text
User Interaction
      │
      ▼
Input Manager
      │
      ▼
Focus / Selection / UI Context
      │
      ▼
Context Resolver
      │
      ▼
Action Availability
      │
      ▼
UI Feedback
      │
      ▼
Command Invocation
      │
      ▼
Application Core
      │
      ▼
Domain Changes
      │
      ▼
Events / Read Model Updates
      │
      ▼
UI Refresh
```

## 12.3 UI State Updates

The UI should update from authoritative application results and relevant events.

A UI component must not assume that its requested operation succeeded before receiving confirmation.

For optimistic UI behavior, the interface must define how pending, rejected, and corrected states are represented.

## 12.4 Context Changes

When selection, focus, active document, or application mode changes:

1. UI Manager updates its context.
2. Context Resolver resolves the new context.
3. Availability Resolver reevaluates applicable actions.
4. UI surfaces update their enabled and visible actions.

The Action Registry stores action definitions; it does not need to be rebuilt every time the selection changes.

---

# 13. Event and Subscription Lifecycle

## 13.1 Event Production

Events are produced by the subsystem that owns the fact being reported.

Examples:

- Domain Engine: object created.
- App Engine: task completed.
- Plugin Engine: plugin activated.
- Application Services: synchronization completed.
- Storage workflow: resource saved.

## 13.2 Event Flow

```text
State Change
     │
     ▼
Commit / Confirm Occurrence
     │
     ▼
Create Event
     │
     ▼
Publish Event
     │
     ▼
Event Infrastructure
     │
     ├──────────► UI Subscribers
     │
     ├──────────► Application Services
     │
     ├──────────► Plugin Subscribers
     │
     └──────────► External Subscribers
```

## 13.3 Subscription Management

Subscriptions must have explicit ownership and lifetime.

A subscription should define:

- Subscriber identity.
- Event scope.
- Filtering rules.
- Delivery policy.
- Resource lifetime.
- Unsubscription behavior.

Unloading a plugin or shutting down a subsystem must release its subscriptions.

## 13.4 Event Reliability

The architecture must distinguish between:

- In-memory notifications.
- Durable event records.
- External event delivery.

A normal in-memory event must not be assumed to survive a process crash.

When reliable delivery is required, persistence and acknowledgement policies must be defined separately.

---

# 14. Error Handling and Recovery

## 14.1 Error Categories

Errors should be classified according to their source and recovery requirements.

| Category | Example | Handling |
|---|---|---|
| Validation | Invalid command parameter | Reject request |
| Authorization | Permission denied | Reject and report |
| Domain | Invalid state transition | Reject operation |
| Runtime | Task execution failure | Isolate and report |
| Platform | Filesystem unavailable | Degrade or retry |
| Storage | Write failure | Preserve unsaved state |
| Network | Connection lost | Retry or defer |
| Synchronization | Revision conflict | Resolve conflict |
| Plugin | Initialization failure | Isolate plugin |
| Integration | External API failure | Report remote failure |

## 14.2 Error Propagation

An error should be translated at the appropriate boundary.

For example:

- Domain errors remain meaningful to the application.
- Storage errors are translated into persistence failures.
- HTTP errors are translated into integration failures.
- MCP errors are converted into appropriate external responses.

Error translation must not erase the original diagnostic cause.

## 14.3 Recovery Principles

1. Preserve authoritative data.
2. Do not report success for incomplete operations.
3. Do not silently discard pending changes.
4. Isolate optional subsystem failures.
5. Maintain enough diagnostic information to investigate failures.
6. Provide explicit recovery paths.
7. Avoid retrying non-idempotent operations blindly.

## 14.4 Crash Recovery

When the application restarts after an unexpected termination:

1. Initialize the minimum required runtime.
2. Detect interrupted persistence or execution records.
3. Recover valid local data.
4. Identify incomplete operations.
5. Restore eligible tasks or mark them interrupted.
6. Reconcile synchronization state.
7. Report unresolved recovery issues.
8. Continue normal startup where safe.

The application must not automatically replay every interrupted command. Replay is allowed only when the operation's execution and idempotency policy makes it safe.

---

# 15. Resource and Data Ownership Across Workflows

## 15.1 Resource Identity

Resources must have stable identifiers independent of their current storage location.

Moving a resource between local and remote storage should not automatically change its logical identity.

## 15.2 Resource References

Consumers should reference resources through stable identifiers and approved access contracts.

They should not depend on private physical paths unless the operation explicitly requires filesystem access.

## 15.3 Ownership and Authority

Each resource should define:

- Logical owner.
- Authoritative state source.
- Local persistence location, if any.
- Remote persistence location, if any.
- Access permissions.
- Version information.
- Synchronization policy.
- Migration policy.

## 15.4 Deletion

Deletion must distinguish between:

- Removing a local copy.
- Removing a cached copy.
- Deleting an authoritative local resource.
- Requesting remote deletion.
- Marking a resource for synchronized deletion.

A local deletion must not automatically imply remote deletion unless the resource policy explicitly establishes that behavior.

---

# 16. Cross-Platform Consistency Rules

All supported deployment environments must follow the same application-level contracts.

| Concern | Shared Behavior | Platform-Specific Part |
|---|---|---|
| Commands | Same command meaning | Input mechanism |
| Queries | Same query meaning | Transport |
| Domain State | Same domain rules | Storage implementation |
| Plugins | Same extension contracts | Packaging and isolation |
| Authentication | Same identity concepts | Authentication mechanism |
| Persistence | Same logical resource model | Physical storage |
| Synchronization | Same resource consistency rules | Network and provider implementation |
| UI | Same application behavior | Framework and rendering |
| Headless | Same core operations | No graphical interface |
| MCP | Same authorized operations | Host and transport |

Platform differences must be expressed through explicit capabilities or deployment policies, not hidden conditional behavior throughout the Domain Engine.

---

# 17. Integrated End-to-End Scenarios

The previous sections describe individual workflows. These scenarios show how several workflows cooperate.

## Scenario A — First-Time Desktop Launch

1. Desktop application launches.
2. Application Composition selects the desktop profile.
3. App Engine initializes.
4. Desktop adapter registers filesystem and secure-storage capabilities.
5. Domain Foundation initializes.
6. Domain Engine initializes.
7. Application Services initialize.
8. Plugin Engine discovers installed plugins.
9. Eligible plugins are loaded.
10. Commands and queries are registered.
11. User configuration is loaded.
12. UI Manager initializes.
13. Workspace and theme are restored.
14. Application enters Ready state.

The user can now work locally without signing in.

## Scenario B — Open and Edit a Project

1. UI requests a project through a command or resource-loading service.
2. Authorization is checked.
3. Storage Provider retrieves the project.
4. Persistence data is decoded and version-checked.
5. Domain Engine reconstructs the domain state.
6. Read Models are initialized.
7. UI subscribes to relevant updates.
8. User changes an object.
9. UI invokes a command.
10. App Engine coordinates execution.
11. Domain Engine validates and applies the change.
12. Relevant events are published.
13. UI updates its representation.
14. Project is marked modified.

## Scenario C — Save a Project Offline

1. User invokes Save.
2. Command execution validates the request.
3. Domain Engine provides a consistent snapshot.
4. Storage Provider writes the snapshot locally.
5. Persistence metadata is updated.
6. Save-completed event is published.
7. Synchronization coordinator records a pending remote change if applicable.
8. Application reports the project as locally saved and awaiting synchronization.

The project is saved even though the network is unavailable.

## Scenario D — Reconnect and Synchronize

1. Platform reports network availability.
2. Synchronization coordinator verifies remote session validity.
3. Remote revision is retrieved.
4. Local and remote revisions are compared.
5. Pending local changes are identified.
6. Conflicts are evaluated.
7. Non-conflicting changes are uploaded.
8. Remote results are verified.
9. Local synchronization metadata is updated.
10. Synchronization-completed event is published.

Conflicting changes remain unresolved until their defined resolution policy is applied.

## Scenario E — Agent Edits a Project

1. Agent connects through MCP.
2. MCP Adapter establishes the session.
3. Agent access profile is resolved.
4. Available tools and resources are exposed.
5. Agent queries project information.
6. Query is authorized and executed.
7. Agent selects a permitted command.
8. MCP Adapter validates the tool arguments.
9. Authorization is checked against the requested resource.
10. The command enters the same App Engine execution pipeline as a GUI command.
11. Domain Engine executes the operation.
12. The result is returned to MCP.
13. Relevant events update UI and other subscribers.

The agent does not bypass the application core.

## Scenario F — Plugin Adds a New Operation

1. Plugin Engine discovers the plugin.
2. Manifest and compatibility are validated.
3. Dependencies are resolved.
4. Requested permissions are approved.
5. Plugin initializes.
6. Plugin registers a command handler and action definition.
7. Command Registry validates registration.
8. Action Registry makes the action discoverable.
9. UI Manager adds the action to relevant visual surfaces.
10. The command becomes available through permitted interfaces.

The plugin adds functionality without modifying the App Engine.

## Scenario G — Remote Authentication Expires

1. A remote operation fails because the session is expired.
2. Remote capability is marked as requiring authentication.
3. Remote-dependent operations are paused or rejected.
4. Local operations continue.
5. Local changes remain persisted.
6. User reauthenticates.
7. Identity and permissions are revalidated.
8. Eligible remote operations resume.
9. Synchronization proceeds using the current revision information.

---

# 18. Required System Contracts

Before implementation, the following contracts must be specified sufficiently to allow independent subsystem development.

| Contract | Defines |
|---|---|
| Runtime Contract | Lifecycle, runtime states and initialization |
| Capability Contract | Platform capability discovery and invocation |
| Command Contract | Parameters, execution, results and cancellation |
| Query Contract | Read-only requests and result representation |
| Event Contract | Event identity, payload and delivery |
| Subscription Contract | Registration, lifetime and cleanup |
| Plugin Contract | Manifest, extensions, permissions and lifecycle |
| Storage Contract | Resource access, writes and persistence results |
| Snapshot Contract | Consistent domain state representation |
| Synchronization Contract | Revisions, pending changes and conflicts |
| Identity Contract | Identity and session representation |
| Authorization Contract | Permission evaluation and enforcement |
| UI Integration Contract | Data, context and command interaction |
| API Contract | External application requests and responses |
| MCP Contract | Tool and resource exposure |
| Diagnostics Contract | Errors, logs, tracing and runtime status |

These contracts should be designed before their concrete implementations.

---

# 19. Operational Invariants

The following invariants apply to every workflow.

1. No command may bypass execution authorization.
2. A query must not modify authoritative domain state.
3. No subsystem may claim successful completion before its required operation has succeeded.
4. Local persistence and remote synchronization must report separate statuses.
5. Plugins must not expose partially initialized functionality.
6. Unloading a plugin must release its registered resources and subscriptions.
7. UI state must not become an alternative authority for domain state.
8. External agents must not inherit unrestricted host permissions.
9. A network failure must not automatically invalidate locally persisted work.
10. Remote synchronization must not silently overwrite conflicting changes.
11. Shutdown must prevent new work from entering the runtime.
12. Cancellation must not be represented as rollback unless rollback actually occurred.
13. Events representing committed changes must be published only after the relevant commit.
14. Interrupted operations must not be replayed without a defined safety policy.
15. GUI, headless, API, and MCP operations must use consistent application-level contracts.
16. Platform implementations must not leak their internal APIs into application domain logic.

---

# 20. Implementation Readiness Criteria

The architecture is ready to move toward physical project organization when the following decisions are sufficiently established.

### Runtime

- [ ] Lifecycle states are defined.
- [ ] Initialization order is defined.
- [ ] Shutdown order is defined.
- [ ] Failure and recovery behavior is defined.
- [ ] Suspension and resume behavior is defined.

### Execution

- [ ] Command lifecycle is defined.
- [ ] Query lifecycle is defined.
- [ ] Authorization boundaries are defined.
- [ ] Cancellation behavior is defined.
- [ ] Undo/redo policies are defined.

### Plugins

- [ ] Plugin manifest requirements are defined.
- [ ] Extension points are defined.
- [ ] Permission policies are defined.
- [ ] Dependency resolution is defined.
- [ ] Activation and unloading behavior are defined.

### Persistence and Synchronization

- [ ] Snapshot requirements are defined.
- [ ] Storage contract is defined.
- [ ] Data versioning is defined.
- [ ] Local save behavior is defined.
- [ ] Offline behavior is defined.
- [ ] Synchronization behavior is defined.
- [ ] Conflict policies are defined.

### External Integration

- [ ] Public API boundaries are defined.
- [ ] MCP exposure rules are defined.
- [ ] Agent access profiles are defined.
- [ ] Long-running operation behavior is defined.
- [ ] External error conversion is defined.

### Cross-Platform

- [ ] Deployment profiles are defined.
- [ ] Platform capability contracts are defined.
- [ ] Required and optional capabilities are distinguished.
- [ ] Platform-independent behavior is established.

---

# 21. Final Definition

The application operates as a coordinated system of independently owned subsystems.

Application Composition assembles the required systems for a deployment profile.

App Engine manages runtime execution, lifecycle, tasks, plugins, and generic execution infrastructure.

Domain Foundation provides reusable domain structures.

Domain Engine owns application-specific data and behavior.

Platform Adapters provide environment-specific capabilities.

Application Services coordinate application-level workflows.

UI Manager coordinates graphical interaction.

External interfaces translate requests into the same public application contracts.

The system therefore has one authoritative application core, multiple ways to interact with it, and replaceable platform implementations.

Its operational behavior must remain consistent regardless of whether the application is running in a browser, on a desktop, on a mobile device, headlessly, embedded in another application, or accessed through an AI agent.