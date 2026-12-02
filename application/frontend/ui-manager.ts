/**
 * Application Frontend — UI Manager
 * ===================================
 * Coordinates and composes the graphical experience of the docking
 * application (docs/02 §5.2, §14.1). This class is the integration point
 * between the application's engines and the reusable UI packages: it
 * IMPLEMENTS `DockingViewContext` (shared/reusable-ui/vanilla/docking) and
 * `ShellContext` (shared/reusable-ui/vanilla/shell) — the UI Integration
 * Contract. Reusable components consume these contracts and never reach into
 * the domain engine directly.
 *
 * State model
 * -----------
 * - The DockingDomainEngine owns the AUTHORITATIVE layout; this manager keeps
 *   an immutable mirror (clone + bumping `rev` counter) refreshed on every
 *   `docking.changed` signal.
 * - Drag state, focus, multi-selection, auto-collapse, toast and shell
 *   open/close flags are UI-owned state, never persisted to the domain.
 * - Action methods route through the command pipeline wherever a registered
 *   command exists (spec §5.5: no command business logic inside UI
 *   components; docs/02 §8). High-frequency hover operations execute
 *   `SetCollapsed` on the domain directly.
 *
 * Notification model (docs/04 §12 UI Interaction Lifecycle)
 * ---------------------------------------------------------
 * - `onLayoutChange`   — structural layout changes → full tree re-render.
 * - `onUiStateChange`  — drag/focus/selection/toast changes → imperative
 *   class updates only (re-rendering during an HTML5 drag cancels it).
 * - `onSettingsChange` — settings/theme changes → re-apply CSS variables.
 * - `onStateChange`    — any shell-rendered state (commands, engine info,
 *   theme, settings, palette/settings open state).
 *
 * Framework-free: no React, no Zustand, no "use client". The only DOM access
 * is the guarded `location` in `navigateToWebsite` and the theme service
 * (`applyThemeToDocument`, itself DOM-guarded).
 *
 * Architecture position: application/frontend (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.2 (UI Manager),
 * §8.2, §9 (Communication Contracts), §14, §18 (UI Integration Contract);
 * docs/04 §12.
 *
 * Ported from the reference implementation `src/lib/app/store.ts` (Zustand
 * store → framework-free manager; actions/state kept 1:1, `peekedId` dropped
 * because it has no contract surface) and `executeCommand` from the same
 * file (executionId "exec-ui").
 */

import type {
  AppEngine,
  CommandResult,
  KeyChord,
  ShortcutRegistry,
} from "@shared/app-engine";
import { chordToString } from "@shared/app-engine";
import type { LogService, NotificationService, PluginRegistry } from "@shared/app-engine";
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
import {
  cloneNode,
  dockingErrorToString,
  find,
  parseDockTree,
  treeToCompactString,
} from "@shared/domain-foundation";
import type {
  CommandInfo,
  EngineInfo,
  NotificationFeed,
  PluginSettingView,
  PluginView,
  SettingDefinition,
  SettingsReader,
  SettingsWriter,
  ShellLogRecord,
  ShellNotification,
  ThemeInfo,
  ThemeMode,
  ThemeTokenInfo,
  UiComponentInfo,
} from "@shared/reusable-ui/vanilla/contracts";
import type {
  DockingViewContext,
  DragState,
  PanelContentRegistry,
  ToastMessage,
} from "@shared/reusable-ui/vanilla/docking/context";
import { applyThemeToDocument, THEME_TOKENS, type ThemeColors, type ThemeOverrideSet, type ThemeRegistry } from "@shared/reusable-ui/vanilla/docking/themes";
import type { ShellContext, LayoutAddition, AppSwitcherInfo, ContextualRelationsSection } from "@shared/reusable-ui/vanilla/shell/context";
import type { Settings } from "../command-system/settings-schema";
import { asSettingsReader } from "../command-system/settings-schema";
import { persistShortcutBindings } from "../command-system/shortcut-persistence";
import type { DockingDomainEngine } from "../domain-engine/docking-domain-engine";
import { defaultDockLayout } from "../domain-engine/graphics-document";

/** Toast lifetime (ms) — matches the reference store. */
const TOAST_TIMEOUT_MS = 2000;

export class UIManager implements DockingViewContext, ShellContext {
  // ---- engine + registries (provided by the composition root) ----
  private readonly engine: AppEngine;
  private readonly domain: DockingDomainEngine;
  private readonly themeRegistry: ThemeRegistry;
  private readonly settingsService: Settings;
  private readonly shortcuts: ShortcutRegistry;
  /** Optional live-content factories (composition root registration). */
  private readonly panelContent: PanelContentRegistry | undefined;
  /** App-provided selection command section (cross-environment property
   *  commands for the current object selection); absent when the app did
   *  not register a provider. */
  private readonly selectionSectionProvider: (() => { header: string; commandIds: string[] } | null) | undefined;
  /** App-provided cross-dock relations section (the selected item as a
   *  processing item in the app's other docks). */
  private readonly relationsSectionProvider: ((dockId: DockId | null) => ContextualRelationsSection | null) | undefined;
  /** App-provided "add dock" entries for the context menu's Layout submenu. */
  private readonly layoutAdditionsProvider: ((dockId: DockId | null) => LayoutAddition[]) | undefined;
  /** Optional multi-application switcher (the shell's Application menu). */
  private readonly appSwitcherInfo: AppSwitcherInfo | null | undefined;
  /** App-provided reusable UI component registry (the settings panel's UI
   *  Components tab); absent when the app did not register a provider. */
  private readonly uiComponentsProvider: (() => UiComponentInfo[]) | undefined;
  /** App-provided default docking layout (Reset Layout); falls back to the
   *  graphics app's default when absent. */
  private readonly defaultLayoutProvider: (() => DockLayout) | undefined;
  /** The app engine's notification service (the status-bar bell's feed);
   *  absent when the composition created none. */
  private readonly notificationService: NotificationService | undefined;
  /** The app engine's log service (the notification center's log view). */
  private readonly logService: LogService | undefined;
  /** The app engine's plugin registry (the settings panel's Plugins tab). */
  private readonly pluginRegistry: PluginRegistry | undefined;
  /** The registry/plugin subscription (unsubscribed in dispose()). */
  private observabilityUnsubscribers: Array<() => void> = [];
  /** FOCUSED-APP command filter: a predicate over the listed commands — when
   *  set, only the commands it accepts appear on the user-facing command
   *  surfaces (the context menu's command rows, the command palette, the
   *  shortcut display). Handlers still run when invoked directly — only the
   *  LISTINGS filter (the focused vector studio scopes down to its four
   *  docks' commands). */
  private readonly commandFilter: ((info: { id: string; category: string; context?: string }) => boolean) | undefined;

