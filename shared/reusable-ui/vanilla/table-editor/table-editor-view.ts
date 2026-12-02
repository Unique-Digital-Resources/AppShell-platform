/**
 * Reusable UI (vanilla) — Spreadsheet Table Editor view
 * ======================================================
 * Excel-grade rework of the spreadsheet editor component (a factory-function
 * component in the docking house style — closures, not a class). Mounts a
 * `.ted-root` spreadsheet — a TOOLBAR, a scrollable grid and a STATUS BAR —
 * into `host`, and returns a dispose function that releases every
 * subscription, drag session and DOM node.
 *
 * Capabilities:
 *   - RANGE SELECTION (Excel-like, component-local view state): an ANCHOR +
 *     FOCUS cell pair. Plain mousedown selects (no edit), dragging over cells
 *     extends the focus live (`document.elementFromPoint` hit testing through
 *     the house `trackMouseDrag` session), Shift+mousedown / Shift+arrows
 *     extend from the anchor, row / column / corner headers select full rows
 *     / columns / everything (Shift extends to full rows/cols), Ctrl/Cmd+A
 *     selects all. Covered cells carry `.ted-cell-selected`, the focus cell
 *     additionally `.ted-cell-active`. Delete/Backspace clears every cell of
 *     the selection with ONE coalesce key (one undo step); merge-covered
 *     cells keep their hidden data (only merge origins are written).
 *   - MERGED CELLS: rectangles from `ctx.getMerges()`; covered cells are not
 *     rendered, the ORIGIN spans (explicit `grid-row/column: n / span N`
 *     inline placement — every cell is explicitly placed on the outer grid,
 *     `.ted-row` is `display: contents`). Clicking a merged region selects
 *     its origin; editing opens in the origin only. [Merge cells] / [Unmerge]
 *     toolbar buttons (absent context methods disable the affordances; a
 *     partial overlap with an existing merge disables [Merge cells]).
 *   - CELL COLORS: `ctx.getCellColors()` tints rendered cells (inline
 *     `color-mix` background over the base card color); the toolbar palette
 *     (8 fixed data swatches + clear) writes them through `ctx.setCellColor`
 *     with ONE call per gesture, over the VISIBLE (origin) cells.
 *   - FORMULAS: a cell whose raw text starts with "=" renders its COMPUTED
 *     value (editing shows the raw text). The pure engine lives in this file
 *     (tokenizer + recursive-descent parser + evaluator): + - * / and unary
 *     -, parentheses, cell refs (A1, case-insensitive), ranges inside
 *     function args only, and SUM / AVERAGE (alias AVG) / MIN / MAX / COUNT.
 *     Errors: #VALUE! (non-numeric operand), #DIV/0!, #SYNTAX! (parse
 *     failure / unknown function / top-level range), #CYCLE! (visiting set +
 *     depth cap 32). Evaluation recurses through formula cells; results are
 *     cleaned of float dust.
 *   - STATUS BAR: the active cell reference in A1 notation (+ an "fx" mark
 *     when it holds a formula) and numeric selection statistics (Sum · Avg ·
 *     Min · Max · Count) computed from the DISPLAY values of the covered
 *     cells.
 *
 * Preserved from the previous port: inline editing (Enter commits + moves
 * down, Tab commits + moves right, Escape cancels, blur commits; one
 * coalesce key per editing session per cell), column rename (double-click)
 * and column resize (right-edge drag via trackMouseDrag, ONE commit per
 * drag), add/remove row + column affordances (the wireActionButton
 * pointerdown-then-click pattern), the full-tree rebuild on
 * `ctx.onStateChange` with the re-entrancy guard, and the editing/renaming
 * snapshot-across-rebuild logic. Editing now starts ONLY via double-click,
 * F2 or typing a printable character — a plain click selects (the old
 * click-to-edit model is gone).
 *
 * Deviations from the source (driven by the context contract):
 *   - the component is CONTEXT-DRIVEN (`TableEditorContext`) — every write
 *     goes through `ctx.setCell` / `ctx.addRow` / `ctx.removeRow` /
 *     `ctx.addColumn` / `ctx.removeColumn` / `ctx.renameColumn` /
 *     `ctx.resizeColumn` (+ the optional merge/color methods when present);
 *   - every cell write carries a COALESCE KEY minted once per editing
 *     session per cell (a new key when a different cell is entered), every
 *     resize drag carries one key, and every range-clear carries one key —
 *     one undo step per burst;
 *   - formulas, selection state, merge/color presentation and the toolbar /
 *     status bar chrome are component-owned view state computed from the
 *     context snapshot on every render.
 *
 * Architecture position: shared/reusable-ui/vanilla/table-editor (reusable
 * presentation, framework-free). Ported from the reference component
 * `src/lib/components/table-editor/table-editor.ts`.
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04 §12.
 */

import "../styles/table-editor.css";
import type { TableEditorContext, TableColumnView, TableRowView } from "./context";
import { applyStyles, cls, el, trackMouseDrag, type MouseDragSession } from "../docking/dom";

// --------------------------------------------------------------------------
// Icons (inline SVG strings, in the reference component's style)
// --------------------------------------------------------------------------

const ICON_PLUS = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 3.2v9.6M3.2 8h9.6"/></svg>`;

// --------------------------------------------------------------------------
// Constants
// --------------------------------------------------------------------------

/** Minimum column width during resize drags (source: minColWidth). */
const MIN_COL_WIDTH = 48;
/** The row-label column width (the source's rowNumbers gutter, widened to
 * host the app-supplied row labels). */
const LABEL_COL_WIDTH = 76;
/** The trailing "+" column width. */
const ADD_COL_WIDTH = 30;
/** The fixed highlight palette (DATA colors — Excel-style cell fills, not
 * UI chrome colors; applied inline per the house rule). */
const SWATCHES: ReadonlyArray<readonly [string, string]> = [
  ["#ffd43b", "yellow"],
  ["#ff8787", "red"],
  ["#a9e34b", "lime"],
  ["#63e6be", "mint"],
  ["#74c0fc", "sky"],
  ["#b197fc", "violet"],
  ["#ffa8a8", "salmon"],
  ["#fcc2d7", "pink"],
];
/** Manual double-click detection window (ms) — survives the re-renders that
 * a pointerdown-triggered commit fires (a native dblclick on a replaced
 * element would be lost). */
const DBLCLICK_MS = 500;

/** Deterministic-ish unique coalesce key (one per editing burst / drag). */
let keySeq = 0;

// ===========================================================================
// Formula engine (pure, component-evaluated)
// ===========================================================================

/** The error results a formula can produce (displayed verbatim). */
type FormulaError = "#VALUE!" | "#DIV/0!" | "#SYNTAX!" | "#CYCLE!";
/** A computed value: a number, or an error code. */
type FormulaNumber = number | FormulaError;

/** Read access to the raw cell texts by 0-based grid coordinates
 * (`null` = outside the current grid — behaves as an empty cell). */
interface FormulaEnv {
  getCellRaw(row: number, col: number): string | null;
}

/** Hard cap on evaluation recursion (self-referencing chains beyond any
 * sane spreadsheet depth read as cycles). */
const MAX_FORMULA_DEPTH = 32;

/** Is a raw cell text a formula ("=" + at least one more character)? */
function isFormulaText(raw: string): boolean {
  return raw.length > 1 && raw.charAt(0) === "=";
}

