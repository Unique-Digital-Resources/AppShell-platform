/**
 * Reusable UI (vanilla) — Docking DOM helpers
 * ============================================
 *
 * Tiny element-construction utilities used by all vanilla docking components.
 * They replace JSX with plain DOM APIs: `el()` mirrors `<tag attrs>{children}`,
 * `svgEl()` builds namespaced SVG children, `applyStyles()` mirrors React's
 * inline `style` prop, and `cls()` mirrors template-string className joins.
 *
 * All values are final CSS strings at the call sites (e.g. `"18px"`, `"2"`),
 * so no React-style number→px guessing happens here.
 *
 * Architecture position: shared/reusable-ui/vanilla/docking (reusable
 * presentation, framework-free). Ported from the React components in
 * multi-mode-ui-docking-system (DOM output 1:1).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

/** Attribute value; `undefined` / `null` / `false` skip the attribute entirely. */
export type AttrValue = string | number | boolean | undefined | null;

/** Allowed child entries; strings become text nodes, falsy entries are skipped. */
export type DomChild = Node | string | null | undefined | false;

/**
 * Create an HTML element. Attributes are set via `setAttribute` (so
 * `class`, `data-*`, `aria-*` and friends all behave exactly like the React
 * attribute output), falsy values are skipped, and children are appended in
 * order.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, AttrValue>,
  children?: DomChild[],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) setAttrs(node, attrs);
  if (children) {
    for (const child of children) {
      if (child == null || child === false) continue;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    }
  }
  return node;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** Create an SVG element in the SVG namespace (attributes as for `el`). */
export function svgEl(tag: string, attrs?: Record<string, AttrValue>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) setAttrs(node, attrs);
  return node;
}

function setAttrs(node: Element, attrs: Record<string, AttrValue>): void {
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    node.setAttribute(name, value === true ? "" : String(value));
  }
}

/** Inline-style map value; falsy entries are skipped (React `undefined`-style). */
export type StyleValue = string | number | undefined | null | false;

/**
 * Apply a camelCase style map to an element — the vanilla equivalent of
 * React's inline `style` prop. Keys are CSSStyleDeclaration camelCase
 * properties (`paddingLeft`, `gridColumn`, …), values are final strings.
 */
export function applyStyles(
  target: HTMLElement | SVGElement,
  styles: Record<string, StyleValue>,
): void {
  const style = target.style as unknown as Record<string, string>;
  for (const [prop, value] of Object.entries(styles)) {
    if (value === undefined || value === null || value === false) continue;
    style[prop] = String(value);
  }
}

/** Join non-empty class-name parts with single spaces (className template). */
export function cls(...parts: (string | false | null | undefined)[]): string {
  return parts.filter((p): p is string => typeof p === "string" && p.length > 0).join(" ");
}

// --------------------------------------------------------------------------
// Mouse-drag sessions
// --------------------------------------------------------------------------

/** Why a drag session ended. */
export type DragEndReason =
  /** The mouse button was released inside this document (normal case). */
  | "mouseup"
  /**
   * The release happened outside this document (e.g. outside the embedded
   * preview iframe) or the pointer left the document with no button held —
   * the drag is over even though we never saw a `mouseup`.
   */
  | "lost-pointer"
  /** The window lost focus mid-drag (alt-tab, window switch). */
  | "blur"
  /** The session was ended programmatically. */
  | "cancel";

/** Handle for an active drag session. */
export interface MouseDragSession {
  /** End the drag immediately (fires `end` with reason `"cancel"`). */
  cancel: () => void;
}

/** Callbacks for {@link trackMouseDrag}. */
export interface MouseDragHandlers {
  /** Called for every `mousemove` while the session is active. */
  move: (ev: MouseEvent) => void;
  /** Called exactly once when the session ends, for any reason. */
  end: (reason: DragEndReason) => void;
}

/** Shared capture-phase options for the drag listeners (see below). */
const DRAG_LISTENER_OPTIONS = { capture: true } as const;

/**
 * Start a robust document-level mouse-drag session.
 *
 * A plain `document.addEventListener("mousemove"/"mouseup")` pair breaks in
 * two ways:
 *
 *  1. The user releases the mouse OUTSIDE this document — which happens
 *     constantly in the embedded preview iframe: the `mouseup` is delivered
 *     to the surrounding page instead, our document never sees it, and the
 *     drag keeps "following" the mouse with no button held (splitters that
 *     keep sliding after you let go).
 *  2. An ANCESTOR of the drag handle calls `stopPropagation()` on the event —
 *     dock panels stop mouseup propagation (for focus handling), which
 *     silently swallowed every gesture END inside live dock content (board
 *     drags that "reset themselves", discarded track-editor keyframe drags).
 *     Bubble-phase document listeners never fire for those events.
 *
 * This helper makes every drag self-terminating AND propagation-proof:
 *
 *  1. ALL document listeners run in the CAPTURE phase — they observe the
 *     event BEFORE any descendant listener (or any `stopPropagation()` in
 *     the bubble path) can hide it.
 *  2. a `mousemove` with `ev.buttons === 0` ends the session — a buttonless
 *     move during a drag can only mean the release happened elsewhere,
 *  3. leaving the document with no button held ends the session,
 *  4. `window` blur (alt-tab) ends the session,
 *  5. `mouseup` anywhere in this document ends the session.
 *
 * Every terminal path removes all listeners and invokes `end` exactly once,
 * so call sites keep their cleanup in a single place.
 */
