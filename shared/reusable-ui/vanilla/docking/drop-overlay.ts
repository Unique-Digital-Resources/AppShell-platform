/**
 * Reusable UI (vanilla) — Drop overlay LAYER (z-ordered solid panels)
 * ====================================================================
 *
 * ONE overlay LAYER over the whole dock canvas, holding EVERY overlay as a
 * solid panel in a SINGLE stacking context — the binding layout model:
 *
 *   · PARENT overlays (row/col containers, tabs groups, embed hosts with
 *     occupied zones/floats, at EVERY tree level) are SOLID PANELS in the
 *     LOW z-order layers — parent panels at z = 40 + depth (deeper parents
 *     above shallower ones);
 *   · the LOWEST CHILDREN's overlays (leaf panels, empty embed hosts, the
 *     docks inside the active tab, embed zone/float docks) are the box
 *     grids in the HIGHEST z-order layers — z = 100 + depth, above EVERY
 *     parent panel at ANY nesting depth;
 *   · because the children's solid grids cover their own territories, every
 *     parent's panel is visible EXACTLY in the area INSIDE the parent but
 *     NOT inside any of its children — the PADDING the parent makes around
 *     its children — and that area is the parent's drop ring, HIGHLIGHTED
 *     (accent tint + hatch), never empty space.
 *
 * THE OVERLAY LAYOUT IS ITS OWN — computed from the LAYOUT TREE, never from
 * the docks' rendered boxes ("no need for overlays 100% same dimensions as
 * their docks"): the root overlay rect is the canvas; every parent insets
 * its children's territories by the level margin M on all sides and spaces
 * siblings M apart (the padding rings can never cross or touch at any
 * depth); siblings share the inner territory proportionally to flexGrow.
 * The REAL dock layout stays untouched — compact, flush, splitters only.
 * A TABS GROUP is ONE WHOLE DOCK: its panel spans the group's whole
 * territory and the ACTIVE tab's child recurses into the FULL inner rect —
 * the tab bar's dimensions are ignored completely in overlay geometry.
 *
 * DROP SEMANTICS
 *   · LEAF grid (the lowest child docks): the four side boxes + the central
 *     box — insert beside / become a tab / embed (zone or float) relative to
 *     that dock, exactly as before;
 *   · PARENT panel four sides: REPOSITION bands — dropping repositions the
 *     dragged dock relative to the PARENT, "just as regular" (insert beside
 *     it / tab with it / embed into its edge zone);
 *   · PARENT panel ring (the highlighted padding): SWITCH POSITION (insert
 *     mode — the dragged dock and the parent, WITH ITS CHILDREN, trade
 *     slots; the root adopts instead since it has no slot to trade), JOIN
 *     (tab mode — become a child/tab of the parent) or FLOAT EMBEDDING
 *     (embed mode — the domain wraps the parent as the center content of a
 *     new embed host and the dragged dock floats over it).
 *
 * Architecture position: shared/reusable-ui/vanilla/docking.
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import type { DockId, DockNode, DragMode, DropZone, EdgeRegion, EmbedNode } from "@shared/domain-foundation";
import { find } from "@shared/domain-foundation";
import type { DockingViewContext, DragState } from "./context";
import { applyStyles, cls, el } from "./dom";

const ZONE_LABELS: Record<DragMode, Record<DropZone, string>> = {
  insert: { top: "Top", bottom: "Bottom", left: "Left", right: "Right", center: "Swap" },
  tab: { top: "Tab ↑", bottom: "Tab ↓", left: "Tab ←", right: "Tab →", center: "Tab" },
  embed: { top: "Embed ↑", bottom: "Embed ↓", left: "Embed ←", right: "Embed →", center: "Float" },
};

const ZONES: DropZone[] = ["top", "bottom", "left", "right", "center"];
const GRID: Record<DropZone, { col: number; row: number }> = {
  top: { col: 2, row: 1 },
  bottom: { col: 2, row: 3 },
  left: { col: 1, row: 2 },
  right: { col: 3, row: 2 },
  center: { col: 2, row: 2 },
};

/** Gap hint shown on the parent ring, per drag mode. */
const GAP_HINTS: Record<DragMode, string> = {
  insert: "Switch — swap positions with this parent (children move with it)",
  tab: "Join — become a child / tab of this parent",
  embed: "Float-embed — embed into this parent as a floating dock",
};