/** Parse a TRIMMED text as a plain finite number (null when not numeric). */
function numericText(t: string): number | null {
  if (t.length === 0) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Clean a computed number (kills float dust like 0.30000000000000004). */
function cleanNumber(v: number): number {
  return Math.round(v * 1e10) / 1e10;
}

/** Column letters for a 0-based column index (0=A, 25=Z, 26=AA, …). */
function colLetters(colIndex: number): string {
  let s = "";
  let n = colIndex + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** 0-based column index from column letters ("A"→0, "Z"→25, "AA"→26, …). */
function colIndexFromLetters(letters: string): number {
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    const c = letters.charCodeAt(i);
    const v = c >= 97 ? c - 97 : c - 65;
    n = n * 26 + v + 1;
  }
  return n - 1;
}

/** Build the engine's read environment over a rows snapshot. */
function makeEnv(rows: TableRowView[]): FormulaEnv {
  return {
    getCellRaw: (row, col) => rows[row]?.cells[col] ?? null,
  };
}

// ---- tokenizer -----------------------------------------------------------

type Token =
  | { t: "num"; v: number }
  | { t: "ref"; row: number; col: number }
  | { t: "name"; v: string }
  | { t: "op"; v: string };

const isDigit = (ch: string): boolean => ch >= "0" && ch <= "9";
const isAlpha = (ch: string): boolean => (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");
const isSpace = (ch: string): boolean => ch === " " || ch === "\t" || ch === "\n" || ch === "\r";

/** Tokenize the text after the leading "=" (null = lexical error). */
function tokenize(text: string): Token[] | null {
  const toks: Token[] = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const ch = text[i];
    if (isSpace(ch)) {
      i++;
      continue;
    }
    if (isDigit(ch) || (ch === "." && i + 1 < n && isDigit(text[i + 1]))) {
      let j = i + 1;
      while (j < n && (isDigit(text[j]) || text[j] === ".")) j++;
      const v = Number(text.slice(i, j));
      if (!Number.isFinite(v)) return null;
      toks.push({ t: "num", v });
      i = j;
      continue;
    }
    if (isAlpha(ch)) {
      let j = i + 1;
      while (j < n && isAlpha(text[j])) j++;
      const letters = text.slice(i, j);
      let k = j;
      while (k < n && isDigit(text[k])) k++;
      if (k > j) {
        const row = Number(text.slice(j, k)) - 1;
        if (!Number.isInteger(row) || row < 0) return null; // "A0" and friends
        toks.push({ t: "ref", row, col: colIndexFromLetters(letters) });
        i = k;
      } else {
        toks.push({ t: "name", v: letters.toUpperCase() });
        i = j;
      }
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "(" || ch === ")" || ch === ":" || ch === ",") {
      toks.push({ t: "op", v: ch });
      i++;
      continue;
    }
    return null; // unknown character
  }
  return toks;
}

// ---- parser (recursive descent over the tokens) --------------------------

type Node =
  | { k: "num"; v: number }
  | { k: "ref"; row: number; col: number }
  | { k: "neg"; a: Node }
  | { k: "bin"; op: "+" | "-" | "*" | "/"; a: Node; b: Node }
  | { k: "range"; r0: number; c0: number; r1: number; c1: number }
  | { k: "call"; name: string; args: Node[] };

/** Parse a token stream into an AST (null = syntax error). Grammar
 * (case-insensitive): expr := term (('+'|'-') term)*; term := factor
 * (('*'|'/') factor)*; factor := NUMBER | CELLREF | FUNC | '(' expr ')' |
 * '-' factor. Ranges ("A1:B3") are only valid inside function args. */
function parseFormula(toks: Token[]): Node | null {
  let pos = 0;
  const peek = (): Token | null => toks[pos] ?? null;
  const eatOp = (v: string): boolean => {
    const t = peek();
    if (t != null && t.t === "op" && t.v === v) {
      pos++;
      return true;
    }
    return false;
  };

  const parseExpr = (): Node | null => {
    let a = parseTerm();
    if (a == null) return null;
    for (;;) {
      if (eatOp("+")) {
        const b = parseTerm();
        if (b == null) return null;
        a = { k: "bin", op: "+", a, b };
      } else if (eatOp("-")) {
        const b = parseTerm();
        if (b == null) return null;
        a = { k: "bin", op: "-", a, b };
      } else {
        return a;
      }
    }
  };

  const parseTerm = (): Node | null => {
    let a = parseFactor();
    if (a == null) return null;
    for (;;) {
      if (eatOp("*")) {
        const b = parseFactor();
        if (b == null) return null;
        a = { k: "bin", op: "*", a, b };
      } else if (eatOp("/")) {
        const b = parseFactor();
        if (b == null) return null;
        a = { k: "bin", op: "/", a, b };
      } else {
        return a;
      }
    }
  };

  const parseArg = (): Node | null => {
    // a function argument: a RANGE ("A1:B3", corners in any order), or a
    // full expression (single refs and numbers included)
    const t = peek();
    const after = t != null ? toks[pos + 1] : undefined;
    const end = after != null ? toks[pos + 2] : undefined;
    if (t != null && t.t === "ref" && after != null && after.t === "op" && after.v === ":") {
      if (end == null || end.t !== "ref") return null;
      pos += 3;
      return {
        k: "range",
        r0: Math.min(t.row, end.row),
        c0: Math.min(t.col, end.col),
        r1: Math.max(t.row, end.row),
        c1: Math.max(t.col, end.col),
      };
    }
    return parseExpr();
  };

  const parseFactor = (): Node | null => {
    const t = peek();
    if (t == null) return null;
    if (t.t === "op" && t.v === "-") {
      pos++;
      const a = parseFactor();
      return a == null ? null : { k: "neg", a };
    }
    if (t.t === "op" && t.v === "(") {
      pos++;
      const e = parseExpr();
      if (e == null || !eatOp(")")) return null;
      return e;
    }
    if (t.t === "num") {
      pos++;
      return { k: "num", v: t.v };
    }
    if (t.t === "ref") {
      pos++;
      const nxt = peek();
      if (nxt != null && nxt.t === "op" && nxt.v === ":") return null; // top-level range
      return { k: "ref", row: t.row, col: t.col };
    }
    if (t.t === "name") {
      pos++;
      if (!eatOp("(")) return null;
      const args: Node[] = [];
      if (eatOp(")")) return { k: "call", name: t.v, args };
      for (;;) {
        const arg = parseArg();
        if (arg == null) return null;
        args.push(arg);
        if (eatOp(",")) continue;
        if (eatOp(")")) return { k: "call", name: t.v, args };
        return null;
      }
    }
    return null;
  };

  const root = parseExpr();
  if (root == null || pos !== toks.length) return null;
  return root;
}

// ---- evaluator ------------------------------------------------------------

/** The numeric value of a GRID CELL for arithmetic: empty (and beyond-grid)
 * cells are 0, plain numbers pass through, formula cells recurse (with the
 * shared visiting set + depth cap), any other text is #VALUE!. */
function evalCellNumber(row: number, col: number, env: FormulaEnv, visiting: Set<string>, depth: number): FormulaNumber {
  const key = `${row},${col}`;
  if (visiting.has(key)) return "#CYCLE!";
  if (depth > MAX_FORMULA_DEPTH) return "#CYCLE!";
  const raw = env.getCellRaw(row, col);
  if (raw == null) return 0; // outside the grid behaves as empty
  const t = raw.trim();
  if (t === "") return 0;
  const lit = numericText(t);
  if (lit != null) return lit;
  if (isFormulaText(t)) {
    visiting.add(key);
    const r = evalFormulaText(t.slice(1), env, visiting, depth + 1);
    visiting.delete(key);
    return r;
  }
  return "#VALUE!";
}

/** Evaluate one function call: refs/ranges flatten to their NUMERIC cells
 * (empty + non-numeric text cells are ignored; formula cells recurse and
 * their errors propagate), plain expressions contribute their value. */
function evalCall(node: Extract<Node, { k: "call" }>, env: FormulaEnv, visiting: Set<string>, depth: number): FormulaNumber {
  const nums: number[] = [];
  for (const arg of node.args) {
    if (arg.k === "ref" || arg.k === "range") {
      const r0 = arg.k === "range" ? arg.r0 : arg.row;
      const r1 = arg.k === "range" ? arg.r1 : arg.row;
      const c0 = arg.k === "range" ? arg.c0 : arg.col;
      const c1 = arg.k === "range" ? arg.c1 : arg.col;
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const raw = env.getCellRaw(r, c);
          if (raw == null) continue; // outside the grid behaves as empty
          const t = raw.trim();
          if (t === "") continue;
          const lit = numericText(t);
          if (lit != null) {
            nums.push(lit);
            continue;
          }
          if (isFormulaText(t)) {
            const v = evalCellNumber(r, c, env, visiting, depth);
            if (typeof v === "string") return v; // errors propagate
            nums.push(v);
          }
          // non-numeric text cells are ignored by the aggregates
        }
      }
    } else {
      const v = evalNode(arg, env, visiting, depth);
      if (typeof v === "string") return v;
      nums.push(v);
    }
  }
  switch (node.name) {
    case "SUM": {
      let s = 0;
      for (const v of nums) s += v;
      return s;
    }
    case "AVERAGE":
    case "AVG": {
      if (nums.length === 0) return "#DIV/0!";
      let s = 0;
      for (const v of nums) s += v;
      return s / nums.length;
    }
    case "MIN": {
      if (nums.length === 0) return 0;
      let m = nums[0];
      for (const v of nums) if (v < m) m = v;
      return m;
    }
    case "MAX": {
      if (nums.length === 0) return 0;
      let m = nums[0];
      for (const v of nums) if (v > m) m = v;
      return m;
    }
    case "COUNT":
      return nums.length;
    default:
      return "#SYNTAX!"; // unknown function name
  }
}

