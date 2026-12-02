/**
 * Canvas-2D Board Domain Foundation — Serialization
 * ====================================================
 * Board state serializer + parsers — the canvas-2d environment's
 * serialization contract (pure logic: tokenizer + parser + printer), mirroring
 * the docking environment's contract.
 *
 * Supports two formats:
 *
 *  1. JSON — the full structural representation (boardToJson / boardFromJson).
 *     Missing view/settings/selection/counter fields fall back to defaults
 *     (empty board, identity view, DEFAULT_BOARD_SETTINGS, nextId 0).
 *
 *  2. Compact text — a human-readable line format:
 *
 *     board
 *     view 0 0 1
 *     settings dots 40 4 off off global center on on
 *     next 3
 *     select "sh1" "sh2"
 *     shape "sh1" circle 100 100 80 60 0 "#D9FF66"
 *     shape "sh2" rect 200 140 120 90 45 "#66AAFF" pivot 0.25 0.5 min 10 0 max 0 100
 *
 *     - `view` is panX panY zoom.
 *     - `settings` is gridMode gridSize subGridDivisions snapToGrid snapToItems
 *       transformMode selectionPivot allowRotation allowResize (booleans as
 *       on/off).
 *     - `next` is the id counter (normalization still re-derives it past any
 *       "sh{n}" item id, so hand-written files may omit it).
 *     - `select` lists the selected ids as quoted strings (omitted when the
 *       selection is empty).
 *     - `shape` is id type x y width height rotation "color", with optional
 *       `pivot px py`, `min w h`, `max w h` groups appended only when they
 *       differ from the defaults (0.5/0.5 and 0/0).
 *
 * Both parsers adopt a state only after normalize + validate (same pipeline
 * as operations); malformed input yields { ok: false, error } with a
 * human-readable message.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2 (Serialization contracts).
 */

import { boardErrorToString } from "./error";
import { normalizeBoard } from "./normalization";
import { validateBoard } from "./validation";
import {
  DEFAULT_BOARD_SETTINGS,
  DEFAULT_SHAPE_COLOR,
  type BoardSettings,
  type BoardState,
  type BoardView,
  type ShapeGradientStop,
  type ShapeItem,
} from "./types";

// ─── Shared adoption pipeline ────────────────────────────────────────────────

type ParseResult = { ok: true; state: BoardState } | { ok: false; error: string };

/** Normalize + validate a freshly parsed state before adopting it. */
function adoptState(state: BoardState): ParseResult {
  normalizeBoard(state);
  const verr = validateBoard(state);
  if (verr) return { ok: false, error: boardErrorToString(verr) };
  return { ok: true, state };
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ─── JSON format ─────────────────────────────────────────────────────────────

const SHAPE_TYPES = ["circle", "rect", "triangle"] as const;
const GRID_MODES = ["dots", "lines", "none"] as const;
const TRANSFORM_MODES = ["global", "local"] as const;
const PIVOT_POSITIONS = [
  "center",
  "top-left", "top-center", "top-right",
  "middle-left", "middle-right",
  "bottom-left", "bottom-center", "bottom-right",
] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function readNumber(data: Record<string, unknown>, key: string, fallback?: number): number {
  const v = data[key];
  if (v === undefined) {
    if (fallback !== undefined) return fallback;
    throw new Error(`field '${key}' is required`);
  }
  if (typeof v === "number" && Number.isFinite(v)) return v;
  throw new Error(`field '${key}' must be a finite number`);
}

function readString(data: Record<string, unknown>, key: string, fallback?: string): string {
  const v = data[key];
  if (v === undefined) {
    if (fallback !== undefined) return fallback;
    throw new Error(`field '${key}' is required`);
  }
  if (typeof v === "string" && v.length > 0) return v;
  throw new Error(`field '${key}' must be a non-empty string`);
}

function readBoolean(data: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const v = data[key];
  if (v === undefined) return fallback;
  if (typeof v === "boolean") return v;
  throw new Error(`field '${key}' must be a boolean`);
}

function readEnum<T extends string>(
  data: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  fallback?: T,
): T {
  const v = data[key];
  if (v === undefined) {
    if (fallback !== undefined) return fallback;
    throw new Error(`field '${key}' is required`);
  }
  if (typeof v === "string" && (allowed as readonly string[]).includes(v)) return v as T;
  throw new Error(`field '${key}' must be one of: ${allowed.join(", ")}`);
}

function parseGradientFromJSON(v: unknown, what: string): ShapeGradientStop[] | null {
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v)) throw new Error(`field '${what}' must be an array or null`);
  return v.map((entry, i) => {
    if (!isRecord(entry)) throw new Error(`field '${what}[${i}]' must be an object`);
    return {
      position: readNumber(entry, "position"),
      color: readString(entry, "color"),
    };
  });
}

