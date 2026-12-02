/**
 * Docking Domain Foundation — Operations & Outcomes
 * ==================================================
 *
 * Value-type operations mirroring AppShell `DockingOperation`, ported 1-1
 * from the JS system's `commands/parenting.js`:
 *
 *   Insert        — directional split (or center swap) — cmdInsert
 *   Tab           — group into tabs (4 cases)         — cmdTab
 *   Embed         — promote host + zone/float         — cmdEmbed
 *   Close         — detach a dock                     — cmdClose
 *   SetCollapsed  — toggle collapse (guard last sib)  — cmdToggleCollapse
 *   SetActiveTab  — change active tab                 — cmdSetActiveTab
 *
 * Each operation:
 *   1. clones the layout (candidate),
 *   2. mutates the candidate,
 *   3. normalizes (shared pass),
 *   4. validates (steady-state gate),
 *   5. on success commits (swaps root in) + returns Outcome with UndoData.
 *
 * On failure the original layout is untouched (first violated rule returned).
 *
 * UndoData follows AppShell's "no model snapshot" spirit but, because the
 * TS port prioritizes correctness + id-stability for redo, captures the
 * previous-root clone (cheap for typical docking trees) plus created ids.
 * The DomainEngine wraps this in an ExecutedStep carrying pre/post trees.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import {
  cloneLayout,
  cloneNode,
  detach,
  find,
  getAllIds,
  isAncestorOf,
  makeContainer,
  makePanel,
  maybeUnwrap,
  promoteToEmbed,
  replaceNode,
  swapNodes,
} from "./model";
import type {
  BarSide,
  DockId,
  DockLayout,
  DockNode,
  DropZone,
  EdgeRegion,
  PanelNode,
  CapabilityName,
} from "./types";
import { can, DEFAULT_ZONE_SIZES, type EmbedNode } from "./types";
import { normalize } from "./normalization";
import { validate } from "./validation";
import type { DockingError } from "./error";

/** What is being inserted. `Existing` moves an id; `NewPanel` creates one. */
export type InsertSource =
  | { kind: "existing"; id: DockId }
  | {
      kind: "new-panel";
      label: string;
      contentType?: PanelNode["contentType"];
      capabilities?: Partial<Record<CapabilityName, boolean>>;
      /** Per-dock minimum width (px); 0/undefined = inherit the general minimum. */
      minW?: number;
      /** Per-dock minimum height (px); 0/undefined = inherit the general minimum. */
      minH?: number;
    };

export interface DockingOperationInsert {
  type: "Insert";
  source: InsertSource;
  target: DockId;
  zone: DropZone;
}
export interface DockingOperationTab {
  type: "Tab";
  source: InsertSource;
  target: DockId;
  zone: DropZone;
}
export interface DockingOperationEmbed {
  type: "Embed";
  source: InsertSource;
  target: DockId;
  zone: DropZone;
}
export interface DockingOperationClose { type: "Close"; dock: DockId }
export interface DockingOperationSetCollapsed { type: "SetCollapsed"; dock: DockId; collapsed: boolean }
export interface DockingOperationSetActiveTab { type: "SetActiveTab"; group: DockId; index: number }
export interface DockingOperationReorderTab { type: "ReorderTab"; group: DockId; from: number; to: number }
/** Combine a child tabs group with its parent tabs group — merges the child's
 *  tabs back into the parent at the child's position. */
export interface DockingOperationCombineTabs { type: "CombineTabs"; tabsId: DockId }
/** Change the bar orientation of a tabs group — independent per group. */
export interface DockingOperationSetTabBarSide { type: "SetTabBarSide"; group: DockId; barSide: BarSide }
/** Rename a PANEL (its tab title / header label). Containers are fixed
 *  structural nodes — only panels carry user-facing names. */
export interface DockingOperationSetLabel { type: "SetLabel"; dock: DockId; label: string }
/** TOTAL-FREEDOM REPARENTING: move the source INTO a container (row/col)
 *  as a child at `index` (default: append), or into a tabs group as a tab.
 *  The level-aware overlay's "Into" affordance and the dock-tree editor's
 *  drag-onto-row both execute through this. */
export interface DockingOperationAdopt {
  type: "Adopt";
  source: InsertSource;
  /** The adopting container (row/col: child at index; tabs: tab at index). */
  parent: DockId;
  /** Insertion index within the parent's children; out-of-range clamps. */
  index?: number;
}
/** Reorder a child within its OWN parent (row/col containers — the tabs
 *  analogue of ReorderTab, used by the dock-tree editor's drag handle). */
export interface DockingOperationMoveChild { type: "MoveChild"; parent: DockId; from: number; to: number }
/** Flip a row⇄col container in place (parent-type editing, same children). */
export interface DockingOperationFlipContainer { type: "FlipContainer"; container: DockId }
/** FULL PARENTING-TYPE EDITING: convert a container/tabs group to another
 *  kind in place — row ⇄ col ⇄ tabs — keeping its slot, flexGrow and
 *  children (tabs groups additionally carry activeTab/barSide; converting
 *  TO a tabs group activates the first tab with a top bar). */
export interface DockingOperationConvertContainer {
  type: "ConvertContainer";
  container: DockId;
  to: "row" | "col" | "tabs";
}
/** Dissolve a container: its children splice into its slot in ITS parent
 *  (the container itself disappears). Root containers are rejected. */
