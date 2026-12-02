/**
 * Team Application — TeamTask Card Template
 * ================================================
 * The app's specialized TASK-CARD template for the reusable kanban +
 * gantt components (the house embedded-template pattern: the components
 * own structure + drag/geometry, the APP owns what a task looks like).
 * One task renders through the SAME template everywhere:
 *
 *   - KANBAN cards (host .kb-card-body — a column flex): a bold
 *     ellipsized title, the assignees' role badges (deduped), a meta row
 *     with the overlapping avatar stack + the day-range chip, and the
 *     long description as a MARQUEE.
 *   - GANTT bars (host .gt-bar-content — a 24px row flex, pointer-events
 *     none): a compact single-line variant (title + avatars + days) whose
 *     title is contrast-aware against the bar's data color.
 *
 * MARQUEE LEAK GUARD — mountMarquee's rAF loop runs until its dispose
 * runs, but the kanban/gantt re-render by replaceChildren (the old card
 * hosts are detached with NO dispose callback — an always-mounted marquee
 * would leak one rAF loop per re-rendered card). The template therefore:
 *   1. renders a STATIC ellipsized description first (no cost);
 *   2. lazily mounts the live marquee on the card's FIRST pointerenter;
 *   3. once mounted, a low-frequency watchdog interval checks
 *      `host.isConnected` and disposes the marquee (stopping its rAF)
 *      within ~1.5s of the card being detached by any re-render.
 *
 * Architecture position: application/team-app (application-specific UI
 * coordination; consumes the reusable team-task template contract).
 * Spec: docs/02-formal-architecture-specification.md §8.2 (UI Manager
 * connects actions to visual surfaces), §14; docs/01 §5.
 */

import { findTeamTask, hexLuminance, normalizeHexColor } from "@shared/domain-foundation";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import { createAvatarStack } from "@shared/reusable-ui/vanilla/team-task/avatar";
import { createBadge } from "@shared/reusable-ui/vanilla/team-task/badge";
import { mountMarquee } from "@shared/reusable-ui/vanilla/team-task/marquee";
import type {
  TaskRoleView,
  TeamTaskCardTemplate,
  TeamUserView,
} from "@shared/reusable-ui/vanilla/team-task/context";
import type { FoundationEngine } from "./foundation-engine";
import type { TeamTaskOperation, TeamTaskState } from "@shared/domain-foundation";
import "./team-task-template.css";

export interface TeamTaskTemplateDeps {
  /** The team-task foundation engine (the authoritative state). */
  tasks: FoundationEngine<TeamTaskState, TeamTaskOperation>;
}

/** How often the marquee watchdog checks for a detached card host (ms). */
const MARQUEE_WATCHDOG_MS = 1500;

/** Contrast-aware text color for a (data) background color. */
function contrastText(color: string): string {
  return hexLuminance(color) > 0.55 ? "#101014" : "#ffffff";
}

/** The day-range chip label: "D+3–9" (inclusive epoch days). */
function dayRangeLabel(startDay: number, endDay: number): string {
  return `D+${startDay}–${Math.max(endDay, startDay)}`;
}

export function createTeamTaskTemplate(deps: TeamTaskTemplateDeps): TeamTaskCardTemplate {
  const { tasks } = deps;

  const usersView = (): TeamUserView[] =>
    tasks.state.users.map((u) => ({ id: u.id, name: u.name, color: u.color, roleIds: [...u.roleIds] }));

  const rolesView = (): TaskRoleView[] =>
    tasks.state.roles.map((r) => ({ id: r.id, label: r.label, color: r.color }));

  const renderTask = (taskId: string, host: HTMLElement): void => {
    const task = findTeamTask(tasks.state, taskId);
    host.replaceChildren();
    if (!task) {
      host.appendChild(el("div", { class: "ttc-missing" }, [`Task ${taskId}`]));
      return;
    }

    const assignees = task.assigneeIds
      .map((id) => tasks.state.users.find((u) => u.id === id))
      .filter((u): u is NonNullable<typeof u> => u != null)
      .map((u) => ({ id: u.id, name: u.name, color: u.color, roleIds: [...u.roleIds] }));

    // the gantt's bar content host is a 24px horizontal strip with
    // pointer-events none — render the compact single-line variant there;
    // everything else (the kanban card body, future hosts) gets the
    // full stacked card
    const compact = host.classList.contains("gt-bar-content");

    if (compact) {
      const title = el("span", { class: "ttc-title ttc-title-compact" }, [task.title]);
      const barColor = normalizeHexColor(task.color) ?? task.color;
      title.style.color = contrastText(barColor);
      host.append(
        title,
        createAvatarStack(assignees, { size: 16, max: 3, showInitials: false }),
        el("span", { class: "ttc-days" }, [dayRangeLabel(task.startDay, task.endDay)]),
      );
      return;
    }

    // ---- full card (kanban) ----
    const title = el("div", { class: "ttc-title" }, [task.title]);

    // one badge per DISTINCT role across the assignees (first come)
    const badges = el("div", { class: "ttc-badges" });
    const seenRoles = new Set<string>();
    for (const assignee of assignees) {
      for (const roleId of assignee.roleIds) {
        if (seenRoles.has(roleId)) continue;
        seenRoles.add(roleId);
        const role = tasks.state.roles.find((r) => r.id === roleId);
        if (role) badges.appendChild(createBadge({ id: role.id, label: role.label, color: role.color }, { size: "sm" }));
      }
    }

    const meta = el("div", { class: "ttc-meta" });
    meta.appendChild(createAvatarStack(assignees, { size: 22, max: 4 }));
    meta.appendChild(el("span", { class: "ttc-days" }, [dayRangeLabel(task.startDay, task.endDay)]));

    // the description: a static ellipsized line first, upgraded to the
    // live marquee on the card's first hover (see the header — the lazy
    // mount + isConnected watchdog guarantee no leaked rAF loops)
    const marqueeSlot = el("div", { class: "ttc-marquee" });
    const preview = el("div", { class: "ttc-desc", title: task.description }, [task.description]);
    marqueeSlot.appendChild(preview);

    host.append(
      el("div", { class: "ttc-card" }, [title, badges, meta, marqueeSlot]),
    );

    let marqueeDispose: (() => void) | null = null;
    let watchdog: ReturnType<typeof setInterval> | null = null;
    const mountLiveMarquee = (): void => {
      if (marqueeDispose != null) return; // already live
      marqueeDispose = mountMarquee(task.description, marqueeSlot, { pauseOnHover: true });
      // watchdog: the kanban re-render detaches card hosts without any
      // dispose callback — poll isConnected and stop the marquee's rAF
      // loop shortly after the card leaves the document
      watchdog = setInterval(() => {
        if (!host.isConnected) {
          if (watchdog != null) clearInterval(watchdog);
          watchdog = null;
          marqueeDispose?.();
          marqueeDispose = null;
        }
      }, MARQUEE_WATCHDOG_MS);
    };
    host.addEventListener("pointerenter", mountLiveMarquee, { once: true });
  };

  return {
    renderTask,
    users: usersView,
    roles: rolesView,
  };
}
