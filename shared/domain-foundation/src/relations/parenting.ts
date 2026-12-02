/**
 * Domain Foundation — Parenting Relation (generic tree primitives)
 * ================================================================
 *
 * Generic parenting relation over flat node arrays: nodes carry a `parentId`
 * (null = root) and this module derives every tree query from that single
 * edge — children, roots, subtrees, ancestry, depth, adoption legality,
 * validation, normalization, and a contiguous depth-first layout. Reusable
 * by any tree-shaped domain (layer trees, node graphs, outlines); it knows
 * nothing about what the nodes ARE, only how they are parented.
 *
 * Conventions (matching the environments under ../environments/):
 *   - Pure and headless: no DOM, no I/O, no side effects. The single
 *     documented exception is `normalizeParenting`, the in-place repair step
 *     of the clone → mutate → normalize → validate → commit pipeline.
 *   - Deterministic: results depend only on array order and parent links.
 *   - Robust to broken data: unknown parents, self-parents, and cycles never
 *     cause non-termination — queries stop at the break, and the structural
 *     helpers report or repair it.
 *   - Id uniqueness is NOT checked here (it belongs to the environment that
 *     owns the nodes); duplicate ids give undefined but terminating results.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

/** A node participating in the parenting relation: flat storage, one parent edge. */
export interface ParentedNode {
  id: string;
  /** Id of the parent node, or null when this node is a root. */
  parentId: string | null;
}

// ---------------------------------------------------------------------------
// Internal helpers (not exported)
// ---------------------------------------------------------------------------

/** Index nodes by id (last occurrence wins; uniqueness is the environment's concern). */
function indexById<T extends ParentedNode>(nodes: readonly T[]): Map<string, T> {
  const byId = new Map<string, T>();
  for (const node of nodes) {
    byId.set(node.id, node);
  }
  return byId;
}

/** Children lists keyed by parent id (null key = roots), each in array order. */
function childrenIndex<T extends ParentedNode>(nodes: readonly T[]): Map<string | null, T[]> {
  const byParent = new Map<string | null, T[]>();
  for (const node of nodes) {
    const list = byParent.get(node.parentId);
    if (list) {
      list.push(node);
    } else {
      byParent.set(node.parentId, [node]);
    }
  }
  return byParent;
}

/** Push `items` onto `target` in reverse order (so `pop()` yields array order). */
function pushReversed<T>(target: T[], items: readonly T[]): void {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    target.push(items[i]);
  }
}

/**
 * Ancestor chain of `start` (nearest parent first, root last). The walk stops
 * at a null parent (real root), an unknown parent (broken chain), or the
 * first revisit (cycle). Never contains `start` itself.
 */
function ancestorChain<T extends ParentedNode>(byId: Map<string, T>, start: T): T[] {
  const chain: T[] = [];
  const visited = new Set<string>([start.id]);
  let current: T | undefined = start;
  while (current !== undefined && current.parentId !== null) {
    const parent: T | undefined = byId.get(current.parentId);
    if (parent === undefined || visited.has(parent.id)) break;
    visited.add(parent.id);
    chain.push(parent);
    current = parent;
  }
  return chain;
}

/**
 * Is `node` a member of a parent cycle, i.e. does its parent chain return to
 * the node itself? (Nodes whose chain merely runs INTO a cycle are tails,
 * not members.)
 */
