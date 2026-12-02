/**
 * Website shared — tiny DOM helpers
 * =================================
 * The same `h()` / `parseSvg()` / `icon()` primitives the website pages use
 * (mirroring the shell's helpers in shared/reusable-ui/vanilla/shell/dom.ts
 * — the website package keeps its own copy so it stays importable without a
 * dependency on the application layer).
 *
 * Architecture position: website/frontend/shared (website-local utilities).
 * Spec: docs/02-formal-architecture-specification.md §26 (Deployment
 * Profiles — website frontend).
 */

/** Acceptable child values for the `h` element factory. */
export type Child = Node | string | null | undefined | false;

/** Creates an element with an optional class name and children. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    element.append(child);
  }
  return element;
}

/** Parses inline SVG markup into an `SVGSVGElement`. */
export function parseSvg(markup: string): SVGSVGElement {
  const template = document.createElement("template");
  template.innerHTML = markup;
  return template.content.firstElementChild as SVGSVGElement;
}

/** Wraps stroke glyph markup into a consistent 24×24 icon. */
export function icon(glyphs: string): SVGSVGElement {
  return parseSvg(
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
      `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${glyphs}</svg>`
  );
}

/** True for a plain unmodified left click (navigation guards). */
export function isPlainLeftClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** True when the user asked the system to reduce motion. */
export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
