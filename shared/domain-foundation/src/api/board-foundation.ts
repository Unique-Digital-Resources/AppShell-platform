/**
 * Domain Foundation — Board (canvas-2d) Foundation API
 * =====================================================
 * The typed foundation API block over the CANVAS-2D environment — a
 * ready-to-use board base with high-level customization:
 *
 *   - owns the authoritative `BoardState`;
 *   - raw pipeline operations (`apply`) via `applyBoardOperation`
 *     (clone → mutate → normalize → validate → commit);
 *   - high-level methods: addShape / patchShape / removeShapes / moveShapes /
 *     select / setSettings / setView (documented direct-mutation paths that
 *     run the same normalize → validate → commit pipeline — the sanctioned
 *     equivalent of the docking system's `mutateLayout` exception, because
 *     settings/view/patch changes have no value-type operation);
 *   - a per-foundation UNDO/REDO stack over serialized snapshots;
 *   - compact-text + JSON serialization round-trips;
 *   - a change stream (what `AppEngineApi.foundations.register` bridges);
 *   - a manifest (the discovery surface for humans and agents).
 *
 * Registering this on an app-engine API connects the foundation to the
 * engine — the second layer of the Applications API stack.
 *
 * Architecture position: shared/domain-foundation/src/api (the API layer
 * over the canvas-2d environment — reusable, headless).
 * Spec: docs/02-formal-architecture-specification.md §4.2; the Applications
 * API page on the website's Documentation page.
 */

import {
  applyBoardOperation,
  type BoardOperation,
} from "../environments/canvas-2d/operations";
import {
  DEFAULT_BOARD_SETTINGS,
  DEFAULT_SHAPE_COLOR,
  type BoardSettings,
  type BoardState,
  type BoardView,
  type ShapeItem,
  type ShapeType,
} from "../environments/canvas-2d/types";
import { cloneBoardState } from "../environments/canvas-2d/model";
import { normalizeBoard } from "../environments/canvas-2d/normalization";
import { validateBoard } from "../environments/canvas-2d/validation";
import { boardErrorToString } from "../environments/canvas-2d/error";
import {
  boardFromCompactString,
  boardFromJson,
  boardToCompactString,
  boardToJson,
} from "../environments/canvas-2d/serialization";
import {
  FoundationApi,
  FoundationApplyResult,
  FoundationChangeStream,
  type FoundationManifest,
} from "./foundation-api";

/* ------------------------------------------------------------------ */
/* High-level inputs                                                   */
/* ------------------------------------------------------------------ */

/** A shape creation input — everything except `id` has a documented default. */
export interface AddShapeInput {
  /** Stable id (also the scene-language element name). */
  id: string;
  type?: ShapeType;
  /** Center position [x, y]. */
  at?: [number, number];
  /** Size [width, height]. */
  size?: [number, number];
  /** Degrees. */
  rotation?: number;
  /** CSS/hex color. */
  fill?: string;
  /** Pivot relative to the bounding box [px, py]. */
  pivot?: [number, number];
  /** Min size [w, h]. */
  min?: [number, number];
  /** Max size [w, h] (0 = no limit). */
  max?: [number, number];
}

/** A partial shape patch (only listed fields change). */
export interface ShapePatch {
  type?: ShapeType;
  at?: [number, number];
  size?: [number, number];
  rotation?: number;
  fill?: string;
  pivot?: [number, number];
  min?: [number, number];
  max?: [number, number];
}

