/**
 * Domain Foundation — Scene-Tree Relation (UNORDERED parenting primitives)
 * ==========================================================================
 *
 * The unordered sibling of `parenting.ts`. Both model a forest through one
 * `parentId` edge per node, but they differ in what the ARRAY ORDER means:
 *
 *   parenting.ts  (layers editor) — sibling order IS domain data (the layer
 *                  stack renders top-first; normalization keeps child blocks
 *                  contiguous after their parent; moving = array surgery).
 *
 *   scene-tree.ts (3D scene outliner, and any tree where order is FREE) —
 *                  sibling order carries NO meaning. A parent is a TRANSFORM
 *                  / ownership relation only; children form a SET, not a
 *                  sequence. Nothing about the storage order is observable:
 *          • queries that must iterate deterministically derive their order
 *            from a SORT KEY (default: node id) — never from array position;
 *          • normalization performs NO layout flattening (no contiguity
 *            requirement — reparenting only rewrites one parentId field);
 *          • equality (`sameSceneTree`) is order-INSENSITIVE: two arrays
 *            with identical id → parentId maps are the same tree.
 *
 * Reusable by any unordered tree domain (3D scene graphs, material trees,
 * bone hierarchies); it knows nothing about what the nodes ARE, only how
 * they are parented.
 *
 * Conventions (matching `relations/parenting.ts`):
 *   - Pure and headless: no DOM, no I/O, no side effects (the single
 *     documented exception is `normalizeSceneTree`, the in-place repair step
 *     of the clone → mutate → normalize → validate → commit pipeline).
 *   - Deterministic: unordered results depend only on the parent links;
 *     ordered results depend only on the parent links + the sort key.
 *   - Robust to broken data: unknown parents, self-parents and cycles never
 *     cause non-termination — queries stop at the break, structural helpers
 *     report or repair it.
 *   - Id uniqueness is NOT checked here (it belongs to the environment that
 *     owns the nodes).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

/** A node participating in the scene-tree relation: one parent edge, no order. */
export interface SceneTreeNode {
  id: string;
  /** Id of the parent node, or null when this node is a root. */
  parentId: string | null;
}

/**
 * Sort-key accessor for deterministic iteration. Given two nodes, returns
 * < 0 when `a` sorts before `b`. The default orders by id (stable, opaque —
 * environments that prefer human order pass `byNameThenId` or their own).
 */
export type SceneSortKey<T extends SceneTreeNode> = (a: T, b: T) => number;

/** Default comparator: plain id order (lexicographic, stable). */
export function bySceneId<T extends SceneTreeNode>(a: T, b: T): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Name-then-id comparator for environments whose nodes carry a name. */
export function byNameThenId<T extends SceneTreeNode & { name: string }>(a: T, b: T): number {
  const byName = a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  return byName !== 0 ? byName : bySceneId(a, b);
}

// ---------------------------------------------------------------------------
// Internal helpers (not exported)
// ---------------------------------------------------------------------------

/** Index nodes by id (last occurrence wins; uniqueness is the environment's concern). */
function indexById<T extends SceneTreeNode>(nodes: readonly T[]): Map<string, T> {
  const byId = new Map<string, T>();
  for (const node of nodes) {
    byId.set(node.id, node);
  }
  return byId;
}

/** Children SETS keyed by parent id (null key = roots) — insertion order is
 *  storage noise, never observable through the public ordered queries. */
