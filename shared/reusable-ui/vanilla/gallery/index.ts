/**
 * Reusable UI (vanilla) — Component-Demos Gallery (public boundary)
 * ================================================================
 * The LIVE component gallery: one `ComponentDemo` per reusable AppShell
 * component, assembled from the four family modules (colors, editors,
 * team & world, shell & docking). Pages consume exactly this surface:
 *
 *   - `DEMO_FAMILIES` — the four families with label + description;
 *   - `COMPONENT_DEMOS` — every demo, family order preserved;
 *   - `demosForApp(ids)` — one app's scoped slice (the whole
 *     shell-docking family + every demo whose id the app's ui-component
 *     gallery lists);
 *   - `themePreviewDemos()` — the fixed ATOM slice the theme editors'
 *     preview columns show (the color ramp, ranges, wheel, circle, picker,
 *     toggles group, button, switch, slider, ranged slider, spinner, drop
 *     select, list box, progress bar & ring, the tabs-group docking example,
 *     badge, avatar, swatches grid, marquee, calendar and the world-map orb
 *     — nothing else);
 *   - `mountDemoCard(demo, host)` — the themed demo CARD helper (mono
 *     caption + `.cg-host`) pages mount a single demo through.
 *
 * The module also pulls in the two stylesheets the gallery needs: its
 * own chrome (gallery.css) and the docking theme fallbacks
 * (../styles/docking.css — the `--dock-*` variables every shared
 * component styles through).
 *
 * Architecture position: shared/reusable-ui/vanilla/gallery (demo
 * assembly — the gallery never becomes a dependency of the reusable
 * components).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04
 * §12 (UI Interaction Lifecycle), §18 (UI Integration Contract).
 */

import "./gallery.css";
import "../styles/docking.css";
import { el } from "../docking/dom";
import { DEMO_FAMILIES, type ComponentDemo } from "./types";
import { COLOR_DEMOS } from "./demos-colors";
import { EDITOR_DEMOS } from "./demos-editors";
import { TEAM_DEMOS } from "./demos-team";
import { CONTROL_DEMOS } from "./demos-controls";
import { SHELL_DEMOS } from "./demos-shell";

export type { ComponentDemo, DemoFamily, DemoFamilyKey } from "./types";
export { DEMO_FAMILIES } from "./types";

/** Every demo, in family order (colors → editors → team → shell). */
export const COMPONENT_DEMOS: readonly ComponentDemo[] = [
  ...COLOR_DEMOS,
  ...EDITOR_DEMOS,
  ...TEAM_DEMOS,
  ...CONTROL_DEMOS,
  ...SHELL_DEMOS,
];

/* ------------------------------------------------------------------ */
/* Theme-preview columns — the fixed ATOM slice                        */
/* ------------------------------------------------------------------ */

/**
 * The THEME-EDITOR preview columns: the atom slice — the color-system
 * atoms, the control atoms (the shared button/switch/toggles-group plus the
 * slider, ranged slider, spinner, drop-select, list-box, progress bar and
 * progress ring), the multi-selection/feedback atoms, the tabs-group
 * docking example and the team & world atoms — nothing else. (The full
 * catalog lives in the components gallery; theme previews show exactly this
 * fixed slice.)
 */
export const THEME_ATOM_COLUMNS: readonly { title: string; ids: readonly string[] }[] = [
  {
    title: "Color System",
    ids: ["color-ramp", "color-ranges", "color-wheel", "color-circle", "color-picker"],
  },
  {
    title: "Controls",
    ids: ["switch", "toggle-group", "shell-button", "value-slider", "ranged-slider", "spinner-input", "drop-select"],
  },
  {
    title: "Selection & Progress",
    ids: ["list-box", "progress-bar", "progress-ring"],
  },
  {
    title: "Docking",
    ids: ["tabs-group"],
  },
  {
    title: "Board & 3D",
    ids: ["board", "scene-3d"],
  },
  {
    title: "Team & World",
    ids: ["badge", "avatar", "marquee", "period-calendar", "world-map"],
  },
];

/**
 * The theme-preview demos as labeled columns (the atom slice, column order
 * preserved, ids resolved against the live catalog).
 */
export function themePreviewDemos(): { title: string; demos: ComponentDemo[] }[] {
  return THEME_ATOM_COLUMNS.map((column) => ({
    title: column.title,
    demos: column.ids
      .map((id) => COMPONENT_DEMOS.find((demo) => demo.id === id))
      .filter((demo): demo is ComponentDemo => demo != null),
  }));
}

/**
 * The demos scoped to ONE application: the whole shell-docking family
 * (the workspace itself belongs to every app) plus every demo whose id
 * appears in the app's ui-component gallery ids.
 */
export function demosForApp(appComponentIds: readonly string[]): ComponentDemo[] {
  const ids = new Set(appComponentIds);
  return COMPONENT_DEMOS.filter(
    (demo) => demo.family === "shell-docking" || ids.has(demo.id),
  );
}

/**
 * Mount ONE demo as the themed demo card: the `.cg-label` caption (the
 * family-colored dot + the demo label) above the `.cg-host` border the
 * demo mounts into. Returns a dispose function that disposes the demo
 * and removes the card. (Pages that own richer layout mount
 * `demo.mount` directly into their own hosts.)
 */
export function mountDemoCard(demo: ComponentDemo, host: HTMLElement): () => void {
  const demoHost = el("div", { class: "cg-host" });
  const label = el("div", { class: "cg-label", "data-family": demo.family }, [
    el("span", { class: "cg-dot" }),
    el("span", {}, [demo.label]),
  ]);
  const card = el("div", { class: "cg-card" }, [label, demoHost]);
  host.appendChild(card);
  const dispose = demo.mount(demoHost);
  return () => {
    dispose();
    card.remove();
  };
}
