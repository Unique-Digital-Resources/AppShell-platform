/**
 * Team Application — Settings Schema
 * ========================================
 * The team app's user-facing settings. The `ui.*` properties are COPIED
 * VERBATIM from the graphics app's SETTINGS_SCHEMA (same keys, defaults,
 * descriptions and options) — both applications share the same docking
 * shell + theme system, and the persisted `ui.*` values are platform-level
 * preferences that must survive application switches. The graphics app's
 * color-tool settings are NOT duplicated here (no color editors in the
 * team app); the `Settings` class + `asSettingsReader` adapter are reused
 * as-is from the command-system module.
 *
 * Architecture position: application/team-app (application-specific
 * command/registry layer).
 * Spec: docs/02-formal-architecture-specification.md §15.2 (User
 * Configuration), §8 (Command and Action Architecture).
 */

import { ConfigSchema } from "@shared/app-engine";

export const TEAM_SETTINGS_SCHEMA = new ConfigSchema()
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
  .withProperty({
    name: "shortcuts.bindings",
    description: "Persisted keyboard shortcut overrides ({ commandId: chord }, JSON — managed by the Shortcuts settings tab)",
    default: "",
  });

// The Settings class + SettingsReader adapter are shared shell machinery —
// re-exported so team-app consumers import from one place.
export { Settings, asSettingsReader } from "../command-system/settings-schema";
