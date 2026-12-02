# Contract and State-Model Specification — Draft v1.0

# Cross-Platform Application Architecture

## Contract and State-Model Specification — Draft v1.0

---

# 1. Purpose

This specification resolves four architectural decisions:

1. Command transactions and concurrency.
2. Domain events and persistence.
3. Plugin isolation and execution environments.
4. Data synchronization and conflict resolution.

It establishes the rules, mechanisms, state models, communication contracts, and ownership boundaries required before implementation.

The design aims to support:

- Multiple concurrent application operations.
- Reliable persistence and recovery.
- Local-first and offline operation.
- Multiple application instances and external clients.
- Extensible plugins with controlled permissions.
- Synchronization across devices and remote services.
- Headless, graphical, and AI-agent execution.

The decisions in this document are architectural defaults. Individual applications may introduce specialized policies where their domain requires them.

# 2. Command Transactions and Concurrency

## 2.1 Architectural Decision

The application uses a **transaction-oriented command execution model with resource-level concurrency control**.

The App Engine provides generic transaction coordination and execution infrastructure.

The Domain Engine defines the domain changes, validation rules, and consistency requirements.

The Storage Provider provides the persistence mechanisms required by the transaction.

The architecture must not assume that every command is atomic merely because it passes through the Command Executor.

Atomicity must be established by the actual transaction boundary and the capabilities of the participating providers.

## 2.2 Command Execution Responsibilities

| Component               | Responsibility                           |
| ----------------------- | ---------------------------------------- |
| Command Dispatcher      | Receives and routes commands             |
| Command Executor        | Coordinates command execution            |
| Transaction Coordinator | Manages transaction lifecycle            |
| Concurrency Manager     | Coordinates conflicting operations       |
| Domain Engine           | Defines and applies domain changes       |
| Validation System       | Checks domain constraints                |
| Storage Provider        | Persists committed changes               |
| Event Infrastructure    | Publishes events associated with changes |
| History Manager         | Maintains undo/redo information          |

The Command Executor coordinates these components but does not define application-specific transaction semantics.

## 2.3 Transaction Lifecycle

Every state-changing command follows a controlled lifecycle.

```
Command Received
      │
      ▼
Validate Request
      │
      ▼
Resolve Target Resources
      │
      ▼
Check Authorization
      │
      ▼
Check Concurrency
      │
      ▼
Begin Transaction
      │
      ▼
Validate Domain Preconditions
      │
      ▼
Prepare Domain Changes
      │
      ▼
Validate Resulting State
      │
      ▼
Persist Changes
      │
      ▼
Commit Transaction
      │
      ▼
Publish Committed Events
      │
      ▼
Return Result
```

A failure before commit must not leave partially committed changes within the transaction's declared atomicity boundary.

## 2.4 Transaction Boundaries

A transaction defines the set of changes that must succeed or fail together.

The architecture supports three transaction scopes.

### A. Single-Resource Transaction

Changes one logical resource.

Examples:

- Editing a document.
- Updating an object.
- Modifying a project setting.

This is the default transaction scope.

### B. Multi-Resource Transaction

Changes multiple resources that must remain mutually consistent.

Examples:

- Moving an item between containers.
- Creating a resource and updating its parent.
- Updating related domain records.

The transaction coordinator must establish a consistent execution boundary across all participating resources.

### C. Long-Running Operation

An operation that cannot reasonably remain inside one short transaction.

Examples:

- Large imports.
- Export pipelines.
- Complex asset processing.
- Remote synchronization.

These operations use multiple smaller transactions and explicit execution states.

They must not hold database or resource locks throughout an entire long-running process.

## 2.5 Concurrency Model

The recommended concurrency model combines:

1. Optimistic concurrency by default.
2. Short-lived resource locks when necessary.
3. Explicit transaction boundaries.
4. Domain-level conflict validation.

### Optimistic Concurrency

Each mutable resource has a revision or version.

A command declares the revision against which it was prepared when its correctness depends on a particular resource state.

Conceptually:

```
Resource
├── Resource ID
├── Current Revision
└── Current Domain State
```

A command carries:

```
Command
├── Command ID
├── Target Resource
├── Expected Revision
└── Requested Changes
```

When executing the command:

- If the expected revision matches, execution may proceed.
- If the revision has changed, the command must revalidate or reject.
- The system must not silently apply changes against an incompatible state.

For operations that do not require a caller-supplied revision, the Domain Engine must still validate against the current authoritative state.

### Resource Locks

Resource locks are used when an operation requires temporary exclusive access.

Examples:

- A complex structural transformation.
- A critical multi-step mutation.
- A resource migration.
- A domain operation that cannot safely be retried after a revision conflict.

Locks should be:

- Scoped to the necessary resources.
- Held for the shortest practical duration.
- Released after transaction completion or failure.
- Protected against deadlock.
- Recoverable after process failure.

### Multi-Resource Lock Ordering

When multiple resources must be locked:

1. Resolve all required resource identifiers.
2. Sort them according to a stable ordering.
3. Acquire locks in that order.
4. Execute the transaction.
5. Release locks.

