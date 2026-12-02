/**
 * Application Frontend — Color Tool Panels (the color editor DOCKS)
 * ====================================================================
 * One mount per COLOR EDITOR content type — each is its OWN dockable
 * panel wrapping the reusable color components:
 *
 *   - color-wheel  → mountColorWheelPanel   (the multi-shape hue wheel)
 *   - color-circle → mountColorCirclePanel  (the regular color circle)
 *   - color-fills  → mountColorFillsPanel   (the COMBINED ranges + ramp
 *                    dock: the four hue/lightness/contrast/alpha range
 *                    sliders AND the gradient ramp behind ONE fill
 *                    toggle — solid / gradient linear / gradient radial;
 *                    the ramp hides entirely in solid mode)
 *
 *  (The former standalone color-ramp and color-ranges docks are GONE —
 *   the fills dock owns both components.)
 *
 * Every panel binds the SAME current color (the color store — it follows
 * the single selection) and reads its component's ORIGINAL options from
 * the app SETTINGS (live: settings edits re-render every instance).
 * All writes run as commands (colors.* / layers.set-opacity) with the
 * components' per-gesture coalescing tokens.
 *
 * Architecture position: application/frontend (application-specific UI
 * coordination; consumes the reusable colors components).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import "./colors-panel.css";
import { hexToRgb, hslToHex, type Hsv, type ShadingType } from "@shared/domain-foundation";
import { mountColorWheel } from "@shared/reusable-ui/vanilla/colors/color-wheel";
import { mountColorCircle } from "@shared/reusable-ui/vanilla/colors/color-circle";
import { mountColorRamp } from "@shared/reusable-ui/vanilla/colors/color-ramp";
import { mountColorRange, formatRangeValue } from "@shared/reusable-ui/vanilla/colors/color-range";
import type {
  CircleHarmony,
  ColorCircleContext,
  ColorCircleOptions,
  ColorRangeContext,
  ColorRangeMode,
  ColorRangeOptions,
  ColorWheelContext,
  ColorWheelOptions,
  ColorWheelShape,
  ColorRampContext,
  ColorRampOptions,
  RampStop,
} from "@shared/reusable-ui/vanilla/colors/context";
import type { Settings } from "../command-system/settings-schema";
import type { GraphicsDocumentEngine } from "../domain-engine/document-engine";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import {
  getActiveGradientStop,
  getColorProps,
  getCurrentColor,
  getCurrentColorAlpha,
  getPureColor,
  getPureHsv,
  onActiveGradientStopChange,
  onColorPropsChange,
  onCurrentColorAlphaChange,
  onCurrentColorChange,
  onPureColorChange,
  runCoalescedGesture,
  setActiveGradientStop,
} from "./color-store";

/** Shared deps for every color tool panel. */
export interface ColorToolPanelDeps {
  doc: GraphicsDocumentEngine;
  runCommand: (id: string, data?: unknown) => boolean;
  /** The app settings (the components' original options). */
  settings: Settings;
  /** Settings-changed subscription (the composition's ui.onSettingsChange). */
  onSettingsChange: (cb: () => void) => () => void;
  /** Write a setting THROUGH the shell (notifies every listener — the
   *  harmony select in the circle dock must re-render all instances). */
  writeSetting: (key: string, value: string | number | boolean) => void;
}

// ─── options from settings (validated + clamped like the originals) ──────────

function readWheelOptions(s: Settings): ColorWheelOptions {
  const shape = s.get("colors.wheel_shape", "triangle");
  const shapes: ColorWheelShape[] = ["triangle", "square", "disk", "none"];
  const gridStyle = s.get<string>("colors.wheel_grid_style", "lines");
  return {
    shape: shapes.includes(shape as ColorWheelShape) ? (shape as ColorWheelShape) : "triangle",
    size: Math.max(40, s.get("colors.wheel_size", 180)),
    wheelThickness: Math.max(4, s.get("colors.wheel_thickness", 24)),
    wheelSpacing: Math.max(0, s.get("colors.wheel_spacing", 8)),
    rotateShape: s.get("colors.wheel_rotate_shape", false),
    snap: s.get("colors.wheel_snap", false),
    gridStyle: gridStyle === "dots" ? "dots" : "lines",
    shapeSnap: s.get("colors.wheel_shape_snap", false),
    shapeGridStyle: s.get<string>("colors.wheel_shape_grid_style", "lines") === "dots" ? "dots" : "lines",
    // SUB grid steps (0 = none) — the house main+sub grid language
    shapeGridSubdivisions: Math.max(0, s.get("colors.wheel_shape_grid_subdivisions", 2)),
    ringGridSubdivisions: Math.max(0, s.get("colors.wheel_ring_grid_subdivisions", 2)),
  };
}