function parseItemFromJSON(data: unknown): ShapeItem {
  if (!isRecord(data)) throw new Error("shape item must be an object");
  return {
    id: readString(data, "id"),
    type: readEnum(data, "type", SHAPE_TYPES),
    x: readNumber(data, "x"),
    y: readNumber(data, "y"),
    width: readNumber(data, "width"),
    height: readNumber(data, "height"),
    rotation: readNumber(data, "rotation", 0),
    color: readString(data, "color", DEFAULT_SHAPE_COLOR),
    gradient: parseGradientFromJSON(data.gradient, "gradient"),
    pivotX: readNumber(data, "pivotX", 0.5),
    pivotY: readNumber(data, "pivotY", 0.5),
    minWidth: readNumber(data, "minWidth", 0),
    minHeight: readNumber(data, "minHeight", 0),
    maxWidth: readNumber(data, "maxWidth", 0),
    maxHeight: readNumber(data, "maxHeight", 0),
  };
}

function parseStateFromJSON(data: unknown): BoardState {
  if (!isRecord(data)) throw new Error("board state must be a JSON object");
  if (data.items !== undefined && !Array.isArray(data.items)) {
    throw new Error("field 'items' must be an array");
  }
  const items: ShapeItem[] = Array.isArray(data.items)
    ? data.items.map((it) => parseItemFromJSON(it))
    : [];
  if (data.selectedIds !== undefined && !Array.isArray(data.selectedIds)) {
    throw new Error("field 'selectedIds' must be an array");
  }
  const selectedIds: string[] = Array.isArray(data.selectedIds)
    ? data.selectedIds.map((v) => {
        if (typeof v !== "string" || v.length === 0) {
          throw new Error("field 'selectedIds' entries must be non-empty strings");
        }
        return v;
      })
    : [];
  if (data.view !== undefined && !isRecord(data.view)) {
    throw new Error("field 'view' must be an object");
  }
  const view: BoardView = isRecord(data.view)
    ? {
        panX: readNumber(data.view, "panX", 0),
        panY: readNumber(data.view, "panY", 0),
        zoom: readNumber(data.view, "zoom", 1),
      }
    : { panX: 0, panY: 0, zoom: 1 };
  if (data.settings !== undefined && !isRecord(data.settings)) {
    throw new Error("field 'settings' must be an object");
  }
  const settings: BoardSettings = isRecord(data.settings)
    ? {
        gridMode: readEnum(data.settings, "gridMode", GRID_MODES, DEFAULT_BOARD_SETTINGS.gridMode),
        gridSize: readNumber(data.settings, "gridSize", DEFAULT_BOARD_SETTINGS.gridSize),
        subGridDivisions: readNumber(data.settings, "subGridDivisions", DEFAULT_BOARD_SETTINGS.subGridDivisions),
        snapToGrid: readBoolean(data.settings, "snapToGrid", DEFAULT_BOARD_SETTINGS.snapToGrid),
        snapToItems: readBoolean(data.settings, "snapToItems", DEFAULT_BOARD_SETTINGS.snapToItems),
        transformMode: readEnum(data.settings, "transformMode", TRANSFORM_MODES, DEFAULT_BOARD_SETTINGS.transformMode),
        selectionPivot: readEnum(data.settings, "selectionPivot", PIVOT_POSITIONS, DEFAULT_BOARD_SETTINGS.selectionPivot),
        allowRotation: readBoolean(data.settings, "allowRotation", DEFAULT_BOARD_SETTINGS.allowRotation),
        allowResize: readBoolean(data.settings, "allowResize", DEFAULT_BOARD_SETTINGS.allowResize),
      }
    : { ...DEFAULT_BOARD_SETTINGS };
  const nextId = readNumber(data, "nextId", 0);
  return { items, selectedIds, view, settings, nextId };
}

/** Serialize a board state to pretty-printed JSON. */
export function boardToJson(state: BoardState): string {
  return JSON.stringify(state, null, 2);
}

/** Parse a JSON board state. Adopts only after normalize + validate. */
export function boardFromJson(text: string): ParseResult {
  try {
    const data: unknown = JSON.parse(text);
    return adoptState(parseStateFromJSON(data));
  } catch (err) {
    return { ok: false, error: errorText(err) };
  }
}

// ─── Compact text format — tokenizer (adapted from the docking env) ──────────

interface Token {
  type: "word" | "string";
  value: string;
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let str = "";
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === "\\" && i + 1 < text.length) { str += text[i + 1]; i += 2; continue; }
        str += text[i]; i++;
      }
      i++; // skip closing quote
      tokens.push({ type: "string", value: str });
      continue;
    }
    // word — read until whitespace or quote
    let word = "";
    while (i < text.length && !/[\s"']/.test(text[i])) {
      word += text[i]; i++;
    }
    if (word) tokens.push({ type: "word", value: word });
  }
  return tokens;
}

