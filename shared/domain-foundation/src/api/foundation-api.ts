/**
 * Domain Foundation — the Foundation API block layer
 * ===================================================
 * The explicit API BLOCKS over the reusable domain foundations — the second
 * layer of the Applications API stack:
 *
 *     app_engine API  →  domain-foundation APIs  →  domain-engine upper API
 *
 * A foundation API wraps ONE environment's state + operations into a
 * self-contained, ready-to-use base: it owns the authoritative state, applies
 * operations through the environment's canonical pipeline
 * (clone → mutate → normalize → validate → commit), keeps an undo stack from
 * the outcomes' undo data, serializes/parses the persisted formats, exposes
 * high-level customization methods (typed, documented), publishes a change
 * stream, and answers a manifest for discovery. Registering it on an
 * `AppEngineApi` (`foundations.register`) connects it to the engine — that
 * registration is the "foundations connected to app_engine by API" block.
 *
 * This module holds the GENERIC contract + shared plumbing; the concrete
 * typed facades live beside it (board-foundation.ts, node-graph-foundation.ts).
 *
 * Architecture position: shared/domain-foundation/src/api (the API layer
 * over the environments — reusable, headless).
 * Spec: docs/02-formal-architecture-specification.md §4.2; the Applications
 * API page on the website's Documentation page.
 */

/** One operation exposed by a foundation API (manifest entry). */
export interface FoundationOperationDoc {
  /** Operation tag, e.g. "AddShape" / "AddNode". */
  readonly name: string;
  /** What it does (agent-facing). */
  readonly description: string;
  /** Human-readable input sketch, e.g. `{ shape: ShapeItem }`. */
  readonly input: string;
}

/** One high-level method exposed by a foundation API (manifest entry). */
export interface FoundationMethodDoc {
  readonly name: string;
  readonly description: string;
  readonly input: string;
}

/** The foundation manifest — the discovery surface for agents + docs. */
export interface FoundationManifest {
  /** Foundation id ("board", "node-graph", …). */
  readonly id: string;
  /** The wrapped environment ("canvas-2d", "node-graph", …). */
  readonly environment: string;
  /** What this foundation is (one paragraph, agent-facing). */
  readonly description: string;
  /** The state model type name, e.g. "BoardState". */
  readonly stateModel: string;
  /** The raw pipeline operations. */
  readonly operations: readonly FoundationOperationDoc[];
  /** The high-level customization methods. */
  readonly methods: readonly FoundationMethodDoc[];
  /** Supported serialization formats. */
  readonly formats: readonly string[];
}

/** A foundation apply result (one operation). */
export interface FoundationApplyResult {
  readonly ok: boolean;
  /** Outcome label on success, e.g. "add rect". */
  readonly label?: string;
  /** Outcome name on success, e.g. "board.AddShape". */
  readonly name?: string;
  /** Failure reason. */
  readonly error?: string;
}

/** The generic foundation API contract every typed facade satisfies. */
export interface FoundationApi {
  /** The foundation manifest (discovery surface). */
  readonly manifest: FoundationManifest;
  /** A deep clone of the current authoritative state. */
  state(): unknown;
  /** Applies ONE raw pipeline operation. */
  apply(op: unknown): FoundationApplyResult;
  /** Serializes the state (primary text format). */
  serialize(): string;
  /** Replaces the state by parsing text (compact or JSON). */
  parse(text: string): { ok: true } | { ok: false; error: string };
  /** Whole-state validation; null when valid. */
  validate(): string | null;
  /** The default state as property defaults (manifest-friendly). */
  defaults(): Record<string, unknown>;
  /** Change stream; returns the unsubscriber. */
  subscribe(onChange: (label: string) => void): () => void;
  /** Undoes the last applied change; false when the stack is empty. */
  undo(): boolean;
  /** Re-applies the last undone change; false when the redo stack is empty. */
  redo(): boolean;
}

/* ------------------------------------------------------------------ */
/* Shared plumbing                                                     */
/* ------------------------------------------------------------------ */

/** Minimal change-listener registry shared by the typed facades. */
export class FoundationChangeStream {
  private readonly listeners = new Set<(label: string) => void>();

  subscribe(onChange: (label: string) => void): () => void {
    this.listeners.add(onChange);
    return () => this.listeners.delete(onChange);
  }

  /** Announces a completed change to every listener. */
  announce(label: string): void {
    for (const listener of this.listeners) {
      try {
        listener(label);
      } catch {
        // a misbehaving listener must never break the foundation
      }
    }
  }
}

/** One undo stack entry: the snapshot to restore + why. */
export interface FoundationUndoEntry {
  readonly snapshot: string;
  readonly label: string;
}