// --------------------------------------------------------------------------
// exclude sets (drag source subtree)
// --------------------------------------------------------------------------

/** Collect every id in a subtree (source + descendants). */
export function collectSubtreeIds(node: DockNode): Set<DockId> {
  const out = new Set<DockId>();
  const walk = (n: DockNode) => {
    out.add(n.id);
    if (n.type === "panel") return;
    if (n.type === "row" || n.type === "col" || n.type === "tabs") n.children.forEach(walk);
    if (n.type === "embed") {
      if (n.centerNode) walk(n.centerNode);
      for (const z of Object.values(n.zones)) if (z) walk(z);
      n.floats.forEach((f) => walk(f.node));
    }
  };
  walk(node);
  return out;
}

/**
 * Ids whose overlays must stay hidden while dragging `sourceId` — the source
 * subtree (dropping onto itself or a descendant is rejected by the domain).
 */
export function computeExcludeIds(root: DockNode, sourceId: DockId): Set<DockId> {
  const found = find(root, sourceId);
  if (!found) return new Set([sourceId]);
  return collectSubtreeIds(found.node);
}

// --------------------------------------------------------------------------
// overlay geometry — the overlay's OWN layout, derived from the tree
// --------------------------------------------------------------------------

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface OverlayEntry {
  /** "panel" — a PARENT solid panel; "grid" — a LEAF's 3×3 box overlay. */
  kind: "panel" | "grid";
  id: DockId;
  node: DockNode;
  depth: number;
  rect: Rect;
}

/** An embed host is a PARENT while any zone, float or center node holds a
 *  dock; an empty host is a LEAF drop target (the standard box grid). */
function embedHasOccupancy(node: DockNode): boolean {
  if (node.type !== "embed") return false;
  return (
    node.centerNode != null ||
    Object.values(node.zones).some((z) => z != null) ||
    node.floats.length > 0
  );
}

/** Proportional split of `total` px among `weights`, honoring a per-share
 *  minimum (clamped shares borrow from the larger ones). */
function proportionalSplit(total: number, weights: number[], min: number): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const sum = weights.reduce((a, b) => a + b, 0) || n;
  const sizes = weights.map((w) => (w / sum) * total);
  for (let pass = 0; pass < 4; pass++) {
    let deficit = 0;
    let changed = false;
    for (let i = 0; i < n; i++) {
      if (sizes[i] < min) {
        deficit += min - sizes[i];
        sizes[i] = min;
        changed = true;
      }
    }
    if (!changed || deficit <= 0) break;
    let above = 0;
    for (let i = 0; i < n; i++) if (sizes[i] > min) above += sizes[i];
    if (above <= deficit) break;
    const scale = (above - deficit) / above;
    for (let i = 0; i < n; i++) if (sizes[i] > min) sizes[i] *= scale;
  }
  return sizes;
}

