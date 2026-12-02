/**
 * Reusable UI (vanilla) — Component-Demos Gallery: COLOR SYSTEM demos
 * ====================================================================
 * The six COLOR demos: every one mounts the REAL reusable color
 * component against a small static context backed by local canned state
 * (a local hex + exact-HSV store for the editors, a local stop array for
 * the ramp, a local swatch array for the grid). Mutations from the
 * components (setColor / setStops / setValue / select-remove-move) mutate
 * that local state and notify the subscribers exactly once per change —
 * the components stay fully functional editors, just without an app
 * command pipeline behind them.
 *
 * Option defaults mirror `application/frontend/color-tool-panels.ts`
 * (readWheelOptions / readCircleOptions / readRampOptions /
 * readRangeOptions) so the demos look exactly like the app's docks.
 *
 * Architecture position: shared/reusable-ui/vanilla/gallery (demo
 * assembly over the reusable colors components).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04
 * §12 (UI Interaction Lifecycle), §18 (UI Integration Contract).
 */

import { el } from "../docking/dom";
import { mountColorWheel } from "../colors/color-wheel";
import { mountColorCircle } from "../colors/color-circle";
import { mountColorRamp } from "../colors/color-ramp";
import { mountColorRange } from "../colors/color-range";
import { mountColorRanges } from "../colors/color-ranges";
import { mountSwatchGrid } from "../colors/picker-grid";
import type {
  ColorCircleContext,
  ColorCircleOptions,
  ColorRampContext,
  ColorRampOptions,
  ColorRangeContext,
  ColorRangeOptions,
  ColorWheelOptions,
  RampStop,
  SwatchGridContext,
  SwatchView,
} from "../colors/context";
import {
  hexToHsl,
  hexToHsv,
  hslToHex,
  type Hsv,
} from "../../../domain-foundation/src/environments/color/types";
import { createNotifier, type ComponentDemo } from "./types";

// ─── Shared plumbing ──────────────────────────────────────────────────────────

/**
 * Append the demo wrapper to `host` and return its definite-height body
 * (a column-flex `.cg-demo` around a `.cg-fill` — the components' roots
 * are height:100% and the canvas ones measure the host).
 */
function demoBody(host: HTMLElement): HTMLElement {
  const body = el("div", { class: "cg-fill" });
  host.appendChild(el("div", { class: "cg-demo" }, [body]));
  return body;
}

/** A no-op unsubscribe (the demos' options never change). */
const NO_OPTIONS_CHANGE = (): (() => void) => (): void => undefined;

/**
 * The local color store behind the editor demos: one hex plus its EXACT
 * HSV twin (kept on every write that carries exact floats — the wheel's
 * "no hex round-trip" discipline, so the wheel's markers never wobble).
 */
function createLocalColorStore(initialHex: string): {
  read(): string;
  write(hex: string, exact?: { hsv: Hsv }): void;
  exactHsv(): Hsv;
  subscribe(cb: () => void): () => void;
} {
  let hex = initialHex;
  let hsv = hexToHsv(initialHex);
  const notifier = createNotifier();
  return {
    read: () => hex,
    write: (next, exact) => {
      hex = next;
      hsv = exact ? { ...exact.hsv } : hexToHsv(next);
      notifier.notify();
    },
    exactHsv: () => ({ ...hsv }),
    subscribe: (cb) => notifier.subscribe(cb),
  };
}

// ─── The demos ────────────────────────────────────────────────────────────────