// ─── Compact text format — parser ────────────────────────────────────────────

class BoardCompactParser {
  private pos = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek(): Token | null { return this.tokens[this.pos] ?? null; }
  private next(): Token | null { return this.tokens[this.pos++] ?? null; }

  private describe(t: Token | null): string {
    return t === null ? "end of input" : `${t.type} '${t.value}'`;
  }

  private matchWord(value: string): boolean {
    const t = this.peek();
    if (t && t.type === "word" && t.value === value) { this.pos++; return true; }
    return false;
  }

  private expectString(what: string): string {
    const t = this.next();
    if (!t || t.type !== "string") throw new Error(`expected ${what} (quoted string), got ${this.describe(t)}`);
    return t.value;
  }

  private expectNumber(what: string): number {
    const t = this.next();
    if (!t || t.type !== "word") throw new Error(`expected ${what}, got ${this.describe(t)}`);
    const n = Number(t.value);
    if (!Number.isFinite(n)) throw new Error(`${what} must be a finite number, got '${t.value}'`);
    return n;
  }

  private expectOnOff(what: string): boolean {
    const t = this.next();
    if (!t || t.type !== "word") throw new Error(`expected ${what} (on/off), got ${this.describe(t)}`);
    if (t.value === "on") return true;
    if (t.value === "off") return false;
    throw new Error(`${what} must be 'on' or 'off', got '${t.value}'`);
  }

  private expectEnum<T extends string>(what: string, allowed: readonly T[]): T {
    const t = this.next();
    if (!t || t.type !== "word") throw new Error(`expected ${what}, got ${this.describe(t)}`);
    if ((allowed as readonly string[]).includes(t.value)) return t.value as T;
    throw new Error(`${what} must be one of: ${allowed.join(", ")}, got '${t.value}'`);
  }

  parseBoard(): BoardState {
    if (!this.matchWord("board")) {
      throw new Error("compact board text must start with the 'board' keyword");
    }
    let view: BoardView | null = null;
    let settings: BoardSettings | null = null;
    let nextId: number | null = null;
    let selectedIds: string[] | null = null;
    const items: ShapeItem[] = [];
    for (;;) {
      const t = this.peek();
      if (t === null) break;
      if (t.type !== "word") {
        throw new Error(`expected a section keyword, got ${this.describe(t)}`);
      }
      switch (t.value) {
        case "view": {
          if (view) throw new Error("duplicate 'view' section");
          this.pos++;
          view = {
            panX: this.expectNumber("view panX"),
            panY: this.expectNumber("view panY"),
            zoom: this.expectNumber("view zoom"),
          };
          break;
        }
        case "settings": {
          if (settings) throw new Error("duplicate 'settings' section");
          this.pos++;
          settings = {
            gridMode: this.expectEnum("settings gridMode", GRID_MODES),
            gridSize: this.expectNumber("settings gridSize"),
            subGridDivisions: this.expectNumber("settings subGridDivisions"),
            snapToGrid: this.expectOnOff("settings snapToGrid"),
            snapToItems: this.expectOnOff("settings snapToItems"),
            transformMode: this.expectEnum("settings transformMode", TRANSFORM_MODES),
            selectionPivot: this.expectEnum("settings selectionPivot", PIVOT_POSITIONS),
            allowRotation: this.expectOnOff("settings allowRotation"),
            allowResize: this.expectOnOff("settings allowResize"),
          };
          break;
        }
        case "next": {
          if (nextId !== null) throw new Error("duplicate 'next' section");
          this.pos++;
          nextId = this.expectNumber("nextId");
          break;
        }
        case "select": {
          if (selectedIds) throw new Error("duplicate 'select' section");
          this.pos++;
          const ids: string[] = [];
          for (;;) {
            const s = this.peek();
            if (s === null || s.type !== "string") break;
            ids.push(s.value);
            this.pos++;
          }
          selectedIds = ids;
          break;
        }
        case "shape": {
          this.pos++;
          items.push(this.parseShape());
          break;
        }
        default:
          throw new Error(`unknown section keyword: '${t.value}'`);
      }
    }
    return {
      items,
      selectedIds: selectedIds ?? [],
      view: view ?? { panX: 0, panY: 0, zoom: 1 },
      settings: settings ?? { ...DEFAULT_BOARD_SETTINGS },
      nextId: nextId ?? 0,
    };
  }

