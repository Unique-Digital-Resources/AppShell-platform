/**
 * Command System — Shared docking commands
 * ==============================================
 * The BASE docking command set every application needs, extracted from the
 * graphics app's command module so BOTH hosted applications (graphics and
 * team) register the exact same handlers. Without these, the reusable
 * docking surface's own affordances are dead: the corner-bar ✕ and the
 * context menu's "Close" (docking.close), drag-to-reparent drops
 * (docking.insert / .tab / .embed), collapse toggles and the tab-group
 * operations all execute through this command pipeline (spec §5.5: no
 * command business logic inside UI components).
 *
 * Provides:
 *   - {@link createDockingCommandHandlers} — the base handlers bound to a
 *     { engine, domain, ui } bundle (+ an optional close-mediator hook the
 *     graphics app uses to close a picker's palette with its panel);
 *   - {@link BASE_DOCKING_COMMAND_SPECS} — the matching registration specs;
 *   - {@link makeAddDockPanelHandler} + {@link uniquePanelLabel} +
 *     {@link resolveNewPanelOp} — the add-dock factory both apps build
 *     their per-content-type "Add … Panel" commands from;
 *   - {@link registerCommandSpecs} — the common registration + default
 *     shortcut binding loop.
 *
 * Architecture position: application/command-system (shared application
 * commands; docs/02 §5.1, §8).
 * Spec: docs/02-formal-architecture-specification.md §8 (Command and Action
 * Architecture), §8.5 (Shortcut Architecture), §9.1 (Commands); docs/04 §5
 * (Command Execution Flow).
 */

import {
  commandDefinition,
  type AppEngine,
  type CommandHandler,
  type CommandInput,
  type CommandResult,
  type ShortcutRegistry,
} from "@shared/app-engine";
import {
  find,
  normalize,
  type BarSide,
  type CapabilityName,
  type ContentType,
  type DockId,
  type DockLayout,
  type DockNode,
  type DockingOperation,
  type DragMode,
  type DropZone,
  type InsertSource,
} from "@shared/domain-foundation";
import type { DockingDomainEngine } from "../domain-engine/docking-domain-engine";
import type { UIManager } from "../frontend/ui-manager"; // type-only: avoids a module cycle

// ---------- command input shapes ----------

export interface DropInput {
  sourceId: DockId;
  targetId: DockId;
  zone: DropZone;
}
export interface AddPanelInput {
  label: string;
  contentType: ContentType;
  /** Optional explicit insert target (focused-dock targeting, resolved by
   *  the UI Manager). When absent the handler falls back to the root container. */
  targetId?: DockId;
  /** Optional capability flags applied to the new panel. */
  capabilities?: Partial<Record<CapabilityName, boolean>>;
  /** Optional per-dock minimum width (px); 0/undefined = inherit the general
   *  minimum (the docking system's sizing props). */
  minW?: number;
  /** Optional per-dock minimum height (px); 0/undefined = inherit. */
  minH?: number;
}
export interface DockTargetInput {
  dockId: DockId;
}
export interface ActiveTabInput {
  groupId: DockId;
  index: number;
}
export interface ReorderTabInput {
  groupId: DockId;
  from: number;
  to: number;
}
export interface TabsIdInput {
  tabsId: DockId;
}
export interface BarSideInput {
  groupId: DockId;
  barSide: BarSide;
}
export interface AdoptInput {
  sourceId: DockId;
  parentId: DockId;
  index?: number;
}
export interface MoveChildInput {
  parentId: DockId;
  from: number;
  to: number;
}
export interface ContainerIdInput {
  containerId: DockId;
}
export interface ConvertContainerInput {
  containerId: DockId;
  to: "row" | "col" | "tabs";
}
export interface SetLabelInput {
  dockId: DockId;
  label: string;
}
export interface GroupRepositionInput {
  docks: DockId[];
  parent: "row" | "col" | "tabs" | "embed";
  order?: "forward" | "reverse";
  barSide?: BarSide;
  zone?: "top" | "bottom" | "left" | "right";
}

