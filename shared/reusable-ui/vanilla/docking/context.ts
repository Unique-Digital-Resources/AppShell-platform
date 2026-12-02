/**
 * Reusable UI (vanilla) — Docking View Context
 * =============================================
 *
 * The UI Integration Contract for the vanilla docking components. The
 * application's UI Manager implements `DockingViewContext`; the docking
 * components (docking-root, dock-node-view, drop-overlay, splitter,
 * dock-corner-bar) consume it and never reach into the application or the
 * domain engine directly.
 *
 * Rendering model
 * ---------------
 * - `onLayoutChange` fires after structural layout changes → the docking
 *   surface re-renders the whole tree.
 * - `onUiStateChange` fires for drag state, focus, selection and toast
 *   changes → components update classes/content imperatively WITHOUT a
 *   tree re-render (critical: re-rendering during an HTML5 drag cancels it).
 * - `onSettingsChange` fires when settings/theme values change → the
 *   surface re-applies CSS variables and re-renders.
 *
 * Architecture position: shared/reusable-ui/vanilla/docking (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2 (UI Manager
 * connects actions to visual surfaces), §14; docs/04 §12 (UI Interaction
 * Lifecycle), §18 (UI Integration Contract).
 */

import type {
  BarSide,
  CapabilityName,
  ContentType,
  DockId,
  DockLayout,
  DockNode,
  DragMode,
  DropZone,
} from "@shared/domain-foundation";
import type { SettingsReader } from "../contracts";

/** Live drag state (mode is switched live via modifier keys). */
export interface DragState {
  active: boolean;
  srcId: DockId | null;
  /** Source + subtree — overlays on these docks stay hidden. */
  exceptIds: Set<DockId>;
  mode: DragMode;
}

/** The six capability flags as presented by per-dock controls. */
export interface DockCaps {
  embeddable: boolean;
  tabbable: boolean;
  swappable: boolean;
  resizable: boolean;
  collapsible: boolean;
  renameable: boolean;
}

/** Transient feedback message. */
export interface ToastMessage {
  id: number;
  label: string;
  mode: DragMode | "insert";
}

/**
 * Factory mounting a live content component for a dock panel body (e.g. the
 * animation track editor or the 2D board). Returns a dispose function that
 * unmounts the component and releases its subscriptions, or null when the
 * factory declines (the panel falls back to the generic icon+label body).
 */
export type PanelContentFactory = (
  host: HTMLElement,
  panelId: DockId,
) => (() => void) | null;

/** Content-type → component mapping registered by the application
 *  composition ("app registers content types → component mapping"). */
export type PanelContentRegistry = Partial<Record<ContentType, PanelContentFactory>>;

/**
 * The docking view contract. Implemented by the application UI Manager.
 *
 * Action methods are routed through the application's command pipeline —
 * reusable UI never owns command business logic (spec §5.5: "Do not put
 * command business logic inside UI components").
 */
export interface DockingViewContext {
  // ---- read models ----
  /** Authoritative layout mirror (a clone; safe to read for rendering). */
  getLayout(): DockNode;
  getNextId(): number;
  getDrag(): DragState;
  getFocusedId(): DockId | null;
  getSelectedIds(): ReadonlySet<DockId>;
  getAutoCollapseIds(): ReadonlySet<DockId>;
  getToast(): ToastMessage | null;
  getSettings(): SettingsReader;

  // ---- subscriptions (each returns an unsubscribe function) ----
  onLayoutChange(cb: () => void): () => void;
  onUiStateChange(cb: () => void): () => void;
  onSettingsChange(cb: () => void): () => void;

  // ---- ui-state mutations (imperative, must NOT re-render the tree) ----
  setDrag(partial: Partial<DragState>): void;
  setFocused(id: DockId | null): void;

