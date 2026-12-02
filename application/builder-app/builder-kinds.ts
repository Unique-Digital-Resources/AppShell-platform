/**
 * Application Builder — Node KIND Registry
 * ==========================================
 * The APPLICATION BUILDER's node-kind catalog (application/builder-app):
 * what a node MEANS in the builder app — the four domain-defined node
 * CATEGORIES the builder wires together over the SAME nodes-graph
 * foundation the graphics app's node editor uses:
 *
 *   - Layout     — the project's own UI DOCKING SYSTEM as nodes (docking
 *                  layout: tabs/col/row parents, embed host, the direct
 *                  dock holding a css layout + UI content) + the CSS
 *                  layout sub-category (flow row/col, grid, absolute);
 *   - Components — the project's REUSABLE UI component catalog (the
 *                  live gallery's ComponentDemo ids) as nodes;
 *   - Foundations — the reusable foundations: utilities, relations,
 *                  environments (the domain-foundation's own list);
 *   - Objects    — PROCESSED DOCUMENT OBJECTS: an Object node with
 *                  property-GROUP inputs, property-group nodes with
 *                  property-UNIT inputs, property-unit leaves — the same
 *                  group/unit semantics the track editor + the
 *                  object-properties dock model (TrackChannelGroup).
 *
 * Sockets are TYPED (the foundation enforces type equality on links):
 * "layout", "css", "component", "foundation", "group", "unit". Sockets
 * are NEVER persisted — rebuildNodeSockets (application/domain-engine/
 * node-kinds.ts) rebuilds them from this registry at parse time.
 *
 * Architecture position: application/builder-app (application-specific
 * composition config + kind catalog).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine),
 * §5.4; the docking-rules sub-page on the website's Documentation page.
 */

import type { NodeSocket } from "@shared/domain-foundation";

// ─── Socket types (links require equal types on both ends) ──────────────────

/** The builder's socket type tags — one per node family, plus the two
 *  object-property carriers (group / unit, mirroring the track editor's
 *  prop-group → unit-channel model). */
export const BUILDER_SOCKET_TYPES = [
  "layout",
  "css",
  "component",
  "foundation",
  "group",
  "unit",
] as const;

/** The four domain-defined node categories. */
export type BuilderCategory = "Layout" | "Components" | "Foundations" | "Objects";

/** One builder node kind: category + subcategory + sockets + payload. */
export interface BuilderKindDef {
  /** Node kind tag (the persisted `kind` on GraphNode). */
  kind: string;
  /** The domain-defined category (Layout / Components / Foundations / Objects). */
  category: BuilderCategory;
  /** The category's sub-section (e.g. "Docking layout", "Environments"). */
  subcategory: string;
  /** Default node name + palette label. */
  label: string;
  /** One-line description (palette tooltips + docs). */
  description: string;
  /** Default payload (JSON-safe scalars; persisted with the node). */
  payload: Record<string, string | number | boolean>;
  /** Input sockets (each accepts at most one incoming link). */
  inputs: { id: string; type: string; label: string }[];
  /** Output sockets (fan-out allowed). */
  outputs: { id: string; type: string; label: string }[];
}

// ─── The catalog ─────────────────────────────────────────────────────────────

/** Socket shorthand. */
const sock = (id: string, type: string, label: string): { id: string; type: string; label: string } => ({
  id,
  type,
  label,
});

/** Four typed layout-child inputs (tabs / col / row parents). */
const childInputs = () => [
  sock("child-1", "layout", "Child 1"),
  sock("child-2", "layout", "Child 2"),
  sock("child-3", "layout", "Child 3"),
  sock("child-4", "layout", "Child 4"),
];

/** Six typed unit inputs (a property group's unit channels). */
const unitInputs = () => [
  sock("unit-1", "unit", "Unit 1"),
  sock("unit-2", "unit", "Unit 2"),
  sock("unit-3", "unit", "Unit 3"),
  sock("unit-4", "unit", "Unit 4"),
  sock("unit-5", "unit", "Unit 5"),
  sock("unit-6", "unit", "Unit 6"),
];