function asDrop(data: unknown): DropInput {
  return data as DropInput;
}
function asAddPanel(data: unknown): AddPanelInput {
  return data as AddPanelInput;
}
function asDockTarget(data: unknown): DockTargetInput {
  return data as DockTargetInput;
}
function asActiveTab(data: unknown): ActiveTabInput {
  return data as ActiveTabInput;
}
function asReorderTab(data: unknown): ReorderTabInput {
  return data as ReorderTabInput;
}
function asTabsId(data: unknown): TabsIdInput {
  return data as TabsIdInput;
}
function asBarSide(data: unknown): BarSideInput {
  return data as BarSideInput;
}
function asAdopt(data: unknown): AdoptInput {
  return data as AdoptInput;
}
function asMoveChild(data: unknown): MoveChildInput {
  return data as MoveChildInput;
}
function asContainerId(data: unknown): ContainerIdInput {
  return data as ContainerIdInput;
}
function asConvertContainer(data: unknown): ConvertContainerInput {
  return data as ConvertContainerInput;
}
function asSetLabel(data: unknown): SetLabelInput {
  return data as SetLabelInput;
}
function asGroupReposition(data: unknown): GroupRepositionInput {
  return data as GroupRepositionInput;
}

/** The dock node by id from the authoritative layout (null when missing). */
function findNode(domain: DockingDomainEngine, id: DockId): DockNode | null {
  return find(domain.dockingLayout.root, id)?.node ?? null;
}

// ---------- panel placement (shared by every add-dock command) ----------

/** Panel-label uniquifier: "Board", "Board 2", "Board 3", … — counts the
 *  labels already present in the layout so added docks never collide. */
