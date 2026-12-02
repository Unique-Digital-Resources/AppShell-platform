/**
 * Reusable UI (vanilla) — Component-Demos Gallery: Types & Families
 * ==================================================================
 * The public type surface of the LIVE component gallery: the four DEMO
 * FAMILIES and the `ComponentDemo` descriptor every demo file exports
 * (stable id, label, family, inline SVG glyph, the `canvas` flag — demos
 * that paint to canvas/WebGL need a re-mount to follow theme changes —
 * and the `mount(host)` factory that wires the REAL reusable component
 * with canned local data and returns its dispose function).
 *
 * This module also hosts the one implementation primitive every demo
 * file shares: `createNotifier()`, the tiny subscribe/notify store core
 * behind every static demo context (a demo holds ONE local state object;
 * mutations notify the subscribers the components registered through
 * their `on*Change` hooks — the same lifecycle the app's engines drive).
 *
 * The gallery is a DEMO surface, not a component: it deliberately mounts
 * the reusable components against small self-contained contexts while
 * never being imported by them.
 *
 * Architecture position: shared/reusable-ui/vanilla/gallery (demo
 * assembly over the reusable components; imports the domain-foundation
 * state factories relative, like every cross-module import here).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04
 * §12 (UI Interaction Lifecycle), §18 (UI Integration Contract).
 */

// ─── Families ─────────────────────────────────────────────────────────────────

/** The four demo families (the gallery's grouping keys). */
export type DemoFamilyKey = "colors" | "editors" | "team-world" | "shell-docking";

/** One family of demos (label + one-line description for headers). */
export interface DemoFamily {
  key: DemoFamilyKey;
  label: string;
  description: string;
}

/** The gallery's families, in display order. */
export const DEMO_FAMILIES: readonly DemoFamily[] = [
  {
    key: "colors",
    label: "Color System",
    description: "HSV wheel, harmony circle, gradient ramps, range sliders and swatch grids.",
  },
  {
    key: "editors",
    label: "Editors & Viewports",
    description: "2D board, layers, timeline, node graph, effects, spreadsheets and 3D.",
  },
  {
    key: "team-world",
    label: "Team & World",
    description: "Kanban, gantt, calendars, avatars and the circular world-map instruments.",
  },
  {
    key: "shell-docking",
    label: "Shell & Docking",
    description: "The workspace itself: the docking surface and the application shell chrome.",
  },
];

// ─── Demos ────────────────────────────────────────────────────────────────────

/**
 * One live demo: mounts the REAL reusable component with canned data
 * into a host the page owns.
 */
export interface ComponentDemo {
  /**
   * Stable id — matches the app ui-component gallery ids where one exists
   * (color-wheel, board, kanban, …); the ids pages filter with through
   * `demosForApp`.
   */
  id: string;
  /** Short display label. */
  label: string;
  /** One-line use-case caption. */
  subtitle: string;
  /** The family this demo belongs to. */
  family: DemoFamilyKey;
  /**
   * Inline SVG glyph markup (a `<svg viewBox="0 0 24 24">` string,
   * stroke-based, currentColor, NO width/height attributes — the page
   * wraps and sizes it).
   */
  icon: string;
  /**
   * True when the demo renders to canvas/WebGL: those paints cannot
   * follow CSS-variable theme changes live, so pages re-mount the demo
   * when the theme flips.
   */
  canvas: boolean;
  /**
   * Preferred host height (px) for components whose roots are sized by
   * `height: 100%` (the world-map orb, the board canvas, the 3D viewport…).
   * Hosts in block contexts (the theme editor's preview cards) set this as
   * an explicit pixel height so the percentage chain resolves; flexed
   * hosts (the components gallery) can ignore it.
   */
  minHeight?: number;
  /**
   * Mount the LIVE reusable component with canned data into `host`
   * (already in the DOM, sized ~280-360px wide, 160-320px tall).
   * Returns a dispose function fully cleaning the demo up.
   */
  mount(host: HTMLElement): () => void;
}

// ─── The demo-store primitive ─────────────────────────────────────────────────

/** A minimal subscribe/notify hub (the static contexts' event core). */
export interface Notifier {
  /** Register a listener; returns its unsubscribe. */
  subscribe(cb: () => void): () => void;
  /** Fire every registered listener (mutations call this once per change). */
  notify(): void;
}

/**
 * Build a {@link Notifier} — the one shared implementation primitive of
 * the demo files. Every canned context keeps its state in local
 * variables plus one notifier; a mutation writes the state, then calls
 * `notify()` exactly once, exactly like the app's engines do.
 */
export function createNotifier(): Notifier {
  const listeners = new Set<() => void>();
  return {
    subscribe: (cb: () => void): (() => void) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    notify: (): void => {
      for (const cb of [...listeners]) cb();
    },
  };
}