function childrenIndex<T extends SceneTreeNode>(nodes: readonly T[]): Map<string | null, T[]> {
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

/**
 * Ancestor chain of `start` (nearest parent first, root last). The walk stops
 * at a null parent (real root), an unknown parent (broken chain) or the first
 * revisit (cycle). Never contains `start` itself.
 */
function ancestorChain<T extends SceneTreeNode>(byId: Map<string, T>, start: T): T[] {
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
 * Is `node` a member of a parent cycle (its parent chain returns to it)?
 * (Nodes whose chain merely runs INTO a cycle are tails, not members.)
 */
function isCycleMember<T extends SceneTreeNode>(byId: Map<string, T>, node: T): boolean {
  const visited = new Set<string>([node.id]);
  let current: T | undefined = node;
  while (current !== undefined && current.parentId !== null) {
    const parent: T | undefined = byId.get(current.parentId);
    if (parent === undefined) return false; // chain breaks before looping back
    if (visited.has(parent.id)) return parent.id === node.id; // member iff it closes on us
    visited.add(parent.id);
    current = parent;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Public API — unordered queries
// ---------------------------------------------------------------------------

/** Is `id` present? (Convenience mirroring environment-level lookup.) */
export function sceneNodeExists<T extends SceneTreeNode>(nodes: readonly T[], id: string): boolean {
  return nodes.some((n) => n.id === id);
}

/** Direct children of `parentId` (null = roots) as an UNORDERED snapshot
 *  (storage order). Prefer `orderedSceneChildrenOf` for anything observable. */
export function sceneChildrenOf<T extends SceneTreeNode>(nodes: readonly T[], parentId: string | null): T[] {
  return nodes.filter((node) => node.parentId === parentId);
}

/** Direct children of `parentId` (null = roots) in DETERMINISTIC display
 *  order — the order every UI/serialization surface uses, derived purely
 *  from the sort key because sibling order is not domain data. */
export function orderedSceneChildrenOf<T extends SceneTreeNode>(
  nodes: readonly T[],
  parentId: string | null,
  compare: SceneSortKey<T> = bySceneId,
): T[] {
  return sceneChildrenOf(nodes, parentId).sort(compare);
}

/** Nodes with parentId === null in deterministic display order. */
export function orderedSceneRootsOf<T extends SceneTreeNode>(
  nodes: readonly T[],
  compare: SceneSortKey<T> = bySceneId,
): T[] {
  return orderedSceneChildrenOf(nodes, null, compare);
}

/**
 * All descendants of `id` (pre-order over the SORTED tree), in deterministic
 * display order. Unknown `id` → []. Cycle-safe: every node is emitted at most
 * once and the query node is never its own descendant.
 */
export function sceneDescendantsOf<T extends SceneTreeNode>(
  nodes: readonly T[],
  id: string,
  compare: SceneSortKey<T> = bySceneId,
): T[] {
  const byParent = childrenIndex(nodes);
  const result: T[] = [];
  const emitted = new Set<string>([id]); // cycle guard; also covers self-parents
  const visit = (parentId: string): void => {
    for (const child of [...(byParent.get(parentId) ?? [])].sort(compare)) {
      if (emitted.has(child.id)) continue;
      emitted.add(child.id);
      result.push(child);
      visit(child.id);
    }
  };
  visit(id);
  return result;
}

/** Whole-forest display walk (sorted roots, then sorted subtrees, pre-order). */
export function orderedSceneForest<T extends SceneTreeNode>(
  nodes: readonly T[],
  compare: SceneSortKey<T> = bySceneId,
): T[] {
  const byParent = childrenIndex(nodes);
  const result: T[] = [];
  const emitted = new Set<string>();
  const visit = (parentId: string | null): void => {
    const children = byParent.get(parentId) ?? [];
    for (const child of [...children].sort(compare)) {
      if (emitted.has(child.id)) continue;
      emitted.add(child.id);
      result.push(child);
      visit(child.id);
    }
  };
  visit(null);
  // cycle members and unknown-parent tails are never reachable from null —
  // emit them (deterministically) so no node silently disappears
  for (const node of [...nodes].sort(compare)) {
    if (!emitted.has(node.id)) {
      emitted.add(node.id);
      result.push(node);
      visit(node.id);
    }
  }
  return result;
}

/** Chain of ancestors of `id`, nearest parent first, root last. Unknown id → []. */
export function sceneAncestorsOf<T extends SceneTreeNode>(nodes: readonly T[], id: string): T[] {
  const byId = indexById(nodes);
  const start = byId.get(id);
  if (start === undefined) return [];
  return ancestorChain(byId, start);
}

/** Is `descendantId` a strict descendant of `ancestorId`? (A node is not its own descendant.) */
export function isSceneDescendantOf<T extends SceneTreeNode>(
  nodes: readonly T[],
  descendantId: string,
  ancestorId: string,
): boolean {
  return sceneAncestorsOf(nodes, descendantId).some((ancestor) => ancestor.id === ancestorId);
}

/**
 * May `childId` be parented under `parentId`? False for: unknown child,
 * self-parent, unknown parentId (when not null), or parenting under a
 * descendant (would close a cycle). parentId === null is always legal for a
 * known child. NOTE: unlike the ordered relation there is no positional
 * legality — ANY legal adoption is just one parentId rewrite.
 */
export function canSceneAdopt<T extends SceneTreeNode>(
  nodes: readonly T[],
  childId: string,
  parentId: string | null,
): boolean {
  const byId = indexById(nodes);
  if (!byId.has(childId)) return false; // unknown child
  if (parentId === null) return true; // root adoption is always legal
  if (parentId === childId) return false; // self-parent
  if (!byId.has(parentId)) return false; // unknown parent
  return !isSceneDescendantOf(nodes, parentId, childId);
}

/** Number of ancestors of `id` (roots have 0). Unknown id → -1. */
export function sceneDepthOf<T extends SceneTreeNode>(nodes: readonly T[], id: string): number {
  const byId = indexById(nodes);
  const node = byId.get(id);
  if (node === undefined) return -1;
  return ancestorChain(byId, node).length;
}

/** Greatest ancestry depth among all nodes (single-level flat list → 1; empty → 0). */
export function maxSceneDepth<T extends SceneTreeNode>(nodes: readonly T[]): number {
  if (nodes.length === 0) return 0;
  const byId = indexById(nodes);
  let deepest = 0;
  for (const node of nodes) {
    const depth = ancestorChain(byId, node).length;
    if (depth > deepest) deepest = depth;
  }
  return deepest + 1; // levels, not edges
}

// ---------------------------------------------------------------------------
// Public API — order-insensitive equality
// ---------------------------------------------------------------------------

/**
 * Structural equality IGNORING array order: two node arrays are the same
 * scene tree when they contain the same ids with the same parentId links.
 * (Field-by-field node equality beyond {id, parentId} is the caller's
 * concern — this is the relation's own notion of "unchanged".)
 */
export function sameSceneTree<T extends SceneTreeNode>(a: readonly T[], b: readonly T[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  const linksOf = (nodes: readonly T[]): Map<string, string | null> => {
    const links = new Map<string, string | null>();
    for (const node of nodes) links.set(node.id, node.parentId);
    return links;
  };
  const la = linksOf(a);
  const lb = linksOf(b);
  if (la.size !== lb.size) return false; // duplicate ids make sizes differ
  for (const [id, parentId] of la) {
    if (!lb.has(id)) return false;
    if (lb.get(id) !== parentId) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Public API — validation & normalization
// ---------------------------------------------------------------------------

export type SceneTreeIssue =
  | { kind: "unknown-parent"; nodeId: string; parentId: string }
  | { kind: "self-parent"; nodeId: string }
  | { kind: "cycle"; nodeId: string };

/**
 * First structural problem found, or null. Duplicate ids are NOT checked here
 * (id uniqueness belongs to the environment). Scan order (deterministic):
 * single pass in array order; per node, self-parent → unknown-parent → cycle
 * (a self-parent is a 1-cycle but reports under its own, more specific kind).
 */
export function validateSceneTree<T extends SceneTreeNode>(nodes: readonly T[]): SceneTreeIssue | null {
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
 * members → detached to root at the first node of each cycle. Deterministic.
 * NOTE: unlike `normalizeParenting` there is NO layout pass — array order is
 * storage noise in an unordered tree and is left exactly as it was.
 */
export function normalizeSceneTree<T extends SceneTreeNode>(nodes: T[]): void {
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