  // ---- application actions (routed through the command pipeline) ----
  dispatchDrop(sourceId: DockId, targetId: DockId, zone: DropZone, mode: DragMode): void;
  /** TOTAL-FREEDOM PARENTING: move `sourceId` INTO `parentId` (row/col child
   *  at `index`, or a new tab of a tabs group). The level-aware overlay's
   *  "Into" cells and the dock-tree editor execute through this. */
  adoptDock(sourceId: DockId, parentId: DockId, index?: number): void;
  /** Reorder a child within its parent (row/col/tabs) — the dock-tree
   *  editor's drag affordance. */
  moveChild(parentId: DockId, from: number, to: number): void;
  /** Flip a row⇄col container in place (parent-type editing). */
  flipContainer(containerId: DockId): void;
  /** FULL PARENTING-TYPE EDITING: convert a container/tabs group in place
   *  (row → col → tabs → row), keeping its slot and children. */
  convertContainer(containerId: DockId, to: "row" | "col" | "tabs"): void;
  /** Dissolve a container — its children splice into its place. */
  unwrapContainer(containerId: DockId): void;
  /** GROUP REPOSITION: create a NEW PARENT of the requested kind and move
   *  the selected docks (min 2) into it, at the first member's slot. The
   *  dev panel's contextual "reposition to row/col/tabs/embed" commands. */
  repositionDocks(request: {
    docks: DockId[];
    parent: "row" | "col" | "tabs" | "embed";
    order?: "forward" | "reverse";
    barSide?: BarSide;
    zone?: "top" | "bottom" | "left" | "right";
  }): void;
  /** Rename a PANEL dock (tab title / header label). */
  setDockLabel(dockId: DockId, label: string): void;
  addPanel(
    label: string,
    contentType: ContentType,
    capabilities?: Partial<Record<CapabilityName, boolean>>,
    minSizes?: { minW: number; minH: number },
  ): void;
  closeDock(id: DockId): void;
  toggleCollapse(id: DockId): void;
  setActiveTab(groupId: DockId, index: number): void;
  reorderTab(groupId: DockId, from: number, to: number): void;
  combineTabs(tabsId: DockId): void;
  setTabBarSide(groupId: DockId, barSide: BarSide): void;
  setCapability(id: DockId, cap: CapabilityName, value: boolean): void;
  /** Set per-dock minimum sizes (px). `0` = inherit the docking system's
   *  general minimum (the mount props / `ui.min_panel_*` settings). */
  setMinSize(id: DockId, minW: number, minH: number): void;
  toggleAutoCollapse(id: DockId): void;
  hoverExpand(id: DockId): void;
  hoverCollapse(id: DockId): void;
  toggleSelect(id: DockId): void;
  rangeSelect(id: DockId): void;
  clearSelection(): void;
  undo(): void;
  redo(): void;
  resetLayout(): void;
  showToast(label: string, mode: DragMode | "insert"): void;

  // ---- direct domain mutations (continuous gestures) ----
  /**
   * Apply a direct mutation to the authoritative layout (sizing drags,
   * float moves, embed-zone resizes). No validation runs — callers must
   * only mutate sizing/position fields. Follow with `syncFromEngine()`
   * when the gesture ends.
   */
  mutateLayout(mutator: (layout: DockLayout) => void): void;
  /** Request a layout re-render after direct mutations. */
  syncFromEngine(): void;

  // ---- panel content components ----
  /**
   * Mount a live content component for a panel's contentType into `host`
   * (the panel body). Returns a dispose function, or null when no component
   * is registered for the type (the panel renders the generic icon+label
   * body instead). The docking surface calls the disposers whenever the
   * tree is re-rendered or unmounted.
   */
  createPanelContent(contentType: ContentType, host: HTMLElement, panelId: DockId): (() => void) | null;

  // ---- serialization (tree import / export) ----
  /** Import a serialized layout (compact text or JSON). Returns an error
   *  message on failure, or null on success. Validates before adopting. */
  importLayout(text: string): string | null;
  /** Serialize the current layout to the compact text format. */
  exportLayout(): string;
}