/** Clamp a rect inside a bounding rect (degenerate hosts may overflow). */
function clampRect(r: Rect, bound: Rect): Rect {
  const x0 = Math.max(r.x, bound.x);
  const y0 = Math.max(r.y, bound.y);
  const x1 = Math.min(r.x + r.w, bound.x + bound.w);
  const y1 = Math.min(r.y + r.h, bound.y + bound.h);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/** Read a px CSS variable from the canvas' computed style. */
function cssVarPx(canvas: HTMLElement, name: string, fallback: number): number {
  const raw = getComputedStyle(canvas).getPropertyValue(name).trim();
  const v = parseFloat(raw);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/** Overlay layout metrics (all OVERLAY-ONLY — the real layout stays flush). */
interface Metrics {
  /** M — the parent's padding ring depth + the sibling gap. */
  M: number;
  /** R — the leaf grid's inset inside its own territory. */
  R: number;
  /** E — the parent's reposition band depth (always < M). */
  E: number;
}

/**
 * Compute EVERY overlay entry for the current layout — the overlay's own
 * recursive layout. `hostRect` is the canvas rect in canvas-local coords
 * (0,0,w,h). Excluded (drag source subtree) and collapsed docks render no
 * overlay and claim no territory.
 */
export function computeOverlayEntries(
  layout: DockNode,
  hostRect: Rect,
  metrics: Metrics,
  exceptIds: Set<DockId>,
  measureElement: (id: DockId) => DOMRect | null,
): OverlayEntry[] {
  const out: OverlayEntry[] = [];
  const MIN_CHILD = 26;

  const layoutNode = (node: DockNode, rect: Rect, depth: number, isRoot: boolean): void => {
    if (depth > 64) return;
    if (exceptIds.has(node.id)) return;
    if (node.collapsed && !isRoot) return; // collapsed strips render nothing

    // LEAF — a panel or an EMPTY embed host: the 3×3 box grid
    if (node.type === "panel" || (node.type === "embed" && !embedHasOccupancy(node))) {
      out.push({ kind: "grid", id: node.id, node, depth, rect });
      return;
    }

    // PARENT — the solid panel over its whole territory
    out.push({ kind: "panel", id: node.id, node, depth, rect });
    const inner: Rect = {
      x: rect.x + metrics.M,
      y: rect.y + metrics.M,
      w: Math.max(0, rect.w - metrics.M * 2),
      h: Math.max(0, rect.h - metrics.M * 2),
    };

    if (node.type === "row" || node.type === "col") {
      // split the inner territory along the axis, siblings M apart —
      // collapsed docks and the dragged source's subtree claim no territory
      const active = node.children.filter((c) => !exceptIds.has(c.id) && !c.collapsed);
      const horiz = node.type === "row";
      const total = horiz ? inner.w : inner.h;
      const avail = Math.max(active.length * MIN_CHILD, total - metrics.M * Math.max(0, active.length - 1));
      const sizes = proportionalSplit(
        avail,
        active.map((c) => Math.max(0.05, c.flexGrow || 1)),
        MIN_CHILD,
      );
      let offset = horiz ? inner.x : inner.y;
      active.forEach((child, i) => {
        const size = sizes[i];
        const childRect: Rect = horiz
          ? { x: offset, y: inner.y, w: size, h: inner.h }
          : { x: inner.x, y: offset, w: inner.w, h: size };
        layoutNode(child, clampRect(childRect, inner), depth + 1, false);
        offset += size + metrics.M;
      });
      return;
    }

    if (node.type === "tabs") {
      // ONE WHOLE DOCK: only the ACTIVE tab's child recurses, into the FULL
      // inner rect — the tab bar's dimensions are IGNORED in overlay space
      // (all stacked children share the same territory; the inactive tabs
      // are not visible and render no overlay).
      const active = node.children[node.activeTab];
      if (active) layoutNode(active, inner, depth + 1, false);
      return;
    }

    // EMBED HOST with occupancy — zone docks at their zone bands (the same
    // T-shape math the view uses, clamped to the overlay's inner rect),
    // floats at their rects mapped onto the inner rect, the wrapped center
    // node filling whatever the zones leave + the ring.
    const embed = node as EmbedNode;
    const z = embed.zones;
    const sz = embed.zoneSizes;
    const hasTop = z.top != null && !z.top.collapsed && !exceptIds.has(z.top.id);
    const hasBottom = z.bottom != null && !z.bottom.collapsed && !exceptIds.has(z.bottom.id);
    const hasLeft = z.left != null && !z.left.collapsed && !exceptIds.has(z.left.id);
    const hasRight = z.right != null && !z.right.collapsed && !exceptIds.has(z.right.id);
    const g = metrics.M;
    let topH = hasTop ? Math.min(sz.topH, inner.h * 0.45) : 0;
    let bottomH = hasBottom ? Math.min(sz.bottomH, inner.h * 0.45) : 0;
    let leftW = hasLeft ? Math.min(sz.leftW, inner.w * 0.45) : 0;
    let rightW = hasRight ? Math.min(sz.rightW, inner.w * 0.45) : 0;
    if (topH + bottomH > inner.h * 0.9) {
      const k = (inner.h * 0.9) / Math.max(1, topH + bottomH);
      topH *= k;
      bottomH *= k;
    }
    if (leftW + rightW > inner.w * 0.9) {
      const k = (inner.w * 0.9) / Math.max(1, leftW + rightW);
      leftW *= k;
      rightW *= k;
    }
    const midY = inner.y + (hasTop ? topH + g : 0);
    const midH = Math.max(0, inner.h - (hasTop ? topH + g : 0) - (hasBottom ? bottomH + g : 0));
    const midX = inner.x + (hasLeft ? leftW + g : 0);
    const midW = Math.max(0, inner.w - (hasLeft ? leftW + g : 0) - (hasRight ? rightW + g : 0));
    if (hasTop) {
      layoutNode(
        z.top!,
        clampRect({ x: midX, y: inner.y, w: midW, h: topH }, inner),
        depth + 1,
        false,
      );
    }
    if (hasBottom) {
      layoutNode(
        z.bottom!,
        clampRect({ x: midX, y: inner.y + inner.h - bottomH, w: midW, h: bottomH }, inner),
        depth + 1,
        false,
      );
    }
    if (hasLeft) {
      layoutNode(z.left!, clampRect({ x: inner.x, y: midY, w: leftW, h: midH }, inner), depth + 1, false);
    }
    if (hasRight) {
      layoutNode(
        z.right!,
        clampRect({ x: inner.x + inner.w - rightW, y: midY, w: rightW, h: midH }, inner),
        depth + 1,
        false,
      );
    }
    // the WRAPPED CENTER node (a float-embedded parent) fills the leftover
    // middle — it keeps its whole subtree as the host's center content
    if (embed.centerNode && !exceptIds.has(embed.centerNode.id) && !embed.centerNode.collapsed) {
      layoutNode(
        embed.centerNode,
        clampRect({ x: midX, y: midY, w: midW, h: midH }, inner),
        depth + 1,
        false,
      );
    }
    // floats — map their pixel rects onto the overlay's inner rect via the
    // host's measured rendered size (fallback: raw pixel values, clamped)
    const hostBox = measureElement(embed.id);
    for (const f of embed.floats) {
      if (exceptIds.has(f.node.id) || f.node.collapsed) continue;
      let fr: Rect;
      if (hostBox && hostBox.width > 0 && hostBox.height > 0) {
        fr = {
          x: inner.x + (f.x / hostBox.width) * inner.w,
          y: inner.y + (f.y / hostBox.height) * inner.h,
          w: (f.w / hostBox.width) * inner.w,
          h: (f.h / hostBox.height) * inner.h,
        };
      } else {
        fr = { x: inner.x + f.x, y: inner.y + f.y, w: f.w, h: f.h };
      }
      layoutNode(f.node, clampRect(fr, inner), depth + 1, false);
    }
  };

  layoutNode(layout, { x: 0, y: 0, w: hostRect.w, h: hostRect.h }, 0, true);
  return out;
}

// --------------------------------------------------------------------------
// cell construction + drag handlers
// --------------------------------------------------------------------------

/**
 * Wire the four drag handlers onto a zone cell:
 *  - enter: clear `.drag-over` from all zones within the closest overlay,
 *    then highlight the current one
 *  - over : preventDefault + stopPropagation (registers as a drop target)
 *  - leave: un-highlight only when the pointer actually left the cell
 *  - drop : dispatch the drop through the view context
 */
function attachZoneHandlers(
  ctx: DockingViewContext,
  drag: DragState,
  zone: DropZone,
  targetId: DockId,
): (cell: HTMLElement) => void {
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // LIVE drag state guard — the captured `drag` snapshot predates any
    // cancel (Esc / right-click); a drop after a canceled drag commits
    // nothing (the layer is already gone; this covers the same-frame case)
    if (drag.srcId && ctx.getDrag().active) ctx.dispatchDrop(drag.srcId, targetId, zone, drag.mode);
  };
  const onEnter = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const cur = e.currentTarget as HTMLElement;
    const ov = cur.closest(".lc-drop-overlay");
    if (ov) ov.querySelectorAll(".lc-dz.drag-over").forEach((n) => n.classList.remove("drag-over"));
    cur.classList.add("drag-over");
  };
  const onOver = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const onLeave = (e: DragEvent) => {
    const cur = e.currentTarget as HTMLElement;
    const rel = e.relatedTarget;
    if (rel && cur.contains(rel as Node)) return;
    cur.classList.remove("drag-over");
  };
  return (cell) => {
    cell.addEventListener("dragenter", onEnter);
    cell.addEventListener("dragover", onOver);
    cell.addEventListener("dragleave", onLeave);
    cell.addEventListener("drop", onDrop);
  };
}

