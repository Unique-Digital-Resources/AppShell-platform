/**
 * AppShell — website Documentation page: the UI DOCKING SYSTEM RULES & SPECS
 * sub-page (a section of route `/documentation`).
 * ======================================================================
 *
 * The BINDING rule catalog of the docking system — the rules every docking
 * change in this project must keep true, and the rules every agent
 * contributing to this project must follow (structure, interaction,
 * presentation and contribution rules, each with where it is enforced in
 * the source).
 *
 * The catalog is interactive: a filter row switches the visible rule
 * groups; every rule card expands in place to the full statement, the
 * rationale and the enforcement references.
 *
 * Vanilla DOM assembly over the shared site chrome; returns a dispose
 * function. Imports only website-shared modules.
 *
 * Architecture position: website/frontend/docs (website page).
 * Spec: docs/02-formal-architecture-specification.md §4.2 (docking
 * environment), §14 (docking shell); the live implementations live in
 * shared/domain-foundation/src/environments/docking and
 * shared/reusable-ui/vanilla/docking.
 */

import { h } from "../shared/dom";

/* ------------------------------------------------------------------ */
/* The rule catalog                                                    */
/* ------------------------------------------------------------------ */

/** The rule groups (filter chips + card tags). */
type RuleGroup = "structure" | "interaction" | "presentation" | "contribution";

interface DockingRule {
  /** Stable citation id (R-1, R-2, …). */
  readonly id: string;
  readonly title: string;
  readonly group: RuleGroup;
  /** The rule statement (short — always visible on the card). */
  readonly statement: string;
  /** Why the rule exists / what it guarantees. */
  readonly rationale: string;
  /** Where the rule is enforced (file paths / pipeline stages). */
  readonly enforcement: string;
}

const RULE_GROUPS: readonly { key: RuleGroup; label: string }[] = [
  { key: "structure", label: "Structure" },
  { key: "interaction", label: "Interaction" },
  { key: "presentation", label: "Presentation" },
  { key: "contribution", label: "Contribution" },
];