/** The typed board foundation API surface. */
export interface BoardFoundationApi extends FoundationApi {
  /** The typed authoritative state (a deep clone). */
  state(): BoardState;
  /** Applies a raw canvas-2d pipeline operation. */
  apply(op: BoardOperation): FoundationApplyResult;
  /** Creates a shape with documented defaults; returns its id. */
  addShape(input: AddShapeInput): { ok: true; id: string } | { ok: false; error: string };
  /** Patches one shape's fields (only listed fields change). */
  patchShape(id: string, patch: ShapePatch): { ok: true } | { ok: false; error: string };
  /** Removes shapes by id (missing ids are tolerated). */
  removeShapes(ids: readonly string[]): { ok: true; removed: number } | { ok: false; error: string };
  /** Moves shapes to new centers. */
  moveShapes(moves: readonly { id: string; x: number; y: number }[]): { ok: true; moved: number } | { ok: false; error: string };
  /** Replaces the selection (tolerant of unknown ids). */
  select(ids: readonly string[]): { ok: true } | { ok: false; error: string };
  /** Patches board-wide settings. */
  setSettings(patch: Partial<BoardSettings>): { ok: true } | { ok: false; error: string };
  /** Patches the persisted view (pan/zoom). */
  setView(patch: Partial<BoardView>): { ok: true } | { ok: false; error: string };
  /** The shape items, read-only. */
  shapes(): readonly ShapeItem[];
  /** The settings, read-only. */
  settings(): BoardSettings;
  /** The view, read-only. */
  view(): BoardView;
  /** Parses scene-friendly text: compact board text OR JSON. */
  parse(text: string): { ok: true } | { ok: false; error: string };
}

/** Creates a fresh default board state. */
function createDefaultBoardState(): BoardState {
  return {
    items: [],
    selectedIds: [],
    view: { panX: 0, panY: 0, zoom: 1 },
    settings: { ...DEFAULT_BOARD_SETTINGS },
    nextId: 0,
  };
}

/** Builds a full ShapeItem from a creation input + documented defaults. */
function shapeFromInput(input: AddShapeInput): ShapeItem {
  const [x, y] = input.at ?? [0, 0];
  const [width, height] = input.size ?? [100, 80];
  const [pivotX, pivotY] = input.pivot ?? [0.5, 0.5];
  const [minWidth, minHeight] = input.min ?? [0, 0];
  const [maxWidth, maxHeight] = input.max ?? [0, 0];
  return {
    id: input.id,
    type: input.type ?? "rect",
    x,
    y,
    width,
    height,
    rotation: input.rotation ?? 0,
    color: input.fill ?? DEFAULT_SHAPE_COLOR,
    gradient: null,
    pivotX,
    pivotY,
    minWidth,
    minHeight,
    maxWidth,
    maxHeight,
  };
}

/* ------------------------------------------------------------------ */
/* The foundation API block                                             */
/* ------------------------------------------------------------------ */

