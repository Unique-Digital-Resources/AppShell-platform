/**
 * Reusable UI (vanilla) — Recursive dock-node renderer
 * ====================================================
 *
 * Port of multi-mode-ui-docking-system's `DockNode.tsx`: the recursive view
 * switch over the four dock-node kinds —
 *
 *   panel   → .lc-panel            (body + corner bar + collapsed label)
 *   row/col → .lc-container        (root) / .lc-container-wrapper (nested),
 *                                   children interleaved with splitters
 *   tabs    → .lc-tabs             (bar-corner cluster + tab list + content)
 *   embed   → .lc-embed            (padded inner host: edge zones with
 *                                   1-axis resize handles, corner dots with
 *                                   2-axis resize, floats with move +
 *                                   8-direction resize)
 *
 * Every wrapper carries data-dock-wrapper="true", data-id, data-dock-kind,
 * data-label (the dock's label — the label actually shown) and (when
 * collapsed inside a flex parent) the col-h / col-v strip class derived
 * from the parent direction. The old hidden-header + peek mechanism is not
 * ported — the DockCornerBar is the sole per-dock control, exactly like the
 * React source.
 *
 * React component state (tab-bar corner popup, tab-drop highlight, tab-bar
 * size) lives in factory closures, recreated on every tree render — the
 * docking surface rebuilds the whole tree on layout changes and only flips
 * classes/content during drags (re-rendering during an HTML5 drag cancels it).
 *
 * ALL layout mutations go through the DockingViewContext: continuous gestures
 * (embed-zone resizes, corner dots, float moves/resizes) write sizing fields
 * via `ctx.mutateLayout` and finish with `ctx.syncFromEngine()` — the layout
 * mirror is never mutated directly.
 *
 * Architecture position: shared/reusable-ui/vanilla/docking (reusable
 * presentation, framework-free). Ported from the React components in
 * multi-mode-ui-docking-system (DOM output 1:1).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import type {
  ColNode,
  ContentType,
  DockId,
  DockNode,
  EdgeRegion,
  EmbedNode,
  FloatEntry,
  PanelNode,
  RowNode,
  TabsNode,
  Zones,
  ZoneSizes,
} from "@shared/domain-foundation";
import { can, find } from "@shared/domain-foundation";
import type { DockCaps, DockingViewContext } from "./context";
import { applyStyles, cls, el, type StyleValue, trackMouseDrag } from "./dom";
import { contentIcon } from "./icons";
import { beginDragSession, endDrag, initiateDrag, isDragSessionCurrent, modeFromMods } from "./drag-mode";
import { computeExcludeIds } from "./drop-overlay";
import { createScrollNav } from "./scroll-nav";
import { createSplitter } from "./splitter";
import { createDockCornerBar } from "./dock-corner-bar";
import {
  closeSmartPositionMenu,
  isSmartMenuOpenFor,
  openSmartPositionMenu,
  type SmartMenuEntry,
} from "./smart-position-menu";
import { effectiveMinH, effectiveMinW, type DockSizingPolicy } from "./sizing";

// --------------------------------------------------------------------------
// shared helpers
// --------------------------------------------------------------------------

/** Collapsed dock strip size (matches the CSS `flex: 0 0 34px`). */
const COLLAPSED_SIZE = 34;

/* ---- smart position menu glyphs (16px, currentColor — tabs group) ---- */

const ICON_TABS_COMBINE =
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">` +
  `<rect x="2" y="4.5" width="9" height="9" rx="1.4"/>` +
  `<path d="M5.5 4.5V3.4A1.4 1.4 0 0 1 6.9 2h6.2A1.4 1.4 0 0 1 14.5 3.4v6.2a1.4 1.4 0 0 1-1.4 1.4h-1.1"/>` +
  `</svg>`;
const ICON_SMART_COLLAPSE =
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">` +
  `<line x1="4" y1="8" x2="12" y2="8"/>` +
  `</svg>`;
const ICON_SMART_EXPAND =
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">` +
  `<line x1="4" y1="8" x2="12" y2="8"/><line x1="8" y1="4" x2="8" y2="12"/>` +
  `</svg>`;
const ICON_SMART_AUTO =
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M8 2.2L13.8 8 8 13.8 2.2 8z"/>` +
  `</svg>`;
const ICON_SMART_CLOSE =
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">` +
  `<line x1="4" y1="4" x2="12" y2="12"/><line x1="12" y1="4" x2="4" y2="12"/>` +
  `</svg>`;

/** Safety-net sizing policy for direct `renderDockNode` callers that do not
 *  thread one down (the docking surface always passes its resolved policy). */
const FALLBACK_POLICY: DockSizingPolicy = { minW: 60, minH: 60 };

/** The flex sizing styles every dock wrapper needs.
 *
 *  EXPANDED docks: flexGrow is the SOLE sizing driver —
 *    - `flex-basis: 0%` — without it the CSS `flex: 1 1 auto` leaves a
 *      content-sized basis (e.g. the board canvas' fixed pixel size or the
 *      track editor's intrinsic width) that fights the splitter math and makes
 *      docks effectively un-resizable;
 *    - the effective minimum sizes (per-dock minW/minH, else the general
 *      minimum from the sizing policy) so the flexbox engine itself refuses
 *      to shrink a dock below them.
 *
 *  COLLAPSED docks (collapsedStrip): sizing is COMPLETELY SEPARATE from the
 *  min w/h props — the strip is a fixed 34px and the inline minimums are
 *  neutralized. An inline `min-width` would otherwise override the CSS
 *  `flex: 0 0 34px !important` basis (inline styles beat !important in
 *  stylesheets for different properties) and inflate the collapsed strip to
 *  the dock's minimum size. */
function flexSizingStyles(
  node: DockNode,
  policy: DockSizingPolicy,
  collapsedStrip: boolean,
): Record<string, StyleValue> {
  if (collapsedStrip) {
    return {
      flexGrow: "0",
      flexShrink: "0",
      flexBasis: `${COLLAPSED_SIZE}px`,
      minWidth: "0px",
      minHeight: "0px",
    };
  }
  return {
    flexGrow: String(node.flexGrow),
    flexBasis: "0%",
    minWidth: `${effectiveMinW(node, policy)}px`,
    minHeight: `${effectiveMinH(node, policy)}px`,
  };
}

/** True when the node renders as a collapsed strip (the col-h / col-v
 *  class): collapsed AND nested in a flex parent — the root container
 *  can never become a strip. */
function isCollapsedStrip(node: DockNode, parentDir?: "row" | "col"): boolean {
  return node.collapsed && parentDir != null;
}

/** Compute the 6 capability flags from a dock node for the DockCornerBar. */
function nodeCaps(node: DockNode): DockCaps {
  return {
    embeddable: can(node, "embeddable"),
    tabbable: can(node, "tabbable"),
    swappable: can(node, "swappable"),
    resizable: can(node, "resizable"),
    collapsible: can(node, "collapsible"),
    renameable: can(node, "renameable"),
  };
}

/** Collapse class: col-h when collapsed inside a row, col-v inside a col. */
function collapseClass(collapsed: boolean, parentDir?: "row" | "col"): string {
  if (!collapsed || !parentDir) return "";
  return parentDir === "row" ? "col-h" : "col-v";
}

/**
 * CollapsedDockLabel — the dock's icon + label, oriented by the col-h / col-v
 * class on the parent wrapper (CSS does the orientation; JS only builds the
 * structure). Port of the React component (aria-hidden decorative element).
 */
function collapsedLabel(iconSvg: SVGSVGElement, label: string): HTMLElement {
  return el("div", { class: "collapsed-label", "aria-hidden": "true" }, [
    el("span", { class: "cl-icon" }, [iconSvg]),
    el("span", { class: "cl-text" }, [label]),
  ]);
}

/**
 * Effective zone sizes — when a zone's child is collapsed, the zone's
 * effective size shrinks to COLLAPSED_SIZE so sibling zones + corner dots
 * re-layout around it. The stored zoneSizes (sz) are NOT modified — when the
 * child expands again, the zone returns to its stored size.
 */
function computeEffSizes(zones: Zones, sz: ZoneSizes): ZoneSizes {
  return {
    topH: zones.top?.collapsed ? COLLAPSED_SIZE : sz.topH,
    bottomH: zones.bottom?.collapsed ? COLLAPSED_SIZE : sz.bottomH,
    leftW: zones.left?.collapsed ? COLLAPSED_SIZE : sz.leftW,
    rightW: zones.right?.collapsed ? COLLAPSED_SIZE : sz.rightW,
  };
}

