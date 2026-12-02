/**
 * App Engine — the Application-Engine API block (`createAppEngineApi`)
 * ====================================================================
 * The explicit API BLOCK over the general app engine — the first layer of
 * the Applications API stack:
 *
 *     app_engine API  →  domain-foundation APIs  →  domain-engine upper API
 *
 * An engine instance owns subsystems (commands, tasks, config, history,
 * events, signals). `createAppEngineApi(engine)` wraps them into ONE typed,
 * self-describing facade that consumers (foundation APIs, tool APIs, the
 * headless assembly, the UI system) connect through — so the app engine can
 * be consumed as a LIBRARY by humans and AI agents alike, never by reaching
 * into its internals.
 *
 * The API block also owns the FOUNDATION REGISTRY: domain foundations
 * register themselves here (`foundations.register`) and their change events
 * are bridged onto the engine's event bus — that connection IS the
 * "reusable domain foundations connected to app_engine by API" block.
 *
 * Architecture position: shared/app-engine (reusable, headless runtime
 * infrastructure — the API layer over the composition root).
 * Spec: docs/02-formal-architecture-specification.md §4.1, §8; the
 * Applications API page on the website's Documentation page.
 */

import type { AppEngine, RuntimeState } from "./index";
import {
  CommandDefinition,
  CommandDefinitionId,
  CommandInput,
  CommandResult,
  commandDefinition,
} from "./commands";
import type { HistoryEntry } from "./history";

/* ------------------------------------------------------------------ */
/* The foundation connection contract                                  */
/* ------------------------------------------------------------------ */

/**
 * The surface the app-engine API needs from a registered domain foundation
 * (the full foundation API lives in `shared/domain-foundation/src/api/`).
 * Registering a foundation publishes its manifest for discovery and bridges
 * its change events onto the engine's event bus.
 */
export interface FoundationRegistration {
  /** Foundation id, e.g. "board" or "node-graph". */
  readonly id: string;
  /** What this foundation is (agent-facing). */
  readonly description: string;
  /** The environment it wraps (e.g. "canvas-2d"). */
  readonly environment: string;
  /** Subscribe to the foundation's change stream; returns the unsubscriber. */
  subscribe(onChange: (label: string) => void): () => void;
}

/** One registered foundation (manifest data only — handles stay private). */
export interface FoundationInfo {
  readonly id: string;
  readonly description: string;
  readonly environment: string;
}

/* ------------------------------------------------------------------ */
/* The API block                                                        */
/* ------------------------------------------------------------------ */

/** The engine event emitted whenever a registered foundation changes. */
export const FOUNDATION_CHANGED_EVENT = "app.foundation.changed";

/** The app-engine API facade (see the module header for the layering). */
export interface AppEngineApi {
  /** The wrapped engine's runtime state. */
  runtimeState(): RuntimeState;
  /** Disposes the API block (unsubscribes the foundation bridges). */
  dispose(): void;

  /** The command bus: every registered intent, discoverable and runnable. */
  readonly commands: {
    register(definition: CommandDefinition, handler: (input: CommandInput) => CommandResult): boolean;
    has(id: CommandDefinitionId): boolean;
    list(): CommandDefinition[];
    execute(id: CommandDefinitionId, input?: CommandInput): CommandResult | { error: string };
  };

  /** The durable event bus (`app.*` events) with tracked subscriptions. */
  readonly events: {
    on(eventType: string, handler: (payload: unknown) => void): () => void;
    emit(eventType: string, payload?: unknown): void;
  };

  /** History (undo/redo time travel over recorded entries). */
  readonly history: {
    append(entry: HistoryEntry): void;
    undo(): HistoryEntry[] | null;
    redo(): HistoryEntry[] | null;
    canUndo(): boolean;
    canRedo(): boolean;
    entries(): HistoryEntry[];
    current(): HistoryEntry | null;
  };

  /** Schema-validated configuration (string map persisted via backend). */
  readonly config: {
    get(key: string): string | null;
    set(key: string, value: string): string | null;
    keys(): string[];
  };

  /** The foundation registry — the API connection point for foundations. */
  readonly foundations: {
    register(foundation: FoundationRegistration): boolean;
    list(): FoundationInfo[];
  };

  /**
   * The self-describing capability manifest — the entry point an AI agent
   * (or a new developer) reads FIRST to discover everything above.
   */
  manifest(): {
    layer: "app-engine";
    runtimeState: RuntimeState;
    subsystems: { name: string; description: string }[];
    commands: { id: string; name: string; description: string; category?: string }[];
    foundations: FoundationInfo[];
  };
}