This reduces deadlock risk.

## 2.6 Transaction Isolation

The architecture should support the following consistency expectations:

| Operation                               | Required Guarantee                                        |
| --------------------------------------- | --------------------------------------------------------- |
| Read one authoritative resource         | Consistent resource revision                              |
| Modify one resource                     | Atomic committed change                                   |
| Modify multiple related resources       | Atomicity where supported by the transaction provider     |
| Execute a query over multiple resources | Explicit snapshot or consistency policy                   |
| Perform remote operations               | Explicit distributed workflow; no assumed local atomicity |

Serializable isolation should not be imposed on every operation.

The default should be the weakest isolation level that preserves the relevant domain invariants, with stronger isolation available when required.

A provider must declare its transaction capabilities. The application must not assume that filesystem writes, browser storage, and remote databases all offer equivalent guarantees.

## 2.7 Transaction Result States

```
Pending
   │
   ▼
Validating
   │
   ▼
Preparing
   │
   ▼
Executing
   │
   ▼
Committing
   │
   ├────────────► Rejected
   │
   ├────────────► Rolled Back
   │
   ├────────────► Failed
   │
   ▼
Committed
```

A committed transaction is not equivalent to a successfully synchronized transaction.

The transaction result should identify:

- Transaction ID.
- Command ID.
- Affected resources.
- Previous revisions.
- New revisions.
- Commit status.
- Event references.
- Undo information, if applicable.
- Failure details, if applicable.

## 2.8 Retry and Idempotency

Commands must declare their retry behavior.

Possible policies:

- Safe to retry.
- Safe to retry with an idempotency key.
- Requires revalidation.
- Not automatically retryable.
- Requires compensation.

A command identifier and request identifier should allow the runtime to recognize duplicate submissions within the applicable execution scope.

For example, if an external client times out after a command commits, resubmitting the same request must not accidentally create the same resource twice.

For operations with external side effects, the application must define how it prevents or detects duplicate execution.

## 2.9 Undo and Redo Relationship

Undo/redo operates on committed transactions.

The History Manager records the information needed to reverse or reapply an operation according to its declared policy.

An undo operation is itself a new state-changing command and must pass through normal authorization, validation, and concurrency checks.

Undo must not silently restore an old snapshot over newer unrelated changes.

For operations involving remote side effects, compensation may be required instead of conventional undo.

## 2.10 Concurrency Ownership

The App Engine owns generic transaction coordination and concurrency mechanisms.

The Domain Engine owns domain-specific invariants and conflict validation.

The Storage Provider owns physical transaction guarantees.

The architecture therefore separates:

- Execution coordination.
- Domain correctness.
- Persistence atomicity.

---

# 3. Domain Events and Persistence

## 3.1 Architectural Decision

The architecture uses a **state-based persistence model with durable change records and two categories of events**:

1. Transient runtime events.
2. Durable domain change records and integration events.

Full event sourcing is not mandatory and is not the default.

This approach provides event-driven communication, history, synchronization, and recovery without requiring every domain read to reconstruct its state from an event stream.

## 3.2 Distinguishing the Concepts

These concepts must not be treated as interchangeable.

| Concept           | Meaning                                                | Persistence                             |
| ----------------- | ------------------------------------------------------ | --------------------------------------- |
| Domain State      | Authoritative current application data                 | Yes, according to resource policy       |
| Domain Event      | A fact that occurred in the domain                     | Policy-dependent                        |
| Runtime Event     | A notification between active subsystems               | Normally transient                      |
| Change Record     | A durable record of a committed modification           | Yes, when required                      |
| Integration Event | A durable notification intended for external consumers | Yes, when reliable delivery is required |
| Snapshot          | A consistent representation of state at a revision     | Yes, according to persistence policy    |
| Execution History | A record of commands and their outcomes                | Policy-dependent                        |

## 3.3 Runtime Events

Runtime events communicate occurrences between active subsystems.

Examples:

- UI needs refresh.
- Task completed.
- Plugin activated.
- Resource loaded.
- View state changed.

Characteristics:

- Normally in-memory.
- May be delivered asynchronously.
- Do not automatically survive a process restart.
- Must have controlled subscription lifetimes.
- Must not be treated as the sole source of recoverable domain state.

## 3.4 Domain Events

Domain events represent facts that have occurred in the application domain.

Examples:

- DocumentCreated.
- ObjectAdded.
- ObjectTransformed.
- LayerRemoved.
- ProjectRenamed.

A domain event should describe an occurrence rather than an unverified request.

For example:

- `TransformObject` is a command.
- `ObjectTransformed` is an event.

The Domain Engine defines domain event types and their meaning.

## 3.5 Durable Change Records

A committed domain mutation may produce a durable change record.

Conceptually:

```
Change Record
├── Change ID
├── Transaction ID
├── Resource ID
├── Previous Revision
├── New Revision
├── Change Type
├── Change Data
├── Origin
├── Timestamp
└── Schema Version
```