/**
 * Zone position with effective sizes + intersection gap. The gap
 * (embed_padding) creates visible space between zones at intersection points
 * without affecting the resize mechanism (which adjusts sz, not eff).
 * Returns a style map consumed via `applyStyles`.
 */
function zonePosition(
  edge: EdgeRegion,
  eff: ZoneSizes,
  zones: Zones,
  gap: number,
): Record<string, StyleValue> {
  const hasTop = zones.top != null;
  const hasBottom = zones.bottom != null;
  const hasLeft = zones.left != null;
  const hasRight = zones.right != null;
  switch (edge) {
    case "top":
      return {
        top: "0px",
        left: hasLeft ? `${eff.leftW + gap}px` : "0px",
        right: hasRight ? `${eff.rightW + gap}px` : "0px",
        height: `${eff.topH}px`,
      };
    case "bottom":
      return {
        bottom: "0px",
        left: hasLeft ? `${eff.leftW + gap}px` : "0px",
        right: hasRight ? `${eff.rightW + gap}px` : "0px",
        height: `${eff.bottomH}px`,
      };
    case "left":
      return {
        left: "0px",
        top: hasTop ? `${eff.topH + gap}px` : "0px",
        bottom: hasBottom ? `${eff.bottomH + gap}px` : "0px",
        width: `${eff.leftW}px`,
      };
    case "right":
      return {
        right: "0px",
        top: hasTop ? `${eff.topH + gap}px` : "0px",
        bottom: hasBottom ? `${eff.bottomH + gap}px` : "0px",
        width: `${eff.rightW}px`,
      };
  }
}

/** Tab dot color key: panels/embeds use their content type, groups "group". */
function childTypeDot(node: DockNode): string {
  return node.type === "panel" || node.type === "embed" ? node.contentType : "group";
}

/** Tab label: panel/embed/tabs use their label, row/col fall back to type. */
function childLabel(node: DockNode): string {
  if (node.type === "panel" || node.type === "embed") return node.label;
  if (node.type === "tabs") return node.label;
  return node.label ?? `${node.type.toUpperCase()} Group`;
}

/** DFS for a node by id, walking the center node + zones + floats of embed hosts. */
function findEmbed(root: DockNode, id: DockId): DockNode | null {
  if (root.id === id) return root;
  switch (root.type) {
    case "panel":
      return null;
    case "row":
    case "col":
    case "tabs":
      for (const c of root.children) {
        const r = findEmbed(c, id);
        if (r) return r;
      }
      return null;
    case "embed":
      if (root.centerNode) {
        const r = findEmbed(root.centerNode, id);
        if (r) return r;
      }
      for (const z of Object.values(root.zones)) if (z) {
        const r = findEmbed(z, id);
        if (r) return r;
      }
      for (const f of root.floats) {
        const r = findEmbed(f.node, id);
        if (r) return r;
      }
      return null;
  }
}

// --------------------------------------------------------------------------
// structural signature + sizing fast path
// --------------------------------------------------------------------------

/** Round a number for signature stability (float noise below 0.01 ignored). */
const sigNum = (v: number): number => Math.round(v * 100) / 100;

/**
 * STRUCTURAL SIGNATURE of a dock tree — everything the renderer reads,
 * EXCEPT flexGrow. Sizing gestures (splitter drags, connection dots) mutate
 * flexGrow live through `mutateLayout` and apply it to the DOM inline during
 * the gesture; when the gesture ends, `syncFromEngine` re-notifies layout
 * listeners with a tree whose signature is UNCHANGED — the renderer can
 * then skip the wholesale rebuild (which would unmount + remount every
 * panel content: the 3D viewport, the color wheel — a one-frame flicker)
 * and only patch the inline flexGrow values.
 */
export function dockTreeSignature(node: DockNode): string {
  const caps = (n: DockNode): string =>
    `${can(n, "embeddable") ? 1 : 0}${can(n, "tabbable") ? 1 : 0}${can(n, "swappable") ? 1 : 0}${can(n, "resizable") ? 1 : 0}${can(n, "collapsible") ? 1 : 0}${can(n, "renameable") ? 1 : 0}`;
  const base = (prefix: string, n: DockNode): string =>
    `${prefix}${n.id},${n.collapsed ? 1 : 0},${n.minW}x${n.minH},${caps(n)}`;
  switch (node.type) {
    case "panel":
      return `${base("P", node)},${node.contentType},${node.label}`;
    case "row":
    case "col":
      return `${base(node.type === "row" ? "R" : "C", node)},${node.label ?? ""}(${node.children.map(dockTreeSignature).join(",")})`;
    case "tabs":
      return `${base("T", node)},${node.activeTab},${node.barSide},${node.label}(${node.children.map(dockTreeSignature).join(",")})`;
    case "embed": {
      const z = (k: "top" | "bottom" | "left" | "right"): string =>
        node.zones[k] ? dockTreeSignature(node.zones[k] as DockNode) : "-";
      const sz = node.zoneSizes;
      return (
        `${base("E", node)},${node.contentType},${node.label},${node.originalType}` +
        `,[${sigNum(sz.topH)},${sigNum(sz.bottomH)},${sigNum(sz.leftW)},${sigNum(sz.rightW)}]` +
        `C${node.centerNode ? dockTreeSignature(node.centerNode) : "-"}` +
        `[${z("top")}|${z("bottom")}|${z("left")}|${z("right")}]` +
        `F${node.floats.map((f) => `${f.node.id}@${sigNum(f.x)},${sigNum(f.y)},${sigNum(f.w)},${sigNum(f.h)}`).join(";")}`
      );
    }
  }
}

/**
 * SIZING FAST PATH — patch the rendered wrappers' inline flexGrow to the
 * current tree without rebuilding anything (used when the structural
 * signature is unchanged). Collapsed strips (col-h / col-v) keep their
 * fixed 34px basis (flexGrow 0) and are skipped; a collapse change alters
 * the signature, so a skip-path patch never meets a stale strip.
 */
export function applyFlexGrowPatch(canvas: HTMLElement, root: DockNode): void {
  const walk = (n: DockNode): void => {
    const el = canvas.querySelector<HTMLElement>(
      `[data-dock-wrapper="true"][data-id="${n.id}"]`,
    );
    if (el && !el.classList.contains("col-h") && !el.classList.contains("col-v")) {
      el.style.flexGrow = String(n.flexGrow);
    }
    switch (n.type) {
      case "panel":
        return;
      case "row":
      case "col":
      case "tabs":
        n.children.forEach(walk);
        return;
      case "embed":
        for (const z of Object.values(n.zones)) if (z) walk(z);
        n.floats.forEach((f) => walk(f.node));
        return;
    }
  };
  walk(root);
}

// --------------------------------------------------------------------------
// recursive renderer (port of the DockNodeView component)
// --------------------------------------------------------------------------

/**
 * Render one dock node (and, recursively, its subtree) into a detached
 * element tree. Called by the docking surface on every layout change; local
 * interaction state lives in per-render closures.
 *
 * `disposers` (optional) collects the dispose functions of mounted panel
 * content components (see `DockingViewContext.createPanelContent`) so the
 * docking surface can release them before the next re-render / on unmount.
 */
export function renderDockNode(
  ctx: DockingViewContext,
  node: DockNode,
  isRoot: boolean,
  parentDir?: "row" | "col",
  disposers?: Array<() => void>,
  policy: DockSizingPolicy = FALLBACK_POLICY,
): HTMLElement {
  switch (node.type) {
    case "panel":
      return panelView(ctx, node, parentDir, disposers, policy);
    case "row":
    case "col":
      return rowColView(ctx, node, isRoot, parentDir, disposers, policy);
    case "tabs":
      return tabsView(ctx, node, parentDir, disposers, policy);
    case "embed":
      return embedView(ctx, node, parentDir, disposers, policy);
  }
}

// --------------------------------------------------------------------------
// PanelView
// --------------------------------------------------------------------------