function readCircleOptions(s: Settings): ColorCircleOptions {
  const harmony = s.get("colors.circle_harmony", "triad") as CircleHarmony;
  const gridMode = s.get<string>("colors.circle_grid_mode", "dots");
  return {
    harmony,
    size: Math.max(80, s.get("colors.circle_size", 240)),
    snapping: s.get("colors.circle_snapping", false),
    gridMode: gridMode === "lines" ? "lines" : "dots",
    gridDivisions: Math.max(2, Math.round(s.get("colors.circle_grid_divisions", 12))),
    // SUB grid steps between the main grid lines (0 = none)
    gridSubdivisions: Math.max(0, Math.round(s.get("colors.circle_grid_subdivisions", 4))),
    showHarmonyLinks: s.get("colors.circle_show_harmony_links", true),
  };
}

function readRampOptions(s: Settings): ColorRampOptions {
  return {
    thickness: Math.max(8, s.get("colors.ramp_thickness", 32)),
    orientation: s.get<string>("colors.ramp_orientation", "horizontal") === "vertical" ? "vertical" : "horizontal",
    snapping: s.get("colors.ramp_snapping", false),
    centerMarkers: s.get("colors.ramp_center_markers", true),
    centerMarkerMode: s.get<string>("colors.ramp_center_marker_mode", "lines") === "dots" ? "dots" : "lines",
  };
}

function readRangeOptions(s: Settings): ColorRangeOptions {
  return {
    thickness: Math.max(6, s.get("colors.range_thickness", 16)),
    snapping: s.get("colors.range_snapping", false),
    centerMarkers: s.get("colors.range_center_markers", true),
    centerMarkerMode: s.get<string>("colors.range_center_marker_mode", "lines") === "dots" ? "dots" : "lines",
  };
}

/** The color-editor context core (the shared current color + its write
 * path). The editors see the PURE color (pre-contrast) and write through
 * `colors.set-pure` — h/s/l come from the editor's hex while CONTRAST (and
 * alpha) are PRESERVED: that is the props-independence contract. Editors
 * that know their color as EXACT HSV floats (the wheel) pass them along
 * (`exact`) and read the store's exact twin back (`getExactHsv`) — no hex
 * round-trip, so the wheel's hue marker and the ranges' thumbs never
 * wobble against each other (8-bit RGB quantization noise). Continuous
 * gestures (a coalescing token) run through the frame coalescer — the
 * latest color of a drag burst is the one that lands, so the command
 * pipeline runs at most once per animation frame. */
function editorCore(
  deps: ColorToolPanelDeps,
): Pick<ColorWheelContext, "getColor" | "onColorChange" | "setColor" | "getExactHsv"> {
  return {
    getColor: () => getPureColor(),
    onColorChange: (cb) => onPureColorChange(cb),
    setColor: (hex, coalesceKey, exact) => {
      runCoalescedGesture(coalesceKey, () => {
        const hsv: Hsv | undefined = exact ? exact.hsv : undefined;
        deps.runCommand("colors.set-pure", { color: hex, coalesce: coalesceKey, hsv });
      });
    },
    // the store's EXACT HSV twin of the pure color (the wheel's read path)
    getExactHsv: () => getPureHsv(),
  };
}

// ─── shared slider / ramp context wiring (the ranges + fills docks) ──────────

/** ONE range slider's ColorRangeContext: each slider reads and writes ONLY
 *  its own dimension through the color store (the independence contract),
 *  options read live from the app settings. Shared verbatim by the ranges
 *  dock and the fills dock. */
