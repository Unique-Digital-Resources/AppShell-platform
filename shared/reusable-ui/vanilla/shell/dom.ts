/**
 * Reusable UI (vanilla) — Shell DOM helpers
 * ==========================================
 *
 * Tiny DOM factories shared by the shell components (menu bar, command
 * palette, settings panel, context menu, status footer). Pure DOM — no
 * framework, no dependencies.
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (presentation glue).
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