/** Inert corner spacer cell. */
function cornerCell(col: number, row: number): HTMLElement {
  const d = el("div", { class: "dz-corner" });
  applyStyles(d, { gridColumn: String(col), gridRow: String(row) });
  return d;
}

/** Standard 3×3 zone cell (`lc-dz dz-{zone}` + label box). */
function zoneCell(
  ctx: DockingViewContext,
  drag: DragState,
  zone: DropZone,
  targetId: DockId,
  labels: Record<DropZone, string>,
): HTMLElement {
  const cell = el("div", { class: cls("lc-dz", `dz-${zone}`), "data-zone": zone });
  applyStyles(cell, { gridColumn: String(GRID[zone].col), gridRow: String(GRID[zone].row) });
  attachZoneHandlers(ctx, drag, zone, targetId)(cell);
  cell.appendChild(el("div", { class: "dz-inner" }, [el("span", { class: "dz-lbl" }, [labels[zone]])]));
  return cell;
}

/** The LEAF's 3×3 box grid cells (four side boxes + central box + corners). */
function buildGridCells(
  ctx: DockingViewContext,
  drag: DragState,
  forId: DockId,
): Node[] {
  const labels = ZONE_LABELS[drag.mode];
  const cells: Node[] = [];
  for (const zone of ZONES) cells.push(zoneCell(ctx, drag, zone, forId, labels));
  cells.push(cornerCell(1, 1), cornerCell(3, 1), cornerCell(1, 3), cornerCell(3, 3));
  return cells;
}