function buildRangeContext(deps: ColorToolPanelDeps, mode: ColorRangeMode): ColorRangeContext {
  return {
    getMode: () => mode,
    // each slider reads ONLY its own dimension — the independence contract
    // (alpha is its own independent channel in the store)
    getValue: () => {
      if (mode === "hue") return getColorProps().h;
      if (mode === "lightness") return getColorProps().l * 100;
      if (mode === "contrast") return getColorProps().contrast;
      // the alpha range's SPEC is 0–1 (COLOR_RANGE_SPEC.alpha) — the raw
      // store value feeds it directly (the former ×100/÷100 round-trip fed
      // the slider a 0–100 value against a 0–1 spec: every drag landed at
      // alpha/100 of what it showed, and colors.set-alpha ×100'd it back
      // into a near-zero layer opacity — "alpha makes the shape invisible")
      return getCurrentColorAlpha();
    },
    onValueChange: (cb) => {
      const u1 = onColorPropsChange(cb);
      const u2 = onCurrentColorAlphaChange(cb);
      return () => {
        u1();
        u2();
      };
    },
    // the track gradients: lightness mixes around the mid-lightness
    // variant of the current hue/sat; contrast around the PURE
    // pre-contrast color (stable while its own slider drags — the
    // composed color shifts, the base must not); alpha over the current
    // composed color; hue ignores the base entirely (a full spectrum —
    // a CONSTANT base keeps the track cache stable and, per the
    // props-group discipline, the hue slider never sees the composed
    // final color at all)
    getBaseColor: () => {
      if (mode === "lightness") {
        const b = getColorProps();
        return hslToHex({ h: b.h, s: b.s, l: 0.5 });
      }
      if (mode === "contrast") {
        const b = getColorProps();
        return hslToHex({ h: b.h, s: b.s, l: b.l });
      }
      if (mode === "hue") return "#808080";
      return getCurrentColor();
    },
    getResultColor: () => {
      if (mode === "alpha") {
        const { r, g, b } = hexToRgb(getCurrentColor());
        return `rgba(${r},${g},${b},${getCurrentColorAlpha().toFixed(3)})`;
      }
      return getCurrentColor();
    },
    // each slider writes ONLY its own dimension through the store's
    // prop-patch command — the other props are untouched by construction
    setValue: (v, coalesceKey) => {
      if (mode === "hue") {
        runCoalescedGesture(coalesceKey, () => {
          deps.runCommand("colors.set-props", { patch: { h: v }, coalesce: coalesceKey });
        });
        return;
      }
      if (mode === "lightness") {
        runCoalescedGesture(coalesceKey, () => {
          deps.runCommand("colors.set-props", { patch: { l: v / 100 }, coalesce: coalesceKey });
        });
        return;
      }
      if (mode === "contrast") {
        runCoalescedGesture(coalesceKey, () => {
          deps.runCommand("colors.set-props", { patch: { contrast: v }, coalesce: coalesceKey });
        });
        return;
      }
      // alpha → the COLOR'S OWN alpha channel (a color property, NOT the
      // layer opacity — no layer selection required). v is ALREADY 0–1 (the
      // range's spec scale — no rescale).
      runCoalescedGesture(coalesceKey, () => {
        deps.runCommand("colors.set-alpha", { alpha: v, coalesce: coalesceKey });
      });
    },
    getOptions: () => readRangeOptions(deps.settings),
    onOptionsChange: (cb) => deps.onSettingsChange(cb),
  };
}

/** Build ONE range slider (label + host + live value label) around the
 *  shared context wiring — the ranges dock stacks the rows vertically, the
 *  fills dock restyles the same cells into columns via `cellClass`. The
 *  subscriptions + the component mount land in `disposers`. */
function buildRangeSlider(
  deps: ColorToolPanelDeps,
  disposers: Array<() => void>,
  mode: ColorRangeMode,
  cellClass: string,
): HTMLElement {
  const cell = el("div", { class: cellClass });
  const label = el("span", { class: "ctp-range-label" }, [mode.charAt(0).toUpperCase() + mode.slice(1)]);
  const value = el("span", { class: "ctp-range-value" }, [""]);
  const rangeHost = el("div", { class: "ctp-range-host" });
  cell.append(label, rangeHost, value);

  const ctx = buildRangeContext(deps, mode);
  const renderValue = (): void => {
    value.textContent = formatRangeValue(mode, ctx.getValue());
  };
  disposers.push(onColorPropsChange(renderValue), onCurrentColorAlphaChange(renderValue));
  renderValue();
  disposers.push(mountColorRange(ctx, rangeHost));
  return cell;
}