/** Evaluate an AST node. */
function evalNode(node: Node, env: FormulaEnv, visiting: Set<string>, depth: number): FormulaNumber {
  switch (node.k) {
    case "num":
      return node.v;
    case "ref":
      return evalCellNumber(node.row, node.col, env, visiting, depth);
    case "neg": {
      const v = evalNode(node.a, env, visiting, depth);
      return typeof v === "string" ? v : -v;
    }
    case "bin": {
      const a = evalNode(node.a, env, visiting, depth);
      if (typeof a === "string") return a;
      const b = evalNode(node.b, env, visiting, depth);
      if (typeof b === "string") return b;
      if (node.op === "+") return a + b;
      if (node.op === "-") return a - b;
      if (node.op === "*") return a * b;
      return b === 0 ? "#DIV/0!" : a / b;
    }
    case "range":
      return "#SYNTAX!"; // ranges are only valid inside function args
    case "call":
      return evalCall(node, env, visiting, depth);
  }
}

/** Parse + evaluate the text after the leading "=". */
function evalFormulaText(text: string, env: FormulaEnv, visiting: Set<string>, depth: number): FormulaNumber {
  if (depth > MAX_FORMULA_DEPTH) return "#CYCLE!";
  const toks = tokenize(text);
  if (toks == null) return "#SYNTAX!";
  const ast = parseFormula(toks);
  if (ast == null) return "#SYNTAX!";
  return evalNode(ast, env, visiting, depth);
}

/** The DISPLAY text of a cell: the computed value for formulas (errors
 * verbatim), the raw text otherwise. */
function cellDisplayText(raw: string, env: FormulaEnv): string {
  if (!isFormulaText(raw)) return raw;
  const v = evalFormulaText(raw.slice(1), env, new Set<string>(), 0);
  return typeof v === "number" ? String(cleanNumber(v)) : v;
}

// ===========================================================================
// Component
// ===========================================================================

/** One selection endpoint (a data-level cell identity). */
interface CellPos {
  rowId: string;
  colIndex: number;
}

/** The selection rectangle in 0-based grid indexes. */
interface SelRect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

