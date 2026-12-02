/**
 * Reusable UI (vanilla) — Dock sizing policy
 * ============================================
 *
 * The docking system's minimum-size props:
 *
 *   - GENERAL minimums apply to every dock at once. They come from the
 *     `mountDockingRoot` options (`minDockWidth` / `minDockHeight`) and fall
 *     back to the `ui.min_panel_width` / `ui.min_panel_height` settings.
 *   - PER-DOCK minimums live on the dock node (`minW` / `minH`). A value of
 *     `0` means "inherit the general minimum"; any positive value overrides
 *     it for that dock only.
 *
 * The resolved (effective) minimums are RECURSIVE for groups: a row/col/tabs
 * node's effective minimum is derived from its children's effective minimums
 * (a row must fit the SUM of its children's widths plus splitters and the
 * TALLEST child's height; a col is the inverse; tabs must fit the active
 * child plus the tab-bar chrome). A group with `minH: 0` used to resolve to
 * the bare general minimum — ignoring the minimums of the board / track
 * editor panels inside it — so dragging the splitter of a GROUP shrank it
 * below its content's minimums, the panels overflowed the group's clipped
 * wrapper and the content scrolled out of sight. The recursion makes the
 * group itself refuse to shrink below what its children need.
 *
 * The resolved (effective) minimums are applied TWICE so the layout can never
 * end up below them:
 *
 *   1. as inline `min-width` / `min-height` on every dock wrapper — the
 *      flexbox engine itself refuses to shrink a dock further, no matter how
 *      the flexGrow shares are distributed (this is also what makes resizing
 *      work with canvas-based content: wrappers additionally get
 *      `flex-basis: 0%` so flexGrow is the SOLE sizing driver — a content-
 *      sized basis like the board canvas' fixed pixel backing size would
 *      otherwise fight the splitter math);
 *   2. as the gesture clamp in the splitters / connection dots (the resize
 *      STOPS at the minimum instead of pushing the difference elsewhere).
 *
 * Architecture position: shared/reusable-ui/vanilla/docking (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import type { DockNode } from "@shared/domain-foundation";
import type { DockingViewContext } from "./context";

/** General minimum sizes for all docks (px). */
export interface DockSizingPolicy {
  minW: number;
  minH: number;
}

/** Hard floor below which even explicit general minimums are not applied
 *  (protects against degenerate 0/1px layouts that can never display). */
const ABSOLUTE_MIN = 20;

/** Splitter thickness (px) — matches `--dock-spl: 4px` in docking.css. */
const SPLITTER_SIZE = 4;
/** Collapsed dock strip size (px) — matches the CSS `flex: 0 0 34px` strip
 * (same constant as COLLAPSED_SIZE in dock-node-view.ts). */
const COLLAPSED_SIZE = 34;
/** Tab-bar chrome minimum (px): horizontal bar min-height 34 + 4px resize
 * handle; vertical bar min-width 28 + 4px handle (docking.css). */
const TABS_BAR_H = 38;
const TABS_BAR_V = 32;

/**
 * Resolve the general sizing policy: explicit `mountDockingRoot` props win,
 * then the `ui.min_panel_width` / `ui.min_panel_height` settings, then the
 * 60px defaults. Values are clamped to at least {@link ABSOLUTE_MIN}.
 */
export function resolveSizingPolicy(
  ctx: DockingViewContext,
  options?: { minDockWidth?: number; minDockHeight?: number },
): DockSizingPolicy {
  const settingsMinW = ctx.getSettings().getNumber("ui.min_panel_width", 60);
  const settingsMinH = ctx.getSettings().getNumber("ui.min_panel_height", 60);
  const minW =
    typeof options?.minDockWidth === "number" && options.minDockWidth > 0
      ? options.minDockWidth
      : settingsMinW;
  const minH =
    typeof options?.minDockHeight === "number" && options.minDockHeight > 0
      ? options.minDockHeight
      : settingsMinH;
  return {
    minW: Math.max(ABSOLUTE_MIN, minW),
    minH: Math.max(ABSOLUTE_MIN, minH),
  };
}

/** Stacking-axis minimum contribution of one child inside a row/col parent:
 *  a collapsed child renders as a fixed 34px strip; an expanded child
 *  contributes its own effective minimum along the parent's axis. */
function stackMin(child: DockNode, policy: DockSizingPolicy, dir: "row" | "col"): number {
  if (child.collapsed) return COLLAPSED_SIZE;
  return dir === "row" ? effectiveMinW(child, policy) : effectiveMinH(child, policy);
}

/** Cross-axis minimum of a row/col: collapsed strips stretch with the parent
 *  (they contribute nothing); expanded children contribute their own
 *  effective minimum — the largest one wins. */
function crossMin(children: DockNode[], policy: DockSizingPolicy, axis: "w" | "h"): number {
  let m = 0;
  for (const c of children) {
    if (c.collapsed) continue;
    m = Math.max(m, axis === "w" ? effectiveMinW(c, policy) : effectiveMinH(c, policy));
  }
  return m;
}

/**
 * Effective minimum width. Panels/embeds: the dock's own minW when set, else
 * the general minimum. Groups: the RECURSIVE minimum derived from the
 * children (see the header comment) — never smaller than the own/general
 * base.
 */
export function effectiveMinW(node: DockNode | null | undefined, policy: DockSizingPolicy): number {
  const own = node?.minW ?? 0;
  const base = Math.max(ABSOLUTE_MIN, own > 0 ? own : policy.minW);
  if (!node) return base;
  switch (node.type) {
    case "row": {
      // children side by side — the row must fit their SUM + the splitters
      let sum = 0;
      node.children.forEach((child, i) => {
        if (i > 0) sum += SPLITTER_SIZE;
        sum += stackMin(child, policy, "row");
      });
      return Math.max(base, sum);
    }
    case "col":
      // children stacked — the widest child drives the col's width
      return Math.max(base, crossMin(node.children, policy, "w"));
    case "tabs": {
      // only the ACTIVE tab is rendered; the bar adds chrome along its axis
      const isV = node.barSide === "left" || node.barSide === "right";
      const active = node.children[node.activeTab];
      const content = active ? effectiveMinW(active, policy) : 0;
      return Math.max(base, isV ? content + TABS_BAR_V : Math.max(content, TABS_BAR_V));
    }
    default:
      return base;
  }
}

/**
 * Effective minimum height. Panels/embeds: the dock's own minH when set, else
 * the general minimum. Groups: the RECURSIVE minimum derived from the
 * children (see the header comment) — never smaller than the own/general
 * base.
 */
export function effectiveMinH(node: DockNode | null | undefined, policy: DockSizingPolicy): number {
  const own = node?.minH ?? 0;
  const base = Math.max(ABSOLUTE_MIN, own > 0 ? own : policy.minH);
  if (!node) return base;
  switch (node.type) {
    case "col": {
      // children stacked — the col must fit their SUM + the splitters
      let sum = 0;
      node.children.forEach((child, i) => {
        if (i > 0) sum += SPLITTER_SIZE;
        sum += stackMin(child, policy, "col");
      });
      return Math.max(base, sum);
    }
    case "row":
      // children side by side — the tallest child drives the row's height
      return Math.max(base, crossMin(node.children, policy, "h"));
    case "tabs": {
      const isV = node.barSide === "left" || node.barSide === "right";
      const active = node.children[node.activeTab];
      const content = active ? effectiveMinH(active, policy) : 0;
      return Math.max(base, isV ? Math.max(content, TABS_BAR_H) : content + TABS_BAR_H);
    }
    default:
      return base;
  }
}