  // ---- mirrored layout state (source of truth: DockingDomainEngine) ----
  private rev = 0;
  private layout: DockNode;
  private nextId: number;

  // ---- ui-owned state ----
  private drag: DragState;
  private focusedId: DockId | null = null;
  /** Dock ids with auto-collapse enabled (expand on hover, collapse on leave). */
  private autoCollapseIds: Set<DockId> = new Set();
  /** Multi-selected dock ids (Ctrl+Click / Shift+Click on corner buttons). */
  private selectedIds: Set<DockId> = new Set();
  /** Anchor for Shift+Click range selection (same-parent siblings). */
  private selectionAnchor: DockId | null = null;
  private toast: ToastMessage | null = null;
  private toastSeq = 0;
  private paletteOpen = false;
  private settingsOpen = false;
  /** Per-theme token customizations (per appearance mode), persisted as JSON
   *  under `ui.theme_overrides` ({ themeId → { dark: {token→value},
   *  light: {token→value} } }) so switching themes back and forth keeps each
   *  theme's edits and dark/light edits stay separated. */
  private themeOverridesByTheme: Record<string, ThemeOverrideSet> = {};

  // ---- listener sets (each unsubscribes itself via the returned fn) ----
  private readonly layoutListeners = new Set<() => void>();
  private readonly uiStateListeners = new Set<() => void>();
  private readonly settingsListeners = new Set<() => void>();
  private readonly stateListeners = new Set<() => void>();

  // ---- cached contract adapters ----
  private readonly settingsReader: SettingsReader;
  private readonly writer: SettingsWriter;

  // ---- subscription ids (unsubscribed in dispose()) ----
  private readonly signalSubIds: number[] = [];
  private readonly eventSubIds: number[] = [];

  constructor(deps: {
    engine: AppEngine;
    domain: DockingDomainEngine;
    settings: Settings;
    themes: ThemeRegistry;
    shortcuts: ShortcutRegistry;
    /** Content-type → component factories registered by the composition
     *  root (live panel content, e.g. track editor + board). */
    panelContent?: PanelContentRegistry;
    /** App-provided contextual command section for the CURRENT object
     *  selection (cross-environment property commands — board items,
     *  layers, …). Rendered by the context menu; null hides the section. */
    selectionSection?: () => { header: string; commandIds: string[] } | null;
    /** App-provided CROSS-DOCK RELATIONS section for the context menu —
     *  commands that process/reveal the currently selected item through
     *  the app's OTHER docks (the universal third main category). */
    relationsSection?: (dockId: DockId | null) => ContextualRelationsSection | null;
    /** App-provided "add dock" entries for the context menu's Layout
     *  submenu — one per dockable live panel content type (board, track
     *  editor, layers, node graph, color picker, …). Receives the
     *  right-clicked dock id (null when none) so entries can target the
     *  insert beside it. */
    layoutAdditions?: (dockId: DockId | null) => LayoutAddition[];
    /** The multi-application switcher (renders the shell's "Application"
     *  menu; omitted in single-app deployments). */
    appSwitcher?: AppSwitcherInfo;
    /** The app's registered reusable UI components (the settings panel's
     *  UI Components tab: list + preview + per-component options). */
    uiComponents?: () => UiComponentInfo[];
    /** This app's default docking layout (Reset Layout). Falls back to the
     *  graphics app's default when omitted. */
    defaultLayout?: () => DockLayout;
    /** The app engine's notification service (the status-bar bell +
     *  notification center). Omitted in headless/test compositions. */
    notifications?: NotificationService;
    /** The app engine's log service (the notification center's log view). */
    logs?: LogService;
    /** The app engine's plugin registry (the settings panel's Plugins tab
     *  — collapsible boxes with the plugins' own settings). */
    pluginRegistry?: PluginRegistry;
    /** FOCUSED-APP command filter — a predicate over the listed commands.
     *  When set, every user-facing command listing (context menu, palette,
     *  shortcut display) filters through it: a focused application lists
     *  only its own docks' related commands. */
    commandFilter?: (info: { id: string; category: string; context?: string }) => boolean;
  }) {
    this.engine = deps.engine;
    this.domain = deps.domain;
    this.themeRegistry = deps.themes;
    this.settingsService = deps.settings;
    this.shortcuts = deps.shortcuts;
    this.panelContent = deps.panelContent;
    this.selectionSectionProvider = deps.selectionSection;
    this.relationsSectionProvider = deps.relationsSection;
    this.layoutAdditionsProvider = deps.layoutAdditions;
    this.appSwitcherInfo = deps.appSwitcher;
    this.uiComponentsProvider = deps.uiComponents;
    this.defaultLayoutProvider = deps.defaultLayout;
    this.notificationService = deps.notifications;
    this.logService = deps.logs;
    this.pluginRegistry = deps.pluginRegistry;
    this.commandFilter = deps.commandFilter;

    // the observability surfaces (bell badge + plugin boxes) re-render through
    // the shell's state subscriptions
    if (this.notificationService) {
      this.observabilityUnsubscribers.push(
        this.notificationService.subscribe(() => this.notifyState()),
      );
    }
    if (this.logService) {
      this.observabilityUnsubscribers.push(this.logService.subscribe(() => this.notifyState()));
    }
    if (this.pluginRegistry) {
      this.observabilityUnsubscribers.push(
        this.pluginRegistry.subscribe(() => this.notifyState()),
      );
    }

    // initial mirror of the authoritative layout
    this.layout = cloneNode(this.domain.dockingLayout.root);
    this.nextId = this.domain.dockingLayout.nextId;
    this.drag = { active: false, srcId: null, exceptIds: new Set(), mode: "insert" };

    this.settingsReader = asSettingsReader(this.settingsService);
    this.writer = {
      set: (key, value) => {
        this.settingsService.set(key, value);
        // publish so theme CSS variables reapply and settings/state listeners
        // notify (handled by the app.settings.changed subscription below)
        this.engine.eventBus.publish({ type: "app.settings.changed" });
      },
      reset: () => {
        this.settingsService.reset();
        this.themeOverridesByTheme = {};
        this.themeRegistry.resetOverrides();
        this.engine.eventBus.publish({ type: "app.settings.changed" });
      },
    };

    // restore persisted per-theme customizations for the ACTIVE theme (the
    // composition already selected the theme from `ui.theme_id`)
    this.loadPersistedThemeOverrides();

    this.wireSubscriptions();
  }

