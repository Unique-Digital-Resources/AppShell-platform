/**
 * Application Frontend — Board Tools Panel
 * =========================================
 * The BOARD TOOLS dock (the vector app's right-hand tools strip — the same
 * panel type the graphics app can dock anywhere): the board foundation's
 * command surface as ICON COMMAND BUTTONS — the selection group (select all
 * / deselect / invert), the alignment group (6 align commands), the
 * distribution group, the justify group, the grid group (visibility toggle +
 * dots / lines modes, with pressed states) and the minimap toggle — plus the
 * VIEW controls: zoom out / in buttons, a live editable zoom percentage, a
 * zoom slider (HORIZONTAL in horizontal docks, VERTICAL in vertical docks)
 * and the fit actions (fit all / fit selection / 1:1 reset).
 *
 * RESPONSIVENESS (the strict dock-dimension rule): all tools lay out on
 * exactly ONE LINE — a HORIZONTAL strip while the dock is wider than tall
 * (bottom/top docks), a VERTICAL strip while taller than wide (side docks).
 * The order is STRICT: vertical = one tool per row (one column overall —
 * never a multi-per-row grid); horizontal = one tool per column (one row
 * overall — the status readout rides the same row's end). A ResizeObserver
 * on the panel flips the `data-orient` attribute and the CSS does the rest
 * (the slider stretches along the line — horizontally in h docks, VERTICALLY
 * via writing-mode in v docks; overflow scrolls along it).
 *
 * The icon buttons run REGISTERED commands through `runCommand` (palette +
 * menu + shortcut parity — every button is one command, docs/01 §5); the
 * pressed / active states (grid on-off, grid mode, minimap visibility) read
 * the LIVE board domain state + the app settings and refresh through the
 * engine's state subscription + the settings-change feed.
 *
 * Zoom steps and the slider are TRANSIENT view mutations (exactly like the
 * canvas's own wheel-zoom — no history entries); the fit buttons run the
 * registered board.fit-* commands. While NO board view is mounted the VIEW
 * controls disable with a hint (fit/zoom math needs a viewport); the command
 * buttons stay live (they act on the domain and report through toasts).
 *
 * Architecture position: application/frontend (application-specific UI
 * coordination; consumes the reusable board component's actions).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import "./board-tools-panel.css";
import type { BoardViewActions } from "@shared/reusable-ui/vanilla/board/board-view";
import type { BoardEngine } from "../domain-engine/board-engine";
import type { Settings } from "../command-system/settings-schema";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";

export interface BoardToolsPanelDeps {
  board: BoardEngine;
  /** The newest still-mounted board view's actions (null while none). */
  boardActions: () => BoardViewActions | null;
  /** Notified when the live-actions registry changes (a board dock mounted
   *  or unmounted) — re-render to refresh the disabled state + hint. */
  onLiveViewsChange(cb: () => void): () => void;
  runCommand: (id: string, data?: unknown) => boolean;
  /** The app settings (the minimap toggle's pressed state mirrors the
   *  board.minimap_visible setting — the color docks' own pattern). */
  settings: Settings;
  /** Settings-changed subscription (the composition's ui.onSettingsChange). */
  onSettingsChange: (cb: () => void) => () => void;
}

/** Zoom slider bounds (percent) — matches the board's MIN/MAX_ZOOM. */
const ZOOM_MIN_PCT = 10;
const ZOOM_MAX_PCT = 800;

/** One 16px inline command-button icon: stroke currentColor at 1.5px, no
 *  fill (the half-fill / dot-matrix glyphs below carry their own explicit
 *  fill overrides — they cannot read any other way). */
const svg = (inner: string): string =>
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

// ---- the command icons (16px glyph grammar: lines + bars + rects) ----