Change records support:

- Recovery.
- Synchronization.
- Revision tracking.
- Conflict detection.
- Audit history where required.
- External event delivery.

Not every transient runtime event needs a durable record.

## 3.6 Persistence Strategy

The default persistence strategy is:

```
Domain State
     │
     ▼
Command Transaction
     │
     ▼
Committed Resource State
     │
     ├──────────────► Durable Change Record
     │
     ├──────────────► Domain Event
     │
     └──────────────► Runtime Notifications
```

The state and required durable change records must be committed consistently.

Where the storage provider supports transactions, both should be committed within the same transaction.

Where a provider cannot guarantee this, the implementation must provide a recoverable mechanism, such as a journal or equivalent commit protocol.

## 3.7 Transactional Outbox

For operations that require reliable event delivery to external systems, use a transactional outbox pattern where supported.

The outbox record is written as part of the same durable commit as the corresponding domain change.

```
Command
   │
   ▼
Transaction
   │
   ├── Update Domain State
   │
   ├── Write Change Record
   │
   └── Write Outbox Record
           │
           ▼
        Commit
           │
           ▼
    Outbox Dispatcher
           │
           ▼
    External Consumer
           │
           ▼
    Delivery Acknowledgement
           │
           ▼
    Mark Delivered
```

This prevents the common failure where the domain state commits successfully but the process crashes before publishing the corresponding external event.

Delivery may occur more than once.

Therefore, external consumers must support deduplication using stable event identifiers or equivalent mechanisms.

## 3.8 Event Delivery Guarantees

The architecture distinguishes delivery guarantees:

| Event Type                    | Recommended Guarantee                                      |
| ----------------------------- | ---------------------------------------------------------- |
| UI refresh notification       | Best effort                                                |
| Internal runtime notification | Defined by runtime event policy                            |
| Durable domain change record  | Persisted according to resource policy                     |
| External integration event    | At-least-once delivery where reliable delivery is required |
| Synchronization change record | Retained until acknowledged or otherwise resolved          |

Exactly-once delivery across independent systems must not be assumed.

The practical design is durable delivery with idempotent processing and deduplication.

## 3.9 Event Sourcing

Event sourcing may be introduced for a particular application or domain when its requirements justify it.

It is not mandatory for every resource.

Potential reasons include:

- Complete historical reconstruction.
- Complex temporal queries.
- Audit requirements.
- Naturally event-oriented domain behavior.
- High-value revision history.

When event sourcing is used:

- The event stream becomes authoritative for that aggregate.
- Snapshots may accelerate reconstruction.
- Event schemas require versioning.
- Event migrations and replay compatibility become critical.

The architecture must not mix state-based and event-sourced ownership ambiguously for the same authoritative resource.

## 3.10 Snapshot Strategy

Snapshots represent authoritative state at a known revision.

A snapshot should contain:

- Resource identifier.
- Revision.
- Schema version.
- Snapshot data.
- Creation metadata.
- Relevant integrity information.

Snapshots support:

- Initial loading.
- Recovery.
- Synchronization bootstrap.
- Historical revision access.
- Event-stream compaction where applicable.

A snapshot must not be confused with a backup. Backups have separate retention and recovery requirements.

## 3.11 Persistence and Event Ownership

| Responsibility                           | Owner                                         |
| ---------------------------------------- | --------------------------------------------- |
| Domain event definitions                 | Domain Engine                                 |
| Domain state                             | Domain Engine                                 |
| Generic event delivery                   | App Engine                                    |
| Transaction coordination                 | App Engine                                    |
| Durable change representation            | Domain persistence contract                   |
| Physical persistence                     | Storage Provider                              |
| Outbox dispatch                          | App Engine or Application Services            |
| External event translation               | Integration Adapter                           |
| Event replay for event-sourced resources | Domain-specific event-sourcing implementation |

---

# 4. Plugin Isolation and Execution Environments

## 4.1 Architectural Decision

The architecture adopts a **hybrid plugin execution model**.

Plugins may execute:

1. In-process.
2. In isolated execution environments.
3. In separate processes.

The execution model is selected according to trust, permissions, resource requirements, and extension capabilities.

The Plugin Engine provides a common lifecycle and extension contract regardless of the execution environment.

## 4.2 Execution Models

### A. In-Process Plugins

Plugins execute within the application's process.

Appropriate for:

- Built-in extensions.
- First-party plugins.
- Trusted plugins.
- Low-overhead integrations.
- Extensions requiring direct access to supported runtime interfaces.

Advantages:

- Low communication overhead.
- Easy integration with application runtime.
- Efficient data exchange.
- Straightforward access to registered contracts.

Limitations:

- Shared process failure risk.
- Potential memory and resource interference.
- A plugin may affect application stability.
- Ordinary language-level interfaces are not a security sandbox.

In-process plugins must be trusted.

A permission declaration alone does not make arbitrary in-process native code safe.

### B. Isolated Execution Plugins

Plugins execute in a restricted execution environment.

Potential technologies include:

- WebAssembly runtimes.
- Sandboxed virtual machines.
- Restricted scripting environments.

Appropriate for:

- Third-party extensions.
- User-installed extensions.
- Plugins requiring controlled resource access.
- Plugins that need portable execution.

The environment should restrict access to:

- Filesystem.
- Network.
- System resources.
- Application capabilities.
- Sensitive application data.

Access must be provided through explicitly granted host interfaces.

### C. Out-of-Process Plugins

Plugins execute in separate processes and communicate through IPC or another defined transport.

Appropriate for:

- Untrusted or higher-risk plugins.
- Resource-intensive processing.
- Plugins with native dependencies.
- Plugins that need independent restart or crash isolation.
- External integration processes.

Advantages:

- Stronger process-level fault isolation.
- Independent resource limits.
- Independent lifecycle.
- More controlled communication boundaries.

Limitations:

- Communication overhead.
- Serialization requirements.
- More complex lifecycle coordination.
- More complicated debugging and deployment.

## 4.3 Execution Selection Policy

| Plugin Type                                 | Recommended Execution            |
| ------------------------------------------- | -------------------------------- |
| Core application plugin                     | In-process                       |
| Trusted first-party extension               | In-process or isolated           |
| Trusted performance-sensitive extension     | In-process                       |
| Third-party portable extension              | Isolated                         |
| Untrusted user-installed extension          | Isolated or out-of-process       |
| Native external integration                 | Out-of-process                   |
| Heavy background processor                  | Out-of-process where appropriate |
| Plugin requiring independent crash recovery | Out-of-process                   |

A plugin requiring unrestricted in-process execution must be treated as trusted code.

## 4.4 Plugin Host Architecture

```
                   Plugin Engine
                        │
                        ▼
                Plugin Registry
                        │
                        ▼
                Execution Resolver
                        │
            ┌───────────┼───────────┐
            │           │           │
            ▼           ▼           ▼
        In-Process   Isolated    Out-of-Process
         Host         Host          Host
            │           │           │
            └───────────┼───────────┘
                        │
                        ▼
                 Plugin Contract
                        │
                        ▼
                Application APIs
```

The Plugin Engine owns:

- Discovery.
- Manifest validation.
- Dependency resolution.
- Permission requests.
- Execution model selection.
- Lifecycle.
- Extension registration.
- Health monitoring.
- Unloading.

Execution hosts own the mechanics of running plugins in their respective environments.

## 4.5 Plugin Communication Contract

Plugins must communicate through a stable host contract.

The contract should define:

- Plugin identity.
- Plugin version.
- Host compatibility.
- Initialization request.
- Activation request.
- Deactivation request.
- Command registration.
- Query registration.
- Event subscription.
- Capability access.
- Resource references.
- Error reporting.
- Health status.

Out-of-process and isolated plugins must use serializable messages.

In-process plugins may use more efficient internal interfaces, but their externally observable behavior must remain compatible with the same logical contract.

## 4.6 Capability-Based Permissions

Plugins request capabilities rather than unrestricted access.

Examples:

- Read project resources.
- Modify selected resource types.
- Access a designated directory.
- Access network endpoints.
- Register application commands.
- Subscribe to selected events.
- Use a specific platform capability.

The host grants only approved capabilities.

A plugin must not be able to expand its permissions by changing its own manifest at runtime.

## 4.7 Plugin Failure Isolation

### In-Process Failure

The host can isolate ordinary reported plugin errors, but it cannot guarantee recovery from arbitrary memory corruption, undefined behavior, or process-level failure.

Therefore:

- In-process native plugins must be trusted.
- Plugin operations must be monitored.
- Critical host state must not depend on plugin-owned memory.
- Plugins should not be allowed to compromise core lifecycle guarantees.

### Isolated Execution Failure

If an isolated plugin fails:

1. Stop the affected execution.
2. Revoke or release its temporary resources.
3. Record diagnostics.
4. Mark the plugin failed.
5. Keep the host active where possible.

### Out-of-Process Failure

If the plugin process exits unexpectedly:

1. Detect process termination.
2. Mark the plugin unavailable.
3. Reject new plugin requests.
4. Resolve outstanding calls as failed or interrupted.
5. Release host-side resources.
6. Preserve application-owned data.
7. Offer controlled restart where permitted.

## 4.8 Plugin Lifecycle

```
Discover
   │
   ▼
Validate
   │
   ▼
Resolve Dependencies
   │
   ▼
Approve Permissions
   │
   ▼
Select Execution Model
   │
   ▼
Create Execution Host
   │
   ▼
Initialize Plugin
   │
   ▼
Register Extensions
   │
   ▼
Activate Plugin
   │
   ▼
Monitor Health
   │
   ▼
Deactivate
   │
   ▼
Release Resources
   │
   ▼
Unload
```

## 4.9 Plugin Data Ownership

Plugin code and plugin data have different ownership.

Unloading a plugin must not automatically remove its persistent data.

Plugin-owned data should have:

- Stable ownership identifiers.
- Schema versions.
- Migration policies.
- Backup and recovery policies.
- Explicit uninstall behavior.

If a plugin is removed permanently, the application should preserve, export, or delete its data according to an explicit policy.

---

# 5. Synchronization Model

## 5.1 Architectural Decision

The architecture adopts a **hybrid synchronization model combining resource-level synchronization, operation/change records, and snapshots**.

These mechanisms serve different purposes.

| Mechanism                 | Purpose                                                        |
| ------------------------- | -------------------------------------------------------------- |
| Resource                  | Defines the synchronization ownership and consistency boundary |
| Operation / Change Record | Represents individual committed changes                        |
| Snapshot                  | Provides a consistent baseline or recovery point               |
| Asset Transfer            | Transfers large binary or external resources                   |

The default synchronization unit is a logical resource, not an entire application database or an arbitrary sequence of UI operations.

## 5.2 Why a Hybrid Model?

Synchronizing only complete documents can cause unnecessary data transfer and make concurrent editing difficult.

Synchronizing only individual operations can create excessive complexity and make recovery or compatibility difficult.

Synchronizing only low-level database records exposes implementation details and does not preserve domain meaning.

The hybrid model combines the advantages of each approach.

## 5.3 Resource Model

A resource is an independently identifiable unit of application data.

Examples:

- Project.
- Document.
- Scene.
- Board.
- Node Graph.
- Asset.
- Workspace.
- Collection.

A resource should define:

```
Resource
├── Resource ID
├── Resource Type
├── Owner
├── Parent Reference
├── Current Revision
├── Schema Version
├── Persistence Policy
├── Synchronization Policy
├── Access Policy
└── Resource State
```

A resource may contain nested entities and internal relationships.

Not every entity must become an independently synchronized resource.

The Domain Engine defines which parts of the domain require independent identity and synchronization.

## 5.4 Resource Consistency Boundaries

The resource boundary determines where revisions and conflicts are evaluated.

For example:

```
Project
├── Document A
│   ├── Object 1
│   └── Object 2
├── Document B
│   └── Object 3
└── Asset Collection
    ├── Asset 1
    └── Asset 2
```

Possible policies:

- The entire project is one resource.
- Each document is a resource.
- Documents and assets are independent resources linked to a project.
- A mixture of resource sizes is used.

The correct choice depends on the application's domain and collaboration requirements.

The architecture should not force every application into one resource granularity.

## 5.5 Operation and Change Records

Every synchronizable committed change should produce an identifiable change record.

Conceptually:

```
Synchronization Change
├── Change ID
├── Resource ID
├── Base Revision
├── Result Revision
├── Operation Type
├── Change Payload
├── Origin Device
├── Origin Session
├── Schema Version
├── Timestamp
└── Dependencies
```

The change record should represent a meaningful committed change.

It should not necessarily reproduce the exact UI interaction or low-level implementation steps.

For example, a user may drag an object through many intermediate positions, but the domain may commit one meaningful transformation operation.

## 5.6 Snapshots

A snapshot provides a consistent baseline of a resource at a known revision.

Snapshots are used for:

- Initial download.
- Full resource restoration.
- New-device synchronization.
- Recovery after missing change history.
- Change-log compaction.
- Version migration.

The synchronization system may transfer a snapshot followed by changes newer than the snapshot revision.

## 5.7 Asset Synchronization

Large binary assets should have a separate transfer mechanism.

Examples:

- Images.
- Audio.
- Video.
- 3D models.
- Documents.
- Other external files.

The resource metadata should reference assets through stable identifiers and integrity information.

Asset transfer should support:

- Size metadata.
- Content hashes or equivalent integrity verification.
- Partial transfer where supported.
- Retry.
- Deduplication where appropriate.
- Explicit ownership.
- Cache management.

An asset reference must not be considered synchronized merely because its metadata was synchronized.

## 5.8 Synchronization Flow

```
Local Resource Change
        │
        ▼
Command Transaction
        │
        ▼
Commit Local State
        │
        ▼
Create Change Record
        │
        ▼
Add to Sync Queue
        │
        ▼
Wait for Connectivity
        │
        ▼
Validate Remote Session
        │
        ▼
Retrieve Remote Revision
        │
        ▼
Compare Revisions
        │
        ▼
Resolve Changes
        │
        ▼
Transfer Changes / Assets
        │
        ▼
Verify Remote Acceptance
        │
        ▼
Update Sync Metadata
        │
        ▼
Mark Changes Acknowledged
```

## 5.9 Synchronization Strategies

The architecture supports multiple strategies.

### A. Snapshot Synchronization

Transfer the complete resource state.

Suitable for:

- Initial synchronization.
- Small resources.
- Recovery.
- Missing or incompatible change history.

### B. Change-Based Synchronization

Transfer committed change records since a known revision.

Suitable for:

- Frequently updated resources.
- Large documents.
- Incremental synchronization.
- Efficient offline workflows.

### C. Operation-Based Synchronization

Transfer domain operations that can be safely interpreted and applied remotely.

Suitable for:

- Domain operations with stable semantics.
- Structured collaborative editing.
- Systems with explicit operation transformation or merge policies.

Operation-based synchronization must define compatibility, ordering, deduplication, and reapplication rules.

It must not assume that arbitrary commands are safe to replay on another device.

### D. Asset Synchronization

Transfer binary resources independently of their metadata and logical relationships.

## 5.10 Conflict Detection

A conflict exists when concurrent changes cannot be safely reconciled under the resource's domain rules.

The synchronization coordinator compares:

- Base revision.
- Current local revision.
- Current remote revision.
- Change dependencies.
- Resource consistency policy.

A conflict should be evaluated at the appropriate domain level rather than automatically treated as a byte-level or file-level conflict.

## 5.11 Conflict Resolution Policies

The Domain Engine may provide resource-specific resolution policies.

| Policy             | Behavior                                       |
| ------------------ | ---------------------------------------------- |
| Automatic Merge    | Combine compatible changes                     |
| Domain Merge       | Apply domain-specific merge rules              |
| User Resolution    | Present alternatives to the user               |
| Duplicate Resource | Preserve both versions separately              |
| Explicit Overwrite | Replace one version with an authorized version |
| Manual Recovery    | Preserve both versions for later handling      |

Last-write-wins may be appropriate for selected simple fields, but it must not be the universal synchronization policy.

## 5.12 Collaborative Editing

Collaborative editing introduces stronger requirements than ordinary offline synchronization.

The architecture should allow specialized mechanisms such as:

- Operational Transformation (OT).
- Conflict-free Replicated Data Types (CRDTs).
- Domain-specific concurrent merge algorithms.

These mechanisms should be selected only for resource types that require concurrent multi-user editing.

They are not mandatory for every resource.

The Domain Engine owns the semantics of collaborative changes, while the synchronization infrastructure transports and coordinates them.

## 5.13 Synchronization States

A resource may have the following state:

```
Local Only
    │
    ▼
Pending Upload
    │
    ▼
Synchronizing
    │
    ├────────────► Failed
    │
    ├────────────► Conflict
    │
    ▼
Synchronized
```

Additional states:

- Pending Download.
- Remote Updated.
- Authentication Required.
- Permission Denied.
- Asset Transfer Pending.
- Recovery Required.

Synchronization state must be separate from save state.

A resource may be locally saved but not synchronized.

## 5.14 Synchronization Ownership

| Responsibility                          | Owner                                |
| --------------------------------------- | ------------------------------------ |
| Resource identity and domain boundaries | Domain Engine                        |
| Resource serialization                  | Domain Engine / Persistence Contract |
| Local persistence                       | Storage Provider                     |
| Change record creation                  | Domain transaction infrastructure    |
| Sync queue                              | Application Services                 |
| Synchronization scheduling              | Application Services                 |
| Remote transport                        | Platform / Integration Adapters      |
| Revision comparison                     | Synchronization Coordinator          |
| Conflict semantics                      | Domain Engine                        |
| Conflict workflow                       | Application Services and UI Manager  |
| Asset transfer                          | Asset Service and Storage Providers  |
| Sync status presentation                | UI Manager                           |

---

# 6. Shared State and Revision Model

## 6.1 Resource Revisions

Every independently versioned resource should have a revision identifier.

A revision represents a committed state of that resource.

It may be implemented as:

- A monotonically increasing integer within a resource authority.
- An opaque revision token.
- A provider-specific concurrency token.

The logical contract must not depend on one physical representation.

## 6.2 Change Relationships

Each change should identify the state against which it was prepared.

```
Revision 10
    │
    ├── Change A
    │      │
    │      ▼
    │   Revision 11
    │
    └── Change B
           │
           ▼
        Conflict Evaluation
```

This makes concurrent modifications visible instead of silently overwriting them.

## 6.3 Local and Remote Revisions

Local and remote revision identifiers must not be assumed to be interchangeable.

The synchronization coordinator tracks their relationship.

For example:

```
Resource Sync Metadata
├── Resource ID
├── Local Revision
├── Remote Revision
├── Last Synchronized Revision
├── Pending Change IDs
├── Pending Asset IDs
└── Sync Status
```

## 6.4 Revision Retention

Change history must have an explicit retention policy.

When old change records are compacted:

1. Produce a consistent snapshot.
2. Verify snapshot integrity.
3. Record its revision.
4. Preserve all changes newer than the snapshot.
5. Remove older records only when no required consumer or synchronization process still depends on them.

A remote device that falls too far behind may need a new snapshot rather than incremental changes.

---

# 7. Unified Interaction Between Transactions, Events, and Synchronization

These three systems must cooperate without becoming one inseparable mechanism.

## 7.1 Unified Mutation Flow