function panelView(
  ctx: DockingViewContext,
  node: PanelNode,
  parentDir?: "row" | "col",
  disposers?: Array<() => void>,
  policy: DockSizingPolicy = FALLBACK_POLICY,
): HTMLElement {
  const focused = ctx.getFocusedId() === node.id;
  const selected = ctx.getSelectedIds().has(node.id);

  const panel = el("div", {
    class: cls(
      "lc-panel",
      collapseClass(node.collapsed, parentDir),
      focused && "dock-active",
      selected && "dock-selected",
    ),
    "data-dock-wrapper": "true",
    "data-id": node.id,
    "data-dock-kind": "panel",
    "data-label": node.label,
  });
  applyStyles(panel, flexSizingStyles(node, policy, isCollapsedStrip(node, parentDir)));
  panel.addEventListener("mousedown", (e: MouseEvent) => {
    e.stopPropagation();
  });
  panel.addEventListener("mouseup", (e: MouseEvent) => {
    e.stopPropagation();
    ctx.setFocused(node.id);
  });
  // POINTERUP focus: the live canvas editors (3D viewport, board) preventDefault
  // their pointerdown — the compatibility mouseup NEVER fires for those clicks,
  // so a wrapper that only listens to mouseup loses focus on every canvas
  // click. pointerup bubbles from the canvas and covers every pointer type.
  // The handler STOPS propagation after focusing, so the INNERMOST dock wins:
  // a canvas click inside a panel that lives in a tabs group keeps the focus
  // on that panel instead of being overwritten by the group (or any outer
  // wrapper) as the event bubbles past it.
  panel.addEventListener("pointerup", (e: PointerEvent) => {
    if (e.target instanceof Element && e.target.closest(".dock-smart-menu") != null) return;
    ctx.setFocused(node.id);
    e.stopPropagation();
  });
  panel.addEventListener("mouseenter", () => ctx.hoverExpand(node.id));
  panel.addEventListener("mouseleave", () => ctx.hoverCollapse(node.id));

  // panel body: live content component when the app registered one for this
  // content type, else the generic icon+label placeholder
  const body = el("div", { class: "lc-panel-body" });
  const disposeContent = ctx.createPanelContent(node.contentType, body, node.id);
  if (disposeContent) {
    disposers?.push(disposeContent);
  } else {
    body.append(contentIcon(node.contentType, "body-icon"), el("span", { class: "body-label" }, [node.label]));
  }
  panel.appendChild(body);
  panel.appendChild(
    createDockCornerBar(ctx, {
      dockId: node.id,
      collapsed: node.collapsed,
      parentDir,
      caps: nodeCaps(node),
    }),
  );
  if (node.collapsed && parentDir) {
    panel.appendChild(collapsedLabel(contentIcon(node.contentType, "cl-icon-svg"), node.label));
  }
  // NO per-wrapper drop overlay anymore — every drag overlay lives in the
  // single canvas-level OVERLAY LAYER (drop-overlay.ts), positioned by its
  // own tree-derived layout in z-ordered solid-panel layers.
  return panel;
}

// --------------------------------------------------------------------------
// RowColView
// --------------------------------------------------------------------------

function rowColView(
  ctx: DockingViewContext,
  node: RowNode | ColNode,
  isRoot: boolean,
  parentDir?: "row" | "col",
  disposers?: Array<() => void>,
  policy: DockSizingPolicy = FALLBACK_POLICY,
): HTMLElement {
  const dir = node.type === "row" ? "row" : "col";
  const splitterCls: "vertical" | "horizontal" = node.type === "row" ? "vertical" : "horizontal";
  const focused = ctx.getFocusedId() === node.id;
  const selected = ctx.getSelectedIds().has(node.id);

  // interleaved children: [child, splitter, child, splitter, child, …]
  const appendChildren = (into: HTMLElement): void => {
    node.children.forEach((child, i) => {
      if (i > 0) into.appendChild(createSplitter(ctx, splitterCls, node.id, i - 1, i, policy));
      into.appendChild(renderDockNode(ctx, child, false, dir, disposers, policy));
    });
  };

  if (isRoot) {
    const root = el("div", {
      class: "lc-container",
      "data-dock-wrapper": "true",
      "data-id": node.id,
      "data-dock-kind": "group",
      "data-dir": dir,
      "data-label": node.label ?? "",
    });
    // the root fills the canvas — flexGrow only, NO minimum sizes (they
    // would overflow the canvas when the viewport is smaller than the min)
    applyStyles(root, { flexGrow: String(node.flexGrow), flexBasis: "0%", minWidth: "0px", minHeight: "0px", position: "relative" });
    root.addEventListener("mousedown", (e: MouseEvent) => {
      e.stopPropagation();
    });
    root.addEventListener("mouseup", (e: MouseEvent) => {
      e.stopPropagation();
      ctx.setFocused(node.id);
    });
    // SCROLLABLE ROOT: children + splitters live in an invisible-scrollbar
    // scroll clip along the stacking axis (row → x, col → y) — when the sum
    // of the children's minimum sizes exceeds the root's size the excess
    // scrolls INSIDE instead of pushing the whole surface off-page. The
    // clip carries the .lc-container class too (display:flex + data-dir) —
    // a bare div would lay its children out in BLOCK flow, which stacks a
    // ROW root's children vertically (broken layout). The clip is COMPACT
    // (no padding — children sit edge-to-edge; the per-level spacing lives
    // only in the overlays' depth-scaled insets). Arrow navigators overlay
    // the edges; the parent SOLID-PANEL overlay (reposition bands + body
    // catcher) layers above them in the DOM.
    const clip = el("div", {
      class: cls("lc-container", "lc-scroll-clip"),
      "data-dir": dir,
    });
    appendChildren(clip);
    root.appendChild(clip);
    const nav = createScrollNav(clip, dir);
    root.appendChild(nav.element);
    disposers?.push(nav.dispose);
    // NO per-wrapper overlay — the canvas-level OVERLAY LAYER carries the
    // root's solid panel (full-bleed on the canvas) while a drag runs.
    return root;
  }

  const wrapper = el("div", {
    class: cls(
      "lc-container-wrapper",
      collapseClass(node.collapsed, parentDir),
      focused && "dock-active",
      selected && "dock-selected",
    ),
    "data-dock-wrapper": "true",
    "data-id": node.id,
    "data-dock-kind": "group",
    "data-label": node.label ?? "",
  });
  applyStyles(wrapper, flexSizingStyles(node, policy, isCollapsedStrip(node, parentDir)));
  wrapper.addEventListener("mousedown", (e: MouseEvent) => {
    e.stopPropagation();
  });
  wrapper.addEventListener("mouseup", (e: MouseEvent) => {
    e.stopPropagation();
    ctx.setFocused(node.id);
  });

  // SCROLLABLE CONTAINER: the inner .lc-container IS the scroll clip —
  // children + splitters scroll along the stacking axis when their minimum
  // sizes exceed the wrapper's size (native scrollbars hidden; arrow
  // navigators overlay the wrapper edges). Collapsed strips render no
  // children — no clip classes, no navigators for them.
  const collapsedStrip = isCollapsedStrip(node, parentDir);
  const container = el("div", {
    class: cls("lc-container", !collapsedStrip && "lc-scroll-clip"),
    "data-dir": dir,
  });
  appendChildren(container);
  wrapper.appendChild(container);
  if (!collapsedStrip) {
    const nav = createScrollNav(container, dir);
    wrapper.appendChild(nav.element);
    disposers?.push(nav.dispose);
  }

  if (node.collapsed && parentDir) {
    wrapper.appendChild(
      collapsedLabel(
        contentIcon("group", "cl-icon-svg"),
        node.label ?? `${node.type === "row" ? "ROW" : "COL"} Group`,
      ),
    );
  }
  // NO per-wrapper overlay — the canvas-level OVERLAY LAYER carries this
  // container's solid panel while a drag runs.
  return wrapper;
}

// --------------------------------------------------------------------------
// TabsView
// --------------------------------------------------------------------------