export interface DockingOperationUnwrapContainer { type: "UnwrapContainer"; container: DockId }
/**
 * GROUP REPOSITION: create a NEW PARENT of the requested kind and move the
 * selected docks (min 2) into it, in place of the FIRST selected dock's
 * slot (tree order). The contextual "reposition to row/col/tabs/embed"
 * command of the dev panel's multi-selection.
 *   - row / col: `order` picks the children order (default "forward" — the
 *     docks' current tree order).
 *   - tabs: `barSide` picks the new group's bar orientation (default
 *     "top"); the first member becomes the active tab.
 *   - embed: the first selected PANEL/TABS dock becomes the HOST (promoted
 *     in place), the second goes into `zone` (default "right"), the rest
 *     become floats on the host.
 */
export interface DockingOperationGroupReposition {
  type: "GroupReposition";
  /** The selected docks (>= 2, distinct, no ancestor/descendant pairs). */
  docks: DockId[];
  /** The new parent's kind. */
  parent: "row" | "col" | "tabs" | "embed";
  /** row/col: children order. Default "forward" (tree order). */
  order?: "forward" | "reverse";
  /** tabs: the new group's bar side. Default "top". */
  barSide?: BarSide;
  /** embed: which zone the second dock lands in. Default "right". */
  zone?: EdgeRegion;
}

export type DockingOperation =
  | DockingOperationInsert
  | DockingOperationTab
  | DockingOperationEmbed
  | DockingOperationClose
  | DockingOperationSetCollapsed
  | DockingOperationSetActiveTab
  | DockingOperationReorderTab
  | DockingOperationCombineTabs
  | DockingOperationSetTabBarSide
  | DockingOperationSetLabel
  | DockingOperationAdopt
  | DockingOperationMoveChild
  | DockingOperationFlipContainer
  | DockingOperationConvertContainer
  | DockingOperationUnwrapContainer
  | DockingOperationGroupReposition;

/** Inverse payload. `previousTree` is a deep clone of the root before apply. */
export interface UndoData {
  previousTree: DockNode;
  previousNextId: number;
  createdIds: DockId[];
}

export interface DockingOutcome {
  /** Name for history entries, e.g. "docking.insert". */
  name: string;
  undo: UndoData;
  /** Human label for toast/feedback. */
  label: string;
}

/** Resolve a source into a concrete node (possibly creating one). */
function resolveSource(
  layout: DockLayout,
  source: InsertSource,
  created: DockId[],
): DockNode | null {
  if (source.kind === "existing") {
    const found = find(layout.root, source.id);
    return found ? found.node : null;
  }
  const panel = makePanel(layout, source.label, source.contentType ?? "panel");
  // apply per-dock minimum sizes (0/undefined = inherit the general minimum)
  if (typeof source.minW === "number" && source.minW >= 0) panel.minW = source.minW;
  if (typeof source.minH === "number" && source.minH >= 0) panel.minH = source.minH;
  // apply capability flags (undefined = default true, false = restricted)
  if (source.capabilities) {
    if (source.capabilities.embeddable === false) panel.embeddable = false;
    if (source.capabilities.tabbable === false) panel.tabbable = false;
    if (source.capabilities.swappable === false) panel.swappable = false;
    if (source.capabilities.resizable === false) panel.resizable = false;
    if (source.capabilities.collapsible === false) panel.collapsible = false;
    if (source.capabilities.renameable === false) panel.renameable = false;
  }
  created.push(panel.id);
  return panel;
}

/**
 * cmdInsert (commands/parenting.js) — directional split or center swap.
 *  - center ⇒ swap source/target positions (array parents only)
 *  - left/right ⇒ row direction; top/bottom ⇒ col direction
 *  - if target's parent is already the requested direction, splice in
 *  - otherwise wrap {target, source} in a new container of that direction
 */