  // ---- event / signal wiring ----

  private wireSubscriptions(): void {
    // Re-mirror the authoritative layout on every docking change (structural
    // ops, undo/redo, restore). Clears the multi-selection — ids may be stale.
    this.signalSubIds.push(
      this.domain.signalBus.subscribe("docking.changed", () => {
        this.mirrorFromDomain(true);
        this.notifyLayout();
        this.notifyUiState();
        this.notifyState();
      }),
    );

    this.eventSubIds.push(
      this.engine.eventBus.subscribe("app.toast", (e) => {
        const p = e.payload as { label: string; mode: DragMode | "insert" };
        this.showToast(p.label, p.mode);
      }),
      this.engine.eventBus.subscribe("app.command-palette.open", () => this.setPaletteOpen(true)),
      this.engine.eventBus.subscribe("app.settings.open", () => this.setSettingsOpen(true)),
      this.engine.eventBus.subscribe("app.settings.changed", () => {
        applyThemeToDocument(this.themeRegistry, this.settingsReader);
        this.notifySettings();
        this.notifyState();
      }),
      this.engine.eventBus.subscribe("app.reset-layout", () => this.resetLayout()),
    );
  }

  /** Unsubscribe from the engine/domain buses and drop all listeners. */
  dispose(): void {
    for (const unsubscriber of this.observabilityUnsubscribers) unsubscriber();
    this.observabilityUnsubscribers = [];
    for (const id of this.eventSubIds) this.engine.eventBus.unsubscribe(id);
    for (const id of this.signalSubIds) this.domain.signalBus.unsubscribe(id);
    this.eventSubIds.length = 0;
    this.signalSubIds.length = 0;
    this.layoutListeners.clear();
    this.uiStateListeners.clear();
    this.settingsListeners.clear();
    this.stateListeners.clear();
  }

  // =====================================================================
  // DockingViewContext — read models
  // =====================================================================

  getLayout(): DockNode {
    return this.layout;
  }
  getNextId(): number {
    return this.nextId;
  }
  getDrag(): DragState {
    return this.drag;
  }
  getFocusedId(): DockId | null {
    return this.focusedId;
  }
  getSelectedIds(): ReadonlySet<DockId> {
    return this.selectedIds;
  }
  getAutoCollapseIds(): ReadonlySet<DockId> {
    return this.autoCollapseIds;
  }
  getToast(): ToastMessage | null {
    return this.toast;
  }
  getSettings(): SettingsReader {
    return this.settingsReader;
  }

  // =====================================================================
  // Subscriptions (DockingViewContext + ShellContext)
  // =====================================================================

  onLayoutChange(cb: () => void): () => void {
    this.layoutListeners.add(cb);
    return () => {
      this.layoutListeners.delete(cb);
    };
  }
  onUiStateChange(cb: () => void): () => void {
    this.uiStateListeners.add(cb);
    return () => {
      this.uiStateListeners.delete(cb);
    };
  }
  /** Serves both DockingViewContext.onSettingsChange and
   *  ShellContext.onSettingsChange (identical signatures). */
  onSettingsChange(cb: () => void): () => void {
    this.settingsListeners.add(cb);
    return () => {
      this.settingsListeners.delete(cb);
    };
  }
  onStateChange(cb: () => void): () => void {
    this.stateListeners.add(cb);
    return () => {
      this.stateListeners.delete(cb);
    };
  }

  // =====================================================================
  // ui-state mutations (imperative — must NOT re-render the tree)
  // =====================================================================