/** Four typed group inputs (an object's property groups). */
const groupInputs = () => [
  sock("group-1", "group", "Group 1"),
  sock("group-2", "group", "Group 2"),
  sock("group-3", "group", "Group 3"),
  sock("group-4", "group", "Group 4"),
];

/** Every builder node kind, in category / subcategory / palette order. */
export const BUILDER_KINDS: readonly BuilderKindDef[] = [
  // ---- Layout · Docking layout (the project's own docking system) ----
  {
    kind: "layout.tabs-parent",
    category: "Layout",
    subcategory: "Docking layout",
    label: "Tabs Parent",
    description: "A tabs group node — children become tabs, one active child rendered.",
    payload: {},
    inputs: childInputs(),
    outputs: [sock("parent", "layout", "Parent")],
  },
  {
    kind: "layout.col-parent",
    category: "Layout",
    subcategory: "Docking layout",
    label: "Column Parent",
    description: "A vertical split container node — children stack top to bottom.",
    payload: {},
    inputs: childInputs(),
    outputs: [sock("parent", "layout", "Parent")],
  },
  {
    kind: "layout.row-parent",
    category: "Layout",
    subcategory: "Docking layout",
    label: "Row Parent",
    description: "A horizontal split container node — children line up left to right.",
    payload: {},
    inputs: childInputs(),
    outputs: [sock("parent", "layout", "Parent")],
  },
  {
    kind: "layout.embed-host",
    category: "Layout",
    subcategory: "Docking layout",
    label: "Embed Host",
    description: "A promoted dock hosting an embedded child dock at its edges.",
    payload: {},
    inputs: [sock("center", "layout", "Center child")],
    outputs: [sock("host", "layout", "Host")],
  },
  {
    kind: "layout.dock",
    category: "Layout",
    subcategory: "Docking layout",
    label: "Dock",
    description: "A direct dock: a css layout plus one content component.",
    payload: { contentType: "board" },
    inputs: [sock("css-layout", "css", "CSS layout"), sock("content", "component", "Content")],
    outputs: [sock("dock", "layout", "Dock")],
  },

  // ---- Layout · CSS layout ----
  {
    kind: "css.flow-row",
    category: "Layout",
    subcategory: "CSS layout",
    label: "Flow Row",
    description: "CSS flow layout: children flow left to right with a gap.",
    payload: { gap: 8 },
    inputs: [],
    outputs: [sock("css", "css", "CSS")],
  },
  {
    kind: "css.flow-col",
    category: "Layout",
    subcategory: "CSS layout",
    label: "Flow Column",
    description: "CSS flow layout: children flow top to bottom with a gap.",
    payload: { gap: 8 },
    inputs: [],
    outputs: [sock("css", "css", "CSS")],
  },
  {
    kind: "css.grid",
    category: "Layout",
    subcategory: "CSS layout",
    label: "CSS Grid",
    description: "CSS grid layout: children placed on a track grid with a gap.",
    payload: { gap: 8 },
    inputs: [],
    outputs: [sock("css", "css", "CSS")],
  },
  {
    kind: "css.absolute",
    category: "Layout",
    subcategory: "CSS layout",
    label: "Absolute",
    description: "CSS absolute layout: children positioned at explicit offsets.",
    payload: {},
    inputs: [],
    outputs: [sock("css", "css", "CSS")],
  },

  // ---- Components (the project's reusable UI catalog) ----
  {
    kind: "component.board",
    category: "Components",
    subcategory: "Reusable UI components",
    label: "Board",
    description: "The 2D vector canvas component (shapes, groups, gradients).",
    payload: { demoId: "board" },
    inputs: [],
    outputs: [sock("component", "component", "Component")],
  },
  {
    kind: "component.node-graph",
    category: "Components",
    subcategory: "Reusable UI components",
    label: "Node Graph",
    description: "The graph-nodes editor component (nodes, sockets, wires).",
    payload: { demoId: "node-graph" },
    inputs: [],
    outputs: [sock("component", "component", "Component")],
  },
  {
    kind: "component.track-editor",
    category: "Components",
    subcategory: "Reusable UI components",
    label: "Track Editor",
    description: "The animation timeline component (prop groups, units, keyframes).",
    payload: { demoId: "track-editor" },
    inputs: [],
    outputs: [sock("component", "component", "Component")],
  },
  {
    kind: "component.color-wheel",
    category: "Components",
    subcategory: "Reusable UI components",
    label: "Color Wheel",
    description: "The multi-shape hue wheel picker component.",
    payload: { demoId: "color-wheel" },
    inputs: [],
    outputs: [sock("component", "component", "Component")],
  },
  {
    kind: "component.color-ramp",
    category: "Components",
    subcategory: "Reusable UI components",
    label: "Color Ramp",
    description: "The multi-stop gradient editor component.",
    payload: { demoId: "color-ramp" },
    inputs: [],
    outputs: [sock("component", "component", "Component")],
  },
  {
    kind: "component.swatches",
    category: "Components",
    subcategory: "Reusable UI components",
    label: "Swatch Grid",
    description: "The swatch palette groups component with picker tabs.",
    payload: { demoId: "color-picker" },
    inputs: [],
    outputs: [sock("component", "component", "Component")],
  },
  {
    kind: "component.table-editor",
    category: "Components",
    subcategory: "Reusable UI components",
    label: "Table Editor",
    description: "The spreadsheet component (ranges, merges, formulas).",
    payload: { demoId: "table-editor" },
    inputs: [],
    outputs: [sock("component", "component", "Component")],
  },
  {
    kind: "component.kanban",
    category: "Components",
    subcategory: "Reusable UI components",
    label: "Kanban Board",
    description: "The drag-and-drop task cards component.",
    payload: { demoId: "kanban" },
    inputs: [],
    outputs: [sock("component", "component", "Component")],
  },
  {
    kind: "component.calendar",
    category: "Components",
    subcategory: "Reusable UI components",
    label: "Period Calendar",
    description: "The month calendar component with period bands.",
    payload: { demoId: "period-calendar" },
    inputs: [],
    outputs: [sock("component", "component", "Component")],
  },
  {
    kind: "component.world-map",
    category: "Components",
    subcategory: "Reusable UI components",
    label: "World Map Orb",
    description: "The circular globe instrument component.",
    payload: { demoId: "world-map" },
    inputs: [],
    outputs: [sock("component", "component", "Component")],
  },

  // ---- Foundations · utilities ----
  {
    kind: "foundation.filter-set",
    category: "Foundations",
    subcategory: "Utilities",
    label: "Filter Set",
    description: "The reusable named-slot FilterSet utility (AND-combined filters).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.tagging",
    category: "Foundations",
    subcategory: "Utilities",
    label: "Tagging",
    description: "The reusable tagging utility (vocabulary + entity assignments).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },

  // ---- Foundations · relations ----
  {
    kind: "foundation.relation-ordered",
    category: "Foundations",
    subcategory: "Relations",
    label: "Ordered Relation",
    description: "The generic ordered-parenting relation (children, roots, subtrees).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.relation-scene",
    category: "Foundations",
    subcategory: "Relations",
    label: "Scene Relation",
    description: "The unordered scene-tree relation (sort-key display order).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },

  // ---- Foundations · environments (the domain-foundation list) ----
  {
    kind: "foundation.env-docking",
    category: "Foundations",
    subcategory: "Environments",
    label: "Docking Environment",
    description: "The headless docking-layout tree environment.",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.env-animation-track",
    category: "Foundations",
    subcategory: "Environments",
    label: "Animation Track Environment",
    description: "The headless timeline environment (tracks, channels, keyframes).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.env-canvas2d",
    category: "Foundations",
    subcategory: "Environments",
    label: "Canvas 2D Environment",
    description: "The headless 2D board environment (shapes, geometry, lattice).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.env-node-graph",
    category: "Foundations",
    subcategory: "Environments",
    label: "Node Graph Environment",
    description: "The headless graph-nodes environment (typed sockets, links).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.env-layers",
    category: "Foundations",
    subcategory: "Environments",
    label: "Layer Tree Environment",
    description: "The headless layer-tree environment.",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.env-color",
    category: "Foundations",
    subcategory: "Environments",
    label: "Color Environment",
    description: "The headless color environment (palettes, swatches).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.env-audio",
    category: "Foundations",
    subcategory: "Environments",
    label: "Audio Environment",
    description: "The headless audio environment (waveform peaks, clips).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.env-table-grid",
    category: "Foundations",
    subcategory: "Environments",
    label: "Table Grid Environment",
    description: "The headless spreadsheet environment (cells, ranges).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.env-team-task",
    category: "Foundations",
    subcategory: "Environments",
    label: "Team Task Environment",
    description: "The headless team-task environment (boards, cards, people).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.env-geo",
    category: "Foundations",
    subcategory: "Environments",
    label: "Geo Environment",
    description: "The headless geo environment (region tree, cascades).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },
  {
    kind: "foundation.env-world3d",
    category: "Foundations",
    subcategory: "Environments",
    label: "World 3D Environment",
    description: "The headless 3D world environment (scene tree, camera).",
    payload: {},
    inputs: [],
    outputs: [sock("foundation", "foundation", "Foundation")],
  },

  // ---- Objects (processed document objects) ----
  {
    kind: "object.object",
    category: "Objects",
    subcategory: "Objects",
    label: "Object",
    description: "A processed document object carrying property groups.",
    payload: {},
    inputs: groupInputs(),
    outputs: [sock("object", "object", "Object")],
  },
  {
    kind: "object.prop-group",
    category: "Objects",
    subcategory: "Objects",
    label: "Property Group",
    description: "A property group node — its value is formed by unit channels.",
    payload: { groupKey: "position", label: "Position" },
    inputs: unitInputs(),
    outputs: [sock("group", "group", "Group")],
  },
  {
    kind: "object.prop-unit",
    category: "Objects",
    subcategory: "Objects",
    label: "Property Unit",
    description: "A property unit node — one unit channel with its unit of measure.",
    payload: { unit: "px", channel: "x" },
    inputs: [],
    outputs: [sock("unit", "unit", "Unit")],
  },
];

// ─── Lookups ─────────────────────────────────────────────────────────────────

/** The kind definitions grouped for the palette: category → subcategory → defs. */
export function builderKindGroups(): {
  category: BuilderCategory;
  subcategory: string;
  kinds: readonly BuilderKindDef[];
}[] {
  const out: { category: BuilderCategory; subcategory: string; kinds: BuilderKindDef[] }[] = [];
  for (const def of BUILDER_KINDS) {
    const bucket = out.find((g) => g.category === def.category && g.subcategory === def.subcategory);
    if (bucket) bucket.kinds.push(def);
    else out.push({ category: def.category, subcategory: def.subcategory, kinds: [def] });
  }
  return out;
}

/** Look a kind tag up (undefined for non-builder kinds). */
export function builderKindOf(kind: string): BuilderKindDef | undefined {
  return BUILDER_KINDS.find((d) => d.kind === kind);
}

/** A kind's socket lists, as the node-graph foundation's NodeSocket[]. */
export function builderSocketsOf(
  kind: string | BuilderKindDef,
): { inputs: NodeSocket[]; outputs: NodeSocket[] } {
  const def = typeof kind === "string" ? builderKindOf(kind) : kind;
  if (!def) return { inputs: [], outputs: [] };
  return {
    inputs: def.inputs.map((s) => ({ id: s.id, type: s.type, label: s.label })),
    outputs: def.outputs.map((s) => ({ id: s.id, type: s.type, label: s.label })),
  };
}