/** Optional re-shaping of the ramp context for the fills dock. */
interface RampContextConfig {
  /** Transform the settings-read options (the fills dock forces the
   *  orientation from its responsive layout). */
  options?: (base: ColorRampOptions) => ColorRampOptions;
  /** Wrap the options-change subscription (the fills dock ALSO notifies on
   *  its responsive layout flip, which changes the forced orientation). */
  wrapSubscribe?: (subscribe: (cb: () => void) => () => void) => (cb: () => void) => () => void;
}

/** The ramp context wiring shared by the ramp dock and the fills dock: the
 *  stops read/write path over the selected shape's gradient (the DOMAIN
 *  stop ids when present — the ramp then tracks the same stops as the
 *  board's gradient gizmo — else the stable echo scheme) + the active-stop
 *  glue + the settings-driven options. */
function buildRampContext(deps: ColorToolPanelDeps, config?: RampContextConfig): ColorRampContext {
  /** Stop ids echoed back to the component (stable across the setStops
   *  round-trips so drags keep tracking the same stop). */
  let stopIds: string[] = [];

  /** The stops the ramp renders: the selected shape's gradient, or a FLAT
   *  working pair of the current color while the shape is solid (adding a
   *  stop converts the shape to a gradient). */
  const readStops = (): RampStop[] => {
    const layerId = deps.doc.singleSelectedLayerId();
    const gradient = deps.doc.selectedShapeGradient(layerId);
    if (gradient && gradient.length >= 2) {
      if (stopIds.length !== gradient.length) {
        stopIds = gradient.map((_, i) => stopIds[i] ?? `gs${i}-${Date.now().toString(36)}`);
      }
      // the DOMAIN stop id wins when present; else the stable echo id
      return gradient.map((s, i) => ({ id: s.id ?? stopIds[i], position: s.position, color: s.color }));
    }
    const color = getCurrentColor();
    if (stopIds.length !== 2) stopIds = ["gs-a", "gs-b"];
    return [
      { id: stopIds[0], position: 0, color },
      { id: stopIds[1], position: 1, color },
    ];
  };

  const subscribe: (cb: () => void) => () => void = config?.wrapSubscribe
    ? config.wrapSubscribe((cb) => deps.onSettingsChange(cb))
    : (cb) => deps.onSettingsChange(cb);

  return {
    getStops: readStops,
    onStopsChange: (cb) => {
      const u1 = deps.doc.onBoardChange(cb);
      const u2 = onCurrentColorChange(cb);
      return () => {
        u1();
        u2();
      };
    },
    setStops: (stops, coalesceKey) => {
      stopIds = stops.map((s) => s.id);
      const layerId = deps.doc.singleSelectedLayerId();
      if (layerId == null) return;
      // stop-drag bursts are frame-coalesced like every color gesture; the
      // stop ids ride along so the domain keeps stable stop identities
      runCoalescedGesture(coalesceKey, () => {
        deps.runCommand("colors.set-gradient", {
          stops: stops.map((s) => ({ id: s.id, position: s.position, color: s.color })),
          coalesce: coalesceKey,
        });
      });
    },
    getActiveIndex: () => {
      const stops = readStops();
      const active = getActiveGradientStop();
      if (active) return Math.max(0, Math.min(active.index, stops.length - 1));
      return 0;
    },
    setActiveIndex: (index) => {
      deps.runCommand("colors.activate-stop", { index });
    },
    onActiveIndexChange: (cb) => onActiveGradientStopChange(cb),
    getOptions: () => {
      const base = readRampOptions(deps.settings);
      return config?.options ? config.options(base) : base;
    },
    onOptionsChange: (cb) => subscribe(cb),
  };
}

// ─── color wheel dock ─────────────────────────────────────────────────────────

