/**
 * Reusable UI (vanilla) — TeamTask AVATAR
 * ========================================
 * The TEAM-TASK avatar building block, ported from the original platform
 * repo's single-file Avatar component
 * (ui-components-clone/src/lib/components/avatar/avatar.ts):
 *
 *   - one avatar = a colored disc (background = the USER's stable color)
 *     with the user's INITIALS on top (derived from the name: single word
 *     → first two chars, multi-word → first letters of first + last word);
 *   - circular (default) or rounded-square shape (the original's
 *     "circle"/"rounded" — "square" was dropped, the context models two);
 *   - the initials color is CONTRAST-AWARE against the user color (the
 *     domain's hexLuminance, same 0.55 threshold as the swatch grid);
 *   - `createAvatarStack` reproduces the original's GROUPING look:
 *     overlapping discs (negative margins, size-proportional), a ring in
 *     the hosting surface color, and a "+N" overflow chip when `max`
 *     caps the visible count.
 *
 * Status dots / image srcs from the original are NOT modeled by
 * TeamUserView and were dropped (noted in the port record).
 *
 * Architecture position: shared/reusable-ui/vanilla/team-task (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/team-task.css";
import { hexLuminance, normalizeHexColor } from "@shared/domain-foundation";
import { el, cls } from "../docking/dom";
import type { AvatarOptions, TeamUserView } from "./context";

/** The original component's defaults (size "md" = 36px, circle, initials). */
const AVATAR_DEFAULTS: AvatarOptions = {
  size: 36,
  shape: "circle",
  showInitials: true,
};

/** Options for the stack variant: the avatar options + the visible cap. */
export type AvatarStackOptions = Partial<AvatarOptions> & { max?: number };

/** The original's getInitials: "Ada Lovelace" → "AL", "Plato" → "PL". */
function initialsOf(name: string): string {
  if (!name.trim()) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Contrast-aware text color for a (data) background color. */
function contrastText(color: string): string {
  return hexLuminance(color) > 0.55 ? "#101014" : "#ffffff";
}

/** Apply the size-proportional geometry every avatar box shares. */
function applyBox(node: HTMLElement, opts: AvatarOptions): void {
  node.style.width = `${opts.size}px`;
  node.style.height = `${opts.size}px`;
  node.style.fontSize = `${Math.max(8, Math.round(opts.size * 0.32))}px`;
  if (opts.shape === "rounded") {
    // size-proportional corner radius (the original's 8px on 36px ≈ 22%)
    node.style.setProperty("--tta-r", `${Math.max(4, Math.round(opts.size * 0.22))}px`);
  }
}

/**
 * Create ONE user avatar. Pure factory: builds and returns the element
 * (no mount/dispose needed — no listeners are attached).
 */
export function createAvatar(
  user: TeamUserView,
  opts: Partial<AvatarOptions> = {},
): HTMLElement {
  const options: AvatarOptions = { ...AVATAR_DEFAULTS, ...opts };
  const color = normalizeHexColor(user.color) ?? user.color;

  const node = el("div", {
    class: cls("tta-avatar", options.shape === "rounded" && "tta-rounded"),
    "data-user-id": user.id,
    title: user.name,
    role: "img",
    "aria-label": user.name,
  });
  applyBox(node, options);
  node.style.background = color;
  if (options.showInitials) {
    node.style.color = contrastText(color);
    node.append(initialsOf(user.name));
  }
  return node;
}

/**
 * Create an OVERLAPPING avatar stack (the original's grouping mode):
 * negative-margin discs with a surface ring, capped at `max` visible
 * avatars with a "+N" overflow chip. The stack carries one combined
 * accessible label; the individual discs are decorative.
 */
export function createAvatarStack(
  users: TeamUserView[],
  opts: AvatarStackOptions = {},
): HTMLElement {
  const options: AvatarOptions = { ...AVATAR_DEFAULTS, ...opts };
  const max = opts.max ?? 0;

  const stack = el("div", { class: "tta-stack", role: "img" });
  // the original's -8px overlap on 36px discs ≈ 22% of the size
  stack.style.setProperty(
    "--tta-overlap",
    `-${Math.max(4, Math.round(options.size * 0.22))}px`,
  );

  let shown = users;
  let overflow = 0;
  if (max > 0 && users.length > max) {
    overflow = users.length - max;
    shown = users.slice(0, max);
  }

  const names: string[] = [];
  for (const user of shown) {
    names.push(user.name);
    const disc = createAvatar(user, options);
    // the stack's combined label speaks for the group
    disc.removeAttribute("role");
    disc.removeAttribute("aria-label");
    disc.setAttribute("aria-hidden", "true");
    stack.appendChild(disc);
  }

  if (overflow > 0) {
    const chip = el("div", {
      class: cls("tta-avatar", "tta-overflow", options.shape === "rounded" && "tta-rounded"),
      "aria-hidden": "true",
      title: `${overflow} more`,
    }, [`+${overflow}`]);
    applyBox(chip, options);
    stack.appendChild(chip);
  }

  stack.setAttribute(
    "aria-label",
    `Team: ${names.length > 0 ? names.join(", ") : "no members"}` +
      (overflow > 0 ? `, plus ${overflow} more` : ""),
  );
  return stack;
}