/** Shared dragenter/dragover/dragleave plumbing for parent panel cells
 *  (highlight bookkeeping within the closest parent overlay). `hotClass`
 *  additionally toggles a class on the OVERLAY itself (the gap catcher's
 *  whole-frame highlight). */
function attachParentHighlightHandlers(cell: HTMLElement, hotClass?: string): void {
  const onEnter = (e: DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    const ov = cell.closest(".lc-parent-overlay");
    if (ov) {
      ov.querySelectorAll(".drag-over").forEach((n) => n.classList.remove("drag-over"));
      if (hotClass) ov.classList.add(hotClass);
    }
    cell.classList.add("drag-over");
  };
  const onOver = (e: DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
  };
  const onLeave = (e: DragEvent): void => {
    const rel = e.relatedTarget;
    if (rel && cell.contains(rel as Node)) return;
    cell.classList.remove("drag-over");
    if (hotClass) {
      const ov = cell.closest(".lc-parent-overlay");
      if (ov && !ov.contains(rel as Node)) ov.classList.remove(hotClass);
    }
  };
  cell.addEventListener("dragenter", onEnter);
  cell.addEventListener("dragover", onOver);
  cell.addEventListener("dragleave", onLeave);
}

/**
 * RING drop handlers — the SWITCHING / JOINING / FLOATING-EMBEDDING
 * semantics of the parent's highlighted padding (the area inside the parent
 * but not inside any of its children). Reads the LIVE drag state through
 * the context at event time (the mode may switch mid-drag via modifiers):
 *  - insert mode ("switching"): the dragged dock and the parent — WITH ITS
 *    CHILDREN — trade slots (the domain's center swap). The ROOT has no
 *    slot to trade, so it ADOPTS the dock instead (append as last child);
 *  - tab mode ("joining"): row/col adopts as the last child, a tabs group
 *    gains a new tab, an embed host wraps in tabs (all via adopt);
 *  - embed mode ("floating embedding"): the domain wraps the parent as the
 *    center content of a new embed host (row/col/tabs) and the dragged dock
 *    floats over it; an embed host takes it as a float directly.
 */
