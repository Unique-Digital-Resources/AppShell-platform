/**
 * Reusable UI (vanilla) — Progress Bar + Progress Ring
 * ====================================================
 * The PROGRESS indicators: a determinate linear bar (`mountProgressBar`)
 * and a circular ring (`mountProgressRing`), both reading a 0..1 fraction
 * through the same context shape (a value of `null` renders the
 * INDETERMINATE mode — a shimmering bar / a rotating dash arc for jobs of
 * unknown length). Both are pure theme CSS/DOM: no canvas, so every color
 * and radius flows through the `--dock-*` variables and follows token edits
 * live.
 *
 * The component owns NO progress state: the embedding reads/advances the
 * value and notifies (the house contract) — an engine task, a file import,
 * a background job all drive the same atom.
 *
 * Architecture position: shared/reusable-ui/vanilla/controls (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/docking.css";
import "./controls.css";
import { el, svgEl } from "../docking/dom";

/* ------------------------------------------------------------------ */
/* Contract                                                           */
/* ------------------------------------------------------------------ */

/**
 * The progress context — `getFraction` returns 0..1, or null for an
 * indeterminate job. `getLabel` feeds the accessible value text.
 */
export interface ProgressContext {
  getFraction(): number | null;
  onProgressChange(cb: () => void): () => void;
  getLabel?(): string;
}

/* ------------------------------------------------------------------ */
/* Progress bar                                                       */
/* ------------------------------------------------------------------ */

/**
 * Mount the progress bar into `host`. Returns a dispose function that
 * removes every listener and clears the host.
 */
export function mountProgressBar(
  ctx: ProgressContext,
  host: HTMLElement,
  options?: { height?: string; label?: string },
): () => void {
  let destroyed = false;

  const root = el("div", {
    class: "ctl-progress",
    role: "progressbar",
    "aria-valuemin": "0",
    "aria-valuemax": "100",
    "aria-label": options?.label ?? "Progress",
  });
  if (options?.height) root.style.height = options.height;
  const fill = el("div", { class: "ctl-progress-fill" });
  root.append(fill);
  host.replaceChildren(root);

  const paint = (): void => {
    if (destroyed) return;
    const fraction = ctx.getFraction();
    if (fraction == null) {
      root.classList.add("is-indeterminate");
      fill.style.width = "";
      root.removeAttribute("aria-valuenow");
      root.setAttribute("aria-valuetext", "Indeterminate");
      return;
    }
    root.classList.remove("is-indeterminate");
    const clamped = Math.max(0, Math.min(1, fraction));
    fill.style.width = `${clamped * 100}%`;
    root.setAttribute("aria-valuenow", String(Math.round(clamped * 100)));
    root.setAttribute("aria-valuetext", ctx.getLabel?.() ?? `${Math.round(clamped * 100)}%`);
  };

  const unsubscribe = ctx.onProgressChange(() => paint());
  paint();

  return () => {
    destroyed = true;
    unsubscribe();
    host.replaceChildren();
  };
}

/* ------------------------------------------------------------------ */
/* Progress ring                                                      */
/* ------------------------------------------------------------------ */

/**
 * Mount the progress ring into `host`. Returns a dispose function that
 * removes every listener and clears the host.
 */
export function mountProgressRing(
  ctx: ProgressContext,
  host: HTMLElement,
  options?: { size?: number; thickness?: number; label?: string },
): () => void {
  let destroyed = false;

  const size = options?.size ?? 64;
  const thickness = options?.thickness ?? 6;
  const R = (size - thickness) / 2 - 1;
  const C = 2 * Math.PI * R;

  const root = el("div", {
    class: "ctl-ring",
    role: "progressbar",
    "aria-valuemin": "0",
    "aria-valuemax": "100",
    "aria-label": options?.label ?? "Progress",
  });
  root.style.width = `${size}px`;
  root.style.height = `${size}px`;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${size} ${size}`,
    class: "ctl-ring-svg",
    "aria-hidden": "true",
  });
  const track = svgEl("circle", {
    class: "ctl-ring-track",
    cx: String(size / 2),
    cy: String(size / 2),
    r: String(R),
    "stroke-width": String(thickness),
    fill: "none",
  });
  const arc = svgEl("circle", {
    class: "ctl-ring-arc",
    cx: String(size / 2),
    cy: String(size / 2),
    r: String(R),
    "stroke-width": String(thickness),
    fill: "none",
    "stroke-linecap": "round",
    // the dash pattern: one visible arc of length C, offset by -C/4 (top)
    "stroke-dasharray": `${C}`,
    "stroke-dashoffset": String(C),
    transform: `rotate(-90 ${size / 2} ${size / 2})`,
  });
  const text = el("span", { class: "ctl-ring-value" }, [""]);
  svg.append(track, arc);
  root.append(svg, text);
  host.replaceChildren(root);

  const paint = (): void => {
    if (destroyed) return;
    const fraction = ctx.getFraction();
    if (fraction == null) {
      root.classList.add("is-indeterminate");
      arc.setAttribute("stroke-dasharray", `${C * 0.22} ${C}`);
      arc.setAttribute("stroke-dashoffset", "0");
      text.textContent = "";
      root.removeAttribute("aria-valuenow");
      root.setAttribute("aria-valuetext", "Indeterminate");
      return;
    }
    root.classList.remove("is-indeterminate");
    const clamped = Math.max(0, Math.min(1, fraction));
    arc.setAttribute("stroke-dasharray", `${C}`);
    arc.setAttribute("stroke-dashoffset", String(C * (1 - clamped)));
    text.textContent = `${Math.round(clamped * 100)}`;
    root.setAttribute("aria-valuenow", String(Math.round(clamped * 100)));
    root.setAttribute("aria-valuetext", ctx.getLabel?.() ?? `${Math.round(clamped * 100)}%`);
  };

  const unsubscribe = ctx.onProgressChange(() => paint());
  paint();

  return () => {
    destroyed = true;
    unsubscribe();
    host.replaceChildren();
  };
}