const DOCKING_RULES: readonly DockingRule[] = [
  // ── STRUCTURE ────────────────────────────────────────────────────────
  {
    id: "R-1",
    title: "The dock tree is DATA, not DOM",
    group: "structure",
    statement:
      "The workspace is a serializable tree of row / col / tabs / embed / panel nodes — each carrying a grow share, per-dock minimum sizes and capability flags — persisted as document text, never as UI state.",
    rationale:
      "The UI renders the tree; it never IS the tree. Persistence, undo, drag repositioning and the tree editor all operate on the same data model, so a layout survives reloads and round-trips exactly.",
    enforcement:
      "shared/domain-foundation/src/environments/docking/{model,serialization,types}.ts — parseDockTree / treeToCompactString; the document's [docking] section.",
  },
  {
    id: "R-2",
    title: "A tabs group exists only for ≥ 2 members",
    group: "structure",
    statement:
      "A tabs group with a single member dissolves — the member moves to the higher parent and the group is removed. A group with zero members is removed outright.",
    rationale:
      "A lone tab is not a tabs group: it is a dock wearing a bar. No saved layout, no operation result and no undo restore may ever leave a single-member tabs group behind.",
    enforcement:
      "normalization.ts (the tabs pass) + model.ts maybeUnwrap — every operation's normalize pass dissolves them, including ones loaded from stale persisted documents.",
  },
  {
    id: "R-3",
    title: "The single-child rule — a parent exists to separate ≥ 2 children",
    group: "structure",
    statement:
      "ANY container (row / col / tabs) holding exactly one child dissolves: the child moves up into the container's slot, inheriting its grow share, and the container is removed. At the root the single child simply becomes the root.",
    rationale:
      "Redundant wrappers have no meaning — a row of one child is that child. Closing one of two tabs therefore leaves the survivor as a direct child of the higher dock, never 'the only tab in the tabs group parent'.",
    enforcement:
      "normalization.ts pass() (all container kinds, root included) + model.ts maybeUnwrap (the in-detach path) — runs on every operation.",
  },
  {
    id: "R-4",
    title: "Normalize to fixpoint → validate → commit",
    group: "structure",
    statement:
      "Every docking operation clones the tree, mutates the candidate, normalizes to fixpoint (idempotent, ascending-id order, never reorders), validates (reference validity, placement multiplicity, acyclicity) and only then commits.",
    rationale:
      "A failed operation leaves the live tree untouched, and a committed one is always a valid steady state — no half-applied drags, no corrupted documents.",
    enforcement:
      "operations.ts applyOperation — the canonical pipeline shared by every command; validation.ts returns the first violated rule.",
  },
  {
    id: "R-5",
    title: "An empty workspace is an empty root col",
    group: "structure",
    statement:
      "A layout with no docks is a root col with zero children — the tree itself always exists and the id counter is preserved.",
    rationale:
      "Consumers never null-check the tree; the next insertion starts from the empty root without special cases.",
    enforcement: "model.ts detach (root removal) + normalization.ts (vanishing root).",
  },
  {
    id: "R-6",
    title: "Every group keeps its invariants",
    group: "structure",
    statement:
      "A tabs group's activeTab always stays in bounds; the tab bar side is per group (any nesting level); a collapse never takes the last expanded sibling of a split.",
    rationale:
      "Dangling pointers and fully-collapsed splits would render dead zones; the guards keep every steady state renderable.",
    enforcement:
      "normalization.ts (activeTab clamp) + operations.ts applySetCollapsed (last-expanded guard) + applySetTabBarSide.",
  },
  // ── INTERACTION ──────────────────────────────────────────────────────
  {
    id: "R-7",
    title: "Total freedom through zones — never through raw edits",
    group: "interaction",
    statement:
      "Drag repositioning resolves to Insert (directional split) / Tab (grouping) / Embed (host zones + floats) drops, center swaps, adoption and child reordering. Tearing a tab out of its own group's edge splices it out without pre-dissolving the group.",
    rationale:
      "Every placement the user can express maps onto exactly one typed operation — the tree model owns the semantics, the drag layer only picks the zone.",
    enforcement:
      "operations.ts applyInsert / applyTab / applyEmbed / applyAdopt / applyMoveChild (the tabs-children tear-out special case).",
  },
  {
    id: "R-8",
    title: "No UI component bypasses the command pipeline",
    group: "interaction",
    statement:
      "Every structural mutation flows through a docking.* command → executeDocking → applyOperation. UI components issue commands; they never write the tree. (Continuous sizing/capability gestures use the direct-mutation channel and sync when the gesture ends.)",
    rationale:
      "One pipeline means one history, one validation, one logging surface — and every surface (menu, palette, shortcut, script) triggers identical behavior.",
    enforcement:
      "application/command-system/docking-commands.ts (the command set) + spec §5.5: no command business logic inside UI components.",
  },
  {
    id: "R-9",
    title: "Undoable by snapshot pairs",
    group: "interaction",
    statement:
      "Every operation records pre/post tree snapshots; undo and redo restore the exact trees through the shared history coordinator, in cooperative transactions with the other domain engines.",
    rationale:
      "Docking history composes with content history — a whole drag, close or regroup is one undo step, never a pixel-level log.",
    enforcement:
      "docking-domain-engine.ts executeDocking (ExecutedStep pre/post trees) + the UndoCoordinator participants.",
  },
  // ── PRESENTATION ─────────────────────────────────────────────────────
  {
    id: "R-10",
    title: "The dock-dimension rule — single-line tools docks",
    group: "presentation",
    statement:
      "A tools dock lays its items on exactly ONE line: strictly ONE item per row while the dock is taller than wide (one column overall — never a multi-per-row grid), and one item per column while wider than tall (one row overall, the status readout riding its end).",
    rationale:
      "Tool strips follow the dock's own shape — a side dock reads as a vertical strip, a bottom dock as a horizontal one, whatever their content.",
    enforcement:
      "application/frontend/board-tools-panel.{ts,css} — the data-orient flip (ResizeObserver) + the strict single-line layout.",
  },
  {
    id: "R-11",
    title: "Smart positioning discipline for floating surfaces",
    group: "presentation",
    statement:
      "Floating surfaces (the context menu, the dock smart-position menu, the notification center) mount hidden, render, MEASURE, then place viewport-clamped at their anchor; dismissal is uniform — outside pointerdown (capture phase), Escape, wheel outside, window blur, resize.",
    rationale:
      "No clipped menus at edges, no popovers taller than the viewport, no zombie surfaces after their owner disappears.",
    enforcement:
      "shell/context-menu.ts + docking/smart-position-menu.ts + shell/notifications.ts (the same measure-then-place + dismissal contract).",
  },
  {
    id: "R-12",
    title: "A focused app is focused everywhere",
    group: "presentation",
    statement:
      "A focused application (the Vector Studio) lists only its own dock set and its related commands on EVERY command surface — the context menu's dock / selection / relations / layout sections, the command palette and the shortcut display. The general app's other families never appear.",
    rationale:
      "Focus is a contract, not a hint: if the app is four vector docks, no 3D, color, timeline or graph command may surface anywhere in it.",
    enforcement:
      "application/vector-app/vector-scope.ts (VECTOR_APP_SCOPE) + web-application.ts (the scoped providers) + ui-manager.ts commands() filter.",
  },
  // ── CONTRIBUTION (binding for agents) ────────────────────────────────
  {
    id: "R-13",
    title: "Contributions MUST keep the rules true",
    group: "contribution",
    statement:
      "New docking operations go through applyOperation (the normalize + validate pipeline); new panel content types register with labels, minimums and mount factories; new UI affordances issue commands — never direct tree writes; every persisted layout must round-trip (serialize → parse → identical tree).",
    rationale:
      "This catalog is BINDING for every contributor — human or agent. A change that breaks any rule above is wrong regardless of how well it renders.",
    enforcement:
      "Code review against this page; the AGENT/ guides cite it as the contribution contract; the canonical pipeline rejects non-normalizing results.",
  },
  {
    id: "R-14",
    title: "One mechanism, many themes",
    group: "contribution",
    statement:
      "Styling never changes the mechanism: tab bar sides, separators, join styles, paddings and radii are THEME TOKENS; the docking tree model is untouched by theming. A new theme may restyle every dock without touching a single rule here.",
    rationale:
      "Theming potential comes from the token surface, not from mechanism forks — the same tree, the same rules, any look.",
    enforcement:
      "docking/themes.ts (the token registry) + the docking stylesheets (all visuals flow through --dock-* variables).",
  },
];