function attachGapHandlers(
  ctx: DockingViewContext,
  cell: HTMLElement,
  node: DockNode,
): void {
  attachParentHighlightHandlers(cell, "gap-hot");
  cell.title = GAP_HINTS[ctx.getDrag().mode];
  const onDrop = (e: DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    const d = ctx.getDrag();
    if (!d.active || !d.srcId) return;
    if (d.mode === "insert") {
      // SWITCH POSITIONS with the parent (children move with it). The root
      // cannot trade slots — adopt into it instead.
      const isRoot = find(ctx.getLayout(), node.id)?.parent == null;
      if (isRoot) {
        ctx.adoptDock(d.srcId, node.id, undefined);
        return;
      }
      ctx.dispatchDrop(d.srcId, node.id, "center", "insert");
      return;
    }
    if (d.mode === "tab") {
      if (node.type === "embed") ctx.dispatchDrop(d.srcId, node.id, "center", "tab");
      else ctx.adoptDock(d.srcId, node.id, undefined);
      return;
    }
    if (d.mode === "embed") {
      ctx.dispatchDrop(d.srcId, node.id, "center", "embed");
    }
  };
  cell.addEventListener("drop", onDrop);
}

/**
 * Edge-band drop handlers — the four sides of a parent panel REPOSITION the
 * dragged dock RELATIVE TO THE PARENT, the same edge semantics a regular
 * leaf dock has ("just as regular"), per drag mode:
 *
 *  - INSERT mode — the dock lands BESIDE the parent (applyInsert with the
 *    parent as target): splices into the grandparent when its axis already
 *    matches, else wraps {parent, dock} in a new row/col. The LAYOUT ROOT
 *    has no grandparent: a row/col root whose AXIS matches the dropped edge
 *    still ADOPTS (appends/inserts into the root itself); anything else
 *    wraps the root + the dock into a NEW row/col root.
 *  - TAB mode — the dock becomes a TAB relative to the parent (applyTab):
 *    a tabs-group parent gains it as a new tab; a row/col parent wraps with
 *    it in a new tabs group (bar side = the dropped edge); the root wraps
 *    into a new tabs root.
 *  - EMBED mode — the parent becomes an EMBEDDING HOST with the dock in the
 *    dropped EDGE ZONE (the domain wraps row/col/tabs parents as the host's
 *    center content; an embed host takes the zone directly, evicting any
 *    occupant to a float).
 */
function attachParentEdgeHandlers(
  ctx: DockingViewContext,
  strip: HTMLElement,
  node: DockNode,
  edge: EdgeRegion,
): void {
  attachParentHighlightHandlers(strip);
  strip.title = "Reposition relative to this parent";
  const onDrop = (e: DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    const d = ctx.getDrag();
    if (!d.active || !d.srcId) return;
    if (d.mode === "embed") {
      // embed into the parent's edge zone (wrap + zone, or direct zone)
      ctx.dispatchDrop(d.srcId, node.id, edge, "embed");
      return;
    }
    if (d.mode === "tab") {
      // become a tab of a tabs parent / wrap {parent, dock} in a new tabs
      // group (bar side from the dropped edge); the ROOT wraps into a
      // tabs root (applyTab's !parent escape)
      ctx.dispatchDrop(d.srcId, node.id, edge, "tab");
      return;
    }
    // INSERT mode — the dock lands BESIDE the parent. The ROOT: adopt into
    // it when it is a row/col container laid out along the dropped edge
    // (position-to-parent, no redundant wrapper); anything else has no
    // grandparent — wrap the root + the dock into a NEW parent.
    const isRoot = find(ctx.getLayout(), node.id)?.parent == null;
    if (isRoot) {
      const axisEdge =
        node.type === "col" ? edge === "top" || edge === "bottom" : edge === "left" || edge === "right";
      if ((node.type === "row" || node.type === "col") && axisEdge) {
        ctx.adoptDock(d.srcId, node.id, edge === "top" || edge === "left" ? 0 : undefined);
        return;
      }
      ctx.dispatchDrop(d.srcId, node.id, edge, "insert");
      return;
    }
    // non-root parents: applyInsert with the PARENT as target (splice into
    // the same-axis grandparent / wrap {parent, dock})
    ctx.dispatchDrop(d.srcId, node.id, edge, "insert");
  };
  strip.addEventListener("drop", onDrop);
}