function applyInsert(
  layout: DockLayout,
  source: InsertSource,
  targetId: DockId,
  zone: DropZone,
  created: DockId[],
): boolean {
  if (zone === "center") {
    if (source.kind !== "existing") return false;
    // swap requires both source and target to be swappable
    const srcFound = find(layout.root, source.id);
    const tgtFound = find(layout.root, targetId);
    if (!can(srcFound?.node, "swappable") || !can(tgtFound?.node, "swappable")) return false;
    // a swap between an ancestor and its own descendant would nest the
    // ancestor inside itself (a cycle) — reject BEFORE corrupting the
    // candidate (validation would catch it too, but this keeps the failure
    // cheap and the error meaningful)
    if (isAncestorOf(layout.root, source.id, targetId)) return false;
    if (isAncestorOf(layout.root, targetId, source.id)) return false;
    return swapNodes(layout, source.id, targetId);
  }
  const isRow = zone === "left" || zone === "right";
  const isFirst = zone === "top" || zone === "left";
  const reqType: "row" | "col" = isRow ? "row" : "col";

  // resolve + detach source first
  const srcNode = resolveSource(layout, source, created);
  if (!srcNode) return false;
  if (source.kind === "existing") {
    if (srcNode.id === targetId) return false;
    if (isAncestorOf(layout.root, srcNode.id, targetId)) return false;
    // TABS-CHILDREN TEAR-OUT: the target is the source's OWN container (a
    // child dropped on its own tabs group's edge). detach() would unwrap a
    // group left with one child and DISSOLVE the target before the split
    // lands — splice the source out WITHOUT the unwrap pass instead (the
    // group keeps its remaining tabs; a group that ends with a single
    // member dissolves at the final normalize pass — the member moves up
    // once the split has landed).
    const srcFound = find(layout.root, srcNode.id);
    const srcParent = srcFound?.parent;
    if (
      srcParent != null &&
      srcParent.id === targetId &&
      (srcParent.type === "row" || srcParent.type === "col" || srcParent.type === "tabs")
    ) {
      srcParent.children.splice(srcFound!.idx as number, 1);
    } else {
      detach(layout, srcNode.id);
    }
    srcNode.flexGrow = 1;
  }

  const tgt = find(layout.root, targetId);
  if (!tgt) return false;
  const { node: tgtNode, parent, idx } = tgt;

  // TARGET IS THE ROOT (e.g. a tabs group that owns the whole layout):
  // wrap {target, source} in a new container and make THAT the root — the
  // same escape applyTab uses. Without this, splitting beside a root-level
  // group (a tab child tearing out of its root tabs group) is rejected.
  if (!parent) {
    const pair = isFirst ? [srcNode, tgtNode] : [tgtNode, srcNode];
    const wrapper = makeContainer(layout, reqType, pair, reqType === "row" ? "Row Group" : "Col Group");
    wrapper.flexGrow = tgtNode.flexGrow;
    tgtNode.flexGrow = 1;
    srcNode.flexGrow = 1;
    layout.root = wrapper;
    return true;
  }

  if (parent.type === "row" || parent.type === "col" || parent.type === "tabs") {
    if (parent.type === reqType) {
      // splice into existing same-direction container
      const at = isFirst ? (idx as number) : (idx as number) + 1;
      parent.children.splice(at, 0, srcNode);
    } else {
      // wrap {tgt, src} in a new container, inheriting tgt's flexGrow
      const pair = isFirst ? [srcNode, tgtNode] : [tgtNode, srcNode];
      const wrapper = makeContainer(layout, reqType, pair, reqType === "row" ? "Row Group" : "Col Group");
      wrapper.flexGrow = tgtNode.flexGrow;
      tgtNode.flexGrow = 1;
      srcNode.flexGrow = 1;
      parent.children[idx as number] = wrapper;
    }
  } else if (parent.type === "embed") {
    // target lives in an embed zone/float — wrap in a container
    const pair = isFirst ? [srcNode, tgtNode] : [tgtNode, srcNode];
    const wrapper = makeContainer(layout, reqType, pair, reqType === "row" ? "Row Group" : "Col Group");
    wrapper.flexGrow = tgtNode.flexGrow;
    tgtNode.flexGrow = 1;
    srcNode.flexGrow = 1;
    if (typeof idx === "string" && idx.startsWith("float:")) {
      parent.floats[Number(idx.slice(6))].node = wrapper;
    } else {
      parent.zones[idx as EdgeRegion] = wrapper;
    }
  }
  return true;
}

/**
 * cmdTab (commands/parenting.js) — 4 cases:
 *  A. source already in target's tabs group + non-center ⇒ just reorient bar
 *  B. target is a tabs node ⇒ push source, activate
 *  C. target's parent is a tabs node ⇒ append to parent group
 *  D. wrap {target, source} in a new tabs node
 */
function applyTab(
  layout: DockLayout,
  source: InsertSource,
  targetId: DockId,
  zone: DropZone,
  created: DockId[],
): boolean {
  const barSide: BarSide = zone === "center" ? "top" : (zone as BarSide);
  const srcNode = resolveSource(layout, source, created);
  if (!srcNode) return false;
  // source must be tabbable to be added as a tab
  if (!can(srcNode, "tabbable")) return false;

  // Case A: source already in target's tabs group
  if (source.kind === "existing") {
    const srcFound = find(layout.root, source.id);
    if (srcFound?.parent?.type === "tabs" && srcFound.parent.id === targetId && zone !== "center") {
      srcFound.parent.barSide = barSide;
      return true;
    }
    if (srcNode.id === targetId) return false;
    if (isAncestorOf(layout.root, srcNode.id, targetId)) return false;
    // SAME-GROUP TEAR-AROUND (the "As Tab" cell of the tabs-children
    // reposition overlay): the source's own group is the target — splice
    // it out WITHOUT the unwrap pass so a group left with one child is
    // not dissolved (case B re-appends it at the end below).
    const srcParent = srcFound?.parent;
    if (
      srcParent != null &&
      srcParent.id === targetId &&
      (srcParent.type === "row" || srcParent.type === "col" || srcParent.type === "tabs")
    ) {
      srcParent.children.splice(srcFound!.idx as number, 1);
    } else {
      detach(layout, srcNode.id);
    }
    srcNode.flexGrow = 1;
  }

  const tgt = find(layout.root, targetId);
  if (!tgt) return false;
  const { node: tgtNode, parent, idx } = tgt;

  // Case B: target is a tabs node — source becomes a new tab (nested if
  // source is itself a tabs group: the parent gets a tab whose content is
  // the child tabs group). The TARGET's existing barSide is PRESERVED so a
  // nested child tabs group can keep its own orientation independent of the
  // parent — e.g. a parent with a vertical-left bar stays vertical-left when
  // a child with a horizontal-bottom bar is dropped in.
  if (tgtNode.type === "tabs") {
    tgtNode.children.push(srcNode);
    tgtNode.activeTab = tgtNode.children.length - 1;
    return true;
  }
  // Case C: target's parent is a tabs node — same nesting behavior; the
  // parent's existing barSide is preserved.
  if (parent?.type === "tabs") {
    parent.children.push(srcNode);
    parent.activeTab = parent.children.length - 1;
    return true;
  }
  // Case D: wrap {target, source} in a new tabs node
  if (!parent) {
    // Target is the root (no parent) — wrap it with the source in a new
    // tabs node and make that the new root. Without this, tabbing an
    // embedded dock with the embed host (when it's the root) fails with
    // "IneligibleDock" because Case D returned false.
    const tabs = {
      id: `d${++layout.nextId}`,
      type: "tabs" as const,
      flexGrow: 1,
      minW: 0,
      minH: 0,
      collapsed: false,
      children: [tgtNode, srcNode],
      activeTab: 1,
      barSide,
      label: "Tab Group",
      contentType: "group" as const,
    };
    created.push(tabs.id);
    tgtNode.flexGrow = 1;
    srcNode.flexGrow = 1;
    layout.root = tabs;
    return true;
  }
  const tabs = {
    id: `d${++layout.nextId}`,
    type: "tabs" as const,
    flexGrow: tgtNode.flexGrow,
    minW: 0,
    minH: 0,
    collapsed: false,
    children: [tgtNode, srcNode],
    activeTab: 1,
    barSide,
    label: "Tab Group",
    contentType: "group" as const,
  };
  created.push(tabs.id);
  tgtNode.flexGrow = 1;
  srcNode.flexGrow = 1;
  // (A tabs parent is impossible here — Case C already returned — so unlike the
  // original source, the "tabs" arm of this container check is omitted.)
  if (parent.type === "row" || parent.type === "col") {
    parent.children[idx as number] = tabs;
  } else if (parent.type === "embed") {
    if (typeof idx === "string" && idx.startsWith("float:")) {
      parent.floats[Number(idx.slice(6))].node = tabs;
    } else {
      parent.zones[idx as EdgeRegion] = tabs;
    }
  }
  return true;
}

