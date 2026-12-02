/**
 * Reusable UI (vanilla) — Component-Demos Gallery: CONTROL ATOMS demos
 * ====================================================================
 * The seven CONTROL-ATOM demos: every one mounts the REAL reusable control
 * against a small static context backed by local canned state (a local
 * value store + one notifier — mutations notify the subscribers exactly
 * once per change, the same lifecycle the app's engines drive):
 *
 *   - `value-slider`   — the neutral one-thumb slider (the color-ranges
 *                         settings on a themed neutral track);
 *   - `ranged-slider`  — the two-thumbs slider with the interval band;
 *   - `spinner-input`  — the spinner input box (tick or hold-to-spin);
 *   - `drop-select`    — the drop selection list (the native select's
 *                         replacement);
 *   - `list-box`       — the multi-selection list (select + deselect);
 *   - `progress-bar` / `progress-ring` — the progress indicators (animated
 *                         canned progress so both stay visibly alive).
 *
 * Architecture position: shared/reusable-ui/vanilla/gallery (demo
 * assembly over the reusable controls).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04
 * §12 (UI Interaction Lifecycle), §18 (UI Integration Contract).
 */

import { el } from "../docking/dom";
import { mountSlider } from "../controls/slider";
import { mountRangedSlider } from "../controls/slider";
import { mountSpinner } from "../controls/spinner";
import { mountDropSelect } from "../controls/drop-select";
import { mountListBox } from "../controls/list-box";
import { mountProgressBar } from "../controls/progress";
import { mountProgressRing } from "../controls/progress";
import { createNotifier, type ComponentDemo } from "./types";

/* ─── shared plumbing ──────────────────────────────────────────────────────── */

/** Append the demo wrapper to `host` and return its definite-height body. */
function demoBody(host: HTMLElement): HTMLElement {
  const body = el("div", { class: "cg-fill" });
  host.appendChild(el("div", { class: "cg-demo" }, [body]));
  return body;
}

/** A centered row of cells (spinner / select atoms). */
function demoRow(host: HTMLElement): HTMLElement {
  const row = el("div", { class: "cg-cell-row" });
  host.appendChild(el("div", { class: "cg-demo" }, [row]));
  return row;
}

/** A local numeric store (one value + notifier — the demo's engine). */
function createNumberStore(initial: number): {
  read(): number;
  write(value: number): void;
  subscribe(cb: () => void): () => void;
} {
  let value = initial;
  const notifier = createNotifier();
  return {
    read: () => value,
    write: (next) => {
      value = next;
      notifier.notify();
    },
    subscribe: (cb) => notifier.subscribe(cb),
  };
}

/** The slider options the color-ranges demos use (mirrored defaults). */
const SLIDER_OPTIONS = {
  thickness: 14,
  snapping: false,
  centerMarkers: true,
  centerMarkerMode: "lines" as const,
};

// ─── `value-slider` — the neutral one-thumb slider ───────────────────────────

const valueSliderDemo: ComponentDemo = {
  id: "value-slider",
  label: "Value Slider",
  subtitle: "The neutral 1D slider — the color-ranges settings with no colored body",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="12" x2="21" y2="12"/><circle cx="14" cy="12" r="3.4" fill="var(--dock-card, #13131c)"/><line x1="6" y1="9.4" x2="6" y2="14.6" opacity="0.4"/><line x1="12" y1="9.4" x2="12" y2="14.6" opacity="0.4"/><line x1="18" y1="9.4" x2="18" y2="14.6" opacity="0.4"/></svg>`,
  canvas: false,
  mount(host) {
    const store = createNumberStore(42);
    const dispose = mountSlider(
      {
        getMin: () => 0,
        getMax: () => 100,
        getStep: () => 5,
        getValue: () => store.read(),
        onValueChange: (cb) => store.subscribe(cb),
        setValue: (v) => store.write(v),
        getOptions: () => SLIDER_OPTIONS,
      },
      demoBody(host),
    );
    return () => {
      dispose();
      host.replaceChildren();
    };
  },
};

// ─── `ranged-slider` — the two-thumbs interval slider ────────────────────────

const rangedSliderDemo: ComponentDemo = {
  id: "ranged-slider",
  label: "Ranged Slider",
  subtitle: "Two thumbs with the highlighted interval between them — the range control",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="12" x2="21" y2="12"/><circle cx="8" cy="12" r="3.2" fill="var(--dock-card, #13131c)"/><circle cx="16" cy="12" r="3.2" fill="var(--dock-card, #13131c)"/><line x1="8" y1="18.5" x2="16" y2="18.5" opacity="0.55"/></svg>`,
  canvas: false,
  mount(host) {
    let low = 25;
    let high = 68;
    const notifier = createNotifier();
    const dispose = mountRangedSlider(
      {
        getMin: () => 0,
        getMax: () => 100,
        getStep: () => 5,
        getLow: () => low,
        getHigh: () => high,
        onRangeChange: (cb) => notifier.subscribe(cb),
        setLow: (v) => {
          low = v;
          notifier.notify();
        },
        setHigh: (v) => {
          high = v;
          notifier.notify();
        },
        getOptions: () => SLIDER_OPTIONS,
      },
      demoBody(host),
    );
    return () => {
      dispose();
      host.replaceChildren();
    };
  },
};

// ─── `spinner-input` — the spinner input box ────────────────────────────────