/* ------------------------------------------------------------------ */
/* The rule catalog builder                                            */
/* ------------------------------------------------------------------ */

/**
 * Builds the interactive rule catalog: the filter chips row + the rule
 * cards (each expands in place to the rationale + enforcement references).
 * Returns the section element + a dispose function.
 */
export function buildDockingRulesCatalog(): { el: HTMLElement; dispose(): void } {
  const cleanups: Array<() => void> = [];

  /** The active group filter (null = all). */
  let active: RuleGroup | null = null;

  const root = h("div", "ash-rules");
  root.setAttribute("role", "list");
  root.setAttribute("aria-label", "UI Docking System rules and specifications");

  /* ---- the filter chips ---- */
  const chips = h("div", "ash-rules-filter");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", "Rule group filter");

  const chipOf = (key: RuleGroup | null, label: string): HTMLButtonElement => {
    const chip = h("button", "ash-rules-chip", label);
    chip.type = "button";
    chip.dataset.group = key ?? "all";
    if (key === null) chip.classList.add("is-active");
    chip.addEventListener("click", () => {
      active = key;
      for (const other of [...chips.children] as HTMLButtonElement[]) {
        other.classList.toggle("is-active", other === chip);
      }
      renderCards();
    });
    return chip;
  };
  chips.append(
    chipOf(null, "All rules"),
    ...RULE_GROUPS.map((group) => chipOf(group.key, group.label)),
  );
  root.append(chips);

  /* ---- the cards ---- */
  const list = h("div", "ash-rules-list");
  root.append(list);

  const renderCards = (): void => {
    list.replaceChildren();
    const visible = DOCKING_RULES.filter((rule) => active == null || rule.group === active);
    const groupLabel: Record<RuleGroup, string> = {
      structure: "Structure",
      interaction: "Interaction",
      presentation: "Presentation",
      contribution: "Contribution",
    };
    for (const rule of visible) {
      // the card: a <details> element — native, keyboard-accessible
      // expand/collapse; the summary always carries the rule statement
      const card = document.createElement("details");
      card.className = "ash-rule";
      card.dataset.group = rule.group;
      const summary = h(
        "summary",
        "ash-rule-head",
        h("span", "ash-rule-id", rule.id),
        h("span", "ash-rule-title", rule.title),
        h("span", "ash-rule-group-chip", groupLabel[rule.group]),
        h("span", "ash-rule-caret", "▾"),
      );
      const body = h(
        "div",
        "ash-rule-body",
        h("p", "ash-rule-statement", rule.statement),
        h("p", "ash-rule-rationale", rule.rationale),
        h("p", "ash-rule-enforcement", "Enforced by — ", h("code", "", rule.enforcement)),
      );
      card.append(summary, body);
      list.append(card);
    }
    const count = h("p", "ash-rules-count");
    count.textContent =
      visible.length === DOCKING_RULES.length
        ? `${DOCKING_RULES.length} rules — the complete catalog`
        : `${visible.length} of ${DOCKING_RULES.length} rules — ${groupLabel[active!]}`;
    list.append(count);
  };

  renderCards();

  return {
    el: root,
    dispose: () => {
      cleanups.splice(0).forEach((fn) => fn());
    },
  };
}