/** Creates the board foundation API block (optionally seeded from text). */
export function createBoardFoundation(initial?: string): BoardFoundationApi {
  const state: BoardState = seedBoardState(initial);
  const changes = new FoundationChangeStream();
  const undoStack: string[] = [];
  const redoStack: string[] = [];

  const snapshot = (): string => boardToCompactString(state);

  /** Pushes an undo snapshot before a mutation. */
  const pushUndo = (): void => {
    undoStack.push(snapshot());
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
  };

  /** Commits a mutated candidate through normalize → validate. */
  const commitCandidate = (candidate: BoardState, label: string): FoundationApplyResult => {
    normalizeBoard(candidate);
    const error = validateBoard(candidate);
    if (error) return { ok: false, error: boardErrorToString(error) };
    state.items = candidate.items;
    state.selectedIds = candidate.selectedIds;
    state.view = candidate.view;
    state.settings = candidate.settings;
    state.nextId = candidate.nextId;
    changes.announce(label);
    return { ok: true, label };
  };

  const api: BoardFoundationApi = {
    manifest: {
      id: "board",
      environment: "canvas-2d",
      description:
        "The headless 2D board base: shapes on an infinite canvas (center-based " +
        "coordinates, degree rotation, flips via negative size), selection, the " +
        "persisted pan/zoom view and the board-wide settings (grid, snapping, " +
        "transform mode, pivots).",
      stateModel: "BoardState",
      operations: [
        { name: "AddShape", description: "Append a shape at the top of the z-order.", input: "{ shape: ShapeItem }" },
        { name: "RemoveShapes", description: "Remove shapes by id (tolerant of missing ids).", input: "{ ids: string[] }" },
        { name: "MoveShapes", description: "Move shapes to new centers.", input: "{ moves: { id, x, y }[] }" },
        { name: "TransformShapes", description: "Apply full transforms (center, size, rotation).", input: "{ updates: { id, x, y, width, height, rotation }[] }" },
        { name: "Align", description: "Align the selection (>= 2 selected).", input: "{ alignType: 'left' | 'center-h' | … }" },
        { name: "Distribute", description: "Distribute the selection (>= 3 selected).", input: "{ distributeType: 'horizontal' | 'vertical' }" },
        { name: "Justify", description: "Justify the selection as an evenly-spaced row/column.", input: "{ justifyType: 'row' | 'column' }" },
        { name: "SetItems", description: "Wholesale item import / reset.", input: "{ items: ShapeItem[], selectedIds?: string[] }" },
      ],
      methods: [
        { name: "addShape", description: "Create a shape with documented defaults (type rect, size 100×80, fill #D9FF66).", input: "AddShapeInput" },
        { name: "patchShape", description: "Patch one shape's fields; only listed fields change.", input: "(id: string, patch: ShapePatch)" },
        { name: "removeShapes", description: "Remove shapes by id.", input: "(ids: string[])" },
        { name: "moveShapes", description: "Move shapes to new centers.", input: "(moves: { id, x, y }[])" },
        { name: "select", description: "Replace the selection.", input: "(ids: string[])" },
        { name: "setSettings", description: "Patch board-wide settings (grid, snapping, …).", input: "(patch: Partial<BoardSettings>)" },
        { name: "setView", description: "Patch the persisted view (pan/zoom).", input: "(patch: Partial<BoardView>)" },
        { name: "undo / redo", description: "Foundation-level undo/redo over serialized snapshots.", input: "()" },
      ],
      formats: ["compact-text", "json"],
    },

    state: () => cloneBoardState(state),

    apply: (op) => {
      pushUndo();
      const result = applyBoardOperation(state, op);
      if (!result.ok) {
        undoStack.pop();
        return { ok: false, error: boardErrorToString(result.error) };
      }
      changes.announce(result.outcome.label);
      return { ok: true, label: result.outcome.label, name: result.outcome.name };
    },

    serialize: () => boardToCompactString(state),

    parse: (text) => {
      const result = parseBoardText(text);
      if (!result.ok) return { ok: false, error: result.error };
      pushUndo();
      state.items = result.state.items;
      state.selectedIds = result.state.selectedIds;
      state.view = result.state.view;
      state.settings = result.state.settings;
      state.nextId = result.state.nextId;
      changes.announce("parse board state");
      return { ok: true };
    },

    validate: () => {
      const error = validateBoard(state);
      return error ? boardErrorToString(error) : null;
    },

    defaults: () => ({
      settings: { ...DEFAULT_BOARD_SETTINGS },
      view: { panX: 0, panY: 0, zoom: 1 },
      shape: {
        type: "rect",
        size: [100, 80],
        rotation: 0,
        fill: DEFAULT_SHAPE_COLOR,
        pivot: [0.5, 0.5],
      },
    }),

    subscribe: (onChange) => changes.subscribe(onChange),

    undo: () => {
      const previous = undoStack.pop();
      if (previous === undefined) return false;
      redoStack.push(snapshot());
      restoreBoardText(state, previous);
      changes.announce("undo");
      return true;
    },

    redo: () => {
      const next = redoStack.pop();
      if (next === undefined) return false;
      undoStack.push(snapshot());
      restoreBoardText(state, next);
      changes.announce("redo");
      return true;
    },

    /* ----- high-level customization ----- */

    addShape: (input) => {
      const shape = shapeFromInput(input);
      const result = api.apply({ type: "AddShape", shape });
      if (!result.ok) return { ok: false, error: result.error ?? "AddShape failed" };
      return { ok: true, id: shape.id };
    },

    patchShape: (id, patch) => {
      const existing = state.items.find((item) => item.id === id);
      if (!existing) return { ok: false, error: `no shape with id '${id}'` };
      const candidate = cloneBoardState(state);
      const target = candidate.items.find((item) => item.id === id)!;
      if (patch.type != null) target.type = patch.type;
      if (patch.at != null) {
        target.x = patch.at[0];
        target.y = patch.at[1];
      }
      if (patch.size != null) {
        target.width = patch.size[0];
        target.height = patch.size[1];
      }
      if (patch.rotation != null) target.rotation = patch.rotation;
      if (patch.fill != null) target.color = patch.fill;
      if (patch.pivot != null) {
        target.pivotX = patch.pivot[0];
        target.pivotY = patch.pivot[1];
      }
      if (patch.min != null) {
        target.minWidth = patch.min[0];
        target.minHeight = patch.min[1];
      }
      if (patch.max != null) {
        target.maxWidth = patch.max[0];
        target.maxHeight = patch.max[1];
      }
      pushUndo();
      const committed = commitCandidate(candidate, `patch shape ${id}`);
      if (!committed.ok) {
        undoStack.pop();
        return { ok: false, error: committed.error ?? "patch failed" };
      }
      return { ok: true };
    },

    removeShapes: (ids) => {
      const result = api.apply({ type: "RemoveShapes", ids: [...ids] });
      if (!result.ok) return { ok: false, error: result.error ?? "RemoveShapes failed" };
      return { ok: true, removed: ids.length };
    },

    moveShapes: (moves) => {
      const result = api.apply({ type: "MoveShapes", moves: moves.map((m) => ({ ...m })) });
      if (!result.ok) return { ok: false, error: result.error ?? "MoveShapes failed" };
      return { ok: true, moved: moves.length };
    },

    select: (ids) => {
      const candidate = cloneBoardState(state);
      const known = new Set(candidate.items.map((item) => item.id));
      candidate.selectedIds = ids.filter((id) => known.has(id));
      pushUndo();
      const committed = commitCandidate(candidate, `select ${candidate.selectedIds.length} shape(s)`);
      if (!committed.ok) {
        undoStack.pop();
        return { ok: false, error: committed.error ?? "select failed" };
      }
      return { ok: true };
    },

    setSettings: (patch) => {
      const candidate = cloneBoardState(state);
      candidate.settings = { ...candidate.settings, ...patch };
      pushUndo();
      const committed = commitCandidate(candidate, "set board settings");
      if (!committed.ok) {
        undoStack.pop();
        return { ok: false, error: committed.error ?? "setSettings failed" };
      }
      return { ok: true };
    },

    setView: (patch) => {
      const candidate = cloneBoardState(state);
      candidate.view = { ...candidate.view, ...patch };
      pushUndo();
      const committed = commitCandidate(candidate, "set board view");
      if (!committed.ok) {
        undoStack.pop();
        return { ok: false, error: committed.error ?? "setView failed" };
      }
      return { ok: true };
    },

    shapes: () => state.items.map((item) => ({ ...item, gradient: item.gradient ? [...item.gradient] : null })),

    settings: () => ({ ...state.settings }),

    view: () => ({ ...state.view }),
  };

  return api;
}