/**
 * cmdEmbed (commands/parenting.js, extended):
 *  - row/col/tabs target ⇒ WRAP the parent as the CENTER CONTENT of a new
 *    embed host (the parent keeps its whole subtree; the source lands as a
 *    FLOAT for the center zone or in the dropped EDGE ZONE) — the faithful
 *    "float embedding IN the parent". Removing the last float/zone demotes
 *    the host and splices the parent back out (fully reversible).
 *  - panel target ⇒ promote to embed host if needed
 *  - center zone ⇒ push as float
 *  - directional zone ⇒ evict existing occupant to float, then place source
 */
function applyEmbed(
  layout: DockLayout,
  source: InsertSource,
  targetId: DockId,
  zone: DropZone,
  created: DockId[],
): boolean {
  const tgt = find(layout.root, targetId);
  if (!tgt) return false;

  // PARENT TARGETS (row/col containers, tabs groups) — wrap as the center
  // content of a NEW embed host: the dragged dock floats over the parent's
  // territory (center zone) or occupies one of its edge zones, while the
  // parent's own children keep their layout as the host's center.
  if (tgt.node.type === "row" || tgt.node.type === "col" || tgt.node.type === "tabs") {
    const srcNode = resolveSource(layout, source, created);
    if (!srcNode) return false;
    // source must be embeddable to be placed in an embed zone/float
    if (!can(srcNode, "embeddable")) return false;
    if (source.kind === "existing") {
      if (srcNode.id === targetId) return false;
      // embedding a dock into its own ancestor would nest the ancestor
      // inside itself — reject
      if (isAncestorOf(layout.root, srcNode.id, targetId)) return false;
      detach(layout, srcNode.id);
      srcNode.flexGrow = 1;
    }
    // re-find the target after detach (it may have moved)
    const tgt2 = find(layout.root, targetId);
    if (!tgt2) return false;
    const host = wrapParentAsEmbed(layout, tgt2.node, created);
    placeEmbedPayload(host, srcNode, zone);
    return true;
  }

  const srcNode = resolveSource(layout, source, created);
  if (!srcNode) return false;
  // source must be embeddable to be placed in an embed zone/float
  if (!can(srcNode, "embeddable")) return false;
  if (source.kind === "existing") {
    if (srcNode.id === targetId) return false;
    if (isAncestorOf(layout.root, srcNode.id, targetId)) return false;
    detach(layout, srcNode.id);
    srcNode.flexGrow = 1;
  }

  // re-find target after detach (it may have moved)
  const tgt2 = find(layout.root, targetId);
  if (!tgt2) return false;
  let host = tgt2.node;
  if (host.type !== "embed") {
    const promoted = promoteToEmbed(host as PanelNode | import("./types").TabsNode);
    replaceNode(layout, host.id, promoted);
    host = promoted;
  }
  const embedHost = host as EmbedNode;

  placeEmbedPayload(embedHost, srcNode, zone);
  return true;
}

/** Place the dragged dock on an embed host: center ⇒ new float; an edge ⇒
 *  evict any existing occupant to a float, then occupy the zone. */
function placeEmbedPayload(
  embedHost: EmbedNode,
  srcNode: DockNode,
  zone: DropZone,
): void {
  if (zone === "center") {
    embedHost.floats.push({ node: srcNode, x: 40, y: 40, w: 260, h: 180 });
    return;
  }
  const edge = zone as EdgeRegion;
  const prev = embedHost.zones[edge];
  if (prev) {
    // evict existing occupant to a float
    embedHost.floats.push({ node: prev, x: 60, y: 60, w: 260, h: 180 });
  }
  embedHost.zones[edge] = srcNode;
}

/** Wrap a row/col/tabs parent as the CENTER CONTENT of a new embed host that
 *  takes the parent's slot (the parent keeps its id, flexGrow share and whole
 *  subtree). An empty wrap demotes back by splicing the parent out again. */
function wrapParentAsEmbed(
  layout: DockLayout,
  target: DockNode,
  created: DockId[],
): EmbedNode {
  const label =
    target.type === "row" || target.type === "col"
      ? (target.label ?? `${target.type.toUpperCase()} Group`)
      : target.label;
  const host: EmbedNode = {
    id: `d${++layout.nextId}`,
    type: "embed",
    flexGrow: target.flexGrow,
    minW: target.minW,
    minH: target.minH,
    collapsed: target.collapsed,
    label,
    contentType: "group",
    originalType: target.type as "row" | "col" | "tabs",
    centerNode: target,
    zones: { top: null, bottom: null, left: null, right: null },
    zoneSizes: { ...DEFAULT_ZONE_SIZES },
    floats: [],
  };
  created.push(host.id);
  replaceNode(layout, target.id, host);
  return host;
}