function isCycleMember<T extends ParentedNode>(byId: Map<string, T>, node: T): boolean {
  const visited = new Set<string>([node.id]);
  let current: T | undefined = node;
  while (current !== undefined && current.parentId !== null) {
    const parent: T | undefined = byId.get(current.parentId);
    if (parent === undefined) return false; // chain breaks before looping back
    if (visited.has(parent.id)) return parent.id === node.id; // loop closed: member iff it closes on us
    visited.add(parent.id);
    current = parent;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Direct children of `parentId` (null = roots), in array order. */
export function childrenOf<T extends ParentedNode>(nodes: readonly T[], parentId: string | null): T[] {
  return nodes.filter((node) => node.parentId === parentId);
}

/** Nodes with parentId === null, in array order. */
export function rootsOf<T extends ParentedNode>(nodes: readonly T[]): T[] {
  return childrenOf(nodes, null);
}

/**
 * All descendants of `id` (children first, then their descendants —
 * depth-first pre-order), in array order per level. Unknown `id` → [].
 * Cycle-safe: every node is emitted at most once and the query node is
 * never its own descendant.
 */
export function descendantsOf<T extends ParentedNode>(nodes: readonly T[], id: string): T[] {
  const byParent = childrenIndex(nodes);
  const result: T[] = [];
  const emitted = new Set<string>([id]); // cycle guard; also covers self-parents
  const pending: T[] = [];
  pushReversed(pending, byParent.get(id) ?? []);
  while (pending.length > 0) {
    const node = pending.pop();
    if (node === undefined) break; // unreachable: pending is non-empty here
    if (emitted.has(node.id)) continue;
    emitted.add(node.id);
    result.push(node);
    pushReversed(pending, byParent.get(node.id) ?? []);
  }
  return result;
}

/** Chain of ancestors of `id`, nearest parent first, root last. Unknown id → []. */
export function ancestorsOf<T extends ParentedNode>(nodes: readonly T[], id: string): T[] {
  const byId = indexById(nodes);
  const start = byId.get(id);
  if (start === undefined) return [];
  return ancestorChain(byId, start);
}

/** Is `descendantId` a strict descendant of `ancestorId`? (A node is not its own descendant.) */
export function isDescendantOf<T extends ParentedNode>(
  nodes: readonly T[],
  descendantId: string,
  ancestorId: string,
): boolean {
  return ancestorsOf(nodes, descendantId).some((ancestor) => ancestor.id === ancestorId);
}

/**
 * May `childId` be parented under `parentId`? False for: unknown child,
 * self-parent, parentId === childId's descendant chain (cycle), or unknown
 * parentId (when parentId !== null). parentId === null is always allowed
 * for a known child.
 */
export function canAdopt<T extends ParentedNode>(
  nodes: readonly T[],
  childId: string,
  parentId: string | null,
): boolean {
  const byId = indexById(nodes);
  if (!byId.has(childId)) return false; // unknown child
  if (parentId === null) return true; // root adoption is always legal for a known child
  if (parentId === childId) return false; // self-parent
  if (!byId.has(parentId)) return false; // unknown parent
  // Adopting under a own descendant would close a cycle.
  return !isDescendantOf(nodes, parentId, childId);
}

/** Number of ancestors of `id` (roots have 0). Unknown id → -1. */
export function parentingDepth<T extends ParentedNode>(nodes: readonly T[], id: string): number {
  const byId = indexById(nodes);
  const node = byId.get(id);
  if (node === undefined) return -1;
  return ancestorChain(byId, node).length;
}

/** Greatest ancestry depth among all nodes (single-level flat list → 1; empty → 0). */
export function maxParentingDepth<T extends ParentedNode>(nodes: readonly T[]): number {
  if (nodes.length === 0) return 0;
  const byId = indexById(nodes);
  let deepest = 0;
  for (const node of nodes) {
    const depth = ancestorChain(byId, node).length;
    if (depth > deepest) deepest = depth;
  }
  // Levels, not edges: a flat roots-only list already has depth 1.
  return deepest + 1;
}

/**
 * Re-emit nodes as a contiguous depth-first layout: for each root (in order),
 * the root followed by its whole descendant subtree (pre-order, preserving
 * relative array order at every level). Nodes whose parentId chain is broken
 * (unknown parent / cycle) are treated as roots at their original position.
 *
 * Precise root rule: a node participates as a ROOT when its parent is null,
 * unknown, or cyclic (a member of a parent cycle) — broken parent links
 * promote the CHILD to a root, ordered by its array index relative to the
 * other roots. Cycle members always qualify (their own parent is a cycle
 * member), and because no node with a cyclic parent is ever listed as a
 * child, the emitted child structure is guaranteed acyclic.
 */
export function flattenByParenting<T extends ParentedNode>(nodes: readonly T[]): T[] {
  const byId = indexById(nodes);

  const cycleMembers = new Set<string>();
  for (const node of nodes) {
    if (isCycleMember(byId, node)) cycleMembers.add(node.id);
  }

  // Child lists keyed by parent id, array order preserved. Nodes whose parent
  // is null, unknown, or a cycle member stay out (they participate as roots).
  const childrenByParent = new Map<string, T[]>();
  const listedAsChild = new Set<string>();
  for (const node of nodes) {
    const pid = node.parentId;
    if (pid === null) continue; // root: null parent
    if (!byId.has(pid)) continue; // root: unknown parent
    if (cycleMembers.has(pid)) continue; // root: cyclic parent
    listedAsChild.add(node.id);
    const list = childrenByParent.get(pid);
    if (list) {
      list.push(node);
    } else {
      childrenByParent.set(pid, [node]);
    }
  }

  // Depth-first emission: each root (array order), then its whole subtree.
  const result: T[] = [];
  const emitted = new Set<string>(); // duplicate-id safety net
  const emitSubtree = (root: T): void => {
    const pending: T[] = [root];
    while (pending.length > 0) {
      const node = pending.pop();
      if (node === undefined) break; // unreachable: pending is non-empty here
      if (emitted.has(node.id)) continue;
      emitted.add(node.id);
      result.push(node);
      pushReversed(pending, childrenByParent.get(node.id) ?? []);
    }
  };
  for (const node of nodes) {
    if (!listedAsChild.has(node.id)) emitSubtree(node);
  }
  return result;
}

export type ParentingIssue =
  | { kind: "unknown-parent"; nodeId: string; parentId: string }
  | { kind: "self-parent"; nodeId: string }
  | { kind: "cycle"; nodeId: string };

/**
 * First structural parenting problem found, or null. Duplicate ids are NOT
 * checked here (id uniqueness belongs to the environment).
 *
 * Scan order (deterministic): single pass in array order; per node, checks
 * run self-parent → unknown-parent → cycle (a self-parent is a 1-cycle but
 * reports under its own, more specific kind). The first cycle member reached
 * in array order reports its cycle.
 */
export function validateParenting<T extends ParentedNode>(nodes: readonly T[]): ParentingIssue | null {
  const byId = indexById(nodes);
  for (const node of nodes) {
    if (node.parentId === node.id) {
      return { kind: "self-parent", nodeId: node.id };
    }
    const pid = node.parentId;
    if (pid !== null && !byId.has(pid)) {
      return { kind: "unknown-parent", nodeId: node.id, parentId: pid };
    }
    if (isCycleMember(byId, node)) {
      return { kind: "cycle", nodeId: node.id };
    }
  }
  return null;
}

/**
 * In-place repair: self-parents and unknown parents → parentId = null; cycle
 * members → detached to root (parentId = null) at the first node of each
 * cycle. Deterministic.
 *
 * "Detached at the first node of each cycle": the cycle's first member in
 * array order becomes a root; the remaining members keep their parents and
 * hang off it as a valid chain (tails pointing into the cycle are preserved
 * the same way). After the call, `validateParenting` returns null for the
 * repaired array (absent duplicate ids).
 */
export function normalizeParenting<T extends ParentedNode>(nodes: T[]): void {
  const byId = indexById(nodes);

  // Pass 1 — broken links: unknown or self parents detach to root.
  for (const node of nodes) {
    const pid = node.parentId;
    if (pid !== null && (pid === node.id || !byId.has(pid))) {
      node.parentId = null;
    }
  }

  // Pass 2 — remaining cycles (length >= 2): cut each at its first member
  // in array order. (After pass 1, cycle members necessarily have known,
  // non-self parents, so `isCycleMember` sees the intact cycles only.)
  const cycleMembers = new Set<string>();
  for (const node of nodes) {
    if (isCycleMember(byId, node)) cycleMembers.add(node.id);
  }
  const repaired = new Set<string>();
  for (const node of nodes) {
    if (!cycleMembers.has(node.id) || repaired.has(node.id)) continue;
    // `node` is this cycle's first member in array order. Walk the loop once
    // to mark every member repaired, then cut the cycle at `node`.
    const memberIds: string[] = [];
    const walked = new Set<string>();
    let current: T = node;
    while (!walked.has(current.id)) {
      walked.add(current.id);
      memberIds.push(current.id);
      const next: T | undefined = current.parentId !== null ? byId.get(current.parentId) : undefined;
      if (next === undefined) break; // defensive: cycle members always resolve
      current = next;
    }
    for (const memberId of memberIds) repaired.add(memberId);
    node.parentId = null;
  }
}