  /** Parse one shape line; the leading 'shape' keyword is already consumed.
   *  Optional groups after the color: `grad n (pos "color")*`, `pivot x y`,
   *  `min w h`, `max w h`. */
  private parseShape(): ShapeItem {
    const id = this.expectString("shape id");
    if (id.length === 0) throw new Error("shape id must be a non-empty string");
    const type = this.expectEnum(`shape '${id}' type`, SHAPE_TYPES);
    const x = this.expectNumber(`shape '${id}' x`);
    const y = this.expectNumber(`shape '${id}' y`);
    const width = this.expectNumber(`shape '${id}' width`);
    const height = this.expectNumber(`shape '${id}' height`);
    const rotation = this.expectNumber(`shape '${id}' rotation`);
    const color = this.expectString(`shape '${id}' color`);
    let gradient: ShapeGradientStop[] | null = null;
    let pivotX = 0.5, pivotY = 0.5;
    let minWidth = 0, minHeight = 0;
    let maxWidth = 0, maxHeight = 0;
    for (;;) {
      const t = this.peek();
      if (t === null || t.type !== "word") break;
      if (t.value === "grad") {
        this.pos++;
        const count = this.expectNumber(`shape '${id}' gradient stop count`);
        if (count < 0 || count > 64 || !Number.isInteger(count)) {
          throw new Error(`shape '${id}' gradient stop count must be a small non-negative integer`);
        }
        const stops: ShapeGradientStop[] = [];
        for (let i = 0; i < count; i++) {
          const position = this.expectNumber(`shape '${id}' gradient stop position`);
          const stopColor = this.expectString(`shape '${id}' gradient stop color`);
          stops.push({ position, color: stopColor });
        }
        gradient = stops;
      } else if (t.value === "pivot") {
        this.pos++;
        pivotX = this.expectNumber(`shape '${id}' pivotX`);
        pivotY = this.expectNumber(`shape '${id}' pivotY`);
      } else if (t.value === "min") {
        this.pos++;
        minWidth = this.expectNumber(`shape '${id}' minWidth`);
        minHeight = this.expectNumber(`shape '${id}' minHeight`);
      } else if (t.value === "max") {
        this.pos++;
        maxWidth = this.expectNumber(`shape '${id}' maxWidth`);
        maxHeight = this.expectNumber(`shape '${id}' maxHeight`);
      } else {
        break;
      }
    }
    return { id, type, x, y, width, height, rotation, color, gradient, pivotX, pivotY, minWidth, minHeight, maxWidth, maxHeight };
  }
}

// ─── Compact text format — serializer ────────────────────────────────────────

function fmt(n: number): string {
  return String(n);
}

/** Gradient positions keep 4 decimals in the compact format (readable +
 * round-trip stable for human-edited files). */
function roundStop(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function onOff(b: boolean): string {
  return b ? "on" : "off";
}

/** Quote + escape a string token (round-trips through the tokenizer). */
function quote(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Serialize a board state to the compact text format. */
export function boardToCompactString(state: BoardState): string {
  const lines: string[] = [];
  lines.push("board");
  lines.push(`view ${fmt(state.view.panX)} ${fmt(state.view.panY)} ${fmt(state.view.zoom)}`);
  const s = state.settings;
  lines.push(
    `settings ${s.gridMode} ${fmt(s.gridSize)} ${fmt(s.subGridDivisions)} ` +
    `${onOff(s.snapToGrid)} ${onOff(s.snapToItems)} ${s.transformMode} ${s.selectionPivot} ` +
    `${onOff(s.allowRotation)} ${onOff(s.allowResize)}`,
  );
  lines.push(`next ${fmt(state.nextId)}`);
  if (state.selectedIds.length > 0) {
    lines.push(`select ${state.selectedIds.map((id) => quote(id)).join(" ")}`);
  }
  for (const item of state.items) {
    let line =
      `shape ${quote(item.id)} ${item.type} ${fmt(item.x)} ${fmt(item.y)} ${fmt(item.width)} ` +
      `${fmt(item.height)} ${fmt(item.rotation)} ${quote(item.color)}`;
    if (item.gradient && item.gradient.length > 0) {
      line += ` grad ${fmt(item.gradient.length)} ${item.gradient
        .map((stop) => `${fmt(roundStop(stop.position))} ${quote(stop.color)}`)
        .join(" ")}`;
    }
    if (item.pivotX !== 0.5 || item.pivotY !== 0.5) {
      line += ` pivot ${fmt(item.pivotX)} ${fmt(item.pivotY)}`;
    }
    if (item.minWidth !== 0 || item.minHeight !== 0) {
      line += ` min ${fmt(item.minWidth)} ${fmt(item.minHeight)}`;
    }
    if (item.maxWidth !== 0 || item.maxHeight !== 0) {
      line += ` max ${fmt(item.maxWidth)} ${fmt(item.maxHeight)}`;
    }
    lines.push(line);
  }
  return lines.join("\n");
}

/** Parse a compact-text board state. Adopts only after normalize + validate. */
export function boardFromCompactString(text: string): ParseResult {
  try {
    const parser = new BoardCompactParser(tokenize(text));
    return adoptState(parser.parseBoard());
  } catch (err) {
    return { ok: false, error: errorText(err) };
  }
}
