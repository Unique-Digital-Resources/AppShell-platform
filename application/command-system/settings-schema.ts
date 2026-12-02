/**
 * Application Command System — Settings Schema
 * ==============================================
 * The application's user-facing settings: a `ConfigSchema` (every property
 * has a default + description, numeric mins where meaningful) plus a typed
 * `Settings` view over a `ConfigStore`. Changes persist through the storage
 * backend supplied by the platform adapter (never a browser API directly —
 * docs/02 §6.4).
 *
 * Architecture position: application/command-system (application-specific
 * command/registry layer).
 * Spec: docs/02-formal-architecture-specification.md §15.2 (User
 * Configuration), §8 (Command and Action Architecture); docs/02 §5.1
 * (application-specific command definitions).
 *
 * Ported 1:1 from the reference implementation
 * `src/lib/registries/settings.ts`, plus:
 *   - `Settings.definitions()` — exposes the schema as `SettingDefinition[]`
 *     for the settings panel (UI Integration Contract).
 *   - `asSettingsReader()` — adapts `Settings` to the reusable-ui
 *     `SettingsReader` contract (structural bridge; keeps `Settings` 1:1).
 */

import { ConfigSchema, type ConfigStore } from "@shared/app-engine";
import type { SettingDefinition, SettingsReader } from "@shared/reusable-ui/vanilla/contracts";

export const SETTINGS_SCHEMA = new ConfigSchema()
  .withProperty({ name: "ui.peek_modifier_panel", description: "Modifier to reveal panel headers on hover", default: "ctrl" })
  .withProperty({ name: "ui.peek_modifier_group", description: "Modifier to reveal container/tabs/embed headers", default: "shift" })
  .withProperty({ name: "ui.drag_hints", description: "Show drag-mode hint badge during drags", default: "true" })
  .withProperty({ name: "ui.drop_overlay_blur", description: "Backdrop blur on the drop overlay (px)", default: "6" })
  .withProperty({ name: "ui.drop_box_padding", description: "Ring around every leaf drop box, added on top of the depth-scaled level margin (px) — the switch / float-embed gap between a leaf box and its parent panel frame, constant at every nesting level", default: "28", min: "8" })
  .withProperty({ name: "ui.level_margin", description: "Overlay-only spacing between nesting levels (px) — a parent panel at depth d is inset d×this from its wrapper, so levels never touch while the real dock layout stays flush; must stay above the edge band (7px) so reposition bands remain reachable", default: "10", min: "8" })
  .withProperty({ name: "ui.min_panel_width", description: "Minimum panel width (px)", default: "60", min: "40" })
  .withProperty({ name: "ui.min_panel_height", description: "Minimum panel height (px)", default: "60", min: "40" })
  .withProperty({
    name: "ui.splitter_thickness",
    description: "Thickness of the splitters (px) — between docks and between a tabs bar and its content panel",
    default: "4",
    min: "1",
  })
  .withProperty({ name: "ui.float_min_width", description: "Minimum floating panel width (px)", default: "140", min: "80" })
  .withProperty({ name: "ui.float_min_height", description: "Minimum floating panel height (px)", default: "80", min: "40" })
  .withProperty({ name: "ui.embed_zone_min", description: "Minimum embed zone size (px)", default: "80", min: "40" })
  .withProperty({ name: "ui.embed_padding", description: "Padding around embedded docks (px)", default: "0", min: "0" })
  .withProperty({ name: "ui.theme_id", description: "Active theme id", default: "midnight" })
  .withProperty({
    name: "ui.theme_mode",
    description: "Appearance mode (dark/light/custom mode id) — themes render their variant or user-defined palette for it when they carry one",
    default: "dark",
  })
  .withProperty({
    name: "ui.theme_overrides",
    description: "Persisted per-theme token customizations (JSON, managed by the theme editor)",
    default: "",
  })
  .withProperty({ name: "ui.show_dev_panel", description: "Show the developer tree-view panel", default: "true" })
  .withProperty({ name: "ui.show_connection_dots", description: "Render splitter junction connection dots", default: "true" })
  .withProperty({ name: "ui.animation_duration", description: "Transition duration (ms, 0 disables)", default: "120" })
  .withProperty({ name: "ui.density", description: "Layout density (compact/normal/comfortable)", default: "normal" })
  // ---- color components (the original components' options, exposed as
  // app settings — every mounted instance reads them live) ----
  .withProperty({
    name: "colors.wheel_shape",
    description: "Color wheel: the inner selection shape",
    default: "triangle",
    options: ["triangle", "square", "disk", "none"],
  })
  .withProperty({ name: "colors.wheel_size", description: "Color wheel: inner shape diameter (px)", default: "180", min: "60" })
  .withProperty({ name: "colors.wheel_thickness", description: "Color wheel: hue ring radial thickness (px)", default: "24", min: "4" })
  .withProperty({ name: "colors.wheel_spacing", description: "Color wheel: gap between the inner shape and the ring (px)", default: "8", min: "0" })
  .withProperty({ name: "colors.wheel_rotate_shape", description: "Color wheel: the inner shape rotates to track the wheel hue", default: "false" })
  .withProperty({
    name: "colors.wheel_snap",
    description: "Color wheel: always snap the picked hue to the polar grid",
    default: "false",
  })
  .withProperty({
    name: "colors.wheel_grid_style",
    description: "Color wheel: the snap grid style",
    default: "lines",
    options: ["dots", "lines"],
  })
  .withProperty({
    name: "colors.wheel_shape_snap",
    description: "Color wheel: always snap the inner-shape saturation/value pick to the shape's grid",
    default: "false",
  })
  .withProperty({
    name: "colors.wheel_shape_grid_style",
    description: "Color wheel: the inner-shape snap grid style",
    default: "lines",
    options: ["dots", "lines"],
  })
  .withProperty({
    name: "colors.wheel_shape_grid_subdivisions",
    description: "Color wheel: SUB grid steps between the inner-shape grid's main outlines (0 = main outlines only)",
    default: "2",
    min: "0",
  })
  .withProperty({
    name: "colors.wheel_ring_grid_subdivisions",
    description: "Color wheel: SUB grid steps between the hue ring's main grid ticks (0 = main ticks only)",
    default: "2",
    min: "0",
  })
  .withProperty({
    name: "colors.circle_harmony",
    description: "Color circle: the harmony rule",
    default: "triad",
    options: [
      "custom", "analogous", "complementary", "split-complementary",
      "triad", "square", "compound", "shades", "monochromatic",
    ],
    delayed: true,
  })
  .withProperty({ name: "colors.circle_size", description: "Color circle: hue disk diameter (px)", default: "240", min: "80" })
  .withProperty({ name: "colors.circle_snapping", description: "Color circle: snap markers to the polar grid", default: "false" })
  .withProperty({
    name: "colors.circle_grid_mode",
    description: "Color circle: the snap grid style",
    default: "dots",
    options: ["dots", "lines"],
  })
  .withProperty({ name: "colors.circle_grid_divisions", description: "Color circle: MAIN snap grid divisions around the circle", default: "12", min: "2" })
  .withProperty({
    name: "colors.circle_grid_subdivisions",
    description: "Color circle: SUB grid steps between the main grid lines (0 = no sub grid)",
    default: "4",
    min: "0",
  })
  .withProperty({
    name: "colors.circle_show_harmony_links",
    description: "Color circle: show the radial harmony links",
    default: "true",
    delayed: true,
  })
  .withProperty({ name: "colors.ramp_thickness", description: "Color ramp: gradient bar thickness (px)", default: "32", min: "8" })
  .withProperty({
    name: "colors.ramp_orientation",
    description: "Color ramp: the gradient bar orientation",
    default: "horizontal",
    options: ["horizontal", "vertical"],
  })
  .withProperty({ name: "colors.ramp_snapping", description: "Color ramp: snap stop positions to 0.05 steps and the 0.5 center (also live with Ctrl during a drag)", default: "false" })
  .withProperty({ name: "colors.ramp_center_markers", description: "Color ramp: show the center (0.5) snap marker in the gradient bar", default: "true" })
  .withProperty({
    name: "colors.ramp_center_marker_mode",
    description: "Color ramp: the center snap marker style",
    default: "lines",
    options: ["lines", "dots"],
  })
  .withProperty({ name: "colors.range_thickness", description: "Color ranges: slider track thickness (px)", default: "16", min: "6" })
  .withProperty({ name: "colors.range_snapping", description: "Color ranges: snap slider values to snap steps and the range center (also live with Ctrl during a drag)", default: "false" })
  .withProperty({ name: "colors.range_center_markers", description: "Color ranges: show the center snap marker in the slider tracks", default: "true" })
  .withProperty({
    name: "colors.range_center_marker_mode",
    description: "Color ranges: the center snap marker style",
    default: "lines",
    options: ["lines", "dots"],
  })
  // ---- board (the 2D canvas board component's user-facing options) ----
  .withProperty({
    name: "board.minimap_visible",
    description: "Board: show the minimap overlay (the bottom-right navigation inset)",
    default: "true",
  })
  .withProperty({
    name: "shortcuts.bindings",
    description: "Persisted keyboard shortcut overrides ({ commandId: chord }, JSON — managed by the Shortcuts settings tab)",
    default: "",
  })

