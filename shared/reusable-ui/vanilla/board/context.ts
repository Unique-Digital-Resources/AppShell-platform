/**
 * Reusable UI (vanilla) — Board View Context
 * ===========================================
 *
 * The UI Integration Contract for the vanilla canvas-2d board component
 * (`board-view.ts`). The application (UI Manager / composition root)
 * implements `BoardViewContext` — typically a thin bridge over the
 * application's `BoardEngine` — and the component consumes only this
 * contract, never reaching into the application or the domain engine
 * directly.
 *
 * Rendering model
 * ---------------
 * `onStateChange` fires after ANY change (operations, undo/redo, restore,
 * transient `mutate`) → the board re-renders. Continuous gestures (item
 * drag, rotate, resize, rubber-band) keep their live preview in view-local
 * state and DO NOT write through this contract while the gesture is active;
 * a completed gesture commits exactly ONE operation through `execute`, and
 * pan/zoom/selection changes flow through `mutate` (no history entries).
 *
 * Selection lives in the domain (`BoardState.selectedIds`) — unlike the
 * track editor, align/distribute/resize gestures need it — so selection
 * changes go through `mutate`.
 *
 * Architecture position: shared/reusable-ui/vanilla/board (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2 (UI Manager
 * connects actions to visual surfaces), §14; docs/04 §12 (UI Interaction
 * Lifecycle), §18 (UI Integration Contract).
 */

import type { BoardOperation, BoardState, ShapeItem } from "@shared/domain-foundation";

/**
 * Mount-time options for {@link mountBoard} (the fourth parameter) —
 * app-driven view-level switches the component itself does not own. The
 * application keeps ownership of the backing values and re-fires
 * `onStateChange` (or re-renders) whenever they flip; the component only
 * READS them, per render.
 */
export interface BoardMountOptions {
  /**
   * Whether the MINIMAP overlay renders (bottom-right navigation inset).
   * Resolved per render; `undefined`/`true` = shown. Backed by an app
   * setting in the graphics composition (`board.minimap_visible`) — the
   * app wires its own settings-change feed onto `onStateChange` so the
   * flip is live.
   */
  minimapVisible?: () => boolean;
}

/** App-driven per-item render properties (layer opacity / blend mode +
 *  the animated/graph-driven fill override). */
export interface BoardItemRenderProps {
  /** Alpha multiplier 0–1 (1 = opaque). */
  alpha: number;
  /** `globalCompositeOperation` blend (e.g. "multiply"). */
  composite: string;
  /** Fill override ("#rrggbb") — the "color" channel's animated value. */
  color?: string;
}

/** App-driven per-item transform override (e.g. the animation at the
 *  current playhead). `scale` is a uniform size multiplier around the
 *  item's pivot (1 = authored size). */
export type BoardItemTransformOverride = Partial<Pick<ShapeItem, "x" | "y" | "rotation">> & {
  scale?: number;
};

/** Drawing context handed to an app-injected shape painter: the 2D context
 *  is ALREADY translated to the item's center, rotated and flipped
 *  (negative dims mirror) — the painter draws in LOCAL space. */
export interface BoardItemDrawContext {
  g: CanvasRenderingContext2D;
  item: ShapeItem;
  /** Current zoom (compensate line widths with 1/zoom terms). */
  zoom: number;
}

/**
 * App-injected per-item SHAPE PAINTER — the app's graphics as a Template:
 * the reusable component owns the canvas, the transform stack, the
 * app-driven render props (alpha/blend) and the selection stroke; the app
 * owns what its item KINDS look like. Absent = the component's built-in
 * generic painter (rect/circle/triangle).
 */
export interface BoardItemDrawTemplate {
  drawItem(ctx: BoardItemDrawContext): void;
}

/**
 * The board view contract. Implemented by the application.
 *
 * Structural mutations go through `execute` (undoable operations routed
 * through the canonical pipeline); continuous/transient state changes go
 * through `mutate` (no history entries).
 */
export interface BoardViewContext {
  // ---- read models ----
  /** Fresh clone of the authoritative board state (safe to read for rendering). */
  getState(): BoardState;

  // ---- subscriptions (each returns an unsubscribe function) ----
  /** Any change (operations, undo/redo, restore, transient mutate) → redraw. */
  onStateChange(cb: () => void): () => void;

  // ---- structural mutations (undoable) ----
  /** Execute a board operation. `error` is a human-readable message. */
  execute(op: BoardOperation): { ok: true } | { ok: false; error: string };

  // ---- direct domain mutations (continuous gestures, NO history entries) ----
  /** Mutate transient fields: selection / view / settings. */
  mutate(fn: (s: BoardState) => void): void;

  // ---- id issuance (bumps the authoritative counter) ----
  nextShapeId(): string;

  // ---- optional integrations ----
  /** Ids of items hidden from rendering + interaction, app-driven (e.g.
   *  hidden layers). When the hidden set changes, the app re-fires
   *  `onStateChange` so the view re-renders. Empty/absent = all shown. */
  hiddenItemIds?(): Set<string>;

  /** Ids of items LOCKED against interaction, app-driven (e.g. locked
   *  layers). Locked items still render but are skipped by hit tests and
   *  the rubber band (they cannot be grabbed or selected). */
  lockedItemIds?(): Set<string>;

  /** App-driven per-item render props (layer opacity + blend mode).
   *  Applied while drawing the item; null = opaque source-over. */
  itemRenderProps?(id: string): BoardItemRenderProps | null;

  /** App-driven per-item transform override (e.g. the animation at the
   *  current playhead). Applied to rendering AND interaction geometry —
   *  the underlying state keeps the authored geometry. Null = none. */
  itemTransformOverride?(id: string): BoardItemTransformOverride | null;

  /** App-injected shape painter (the app's graphics as a Template).
   *  Absent = the component's built-in generic painter. */
  itemDrawTemplate?: BoardItemDrawTemplate;

  /** Gradient gizmo integration (optional — the app wires the color store).
   *  The gizmo renders an accent ring on the stop the color system is
   *  currently processing; returns null when no gradient stop is active. */
  getActiveGradientStop?(): { itemId: string; stopId: string } | null;

  /** The user clicked (no drag) a gradient stop handle on the board — the
   *  app makes that stop the active one (its color becomes the current
   *  color). The item is already selected (the gizmo only shows for the
   *  single selected item). */
  onGradientStopSelect?(itemId: string, stopId: string): void;
}