  setDrag(partial: Partial<DragState>): void {
    this.drag = { ...this.drag, ...partial };
    this.notifyUiState();
  }

  setFocused(id: DockId | null): void {
    // CHANGE GUARD: focus notifications fire on every mouseup inside a dock
    // — re-notifying an unchanged focus needlessly re-renders every
    // subscription (the object-properties panel's full rebuild destroyed
    // its focused input mid-typing and the register dots between mouseup
    // and click).
    if (this.focusedId === id) return;
    this.focusedId = id;
    this.notifyUiState();
    // the focused dock's content type drives the contextual-command surfaces
    // (palette filtering, context-menu sections) — they read onStateChange
    this.notifyState();
  }

  // =====================================================================
  // Application actions (routed through the command pipeline)
  // =====================================================================

  dispatchDrop(sourceId: DockId, targetId: DockId, zone: DropZone, mode: DragMode): void {
    const commandId =
      mode === "tab" ? "docking.tab" : mode === "embed" ? "docking.embed" : "docking.insert";
    const result = this.runCommand(commandId, { sourceId, targetId, zone });
    if (result && !result.success) {
      // handler reported the DomainError as JSON — surface the error kind
      let kind = "error";
      try {
        const parsed = JSON.parse(result.error ?? "{}") as { error?: { kind?: string } };
        kind = parsed.error?.kind ?? "error";
      } catch {
        /* not a serialized DomainError — keep the generic kind */
      }
      this.showToast(`rejected: ${kind}`, "insert");
    }
    // on success the handler publishes the `app.toast` event itself
  }

  adoptDock(sourceId: DockId, parentId: DockId, index?: number): void {
    const result = this.runCommand("docking.adopt", { sourceId, parentId, index });
    if (result && !result.success) {
      let kind = "error";
      try {
        const parsed = JSON.parse(result.error ?? "{}") as { error?: { kind?: string } };
        kind = parsed.error?.kind ?? "error";
      } catch {
        /* keep the generic kind */
      }
      this.showToast(`rejected: ${kind}`, "insert");
    }
  }

  moveChild(parentId: DockId, from: number, to: number): void {
    const result = this.runCommand("docking.move-child", { parentId, from, to });
    if (result && !result.success) this.showToast("move rejected", "insert");
  }

  flipContainer(containerId: DockId): void {
    const result = this.runCommand("docking.flip-container", { containerId });
    if (result && !result.success) this.showToast("flip rejected", "insert");
  }

  convertContainer(containerId: DockId, to: "row" | "col" | "tabs"): void {
    const result = this.runCommand("docking.convert-container", { containerId, to });
    if (result && !result.success) this.showToast("convert rejected", "insert");
  }

  unwrapContainer(containerId: DockId): void {
    const result = this.runCommand("docking.unwrap-container", { containerId });
    if (result && !result.success) this.showToast("unwrap rejected", "insert");
  }

  repositionDocks(request: {
    docks: DockId[];
    parent: "row" | "col" | "tabs" | "embed";
    order?: "forward" | "reverse";
    barSide?: BarSide;
    zone?: "top" | "bottom" | "left" | "right";
  }): void {
    const result = this.runCommand("docking.group-reposition", request);
    if (result && !result.success) {
      let kind = "error";
      try {
        const parsed = JSON.parse(result.error ?? "{}") as { error?: { kind?: string } };
        kind = parsed.error?.kind ?? "error";
      } catch {
        /* keep the generic kind */
      }
      this.showToast(`reposition rejected: ${kind}`, "insert");
    }
  }

  setDockLabel(dockId: DockId, label: string): void {
    const result = this.runCommand("docking.set-label", { dockId, label });
    if (result && !result.success) this.showToast("rename rejected", "insert");
  }

  addPanel(
    label: string,
    contentType: ContentType,
    capabilities?: Partial<Record<CapabilityName, boolean>>,
    minSizes?: { minW: number; minH: number },
  ): void {
    // target the focused dock (insert beside it); fall back to the root's
    // last child if no dock is focused (store.addPanel logic)
    const fid = this.focusedId;
    const layout = this.domain.dockingLayout;
    let targetId: DockId;
    if (fid && find(layout.root, fid)) {
      targetId = fid;
    } else if (layout.root.type === "row" || layout.root.type === "col") {
      targetId = layout.root.children[layout.root.children.length - 1]?.id ?? layout.root.id;
    } else {
      targetId = layout.root.id;
    }
    this.executeCommand("docking.add-panel", {
      label,
      contentType,
      capabilities,
      targetId,
      minW: minSizes?.minW,
      minH: minSizes?.minH,
    });
    this.showToast(`added ${label}`, "insert");
  }

  closeDock(id: DockId): void {
    this.executeCommand("docking.close", { dockId: id });
  }

  toggleCollapse(id: DockId): void {
    this.executeCommand("docking.toggle-collapse", { dockId: id });
  }

  setActiveTab(groupId: DockId, index: number): void {
    this.executeCommand("docking.set-active-tab", { groupId, index });
  }

  reorderTab(groupId: DockId, from: number, to: number): void {
    this.executeCommand("docking.reorder-tab", { groupId, from, to });
  }

  combineTabs(tabsId: DockId): void {
    this.executeCommand("docking.combine-tabs", { tabsId });
    this.showToast("combined tabs", "insert");
  }

  setTabBarSide(groupId: DockId, barSide: BarSide): void {
    this.executeCommand("docking.set-bar-side", { groupId, barSide });
  }

  // ---- direct domain mutations (continuous gestures + capability flags) ----

