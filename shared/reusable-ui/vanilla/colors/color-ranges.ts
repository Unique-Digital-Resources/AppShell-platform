/**
 * Reusable UI (vanilla) — Color Ranges
 * =======================================
 * The COLOR RANGES editor: labeled range sliders + numeric spinner inputs
 * for the RGB (0–255) and HSL (360/100/100) components of the current
 * color. Editing any component writes the recomputed color through the
 * context (one coalescing token per slider gesture / keyboard burst = one
 * undo step).
 *
 * The rows mount the house CONTROL ATOMS — the neutral value slider (the
 * color-ranges settings on a themed neutral track, not the browser's native
 * range input) and the spinner input box (the native number input's
 * replacement: tick or hold-to-spin) — so every row is fully themed through
 * the `--dock-*` tokens and no browser-built-in chrome leaks into the
 * panels or the theme-editor previews.
 *
 * Architecture position: shared/reusable-ui/vanilla/colors (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/color.css";
import { hexToHsl, hexToRgb, hslToHex, rgbToHex } from "@shared/domain-foundation";
import type { ColorEditorContext } from "./context";
import { el } from "../docking/dom";
import { mountSlider } from "../controls/slider";
import { mountSpinner } from "../controls/spinner";

interface RangeDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  /** Read the component from the hex color. */
  read: (hex: string) => number;
  /** Write the component (other components kept) → new hex. */
  write: (hex: string, v: number) => string;
}

const RANGES: RangeDef[] = [
  { key: "r", label: "R", min: 0, max: 255, step: 1, read: (h) => hexToRgb(h).r, write: (h, v) => rgbToHex({ ...hexToRgb(h), r: v }) },
  { key: "g", label: "G", min: 0, max: 255, step: 1, read: (h) => hexToRgb(h).g, write: (h, v) => rgbToHex({ ...hexToRgb(h), g: v }) },
  { key: "b", label: "B", min: 0, max: 255, step: 1, read: (h) => hexToRgb(h).b, write: (h, v) => rgbToHex({ ...hexToRgb(h), b: v }) },
  { key: "h", label: "H", min: 0, max: 360, step: 1, read: (h) => Math.round(hexToHsl(h).h), write: (h, v) => hslToHex({ ...hexToHsl(h), h: v }) },
  { key: "s", label: "S", min: 0, max: 100, step: 1, read: (h) => Math.round(hexToHsl(h).s * 100), write: (h, v) => hslToHex({ ...hexToHsl(h), s: v / 100 }) },
  { key: "l", label: "L", min: 0, max: 100, step: 1, read: (h) => Math.round(hexToHsl(h).l * 100), write: (h, v) => hslToHex({ ...hexToHsl(h), l: v / 100 }) },
];

export function mountColorRanges(ctx: ColorEditorContext, host: HTMLElement): () => void {
  /** Per-range coalescing tokens (pointer drags start fresh; key bursts
   *  share one for 600 ms — the house gesture discipline). */
  const tokens = new Map<string, { token: string; at: number }>();

  const root = el("div", { class: "col-ranges", role: "group", "aria-label": "Color component ranges" });
  host.replaceChildren(root);

  const tokenFor = (key: string): string => {
    const now = Date.now();
    const cur = tokens.get(key);
    if (cur == null || now - cur.at > 600) {
      tokens.set(key, { token: `col-range-${key}-${now}-${Math.random().toString(36).slice(2, 8)}`, at: now });
    } else {
      cur.at = now;
    }
    return tokens.get(key)!.token;
  };

  /** Write a component value through the color context (the coalescing
   *  discipline kept here — one token per gesture / 600 ms key burst). */
  const write = (def: RangeDef, v: number): void => {
    if (!Number.isFinite(v)) return;
    const clamped = Math.max(def.min, Math.min(def.max, Math.round(v)));
    ctx.setColor(def.write(ctx.getColor(), clamped), tokenFor(def.key));
  };

  /** Fresh gesture (a slider drag begins / a spinner press lands): a NEW
   *  token opens for the next writes. */
  const freshGesture = (key: string): void => {
    tokens.delete(key);
  };

  /** The per-row slider options (the app's readRangeOptions defaults). */
  const sliderOptions = {
    thickness: 14,
    snapping: false,
    centerMarkers: true,
    centerMarkerMode: "lines" as const,
  };

  const disposers: Array<() => void> = [];

  for (const def of RANGES) {
    const row = el("div", { class: "col-range-row" });
    const label = el("label", { class: "col-range-label", for: `col-${def.key}` }, [def.label]);
    const sliderHost = el("div", { class: "col-range-slider-host" });
    const spinnerHost = el("div", { class: "col-range-spinner-host" });

    // the neutral value slider — the color-ranges settings, no native input
    disposers.push(
      mountSlider(
        {
          getMin: () => def.min,
          getMax: () => def.max,
          getStep: () => def.step,
          getValue: () => def.read(ctx.getColor()),
          onValueChange: (cb) => ctx.onColorChange(cb),
          setValue: (v) => write(def, v),
          getOptions: () => sliderOptions,
          onGestureStart: () => freshGesture(def.key),
        },
        sliderHost,
      ),
    );

    // the spinner input box — the native number input replaced
    disposers.push(
      mountSpinner(
        {
          getValue: () => def.read(ctx.getColor()),
          onValueChange: (cb) => ctx.onColorChange(cb),
          setValue: (v) => write(def, v),
        },
        spinnerHost,
        { min: def.min, max: def.max, step: def.step, width: "52px", label: `${def.label} value` },
      ),
    );

    row.append(label, sliderHost, spinnerHost);
    root.appendChild(row);
  }

  return () => {
    for (const dispose of disposers) dispose();
    disposers.length = 0;
    host.replaceChildren();
  };
}