function applyClose(layout: DockLayout, dockId: DockId): boolean {
  const removed = detach(layout, dockId);
  return removed !== null;
}

function applySetCollapsed(layout: DockLayout, dockId: DockId, collapsed: boolean): boolean {
  const found = find(layout.root, dockId);
  if (!found) return false;
  const { node, parent } = found;
  // dock must be collapsible
  if (!can(node, "collapsible")) return false;
  // guard: cannot collapse the last expanded sibling
  if (collapsed && parent && (parent.type === "row" || parent.type === "col" || parent.type === "tabs")) {
    const othersExpanded = parent.children.some((c) => c.id !== node.id && !c.collapsed);
    if (!othersExpanded) return false;
  }
  node.collapsed = collapsed;
  return true;
}

function applySetActiveTab(layout: DockLayout, groupId: DockId, index: number): boolean {
  const found = find(layout.root, groupId);
  if (!found || found.node.type !== "tabs") return false;
  if (index < 0 || index >= found.node.children.length) return false;
  found.node.activeTab = index;
  return true;
}

/**
 * Apply an operation to `layout` in place.
 * On success returns a DockingOutcome with UndoData; on failure returns DockingError
 * and leaves `layout` untouched (because we operate on a candidate clone).
 */
export function applyOperation(
  layout: DockLayout,
  op: DockingOperation,
): { ok: true; outcome: DockingOutcome } | { ok: false; error: DockingError } {
  // Snapshot BEFORE mutation (for undo). clone is independent of `layout`.
  const previousTree = cloneNode(layout.root);
  const previousNextId = layout.nextId;
  const created: DockId[] = [];

  // Operate on a candidate clone so failures leave the original untouched.
  const candidate = cloneLayout(layout);

  let ok = false;
  let label = "";
  let name = "";
  switch (op.type) {
    case "Insert":
      ok = applyInsert(candidate, op.source, op.target, op.zone, created);
      label = `insert → ${op.zone}`;
      name = "docking.insert";
      break;
    case "Tab":
      ok = applyTab(candidate, op.source, op.target, op.zone, created);
      label = `tab → ${op.zone}`;
      name = "docking.tab";
      break;
    case "Embed":
      ok = applyEmbed(candidate, op.source, op.target, op.zone, created);
      label = `embed → ${op.zone}`;
      name = "docking.embed";
      break;
    case "Close":
      ok = applyClose(candidate, op.dock);
      label = `close`;
      name = "docking.close";
      break;
    case "SetCollapsed":
      ok = applySetCollapsed(candidate, op.dock, op.collapsed);
      label = op.collapsed ? "collapse" : "expand";
      name = "docking.collapse";
      break;
    case "SetActiveTab":
      ok = applySetActiveTab(candidate, op.group, op.index);
      label = `active tab ${op.index}`;
      name = "docking.active_tab";
      break;
    case "ReorderTab":
      ok = applyReorderTab(candidate, op.group, op.from, op.to);
      label = `reorder tab ${op.from}→${op.to}`;
      name = "docking.reorder_tab";
      break;
    case "CombineTabs":
      ok = applyCombineTabs(candidate, op.tabsId);
      label = `combine tabs`;
      name = "docking.combine_tabs";
      break;
    case "SetTabBarSide":
      ok = applySetTabBarSide(candidate, op.group, op.barSide);
      label = `bar → ${op.barSide}`;
      name = "docking.set_bar_side";
      break;
    case "SetLabel":
      ok = applySetLabel(candidate, op.dock, op.label);
      label = `rename → ${op.label}`;
      name = "docking.set_label";
      break;
    case "Adopt":
      ok = applyAdopt(candidate, op.source, op.parent, op.index, created);
      label = `adopt → ${op.parent}`;
      name = "docking.adopt";
      break;
    case "MoveChild":
      ok = applyMoveChild(candidate, op.parent, op.from, op.to);
      label = `move child ${op.from}→${op.to}`;
      name = "docking.move_child";
      break;
    case "FlipContainer":
      ok = applyFlipContainer(candidate, op.container);
      label = `flip → ${op.container}`;
      name = "docking.flip_container";
      break;
    case "ConvertContainer":
      ok = applyConvertContainer(candidate, op.container, op.to);
      label = `convert → ${op.to}`;
      name = "docking.convert_container";
      break;
    case "UnwrapContainer":
      ok = applyUnwrapContainer(candidate, op.container);
      label = `unwrap → ${op.container}`;
      name = "docking.unwrap_container";
      break;
    case "GroupReposition":
      ok = applyGroupReposition(candidate, op, created);
      label = `group → ${op.parent}`;
      name = "docking.group_reposition";
      break;
  }

  if (!ok) {
    return { ok: false, error: { kind: "IneligibleDock", id: "source" } };
  }

  // normalize then validate (the canonical pipeline)
  normalize(candidate);
  const verr = validate(candidate.root);
  if (verr) {
    return { ok: false, error: verr };
  }

  // commit: swap candidate root into layout
  layout.root = candidate.root;
  layout.nextId = candidate.nextId;

  return {
    ok: true,
    outcome: {
      name,
      label,
      undo: { previousTree, previousNextId, createdIds: created },
    },
  };
}