function tabsView(
  ctx: DockingViewContext,
  node: TabsNode,
  parentDir?: "row" | "col",
  disposers?: Array<() => void>,
  policy: DockSizingPolicy = FALLBACK_POLICY,
): HTMLElement {
  // ---- local ui state (closure — recreated each render, like React state) ----
  let dragOverTab: number | null = null;
  let tabsBarCornerOpen = false;
  let tabSize: number | null = null;

  const isV = node.barSide === "left" || node.barSide === "right";
  const rev = node.barSide === "bottom" || node.barSide === "right";
  const flexDirection = isV ? (rev ? "row-reverse" : "row") : rev ? "column-reverse" : "column";
  const active = node.children[node.activeTab];
  const focused = ctx.getFocusedId() === node.id;
  const selected = ctx.getSelectedIds().has(node.id);

  // ---- tabs group wrapper ----
  const tabs = el("div", {
    class: cls(
      "lc-tabs",
      `lc-tabs-${node.barSide}`,
      "corner-left",
      collapseClass(node.collapsed, parentDir),
      focused && "dock-active",
      selected && "dock-selected",
    ),
    "data-dock-wrapper": "true",
    "data-id": node.id,
    "data-dock-kind": "tabs",
    "data-label": node.label,
  });
  applyStyles(tabs, {
    ...flexSizingStyles(node, policy, isCollapsedStrip(node, parentDir)),
    flexDirection,
  });
  tabs.addEventListener("mousedown", (e: MouseEvent) => {
    e.stopPropagation();
  });
  tabs.addEventListener("mouseup", (e: MouseEvent) => {
    e.stopPropagation();
    ctx.setFocused(node.id);
  });
  // pointerup focus — see the panel wrapper note (canvas preventDefault
  // suppresses the compatibility mouseup; pointerup always bubbles). Like
  // the panel wrapper, the handler STOPS propagation so the innermost dock
  // (a panel inside this group) keeps the focus on canvas clicks.
  tabs.addEventListener("pointerup", (e: PointerEvent) => {
    if (e.target instanceof Element && e.target.closest(".dock-smart-menu") != null) return;
    ctx.setFocused(node.id);
    e.stopPropagation();
  });
  tabs.addEventListener("mouseenter", () => ctx.hoverExpand(node.id));
  tabs.addEventListener("mouseleave", () => ctx.hoverCollapse(node.id));

  // ---- collapsed corner orientation overrides (avoid clipping in strips) ----
  const collapsedDir: "v" | "h" | null =
    node.collapsed && parentDir === "row" ? "v" : node.collapsed && parentDir === "col" ? "h" : null;
  const effCornerDir = collapsedDir === "v" ? "column" : collapsedDir === "h" ? "row" : isV ? "column" : "row";
  const cornerPosStyle = isV
    ? { top: "2px", left: "50%", transform: "translateX(-50%)" }
    : { left: "2px", top: "50%", transform: "translateY(-50%)" };

  // ---- the AUTO-HIDING corner cluster (the ⋯/✕ toggle — its SMART POSITION
  // MENU floats over all UI, context-menu style; CSS reveals the cluster on
  // tabs hover/focus — see `.tabs-corner-cluster` in docking.css) ----
  const cluster = el("div", { class: "tabs-corner-cluster" });
  applyStyles(cluster, {
    position: "absolute",
    ...cornerPosStyle,
    zIndex: "15",
    display: "flex",
    flexDirection: effCornerDir,
    alignItems: "center",
    gap: "2px",
  });

  /** The tabs group's docking commands (re-derived live while the menu is
   *  open — combine availability, collapsed state, auto-collapse). */
  const buildTabsEntries = (): SmartMenuEntry[] => {
    const live = find(ctx.getLayout(), node.id);
    const canCombineNow = live?.parent?.type === "tabs";
    const collapsedNow = live?.node.collapsed ?? node.collapsed;
    const autoCollapseOn = ctx.getAutoCollapseIds().has(node.id);
    const entries: SmartMenuEntry[] = [];
    if (canCombineNow) {
      entries.push({
        kind: "action",
        label: "Combine with parent tabs group",
        icon: ICON_TABS_COMBINE,
        title: "Merge this tabs group into its parent tabs group as tabs",
        onClick: () => ctx.combineTabs(node.id),
      });
    }
    entries.push({
      kind: "action",
      label: collapsedNow ? "Expand" : "Collapse",
      icon: collapsedNow ? ICON_SMART_EXPAND : ICON_SMART_COLLAPSE,
      onClick: () => ctx.toggleCollapse(node.id),
    });
    entries.push({
      kind: "action",
      label: "Auto-collapse",
      icon: ICON_SMART_AUTO,
      checked: autoCollapseOn,
      keepOpen: true,
      title: "Auto-collapse — expand on hover, collapse on leave",
      onClick: () => ctx.toggleAutoCollapse(node.id),
    });
    entries.push({
      kind: "action",
      label: "Close tab group",
      icon: ICON_SMART_CLOSE,
      danger: true,
      onClick: () => ctx.closeDock(node.id),
    });
    return entries;
  };

  // The ⋯/✕ toggle — built once, updated in place when the menu toggles
  // (rebuilding it would break the rAF-deferred `.dragging-src` lookup that
  // runs after the dragstart handler has already closed the menu).
  const toggle = el("button", {
    class: "tabs-corner-toggle",
    draggable: "true",
    title: "Click: position menu · Ctrl: multi-select · Shift: range-select · Drag: reparent",
  });
  applyStyles(toggle, {
    width: "18px",
    height: "18px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "4px",
    background: "rgba(0,0,0,0.4)",
    border: "1px solid var(--dock-border)",
    color: "var(--dock-fg-muted)",
    cursor: "grab",
    fontSize: "10px",
    opacity: "0.6",
  });
  toggle.textContent = "⋯";
  toggle.addEventListener("dragstart", (e: DragEvent) => {
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.setData("text/plain", node.id);
      e.dataTransfer.effectAllowed = "move";
    }
    const layout = ctx.getLayout();
    const srcNode = find(layout, node.id)?.node;
    const mode = modeFromMods(e.shiftKey, e.ctrlKey || e.metaKey, srcNode);
    const exceptIds = computeExcludeIds(layout, node.id);
    // capture the wrapper synchronously — currentTarget is nulled after dispatch
    const wrapper = toggle.closest("[data-dock-wrapper]");
    // CRITICAL: setDrag + the source dim are deferred to the next frame so
    // the browser captures the drag ghost first (a synchronous state update
    // during dragstart cancels HTML5 drags). The session token guards the
    // deferred activation — a cancel (Esc / right-click) landing inside
    // that one-frame window must not resurrect the drag state.
    const session = beginDragSession();
    requestAnimationFrame(() => {
      if (!isDragSessionCurrent(session)) return; // canceled within the frame
      ctx.setDrag({ active: true, srcId: node.id, exceptIds, mode });
      if (wrapper) wrapper.classList.add("dragging-src");
    });
    closeSmartPositionMenu();
  });
  toggle.addEventListener("dragend", (e: DragEvent) => {
    endDrag(ctx, e);
    setTabsBarCornerOpen(false);
  });
  toggle.addEventListener("click", (e: MouseEvent) => {
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey) {
      ctx.toggleSelect(node.id);
      return;
    }
    if (e.shiftKey) {
      ctx.rangeSelect(node.id);
      return;
    }
    if (ctx.getSelectedIds().size > 0) ctx.clearSelection();
    // plain click — toggle the smart position menu
    if (tabsBarCornerOpen) {
      closeSmartPositionMenu();
      setTabsBarCornerOpen(false);
    } else {
      openSmartPositionMenu(node.id, toggle, buildTabsEntries);
      setTabsBarCornerOpen(true);
    }
  });
  cluster.appendChild(toggle);

  /** Reconcile the toggle's appearance with the menu state. A tree
   *  re-render rebuilds this view while the menu may live on — derive the
   *  initial state from the menu registry; the `smartmenuclose` document
   *  event flips it back (self-cleaning once this view is detached). */
  const setTabsBarCornerOpen = (v: boolean): void => {
    tabsBarCornerOpen = v;
    toggle.textContent = tabsBarCornerOpen ? "✕" : "⋯";
    applyStyles(toggle, {
      background: tabsBarCornerOpen ? "var(--dock-bg-muted)" : "rgba(0,0,0,0.4)",
      color: tabsBarCornerOpen ? "var(--dock-fg)" : "var(--dock-fg-muted)",
      opacity: tabsBarCornerOpen ? "1" : "0.6",
    });
    cluster.classList.toggle("menu-open", tabsBarCornerOpen);
  };
  setTabsBarCornerOpen(isSmartMenuOpenFor(node.id));

  /** A menu opened by a PREVIOUS tabs view (same group) closes → sync this
   *  toggle back to ⋯. */
  const onTabsMenuClose = (event: Event): void => {
    if (!tabs.isConnected) {
      document.removeEventListener("smartmenuclose", onTabsMenuClose);
      return;
    }
    const detail = (event as CustomEvent<{ ownerKey?: string }>).detail;
    if (detail?.ownerKey === node.id && tabsBarCornerOpen) setTabsBarCornerOpen(false);
  };
  document.addEventListener("smartmenuclose", onTabsMenuClose);

  // ---- the tab bar ----
  const bar = el("div", { class: cls("lc-tabs-bar", `lc-tabs-bar-${isV ? "vert" : "horiz"}`) });
  const tabEls: HTMLElement[] = [];

  /** Re-apply bar padding + per-tab size styles for the current tabSize. */
  const applyTabSizes = (): void => {
    applyStyles(bar, {
      paddingLeft: isV ? "0px" : "24px",
      paddingTop: isV ? "24px" : "0px",
      ...(tabSize != null && isV ? { minWidth: "0px", width: `${tabSize}px` } : {}),
      ...(tabSize != null && !isV ? { minHeight: "0px", height: `${tabSize}px` } : {}),
    });
    const sizeStyle: Record<string, StyleValue> =
      tabSize != null ? (isV ? { width: `${tabSize}px` } : { height: `${tabSize}px` }) : {};
    for (const tabEl of tabEls) applyStyles(tabEl, sizeStyle);
  };
  const setTabSize = (n: number): void => {
    tabSize = n;
    applyTabSizes();
  };

  /** Highlight the current tab-reorder drop target (class-only, no rebuild). */
  const setDragOverTab = (i: number | null): void => {
    if (dragOverTab === i) return;
    dragOverTab = i;
    tabEls.forEach((tabEl, idx) => tabEl.classList.toggle("tab-drop-target", idx === i));
  };

  node.children.forEach((child, i) => {
    const tabEl = el("div", {
      class: cls("lc-tab", i === node.activeTab && "active"),
      draggable: "true",
      // keyboard focus lands on the tab so the BAR's arrow-key scrolling
      // (see the bar keydown below) works — role/aria for the tablist
      tabindex: "0",
      role: "tab",
      "aria-selected": String(i === node.activeTab),
    });
    tabEl.addEventListener("dragstart", (e: DragEvent) => {
      e.stopPropagation();
      if (e.dataTransfer) {
        e.dataTransfer.setData("text/tab-reorder", String(i));
        e.dataTransfer.effectAllowed = "move";
      }
    });
    tabEl.addEventListener("dragover", (e: DragEvent) => {
      if (!e.dataTransfer || !e.dataTransfer.types.includes("text/tab-reorder")) return;
      e.preventDefault();
      e.stopPropagation();
      setDragOverTab(i);
    });
    tabEl.addEventListener("dragleave", () => setDragOverTab(null));
    tabEl.addEventListener("drop", (e: DragEvent) => {
      const fromStr = e.dataTransfer ? e.dataTransfer.getData("text/tab-reorder") : "";
      if (fromStr === "") return;
      e.preventDefault();
      e.stopPropagation();
      const from = Number(fromStr);
      setDragOverTab(null);
      if (from !== i) ctx.reorderTab(node.id, from, i);
    });
    tabEl.addEventListener("click", (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest(".tab-close-btn")) return;
      if (target.closest(".tab-drag-grip")) return;
      ctx.setActiveTab(node.id, i);
    });

    // TabGrip — tear-out + REPOSITION drag handle. Under the per-child
    // overlay discipline the tab child drops relative to the docks inside
    // its tab's content (each with their own overlays) or onto any other
    // dock/parent in the workspace. The tabs group (bar + content) is ONE
    // WHOLE DOCK — during a dock drag the group's SOLID PANEL covers the
    // bar too, so the bar's territory serves the group's bands/body.
    const grip = el(
      "span",
      {
        class: "tab-drag-grip",
        draggable: "true",
        title: "Drag to reposition — over a dock in this tab: beside it · over a parent panel: reposition it · elsewhere: move there",
      },
      ["⠿"],
    );
    grip.addEventListener("dragstart", (e: DragEvent) => {
      e.stopPropagation();
      initiateDrag(ctx, e, child.id);
    });
    grip.addEventListener("dragend", (e: DragEvent) => endDrag(ctx, e));

    // ---- editable label: double-click turns the label into an input box ----
    const labelSpan = el("span", { class: "tab-label" }, [childLabel(child)]);
    /** Begin inline label editing — Enter/blur commits through
     *  `ctx.setDockLabel`, Escape cancels by restoring the original. */
    const startLabelEdit = (): void => {
      if (labelSpan.querySelector(".tab-label-input")) return;
      const before = childLabel(child);
      const input = el("input", { class: "tab-label-input" }) as HTMLInputElement;
      input.type = "text";
      input.value = before;
      input.setAttribute("aria-label", `Rename ${before}`);
      input.title = "Enter to apply · Escape to cancel";
      // no global shortcuts / no bar scrolling while typing
      input.addEventListener("keydown", (ev: KeyboardEvent) => {
        ev.stopPropagation();
        if (ev.key === "Enter") {
          ev.preventDefault();
          input.blur(); // commit through the blur path
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          input.value = before; // restore → the blur path becomes a cancel
          input.blur();
        }
      });
      input.addEventListener("click", (ev) => ev.stopPropagation());
      input.addEventListener("blur", () => {
        const next = input.value.trim();
        labelSpan.textContent = next !== "" ? next : before;
        if (next !== "" && next !== before) ctx.setDockLabel(child.id, next);
      });
      labelSpan.replaceChildren(input);
      input.focus();
      input.select();
    };
    labelSpan.addEventListener("dblclick", (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      // renameable capability gates the inline edit (the op pipeline
      // guards too — applySetLabel rejects !renameable docks)
      if (!can(child, "renameable")) return;
      startLabelEdit();
    });

    tabEl.append(
      grip,
      el("span", { class: `tab-dot dot-${childTypeDot(child)}` }),
      labelSpan,
    );
    const closeBtn = el("button", { class: "tab-close-btn" }, ["✕"]);
    closeBtn.addEventListener("click", (e: MouseEvent) => {
      e.stopPropagation();
      ctx.closeDock(child.id);
    });
    tabEl.appendChild(closeBtn);

    tabEls.push(tabEl);
    bar.appendChild(tabEl);
  });
  applyTabSizes();

  // ---- keyboard bar scrolling — the crowded bar scrolls with the arrow
  // keys (up/left = back, right/down = forward on the bar's stacking axis;
  // both pairs map so either feels natural). The keys only act while a tab
  // in this bar holds the focus; the label-edit input is exempt.
  bar.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.target instanceof HTMLElement && e.target.closest(".tab-label-input")) return;
    let dir: number | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") dir = -1;
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") dir = 1;
    if (dir == null) return;
    e.preventDefault();
    e.stopPropagation();
    const first = tabEls[0];
    const step = first ? (isV ? first.offsetHeight : first.offsetWidth) || 80 : 80;
    bar.scrollBy({ [isV ? "top" : "left"]: dir * step, behavior: "smooth" } as ScrollOptions);
  });

  const barContainer = el("div", { class: "lc-tabs-bar-container" });
  applyStyles(barContainer, { position: "relative", flex: "0 0 auto" });
  barContainer.append(cluster, bar);
  // The tabs group (bar + content) is ONE WHOLE DOCK: during a dock drag
  // the group's SOLID-PANEL parent overlay spans the ENTIRE group element
  // — the bar's territory is part of the panel body (switch / float-embed)
  // and the group's outer bands reposition the whole group, bar included.

  // ---- bar resize handle ----
  const RESIZE_MIN = isV ? 80 : 32;
  const RESIZE_MAX = isV ? 300 : 200;
  const barResize = el("div", {
    class: cls("tabs-bar-resize", isV ? "tabs-bar-resize-v" : "tabs-bar-resize-h"),
    "aria-hidden": "true",
  });
  barResize.addEventListener("mousedown", (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startPos = isV ? e.clientX : e.clientY;
    const firstTab = document.querySelector(".lc-tabs-bar .lc-tab") as HTMLElement | null;
    const startSize = isV ? (firstTab?.offsetWidth ?? 80) : (firstTab?.offsetHeight ?? 30);
    trackMouseDrag({
      move: (ev) => {
        const totalD = (isV ? ev.clientX : ev.clientY) - startPos;
        const sign = node.barSide === "left" || node.barSide === "top" ? 1 : -1;
        setTabSize(Math.max(RESIZE_MIN, Math.min(RESIZE_MAX, startSize + totalD * sign)));
        // the bar resize shifts the tabs content — the connection dots (at
        // splitter junctions), the scroll navigators and the cross-axis
        // fills all listen for this notification and re-measure live
        window.dispatchEvent(new CustomEvent("dock:layout-move"));
      },
      end: () => {
        // tab-bar size lives in factory closure state (not the domain tree);
        // nothing to sync
      },
    });
  });

  // ---- content + collapsed label + overlay ----
  const content = el("div", { class: "lc-tabs-content" });
  if (active) content.appendChild(renderDockNode(ctx, active, false, "col", disposers, policy));

  tabs.append(barContainer, barResize, content);
  if (node.collapsed && parentDir && active) {
    const iconType: ContentType =
      active.type === "panel" || active.type === "embed" ? active.contentType : "group";
    tabs.appendChild(collapsedLabel(contentIcon(iconType, "cl-icon-svg"), childLabel(active)));
  }
  // NO per-wrapper overlay — the canvas-level OVERLAY LAYER carries the
  // tabs group's solid panel (bar + content as ONE WHOLE DOCK; the bar's
  // dimensions are ignored completely in the overlay layout) while a drag
  // runs.
  return tabs;
}