/** Build the ring catcher + the four reposition bands for a parent panel.
 *  All geometry is static CSS (band depths) — nothing is measured. */
function buildParentCells(
  ctx: DockingViewContext,
  node: DockNode,
): Node[] {
  const cells: Node[] = [];
  // ── the RING catcher (first child — the reposition bands above it) ──
  // The area INSIDE the parent but NOT inside any of its children — the
  // HIGHLIGHTED padding the parent makes around its children — is the
  // switch (insert) / join (tab) / float-embed (embed) zone in EVERY mode.
  const gap = el("div", { class: "lc-pdz-gap" });
  attachGapHandlers(ctx, gap, node);
  cells.push(gap);
  // ── the four reposition bands (reposition beside this parent) ──
  for (const edge of ["top", "bottom", "left", "right"] as EdgeRegion[]) {
    const strip = el("div", { class: cls("lc-pdz", `lc-pdz-${edge}`), "data-edge": edge });
    strip.title = "Reposition relative to this parent";
    attachParentEdgeHandlers(ctx, strip, node, edge);
    cells.push(strip);
  }
  return cells;
}

// --------------------------------------------------------------------------
// the overlay LAYER controller
// --------------------------------------------------------------------------

export interface OverlayLayerHandle {
  /** Reconcile the layer with the current drag + layout state (cheap when
   *  nothing relevant changed). Never re-renders the layout tree. */
  sync(): void;
  /** Destroy the layer + listeners (drag end / unmount). */
  dispose(): void;
}

/** Structural signature of everything the overlay layout derives from
 *  (ids, kinds, flexGrow shares, collapse state, active tabs, zone sizes,
 *  float rects) — a re-parent or splitter release changes it, a hover or
 *  focus change does not. */
function overlayLayoutSignature(node: DockNode): string {
  const base = `${node.id}:${node.type}:${Math.round((node.flexGrow || 1) * 100) / 100}:${node.collapsed ? 1 : 0}`;
  switch (node.type) {
    case "panel":
      return base;
    case "row":
    case "col":
      return `${base}(${node.children.map(overlayLayoutSignature).join(",")})`;
    case "tabs":
      return `${base}@${node.activeTab}(${node.children.map(overlayLayoutSignature).join(",")})`;
    case "embed": {
      const z = (k: "top" | "bottom" | "left" | "right"): string =>
        node.zones[k] ? overlayLayoutSignature(node.zones[k]!) : "-";
      const f = node.floats
        .map((fl) => `${fl.node.id}@${Math.round(fl.x)},${Math.round(fl.y)},${Math.round(fl.w)},${Math.round(fl.h)}`)
        .join(";");
      return (
        `${base}C${node.centerNode ? overlayLayoutSignature(node.centerNode) : "-"}` +
        `[${z("top")}|${z("bottom")}|${z("left")}|${z("right")}]F${f}`
      );
    }
  }
}

/**
 * Mount the single OVERLAY LAYER over the whole dock canvas. While a dock
 * drag runs, the layer holds every overlay — the PARENTS' solid panels (low
 * z-order layers) and the LOWEST CHILDREN's box grids (highest z-order
 * layers) — positioned by the overlay's OWN tree-derived layout. When no
 * drag runs, the layer is removed.
 */