/** A typed view over the config store for the settings UI. */
export class Settings {
  constructor(private store: ConfigStore) {}

  get<T extends string | number | boolean>(key: string, fallback: T): T {
    if (typeof fallback === "boolean") return this.store.get_bool(key, fallback) as T;
    if (typeof fallback === "number") return this.store.get_number(key, fallback) as T;
    return this.store.get_string(key, String(fallback)) as T;
  }
  set(key: string, value: string | number | boolean): void {
    this.store.set(key, String(value));
  }
  reset(): void {
    this.store.reset();
  }
  get raw(): ConfigStore {
    return this.store;
  }
  /** Snapshot for the settings UI. */
  snapshot(): Record<string, string> {
    return this.store.load().toObject();
  }

  /**
   * Schema definitions as presented in the settings panel
   * (`SettingDefinition[]` from the UI Integration Contract).
   */
  definitions(): SettingDefinition[] {
    const schema = this.store.schemaName;
    return schema.propertyNames().map((name) => {
      const def = schema.get(name);
      return {
        name,
        description: def?.description ?? "",
        default: def?.default ?? "",
        options: def?.options,
        min: def?.min,
        max: def?.max,
        delayed: def?.delayed,
      };
    });
  }
}

/**
 * Adapt a `Settings` instance to the reusable-ui `SettingsReader` contract
 * (getBool/getNumber/getString). Keeps `Settings` byte-for-byte identical to
 * the reference implementation while satisfying the integration contract.
 */
export function asSettingsReader(settings: Settings): SettingsReader {
  return {
    getBool: (key, fallback) => settings.get(key, fallback),
    getNumber: (key, fallback) => settings.get(key, fallback),
    getString: (key, fallback) => settings.get(key, fallback),
  };
}