// --------------------------------------------------------------------------
// EmbedView
// --------------------------------------------------------------------------

function embedView(
  ctx: DockingViewContext,
  node: EmbedNode,
  parentDir?: "row" | "col",
  disposers?: Array<() => void>,
  policy: DockSizingPolicy = FALLBACK_POLICY,
): HTMLElement {
  const zones = node.zones;
  const sz = node.zoneSizes;
  const focused = ctx.getFocusedId() === node.id;
  const selected = ctx.getSelectedIds().has(node.id);
  // embed padding — applied as `inset` on an inner wrapper so content (zones,
  // floats, bg, corner dots) is offset from the embed's outer border. The
  // DockCornerBar + DropOverlay stay outside this wrapper (pinned to the
  // embed bounds). The gap between zones at intersection points uses the
  // same value so inter-zone gaps match the outer padding.
  const embedPadding = ctx.getSettings().getNumber("ui.embed_padding", 0);
  const gap = embedPadding;
  const eff = computeEffSizes(zones, sz);

  const embed = el("div", {
    class: cls(
      "lc-embed",
      collapseClass(node.collapsed, parentDir),
      focused && "dock-active",
      selected && "dock-selected",
    ),
    "data-dock-wrapper": "true",
    "data-id": node.id,
    "data-dock-kind": "embed",
    "data-label": node.label,
  });
  applyStyles(embed, flexSizingStyles(node, policy, isCollapsedStrip(node, parentDir)));
  embed.addEventListener("mousedown", (e: MouseEvent) => {
    e.stopPropagation();
  });
  embed.addEventListener("mouseup", (e: MouseEvent) => {
    e.stopPropagation();
    ctx.setFocused(node.id);
  });
  // pointerup focus — see the panel wrapper note (canvas preventDefault
  // suppresses the compatibility mouseup; pointerup always bubbles); stops
  // propagation so the innermost dock keeps the focus on canvas clicks
  embed.addEventListener("pointerup", (e: PointerEvent) => {
    if (e.target instanceof Element && e.target.closest(".dock-smart-menu") != null) return;
    ctx.setFocused(node.id);
    e.stopPropagation();
  });
  embed.addEventListener("mouseenter", () => ctx.hoverExpand(node.id));
  embed.addEventListener("mouseleave", () => ctx.hoverCollapse(node.id));

  // Inner wrapper carries the embed-padding inset (the REAL layout stays
  // compact — no per-level term; the parent panel's depth-scaled inset and
  // the zone children's own overlay insets carry the spacing instead);
  // the corner bar, collapsed label and drop overlay stay OUTSIDE it so
  // they pin to the outer bounds.
  const inner = el("div", { class: "embed-inner" });
  applyStyles(
    inner,
    embedPadding > 0
      ? { position: "absolute", inset: `${embedPadding}px` }
      : { position: "absolute", inset: "0px" },
  );

  // Center content: a WRAPPED host (float-embedded parent) renders its
  // CENTER NODE — the wrapped row/col/tabs keeps its whole subtree as the
  // host's center content, with the embedded docks floating over it. A
  // PROMOTED host (panel/tabs → embed) keeps rendering its own live
  // component by contentType; only when no component is registered does the
  // center fall back to the flat icon+label background.
  const center = el("div", { class: "embed-center" });
  if (node.centerNode) {
    center.appendChild(renderDockNode(ctx, node.centerNode, false, undefined, disposers, policy));
    inner.appendChild(center);
  } else {
    const disposeCenter = ctx.createPanelContent(node.contentType, center, node.id);
    if (disposeCenter) {
      disposers?.push(disposeCenter);
      inner.appendChild(center);
    } else {
      inner.appendChild(
        el("div", { class: "embed-bg" }, [
          contentIcon(node.contentType, "body-icon"),
          el("span", { class: "body-label" }, [node.label]),
        ]),
      );
    }
  }

  for (const edge of ["top", "bottom", "left", "right"] as EdgeRegion[]) {
    const zoneNode = zones[edge];
    if (!zoneNode) continue;
    const zoneEl = el("div", { class: `embed-zone embed-zone-${edge}` });
    applyStyles(zoneEl, zonePosition(edge, eff, zones, gap));
    // Hide the resize handle when the zone's child is collapsed — can't
    // meaningfully resize a 34px collapsed strip.
    if (!zoneNode.collapsed) {
      zoneEl.appendChild(embedZoneResizeHandle(ctx, node.id, edge));
    }
    // parentDir follows the zone's strip orientation so a collapsed child
    // gets the right col-h/col-v class: top/bottom are horizontal strips
    // (→ "col" → col-v), left/right are vertical strips (→ "row" → col-h).
    zoneEl.appendChild(
      renderDockNode(
        ctx,
        zoneNode,
        false,
        edge === "top" || edge === "bottom" ? "col" : "row",
        disposers,
        policy,
      ),
    );
    inner.appendChild(zoneEl);
  }

  appendEmbedCornerDots(ctx, inner, node, gap);

  for (const float of node.floats) {
    inner.appendChild(floatEntryView(ctx, node.id, float, disposers, policy));
  }

  embed.appendChild(inner);
  embed.appendChild(
    createDockCornerBar(ctx, {
      dockId: node.id,
      collapsed: node.collapsed,
      parentDir,
      caps: nodeCaps(node),
    }),
  );
  if (node.collapsed && parentDir) {
    embed.appendChild(collapsedLabel(contentIcon(node.contentType, "cl-icon-svg"), node.label));
  }
  // NO per-wrapper overlays — the canvas-level OVERLAY LAYER decides by
  // occupancy: an EMPTY host renders the standard box grid (a leaf drop
  // target), a host WITH zones/floats/center renders the parent solid
  // panel, while a drag runs.
  return embed;
}