```
                  Command Request
                        │
                        ▼
                 Command Executor
                        │
                        ▼
                Transaction Manager
                        │
                        ▼
                   Domain Engine
                        │
                        ▼
                 Domain State Change
                        │
                        ▼
                     Commit
                        │
          ┌─────────────┼─────────────┐
          │             │             │
          ▼             ▼             ▼
     New Revision  Change Record   Durable Outbox
          │             │             │
          └─────────────┼─────────────┘
                        │
                        ▼
                Runtime Notifications
                        │
          ┌─────────────┼─────────────┐
          │             │             │
          ▼             ▼             ▼
         UI        History Manager  Sync Queue
                                      │
                                      ▼
                              Synchronization
```

## 7.2 Required Ordering

The architecture establishes the following rules:

1. Validate the command.
2. Establish the transaction boundary.
3. Apply domain changes.
4. Validate the resulting domain state.
5. Commit authoritative state and required durable change records consistently.
6. Publish post-commit runtime events.
7. Process durable external delivery and synchronization independently.

A failure in event delivery after commit must not cause the system to claim that the domain transaction failed.

Instead, delivery remains pending for recovery.

## 7.3 Consistency Example

Suppose a command modifies a document and generates an event.

If the process crashes:

- Before commit: the transaction must be rolled back or recovered according to its storage mechanism.
- After commit but before runtime event delivery: the document remains committed; transient notifications may be regenerated from durable records if required.
- After commit but before remote synchronization: the local resource remains saved and the change remains pending.
- After remote acceptance but before local acknowledgement: the synchronization mechanism must safely detect or repeat the delivery without duplicating the logical change.

This is the basis of reliable offline-first execution.

---

# 8. Updated Ownership Matrix

| Responsibility                     | Primary Owner                        |
| ---------------------------------- | ------------------------------------ |
| Command dispatch                   | App Engine                           |
| Command execution coordination     | App Engine                           |
| Transaction lifecycle              | App Engine                           |
| Generic concurrency coordination   | App Engine                           |
| Domain validation                  | Domain Engine                        |
| Domain invariants                  | Domain Engine                        |
| Resource identity                  | Domain Engine                        |
| Resource revision semantics        | Domain Engine / Persistence Contract |
| Physical transaction support       | Storage Provider                     |
| Runtime events                     | App Engine                           |
| Domain event definitions           | Domain Engine                        |
| Durable change semantics           | Domain Engine / Persistence Contract |
| Outbox infrastructure              | App Engine                           |
| Event delivery to external systems | Integration Adapter                  |
| Plugin discovery and lifecycle     | Plugin Engine                        |
| Plugin execution selection         | Plugin Engine                        |
| Plugin execution host              | Execution Host                       |
| Plugin permission enforcement      | App Engine and execution host        |
| Synchronization coordination       | Application Services                 |
| Change tracking infrastructure     | App Engine / Persistence Contract    |
| Conflict detection                 | Synchronization Coordinator          |
| Conflict resolution semantics      | Domain Engine                        |
| Asset transfer                     | Asset Service / Storage Provider     |
| Remote communication               | Platform / Integration Adapters      |
| Synchronization presentation       | UI Manager                           |

---

# 9. Required Contracts

The following contracts must exist before implementation.

## 9.1 Transaction Contract

Defines:

- Transaction identifier.
- Transaction scope.
- Resource references.
- Isolation requirements.
- Expected revisions.
- Commit behavior.
- Rollback behavior.
- Failure behavior.

## 9.2 Concurrency Contract

Defines:

- Revision comparison.
- Lock acquisition.
- Lock lifetime.
- Conflict detection.
- Retry policies.
- Deadlock prevention.
- Idempotency.

## 9.3 Change Contract

Defines:

- Change identity.
- Resource identity.
- Base and resulting revisions.
- Change payload.
- Schema version.
- Origin.
- Retention requirements.

## 9.4 Event Contract

Defines:

- Event identity.
- Event type.
- Payload.
- Event version.
- Originating transaction.
- Delivery policy.
- Persistence policy.

## 9.5 Snapshot Contract

Defines:

- Resource identity.
- Revision.
- Schema version.
- Snapshot representation.
- Integrity information.
- Restoration requirements.

## 9.6 Plugin Execution Contract

Defines:

- Plugin identity.
- Execution model.
- Host compatibility.
- Initialization.
- Activation.
- Deactivation.
- Capability requests.
- Communication.
- Failure reporting.

## 9.7 Plugin Capability Contract

Defines:

- Capability identity.
- Scope.
- Permission.
- Allowed operations.
- Resource restrictions.
- Revocation behavior.

## 9.8 Synchronization Contract

Defines:

- Resource identity.
- Local and remote revisions.
- Change transfer.
- Snapshot transfer.
- Asset transfer.
- Conflict detection.
- Conflict resolution.
- Acknowledgement.
- Retry and recovery.

---

# 10. Final Architectural Decisions

