/**
 * Reusable UI (vanilla) — TeamTask BADGE
 * =======================================
 * The TEAM-TASK badge building block, ported from the original platform
 * repo's single-file Badge component
 * (ui-components-clone/src/lib/components/badge/badge.ts):
 *
 *   - a pill (border-radius 999px) with the original's size metrics
 *     (sm 18px / md 22px / lg 28px heights, 9/11/13px fonts) and a
 *     leading DOT that picks up the text color (currentColor);
 *   - the color is derived from the ROLE's data color instead of the
 *     original's fixed semantic variants (success/warning/…):
 *       solid   — role color fill + contrast-aware label,
 *       soft    — role-color tinted fill + role-color label/border
 *                 (color-mix, like the original's variant borders),
 *       outline — transparent fill + role-color border and label.
 *
 * The original's removable (× button) and icon props are NOT modeled by
 * TaskRoleView and were dropped (noted in the port record). Pure factory
 * — no listeners, no dispose needed.
 *
 * Architecture position: shared/reusable-ui/vanilla/team-task (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/team-task.css";
import { hexLuminance, normalizeHexColor } from "@shared/domain-foundation";
import { el, cls } from "../docking/dom";
import type { BadgeOptions, TaskRoleView } from "./context";

/** The original component's default size; variant defaults to "soft"
 * (the closest colored look to the original's tinted variant pills). */
const BADGE_DEFAULTS: BadgeOptions = {
  size: "md",
  variant: "soft",
};

/** Contrast-aware text color for a (data) background color. */
function contrastText(color: string): string {
  return hexLuminance(color) > 0.55 ? "#101014" : "#ffffff";
}

/**
 * Create ONE role badge: a colored pill whose fill/border/label follow
 * the requested variant, all derived from `role.color` (data-driven
 * inline styles — the theme only supplies the neutral fallbacks).
 */
export function createBadge(
  role: TaskRoleView,
  opts: Partial<BadgeOptions> = {},
): HTMLElement {
  const options: BadgeOptions = { ...BADGE_DEFAULTS, ...opts };
  const color = normalizeHexColor(role.color) ?? role.color;

  const node = el("span", {
    class: cls("ttb-badge", `ttb-${options.size}`, `ttb-${options.variant}`),
    "data-role-id": role.id,
    title: role.label,
  });

  // the leading dot (currentColor → matches the variant's label color)
  node.appendChild(el("span", { class: "ttb-dot", "aria-hidden": "true" }));
  node.appendChild(el("span", { class: "ttb-label" }, [role.label]));

  // variant paint — every color here comes from the ROLE data
  if (options.variant === "solid") {
    node.style.background = color;
    node.style.color = contrastText(color);
  } else if (options.variant === "soft") {
    node.style.background = `color-mix(in srgb, ${color} 16%, transparent)`;
    node.style.color = color;
    node.style.borderColor = `color-mix(in srgb, ${color} 45%, transparent)`;
  } else {
    // outline
    node.style.color = color;
    node.style.borderColor = color;
  }
  return node;
}