/** A merged region resolved to grid indexes (clamped to the current grid). */
interface ResolvedMerge {
  /** The origin cell's rowId (the domain key). */
  rowId: string;
  /** The origin cell's column index. */
  colIndex: number;
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

/** The merge geometry for one render: the region list + a "rowIdx|colIdx" →
 * region map over every covered square (origin included). */
interface MergeModel {
  list: ResolvedMerge[];
  covering: Map<string, ResolvedMerge>;
}

export function mountTableEditor(
  ctx: TableEditorContext,
  host: HTMLElement,
): () => void {
  let disposed = false;

  // ---- local UI state (closures) ----
  /** The selection ANCHOR cell (data-level: survives re-renders). */
  let selAnchor: CellPos | null = null;
  /** The selection FOCUS (active) cell. */
  let selFocus: CellPos | null = null;
  /** The cell being edited + the live draft (survives re-renders when the
   * row + column still exist). */
  let editing: { rowId: string; colIndex: number; draft: string } | null = null;
  /** The column header being renamed + its live draft. */
  let renaming: { colIndex: number; draft: string } | null = null;
  /** The coalesce key for the current editing session (one per cell per
   * session; a new key when a different cell is entered). */
  let cellKey: string | null = null;
  let cellKeyTarget: { rowId: string; colIndex: number } | null = null;
  /** Live column widths during a resize drag (null = use ctx widths). */
  let liveWidths: number[] | null = null;
  let dragSession: MouseDragSession | null = null;
  /** Re-entrancy guard: state changes fired synchronously DURING a render
   * are deferred (renderPending) instead of recursing. */
  let rendering = false;
  let renderPending = false;
  /** The last cell pointerdown (manual double-click detection that survives
   * the re-renders a pointerdown-triggered commit fires). */
  let lastCellDown: { rowId: string; colIndex: number; t: number; dragged: boolean } | null = null;

  const mintKey = (prefix: string): string => `ted-${prefix}-${++keySeq}`;

  /** The coalesce key for (rowId, colIndex): minted on first focus of a
   * NEW cell, reused while the user keeps editing the same cell. */
  const coalesceKeyFor = (rowId: string, colIndex: number): string => {
    if (
      cellKey == null ||
      cellKeyTarget == null ||
      cellKeyTarget.rowId !== rowId ||
      cellKeyTarget.colIndex !== colIndex
    ) {
      cellKey = mintKey("cell");
      cellKeyTarget = { rowId, colIndex };
    }
    return cellKey;
  };

  // ---- persistent DOM shell ----
  const root = el("div", { class: "ted-root" });
  const scrollEl = el("div", {
    class: "ted-scroll",
    tabindex: "0",
    "aria-label": "Spreadsheet editor",
  });
  const gridEl = el("div", { class: "ted-grid", role: "grid" });
  scrollEl.appendChild(gridEl);

  // toolbar chrome (persistent — only its disabled states are repainted)
  const mergeBtn = el(
    "button",
    { type: "button", class: "ted-tool-btn", title: "Merge the selected cells into one" },
    ["Merge cells"],
  );
  const unmergeBtn = el(
    "button",
    { type: "button", class: "ted-tool-btn", title: "Split the merged cell at the active cell" },
    ["Unmerge"],
  );
  const swatchBtns: HTMLButtonElement[] = SWATCHES.map(([hex, name]) => {
    const b = el("button", {
      type: "button",
      class: "ted-swatch",
      title: `Highlight ${name}`,
      "aria-label": `Highlight ${name}`,
    });
    b.style.background = hex; // data color — inline per the house rule
    return b;
  });
  const clearSwatchBtn = el("button", {
    type: "button",
    class: cls("ted-swatch", "ted-swatch-clear"),
    title: "Clear highlight",
    "aria-label": "Clear highlight",
  });
  const toolbar = el("div", { class: "ted-toolbar", role: "toolbar", "aria-label": "Spreadsheet tools" }, [
    mergeBtn,
    unmergeBtn,
    el("div", { class: "ted-tool-sep", "aria-hidden": "true" }),
    el("div", { class: "ted-swatches" }, [...swatchBtns, clearSwatchBtn]),
    el("div", { class: "ted-tool-sep", "aria-hidden": "true" }),
    el("span", { class: "ted-tool-hint" }, ["=SUM(A1:B3) formulas supported"]),
  ]);

  // status bar chrome (persistent)
  const statusRefEl = el("span", { class: "ted-statusbar-ref" });
  const statusFxEl = el("span", { class: "ted-statusbar-fx", title: "The active cell holds a formula" }, ["fx"]);
  const statusStatsEl = el("span", { class: "ted-statusbar-stats" });
  const statusbar = el("div", { class: "ted-statusbar", role: "status" }, [
    el("div", { class: "ted-statusbar-left" }, [statusRefEl, statusFxEl]),
    el("div", { class: "ted-statusbar-right" }, [statusStatsEl]),
  ]);

  root.appendChild(toolbar);
  root.appendChild(scrollEl);
  root.appendChild(statusbar);
  host.replaceChildren(root);

  // --------------------------------------------------------------------------
  // Helpers (data access + DOM lookup)
  // --------------------------------------------------------------------------

  const findCell = (rowId: string, colIndex: number): HTMLElement | null =>
    gridEl.querySelector<HTMLElement>(
      `.ted-cell[data-row-id="${CSS.escape(rowId)}"][data-col="${colIndex}"]`,
    );

  const findHeader = (colIndex: number): HTMLElement | null =>
    gridEl.querySelector<HTMLElement>(`.ted-col-header[data-col="${colIndex}"]`);

  const cellText = (rowId: string, colIndex: number): string => {
    const row = ctx.getRows().find((r) => r.id === rowId);
    return row?.cells[colIndex] ?? "";
  };

  /** Column widths for the grid template: live drag values when a resize is
   * active, otherwise the ctx's widths (clamped to the minimum). */
  const currentWidths = (): number[] => {
    if (liveWidths) return liveWidths;
    return ctx.getColumns().map((c) => Math.max(MIN_COL_WIDTH, Math.round(c.width)));
  };

  const applyTemplate = (): void => {
    const widths = currentWidths();
    gridEl.style.gridTemplateColumns = [
      `${LABEL_COL_WIDTH}px`,
      ...widths.map((w) => `${w}px`),
      `${ADD_COL_WIDTH}px`,
    ].join(" ");
  };

  /** Wire a small affordance button (× remove, + add) that fires `act` on
   * POINTERDOWN after committing any pending edit — committing re-renders
   * the grid, which would replace the button and swallow its pending
   * click. Keyboard activation (Enter/Space) still arrives as a plain
   * click and is routed through the same path. */
  const wireActionButton = (btn: HTMLButtonElement, act: () => void): void => {
    let actedOnPointer = false;
    const run = (): void => {
      if (renaming) commitRename();
      if (editing) commitEditing();
      act();
    };
    btn.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      actedOnPointer = true;
      run();
    });
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (actedOnPointer) {
        actedOnPointer = false;
        return;
      }
      run();
    });
  };

  /** Commit any open inline editors (rename first — the source order). */
  const commitPendingEditors = (): void => {
    if (renaming) commitRename();
    if (editing) commitEditing();
  };

  // --------------------------------------------------------------------------
  // Merge geometry (resolved against the current rows/columns snapshot)
  // --------------------------------------------------------------------------

  const buildMergeModel = (rows: TableRowView[], colCount: number): MergeModel => {
    const mm: MergeModel = { list: [], covering: new Map() };
    if (!ctx.getMerges) return mm;
    for (const m of ctx.getMerges()) {
      const r0 = rows.findIndex((r) => r.id === m.rowId);
      if (r0 < 0) continue;
      if (m.colIndex < 0 || m.colIndex >= colCount) continue;
      const r1 = Math.min(rows.length - 1, r0 + Math.max(1, m.rowSpan) - 1);
      const c1 = Math.min(colCount - 1, m.colIndex + Math.max(1, m.colSpan) - 1);
      const resolved: ResolvedMerge = {
        rowId: m.rowId,
        colIndex: m.colIndex,
        r0,
        c0: m.colIndex,
        r1,
        c1,
      };
      // defensive first-wins (the domain guarantees non-overlapping regions)
      let clash = false;
      for (let r = r0; r <= r1 && !clash; r++) {
        for (let c = resolved.c0; c <= c1; c++) {
          if (mm.covering.has(`${r}|${c}`)) {
            clash = true;
            break;
          }
        }
      }
      if (clash) continue;
      mm.list.push(resolved);
      for (let r = r0; r <= r1; r++) {
        for (let c = resolved.c0; c <= c1; c++) mm.covering.set(`${r}|${c}`, resolved);
      }
    }
    return mm;
  };

  /** The ORIGIN position of a cell: merge-covered cells normalize to their
   * region's origin (covered squares have no element of their own). */
  const originPositionOf = (rowId: string, colIndex: number): CellPos => {
    const rows = ctx.getRows();
    const rIdx = rows.findIndex((r) => r.id === rowId);
    if (rIdx < 0) return { rowId, colIndex };
    const mm = buildMergeModel(rows, ctx.getColumns().length);
    const m = mm.covering.get(`${rIdx}|${colIndex}`);
    return m == null ? { rowId, colIndex } : { rowId: m.rowId, colIndex: m.c0 };
  };

  // --------------------------------------------------------------------------
  // Selection model (anchor + focus, kept across re-renders)
  // --------------------------------------------------------------------------

  /** The current selection rectangle in grid indexes (null = no selection). */
  const selectionRect = (): SelRect | null => {
    const a = selAnchor;
    const f = selFocus;
    if (a == null || f == null) return null;
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    if (rows.length === 0 || columns.length === 0) return null;
    const ra = rows.findIndex((r) => r.id === a.rowId);
    const rf = rows.findIndex((r) => r.id === f.rowId);
    if (ra < 0 || rf < 0) return null;
    const ca = Math.min(a.colIndex, columns.length - 1);
    const cf = Math.min(f.colIndex, columns.length - 1);
    return {
      r0: Math.min(ra, rf),
      r1: Math.max(ra, rf),
      c0: Math.min(ca, cf),
      c1: Math.max(ca, cf),
    };
  };

  /** TRUE when an existing merge intersects the rectangle without being
   * fully inside it (fully-inside merges are subsumed by the domain). */
  const hasPartialMergeOverlap = (mm: MergeModel, rect: SelRect): boolean =>
    mm.list.some(
      (m) =>
        m.r1 >= rect.r0 &&
        m.r0 <= rect.r1 &&
        m.c1 >= rect.c0 &&
        m.c0 <= rect.c1 &&
        !(m.r0 >= rect.r0 && m.r1 <= rect.r1 && m.c0 >= rect.c0 && m.c1 <= rect.c1),
    );

  const selectFirstCell = (): void => {
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    if (rows.length === 0 || columns.length === 0) return;
    selAnchor = { rowId: rows[0].id, colIndex: 0 };
    selFocus = { rowId: rows[0].id, colIndex: 0 };
    paintSelection();
    scrollActiveIntoView();
  };

  const selectAll = (): void => {
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    if (rows.length === 0 || columns.length === 0) return;
    selAnchor = { rowId: rows[0].id, colIndex: 0 };
    selFocus = { rowId: rows[rows.length - 1].id, colIndex: columns.length - 1 };
    paintSelection();
  };

  const scrollActiveIntoView = (): void => {
    const f = selFocus;
    if (f == null) return;
    findCell(f.rowId, f.colIndex)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  /**
   * Repaint the selection classes on the current DOM (imperative — never a
   * rebuild), then refresh the toolbar + status bar. Called after every
   * selection change and at the end of every render.
   */
  const paintSelection = (): void => {
    const rect = selectionRect();
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    const mm = buildMergeModel(rows, columns.length);

    gridEl
      .querySelectorAll(".ted-cell-selected, .ted-cell-active")
      .forEach((n) => {
        n.classList.remove("ted-cell-selected", "ted-cell-active");
        n.removeAttribute("aria-selected");
      });
    gridEl
      .querySelectorAll(".ted-row-header-selected, .ted-col-header-selected")
      .forEach((n) => n.classList.remove("ted-row-header-selected", "ted-col-header-selected"));

    if (rect != null) {
      // every RENDERED cell whose extent (merge spans included) intersects
      // the rectangle is selected
      gridEl.querySelectorAll<HTMLElement>(".ted-cell").forEach((cellEl) => {
        const r = Number(cellEl.dataset.row);
        const c = Number(cellEl.dataset.col);
        if (!Number.isFinite(r) || !Number.isFinite(c)) return;
        const m = mm.covering.get(`${r}|${c}`);
        const er1 = m != null ? m.r1 : r;
        const ec1 = m != null ? m.c1 : c;
        if (er1 >= rect.r0 && r <= rect.r1 && ec1 >= rect.c0 && c <= rect.c1) {
          cellEl.classList.add("ted-cell-selected");
          cellEl.setAttribute("aria-selected", "true");
        }
      });
      // the active cell = the FOCUS position's merge ORIGIN element
      const f = selFocus;
      if (f != null) {
        const rf = rows.findIndex((rw) => rw.id === f.rowId);
        if (rf >= 0) {
          const cf = Math.min(f.colIndex, columns.length - 1);
          const m = mm.covering.get(`${rf}|${cf}`);
          const ar = m != null ? m.r0 : rf;
          const ac = m != null ? m.c0 : cf;
          const activeEl = gridEl.querySelector<HTMLElement>(
            `.ted-cell[data-row="${ar}"][data-col="${ac}"]`,
          );
          activeEl?.classList.add("ted-cell-selected", "ted-cell-active");
        }
      }
      // full-row / full-column selected headers
      const fullCols = rect.c0 === 0 && rect.c1 === columns.length - 1;
      if (fullCols) {
        gridEl.querySelectorAll<HTMLElement>(".ted-row-header").forEach((h) => {
          const r = Number(h.dataset.row);
          if (Number.isFinite(r) && r >= rect.r0 && r <= rect.r1) {
            h.classList.add("ted-row-header-selected");
          }
        });
      }
      const fullRows = rect.r0 === 0 && rect.r1 === rows.length - 1;
      if (fullRows) {
        gridEl.querySelectorAll<HTMLElement>(".ted-col-header").forEach((h) => {
          const c = Number(h.dataset.col);
          if (Number.isFinite(c) && c >= rect.c0 && c <= rect.c1) {
            h.classList.add("ted-col-header-selected");
          }
        });
      }
    }

    updateToolbar(mm, rect);
    updateStatusbar(mm, rect);
  };

  /**
   * The next focus position when moving by (dr, dc): merge-COVERED squares
   * are skipped (navigation lands on merge origins or the first free cell
   * past the region, Excel-style); running off the grid inside a merge
   * falls back to the region's origin.
   */
  const resolveNavTarget = (
    fromR: number,
    fromC: number,
    dr: number,
    dc: number,
    rowCount: number,
    colCount: number,
    mm: MergeModel,
  ): { r: number; c: number } | null => {
    let r = fromR + dr;
    let c = fromC + dc;
    if (r < 0 || r >= rowCount || c < 0 || c >= colCount) return null;
    for (;;) {
      const m = mm.covering.get(`${r}|${c}`);
      if (m == null || (m.r0 === r && m.c0 === c)) return { r, c };
      r += dr;
      c += dc;
      if (r < 0 || r >= rowCount || c < 0 || c >= colCount) {
        return { r: m.r0, c: m.c0 }; // edge reached inside the region
      }
    }
  };

  /** Move the FOCUS by (dr, dc), clamped; `extend` keeps the anchor
   * (Shift+arrows), otherwise the selection collapses to the new focus. */
  const moveFocus = (dr: number, dc: number, extend: boolean): void => {
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    if (rows.length === 0 || columns.length === 0) return;
    const f = selFocus;
    if (f == null) {
      selectFirstCell();
      return;
    }
    const rf = rows.findIndex((r) => r.id === f.rowId);
    if (rf < 0) {
      selectFirstCell();
      return;
    }
    const cf = Math.min(f.colIndex, columns.length - 1);
    const mm = buildMergeModel(rows, columns.length);
    const target = resolveNavTarget(rf, cf, dr, dc, rows.length, columns.length, mm);
    if (target == null) return; // already at the edge
    const pos: CellPos = { rowId: rows[target.r].id, colIndex: target.c };
    selFocus = pos;
    if (!extend) selAnchor = { rowId: pos.rowId, colIndex: pos.colIndex };
    paintSelection();
    scrollActiveIntoView();
  };

  /** Home: column 0 of the current row (extend with Shift). */
  const moveHome = (extend: boolean): void => {
    const rows = ctx.getRows();
    const f = selFocus;
    if (f == null) {
      selectFirstCell();
      return;
    }
    const rIdx = rows.findIndex((r) => r.id === f.rowId);
    if (rIdx < 0) {
      selectFirstCell();
      return;
    }
    selFocus = { rowId: rows[rIdx].id, colIndex: 0 };
    if (!extend) selAnchor = { rowId: rows[rIdx].id, colIndex: 0 };
    paintSelection();
    scrollActiveIntoView();
  };

  /** Clear every cell of the current selection with ONE coalesce key (one
   * undo step). Merge-covered cells keep their hidden data — only merge
   * ORIGIN cells are written. Returns false when there is no selection. */
  const clearSelectionCells = (): boolean => {
    const rect = selectionRect();
    if (rect == null) return false;
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    const mm = buildMergeModel(rows, columns.length);
    const key = mintKey("clear");
    for (let r = rect.r0; r <= rect.r1; r++) {
      const row = rows[r];
      if (row == null) continue;
      for (let c = rect.c0; c <= rect.c1; c++) {
        const m = mm.covering.get(`${r}|${c}`);
        if (m != null && (m.r0 !== r || m.c0 !== c)) continue; // merge-covered
        ctx.setCell(row.id, c, "", key);
      }
    }
    return true;
  };

  // --------------------------------------------------------------------------
  // Cell editing (inline input — double-click / F2 / printable char)
  // --------------------------------------------------------------------------

  /** Put the inline edit input into a cell. `selectText` = fresh session
   * (select all, like the source); a re-render reopen keeps the caret at
   * the end so ongoing typing is not wiped. */
  const openCellInput = (
    rowId: string,
    colIndex: number,
    value: string,
    selectText: boolean,
  ): void => {
    const cellEl = findCell(rowId, colIndex);
    if (!cellEl) {
      editing = null;
      return;
    }
    cellEl.classList.add("ted-cell-editing");
    const input = el("input", {
      class: "ted-cell-input",
      type: "text",
      "aria-label": `Edit cell, row ${rowId}, column ${colIndex + 1}`,
    });
    input.value = value;
    // clicks inside the input (carets, text selection drags) must not hit
    // the cell's pointerdown → selection handler
    input.addEventListener("pointerdown", (e) => e.stopPropagation());
    input.addEventListener("input", () => {
      if (editing) editing.draft = input.value;
    });
    input.addEventListener("keydown", onInputKeydown);
    input.addEventListener("blur", onInputBlur);
    cellEl.replaceChildren(input);
    input.focus();
    if (selectText) {
      input.select();
    } else {
      const end = input.value.length;
      input.setSelectionRange(end, end);
    }
  };

  const startEditing = (rowId: string, colIndex: number): void => {
    const cellEl = findCell(rowId, colIndex);
    if (!cellEl) return;
    const value = cellText(rowId, colIndex);
    editing = { rowId, colIndex, draft: value };
    coalesceKeyFor(rowId, colIndex); // mint the session key on focus
    openCellInput(rowId, colIndex, value, true);
  };

  /** Commit the current edit: ONE setCell with the session's coalesce key.
   * Ends editing BEFORE the ctx call so synchronous re-renders (fired from
   * inside setCell) never reopen the input. */
  const commitEditing = (): void => {
    const edit = editing;
    if (!edit) return;
    const input = gridEl.querySelector<HTMLInputElement>(".ted-cell-input");
    const value = input ? input.value : edit.draft;
    editing = null;
    ctx.setCell(edit.rowId, edit.colIndex, value, coalesceKeyFor(edit.rowId, edit.colIndex));
    // optimistic restore (covers apps that notify asynchronously) — formula
    // cells show their computed display text
    const cellEl = findCell(edit.rowId, edit.colIndex);
    if (cellEl) {
      cellEl.classList.remove("ted-cell-editing");
      cellEl.replaceChildren();
      cellEl.textContent = cellDisplayText(value, makeEnv(ctx.getRows()));
    }
    scrollEl.focus({ preventScroll: true });
  };

  /** Cancel the current edit: the ctx value wins, no setCell. */
  const cancelEditing = (): void => {
    const edit = editing;
    if (!edit) return;
    editing = null;
    const cellEl = findCell(edit.rowId, edit.colIndex);
    if (cellEl) {
      cellEl.classList.remove("ted-cell-editing");
      cellEl.replaceChildren();
      cellEl.textContent = cellDisplayText(
        cellText(edit.rowId, edit.colIndex),
        makeEnv(ctx.getRows()),
      );
    }
    scrollEl.focus({ preventScroll: true });
  };

  const onInputKeydown = (e: KeyboardEvent): void => {
    if (!editing) return;
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      // Enter/Shift+Enter → next/prev ROW; Tab/Shift+Tab → next/prev COLUMN
      const dRow = e.key === "Enter" ? (e.shiftKey ? -1 : 1) : 0;
      const dCol = e.key === "Tab" ? (e.shiftKey ? -1 : 1) : 0;
      commitEditing();
      moveFocus(dRow, dCol, false);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancelEditing();
    }
  };

  const onInputBlur = (): void => {
    // focus lost to anything that did not already commit/cancel (e.g. a
    // click on a header) → commit; programmatic ends nulled `editing` first
    if (editing) commitEditing();
  };

  /** Pointer on a data cell: commit any pending edit, SELECT (the old
   * click-to-edit model is gone — editing starts on double-click only),
   * extend with Shift, then run a range-extension drag session. Handled on
   * POINTERDOWN (before the input's blur) so the click target survives the
   * re-render that committing may trigger synchronously. */
  const onCellPointerDown = (e: PointerEvent, rowId: string, colIndex: number): void => {
    if (e.button !== 0) return;
    if (editing && editing.rowId === rowId && editing.colIndex === colIndex) return;
    commitPendingEditors(); // may re-render synchronously — state survives
    scrollEl.focus({ preventScroll: true });

    // manual double-click detection (a native dblclick would be lost when
    // the first click's commit replaced the cell element)
    const now = Date.now();
    const isDouble =
      lastCellDown != null &&
      lastCellDown.rowId === rowId &&
      lastCellDown.colIndex === colIndex &&
      !lastCellDown.dragged &&
      now - lastCellDown.t < DBLCLICK_MS;
    lastCellDown = { rowId, colIndex, t: now, dragged: false };

    // covered cells have no element of their own, but resolve anyway (the
    // position may be covered after a concurrent data change)
    const origin = originPositionOf(rowId, colIndex);
    if (isDouble) {
      startEditing(origin.rowId, origin.colIndex);
      return;
    }
    if (e.shiftKey && selAnchor != null) {
      selFocus = { rowId: origin.rowId, colIndex: origin.colIndex };
    } else {
      selAnchor = { rowId: origin.rowId, colIndex: origin.colIndex };
      selFocus = { rowId: origin.rowId, colIndex: origin.colIndex };
    }
    paintSelection();
    beginCellDrag();
  };

  /** Range-extension drag: the anchor stays fixed while the pointer is
   * held; every mousemove hit-tests the document under the pointer and
   * moves the FOCUS to that cell's merge origin. */
  const beginCellDrag = (): void => {
    dragSession?.cancel();
    dragSession = trackMouseDrag({
      move: (ev) => {
        const hit = document.elementFromPoint(ev.clientX, ev.clientY);
        const cellEl =
          hit instanceof Element && gridEl.contains(hit)
            ? (hit.closest(".ted-cell") as HTMLElement | null)
            : null;
        if (!cellEl || !gridEl.contains(cellEl)) return;
        const rowId = cellEl.dataset.rowId;
        const col = Number(cellEl.dataset.col);
        if (rowId == null || !Number.isFinite(col)) return;
        const origin = originPositionOf(rowId, col);
        const f = selFocus;
        if (f != null && f.rowId === origin.rowId && f.colIndex === origin.colIndex) return;
        if (lastCellDown != null) lastCellDown.dragged = true; // not a dblclick
        selFocus = { rowId: origin.rowId, colIndex: origin.colIndex };
        paintSelection();
      },
      end: () => {
        dragSession = null;
      },
    });
  };

  // --------------------------------------------------------------------------
  // Header / corner pointer selection (full rows / columns / everything)
  // --------------------------------------------------------------------------

  const onCornerPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    commitPendingEditors();
    scrollEl.focus({ preventScroll: true });
    selectAll();
  };

  const onRowHeaderPointerDown = (e: PointerEvent, rowId: string): void => {
    if (e.button !== 0) return;
    commitPendingEditors();
    scrollEl.focus({ preventScroll: true });
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    const rIdx = rows.findIndex((r) => r.id === rowId);
    if (rIdx < 0 || rows.length === 0 || columns.length === 0) return;
    const a = selAnchor;
    if (e.shiftKey && a != null) {
      // extend to FULL rows between the anchor's row and this one
      const ra = rows.findIndex((r) => r.id === a.rowId);
      if (ra >= 0) {
        const lo = Math.min(ra, rIdx);
        const hi = Math.max(ra, rIdx);
        selAnchor = { rowId: rows[lo].id, colIndex: 0 };
        selFocus = { rowId: rows[hi].id, colIndex: columns.length - 1 };
        paintSelection();
        return;
      }
    }
    selAnchor = { rowId, colIndex: 0 };
    selFocus = { rowId, colIndex: columns.length - 1 };
    paintSelection();
  };

  const onColHeaderPointerDown = (e: PointerEvent, colIndex: number): void => {
    if (e.button !== 0) return;
    commitPendingEditors();
    scrollEl.focus({ preventScroll: true });
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    if (rows.length === 0 || colIndex < 0 || colIndex >= columns.length) return;
    const a = selAnchor;
    if (e.shiftKey && a != null) {
      // extend to FULL columns between the anchor's column and this one
      const ca = Math.min(a.colIndex, columns.length - 1);
      selAnchor = { rowId: rows[0].id, colIndex: Math.min(ca, colIndex) };
      selFocus = { rowId: rows[rows.length - 1].id, colIndex: Math.max(ca, colIndex) };
    } else {
      selAnchor = { rowId: rows[0].id, colIndex };
      selFocus = { rowId: rows[rows.length - 1].id, colIndex };
    }
    paintSelection();
  };

  // --------------------------------------------------------------------------
  // Toolbar + status bar state
  // --------------------------------------------------------------------------

  /** Merge the current selection rectangle (one domain write). */
  const doMerge = (): void => {
    const rect = selectionRect();
    if (rect == null || ctx.mergeCells == null) return;
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    const mm = buildMergeModel(rows, columns.length);
    if (hasPartialMergeOverlap(mm, rect)) return; // guarded — button disabled
    const origin = rows[rect.r0];
    if (origin == null) return;
    ctx.mergeCells(origin.id, rect.c0, rect.r1 - rect.r0 + 1, rect.c1 - rect.c0 + 1);
    // collapse the selection onto the merged origin
    selAnchor = { rowId: origin.id, colIndex: rect.c0 };
    selFocus = { rowId: origin.id, colIndex: rect.c0 };
    paintSelection();
  };

  /** Dissolve the merged region containing the active cell (one write). */
  const doUnmerge = (): void => {
    const f = selFocus;
    if (f == null || ctx.unmergeCells == null) return;
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    const rf = rows.findIndex((r) => r.id === f.rowId);
    if (rf < 0 || columns.length === 0) return;
    const mm = buildMergeModel(rows, columns.length);
    const m = mm.covering.get(`${rf}|${Math.min(f.colIndex, columns.length - 1)}`);
    if (m == null) return;
    ctx.unmergeCells(m.rowId, m.c0);
  };

  /** Tint (color) or clear (null) every VISIBLE (origin) cell of the
   * selection — ONE write. */
  const applyCellColor = (color: string | null): void => {
    const rect = selectionRect();
    if (rect == null || ctx.setCellColor == null) return;
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    const mm = buildMergeModel(rows, columns.length);
    const cells: Array<{ rowId: string; colIndex: number }> = [];
    for (let r = rect.r0; r <= rect.r1; r++) {
      const row = rows[r];
      if (row == null) continue;
      for (let c = rect.c0; c <= rect.c1; c++) {
        const m = mm.covering.get(`${r}|${c}`);
        if (m != null && (m.r0 !== r || m.c0 !== c)) continue; // covered
        cells.push({ rowId: row.id, colIndex: c });
      }
    }
    if (cells.length > 0) ctx.setCellColor(cells, color);
  };

  /** Wire a persistent toolbar control: commit pending editors, run the
   * action, hand the keys back to the viewport. */
  const wireToolButton = (btn: HTMLButtonElement, act: () => void): void => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      commitPendingEditors();
      act();
      scrollEl.focus({ preventScroll: true });
    });
  };

  wireToolButton(mergeBtn, doMerge);
  wireToolButton(unmergeBtn, doUnmerge);
  for (let i = 0; i < swatchBtns.length; i++) {
    const hex = SWATCHES[i][0];
    wireToolButton(swatchBtns[i], () => applyCellColor(hex));
  }
  wireToolButton(clearSwatchBtn, () => applyCellColor(null));

  const updateToolbar = (mm: MergeModel, rect: SelRect | null): void => {
    const cellCount = rect == null ? 0 : (rect.r1 - rect.r0 + 1) * (rect.c1 - rect.c0 + 1);
    // [Merge cells]: ≥2 covered cells, and no existing merge partially
    // overlapping the rectangle (fully-inside merges are subsumed)
    mergeBtn.disabled =
      ctx.mergeCells == null ||
      rect == null ||
      cellCount < 2 ||
      hasPartialMergeOverlap(mm, rect);
    // [Unmerge]: the active cell is inside (origin or covered) a merge
    let activeMerge = false;
    const f = selFocus;
    if (f != null && ctx.unmergeCells != null) {
      const rows = ctx.getRows();
      const columns = ctx.getColumns();
      const rf = rows.findIndex((r) => r.id === f.rowId);
      if (rf >= 0 && columns.length > 0) {
        activeMerge = mm.covering.has(`${rf}|${Math.min(f.colIndex, columns.length - 1)}`);
      }
    }
    unmergeBtn.disabled = !activeMerge;
    // swatches: a selection is required (and the context must support it)
    const swatchOn = ctx.setCellColor != null && rect != null;
    for (const b of swatchBtns) b.disabled = !swatchOn;
    clearSwatchBtn.disabled = !swatchOn;
  };

  const updateStatusbar = (mm: MergeModel, rect: SelRect | null): void => {
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    // left: the active cell reference in A1 notation (+ fx for formulas)
    const f = selFocus;
    let refText = "";
    let showFx = false;
    if (f != null && rows.length > 0 && columns.length > 0) {
      const rf = rows.findIndex((r) => r.id === f.rowId);
      if (rf >= 0) {
        const cf = Math.min(f.colIndex, columns.length - 1);
        const m = mm.covering.get(`${rf}|${cf}`);
        const ar = m != null ? m.r0 : rf;
        const ac = m != null ? m.c0 : cf;
        refText = colLetters(ac) + String(ar + 1);
        const originRow = rows[ar];
        showFx = originRow != null && isFormulaText(originRow.cells[ac] ?? "");
      }
    }
    statusRefEl.textContent = refText;
    statusFxEl.style.display = showFx ? "" : "none";
    // right: selection statistics over the DISPLAY values of the covered
    // cells (merge-covered cells are hidden — their data does not count)
    let statsText = "";
    if (rect != null) {
      const env = makeEnv(rows);
      const displays: string[] = [];
      for (let r = rect.r0; r <= rect.r1; r++) {
        const row = rows[r];
        if (row == null) continue;
        for (let c = rect.c0; c <= rect.c1; c++) {
          const m = mm.covering.get(`${r}|${c}`);
          if (m != null && (m.r0 !== r || m.c0 !== c)) continue; // covered
          displays.push(cellDisplayText(row.cells[c] ?? "", env));
        }
      }
      if (displays.length === 1) {
        statsText = displays[0] === "" ? "Empty" : displays[0];
      } else {
        const nums: number[] = [];
        for (const d of displays) {
          const n = numericText(d.trim());
          if (n != null) nums.push(n);
        }
        if (nums.length === 0) {
          statsText = `${displays.length} cells selected`;
        } else {
          let sum = 0;
          let min = nums[0];
          let max = nums[0];
          for (const v of nums) {
            sum += v;
            if (v < min) min = v;
            if (v > max) max = v;
          }
          statsText =
            `Sum ${cleanNumber(sum)} \u00b7 Avg ${cleanNumber(sum / nums.length)}` +
            ` \u00b7 Min ${cleanNumber(min)} \u00b7 Max ${cleanNumber(max)}` +
            ` \u00b7 Count ${nums.length}`;
        }
      }
    }
    statusStatsEl.textContent = statsText;
  };

  // --------------------------------------------------------------------------
  // Column rename (double-click the header label)
  // --------------------------------------------------------------------------

  const openRenameInput = (colIndex: number, value: string, selectText: boolean): void => {
    const header = findHeader(colIndex);
    if (!header) {
      renaming = null;
      return;
    }
    const labelEl = header.querySelector<HTMLElement>(".ted-col-label");
    if (!labelEl) {
      renaming = null;
      return;
    }
    const input = el("input", {
      class: "ted-col-rename",
      type: "text",
      "aria-label": "Rename column",
    });
    input.value = value;
    input.addEventListener("pointerdown", (e) => e.stopPropagation());
    input.addEventListener("input", () => {
      if (renaming) renaming.draft = input.value;
    });
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        commitRename();
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancelRename();
      }
    });
    input.addEventListener("blur", () => {
      if (renaming) commitRename();
    });
    labelEl.replaceWith(input);
    input.focus();
    if (selectText) input.select();
  };

  const startRename = (colIndex: number): void => {
    if (renaming) {
      if (renaming.colIndex === colIndex) return;
      commitRename();
    }
    const col = ctx.getColumns()[colIndex];
    if (!col) return;
    renaming = { colIndex, draft: col.label };
    openRenameInput(colIndex, col.label, true);
  };

  const commitRename = (): void => {
    const rn = renaming;
    if (!rn) return;
    const input = gridEl.querySelector<HTMLInputElement>(".ted-col-rename");
    const value = (input ? input.value : rn.draft).trim();
    renaming = null;
    const col = ctx.getColumns()[rn.colIndex];
    if (col && value.length > 0 && value !== col.label) {
      ctx.renameColumn(rn.colIndex, value);
      // optimistic label restore for asynchronous notifiers
      const header = findHeader(rn.colIndex);
      header
        ?.querySelector(".ted-col-rename")
        ?.replaceWith(el("span", { class: "ted-col-label" }, [value]));
    } else {
      restoreRenameLabel(rn.colIndex);
    }
    scrollEl.focus({ preventScroll: true });
  };

  const cancelRename = (): void => {
    const rn = renaming;
    if (!rn) return;
    renaming = null;
    restoreRenameLabel(rn.colIndex);
    scrollEl.focus({ preventScroll: true });
  };

  const restoreRenameLabel = (colIndex: number): void => {
    const header = findHeader(colIndex);
    const col = ctx.getColumns()[colIndex];
    header
      ?.querySelector(".ted-col-rename")
      ?.replaceWith(el("span", { class: "ted-col-label" }, [col?.label ?? ""]));
  };

  // --------------------------------------------------------------------------
  // Column resize (drag the header's right edge — trackMouseDrag)
  // --------------------------------------------------------------------------

  const startResize = (e: PointerEvent, colIndex: number): void => {
    e.stopPropagation();
    e.preventDefault();
    const columns = ctx.getColumns();
    if (colIndex < 0 || colIndex >= columns.length) return;
    const startX = e.clientX;
    const startWidth = Math.max(MIN_COL_WIDTH, Math.round(columns[colIndex].width));
    let width = startWidth;
    const dragKey = mintKey("resize"); // ONE coalesce key per drag
    liveWidths = currentWidths();
    root.classList.add("ted-resizing");
    dragSession?.cancel();
    dragSession = trackMouseDrag({
      move: (ev) => {
        width = Math.max(MIN_COL_WIDTH, startWidth + (ev.clientX - startX));
        const lw = liveWidths;
        if (lw) {
          lw[colIndex] = Math.round(width);
          applyTemplate();
        }
      },
      end: (reason) => {
        dragSession = null;
        root.classList.remove("ted-resizing");
        liveWidths = null;
        // a "cancel" (programmatic end) discards the gesture; every real
        // end (mouseup, lost pointer, blur) commits ONE resize
        if (reason !== "cancel") {
          ctx.resizeColumn(colIndex, Math.round(width), dragKey);
          applyTemplate();
        } else {
          applyTemplate();
        }
      },
    });
  };

  // --------------------------------------------------------------------------
  // Rendering (full tree rebuild on ctx.onStateChange)
  // --------------------------------------------------------------------------

  const renderColHeader = (col: TableColumnView, colIndex: number): HTMLElement => {
    const header = el("div", {
      class: "ted-col-header",
      role: "columnheader",
      "data-col": String(colIndex),
      title: `${col.label} — double-click to rename, drag the right edge to resize`,
    });
    applyStyles(header, { gridRow: "1", gridColumn: String(colIndex + 2) });
    header.appendChild(el("span", { class: "ted-col-label" }, [col.label]));
    const remove = el("button", {
      type: "button",
      class: "ted-col-x",
      title: "Remove column",
      "aria-label": `Remove column ${col.label}`,
    }, ["×"]);
    wireActionButton(remove, () => ctx.removeColumn(colIndex));
    header.appendChild(remove);
    const handle = el("div", {
      class: "ted-resize-handle",
      title: "Resize column",
      role: "separator",
      "aria-orientation": "vertical",
      "aria-label": `Resize column ${col.label}`,
    });
    handle.addEventListener("pointerdown", (e) => {
      if (e.button === 0) startResize(e, colIndex);
    });
    header.appendChild(handle);
    header.addEventListener("pointerdown", (e) => onColHeaderPointerDown(e, colIndex));
    header.addEventListener("dblclick", (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(".ted-resize-handle") || target?.closest(".ted-col-x")) return;
      startRename(colIndex);
    });
    return header;
  };

  const renderRowHeader = (row: TableRowView, rowIdx: number): HTMLElement => {
    const rh = el("div", {
      class: "ted-row-header",
      role: "rowheader",
      "data-row-id": row.id,
      "data-row": String(rowIdx),
      title: row.label,
    });
    applyStyles(rh, { gridRow: String(rowIdx + 2), gridColumn: "1" });
    rh.appendChild(el("span", { class: "ted-row-label" }, [row.label]));
    const remove = el("button", {
      type: "button",
      class: "ted-row-x",
      title: "Remove row",
      "aria-label": `Remove row ${row.label}`,
    }, ["×"]);
    wireActionButton(remove, () => ctx.removeRow(row.id));
    rh.appendChild(remove);
    rh.addEventListener("pointerdown", (e) => onRowHeaderPointerDown(e, row.id));
    return rh;
  };

  const renderGrid = (): void => {
    const columns = ctx.getColumns();
    const rows = ctx.getRows();
    const mm = buildMergeModel(rows, columns.length);
    const colors = ctx.getCellColors?.() ?? {};
    const env = makeEnv(rows);

    // Capture gesture-local state before tearing down the DOM: removing a
    // focused input fires blur synchronously, and that blur must NOT
    // commit (the state is nulled first, reopened on the fresh tree).
    const editingSnapshot = editing;
    const renamingSnapshot = renaming;
    editing = null;
    renaming = null;

    // Reconcile the captured state against the fresh data — keep it ONLY
    // when trivially safe (row + column still exist).
    const rowExists = (rowId: string): boolean => rows.some((r) => r.id === rowId);
    const a = selAnchor;
    if (a != null && (!rowExists(a.rowId) || a.colIndex >= columns.length)) selAnchor = null;
    const f = selFocus;
    if (f != null && (!rowExists(f.rowId) || f.colIndex >= columns.length)) selFocus = null;
    if (selAnchor != null && selFocus == null) selFocus = { ...selAnchor };
    if (selAnchor == null && selFocus != null) selAnchor = { ...selFocus };
    if (
      editingSnapshot &&
      rowExists(editingSnapshot.rowId) &&
      editingSnapshot.colIndex < columns.length
    ) {
      editing = editingSnapshot;
    } else if (editingSnapshot) {
      cellKeyTarget = null; // the session's cell is gone — force a fresh key
    }
    if (renamingSnapshot && renamingSnapshot.colIndex < columns.length) {
      renaming = renamingSnapshot;
    }

    gridEl.replaceChildren();
    applyTemplate();

    // header row (grid row 1): corner | column headers | "+" column — every
    // cell is EXPLICITLY placed so merge spans in the body can never shift
    // the auto-placement cursor
    const headerRow = el("div", { class: "ted-row", role: "row" });
    const corner = el("div", { class: "ted-corner", role: "columnheader", title: "Select all" }, ["#"]);
    applyStyles(corner, { gridRow: "1", gridColumn: "1" });
    corner.addEventListener("pointerdown", onCornerPointerDown);
    headerRow.appendChild(corner);
    columns.forEach((col, i) => headerRow.appendChild(renderColHeader(col, i)));
    const addColCell = el("div", { class: "ted-col-add", role: "columnheader" });
    applyStyles(addColCell, { gridRow: "1", gridColumn: String(columns.length + 2) });
    const addColBtn = el("button", {
      type: "button",
      class: "ted-col-add-btn",
      title: "Add column",
      "aria-label": "Add column",
    });
    addColBtn.innerHTML = ICON_PLUS;
    wireActionButton(addColBtn, () =>
      ctx.addColumn(null, `Column ${ctx.getColumns().length + 1}`),
    );
    addColCell.appendChild(addColBtn);
    headerRow.appendChild(addColCell);
    gridEl.appendChild(headerRow);

    // body rows (grid rows 2..): row label | cells | pad under the "+"
    rows.forEach((row, rowIdx) => {
      const rowWrap = el("div", { class: "ted-row", role: "row" });
      rowWrap.appendChild(renderRowHeader(row, rowIdx));
      columns.forEach((_, colIdx) => {
        const m = mm.covering.get(`${rowIdx}|${colIdx}`);
        if (m != null && (m.r0 !== rowIdx || m.c0 !== colIdx)) return; // covered — not rendered
        const spanR = m != null ? m.r1 - m.r0 + 1 : 1;
        const spanC = m != null ? m.c1 - m.c0 + 1 : 1;
        const merged = spanR > 1 || spanC > 1;
        const raw = row.cells[colIdx] ?? "";
        let display = raw;
        let formulaError = false;
        if (isFormulaText(raw)) {
          const v = evalFormulaText(raw.slice(1), env, new Set<string>(), 0);
          display = typeof v === "number" ? String(cleanNumber(v)) : v;
          formulaError = typeof v === "string";
        }
        const cell = el("div", {
          class: cls(
            "ted-cell",
            rowIdx % 2 === 1 && "ted-cell-alt",
            merged && "ted-cell-merged",
            isFormulaText(raw) && "ted-cell-formula",
            formulaError && "ted-cell-formula-error",
          ),
          role: "gridcell",
          "data-row-id": row.id,
          "data-row": String(rowIdx),
          "data-col": String(colIdx),
        });
        cell.textContent = display;
        const placement: Record<string, string> = {
          gridRow: merged ? `${rowIdx + 2} / span ${spanR}` : String(rowIdx + 2),
          gridColumn: merged ? `${colIdx + 2} / span ${spanC}` : String(colIdx + 2),
        };
        const color = colors[`${row.id}|${colIdx}`];
        if (color != null) {
          // data tint — translucent so zebra + selection still read on top
          placement.background = `color-mix(in srgb, ${color} 55%, var(--dock-bg))`;
        }
        applyStyles(cell, placement);
        cell.addEventListener("pointerdown", (e) => onCellPointerDown(e, row.id, colIdx));
        rowWrap.appendChild(cell);
      });
      const pad = el("div", { class: "ted-pad", "aria-hidden": "true" });
      applyStyles(pad, { gridRow: String(rowIdx + 2), gridColumn: String(columns.length + 2) });
      rowWrap.appendChild(pad);
      gridEl.appendChild(rowWrap);
    });

    // explicit placement keeps the trailing rows deterministic
    if (rows.length === 0) {
      const empty = el(
        "div",
        { class: "ted-empty" },
        [
          columns.length === 0
            ? "No columns and no rows — add a column to begin."
            : "No rows yet — add one below.",
        ],
      );
      applyStyles(empty, { gridRow: "2" });
      gridEl.appendChild(empty);
    }

    // bottom "+ Add row"
    const addRowBtn = el(
      "button",
      { type: "button", class: "ted-row-add", title: "Add row", "aria-label": "Add row" },
      ["+ Add row"],
    );
    applyStyles(addRowBtn, { gridRow: String(rows.length + 2) });
    wireActionButton(addRowBtn, () => ctx.addRow(null));
    gridEl.appendChild(addRowBtn);

    // reopen editors on the fresh tree (draft preserved)
    if (editing) openCellInput(editing.rowId, editing.colIndex, editing.draft, false);
    if (renaming) openRenameInput(renaming.colIndex, renaming.draft, false);

    // repaint the selection classes + chrome on the fresh tree
    paintSelection();
  };

  const render = (): void => {
    if (disposed) return;
    if (rendering) {
      renderPending = true;
      return;
    }
    rendering = true;
    try {
      renderGrid();
    } finally {
      rendering = false;
      if (renderPending) {
        renderPending = false;
        render();
      }
    }
  };

  // --------------------------------------------------------------------------
  // Keyboard model (the scroll viewport owns the keys when not editing)
  // --------------------------------------------------------------------------

  const onKeyDown = (e: KeyboardEvent): void => {
    if (editing || renaming) return; // the inline inputs own their keys
    if (e.target !== scrollEl) return; // buttons keep native Tab focus
    // Ctrl/Cmd+A — select all
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "a" || e.key === "A")) {
      e.preventDefault();
      selectAll();
      return;
    }
    const rows = ctx.getRows();
    const columns = ctx.getColumns();
    if (rows.length === 0 || columns.length === 0) return;
    const f = selFocus;
    let handled = true;
    switch (e.key) {
      case "ArrowUp":
        moveFocus(-1, 0, e.shiftKey);
        break;
      case "ArrowDown":
        moveFocus(1, 0, e.shiftKey);
        break;
      case "ArrowLeft":
        moveFocus(0, -1, e.shiftKey);
        break;
      case "ArrowRight":
        moveFocus(0, 1, e.shiftKey);
        break;
      case "Tab":
        moveFocus(0, e.shiftKey ? -1 : 1, false);
        break;
      case "Enter":
        // Excel-like: Enter MOVES DOWN (it does not start editing)
        moveFocus(1, 0, false);
        break;
      case "Home":
        moveHome(e.shiftKey);
        break;
      case "F2":
        if (f != null) {
          const o = originPositionOf(f.rowId, f.colIndex);
          startEditing(o.rowId, o.colIndex);
        } else {
          selectFirstCell();
        }
        break;
      case "Delete":
      case "Backspace":
        if (!clearSelectionCells()) handled = false;
        break;
      case "Escape":
        selAnchor = null;
        selFocus = null;
        paintSelection();
        break;
      default: {
        // a printable character starts editing WITH itself (the key falls
        // through to the fresh input — the source's behavior)
        const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
        if (printable) {
          if (f == null) selectFirstCell();
          const cur = selFocus;
          if (cur != null) {
            const o = originPositionOf(cur.rowId, cur.colIndex);
            startEditing(o.rowId, o.colIndex);
          }
          handled = false;
        } else {
          handled = false;
        }
      }
    }
    if (handled) e.preventDefault();
  };

  scrollEl.addEventListener("keydown", onKeyDown);

  // clicking empty viewport space focuses the grid so keys work immediately
  scrollEl.addEventListener("pointerdown", (e) => {
    if (e.target === scrollEl || e.target === gridEl) scrollEl.focus();
  });

  // --------------------------------------------------------------------------
  // Lifecycle
  // --------------------------------------------------------------------------

  const unsubscribe = ctx.onStateChange(() => {
    if (rendering) renderPending = true;
    else render();
  });
  render();

  return () => {
    disposed = true;
    dragSession?.cancel(); // releases the active drag's document-level listeners
    unsubscribe();
    host.replaceChildren();
  };
}