export function trackMouseDrag(handlers: MouseDragHandlers): MouseDragSession {
  let finished = false;

  const finish = (reason: DragEndReason): void => {
    if (finished) return;
    finished = true;
    document.removeEventListener("mousemove", onMove, DRAG_LISTENER_OPTIONS);
    document.removeEventListener("mouseup", onMouseUp, DRAG_LISTENER_OPTIONS);
    document.documentElement.removeEventListener("mouseleave", onMouseLeave);
    window.removeEventListener("blur", onBlur);
    handlers.end(reason);
  };

  const onMove = (ev: MouseEvent): void => {
    if (finished) return;
    // Self-heal: no buttons held ⇒ the mouse was released somewhere we could
    // not observe (outside this document/iframe). End instead of ghost-dragging.
    if (ev.buttons === 0) {
      finish("lost-pointer");
      return;
    }
    handlers.move(ev);
  };

  const onMouseUp = (): void => finish("mouseup");

  const onMouseLeave = (ev: MouseEvent): void => {
    // Only bail when no button is held — a button-held exit (dragging beyond
    // the viewport) is a legitimate drag that browsers keep delivering to us.
    if (ev.buttons === 0) finish("lost-pointer");
  };

  const onBlur = (): void => finish("blur");

  // CAPTURE phase: dock panels (and other live-content hosts) call
  // stopPropagation() on mouseup in the bubble phase; a bubble-phase document
  // listener would never observe the release, and the drag would dangle until
  // the next mousedown cancelled it (the "gesture resets itself" bug).
  document.addEventListener("mousemove", onMove, DRAG_LISTENER_OPTIONS);
  document.addEventListener("mouseup", onMouseUp, DRAG_LISTENER_OPTIONS);
  document.documentElement.addEventListener("mouseleave", onMouseLeave);
  window.addEventListener("blur", onBlur);

  return { cancel: () => finish("cancel") };
}

// --------------------------------------------------------------------------
// Pointer-drag sessions
// --------------------------------------------------------------------------

/** Callbacks for {@link trackPointerDrag} (same shape as the mouse flavor,
 *  but driven by POINTER events). */
export interface PointerDragHandlers {
  move: (ev: PointerEvent) => void;
  end: (reason: DragEndReason) => void;
}

/**
 * Start a robust document-level POINTER-drag session — the pointer twin of
 * {@link trackMouseDrag}.
 *
 * WHY a separate helper: callers whose gesture starts at a `pointerdown`
 * listener that calls `preventDefault()` (to stop text selection / touch
 * scrolling) CANNOT use the mouse-event tracker — per the Pointer Events
 * spec, preventing a `pointerdown` suppresses the compatibility mouse events
 * (mousedown/mousemove/mouseup) for that pointer, so a mouse-based drag
 * session would never observe a single move (the exact bug that made the
 * floating dev panel unmovable and unresizable). Pointer events are never
 * suppressed by it.
 *
 * Same self-terminating guarantees as the mouse flavor: capture-phase
 * document listeners (propagation-proof), `buttons === 0` self-heal,
 * no-button document exit, window blur.
 */
export function trackPointerDrag(handlers: PointerDragHandlers): MouseDragSession {
  let finished = false;

  const finish = (reason: DragEndReason): void => {
    if (finished) return;
    finished = true;
    document.removeEventListener("pointermove", onMove, DRAG_LISTENER_OPTIONS);
    document.removeEventListener("pointerup", onUp, DRAG_LISTENER_OPTIONS);
    document.removeEventListener("pointercancel", onUp, DRAG_LISTENER_OPTIONS);
    document.documentElement.removeEventListener("mouseleave", onMouseLeave);
    window.removeEventListener("blur", onBlur);
    handlers.end(reason);
  };

  const onMove = (ev: PointerEvent): void => {
    if (finished) return;
    if (ev.buttons === 0) {
      finish("lost-pointer");
      return;
    }
    handlers.move(ev);
  };

  const onUp = (ev: PointerEvent): void => {
    if (finished) return;
    finish(ev.type === "pointercancel" ? "cancel" : "mouseup");
  };

  const onMouseLeave = (ev: MouseEvent): void => {
    if (ev.buttons === 0) finish("lost-pointer");
  };

  const onBlur = (): void => finish("blur");

  document.addEventListener("pointermove", onMove, DRAG_LISTENER_OPTIONS);
  document.addEventListener("pointerup", onUp, DRAG_LISTENER_OPTIONS);
  document.addEventListener("pointercancel", onUp, DRAG_LISTENER_OPTIONS);
  document.documentElement.addEventListener("mouseleave", onMouseLeave);
  window.addEventListener("blur", onBlur);

  return { cancel: () => finish("cancel") };
}
