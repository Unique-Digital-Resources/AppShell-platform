/**
 * Docking Domain Foundation — Normalization (deterministic cleanup)
 * ==================================================================
 * Mirrors AppShell `DockLayout::normalize` (Phase 5).
 *
 *   - Split (row/col) with < 2 children ⇒ collapse: survivor inherits slot
 *   - Tab group with 0 members ⇒ removed; with 1 member the member MOVES
 *     UP to the higher parent and the group is REMOVED (a lone tab is not
 *     a tabs group — the group exists only for ≥ 2 members; at the root the
 *     member simply becomes the root)
 *   - Empty temporary embed host ⇒ demote back to original type
 *
 * Runs to fixpoint; idempotent; scans ascending-id order; never reorders.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2; the binding rule
 * catalog lives on the website's Documentation page — "UI Docking System
 * Rules & Specs" (R-4 the single-child rule).
 */

import { demoteEmbedIfEmpty, find, replaceNode } from "./model";
import type { DockLayout, DockNode } from "./types";

function pass(layout: DockLayout): boolean {
  let changed = false;
  const visit = (node: DockNode): DockNode => {
    switch (node.type) {
      case "panel":
        return node;
      case "row":
      case "col":
      case "tabs": {
        // THE SINGLE-CHILD RULE (R-4): any container (row / col / tabs) with
        // exactly ONE child dissolves — the child moves up into the
        // container's slot (inheriting its grow share) and the container is
        // removed. A tabs group therefore only ever exists with ≥ 2 members;
        // at the root the single child simply becomes the root.
        if (node.children.length === 0) {
          changed = true;
          return null as unknown as DockNode;
        }
        if (node.children.length === 1) {
          const only = node.children[0];
          only.flexGrow = node.flexGrow;
          changed = true;
          return only;
        }
        if (node.type === "tabs") {
          // activeTab stays in bounds (a tab whose content dissolved away
          // can shrink the group — never let the pointer dangle)
          if (node.activeTab < 0 || node.activeTab >= node.children.length) {
            node.activeTab = 0;
            changed = true;
          }
        }
        node.children = node.children.map(visit).filter((c): c is DockNode => c !== null);
        return node;
      }
      case "embed": {
        // recurse into the wrapped center node + zones + floats
        if (node.centerNode) {
          const r = visit(node.centerNode);
          if (r === null) node.centerNode = null;
          else node.centerNode = r;
        }
        // recurse into zones + floats
        for (const edge of ["top", "bottom", "left", "right"] as const) {
          if (node.zones[edge]) {
            const r = visit(node.zones[edge]!);
            if (r === null) node.zones[edge] = null;
            else node.zones[edge] = r;
          }
        }
        node.floats = node.floats
          .map((f) => ({ ...f, node: visit(f.node) }))
          .filter((f) => f.node !== null);
        // empty temporary host ⇒ demote (a WRAPPED host splices its
        // centerNode back out; a promoted one returns to its original type)
        const hasContent =
          Object.values(node.zones).some((z) => z !== null) || node.floats.length > 0;
        if (!hasContent) {
          const demoted = demoteEmbedIfEmpty(node);
          if (demoted !== node) {
            changed = true;
            return demoted;
          }
        }
        return node;
      }
    }
  };

  // root: the single-child rule applies at the root too — a root container
  // with one child dissolves into that child (the child becomes the root;
  // recursion + demotion still run). A vanished root keeps an empty col
  // root (the counter is preserved).
  const newRoot = visit(layout.root);
  if (newRoot === null) {
    // root vanished — keep an empty col root (counter preserved)
    layout.root = { id: layout.root.id, type: "col", flexGrow: 1, minW: 0, minH: 0, collapsed: false, children: [], label: null, contentType: "group" };
    changed = true;
  } else {
    layout.root = newRoot;
  }
  return changed;
}

/** Run normalization to fixpoint. */
export function normalize(layout: DockLayout): void {
  let guard = 0;
  while (pass(layout) && guard < 64) guard++;
}