const spinnerDemo: ComponentDemo = {
  id: "spinner-input",
  label: "Spinner Input",
  subtitle: "The custom number box — tick by click, or hold to spin continuously",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3.5" width="14" height="17" rx="2.4"/><path d="M9 8.5l3-2.5 3 2.5"/><path d="M9 15.5l3 2.5 3-2.5"/></svg>`,
  canvas: false,
  mount(host) {
    const row = demoRow(host);
    const store = createNumberStore(48);
    const dispose = mountSpinner(
      {
        getValue: () => store.read(),
        onValueChange: (cb) => store.subscribe(cb),
        setValue: (v) => store.write(v),
      },
      row,
      { min: 0, max: 100, step: 1, label: "Spinner value" },
    );
    return () => {
      dispose();
      host.replaceChildren();
    };
  },
};

// ─── `drop-select` — the drop selection list ────────────────────────────────

const dropSelectDemo: ComponentDemo = {
  id: "drop-select",
  label: "Drop Select",
  subtitle: "The custom selection list — the native select's themed replacement",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2.4"/><path d="M9.5 11.5l3 2.5 3-2.5"/></svg>`,
  canvas: false,
  mount(host) {
    const row = demoRow(host);
    let value = "focus";
    const notifier = createNotifier();
    const dispose = mountDropSelect(
      {
        getOptions: () => [
          { value: "bright", label: "Bright" },
          { value: "dim", label: "Dim" },
          { value: "focus", label: "Focus" },
          { value: "night", label: "Night" },
        ],
        getValue: () => value,
        onValueChange: (cb) => notifier.subscribe(cb),
        setValue: (v) => {
          value = v;
          notifier.notify();
        },
      },
      row,
      { label: "View mode" },
    );
    return () => {
      dispose();
      host.replaceChildren();
    };
  },
};

// ─── `list-box` — the multi-selection list box ───────────────────────────────

const listBoxDemo: ComponentDemo = {
  id: "list-box",
  label: "List Box",
  subtitle: "The multi-selection list — every item toggles: select and deselect",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3.5" width="16" height="17" rx="2.4"/><path d="M8 9l1.8 1.8L13 7.6" opacity="0.9"/><path d="M8 14.5h8" opacity="0.55"/><path d="M8 17.5h5" opacity="0.55"/></svg>`,
  canvas: false,
  mount(host) {
    const body = demoBody(host);
    const items = [
      { value: "layers", label: "Layers panel" },
      { value: "board", label: "Board panel" },
      { value: "colors", label: "Colors panel" },
      { value: "nodes", label: "Node graph" },
      { value: "tracks", label: "Track editor" },
    ];
    const selected = new Set(["layers", "colors"]);
    const notifier = createNotifier();
    const dispose = mountListBox(
      {
        getItems: () => items,
        isSelected: (value) => selected.has(value),
        onSelectionChange: (cb) => notifier.subscribe(cb),
        setSelected: (value, next) => {
          if (next) selected.add(value);
          else selected.delete(value);
          notifier.notify();
        },
      },
      body,
      { label: "Visible panels", height: "150px" },
    );
    return () => {
      dispose();
      host.replaceChildren();
    };
  },
};

// ─── `progress-bar` — the animated linear indicator ─────────────────────────

const progressBarDemo: ComponentDemo = {
  id: "progress-bar",
  label: "Progress Bar",
  subtitle: "The linear progress indicator — determinate sweep (and indeterminate mode)",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="9.5" width="18" height="5" rx="2.5"/><path d="M5 12h9" stroke-width="3.4"/></svg>`,
  canvas: false,
  mount(host) {
    const row = demoRow(host);
    let fraction = 0.18;
    const notifier = createNotifier();
    const dispose = mountProgressBar(
      {
        getFraction: () => fraction,
        onProgressChange: (cb) => notifier.subscribe(cb),
      },
      row,
      { label: "Import progress" },
    );
    // the canned engine: the job steadily advances, resetting at the end
    const timer = window.setInterval(() => {
      fraction = fraction >= 1 ? 0 : Math.min(1, fraction + 0.035);
      notifier.notify();
    }, 90);
    return () => {
      window.clearInterval(timer);
      dispose();
      host.replaceChildren();
    };
  },
};

// ─── `progress-ring` — the animated circular indicator ──────────────────────

const progressRingDemo: ComponentDemo = {
  id: "progress-ring",
  label: "Progress Ring",
  subtitle: "The circular progress indicator — the arc + the centered percentage",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.4"/><path d="M12 3.6a8.4 8.4 0 0 1 8.4 8.4" stroke-width="3"/></svg>`,
  canvas: false,
  mount(host) {
    const row = demoRow(host);
    let fraction = 0.62;
    const notifier = createNotifier();
    const dispose = mountProgressRing(
      {
        getFraction: () => fraction,
        onProgressChange: (cb) => notifier.subscribe(cb),
      },
      row,
      { size: 56, thickness: 6, label: "Render progress" },
    );
    const timer = window.setInterval(() => {
      fraction = fraction >= 1 ? 0 : Math.min(1, fraction + 0.028);
      notifier.notify();
    }, 90);
    return () => {
      window.clearInterval(timer);
      dispose();
      host.replaceChildren();
    };
  },
};

/** The CONTROL-ATOM demos, in gallery display order. */
export const CONTROL_DEMOS: readonly ComponentDemo[] = [
  valueSliderDemo,
  rangedSliderDemo,
  spinnerDemo,
  dropSelectDemo,
  listBoxDemo,
  progressBarDemo,
  progressRingDemo,
];