  /**
   * Apply a direct mutation to the authoritative layout (sizing drags,
   * float moves, embed-zone resizes, capability toggles). No validation
   * runs — callers must only mutate sizing/position/capability fields.
   * Follow with `syncFromEngine()` when the gesture ends.
   */
  mutateLayout(mutator: (layout: DockLayout) => void): void {
    mutator(this.domain.dockingLayout);
  }

  /** Request a layout re-mirror + re-render after direct mutations. */
  syncFromEngine(): void {
    this.mirrorFromDomain(false);
    this.notifyLayout();
  }

  /** Directly set a capability flag on a dock node (mutates the
   *  authoritative layout via mutateLayout, then re-syncs the mirror). */
  setCapability(id: DockId, cap: CapabilityName, value: boolean): void {
    this.mutateLayout((layout) => {
      const found = find(layout.root, id);
      if (found) {
        (found.node as Record<CapabilityName, boolean | undefined>)[cap] = value;
      }
    });
    this.syncFromEngine();
  }

  /** Set per-dock minimum sizes (px). `0` = inherit the docking system's
   *  general minimum (mount props / `ui.min_panel_*` settings). Sizes below
   *  zero are clamped to 0. */
  setMinSize(id: DockId, minW: number, minH: number): void {
    this.mutateLayout((layout) => {
      const found = find(layout.root, id);
      if (found) {
        found.node.minW = Math.max(0, Math.round(minW));
        found.node.minH = Math.max(0, Math.round(minH));
      }
    });
    this.syncFromEngine();
  }

  // ---- auto-collapse (high-frequency hover ops execute the domain directly) ----

  toggleAutoCollapse(id: DockId): void {
    const next = new Set(this.autoCollapseIds);
    if (next.has(id)) {
      next.delete(id);
      // disabling auto-collapse → expand the dock so it stays visible
      this.domain.executeDocking({ type: "SetCollapsed", dock: id, collapsed: false });
    } else {
      next.add(id);
      // enabling auto-collapse → start collapsed (expands on hover)
      this.domain.executeDocking({ type: "SetCollapsed", dock: id, collapsed: true });
    }
    this.autoCollapseIds = next;
    this.notifyUiState();
  }

  hoverExpand(id: DockId): void {
    if (!this.autoCollapseIds.has(id)) return;
    const node = find(this.domain.dockingLayout.root, id)?.node;
    if (node?.collapsed) {
      this.domain.executeDocking({ type: "SetCollapsed", dock: id, collapsed: false });
    }
  }

  hoverCollapse(id: DockId): void {
    if (!this.autoCollapseIds.has(id)) return;
    const node = find(this.domain.dockingLayout.root, id)?.node;
    if (node && !node.collapsed) {
      this.domain.executeDocking({ type: "SetCollapsed", dock: id, collapsed: true });
    }
  }

  // ---- multi-selection (ui-owned state) ----

