/**
 * Reusable UI (vanilla) — Controls (public boundary)
 * ==================================================
 * The CONTROL ATOMS module: the seven custom controls that replace the
 * browser's built-in form controls and extend the atom kit —
 *
 *   - `mountSlider` / `mountRangedSlider` — the neutral 1D sliders (the
 *     color-ranges settings on a neutral track; the ranged one carries two
 *     thumbs with the interval between them);
 *   - `mountSpinner` — the spinner input box (tick or continuous spin),
 *     replacing the native number input;
 *   - `mountDropSelect` — the drop selection list, replacing the native
 *     select;
 *   - `mountListBox` — the multi-selection list box (select + deselect);
 *   - `mountProgressBar` / `mountProgressRing` — the progress indicators
 *     (determinate + indeterminate).
 *
 * Every control styles itself through `controls.css` (imported once here)
 * over the `--dock-*` theme variables — including the padding/gap/radius
 * tokens, which shape the controls' real geometry.
 *
 * Architecture position: shared/reusable-ui/vanilla/controls (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "./controls.css";

export {
  DEFAULT_SLIDER_OPTIONS,
  mountRangedSlider,
  mountSlider,
  type RangedSliderContext,
  type SliderContext,
  type SliderOptions,
} from "./slider";
export { mountSpinner, type SpinnerContext, type SpinnerOptions } from "./spinner";
export {
  mountDropSelect,
  type DropSelectContext,
  type SelectOption,
} from "./drop-select";
export {
  mountListBox,
  type ListBoxContext,
  type ListItem,
} from "./list-box";
export {
  mountProgressBar,
  mountProgressRing,
  type ProgressContext,
} from "./progress";