/**
 * Embed zone resize handle (one axis). Port 1:1 of the React
 * `EmbedZoneResizeHandle` — absolute-delta math with a snapshot at mousedown,
 * a settings-driven minimum, real-time repositioning of ALL zones (mutual
 * narrowing T-shape) via `applyZonePositions`, live "dock:layout-move"
 * dispatches, and `syncFromEngine()` on release.
 */
function embedZoneResizeHandle(
  ctx: DockingViewContext,
  hostId: DockId,
  edge: EdgeRegion,
): HTMLElement {
  const handle = el("div", { class: `embed-rh rh-${edge}`, "aria-hidden": "true" });
  handle.addEventListener("mousedown", (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const embedEl = handle.closest(".lc-embed") as HTMLElement | null;
    const start = edge === "top" || edge === "bottom" ? e.clientY : e.clientX;
    const found = findEmbed(ctx.getLayout(), hostId);
    if (!found || found.type !== "embed") return;
    const zones = found.zones;
    const key = edge === "top" ? "topH" : edge === "bottom" ? "bottomH" : edge === "left" ? "leftW" : "rightW";
    const initSize = found.zoneSizes[key];
    const sign = edge === "left" || edge === "top" ? 1 : -1;
    const min = ctx.getSettings().getNumber("ui.embed_zone_min", 80);
    const isVertical = edge === "top" || edge === "bottom";
    const gap = ctx.getSettings().getNumber("ui.embed_padding", 0);
    // local live copy for positioning — authoritative writes go through
    // ctx.mutateLayout (the mirror itself is never mutated)
    const live: ZoneSizes = { ...found.zoneSizes };

    trackMouseDrag({
      move: (ev) => {
        const totalD = (isVertical ? ev.clientY : ev.clientX) - start;
        const newSize = Math.max(min, initSize + totalD * sign);
        live[key] = newSize;
        ctx.mutateLayout((l) => {
          const host = findEmbed(l.root, hostId);
          if (host && host.type === "embed") host.zoneSizes[key] = newSize;
        });
        // reposition ALL zones in real-time so sibling zones adjust their
        // cross-axis offsets (mutual-narrowing T-shape) during the drag —
        // not only the dragged zone, preventing overlap/gap artifacts.
        if (embedEl) applyZonePositions(embedEl, live, zones, gap);
        window.dispatchEvent(new CustomEvent("dock:layout-move"));
      },
      end: () => {
        ctx.syncFromEngine();
      },
    });
  });
  return handle;
}

