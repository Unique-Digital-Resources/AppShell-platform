/**
 * Application Builder — the FOCUSED default document
 * ====================================================
 * The builder app reuses the graphics document machinery, so a FRESH
 * install would otherwise boot the graphics DEFAULT document (5 layers +
 * shapes + timelines + the graphics graph). A GRAPH-ONLY seed is not
 * enough either: the document engine's self-healing `ensureShapeNodes`
 * pass re-derives one shape node per LAYER on the first queued sync — the
 * graphics default's layers would re-pollute the builder graph minutes
 * after any graph-only replacement.
 *
 * So the builder seeds its OWN default DOCUMENT instead (the composition's
 * createWebApplication `defaultDocument` opt, used only while no document
 * is persisted under the builder's own key): a clean builder document —
 * no layers, no shapes, no timelines — carrying the starter builder graph:
 *
 *   an App Object (processed document object) with a Position property
 *   group wired to two property units (X px / Y px); a Dock (the docking
 *   system's direct dock) taking a CSS Flow Column layout + a Board
 *   component; both wired into a Column Parent.
 *
 * The [graph] lines use the codec's builder payload form (ONE quoted JSON
 * token; sockets rebuild from the kind registry at parse). After the first
 * autosave the persisted document always wins.
 *
 * Architecture position: application/builder-app (application-specific
 * composition config).
 * Spec: docs/02-formal-architecture-specification.md §5.4.
 */

import { builderKindOf } from "./builder-kinds";

/** One seed node spec (position + payload), kept beside its link set. */
interface SeedNode {
  id: string;
  kind: string;
  name: string;
  x: number;
  y: number;
  payload: Record<string, string | number | boolean>;
}

const SEED_NODES: SeedNode[] = [
  { id: "nd1", kind: "css.flow-col", name: "Flow Column", x: 40, y: 60, payload: { gap: 8 } },
  { id: "nd2", kind: "component.board", name: "Board", x: 40, y: 190, payload: { demoId: "board" } },
  { id: "nd3", kind: "layout.dock", name: "Dock", x: 300, y: 100, payload: { contentType: "board" } },
  { id: "nd4", kind: "layout.col-parent", name: "Column Parent", x: 560, y: 60, payload: {} },
  { id: "nd5", kind: "object.object", name: "App Object", x: 560, y: 330, payload: {} },
  { id: "nd6", kind: "object.prop-group", name: "Position", x: 300, y: 470, payload: { groupKey: "position", label: "Position" } },
  { id: "nd7", kind: "object.prop-unit", name: "X", x: 40, y: 430, payload: { unit: "px", channel: "x" } },
  { id: "nd8", kind: "object.prop-unit", name: "Y", x: 40, y: 570, payload: { unit: "px", channel: "y" } },
];

/** The seed links (fromNodeId:fromSocket → toNodeId:toSocket). */
const SEED_LINKS: [string, string][] = [
  ["nd1:css", "nd3:css-layout"],
  ["nd2:component", "nd3:content"],
  ["nd3:dock", "nd4:child-1"],
  ["nd7:unit", "nd6:unit-1"],
  ["nd8:unit", "nd6:unit-2"],
  ["nd6:group", "nd5:group-1"],
];

/** Quote + escape a compact-token string value (the codec's `q` helper). */
function q(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * The builder's DEFAULT DOCUMENT (fresh installs only): the clean builder
 * graph — no graphics layers/shapes/timelines, so nothing re-pollutes the
 * builder's node kinds through the document engine's self-healing passes.
 */
export const BUILDER_DEFAULT_DOCUMENT: string = (() => {
  const lines: string[] = ["!graphics v1", "", "[meta]", 'name "Application Builder"', "", "[graph]", "view 0 0 0.8", "grid dots 40 4"];
  for (const n of SEED_NODES) {
    if (!builderKindOf(n.kind)) continue; // the seed is registry-validated
    const payload = Object.keys(n.payload).length > 0 ? ` ${q(JSON.stringify(n.payload))}` : "";
    lines.push(`node ${q(n.id)} ${n.kind} ${q(n.name)} ${n.x} ${n.y}${payload}`);
  }
  for (const [from, to] of SEED_LINKS) {
    lines.push(`link ${q(from)} ${q(to)}`);
  }
  return lines.join("\n") + "\n";
})();