/** Renders a configuration error into a readable string (or null). */
function configurationErrorText(
  error: import("./errors").ConfigurationError | null,
): string | null {
  if (error === null) return null;
  if (error.kind === "MissingRequired") return `config '${error.key}' is required`;
  if (error.kind === "OutOfRange") return `config '${error.key}' out of range (value ${String(error.value)})`;
  return `config error (${error.kind})`;
}

/**
 * Creates the app-engine API block over a running `AppEngine` instance.
 * The block is the ONLY sanctioned way to consume the engine from outside
 * (foundation APIs, tool APIs, headless assembly, UI systems all connect
 * through it).
 */
export function createAppEngineApi(engine: AppEngine): AppEngineApi {
  const registered = new Map<string, FoundationInfo>();
  const detachFoundationBridges: Array<() => void> = [];

  return {
    runtimeState: () => engine.runtimeState,

    dispose: () => {
      for (const detach of detachFoundationBridges) detach();
      detachFoundationBridges.length = 0;
      registered.clear();
    },

    commands: {
      register: (definition, handler) =>
        engine.commandRegistry.register(definition, {
          execute: (input) => handler(input),
        }) === null,

      has: (id) => engine.commandRegistry.has(id),

      list: () => engine.commandRegistry.all(),

      execute: (id, input) => {
        if (!engine.commandRegistry.has(id)) {
          return { error: `unknown command '${id}' (see manifest().commands)` };
        }
        const result = engine.commandExecutor.execute(
          id,
          input ?? {},
          { executionId: `exec-${Date.now()}` },
          engine.engineRef(),
        );
        // CommandError variants (ExecutionFailed …) are flattened to the
        // API block's uniform { error } shape
        if ("success" in result) return result;
        return { error: `command '${id}' failed (${result.kind})` };
      },
    },

    events: {
      on: (eventType, handler) => {
        const subscriptionId = engine.eventBus.subscribe(eventType, (event) => handler(event.payload));
        return () => engine.eventBus.unsubscribe(subscriptionId);
      },
      emit: (eventType, payload) => {
        engine.eventBus.publish({ type: eventType, payload });
      },
    },

    history: {
      append: (entry) => {
        engine.historyStore.append(entry);
      },
      undo: () => {
        const result = engine.historyStore.undo();
        return "entries" in result ? result.entries : null;
      },
      redo: () => {
        const result = engine.historyStore.redo();
        return "entries" in result ? result.entries : null;
      },
      canUndo: () => engine.historyStore.canUndo(),
      canRedo: () => engine.historyStore.canRedo(),
      entries: () => engine.historyStore.list(),
      current: () => engine.historyStore.current(),
    },

    config: {
      get: (key) => engine.configStore.get(key),
      set: (key, value) => configurationErrorText(engine.configStore.set(key, value)),
      keys: () => engine.configStore.load().keys(),
    },

    foundations: {
      register: (foundation) => {
        if (registered.has(foundation.id)) return false;
        registered.set(foundation.id, {
          id: foundation.id,
          description: foundation.description,
          environment: foundation.environment,
        });
        // bridge the foundation's change stream onto the engine's bus
        const detach = foundation.subscribe((label) => {
          engine.eventBus.publish({
            type: FOUNDATION_CHANGED_EVENT,
            payload: { foundation: foundation.id, label },
          });
        });
        detachFoundationBridges.push(detach);
        engine.eventBus.publish({
          type: FOUNDATION_CHANGED_EVENT,
          payload: { foundation: foundation.id, label: "registered" },
        });
        return true;
      },
      list: () => [...registered.values()],
    },

    manifest: () => ({
      layer: "app-engine",
      runtimeState: engine.runtimeState,
      subsystems: [
        { name: "commands", description: "The typed command bus — every mutation flows through it." },
        { name: "events", description: "The durable event bus (app.* notifications between subsystems)." },
        { name: "history", description: "Undo/redo entries and transactions — the time-travel layer." },
        { name: "config", description: "Schema-validated settings persisted through the storage backend." },
        { name: "tasks", description: "Task scheduling and cancellation for background work." },
        { name: "signals", description: "The high-frequency signal bus for UI-driving notifications." },
      ],
      commands: engine.commandRegistry.all().map((def) => ({
        id: def.id,
        name: def.name,
        description: def.description,
        category: def.category,
      })),
      foundations: [...registered.values()],
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Convenience re-exports (one-stop import for API-block consumers)      */
/* ------------------------------------------------------------------ */

export { commandDefinition };
export type { CommandDefinition, CommandDefinitionId, CommandInput, CommandResult };
