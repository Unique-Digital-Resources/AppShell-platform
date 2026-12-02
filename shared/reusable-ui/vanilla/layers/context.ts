/**
 * Reusable UI (vanilla) — Layers View Context
 * ==============================================
 *
 * The UI Integration Contract for the vanilla layer-tree component
 * (`layers-view.ts`). The application (UI Manager / composition root)
 * implements `LayersViewContext` — typically a thin bridge over its layers
 * domain engine — and provides a specialized `LayerRowTemplate` that renders
 * the CONTENT of each row. The component consumes only this contract; it
 * never reaches into the application or the domain engine directly.
 *
 * Division of labor (the ported template's structure):
 *   - COMPONENT (reusable): the layer/group row divs, group isolation boxes,
 *     selection clicks (plain / ctrl / shift), HTML5 drag & drop reordering
 *     with the separator-line + drop-into-group affordances, collapse state,
 *     full re-render on state change.
 *   - TEMPLATE (app-specific): everything INSIDE a row — visibility and
 *     locking buttons, thumbnails, names/meta/tags, detail grids. Such
 *     content is application domain, so it is delegated through the
 *     template interface ("specialized template embedded into it").
 *
 * Rendering model: `onStateChange` fires after ANY change (structural ops,
 * undo/redo, restore, transient selection mutate) → full list re-render
 * (matching the source template's `_render`). Interactive elements the
 * template renders inside a row should carry the `data-layer-action`
 * attribute: the component ignores row-click selection for clicks on such
 * elements (their own listeners handle them).
 *
 * Architecture position: shared/reusable-ui/vanilla/layers (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2 (UI Manager
 * connects actions to visual surfaces), §14; docs/04 §12 (UI Interaction
 * Lifecycle), §18 (UI Integration Contract).
 */

import type { LayerNode, LayerTreeOperation, LayerTreeState } from "@shared/domain-foundation";

/** Selection modifiers for a row click (ctrl/cmd toggle, shift range). */
export interface LayerSelectModifiers {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/** Interactive helpers handed to the specialized row template. */
export interface LayerRowHelpers {
  /** Is this node currently selected? */
  isSelected(id: string): boolean;
  /** Is this node the active (last-clicked) node? */
  isActive(id: string): boolean;
  /** Toggle a group's collapse state (goes through `execute`, undoable). */
  toggleExpanded(id: string): void;
  /** Select a row honoring ctrl/cmd (toggle) and shift (range) modifiers. */
  select(id: string, modifiers: LayerSelectModifiers): void;
}

/**
 * The specialized template the application embeds into the reusable layers
 * view: it fills the content of each row (visibility/locking buttons,
 * thumbnails, names, tags — all app-specific). The component owns the row
 * and group divs and all structural behavior.
 */
export interface LayerRowTemplate {
  /** Fill the content of a LAYER row (appends into a fresh, empty host). */
  renderLayerRow(host: HTMLElement, node: LayerNode, helpers: LayerRowHelpers): void;
  /** Fill the content of a GROUP row / header (appends into a fresh host). */
  renderGroupRow(host: HTMLElement, node: LayerNode, helpers: LayerRowHelpers): void;
}

/**
 * The layers view contract. Implemented by the application.
 *
 * Structural mutations go through `execute` (undoable operations routed
 * through the canonical pipeline); selection changes go through `mutate`
 * (transient, no history entries — mirroring the board's contract).
 */
export interface LayersViewContext {
  // ---- read models ----
  /** Fresh clone of the authoritative layer-tree state (safe for rendering). */
  getState(): LayerTreeState;

  // ---- subscriptions (each returns an unsubscribe function) ----
  /** Any change (operations, undo/redo, restore, transient mutate) → re-render. */
  onStateChange(cb: () => void): () => void;

  // ---- structural mutations (undoable) ----
  /** Execute a layer-tree operation. `error` is a human-readable message. */
  execute(op: LayerTreeOperation): { ok: true } | { ok: false; error: string };

  // ---- direct domain mutations (transient, NO history entries) ----
  /** Mutate transient fields: selectedIds / activeId. */
  mutate(fn: (s: LayerTreeState) => void): void;

  // ---- optional integrations ----
  /**
   * Active filter predicate, or null. When present, non-matching nodes are
   * hidden and drag & drop reordering is disabled (the source template's
   * behavior while a filter is active). Apps build the predicate from the
   * foundation's generic FilterSet utility.
   */
  getNodeFilter?(): ((node: LayerNode) => boolean) | null;
}