export function uniquePanelLabel(root: DockNode, base: string): string {
  const labels = new Set<string>();
  const walk = (node: DockNode): void => {
    if (node.type === "panel") labels.add(node.label);
    if (node.type === "row" || node.type === "col" || node.type === "tabs") {
      for (const child of node.children) walk(child);
    } else if (node.type === "embed") {
      if (node.centerNode) walk(node.centerNode);
      for (const zone of Object.values(node.zones)) if (zone) walk(zone);
      for (const float of node.floats) walk(float.node);
    }
  };
  walk(root);
  if (!labels.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} ${n}`;
    if (!labels.has(candidate)) return candidate;
  }
}

/** Resolve where a NEW panel goes: the EXPLICIT target (the context menu's
 *  right-clicked dock) → the FOCUSED dock → the root container's last
 *  child. A target that IS the root can't be split by Insert — a lone
 *  panel/embed/tabs root gets the new panel as a tab (wrapping into a tabs
 *  group); a row/col root falls through to its last child. Returns null
 *  only when the layout has no usable anchor at all. */
export function resolveNewPanelOp(
  domain: DockingDomainEngine,
  ui: Pick<UIManager, "getFocusedId">,
  targetId: DockId | null | undefined,
  source: InsertSource,
): DockingOperation | null {
  const layout = domain.dockingLayout;
  const tryTarget = (id: DockId): DockingOperation | null => {
    const found = find(layout.root, id);
    if (!found) return null; // stale id — try the next anchor
    if (found.parent == null) {
      // the target IS the root — only container roots fall through below
      if (found.node.type === "row" || found.node.type === "col") return null;
      return { type: "Tab", source, target: id, zone: "center" };
    }
    return { type: "Insert", source, target: id, zone: "right" };
  };
  if (targetId != null) {
    const op = tryTarget(targetId);
    if (op) return op;
  }
  const fid = ui.getFocusedId();
  if (fid != null) {
    const op = tryTarget(fid);
    if (op) return op;
  }
  const root = layout.root;
  if (root.type === "row" || root.type === "col") {
    const last = root.children[root.children.length - 1];
    return last ? { type: "Insert", source, target: last.id, zone: "right" } : null;
  }
  return { type: "Tab", source, target: root.id, zone: "center" };
}

/** Add-dock command factory: inserts a NEW panel of a live content type
 *  beside the resolved target dock. The label auto-uniquifies ("Kanban",
 *  "Kanban 2", …) so multiple instances stay distinguishable. */
export function makeAddDockPanelHandler(
  domain: DockingDomainEngine,
  ui: Pick<UIManager, "getFocusedId">,
  spec: {
    label: string;
    contentType: ContentType;
    minW?: number;
    minH?: number;
  },
): CommandHandler {
  return {
    execute(input: CommandInput): CommandResult {
      const data = (input.data ?? {}) as { targetId?: DockId };
      const layout = domain.dockingLayout;
      const label = uniquePanelLabel(layout.root, spec.label);
      const source: InsertSource = {
        kind: "new-panel",
        label,
        contentType: spec.contentType,
        minW: spec.minW,
        minH: spec.minH,
      };
      const op = resolveNewPanelOp(domain, ui, data.targetId, source);
      if (!op) return { success: false, error: "no insert target" };
      const r = domain.executeDocking(op);
      if (!r.ok) return { success: false, error: JSON.stringify(r.error) };
      domain.eventBus.publish({
        type: "app.toast",
        payload: { label: `added ${label}`, mode: "insert" },
      });
      return { success: true, output: r.outcome };
    },
  };
}

// ---------- the DEV PANEL (floating dock-tree editor) ----------

/**
 * Remove any legacy "dock-tree" panels from a parsed layout — the dev panel
 * is a FLOATING window hosted by the docking surface, never a dock in the
 * tree it edits. Runs at boot on the restored layout (both apps); the
 * foundation's normalization repairs any structural holes the removal
 * leaves (single-child rows collapse, empty groups vanish).
 */
export function stripDockTreePanels(layout: DockLayout): void {
  const strip = (node: DockNode): DockNode | null => {
    switch (node.type) {
      case "panel":
        // ("dock-tree" left the ContentType union — the persisted form may
        // still carry it, so compare through the raw string)
        return String(node.contentType) === "dock-tree" ? null : node;
      case "row":
      case "col":
      case "tabs":
        node.children = node.children.map(strip).filter((c): c is DockNode => c !== null);
        return node;
      case "embed": {
        if (node.centerNode) node.centerNode = strip(node.centerNode);
        for (const edge of ["top", "bottom", "left", "right"] as const) {
          const z = node.zones[edge];
          if (z) node.zones[edge] = strip(z);
        }
        node.floats = node.floats.filter((f) => strip(f.node) !== null);
        return node;
      }
    }
  };
  const next = strip(layout.root);
  if (next !== null) layout.root = next;
  normalize(layout);
}

/**
 * One-time layout migration for the COMBINED color-fills dock: documents
 * saved before the standalone color-ramp / color-ranges docks were retired
 * carry panels this app can no longer mount — every one of them becomes a
 * "Color Fills" panel (the combined dock owns both components). Idempotent
 * (already-migrated layouts pass through unchanged) and in-place like
 * {@link stripDockTreePanels}.
 */
export function migrateDockLayoutForFills(layout: DockLayout): void {
  const convert = (node: DockNode): DockNode => {
    switch (node.type) {
      case "panel": {
        // ("color-ramp" / "color-ranges" left the app's mount registry — the
        // union + persisted form may still carry them, so compare raw strings)
        const raw = String(node.contentType);
        if (raw === "color-ramp" || raw === "color-ranges") {
          node.contentType = "color-fills";
          node.label = node.label.replace(/Color (Ramp|Ranges)/, "Color Fills");
          node.minW = Math.max(node.minW ?? 0, 260);
          node.minH = Math.max(node.minH ?? 0, 220);
        }
        return node;
      }
      case "row":
      case "col":
      case "tabs":
        node.children = node.children.map(convert);
        return node;
      case "embed": {
        if (node.centerNode) node.centerNode = convert(node.centerNode);
        for (const edge of ["top", "bottom", "left", "right"] as const) {
          const z = node.zones[edge];
          if (z) node.zones[edge] = convert(z);
        }
        node.floats = node.floats.map((f) => {
          f.node = convert(f.node);
          return f;
        });
        return node;
      }
    }
  };
  layout.root = convert(layout.root);
}

/** Find the first dock of a content type (panels + embed hosts). */
export function findDockOfType(
  root: DockNode,
  contentType: ContentType,
): { dockId: DockId; node: DockNode } | null {
  const walk = (node: DockNode): { dockId: DockId; node: DockNode } | null => {
    if (node.type === "panel" || node.type === "embed") {
      return node.contentType === contentType ? { dockId: node.id, node } : null;
    }
    if (node.type === "row" || node.type === "col" || node.type === "tabs") {
      for (const child of node.children) {
        const found = walk(child);
        if (found) return found;
      }
    }
    return null;
  };
  return walk(root);
}

/** Minimal settings surface the dev-tree toggle needs. */
export interface DevTreeSettings {
  get(key: string, fallback: string): string;
  set(key: string, value: string): void;
}

/**
 * The `app.toggle-dev-panel` handler. The dev panel is a FLOATING window
 * hosted by the docking surface (OUTSIDE the docking tree — it edits the
 * tree, it must never be part of it): on/off simply flips the
 * `ui.show_dev_panel` setting; the docking root's dev-panel reconciler
 * applies the visibility (settings panel row and the ✕ button ride the
 * same setting).
 */
export function makeDevTreeToggleHandler(
  domain: DockingDomainEngine,
  ui: Pick<UIManager, "getFocusedId">,
  settings: DevTreeSettings,
): CommandHandler {
  return {
    execute(): CommandResult {
      const show = settings.get("ui.show_dev_panel", "true") !== "true";
      settings.set("ui.show_dev_panel", show ? "true" : "false");
      domain.eventBus.publish({ type: "app.settings.changed" });
      return { success: true };
    },
  };
}

// ---------- base docking command handlers ----------

/** Everything the base docking command handlers need (bound as closures). */
export interface DockingCommandDeps {
  engine: AppEngine;
  domain: DockingDomainEngine;
  /** The application UI Manager (focused-dock targeting for add-panel). */
  ui: Pick<UIManager, "getFocusedId">;
  /** Optional close MEDIATION hook: invoked before the plain close runs.
   *  Return a CommandResult when the hook handled the close entirely (e.g.
   *  the graphics app closes a picker's palette in the same transaction),
   *  or null to fall through to the plain dock close. */
  mediateClose?: (dockId: DockId) => CommandResult | null;
}

/**
 * Build the BASE docking command set (structural layout operations) bound
 * to an engine/domain/ui bundle. These are the commands the reusable
 * docking surface itself executes — every application must register them.
 */
export function createDockingCommandHandlers(deps: DockingCommandDeps): Record<string, CommandHandler> {
  const { domain } = deps;

  const drop = (mode: "Insert" | "Tab" | "Embed"): CommandHandler => ({
    execute(input: CommandInput): CommandResult {
      const { sourceId, targetId, zone } = asDrop(input.data);
      const op: DockingOperation = {
        type: mode,
        source: { kind: "existing", id: sourceId },
        target: targetId,
        zone,
      };
      const r = domain.executeDocking(op);
      if (!r.ok) return { success: false, error: JSON.stringify(r.error) };
      domain.eventBus.publish({
        type: "app.toast",
        payload: { label: r.outcome.label, mode: mode.toLowerCase() as DragMode },
      });
      return { success: true, output: r.outcome };
    },
  });

  return {
    // ---- docking structural commands ----
    "docking.insert": drop("Insert"),
    "docking.tab": drop("Tab"),
    "docking.embed": drop("Embed"),
    "docking.close": {
      execute(input: CommandInput): CommandResult {
        const { dockId } = asDockTarget(input.data);
        // app-provided mediation first (e.g. the graphics app removes a
        // closed picker's palette in the SAME transaction)
        const mediated = deps.mediateClose?.(dockId) ?? null;
        if (mediated) return mediated;
        const r = domain.executeDocking({ type: "Close", dock: dockId });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    "docking.collapse": {
      execute(input: CommandInput): CommandResult {
        const { dockId } = asDockTarget(input.data);
        const r = domain.executeDocking({ type: "SetCollapsed", dock: dockId, collapsed: true });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    "docking.expand": {
      execute(input: CommandInput): CommandResult {
        const { dockId } = asDockTarget(input.data);
        const r = domain.executeDocking({ type: "SetCollapsed", dock: dockId, collapsed: false });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    "docking.toggle-collapse": {
      execute(input: CommandInput): CommandResult {
        const { dockId } = asDockTarget(input.data);
        const node = findNode(domain, dockId);
        if (!node) return { success: false, error: "not found" };
        const r = domain.executeDocking({ type: "SetCollapsed", dock: dockId, collapsed: !node.collapsed });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    "docking.set-active-tab": {
      execute(input: CommandInput): CommandResult {
        const { groupId, index } = asActiveTab(input.data);
        const r = domain.executeDocking({ type: "SetActiveTab", group: groupId, index });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    "docking.reorder-tab": {
      execute(input: CommandInput): CommandResult {
        const { groupId, from, to } = asReorderTab(input.data);
        const r = domain.executeDocking({ type: "ReorderTab", group: groupId, from, to });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    "docking.combine-tabs": {
      execute(input: CommandInput): CommandResult {
        const { tabsId } = asTabsId(input.data);
        const r = domain.executeDocking({ type: "CombineTabs", tabsId });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    "docking.set-bar-side": {
      execute(input: CommandInput): CommandResult {
        const { groupId, barSide } = asBarSide(input.data);
        const r = domain.executeDocking({ type: "SetTabBarSide", group: groupId, barSide });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    // ---- total-freedom reparenting + dock-tree editing ----
    "docking.adopt": {
      execute(input: CommandInput): CommandResult {
        const { sourceId, parentId, index } = asAdopt(input.data);
        const op: DockingOperation = {
          type: "Adopt",
          source: { kind: "existing", id: sourceId },
          parent: parentId,
          index,
        };
        const r = domain.executeDocking(op);
        if (!r.ok) return { success: false, error: JSON.stringify(r.error) };
        domain.eventBus.publish({
          type: "app.toast",
          payload: { label: r.outcome.label, mode: "insert" },
        });
        return { success: true, output: r.outcome };
      },
    },
    "docking.move-child": {
      execute(input: CommandInput): CommandResult {
        const { parentId, from, to } = asMoveChild(input.data);
        const r = domain.executeDocking({ type: "MoveChild", parent: parentId, from, to });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    "docking.flip-container": {
      execute(input: CommandInput): CommandResult {
        const { containerId } = asContainerId(input.data);
        const r = domain.executeDocking({ type: "FlipContainer", container: containerId });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    "docking.convert-container": {
      execute(input: CommandInput): CommandResult {
        const { containerId, to } = asConvertContainer(input.data);
        if (to !== "row" && to !== "col" && to !== "tabs") {
          return { success: false, error: "invalid target kind" };
        }
        const r = domain.executeDocking({ type: "ConvertContainer", container: containerId, to });
        if (!r.ok) return { success: false, error: JSON.stringify(r.error) };
        domain.eventBus.publish({
          type: "app.toast",
          payload: { label: `parenting → ${to}`, mode: "insert" },
        });
        return { success: true, output: r.outcome };
      },
    },
    "docking.unwrap-container": {
      execute(input: CommandInput): CommandResult {
        const { containerId } = asContainerId(input.data);
        const r = domain.executeDocking({ type: "UnwrapContainer", container: containerId });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    "docking.set-label": {
      execute(input: CommandInput): CommandResult {
        const { dockId, label } = asSetLabel(input.data);
        const r = domain.executeDocking({ type: "SetLabel", dock: dockId, label });
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
    "docking.group-reposition": {
      execute(input: CommandInput): CommandResult {
        const { docks, parent, order, barSide, zone } = asGroupReposition(input.data);
        if (!Array.isArray(docks) || docks.length < 2) {
          return { success: false, error: "at least 2 docks required" };
        }
        if (parent !== "row" && parent !== "col" && parent !== "tabs" && parent !== "embed") {
          return { success: false, error: "invalid parent kind" };
        }
        const r = domain.executeDocking({
          type: "GroupReposition",
          docks,
          parent,
          order: order === "reverse" ? "reverse" : "forward",
          barSide,
          zone,
        });
        if (!r.ok) return { success: false, error: JSON.stringify(r.error) };
        domain.eventBus.publish({
          type: "app.toast",
          payload: { label: `grouped ${docks.length} → ${parent}`, mode: "insert" },
        });
        return { success: true, output: r.outcome };
      },
    },
    "docking.add-panel": {
      execute(input: CommandInput): CommandResult {
        const { label, contentType, capabilities, targetId, minW, minH } = asAddPanel(input.data);
        // An explicit target (the UI Manager's focused-dock targeting) wins;
        // otherwise the resolver falls back to the focused dock, then the
        // root's last child (a lone non-container root wraps into tabs).
        const source: InsertSource = { kind: "new-panel", label, contentType, capabilities, minW, minH };
        const op = resolveNewPanelOp(domain, deps.ui, targetId, source);
        if (!op) return { success: false, error: "no insert target" };
        const r = domain.executeDocking(op);
        return r.ok ? { success: true } : { success: false, error: JSON.stringify(r.error) };
      },
    },
  };
}

// ---------- registration ----------

/** One command registration spec (shared shape for both apps' spec tables). */
export interface CommandSpec {
  id: string;
  name: string;
  description: string;
  category: string;
  defaultShortcut?: string;
  icon?: string;
  /** Content context the command requires (contextual commands — hidden
   *  from the palette unless a dock of that type is focused). */
  context?: string;
  /** Optional SUB-CATEGORY for hierarchical menu surfaces: contextual
   *  commands sharing a menuGroup render as a NESTED submenu inside the
   *  context flyout (e.g. the 3D context's "Add Object" / "Views" /
   *  "Gizmo" groups). Stored on the definition metadata. */
  menuGroup?: string;
  /** Data-driven route (argument carried in the command input) — hidden
   *  from the palette and the context menu. */
  hidden?: boolean;
}

/**
 * The BASE docking command specs — the registration metadata matching
 * {@link createDockingCommandHandlers}. Apps concatenate these with their
 * own spec tables.
 */
export const BASE_DOCKING_COMMAND_SPECS: CommandSpec[] = [
  { id: "docking.insert", name: "Insert Panel", description: "Dock source beside target (split)", category: "Docking", icon: "split" },
  { id: "docking.tab", name: "Tab Join", description: "Join source into target's tab group", category: "Docking", icon: "layers" },
  { id: "docking.embed", name: "Embed", description: "Embed source into host's zone or float", category: "Docking", icon: "square-stack" },
  { id: "docking.close", name: "Close Dock", description: "Close the focused dock", category: "Docking", defaultShortcut: "Ctrl+W", icon: "x" },
  { id: "docking.collapse", name: "Collapse Dock", description: "Collapse the focused dock", category: "Docking", icon: "minimize-2" },
  { id: "docking.expand", name: "Expand Dock", description: "Expand the focused dock", category: "Docking", icon: "maximize-2" },
  { id: "docking.toggle-collapse", name: "Toggle Collapse", description: "Toggle collapse on the focused dock", category: "Docking", icon: "chevrons-up-down" },
  { id: "docking.set-active-tab", name: "Set Active Tab", description: "Switch the active tab in a group", category: "Docking" },
  { id: "docking.add-panel", name: "Add Panel", description: "Add a new panel to the layout", category: "Docking", defaultShortcut: "Ctrl+N", icon: "plus" },
  { id: "docking.reorder-tab", name: "Reorder Tab", description: "Move a tab within its group", category: "Docking" },
  { id: "docking.combine-tabs", name: "Combine Tabs", description: "Merge a nested tab group into its parent", category: "Docking" },
  { id: "docking.set-bar-side", name: "Set Tab Bar Side", description: "Change a tab group's bar orientation", category: "Docking" },
  { id: "docking.adopt", name: "Adopt Into Container", description: "Move a dock into a container as a child (total-freedom parenting)", category: "Docking", hidden: true },
  { id: "docking.move-child", name: "Move Child", description: "Reorder a child within its parent container", category: "Docking", hidden: true },
  { id: "docking.flip-container", name: "Flip Container", description: "Switch a row container to col or vice versa", category: "Docking", hidden: true },
  { id: "docking.convert-container", name: "Convert Container", description: "Change a container's parenting type (row / col / tabs) in place", category: "Docking", hidden: true },
  { id: "docking.unwrap-container", name: "Unwrap Container", description: "Dissolve a container, splicing its children into its place", category: "Docking", hidden: true },
  { id: "docking.set-label", name: "Rename Panel", description: "Rename a panel dock", category: "Docking", hidden: true },
  { id: "docking.group-reposition", name: "Group Reposition", description: "Create a new row/col/tabs/embed parent and move the selected docks (2+) into it", category: "Docking", hidden: true },
];

/**
 * Register a spec table's commands (definition + handler + default
 * shortcuts) on the engine — the common loop both applications' registration
 * functions run. Handlers may be missing for spec entries registered
 * elsewhere (skipped defensively).
 */
export function registerCommandSpecs(
  engine: AppEngine,
  shortcuts: ShortcutRegistry,
  specs: readonly CommandSpec[],
  handlers: Record<string, CommandHandler>,
): void {
  for (const spec of specs) {
    const handler = handlers[spec.id];
    if (!handler) continue;
    const def = commandDefinition(spec.id, spec.name, spec.description)
      .withCategory(spec.category)
      .withIcon(spec.icon ?? "circle")
      .build();
    if (spec.defaultShortcut) def.defaultShortcut = spec.defaultShortcut;
    if (spec.context) def.context = spec.context;
    if (spec.menuGroup) def.metadata = { ...def.metadata, menuGroup: spec.menuGroup };
    if (spec.hidden) def.metadata = { ...def.metadata, hidden: "true" };
    if (engine.commandRegistry.has(spec.id)) {
      engine.commandRegistry.replaceHandler(spec.id, handler);
    } else {
      engine.commandRegistry.register(def, handler);
    }
  }
  // bind default shortcuts
  for (const spec of specs) {
    if (spec.defaultShortcut) {
      shortcuts.unbind(spec.defaultShortcut);
      shortcuts.bind(spec.defaultShortcut, spec.id);
    }
  }
}