/** `color-wheel` — the multi-shape HSV wheel (canvas). */
const colorWheelDemo: ComponentDemo = {
  id: "color-wheel",
  label: "Color Wheel",
  subtitle: "Multi-shape hue wheel picker — drives the current color with exact HSV values",
  family: "colors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.4"/><path d="M12 3.6v3M12 17.4v3M3.6 12h3M17.4 12h3" opacity="0.4"/><path d="M12 8l3.4 5.6h-6.8z" fill="currentColor" stroke="none"/></svg>`,
  canvas: true,
  mount(host) {
    // Option defaults copied from the app's readWheelOptions
    // (application/frontend/color-tool-panels.ts).
    const options: ColorWheelOptions = {
      shape: "triangle",
      size: 180,
      wheelThickness: 24,
      wheelSpacing: 8,
      rotateShape: false,
      snap: false,
      gridStyle: "lines",
      shapeSnap: false,
      shapeGridStyle: "lines",
      shapeGridSubdivisions: 2,
      ringGridSubdivisions: 2,
    };
    const store = createLocalColorStore("#6496ff");
    const dispose = mountColorWheel(
      {
        getColor: () => store.read(),
        onColorChange: (cb) => store.subscribe(cb),
        setColor: (hex, _coalesceKey, exact) => store.write(hex, exact),
        getExactHsv: () => store.exactHsv(),
        getOptions: () => options,
        onOptionsChange: NO_OPTIONS_CHANGE,
      },
      demoBody(host),
    );
    return () => {
      dispose();
      host.replaceChildren();
    };
  },
};

/** `color-circle` — the harmony circle over the hue disk (canvas). */
const colorCircleDemo: ComponentDemo = {
  id: "color-circle",
  label: "Color Circle",
  subtitle: "Regular color circle — one thumb over the hue disk with a snapping polar grid",
  family: "colors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.4" stroke-dasharray="2.4 2.2"/><circle cx="12" cy="3.8" r="1.8" fill="currentColor" stroke="none"/></svg>`,
  canvas: true,
  mount(host) {
    // Option defaults copied from the app's readCircleOptions.
    const options: ColorCircleOptions = {
      harmony: "triad",
      size: 240,
      snapping: false,
      gridMode: "dots",
      gridDivisions: 12,
      gridSubdivisions: 4,
      showHarmonyLinks: true,
    };
    const store = createLocalColorStore("#ff8787");
    const ctx: ColorCircleContext = {
      getColor: () => store.read(),
      onColorChange: (cb) => store.subscribe(cb),
      setColor: (hex, _coalesceKey, exact) => store.write(hex, exact),
      getOptions: () => options,
      onOptionsChange: NO_OPTIONS_CHANGE,
    };
    const dispose = mountColorCircle(ctx, demoBody(host));
    return () => {
      dispose();
      host.replaceChildren();
    };
  },
};