/** Reorder a tab within a tabs group (from → to index). */
function applyReorderTab(layout: DockLayout, groupId: DockId, from: number, to: number): boolean {
  const found = find(layout.root, groupId);
  if (!found || found.node.type !== "tabs") return false;
  const children = found.node.children;
  if (from < 0 || from >= children.length) return false;
  if (to < 0 || to >= children.length) return false;
  if (from === to) return true;
  const [moved] = children.splice(from, 1);
  children.splice(to, 0, moved);
  // adjust active tab
  const activeId = found.node.activeTab;
  if (activeId === from) {
    found.node.activeTab = to;
  } else if (from < activeId && to >= activeId) {
    found.node.activeTab = activeId - 1;
  } else if (from > activeId && to <= activeId) {
    found.node.activeTab = activeId + 1;
  }
  return true;
}

/** Combine a child tabs group with its parent tabs group.
 *  The child tabs group (tabsId) must be a tab inside a parent tabs group.
 *  This removes the child from the parent's children and inserts the child's
 *  own tabs in its place — merging back into the parent. */
function applyCombineTabs(layout: DockLayout, tabsId: DockId): boolean {
  const found = find(layout.root, tabsId);
  if (!found) return false;
  const { node, parent, idx } = found;
  if (!parent) return false;
  if (parent.type !== "tabs") return false;
  if (node.type !== "tabs") return false;
  // splice the child's tabs into the parent's children at the child's position
  const childTabs = node.children;
  const at = idx as number; // parent is a tabs node ⇒ idx is a children-array index
  parent.children.splice(at, 1, ...childTabs);
  // adjust active tab — point to the first merged tab
  parent.activeTab = Math.min(at, parent.children.length - 1);
  return true;
}

/** Change the bar orientation (barSide) of a tabs group. Works on any tabs
 *  node — including child tabs groups nested inside a parent — so each level
 *  can have its own independent bar orientation. */
/** Set a PANEL's label (tab title / header). Panels only; the label is
 *  trimmed and capped — an empty result rejects the op. */
function applySetLabel(layout: DockLayout, dockId: DockId, label: string): boolean {
  const found = find(layout.root, dockId);
  if (!found) return false;
  if (found.node.type !== "panel") return false;
  // dock must be renameable (the !renameable capability blocks renames)
  if (!can(found.node, "renameable")) return false;
  const next = String(label ?? "").trim().slice(0, 120);
  if (next.length === 0) return false;
  found.node.label = next;
  return true;
}

function applySetTabBarSide(layout: DockLayout, groupId: DockId, barSide: BarSide): boolean {
  const found = find(layout.root, groupId);
  if (!found || found.node.type !== "tabs") return false;
  found.node.barSide = barSide;
  return true;
}

/** Adopt: move the source INTO a container (row/col child at index, or a
 *  tabs group's tab). Total-freedom parenting — the source keeps its own
 *  flexGrow semantics (reset to 1 like every other move). */
function applyAdopt(
  layout: DockLayout,
  source: InsertSource,
  parentId: DockId,
  index: number | undefined,
  created: DockId[],
): boolean {
  const srcNode = resolveSource(layout, source, created);
  if (!srcNode) return false;
  if (!can(srcNode, "tabbable") && !can(srcNode, "swappable")) return false;
  if (source.kind === "existing") {
    if (srcNode.id === parentId) return false;
    if (isAncestorOf(layout.root, srcNode.id, parentId)) return false;
    // SAME-PARENT REPOSITIONING: adopting into the source's OWN parent must
    // splice the source out WITHOUT the unwrap pass — detach() would
    // dissolve a parent left with one child (or drop it entirely at zero)
    // BEFORE the re-insert lands, orphaning the adopt target.
    const srcFound = find(layout.root, srcNode.id);
    const srcParent = srcFound?.parent;
    if (
      srcParent != null &&
      srcParent.id === parentId &&
      (srcParent.type === "row" || srcParent.type === "col" || srcParent.type === "tabs")
    ) {
      srcParent.children.splice(srcFound!.idx as number, 1);
    } else {
      detach(layout, srcNode.id);
    }
    srcNode.flexGrow = 1;
  }
  const tgt = find(layout.root, parentId);
  if (!tgt) return false;
  const { node: parentNode } = tgt;
  if (parentNode.type !== "row" && parentNode.type !== "col" && parentNode.type !== "tabs") {
    return false;
  }
  // tabs: the adopted dock becomes a TAB (capability + activation)
  if (parentNode.type === "tabs") {
    if (!can(srcNode, "tabbable")) return false;
    const at = Math.max(0, Math.min(parentNode.children.length, index ?? parentNode.children.length));
    parentNode.children.splice(at, 0, srcNode);
    parentNode.activeTab = at;
    return true;
  }
  const at = Math.max(0, Math.min(parentNode.children.length, index ?? parentNode.children.length));
  parentNode.children.splice(at, 0, srcNode);
  return true;
}

/** MoveChild: reorder within a row/col/tabs parent (from → to index). */
function applyMoveChild(layout: DockLayout, parentId: DockId, from: number, to: number): boolean {
  const found = find(layout.root, parentId);
  if (!found) return false;
  const { node: parent } = found;
  if (parent.type !== "row" && parent.type !== "col" && parent.type !== "tabs") return false;
  const children = parent.children;
  if (from < 0 || from >= children.length) return false;
  if (to < 0 || to >= children.length) return false;
  if (from === to) return true;
  const [moved] = children.splice(from, 1);
  children.splice(to, 0, moved);
  if (parent.type === "tabs") {
    // keep the SAME tab active (track the moved node by id)
    const activeId = children[parent.activeTab]?.id;
    const next = children.findIndex((c) => c.id === activeId);
    if (next >= 0) parent.activeTab = next;
  }
  return true;
}