/**
 * Apply mutual-narrowing T-shape positions to ALL zone elements in an embed
 * host, based on the current zone sizes (effective sizes + intersection gap
 * so collapsed siblings and embed_padding are respected). Called in
 * real-time during drags so sibling zones reposition correctly.
 */
function applyZonePositions(
  embedEl: HTMLElement,
  sz: ZoneSizes,
  zones: Zones,
  gap: number,
): void {
  const eff = computeEffSizes(zones, sz);
  const hasTop = zones.top != null;
  const hasBottom = zones.bottom != null;
  const hasLeft = zones.left != null;
  const hasRight = zones.right != null;
  for (const edge of ["top", "bottom", "left", "right"] as EdgeRegion[]) {
    const z = embedEl.querySelector(`.embed-zone-${edge}`) as HTMLElement | null;
    if (!z) continue;
    switch (edge) {
      case "top":
        z.style.top = "0px";
        z.style.left = hasLeft ? `${eff.leftW + gap}px` : "0px";
        z.style.right = hasRight ? `${eff.rightW + gap}px` : "0px";
        z.style.height = `${eff.topH}px`;
        z.style.bottom = "";
        z.style.width = "";
        break;
      case "bottom":
        z.style.bottom = "0px";
        z.style.left = hasLeft ? `${eff.leftW + gap}px` : "0px";
        z.style.right = hasRight ? `${eff.rightW + gap}px` : "0px";
        z.style.height = `${eff.bottomH}px`;
        z.style.top = "";
        z.style.width = "";
        break;
      case "left":
        z.style.left = "0px";
        z.style.top = hasTop ? `${eff.topH + gap}px` : "0px";
        z.style.bottom = hasBottom ? `${eff.bottomH + gap}px` : "0px";
        z.style.width = `${eff.leftW}px`;
        z.style.right = "";
        z.style.height = "";
        break;
      case "right":
        z.style.right = "0px";
        z.style.top = hasTop ? `${eff.topH + gap}px` : "0px";
        z.style.bottom = hasBottom ? `${eff.bottomH + gap}px` : "0px";
        z.style.width = `${eff.rightW}px`;
        z.style.left = "";
        z.style.height = "";
        break;
    }
  }
  // also reposition the corner dots (2-axis intersection handles) live
  applyCornerDotPositions(embedEl, sz, zones, gap);
}

/** Reposition embed corner dots based on current zone sizes (effective + gap). */
function applyCornerDotPositions(
  embedEl: HTMLElement,
  sz: ZoneSizes,
  zones: Zones,
  gap: number,
): void {
  const eff = computeEffSizes(zones, sz);
  const setCorner = (name: string, edge: EdgeRegion, vedge: EdgeRegion) => {
    const dot = embedEl.querySelector(`.embed-corner-dot[data-corner="${name}"]`) as HTMLElement | null;
    if (!dot) return;
    // horizontal edge (top/bottom) sets the dot's top/bottom offset; the +gap
    // shifts the dot to the inner corner of the intersection gap.
    if (edge === "top") {
      dot.style.top = `${eff.topH + gap}px`;
      dot.style.bottom = "";
    } else {
      dot.style.bottom = `${eff.bottomH + gap}px`;
      dot.style.top = "";
    }
    // vertical edge (left/right) sets the dot's left/right offset
    if (vedge === "left") {
      dot.style.left = `${eff.leftW + gap}px`;
      dot.style.right = "";
    } else {
      dot.style.right = `${eff.rightW + gap}px`;
      dot.style.left = "";
    }
  };
  if (zones.top && zones.left) setCorner("TL", "top", "left");
  if (zones.top && zones.right) setCorner("TR", "top", "right");
  if (zones.bottom && zones.left) setCorner("BL", "bottom", "left");
  if (zones.bottom && zones.right) setCorner("BR", "bottom", "right");
}

/** Corner dot metadata (position math + orientation per intersection). */
interface CornerDot {
  name: string;
  /** horizontal edge of the intersection (sets top/bottom offset) */
  h: EdgeRegion;
  /** vertical edge of the intersection (sets left/right offset) */
  v: EdgeRegion;
  hSign: number;
  vSign: number;
  transform: string;
  cursor: string;
}

const CORNER_DOTS: CornerDot[] = [
  { name: "TL", h: "top", v: "left", hSign: 1, vSign: 1, transform: "translate(-50%,-50%)", cursor: "nwse-resize" },
  { name: "TR", h: "top", v: "right", hSign: 1, vSign: -1, transform: "translate(50%,-50%)", cursor: "nesw-resize" },
  { name: "BL", h: "bottom", v: "left", hSign: -1, vSign: 1, transform: "translate(-50%,50%)", cursor: "nesw-resize" },
  { name: "BR", h: "bottom", v: "right", hSign: -1, vSign: -1, transform: "translate(50%,50%)", cursor: "nwse-resize" },
];

/**
 * Corner dots for 2-axis resize of adjacent occupied zones — one dot at every
 * intersection of two occupied edges. Port of the React `EmbedCornerDots`
 * (min 60px height / 80px width clamps, live `applyZonePositions`, dispatch
 * of "dock:layout-move", `syncFromEngine()` on release).
 */
function appendEmbedCornerDots(
  ctx: DockingViewContext,
  inner: HTMLElement,
  node: EmbedNode,
  gap: number,
): void {
  const z = node.zones;
  const sz = node.zoneSizes;
  const eff = computeEffSizes(z, sz);

  for (const c of CORNER_DOTS) {
    if (!z[c.h] || !z[c.v]) continue;
    // effective sizes + gap place the dot at the inner corner of the
    // intersection gap; it repositions when a sibling zone collapses
    const dot = el("div", {
      class: "embed-corner-dot",
      "data-corner": c.name,
      "aria-hidden": "true",
    });
    applyStyles(dot, {
      transform: c.transform,
      cursor: c.cursor,
      top: c.h === "top" ? `${eff.topH + gap}px` : undefined,
      bottom: c.h === "bottom" ? `${eff.bottomH + gap}px` : undefined,
      left: c.v === "left" ? `${eff.leftW + gap}px` : undefined,
      right: c.v === "right" ? `${eff.rightW + gap}px` : undefined,
    });
    dot.addEventListener("mousedown", (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const embedEl = dot.closest(".lc-embed") as HTMLElement | null;
      const startX = e.clientX;
      const startY = e.clientY;
      const hKey = c.h === "top" ? "topH" : "bottomH";
      const vKey = c.v === "left" ? "leftW" : "rightW";
      const initH = sz[hKey];
      const initV = sz[vKey];
      const dragGap = ctx.getSettings().getNumber("ui.embed_padding", 0);
      // local live copy for positioning — authoritative writes go through
      // ctx.mutateLayout (the mirror itself is never mutated)
      const live: ZoneSizes = { ...sz };
      trackMouseDrag({
        move: (ev) => {
          const totalDX = ev.clientX - startX;
          const totalDY = ev.clientY - startY;
          const newH = Math.max(60, initH + totalDY * c.hSign);
          const newV = Math.max(80, initV + totalDX * c.vSign);
          live[hKey] = newH;
          live[vKey] = newV;
          ctx.mutateLayout((l) => {
            const host = findEmbed(l.root, node.id);
            if (host && host.type === "embed") {
              host.zoneSizes[hKey] = newH;
              host.zoneSizes[vKey] = newV;
            }
          });
          // reposition ALL zones in real-time (mutual-narrowing T-shape) so
          // the two resized zones AND their cross-axis siblings stay aligned.
          if (embedEl) applyZonePositions(embedEl, live, z, dragGap);
          window.dispatchEvent(new CustomEvent("dock:layout-move"));
        },
        end: () => {
          ctx.syncFromEngine();
        },
      });
    });
    inner.appendChild(dot);
  }
}