| Area                             | Decision                                                  |
| -------------------------------- | --------------------------------------------------------- |
| Command execution                | Transaction-oriented execution                            |
| Default concurrency              | Optimistic concurrency                                    |
| Exclusive access                 | Short-lived resource locks where required                 |
| Multi-resource operations        | Explicit transaction scope and ordered locking            |
| Long-running operations          | Multiple smaller transactions and explicit workflow state |
| Domain persistence               | State-based persistence                                   |
| Domain events                    | Explicit domain facts, separate from commands             |
| Runtime events                   | Transient notifications                                   |
| Durable changes                  | Versioned change records                                  |
| External event delivery          | Transactional outbox where supported                      |
| Event sourcing                   | Optional, domain-specific                                 |
| Plugin architecture              | Hybrid execution                                          |
| Trusted plugins                  | May execute in-process                                    |
| Restricted plugins               | Isolated execution                                        |
| Untrusted/native plugins         | Out-of-process by default                                 |
| Synchronization unit             | Logical resource                                          |
| Incremental synchronization      | Committed change records                                  |
| Initial/recovery synchronization | Snapshots                                                 |
| Binary data synchronization      | Separate asset transfer                                   |
| Concurrent editing               | Optional OT, CRDT, or domain-specific merge               |
| Conflict resolution              | Domain-specific policy                                    |

---

# 11. Architectural Invariants

1. A command must not be reported as committed before its transaction commits.
2. A failed transaction must not leave partially committed state within its atomicity boundary.
3. Resource revisions must make incompatible concurrent modifications detectable.
4. Domain invariants must be validated by the Domain Engine.
5. Undo is a new operation and must obey normal concurrency rules.
6. Runtime events must not be treated as durable records.
7. Required durable change records must be committed consistently with the state changes they represent.
8. External event delivery must tolerate duplicate delivery.
9. Full event sourcing is optional, not mandatory.
10. In-process native plugins must be treated as trusted code.
11. Plugin permissions must be enforced at capability boundaries.
12. Plugin failure must not automatically invalidate unrelated application functionality.
13. Synchronization must operate on domain-defined resource boundaries.
14. Change records must not be assumed to be safely replayable without defined semantics.
15. Snapshots must identify their resource revision and schema version.
16. Local save and remote synchronization must remain separate statuses.
17. Synchronization conflicts must follow resource-specific policies.
18. Remote synchronization must not silently discard locally persisted changes.

---

# 12. Implementation Readiness

Before generating the final Rust crate and source-file trees, the following remaining choices should be resolved for the first implementation.

- Select the initial storage transaction model.
- Define the first resource revision representation.
- Define transaction behavior for multi-resource operations.
- Define change-record persistence format.
- Define outbox requirements for the initial deployment.
- Define plugin host interfaces.
- Select the first isolated plugin runtime, if required.
- Define synchronization resource granularity for the first application.
- Define the initial conflict policy.
- Define snapshot and change retention rules.
- Define recovery behavior for interrupted transactions.

These are implementation-specific selections built on the architectural decisions established here.

The architecture itself should preserve the contracts and ownership boundaries even if the selected storage engine, plugin runtime, or synchronization transport changes.

# My assessment of the four decisions

The important thing is how the four choices reinforce one another.

1\. Transactions and concurrency

Recommended: Optimistic + controlled locking

- Avoids unnecessary global locks.
- Supports concurrent editing.
- Detects stale modifications.
- Allows resource-specific consistency rules.

2\. Events and persistence

Recommended: State-based + durable changes

- Avoids mandatory event-sourced reconstruction.
- Retains meaningful change history.
- Supports reliable external delivery.
- Enables offline synchronization.

3\. Plugin isolation

Recommended: Hybrid execution

- Fast in-process extensions for trusted code.
- Sandboxed execution for restricted extensions.
- Process isolation for untrusted or heavyweight extensions.

4\. Synchronization

Recommended: Resource + changes + snapshots

- Resource defines ownership.
- Changes provide incremental transfer.
- Snapshots provide recovery and initial transfer.
- Assets use independent transfer mechanisms.

## How the four mechanisms fit together

Command / Plugin / Agent / UI

Any authorized operation source

App Engine

Transactions · Concurrency · Execution · Events

Domain Engine

Validation · Resource state · Domain changes

Persistence

Snapshots and revisions

Change Records

Durable committed changes

Runtime Events

Internal notifications

Outbox

Reliable external delivery

Application Services

Synchronization · Assets · Remote coordination

## One important implementation recommendation

I would not implement all four mechanisms at maximum complexity from the beginning.

For the first version, I recommend:

| Area                        | First implementation                                           |
| --------------------------- | -------------------------------------------------------------- |
| Transactions                | Single-resource atomic transactions                            |
| Concurrency                 | Resource revisions and optimistic checks                       |
| Multi-resource transactions | Explicit support only where necessary                          |
| Events                      | In-memory event bus                                            |
| Durable changes             | Versioned change records                                       |
| Outbox                      | Add when reliable remote delivery is introduced                |
| Plugins                     | In-process trusted plugins plus a defined host contract        |
| Isolated plugins            | Add a separate execution host                                  |
| Synchronization             | Resource-level snapshots and incremental changes               |
| Collaboration               | Defer OT/CRDT until a domain actually needs concurrent editing |

This avoids building a distributed database, event-sourcing platform, or plugin operating system before the application needs one.