/** FlipContainer: row ⇄ col in place (same id, same children). */
function applyFlipContainer(layout: DockLayout, containerId: DockId): boolean {
  const found = find(layout.root, containerId);
  if (!found) return false;
  const { node, parent, idx } = found;
  if (node.type !== "row" && node.type !== "col") return false;
  const flipped = node.type === "row" ? { ...node, type: "col" as const } : { ...node, type: "row" as const };
  if (!parent) {
    layout.root = flipped;
    return true;
  }
  if (parent.type === "row" || parent.type === "col" || parent.type === "tabs") {
    parent.children[idx as number] = flipped;
    return true;
  }
  if (parent.type === "embed") {
    if (typeof idx === "string" && idx.startsWith("float:")) {
      parent.floats[Number(idx.slice(6))].node = flipped;
    } else {
      parent.zones[idx as EdgeRegion] = flipped;
    }
    return true;
  }
  return false;
}

/** ConvertContainer: row ⇄ col ⇄ tabs in place — full parenting-type
 *  editing. The node keeps its id, slot, flexGrow and children. Converting
 *  to a tabs group activates the first tab with a top bar; converting FROM
 *  a tabs group drops the tab-specific fields. */
function applyConvertContainer(
  layout: DockLayout,
  containerId: DockId,
  to: "row" | "col" | "tabs",
): boolean {
  const found = find(layout.root, containerId);
  if (!found) return false;
  const { node, parent, idx } = found;
  if (node.type !== "row" && node.type !== "col" && node.type !== "tabs") return false;
  if (node.type === to) return false; // no-op conversions reject (no history entry)
  const base = {
    id: node.id,
    flexGrow: node.flexGrow,
    minW: node.minW,
    minH: node.minH,
    collapsed: node.collapsed,
    children: node.children,
    label: node.type === "tabs" ? (node.label ?? "Tab Group") : node.label,
    contentType: "group" as const,
  };
  const converted: DockNode =
    to === "tabs"
      ? {
          ...base,
          type: "tabs" as const,
          activeTab: 0,
          barSide: "top" as const,
          label: node.label ?? "Tab Group",
        }
      : { ...base, type: to };
  if (!parent) {
    layout.root = converted;
    return true;
  }
  if (parent.type === "row" || parent.type === "col" || parent.type === "tabs") {
    parent.children[idx as number] = converted;
    return true;
  }
  if (parent.type === "embed") {
    if (typeof idx === "string" && idx.startsWith("float:")) {
      parent.floats[Number(idx.slice(6))].node = converted;
    } else {
      parent.zones[idx as EdgeRegion] = converted;
    }
    return true;
  }
  return false;
}

/** UnwrapContainer: dissolve a container — its children splice into its own
 *  slot ( flexGrow transfers to the first child, the rest keep theirs). */
function applyUnwrapContainer(layout: DockLayout, containerId: DockId): boolean {
  const found = find(layout.root, containerId);
  if (!found) return false;
  const { node, parent, idx } = found;
  if (!parent) return false; // the root container cannot dissolve
  if (node.type !== "row" && node.type !== "col" && node.type !== "tabs") return false;
  if (node.children.length === 0) return false;
  const kids = [...node.children];
  kids[0] = { ...kids[0], flexGrow: node.flexGrow };
  if (parent.type === "row" || parent.type === "col" || parent.type === "tabs") {
    parent.children.splice(idx as number, 1, ...kids);
    if (parent.type === "tabs") {
      parent.activeTab = Math.min(idx as number, parent.children.length - 1);
    }
    return true;
  }
  if (parent.type === "embed") {
    // an embed zone/float holds exactly ONE node — only a single-child
    // container can dissolve into it
    if (kids.length !== 1) return false;
    if (typeof idx === "string" && idx.startsWith("float:")) {
      parent.floats[Number(idx.slice(6))].node = kids[0];
    } else {
      parent.zones[idx as EdgeRegion] = kids[0];
    }
    return true;
  }
  return false;
}

/**
 * GroupReposition: create a NEW PARENT of the requested kind and move the
 * selected docks (>= 2) into it, at the FIRST selected dock's (tree order)
 * slot. Structural discipline:
 *   - every member is spliced out of its parent WITHOUT the unwrap pass
 *     (an intermediate maybeUnwrap could dissolve a parent that is itself
 *     selected, or shift the anchor's slot out from under the recorded
 *     index — normalization at the end performs the cleanup instead);
 *   - the anchor's insert index is adjusted for selected siblings removed
 *     before it within the same parent;
 *   - the new parent inherits the anchor's flexGrow; members keep theirs.
 */