/** The COLOR WHEEL dock: the faithful multi-shape wheel, nothing else. */
export function mountColorWheelPanel(deps: ColorToolPanelDeps, host: HTMLElement): () => void {
  const ctx: ColorWheelContext = {
    ...editorCore(deps),
    getOptions: () => readWheelOptions(deps.settings),
    onOptionsChange: (cb) => deps.onSettingsChange(cb),
  };
  return mountColorWheel(ctx, host);
}

// ─── color circle dock ────────────────────────────────────────────────────────

/** The COLOR CIRCLE dock: a REGULAR color circle — the component fills
 *  the panel (one unified thumb over the hue disk, the enhanced MAIN+SUB
 *  snap grid, Ctrl temporary snapping). The former harmony rule select
 *  and palette chips row are gone with the detached harmony feature. */
export function mountColorCirclePanel(deps: ColorToolPanelDeps, host: HTMLElement): () => void {
  const root = el("div", { class: "ctp-tool" });
  const circleHost = el("div", { class: "ctp-fill ctp-circle-host" });
  root.append(circleHost);
  host.replaceChildren(root);

  const ctx: ColorCircleContext = {
    ...editorCore(deps),
    getOptions: () => readCircleOptions(deps.settings),
    onOptionsChange: (cb) => deps.onSettingsChange(cb),
  };
  const disposeCircle = mountColorCircle(ctx, circleHost);
  return () => {
    disposeCircle();
    host.replaceChildren();
  };
}

// ─── color fills dock (the combined ranges + ramp) ──────────────────────────

/** The COLOR FILLS dock: the COMBINED color editor — the four ranges over
 *  the current color AND the gradient ramp behind ONE fill toggle
 *  (Solid / Linear / Radial → `colors.set-shading` on the selection; the
 *  ramp hides entirely while the effective shading is solid, and the
 *  toggle disables with no shape selected). The RAMP CELL rides ON TOP of
 *  the ranges (wide: above the rows; narrow: the leftmost column) and
 *  carries the SAME cell structure as the range cells — label + bar +
 *  live value — so both read as one family. RESPONSIVE: WIDE
 *  (`width >= 340 && width > height * 0.9`) stacks the HORIZONTAL range
 *  rows with the HORIZONTAL ramp row above them (text left/right of each
 *  bar); NARROW puts the four VERTICAL range columns side by side with
 *  the VERTICAL ramp column before them (text top/bottom of each bar).
 *  The class flip drives the CSS (the range component auto-flips on its
 *  host's aspect); the ramp's orientation is FORCED from the layout
 *  through its options, so a layout flip also re-notifies the ramp's
 *  options listeners — it must re-apply its wrapper sizing. */