export function createOverlayLayerController(
  ctx: DockingViewContext,
  canvas: HTMLElement,
): OverlayLayerHandle {
  let layer: HTMLElement | null = null;
  let lastSig = "";
  let listening = false;

  const onResize = (): void => {
    if (!ctx.getDrag().active) return;
    lastSig = ""; // geometry changed — force a rebuild on the next sync
    sync();
  };
  const startListening = (): void => {
    if (listening) return;
    listening = true;
    window.addEventListener("resize", onResize);
  };
  const stopListening = (): void => {
    if (!listening) return;
    listening = false;
    window.removeEventListener("resize", onResize);
  };

  const destroyLayer = (): void => {
    if (layer) {
      layer.remove();
      layer = null;
    }
    lastSig = "";
    stopListening();
  };

  const sync = (): void => {
    const drag = ctx.getDrag();
    if (!drag.active || !drag.srcId) {
      if (layer) destroyLayer();
      return;
    }

    const canvasRect = canvas.getBoundingClientRect();
    const sig = [
      overlayLayoutSignature(ctx.getLayout()),
      drag.mode,
      drag.srcId,
      [...drag.exceptIds].join(","),
      `${Math.round(canvasRect.width)}x${Math.round(canvasRect.height)}`,
    ].join("|");
    if (layer && sig === lastSig) {
      // nothing structural changed — only refresh the mode attributes (the
      // cells read the live drag state at event time anyway)
      layer.querySelectorAll(".lc-parent-overlay, .lc-drop-overlay").forEach((n) => {
        (n as HTMLElement).setAttribute("data-mode", drag.mode);
      });
      return;
    }
    lastSig = sig;

    const metrics: Metrics = {
      M: cssVarPx(canvas, "--dock-level-margin", 10),
      R: cssVarPx(canvas, "--dock-drop-pad", 28),
      E: Math.min(cssVarPx(canvas, "--dock-edge-band", 7), Math.max(2, cssVarPx(canvas, "--dock-level-margin", 10) - 2)),
    };

    const measureElement = (id: DockId): DOMRect | null =>
      canvas.querySelector<HTMLElement>(`[data-dock-wrapper="true"][data-id="${id}"] .embed-inner`)?.getBoundingClientRect() ??
      null;

    const entries = computeOverlayEntries(
      ctx.getLayout(),
      { x: 0, y: 0, w: canvasRect.width, h: canvasRect.height },
      metrics,
      drag.exceptIds,
      measureElement,
    );

    if (!layer) {
      layer = el("div", { class: "lc-overlay-layer", "data-mode": drag.mode });
      canvas.appendChild(layer);
      startListening();
    }
    layer.setAttribute("data-mode", drag.mode);
    layer.replaceChildren(
      ...entries.map((entry) => {
        if (entry.kind === "panel") {
          const panel = el("div", {
            class: "lc-parent-overlay active",
            "data-for": entry.id,
            "data-mode": drag.mode,
          });
          applyStyles(panel, {
            position: "absolute",
            left: `${Math.round(entry.rect.x)}px`,
            top: `${Math.round(entry.rect.y)}px`,
            width: `${Math.round(entry.rect.w)}px`,
            height: `${Math.round(entry.rect.h)}px`,
            zIndex: String(40 + entry.depth), // LOW layer — parents below children
          });
          panel.append(...buildParentCells(ctx, entry.node));
          return panel;
        }
        const grid = el("div", {
          class: "lc-drop-overlay active",
          "data-for": entry.id,
          "data-mode": drag.mode,
        });
        applyStyles(grid, {
          position: "absolute",
          left: `${Math.round(entry.rect.x + metrics.R)}px`,
          top: `${Math.round(entry.rect.y + metrics.R)}px`,
          width: `${Math.round(Math.max(0, entry.rect.w - metrics.R * 2))}px`,
          height: `${Math.round(Math.max(0, entry.rect.h - metrics.R * 2))}px`,
          zIndex: String(100 + entry.depth), // HIGHEST layer — above every parent panel
        });
        grid.append(...buildGridCells(ctx, drag, entry.id));
        return grid;
      }),
    );
  };

  return {
    sync,
    dispose: destroyLayer,
  };
}