function applyGroupReposition(
  layout: DockLayout,
  op: DockingOperationGroupReposition,
  created: DockId[],
): boolean {
  // -- resolve + validate the selection ---------------------------------
  const ids = [...new Set(op.docks)];
  if (ids.length < 2) return false;
  const foundById = new Map<DockId, ReturnType<typeof find>>();
  for (const id of ids) {
    const f = find(layout.root, id);
    // every member must exist AND have a slot to leave (the root container
    // can never be regrouped — it would need to move into its own child)
    if (!f || f.parent == null) return false;
    foundById.set(id, f);
  }
  // no member may be an ancestor of another member (moving both would
  // dissolve the ancestor and orphan the computation)
  for (const a of ids) {
    for (const b of ids) {
      if (a !== b && isAncestorOf(layout.root, a, b)) return false;
    }
  }

  // -- members in TREE order (DFS), anchor = the first -------------------
  const treeOrder: DockId[] = [];
  {
    const walk = (n: DockNode): void => {
      treeOrder.push(n.id);
      switch (n.type) {
        case "row":
        case "col":
        case "tabs":
          n.children.forEach(walk);
          return;
        case "embed":
          for (const z of Object.values(n.zones)) if (z) walk(z);
          n.floats.forEach((f) => walk(f.node));
          return;
        default:
          return;
      }
    };
    walk(layout.root);
  }
  const ordered = ids
    .sort((a, b) => treeOrder.indexOf(a) - treeOrder.indexOf(b))
    .map((id) => foundById.get(id)!.node);

  // -- build the new parent ---------------------------------------------
  const reverse = op.order === "reverse";
  const members = reverse ? [...ordered].reverse() : ordered;
  let newParent: DockNode;
  let insertMembers: DockNode[];
  if (op.parent === "row" || op.parent === "col") {
    newParent = makeContainer(
      layout,
      op.parent,
      [],
      op.parent === "row" ? "Row Group" : "Col Group",
    );
    created.push(newParent.id);
    insertMembers = members;
  } else if (op.parent === "tabs") {
    newParent = {
      id: `d${++layout.nextId}`,
      type: "tabs",
      flexGrow: 1,
      minW: 0,
      minH: 0,
      collapsed: false,
      children: [],
      activeTab: 0,
      barSide: op.barSide ?? "top",
      label: "Tab Group",
      contentType: "group",
    };
    created.push(newParent.id);
    insertMembers = members;
  } else {
    // embed: the first PANEL/TABS member hosts; the rest dock into it
    const hostIdx = members.findIndex(
      (m) => m.type === "panel" || m.type === "tabs",
    );
    if (hostIdx < 0) return false; // no promotable host among the selection
    const hostNode = members[hostIdx];
    const rest = members.filter((_, i) => i !== hostIdx);
    const host = promoteToEmbed(hostNode as PanelNode | import("./types").TabsNode);
    const zone = op.zone ?? "right";
    const first = rest[0];
    if (first) host.zones[zone] = first;
    for (const extra of rest.slice(1)) {
      host.floats.push({ node: extra, x: 60, y: 60, w: 260, h: 180 });
    }
    newParent = host;
    insertMembers = [];
  }

  // -- record the anchor's slot BEFORE any removal ------------------------
  const anchor = ordered[0];
  const anchorFound = foundById.get(anchor.id)!;
  const anchorParent = anchorFound.parent;
  const anchorIdx = anchorFound.idx;
  // how many selected members sit BEFORE the anchor within the same parent
  // (their removal shifts the anchor's insert position down)
  let shift = 0;
  if (anchorParent && (anchorParent.type === "row" || anchorParent.type === "col" || anchorParent.type === "tabs")) {
    for (const m of members) {
      if (m === anchor) continue;
      const mf = foundById.get(m.id)!;
      if (mf.parent === anchorParent && typeof mf.idx === "number" && typeof anchorIdx === "number" && mf.idx < anchorIdx) {
        shift++;
      }
    }
  }

  // -- splice every member out WITHOUT the unwrap pass --------------------
  for (const m of members) {
    const mf = find(layout.root, m.id);
    if (!mf || !mf.parent) continue; // the root can never be a member (it has no slot to leave)
    const p = mf.parent;
    if (p.type === "row" || p.type === "col" || p.type === "tabs") {
      p.children.splice(mf.idx as number, 1);
    } else if (p.type === "embed") {
      if (typeof mf.idx === "string" && mf.idx.startsWith("float:")) {
        p.floats.splice(Number(mf.idx.slice(6)), 1);
      } else {
        p.zones[mf.idx as EdgeRegion] = null;
      }
    }
  }

  // -- populate the new parent -------------------------------------------
  if (op.parent === "row" || op.parent === "col" || op.parent === "tabs") {
    (newParent as import("./types").ContainerNode).children.push(...insertMembers);
  }
  newParent.flexGrow = anchor.flexGrow;

  // -- insert the new parent at the anchor's (adjusted) slot --------------
  if (!anchorParent) {
    layout.root = newParent;
    return true;
  }
  if (anchorParent.type === "row" || anchorParent.type === "col" || anchorParent.type === "tabs") {
    const at = Math.max(
      0,
      Math.min(
        anchorParent.children.length,
        (typeof anchorIdx === "number" ? anchorIdx : anchorParent.children.length) - shift,
      ),
    );
    anchorParent.children.splice(at, 0, newParent);
    return true;
  }
  if (anchorParent.type === "embed") {
    if (typeof anchorIdx === "string" && anchorIdx.startsWith("float:")) {
      anchorParent.floats[Number(anchorIdx.slice(6))].node = newParent;
    } else {
      anchorParent.zones[anchorIdx as EdgeRegion] = newParent;
    }
    return true;
  }
  return false;
}

/** Advisory eligibility pre-checks (frontend uses these before committing).
 *  Container (row/col) targets ARE eligible since the level-aware overlay:
 *  Insert beside a container works (its parent splices or wraps), and Adopt
 *  covers the center drop. */export function canDropOn(
  layout: DockLayout,
  sourceId: DockId,
  targetId: DockId,
): boolean {
  if (sourceId === targetId) return false;
  if (isAncestorOf(layout.root, sourceId, targetId)) return false;
  const tgt = find(layout.root, targetId);
  if (!tgt) return false;
  return true; // every node kind is a drop target (level-aware overlay)
}

export function getExcludeIds(layout: DockLayout, nodeId: DockId): Set<DockId> {
  const found = find(layout.root, nodeId);
  if (!found) return new Set();
  return getAllIds(found.node);
}