export function mountColorFillsPanel(deps: ColorToolPanelDeps, host: HTMLElement): () => void {
  const disposers: Array<() => void> = [];

  const root = el("div", { class: "ctp-tool ctp-fills" });

  // ---- the fill toggle (a 3-segment control over the selection's shading)
  const toggle = el("div", { class: "ctp-fills-toggle", role: "group", "aria-label": "Fill type" });
  const FILL_MODES: ShadingType[] = ["solid", "linear", "radial"];
  const modeButtons = new Map<ShadingType, HTMLButtonElement>();
  for (const mode of FILL_MODES) {
    const btn = el(
      "button",
      {
        type: "button",
        class: "ctp-fillmode",
        "aria-pressed": "false",
        title: `Set the fill to ${mode === "solid" ? "a solid color" : `a ${mode} gradient`}`,
      },
      [mode.charAt(0).toUpperCase() + mode.slice(1)],
    );
    btn.addEventListener("click", () => {
      deps.runCommand("colors.set-shading", { shading: mode });
    });
    modeButtons.set(mode, btn);
    toggle.appendChild(btn);
  }
  const stateLabel = el("span", { class: "ctp-fills-state" }, ["…"]);

  // ---- the content: the ramp cell ON TOP + the 4 range cells below it
  //      (row or column). The ramp cell carries the SAME cell structure as
  //      the range cells — label + bar + live value — so it occupies the
  //      same dimensions (wide: text left/right of each bar; narrow:
  //      text top/bottom).
  const content = el("div", { class: "ctp-fills-content" });
  const rampBox = el("div", { class: "ctp-range-cell ctp-fills-ramp" });
  const rampLabel = el("span", { class: "ctp-range-label" }, ["Ramp"]);
  const rampHost = el("div", { class: "ctp-fill ctp-ramp-host" });
  const rampValue = el("span", { class: "ctp-range-value" }, [""]);
  rampBox.append(rampLabel, rampHost, rampValue);
  const rangesBox = el("div", { class: "ctp-fills-ranges" });
  for (const mode of ["hue", "lightness", "contrast", "alpha"] as ColorRangeMode[]) {
    rangesBox.appendChild(buildRangeSlider(deps, disposers, mode, "ctp-range-cell"));
  }
  content.append(rampBox, rangesBox);
  root.append(toggle, stateLabel, content);
  host.replaceChildren(root);

  // ---- responsive layout (the heuristic above). The components handle
  //      their own re-measure via their ResizeObservers — the class flip
  //      just has to resize their host boxes.
  let wide = false;
  const optionListeners = new Set<() => void>();
  const notifyOptions = (): void => {
    for (const cb of [...optionListeners]) cb();
  };
  const applyLayout = (): void => {
    const w = content.clientWidth;
    const h = content.clientHeight;
    if (w <= 0 || h <= 0) return; // not laid out yet
    const nextWide = w >= 340 && w > h * 0.9;
    if (nextWide === wide) return;
    wide = nextWide;
    root.classList.toggle("ctp-fills-wide", wide);
    root.classList.toggle("ctp-fills-narrow", !wide);
    notifyOptions(); // the ramp's forced orientation changed
  };
  const ro = new ResizeObserver(applyLayout);
  ro.observe(content);
  disposers.push(() => ro.disconnect());

  const ctx = buildRampContext(deps, {
    options: (base) => ({ ...base, orientation: wide ? "horizontal" : "vertical" }),
    wrapSubscribe: (subscribe) => (cb) => {
      optionListeners.add(cb);
      const un = subscribe(cb);
      return () => {
        optionListeners.delete(cb);
        un();
      };
    },
  });
  disposers.push(mountColorRamp(ctx, rampHost));

  // ---- the toggle + state label follow the selection (the ramp dock's
  //      subscription pattern)
  const renderToggle = (): void => {
    const layerId = deps.doc.singleSelectedLayerId();
    const gradient = deps.doc.selectedShapeGradient(layerId);
    const shading = layerId == null ? null : deps.doc.shapeShadingOfLayer(layerId);
    const effective: ShadingType = shading ?? "solid";
    for (const mode of FILL_MODES) {
      const btn = modeButtons.get(mode);
      if (!btn) continue;
      const on = mode === effective;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.disabled = layerId == null; // nothing selected — nothing to shade
    }
    stateLabel.textContent =
      layerId == null
        ? "No shape selected"
        : effective === "solid"
          ? "Solid fill"
          : gradient != null
            ? `Gradient · ${gradient.length} stops`
            : "Gradient";
    // the ramp hides entirely while the effective shading is solid
    root.classList.toggle("ctp-fills-solid", effective === "solid");
  };
  /** The ramp cell's live value — the ACTIVE stop's position (the same
   *  "current value" language as the range cells' value labels). */
  const renderRampValue = (): void => {
    const layerId = deps.doc.singleSelectedLayerId();
    const gradient = deps.doc.selectedShapeGradient(layerId);
    if (gradient == null) {
      rampValue.textContent = "—";
      return;
    }
    const active = getActiveGradientStop();
    const index = active ? Math.max(0, Math.min(active.index, gradient.length - 1)) : 0;
    const stop = gradient[index];
    rampValue.textContent = stop ? `${Math.round(stop.position * 100)}%` : "—";
  };
  disposers.push(
    deps.doc.onBoardChange(renderToggle),
    deps.doc.onLayersChange(renderToggle),
    onActiveGradientStopChange(renderToggle),
    deps.doc.onBoardChange(renderRampValue),
    onActiveGradientStopChange(renderRampValue),
  );
  renderToggle();
  renderRampValue();
  applyLayout();

  return () => {
    for (const d of disposers) d();
    disposers.length = 0;
    host.replaceChildren();
  };
}