/** `color-ramp` — the multi-stop gradient editor (DOM slider row). */
const colorRampDemo: ComponentDemo = {
  id: "color-ramp",
  label: "Color Ramp",
  subtitle: "Multi-stop gradient editor — the active stop is the current color",
  family: "colors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="9" width="18" height="6" rx="1.4"/><circle cx="8" cy="12" r="2.1" fill="var(--dock-card, #13131c)"/><circle cx="15.6" cy="12" r="2.1" fill="var(--dock-card, #13131c)"/></svg>`,
  canvas: false,
  mount(host) {
    // A pretty canned gradient: lagoon → sky → ember (4 stops).
    const stops: RampStop[] = [
      { id: "r0", position: 0, color: "#00ffa3" },
      { id: "r1", position: 0.32, color: "#3f9cd6" },
      { id: "r2", position: 0.68, color: "#6496ff" },
      { id: "r3", position: 1, color: "#ffaa40" },
    ];
    let activeIndex = 2;
    const notifier = createNotifier();
    const ctx: ColorRampContext = {
      getStops: () => stops.map((s) => ({ ...s })),
      onStopsChange: (cb) => notifier.subscribe(cb),
      setStops: (next) => {
        stops.length = 0;
        for (const s of next) stops.push({ ...s });
        notifier.notify();
      },
      getActiveIndex: () => activeIndex,
      setActiveIndex: (index) => {
        activeIndex = index;
        notifier.notify();
      },
      onActiveIndexChange: (cb) => notifier.subscribe(cb),
      getOptions: () => ({
        thickness: 32,
        orientation: "horizontal",
        snapping: false,
        centerMarkers: true,
        centerMarkerMode: "lines",
      } satisfies ColorRampOptions),
      onOptionsChange: NO_OPTIONS_CHANGE,
    };
    // a centered row keeps the one-bar ramp vertically balanced in the
    // card instead of pinned to its top
    const row = el("div", { class: "cg-cell-row" });
    host.appendChild(el("div", { class: "cg-demo" }, [row]));
    const dispose = mountColorRamp(ctx, row);
    return () => {
      dispose();
      host.replaceChildren();
    };
  },
};

/** `color-range` — ONE 1D slider (hue mode) over a local color. */
const colorRangeDemo: ComponentDemo = {
  id: "color-range",
  label: "Color Range",
  subtitle: "Single 1D color slider — the hue spectrum track with a unified thumb",
  family: "colors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16.5a12.8 12.8 0 0 1 0-9"/><path d="M20 16.5a12.8 12.8 0 0 0 0-9"/><path d="M6.4 9.8l11.2 4.4" opacity="0.55"/><circle cx="12" cy="12" r="2.3" fill="var(--dock-card, #13131c)"/></svg>`,
  canvas: true,
  mount(host) {
    let hex = "#00c88f";
    const notifier = createNotifier();
    const ctx: ColorRangeContext = {
      getMode: () => "hue",
      getValue: () => Math.round(hexToHsl(hex).h),
      onValueChange: (cb) => notifier.subscribe(cb),
      getBaseColor: () => "#808080",
      getResultColor: () => hex,
      setValue: (value) => {
        hex = hslToHex({ ...hexToHsl(hex), h: value });
        notifier.notify();
      },
      getOptions: () => ({
        thickness: 16,
        snapping: false,
        centerMarkers: true,
        centerMarkerMode: "lines",
      } satisfies ColorRangeOptions),
      onOptionsChange: NO_OPTIONS_CHANGE,
    };
    // a centered row keeps the single track vertically balanced in the
    // card instead of pinned to its top
    const row = el("div", { class: "cg-cell-row" });
    host.appendChild(el("div", { class: "cg-demo" }, [row]));
    const dispose = mountColorRange(ctx, row);
    return () => {
      dispose();
      host.replaceChildren();
    };
  },
};

/** `color-ranges` — the R/G/B/H/S/L numeric range rows (DOM). */
const colorRangesDemo: ComponentDemo = {
  id: "color-ranges",
  label: "Color Ranges",
  subtitle: "1D sliders for hue, lightness, contrast and alpha over the current color",
  family: "colors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="7" x2="21" y2="7"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="17" x2="21" y2="17"/><circle cx="15" cy="7" r="2" fill="var(--dock-card, #13131c)"/><circle cx="8" cy="12" r="2" fill="var(--dock-card, #13131c)"/><circle cx="12.5" cy="17" r="2" fill="var(--dock-card, #13131c)"/></svg>`,
  canvas: false,
  mount(host) {
    const store = createLocalColorStore("#ffaa40");
    const dispose = mountColorRanges(
      {
        getColor: () => store.read(),
        onColorChange: (cb) => store.subscribe(cb),
        setColor: (hex, _coalesceKey, exact) => store.write(hex, exact),
      },
      demoBody(host),
    );
    return () => {
      dispose();
      host.replaceChildren();
    };
  },
};

/** A deep-enough clone of one swatch (gradient arrays included). */
function cloneSwatch(s: SwatchView): SwatchView {
  return {
    ...s,
    gradient: s.gradient ? s.gradient.map((g) => ({ ...g })) : s.gradient ?? null,
    fillType: s.fillType ?? null,
    fillAxis: s.fillAxis ? { ...s.fillAxis } : null,
  };
}

/** `color-picker` — the responsive swatch grid (DOM). */
const swatchGridDemo: ComponentDemo = {
  id: "color-picker",
  label: "Swatch Grid",
  subtitle: "Swatch palette groups with the picker tabs — drag, mark and apply saved colors",
  family: "colors",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.4" stroke-dasharray="2.6 2.2"/></svg>`,
  canvas: false,
  mount(host) {
    // A harmonious teal → blue → amber palette (the app's accent triad),
    // two icon-marked swatches and two gradient swatches mixed in.
    const swatches: SwatchView[] = [
      { id: "sw1", color: "#00b37a", icon: "star", gradient: null, fillType: null, fillAxis: null },
      { id: "sw2", color: "#00ffa3", icon: null, gradient: null, fillType: null, fillAxis: null },
      { id: "sw3", color: "#63e6be", icon: null, gradient: null, fillType: null, fillAxis: null },
      {
        id: "sw4",
        color: "#00ffa3",
        icon: "bolt",
        gradient: [
          { position: 0, color: "#00ffa3" },
          { position: 1, color: "#6496ff" },
        ],
        fillType: "linear",
        fillAxis: { start: { x: 0, y: 0.5 }, end: { x: 1, y: 0.5 } },
      },
      { id: "sw5", color: "#3b6fe0", icon: null, gradient: null, fillType: null, fillAxis: null },
      { id: "sw6", color: "#6496ff", icon: null, gradient: null, fillType: null, fillAxis: null },
      { id: "sw7", color: "#9db8ff", icon: "check", gradient: null, fillType: null, fillAxis: null },
      {
        id: "sw8",
        color: "#6496ff",
        icon: null,
        gradient: [
          { position: 0, color: "#6496ff" },
          { position: 0.5, color: "#9db8ff" },
          { position: 1, color: "#ffaa40" },
        ],
        fillType: "radial",
        fillAxis: { center: { x: 0.5, y: 0.5 }, radius: 0.5 },
      },
      { id: "sw9", color: "#e8930c", icon: null, gradient: null, fillType: null, fillAxis: null },
      { id: "sw10", color: "#ffaa40", icon: null, gradient: null, fillType: null, fillAxis: null },
      { id: "sw11", color: "#ffd43b", icon: null, gradient: null, fillType: null, fillAxis: null },
      { id: "sw12", color: "#ff8787", icon: null, gradient: null, fillType: null, fillAxis: null },
    ];
    let currentColor = "#6496ff";
    let activeId: string | null = "sw6";
    const notifier = createNotifier();
    const ctx: SwatchGridContext = {
      getState: () => ({ swatches: swatches.map(cloneSwatch) }),
      onStateChange: (cb) => notifier.subscribe(cb),
      isCurrentColor: (color) => color === currentColor,
      isActiveSwatch: (id) => id === activeId,
      selectSwatch: (id) => {
        const swatch = swatches.find((s) => s.id === id);
        if (!swatch) return;
        currentColor = swatch.color;
        activeId = id;
        notifier.notify();
      },
      removeSwatch: (id) => {
        const index = swatches.findIndex((s) => s.id === id);
        if (index < 0) return;
        swatches.splice(index, 1);
        if (activeId === id) activeId = null;
        notifier.notify();
      },
      moveSwatch: (id, beforeId) => {
        const from = swatches.findIndex((s) => s.id === id);
        if (from < 0) return;
        const [moved] = swatches.splice(from, 1);
        const to = beforeId == null ? -1 : swatches.findIndex((s) => s.id === beforeId);
        if (to < 0) swatches.push(moved);
        else swatches.splice(to, 0, moved);
        notifier.notify();
      },
      setSwatchIcon: (id, icon) => {
        const swatch = swatches.find((s) => s.id === id);
        if (!swatch) return;
        swatch.icon = icon;
        notifier.notify();
      },
    };
    const dispose = mountSwatchGrid(ctx, demoBody(host));
    return () => {
      dispose();
      host.replaceChildren();
    };
  },
};

/** The COLOR family demos, in gallery display order. */
export const COLOR_DEMOS: readonly ComponentDemo[] = [
  colorWheelDemo,
  colorCircleDemo,
  colorRampDemo,
  colorRangeDemo,
  colorRangesDemo,
  swatchGridDemo,
];
