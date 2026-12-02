/**
 * Reusable UI (vanilla) — TeamTask MARQUEE
 * =========================================
 * The TEAM-TASK marquee building block, ported from the original platform
 * repo's single-file Marquee component
 * (ui-components-clone/src/lib/components/marquee/marquee.ts):
 *
 *   - one scrolling text line inside a bordered surface (the original's
 *     `.mq-root` look, retargeted to --dock-* theme variables);
 *   - the content is DUPLICATED (two identical units) so the loop wraps
 *     seamlessly — the wrap distance is exactly one unit because all
 *     spacing lives INSIDE the unit (no flex gap on the track);
 *   - the scroll is rAF-driven (the original used a CSS animation with
 *     duration = distance / speed; the contract asks for rAF transforms):
 *     translateX marches at `speed` px/s and wraps modulo the unit width,
 *     left = 0 → -U, right = U → 0;
 *   - `pauseOnHover` freezes the offset (mouseenter/mouseleave, removed
 *     on dispose);
 *   - prefers-reduced-motion (or empty text) renders a STATIC ellipsized
 *     line instead (no animation at all);
 *   - the returned dispose function cancels the rAF, removes the hover
 *     listeners and clears the host.
 *
 * The original's vertical directions (up/down), separators config and
 * multi-item list are NOT modeled by the contract (single text) and were
 * dropped (noted in the port record — the "•" separator between the two
 * copies is kept for the loop rhythm).
 *
 * Architecture position: shared/reusable-ui/vanilla/team-task (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/team-task.css";
import { el } from "../docking/dom";
import type { MarqueeOptions } from "./context";

/** The original component's defaults (left, 50 px/s, pause on hover). */
const MARQUEE_DEFAULTS: MarqueeOptions = {
  speed: 50,
  direction: "left",
  pauseOnHover: true,
};

/** True when the user asked the system to minimize motion. */
function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Mount a scrolling marquee showing `text` inside `host`.
 * Returns a dispose function that stops the animation and clears the host.
 */
export function mountMarquee(
  text: string,
  host: HTMLElement,
  opts: Partial<MarqueeOptions> = {},
): () => void {
  const options: MarqueeOptions = { ...MARQUEE_DEFAULTS, ...opts };
  host.replaceChildren();

  // Static fallback: reduced motion or nothing to scroll — one
  // ellipsized line, no animation, nothing to clean up but the DOM.
  if (!text || prefersReducedMotion()) {
    const root = el("div", { class: "ttm-root" });
    root.appendChild(
      el("div", { class: "ttm-static", title: text }, [text || "—"]),
    );
    host.appendChild(root);
    return () => host.replaceChildren();
  }

  const root = el("div", { class: "ttm-root" });
  const track = el("div", { class: "ttm-track" });

  // ONE unit = the text + the separator; the track holds two copies so
  // translateX(-unitWidth) lands exactly on the second copy (seamless).
  const buildUnit = (): HTMLElement =>
    el("div", { class: "ttm-unit" }, [
      el("span", { class: "ttm-item" }, [text]),
      el("span", { class: "ttm-sep", "aria-hidden": "true" }, ["•"]),
    ]);
  track.append(buildUnit(), buildUnit());
  root.appendChild(track);
  host.appendChild(root);

  let raf = 0;
  let disposed = false;
  let paused = false;
  let last = 0;
  let offset = 0;
  let unitWidth = 0;

  const frame = (now: number): void => {
    if (disposed) return;
    if (last === 0) last = now;
    // clamp dt so a background tab's giant gap cannot teleport the text
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (unitWidth <= 0) unitWidth = track.scrollWidth / 2;
    if (!paused && unitWidth > 0 && options.speed > 0) {
      offset = (offset + options.speed * dt) % unitWidth;
      // left: 0 → -U  |  right: -U → 0 (both wrap seamlessly)
      const x = options.direction === "left" ? offset : unitWidth - offset;
      track.style.transform = `translateX(${-x}px)`;
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  const onEnter = (): void => {
    paused = true;
  };
  const onLeave = (): void => {
    paused = false;
  };
  if (options.pauseOnHover) {
    root.addEventListener("mouseenter", onEnter);
    root.addEventListener("mouseleave", onLeave);
  }

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    if (options.pauseOnHover) {
      root.removeEventListener("mouseenter", onEnter);
      root.removeEventListener("mouseleave", onLeave);
    }
    host.replaceChildren();
  };
}