const ICON_SELECT_ALL = svg(`<rect x="2.75" y="2.75" width="10.5" height="10.5" rx="1" stroke-dasharray="2.6 2.2"/>`);
const ICON_DESELECT = svg(`<rect x="2.75" y="2.75" width="10.5" height="10.5" rx="1"/><path d="M5.75 5.75l4.5 4.5M10.25 5.75l-4.5 4.5"/>`);
const ICON_INVERT = svg(`<rect x="2.75" y="2.75" width="10.5" height="10.5" rx="1"/><rect x="8" y="3.75" width="4" height="8.5" fill="currentColor" fill-opacity="0.45" stroke="none"/>`);
const ICON_ALIGN_LEFT = svg(`<path d="M3.25 2.5v11"/><path d="M6 4.75h7M6 8h4.5M6 11.25h6"/>`);
const ICON_ALIGN_H_CENTER = svg(`<path d="M8 2.5v11"/><path d="M4.5 4.75h7M5.75 8h4.5M4.5 11.25h7"/>`);
const ICON_ALIGN_RIGHT = svg(`<path d="M12.75 2.5v11"/><path d="M3 4.75h7M6.25 8h4.5M3.5 11.25h6.5"/>`);
const ICON_ALIGN_TOP = svg(`<path d="M2.5 3.25h11"/><path d="M4.75 5.75v7M8 5.75v4.5M11.25 5.75v7"/>`);
const ICON_ALIGN_V_CENTER = svg(`<path d="M2.5 8h11"/><path d="M4.75 4.5v7M8 5.75v4.5M11.25 4.5v7"/>`);
const ICON_ALIGN_BOTTOM = svg(`<path d="M2.5 12.75h11"/><path d="M4.75 4.5v7M8 6v5.5M11.25 3.75v7.75"/>`);
const ICON_DISTRIBUTE_H = svg(`<path d="M4 4.5v7M8 2.5v11M12 4.5v7"/>`);
const ICON_DISTRIBUTE_V = svg(`<path d="M4.5 4h7M2.5 8h11M4.5 12h7"/>`);
const ICON_JUSTIFY_ROW = svg(`<rect x="2.75" y="5.75" width="3.5" height="4.5" rx="0.75"/><rect x="6.25" y="5.75" width="3.5" height="4.5" rx="0.75"/><rect x="9.75" y="5.75" width="3.5" height="4.5" rx="0.75"/>`);
const ICON_JUSTIFY_COLUMN = svg(`<rect x="5.75" y="2.75" width="4.5" height="3.5" rx="0.75"/><rect x="5.75" y="6.25" width="4.5" height="3.5" rx="0.75"/><rect x="5.75" y="9.75" width="4.5" height="3.5" rx="0.75"/>`);
const ICON_GRID = svg(`<rect x="2.75" y="2.75" width="10.5" height="10.5" rx="1"/><path d="M8 2.75v10.5M2.75 8h10.5"/>`);
const ICON_GRID_DOTS = svg(`<g fill="currentColor" stroke="none"><circle cx="4" cy="4" r="0.9"/><circle cx="8" cy="4" r="0.9"/><circle cx="12" cy="4" r="0.9"/><circle cx="4" cy="8" r="0.9"/><circle cx="8" cy="8" r="0.9"/><circle cx="12" cy="8" r="0.9"/><circle cx="4" cy="12" r="0.9"/><circle cx="8" cy="12" r="0.9"/><circle cx="12" cy="12" r="0.9"/></g>`);
const ICON_GRID_LINES = svg(`<path d="M2.75 5.5h10.5M2.75 10.5h10.5M5.5 2.75v10.5M10.5 2.75v10.5"/>`);
const ICON_MINIMAP = svg(`<rect x="2.75" y="2.75" width="10.5" height="10.5" rx="1.5"/><rect x="5.75" y="5.5" width="4.5" height="3.5" rx="0.5"/>`);

/** One icon command button spec (runs `command`; `pressed` drives the
 *  .is-on active state, read live per render). */
interface CommandIconSpec {
  command: string;
  title: string;
  icon: string;
  pressed?: () => boolean;
}

/**
 * Mount the board tools dock content. Responsive: ONE horizontal/vertical
 * line based on the dock's dimensions (see the header's rule).
 */