  /** Ctrl+Click: toggle a single dock in the multi-selection. */
  toggleSelect(id: DockId): void {
    const next = new Set(this.selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selectedIds = next;
    this.selectionAnchor = id;
    this.notifyUiState();
  }

  /** Shift+Click: range-select siblings between anchor and id (same parent only). */
  rangeSelect(id: DockId): void {
    const anchor = this.selectionAnchor;
    if (!anchor) {
      // no anchor — treat as a single toggle-select
      this.toggleSelect(id);
      return;
    }
    const root = this.domain.dockingLayout.root;
    const aFound = find(root, anchor);
    const cFound = find(root, id);
    if (!aFound || !cFound) {
      this.toggleSelect(id);
      return;
    }
    const parent = aFound.parent;
    // must be the same array parent for range selection
    if (
      !parent ||
      parent !== cFound.parent ||
      (parent.type !== "row" && parent.type !== "col" && parent.type !== "tabs")
    ) {
      // different parents — just toggle-select the clicked dock
      this.toggleSelect(id);
      return;
    }
    const aIdx = aFound.idx as number;
    const cIdx = cFound.idx as number;
    const from = Math.min(aIdx, cIdx);
    const to = Math.max(aIdx, cIdx);
    const next = new Set(this.selectedIds);
    for (let i = from; i <= to; i++) next.add(parent.children[i].id);
    this.selectedIds = next;
    this.notifyUiState();
  }

  clearSelection(): void {
    this.selectedIds = new Set();
    this.selectionAnchor = null;
    this.notifyUiState();
  }

  // ---- history ----

  undo(): void {
    if (this.domain.canUndo()) {
      this.executeCommand("app.undo");
      this.showToast("undo", "insert");
    }
  }

  redo(): void {
    if (this.domain.canRedo()) {
      this.executeCommand("app.redo");
      this.showToast("redo", "insert");
    }
  }

  resetLayout(): void {
    const seed = this.defaultLayoutProvider ? this.defaultLayoutProvider() : defaultDockLayout();
    this.domain.restoreDocking(seed);
    this.domain.markSaved();
    this.showToast("layout reset", "insert");
  }

  // ---- toast ----

  showToast(label: string, mode: DragMode | "insert"): void {
    const id = ++this.toastSeq;
    this.toast = { id, label, mode };
    this.notifyUiState();
    setTimeout(() => {
      if (this.toast?.id === id) {
        this.toast = null;
        this.notifyUiState();
      }
    }, TOAST_TIMEOUT_MS);
  }

  // ---- serialization (tree import / export) ----

  importLayout(text: string): string | null {
    try {
      const parsed = parseDockTree(text);
      const err = this.domain.restoreDocking(parsed);
      if (err) {
        return err.kind === "Docking"
          ? `import failed: ${dockingErrorToString(err.error)}`
          : `import failed: ${err.error.kind}`;
      }
      this.domain.markSaved();
      this.showToast("tree imported", "insert");
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  exportLayout(): string {
    return treeToCompactString(this.domain.dockingLayout.root);
  }

  createPanelContent(
    contentType: ContentType,
    host: HTMLElement,
    panelId: DockId,
  ): (() => void) | null {
    return this.panelContent?.[contentType]?.(host, panelId) ?? null;
  }

  // =====================================================================
  // ShellContext
  // =====================================================================

  view(): DockingViewContext {
    return this;
  }

  // ---- command surfaces ----

  commands(): CommandInfo[] {
    return this.engine.commandRegistry
      .all()
      .map((def): CommandInfo => {
        const binding = this.shortcuts.bindingsFor(def.id)[0];
        return {
          id: def.id,
          name: def.name,
          description: def.description,
          category: def.category ?? "uncategorized",
          menuGroup: def.metadata?.menuGroup || undefined,
          context: def.context,
          shortcut: binding ? chordToString(binding.chord) : undefined,
          hidden: def.metadata?.hidden === "true" || undefined,
        };
      })
      // FOCUSED-APP SCOPE: a scoped composition lists only its own docks'
      // related commands on every user-facing surface
      .filter((info) => this.commandFilter?.(info) ?? true)
      .sort((a, b) =>
        a.category === b.category
          ? a.name.localeCompare(b.name)
          : a.category.localeCompare(b.category),
      );
  }

  // ---- contextual commands ----

  /** Resolve the single content type a dock node represents: panels/embeds
   *  carry it directly; tabs groups resolve through their ACTIVE tab; plain
   *  row/col groups have no single content (null). */
  private static contextOfNode(node: DockNode | null): string | null {
    if (!node) return null;
    switch (node.type) {
      case "panel":
      case "embed":
        return node.contentType;
      case "tabs":
        return UIManager.contextOfNode(node.children[node.activeTab] ?? null);
      default:
        return null;
    }
  }

  activeContext(): string | null {
    const focused = this.focusedId ? (find(this.layout, this.focusedId)?.node ?? null) : null;
    return UIManager.contextOfNode(focused);
  }

  commandContext(commandId: string): string | null {
    return this.engine.commandRegistry.getDefinition(commandId)?.context ?? null;
  }

  /** The app-provided selection command section (cross-environment property
   *  commands for the current object selection); absent when the app did
   *  not register a provider. */
  selectionSection(): { header: string; commandIds: string[] } | null {
    return this.selectionSectionProvider?.() ?? null;
  }

  /** The app-provided CROSS-DOCK RELATIONS section — the currently
   *  selected item processed/revealed in the app's other docks; absent
   *  when the app did not register a provider. */
  relationsSection(dockId: DockId | null): ContextualRelationsSection | null {
    return this.relationsSectionProvider?.(dockId) ?? null;
  }

  /** The app-provided "add dock" entries for the context menu's Layout
   *  submenu (one per dockable panel content type); empty when the app did
   *  not register a provider. */
  layoutAdditions(dockId: DockId | null): LayoutAddition[] {
    return this.layoutAdditionsProvider?.(dockId) ?? [];
  }

  appSwitcher(): AppSwitcherInfo | null {
    return this.appSwitcherInfo ?? null;
  }

  /** The app-registered reusable UI components (the settings panel's UI
   *  Components tab); empty when the app registered none. */
  uiComponents(): UiComponentInfo[] {
    return this.uiComponentsProvider?.() ?? [];
  }

  /** The notification + log feed — the status footer's notification center
   *  (the app engine's NotificationService/LogService); null when the
   *  composition created none (the bell hides). */
  notifications(): NotificationFeed | null {
    const service = this.notificationService;
    const logs = this.logService;
    if (!service) return null;
    return {
      notifications: (): readonly ShellNotification[] => service.all() as readonly ShellNotification[],
      unreadCount: (): number => service.unreadCount(),
      markAllSeen: (): void => service.markAllSeen(),
      clearNotifications: (): void => service.clear(),
      logs: (): readonly ShellLogRecord[] => (logs ? logs.records() : []) as readonly ShellLogRecord[],
      clearLogs: (): void => logs?.clear(),
      onFeedChange: (cb: () => void): (() => void) => {
        const unsubs: Array<() => void> = [service.subscribe(cb)];
        if (logs) unsubs.push(logs.subscribe(cb));
        return () => {
          for (const unsub of unsubs) unsub();
        };
      },
    };
  }

  /** The installed plugins as the settings panel's Plugins tab renders them
   *  (one collapsible box per plugin — enable switch + its own settings
   *  rows); empty when the composition carries no plugin registry. */
  plugins(): PluginView[] {
    const registry = this.pluginRegistry;
    if (!registry) return [];
    return registry.all().map((plugin) => ({
      id: plugin.id,
      name: plugin.name,
      version: plugin.version,
      description: plugin.description,
      enabled: registry.isEnabled(plugin.id),
      setEnabled: (on: boolean): void => registry.setEnabled(plugin.id, on),
      settings: (): readonly PluginSettingView[] =>
        (plugin.settings ?? []).map((def) => ({
          key: def.key,
          label: def.label,
          description: def.description,
          type: def.type,
          options: def.options,
          value: registry.settingValue(plugin.id, def.key),
          setValue: (value: string): void => registry.setSettingValue(plugin.id, def.key, value),
        })),
    }));
  }

  /** Rebind a command's shortcut (null clears it). A chord already owned by
   *  another command is displaced (the registry's bind semantics) — the
   *  previous owner loses the shortcut, VS-Code-capture-style. */
  setShortcutBinding(commandId: string, chord: KeyChord | null): boolean {
    if (!this.engine.commandRegistry.has(commandId)) return false;
    this.shortcuts.unbindCommand(commandId);
    if (chord != null) this.shortcuts.bind(chord, commandId);
    persistShortcutBindings(this.engine, this.shortcuts, this.settingsService);
    this.engine.eventBus.publish({ type: "app.settings.changed" });
    this.notifyState();
    return true;
  }

  /** Reset every command's shortcut to its registered default: drop ALL
   *  current bindings (custom and default alike) and rebind the defaults. */
  resetShortcutBindings(): void {
    const defs = this.engine.commandRegistry.all();
    for (const def of defs) this.shortcuts.unbindCommand(def.id);
    for (const def of defs) {
      if (def.defaultShortcut) this.shortcuts.bind(def.defaultShortcut, def.id);
    }
    persistShortcutBindings(this.engine, this.shortcuts, this.settingsService);
    this.engine.eventBus.publish({ type: "app.settings.changed" });
    this.notifyState();
  }

  executeCommand(commandId: string, data?: unknown): void {
    // "docking.add-panel" is routed through addPanel so it targets the
    // focused dock (matching the "events outside a dock target the current
    // dock" contract). When a targetId is already resolved (by addPanel
    // itself), fall through to the registered handler — this terminates the
    // addPanel ⇄ executeCommand routing cycle.
    if (commandId === "docking.add-panel") {
      const d = (data ?? {}) as {
        label?: string;
        contentType?: ContentType;
        capabilities?: Partial<Record<CapabilityName, boolean>>;
        targetId?: DockId;
        minW?: number;
        minH?: number;
      };
      if (!d.targetId) {
        this.addPanel(
          d.label ?? "Panel",
          d.contentType ?? "panel",
          d.capabilities,
          d.minW != null || d.minH != null
            ? { minW: d.minW ?? 0, minH: d.minH ?? 0 }
            : undefined,
        );
        return;
      }
    }
    this.runCommand(commandId, data);
  }

  shortcutBindings(): { chord: KeyChord; commandId: string }[] {
    return this.shortcuts.all().map((b) => ({ chord: b.chord, commandId: b.commandId }));
  }

  // ---- status read model ----

  engineInfo(): EngineInfo {
    return {
      runtimeState: this.engine.runtimeState,
      historyPosition: this.engine.historyStore.currentPosition,
      historyCount: this.engine.historyStore.entryCount,
      commandCount: this.engine.commandRegistry.size,
      themeCount: this.themeRegistry.count,
      shortcutCount: this.shortcuts.size,
      isDirty: this.domain.isDirty(),
      canUndo: this.domain.canUndo(),
      canRedo: this.domain.canRedo(),
    };
  }

  // ---- themes ----

  themes(): ThemeInfo[] {
    const mode = this.themeRegistry.activeMode;
    return this.themeRegistry.all().map((theme) => {
      const isActive = theme.id === this.themeRegistry.activeId;
      return {
        id: theme.id,
        name: theme.name,
        description: theme.description,
        modes: this.themeRegistry.modesOf(theme),
        // display label per mode id (builtin "Dark"/"Light", the
        // user-defined modes' own labels) — the mode toggle renders these
        modeLabels: this.themeRegistry.modeLabels(theme),
        // the active theme previews its EFFECTIVE colors (built-in + edits);
        // others preview their current-mode built-in set
        colors: isActive
          ? this.themeRegistry.effectiveColors
          : this.themeRegistry.builtinColors(theme, mode),
        lightColors: theme.light,
        darkColors: theme.dark,
      };
    });
  }

  activeThemeId(): string {
    return this.themeRegistry.activeId;
  }

  setTheme(id: string): void {
    if (!this.themeRegistry.set_active(id)) return;
    // set_active() cleared the previous theme's overrides — restore THIS
    // theme's persisted customizations so edits survive switching back+forth
    const saved = this.themeOverridesByTheme[id];
    if (saved && Object.values(saved).some((bucket) => Object.keys(bucket).length > 0)) {
      this.themeRegistry.loadOverrides({ themeId: id, overrides: saved });
    }
    this.settingsService.set("ui.theme_id", id);
    applyThemeToDocument(this.themeRegistry, this.settingsReader);
    this.notifyState();
    this.notifySettings();
    this.engine.eventBus.publish({
      type: "app.toast",
      payload: { label: `theme: ${this.themeRegistry.activeTheme.name}`, mode: "insert" as DragMode },
    });
  }

  themeMode(): ThemeMode {
    return this.themeRegistry.activeMode;
  }

  setThemeMode(mode: ThemeMode): void {
    if (this.themeRegistry.activeMode === mode) return;
    this.themeRegistry.setMode(mode);
    this.settingsService.set("ui.theme_mode", mode);
    applyThemeToDocument(this.themeRegistry, this.settingsReader);
    this.notifySettings();
    this.notifyState();
  }

  themeTokens(): ThemeTokenInfo[] {
    const effective = this.themeRegistry.effectiveColors;
    const builtin = this.themeRegistry.activeBuiltinColors;
    return THEME_TOKENS.map((d) => ({
      key: d.key as string,
      label: d.label,
      group: d.group,
      type: d.type,
      value: String(effective[d.key]),
      customized: effective[d.key] !== builtin[d.key],
    }));
  }

  setThemeToken(key: string, value: string | number): void {
    const k = key as keyof ThemeColors;
    this.themeRegistry.setToken(k, value as ThemeColors[typeof k]);
    this.persistActiveThemeOverrides();
    applyThemeToDocument(this.themeRegistry, this.settingsReader);
    this.notifySettings();
    this.notifyState();
  }

  resetThemeToken(key: string): void {
    this.themeRegistry.resetToken(key as keyof ThemeColors);
    this.persistActiveThemeOverrides();
    applyThemeToDocument(this.themeRegistry, this.settingsReader);
    this.notifySettings();
    this.notifyState();
  }

  resetThemeCustomizations(): void {
    this.themeRegistry.resetOverrides();
    this.persistActiveThemeOverrides();
    applyThemeToDocument(this.themeRegistry, this.settingsReader);
    this.notifySettings();
    this.notifyState();
  }

  hasThemeCustomizations(): boolean {
    return this.themeRegistry.hasOverrides();
  }

  /** Serialize the active theme's per-mode overrides into the per-theme
   *  persistence map and write the whole map to `ui.theme_overrides`. */
  private persistActiveThemeOverrides(): void {
    const { themeId, overrides } = this.themeRegistry.serializeOverrides();
    if (Object.values(overrides).some((bucket) => Object.keys(bucket).length > 0)) {
      this.themeOverridesByTheme[themeId] = overrides;
    } else {
      delete this.themeOverridesByTheme[themeId];
    }
    this.settingsService.set("ui.theme_overrides", JSON.stringify(this.themeOverridesByTheme));
  }

  /** Load the persisted per-theme override map and apply the ACTIVE theme's
   *  slice to the registry (corrupt payloads are ignored — start clean).
   *  Accepts the per-mode record (any mode ids, the legacy {dark, light}
   *  shape included) and the legacy flat shape. */
  private loadPersistedThemeOverrides(): void {
    try {
      const raw = this.settingsService.get("ui.theme_overrides", "");
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          // normalize into per-mode records so old and new payloads share one
          // code path — object values are mode buckets, all-scalar values are
          // the legacy flat shape (dark bucket)
          const normalized: Record<string, ThemeOverrideSet> = {};
          for (const [themeId, value] of Object.entries(parsed)) {
            if (!value || typeof value !== "object") continue;
            const hasModeBuckets = Object.values(value).some(
              (bucket) => !!bucket && typeof bucket === "object",
            );
            if (hasModeBuckets) {
              const set: ThemeOverrideSet = {};
              for (const [mode, bucket] of Object.entries(value)) {
                if (bucket && typeof bucket === "object") {
                  set[mode] = bucket as Partial<ThemeColors>;
                }
              }
              normalized[themeId] = set;
            } else {
              normalized[themeId] = { dark: value as Partial<ThemeColors> };
            }
          }
          this.themeOverridesByTheme = normalized;
        }
      }
    } catch {
      this.themeOverridesByTheme = {};
    }
    const activeSaved = this.themeOverridesByTheme[this.themeRegistry.activeId];
    if (
      activeSaved &&
      Object.values(activeSaved).some((bucket) => Object.keys(bucket).length > 0)
    ) {
      this.themeRegistry.loadOverrides({
        themeId: this.themeRegistry.activeId,
        overrides: activeSaved,
      });
    }
  }

  // ---- settings ----

  settings(): SettingsReader {
    return this.settingsReader;
  }

  settingsWriter(): SettingsWriter {
    return this.writer;
  }

  settingsDefinitions(): SettingDefinition[] {
    return this.settingsService.definitions();
  }

  settingsSnapshot(): Record<string, string> {
    return this.settingsService.snapshot();
  }

  // ---- shell ui state ----

  isPaletteOpen(): boolean {
    return this.paletteOpen;
  }

  setPaletteOpen(open: boolean): void {
    this.paletteOpen = open;
    if (open) this.settingsOpen = false; // mutually exclusive surfaces
    this.notifyState();
  }

  isSettingsOpen(): boolean {
    return this.settingsOpen;
  }

  setSettingsOpen(open: boolean): void {
    this.settingsOpen = open;
    if (open) this.paletteOpen = false; // mutually exclusive surfaces
    this.notifyState();
  }

  // ---- navigation ----

  /** Leave the application view; return to the website home page. */
  navigateToWebsite(): void {
    // real page navigation — the website home is its own document at /
    if (typeof location !== "undefined") location.assign("/");
  }

  // =====================================================================
  // internals
  // =====================================================================

  /** Execute a registered command handler; null when unregistered. */
  private runCommand(commandId: string, data?: unknown): CommandResult | null {
    const handler = this.engine.commandRegistry.getHandler(commandId);
    if (!handler) return null;
    return handler.execute({ data }, { executionId: "exec-ui" }, this.domain.engineRef);
  }

  /** Re-mirror the authoritative layout (clone) + bump the revision. */
  private mirrorFromDomain(clearSelection: boolean): void {
    this.rev += 1;
    this.layout = cloneNode(this.domain.dockingLayout.root);
    this.nextId = this.domain.dockingLayout.nextId;
    if (clearSelection) {
      // clear multi-selection after structural changes (ids may be stale)
      this.selectedIds = new Set();
      this.selectionAnchor = null;
    }
  }

  private notifyLayout(): void {
    for (const cb of [...this.layoutListeners]) cb();
  }
  private notifyUiState(): void {
    for (const cb of [...this.uiStateListeners]) cb();
  }
  private notifySettings(): void {
    for (const cb of [...this.settingsListeners]) cb();
  }
  private notifyState(): void {
    for (const cb of [...this.stateListeners]) cb();
  }
}