// --------------------------------------------------------------------------
// FloatEntryView
// --------------------------------------------------------------------------

/**
 * Floating panel inside an embed host — move (✥ button + corner bar) +
 * 8-direction resize. Port 1:1 of the React `FloatEntryView`; float x/y/w/h
 * writes go through `ctx.mutateLayout` (find the float by node id in the
 * authoritative host) and finish with `ctx.syncFromEngine()`.
 */
function floatEntryView(
  ctx: DockingViewContext,
  hostId: DockId,
  float: FloatEntry,
  disposers?: Array<() => void>,
  policy: DockSizingPolicy = FALLBACK_POLICY,
): HTMLElement {
  const floatEl = el("div", {
    class: "embed-float",
    "data-dock-wrapper": "true",
    "data-id": float.node.id,
    "data-dock-kind": "float",
  });
  applyStyles(floatEl, {
    left: `${float.x}px`,
    top: `${float.y}px`,
    width: `${float.w}px`,
    height: `${float.h}px`,
  });
  floatEl.addEventListener("mousedown", (e: MouseEvent) => {
    e.stopPropagation();
  });
  floatEl.addEventListener("mouseup", (e: MouseEvent) => {
    // bring float to front — mouseup does NOT fire during HTML5 drags
    // (mousedown → dragstart → dragend), so this won't cancel a drag
    e.stopPropagation();
    ctx.setFocused(float.node.id);
    const parent = floatEl.parentElement;
    if (parent) parent.appendChild(floatEl);
  });
  // pointerup focus — see the panel wrapper note (canvas preventDefault
  // suppresses the compatibility mouseup; pointerup always bubbles). Without
  // this, clicking inside a FLOATING dock's live canvas (3D viewport, board)
  // never focused the float — the previously focused dock kept its highlight.
  floatEl.addEventListener("pointerup", (e: PointerEvent) => {
    if (e.target instanceof Element && e.target.closest(".dock-smart-menu") != null) return;
    ctx.setFocused(float.node.id);
    const parent = floatEl.parentElement;
    if (parent) parent.appendChild(floatEl);
    e.stopPropagation();
  });

  const body = el("div", { class: "lc-panel-body" });
  if (float.node.type === "panel") {
    // live content component when registered, else the generic placeholder
    const disposeContent = ctx.createPanelContent(float.node.contentType, body, float.node.id);
    if (disposeContent) {
      disposers?.push(disposeContent);
    } else {
      body.appendChild(contentIcon(float.node.contentType, "body-icon"));
      body.appendChild(el("span", { class: "body-label" }, [float.node.label]));
    }
  } else {
    body.appendChild(renderDockNode(ctx, float.node, false, undefined, disposers, policy));
  }
  floatEl.appendChild(body);

  /** ✥ move button handler — constrained to the parent embed host's frame. */
  const onMoveDown = (e: MouseEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const ox = float.x;
    const oy = float.y;
    const parent = floatEl.parentElement;
    const maxW = parent ? parent.clientWidth - float.w : Infinity;
    const maxH = parent ? parent.clientHeight - float.h : Infinity;
    trackMouseDrag({
      move: (ev) => {
        const nx = Math.max(0, Math.min(maxW, ox + ev.clientX - startX));
        const ny = Math.max(0, Math.min(maxH, oy + ev.clientY - startY));
        ctx.mutateLayout((l) => {
          const host = findEmbed(l.root, hostId);
          if (host && host.type === "embed") {
            const f = host.floats.find((entry) => entry.node.id === float.node.id);
            if (f) {
              f.x = nx;
              f.y = ny;
            }
          }
        });
        floatEl.style.left = `${nx}px`;
        floatEl.style.top = `${ny}px`;
      },
      end: () => {
        ctx.syncFromEngine();
      },
    });
  };

  floatEl.appendChild(
    createDockCornerBar(ctx, {
      dockId: float.node.id,
      collapsed: false,
      onMoveStart: onMoveDown,
      caps: nodeCaps(float.node),
    }),
  );

  /** 8-direction resize — min sizes from settings; west/north keep position. */
  const startResize =
    (dir: "e" | "w" | "s" | "n" | "se" | "sw" | "ne" | "nw") => (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const ow = float.w;
      const oh = float.h;
      const ox = float.x;
      const oy = float.y;
      const minW = Math.max(
        ctx.getSettings().getNumber("ui.float_min_width", 140),
        effectiveMinW(float.node, policy),
      );
      const minH = Math.max(
        ctx.getSettings().getNumber("ui.float_min_height", 80),
        effectiveMinH(float.node, policy),
      );
      const dw = dir.includes("e") ? 1 : dir.includes("w") ? -1 : 0;
      const dh = dir.includes("s") ? 1 : dir.includes("n") ? -1 : 0;
      trackMouseDrag({
        move: (ev) => {
          const totalDX = ev.clientX - startX;
          const totalDY = ev.clientY - startY;
          const newW = Math.max(minW, ow + totalDX * dw);
          const newH = Math.max(minH, oh + totalDY * dh);
          let nx = ox;
          let ny = oy;
          if (dw < 0) nx = Math.max(0, ox + (ow - newW));
          if (dh < 0) ny = Math.max(0, oy + (oh - newH));
          ctx.mutateLayout((l) => {
            const host = findEmbed(l.root, hostId);
            if (host && host.type === "embed") {
              const f = host.floats.find((entry) => entry.node.id === float.node.id);
              if (f) {
                f.w = newW;
                f.h = newH;
                f.x = nx;
                f.y = ny;
              }
            }
          });
          applyStyles(floatEl, {
            width: `${newW}px`,
            height: `${newH}px`,
            left: `${nx}px`,
            top: `${ny}px`,
          });
        },
        end: () => {
          ctx.syncFromEngine();
        },
      });
    };

  for (const d of ["e", "w", "s", "n", "se", "sw", "ne", "nw"] as const) {
    const rh = el("div", { class: `embed-float-rh float-rh-${d}`, "aria-hidden": "true" });
    rh.addEventListener("mousedown", startResize(d));
    floatEl.appendChild(rh);
  }
  return floatEl;
}

// --------------------------------------------------------------------------
// dev tree formatting (port of DockingRoot.tsx's treeToString)
// --------------------------------------------------------------------------

/** Human-readable one-line-per-node tree dump for the dev panel. */
export function treeToString(node: DockNode, depth: number): string {
  const pad = "  ".repeat(depth);
  switch (node.type) {
    case "panel":
      return `${pad}■ ${node.label} [${node.id}]${node.collapsed ? " (collapsed)" : ""}`;
    case "row":
    case "col":
      return `${pad}${node.type.toUpperCase()} ${node.label ? `[${node.label}]` : ""} [${node.id}]${node.collapsed ? " (collapsed)" : ""}\n${node.children.map((c) => treeToString(c, depth + 1)).join("\n")}`;
    case "tabs":
      return `${pad}TABS [${node.id}] (bar:${node.barSide}, active:${node.activeTab})${node.collapsed ? " (collapsed)" : ""}\n${node.children.map((c) => treeToString(c, depth + 1)).join("\n")}`;
    case "embed": {
      const lines = [`${pad}EMBED "${node.label}" [${node.id}]${node.collapsed ? " (collapsed)" : ""}`];
      if (node.centerNode) {
        lines.push(`${pad}  ■ [center] ${treeToString(node.centerNode, 0).trimStart()}`);
      }
      for (const edge of ["top", "bottom", "left", "right"] as const) {
        const z = node.zones[edge];
        if (z) lines.push(`${pad}  ■ [${edge}] ${treeToString(z, 0).trimStart()}`);
      }
      node.floats.forEach((f, i) => {
        lines.push(
          `${pad}  ■ [float:${i}] ${treeToString(f.node, 0).trimStart()} @(${Math.round(f.x)},${Math.round(f.y)} ${Math.round(f.w)}×${Math.round(f.h)})`,
        );
      });
      return lines.join("\n");
    }
  }
}