export function mountBoardToolsPanel(deps: BoardToolsPanelDeps, host: HTMLElement): () => void {
  const disposers: Array<() => void> = [];

  const root = el("div", { class: "btp-root", role: "group", "aria-label": "Board tools — selection, align, distribute, justify, grid, minimap, zoom and fit controls" });
  // the single tools line (orientation flips with the dock dimensions)
  root.dataset.orient = "v";

  // ── the tools strip: every control on ONE line ─────────────────────
  const strip = el("div", { class: "btp-strip" });

  // ---- the icon command buttons (pressed states refreshed per render) ----
  const pressables: { btn: HTMLButtonElement; pressed: () => boolean }[] = [];

  /** One icon command group: a muted LABEL + one icon button per spec. All
   *  run through `runCommand` (the palette's very same handlers). */
  const commandGroup = (label: string, specs: CommandIconSpec[]): HTMLElement => {
    const group = el("div", { class: "btp-group btp-cmd-group", role: "group", "aria-label": label });
    group.append(el("span", { class: "btp-group-label", "aria-hidden": "true" }, [label]));
    for (const spec of specs) {
      const btn = el("button", {
        type: "button",
        class: "btp-icon",
        title: spec.title,
        "aria-label": spec.title,
        "aria-pressed": "false",
      }) as HTMLButtonElement;
      btn.innerHTML = spec.icon;
      btn.addEventListener("click", () => deps.runCommand(spec.command));
      group.appendChild(btn);
      if (spec.pressed) pressables.push({ btn, pressed: spec.pressed });
    }
    return group;
  };

  /** The minimap toggle's pressed state (the app setting, flipped by the
   *  board.toggle-minimap command and the settings panel alike). */
  const minimapOn = (): boolean => deps.settings.get("board.minimap_visible", "true" as string) !== "false";

  // the SELECTION group (select all / deselect / invert)
  const selectionGroup = commandGroup("Selection", [
    { command: "board.select-all", title: "Select All (every board shape)", icon: ICON_SELECT_ALL },
    { command: "board.clear-selection", title: "Deselect All", icon: ICON_DESELECT },
    { command: "board.invert-selection", title: "Invert Selection", icon: ICON_INVERT },
  ]);

  // the ALIGNMENT group (the board foundation's six align commands)
  const alignGroup = commandGroup("Align", [
    { command: "board.align-left", title: "Align Left", icon: ICON_ALIGN_LEFT },
    { command: "board.align-h-center", title: "Align Horizontal Centers", icon: ICON_ALIGN_H_CENTER },
    { command: "board.align-right", title: "Align Right", icon: ICON_ALIGN_RIGHT },
    { command: "board.align-top", title: "Align Top", icon: ICON_ALIGN_TOP },
    { command: "board.align-v-center", title: "Align Vertical Centers", icon: ICON_ALIGN_V_CENTER },
    { command: "board.align-bottom", title: "Align Bottom", icon: ICON_ALIGN_BOTTOM },
  ]);

  // the DISTRIBUTION group (even gaps between 3+ selected shapes)
  const distributeGroup = commandGroup("Distribute", [
    { command: "board.distribute-h", title: "Distribute Horizontally", icon: ICON_DISTRIBUTE_H },
    { command: "board.distribute-v", title: "Distribute Vertically", icon: ICON_DISTRIBUTE_V },
  ]);

  // the JUSTIFY group (row / column layout across the selection's bounds)
  const justifyGroup = commandGroup("Justify", [
    { command: "board.justify-row", title: "Justify Row", icon: ICON_JUSTIFY_ROW },
    { command: "board.justify-column", title: "Justify Column", icon: ICON_JUSTIFY_COLUMN },
  ]);

  // the GRID group (visibility toggle + the dots / lines modes — pressed
  // states mirror the live board settings)
  const gridGroup = commandGroup("Grid", [
    {
      command: "board.toggle-grid",
      title: "Toggle Grid (show / hide)",
      icon: ICON_GRID,
      pressed: () => deps.board.state.settings.gridMode !== "none",
    },
    {
      command: "board.grid-dots",
      title: "Grid: Dots",
      icon: ICON_GRID_DOTS,
      pressed: () => deps.board.state.settings.gridMode === "dots",
    },
    {
      command: "board.grid-lines",
      title: "Grid: Lines",
      icon: ICON_GRID_LINES,
      pressed: () => deps.board.state.settings.gridMode === "lines",
    },
  ]);

  // tool group: zoom out / percentage / zoom in
  const stepGroup = el("div", { class: "btp-group", role: "group", "aria-label": "Zoom steps" });
  const zoomOutBtn = el("button", {
    type: "button",
    class: "btp-btn",
    title: "Zoom out one step (centered)",
    "aria-label": "Zoom out",
  }, ["−"]);
  const zoomInBtn = el("button", {
    type: "button",
    class: "btp-btn",
    title: "Zoom in one step (centered)",
    "aria-label": "Zoom in",
  }, ["＋"]);
  const pctInput = el("input", {
    type: "number",
    class: "btp-pct",
    "aria-label": "Zoom percentage",
    min: String(ZOOM_MIN_PCT),
    max: String(ZOOM_MAX_PCT),
    step: "5",
  }) as HTMLInputElement;
  const pctLabel = el("span", { class: "btp-pct-label", "aria-hidden": "true" }, ["%"]);
  stepGroup.append(zoomOutBtn, pctInput, pctLabel, zoomInBtn);

  // the zoom slider (stretches along the line; VERTICAL while the dock is
  // vertical — the CSS flips it through writing-mode)
  const slider = el("input", {
    type: "range",
    class: "btp-slider",
    "aria-label": "Zoom level",
    min: String(ZOOM_MIN_PCT),
    max: String(ZOOM_MAX_PCT),
    step: "1",
    value: "100",
  }) as HTMLInputElement;

  // tool group: fit actions + the minimap toggle (the view group)
  const fitGroup = el("div", { class: "btp-group", role: "group", "aria-label": "Fit and view actions" });
  const fitAllBtn = el("button", {
    type: "button",
    class: "btp-btn btp-fit",
    title: "Fit every shape in view (Ctrl+Shift+F)",
  }, ["Fit All"]);
  const fitSelBtn = el("button", {
    type: "button",
    class: "btp-btn btp-fit",
    title: "Fit the selected shapes in view (Ctrl+Shift+S)",
  }, ["Fit Selection"]);
  const resetBtn = el("button", {
    type: "button",
    class: "btp-btn btp-fit",
    title: "Reset to 100% with the content centered",
  }, ["1:1"]);
  const minimapBtn = el("button", {
    type: "button",
    class: "btp-icon",
    title: "Toggle Minimap (the board.minimap_visible setting)",
    "aria-label": "Toggle Minimap",
    "aria-pressed": "true",
  }) as HTMLButtonElement;
  minimapBtn.innerHTML = ICON_MINIMAP;
  minimapBtn.addEventListener("click", () => deps.runCommand("board.toggle-minimap"));
  pressables.push({ btn: minimapBtn, pressed: minimapOn });
  fitGroup.append(fitAllBtn, fitSelBtn, resetBtn, minimapBtn);

  strip.append(selectionGroup, alignGroup, distributeGroup, justifyGroup, gridGroup, stepGroup, slider, fitGroup);
  root.appendChild(strip);

  // ── status line ──────────────────────────────────────────────────────
  const status = el("div", { class: "btp-status", role: "status" });
  root.appendChild(status);

  host.replaceChildren(root);

  // ---- actions ----
  const actions = (): BoardViewActions | null => deps.boardActions();

  zoomInBtn.addEventListener("click", () => actions()?.zoomIn());
  zoomOutBtn.addEventListener("click", () => actions()?.zoomOut());

  resetBtn.addEventListener("click", () => actions()?.resetView());
  fitAllBtn.addEventListener("click", () => deps.runCommand("board.fit-all"));
  fitSelBtn.addEventListener("click", () => deps.runCommand("board.fit-selection"));

  slider.addEventListener("input", () => {
    const pct = Math.max(ZOOM_MIN_PCT, Math.min(ZOOM_MAX_PCT, Number(slider.value)));
    actions()?.setZoomPercent(pct);
  });
  // keyboard on the slider shouldn't wander into the shell shortcuts
  slider.addEventListener("keydown", (e) => e.stopPropagation());

  // the percentage input: commit on Enter / blur (a discrete zoom set)
  const commitPct = (): void => {
    const raw = Number(pctInput.value);
    if (Number.isFinite(raw) && raw > 0) {
      actions()?.setZoomPercent(Math.max(ZOOM_MIN_PCT, Math.min(ZOOM_MAX_PCT, raw)));
    }
    render();
  };
  pctInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") pctInput.blur();
    if (e.key === "Escape") {
      pctInput.value = String(currentPct());
      pctInput.blur();
    }
  });
  pctInput.addEventListener("blur", commitPct);

  // ---- rendering ----
  const currentPct = (): number => Math.round(deps.board.state.view.zoom * 100);

  const render = (): void => {
    const live = actions() != null;
    const pct = currentPct();
    if (document.activeElement !== pctInput) pctInput.value = String(pct);
    if (document.activeElement !== slider) slider.value = String(Math.max(ZOOM_MIN_PCT, Math.min(ZOOM_MAX_PCT, pct)));
    for (const btn of [zoomInBtn, zoomOutBtn, fitSelBtn, fitAllBtn, resetBtn, slider, pctInput]) {
      (btn as HTMLButtonElement).disabled = !live;
    }
    // the pressed / active states read the LIVE board state + app settings
    for (const p of pressables) {
      const on = p.pressed();
      p.btn.classList.toggle("is-on", on);
      p.btn.setAttribute("aria-pressed", String(on));
    }
    if (!live) {
      status.textContent = "Open a Board panel — zoom & fit need a live board view.";
      status.classList.add("btp-status-hint");
      return;
    }
    status.classList.remove("btp-status-hint");
    const vp = actions()!.viewportSize();
    const items = deps.board.state.items.length;
    const selected = deps.board.state.selectedIds.length;
    status.textContent = `${vp.width}×${vp.height} px · ${items} ${items === 1 ? "shape" : "shapes"} · ${selected} selected`;
  };

  disposers.push(
    deps.board.onStateChange(render),
    deps.onLiveViewsChange(render),
    deps.onSettingsChange(render),
  );

  // Dock re-renders remount every panel; the board view's canvas reports
  // 0×0 until the layout pass sizes it — re-read the viewport whenever THIS
  // panel lays out too (its own resize is the settling signal). The same
  // observer drives the ORIENTATION: the tools line flips horizontal /
  // vertical from the dock's dimensions.
  let resizeObserver: ResizeObserver | null = null;
  const applyOrientation = (): void => {
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (w <= 0 || h <= 0) return;
    root.dataset.orient = w > h ? "h" : "v";
  };
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      applyOrientation();
      render();
    });
    resizeObserver.observe(root);
  }
  applyOrientation();

  render();

  return () => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    for (const d of disposers) d();
    disposers.length = 0;
    host.replaceChildren();
  };
}