/* ------------------------------------------------------------------ */
/* Format helpers                                                      */
/* ------------------------------------------------------------------ */

/** Parses compact-text OR JSON board state (both formats are supported). */
function parseBoardText(text: string): { ok: true; state: BoardState } | { ok: false; error: string } {
  const trimmed = text.trim();
  const fromCompact = trimmed.startsWith("board") ? boardFromCompactString(trimmed) : null;
  const fromJson = trimmed.startsWith("{") ? boardFromJson(trimmed) : null;
  const result = fromCompact ?? fromJson ?? boardFromCompactString(trimmed);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, state: result.state };
}

/** Seeds the state from optional text; a bad seed warns and falls back to
 *  the default (never a broken boot — the composition's convention). */
function seedBoardState(initial?: string): BoardState {
  if (initial === undefined) return createDefaultBoardState();
  const parsed = parseBoardText(initial);
  if (parsed.ok) return parsed.state;
  console.warn(`[board-foundation] seed text failed to parse — starting empty: ${parsed.error}`);
  return createDefaultBoardState();
}

/** Restores the state from serialized text (undo/redo path). */
function restoreBoardText(state: BoardState, text: string): void {
  const result = parseBoardText(text);
  if (!result.ok) return; // snapshots always parse; a failure keeps the state
  state.items = result.state.items;
  state.selectedIds = result.state.selectedIds;
  state.view = result.state.view;
  state.settings = result.state.settings;
  state.nextId = result.state.nextId;
}
