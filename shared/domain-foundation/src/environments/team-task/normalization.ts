/**
 * Team-Task Domain Foundation — Normalization
 * ==================================================
 * Deterministic pass (mirrors the other environments): makes any
 * candidate state well-formed without changing meaning.
 *
 *   - ids coerced (trimmed, 1–64 chars; duplicates drop, first wins);
 *   - names / labels / titles trimmed + capped at 120 (empty falls back
 *     to the entity id), descriptions trimmed + capped at
 *     MAX_TASK_DESCRIPTION;
 *   - hex colors canonicalized to "#rrggbb" lowercase (unparseable
 *     colors fall back to a neutral "#808080" — the entity is NOT
 *     dropped; operations reject unparseable colors up front, so this
 *     only guards parsed states);
 *   - invalid priorities coerce to "medium";
 *   - day ranges clamped (integers; endDay >= startDay);
 *   - unresolvable refs drop: user roleIds and task assigneeIds that
 *     don't resolve are removed; TASKS whose phaseId doesn't resolve
 *     DROP WITH THE PHASE (the RemovePhase semantic — a task must live
 *     in a phase; undo restores both);
 *   - per-phase orders compacted to 0..n-1 (stable sort by current
 *     order — relative order preserved);
 *   - arrays capped at the MAX_* constants (first entries win);
 *   - nextId raised above every parsed tu/tr/ph/tk id.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { TaskPhase, TaskPriority, TaskRole, TeamTask, TeamTaskState, TeamUser } from "./types";
import { MAX_DAY_MARKER_ICON, MAX_DAY_MARKERS, MAX_TEAM_ROLES, MAX_TEAM_USERS, MAX_TASK_DESCRIPTION, MAX_TASK_PHASES, MAX_TEAM_TASKS, TASK_PRIORITY_ORDER } from "./types";
import { normalizeHexColor } from "../color/types";
import { teamTaskIdCounter } from "./model";

/** Coerce a raw id (null when unusable). */
function coerceId(raw: unknown): string | null {
  const id = String(raw ?? "").trim();
  return id.length > 0 && id.length <= 64 ? id : null;
}

/** Coerce a display name: trimmed, capped at 120, fallback = the id. */
function coerceName(raw: unknown, id: string): string {
  return String(raw ?? "").trim().slice(0, 120) || id;
}

/** Canonical hex or the neutral fallback. */
function coerceColor(raw: unknown): string {
  return normalizeHexColor(String(raw ?? "")) ?? "#808080";
}

/** Normalize the roles (deduped, capped). */
function normalizeRoles(roles: TaskRole[] | undefined | null): TaskRole[] {
  const seen = new Set<string>();
  const out: TaskRole[] = [];
  for (const role of roles ?? []) {
    const id = coerceId(role?.id);
    if (id == null || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label: coerceName(role?.label, id), color: coerceColor(role?.color) });
    if (out.length >= MAX_TEAM_ROLES) break;
  }
  return out;
}

/** Normalize the phases (deduped, capped). */
function normalizePhases(phases: TaskPhase[] | undefined | null): TaskPhase[] {
  const seen = new Set<string>();
  const out: TaskPhase[] = [];
  for (const phase of phases ?? []) {
    const id = coerceId(phase?.id);
    if (id == null || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label: coerceName(phase?.label, id), color: coerceColor(phase?.color) });
    if (out.length >= MAX_TASK_PHASES) break;
  }
  return out;
}

/** Normalize the users against the surviving roles. */
function normalizeUsers(users: TeamUser[] | undefined | null, roleIds: ReadonlySet<string>): TeamUser[] {
  const seen = new Set<string>();
  const out: TeamUser[] = [];
  for (const user of users ?? []) {
    const id = coerceId(user?.id);
    if (id == null || seen.has(id)) continue;
    seen.add(id);
    const kept: string[] = [];
    for (const roleId of Array.isArray(user?.roleIds) ? user.roleIds : []) {
      const rid = String(roleId ?? "").trim();
      if (rid.length > 0 && roleIds.has(rid) && !kept.includes(rid)) kept.push(rid);
    }
    out.push({ id, name: coerceName(user?.name, id), color: coerceColor(user?.color), roleIds: kept });
    if (out.length >= MAX_TEAM_USERS) break;
  }
  return out;
}

/** Normalize the tasks against the surviving phases/users, then compact
 *  the per-phase orders 0..n-1 (stable). */
function normalizeTasks(
  tasks: TeamTask[] | undefined | null,
  phaseIds: ReadonlySet<string>,
  userIds: ReadonlySet<string>,
): TeamTask[] {
  const seen = new Set<string>();
  const out: TeamTask[] = [];
  for (const task of tasks ?? []) {
    const id = coerceId(task?.id);
    if (id == null || seen.has(id)) continue;
    const phaseId = String(task?.phaseId ?? "").trim();
    if (!phaseIds.has(phaseId)) continue; // phase gone → task drops with it
    seen.add(id);
    const priority: TaskPriority = TASK_PRIORITY_ORDER.includes(task?.priority) ? task.priority : "medium";
    const startDay = Number.isFinite(task?.startDay) ? Math.floor(task.startDay) : 0;
    const endDayRaw = Number.isFinite(task?.endDay) ? Math.floor(task.endDay) : startDay;
    const assigneeIds: string[] = [];
    for (const assigneeId of Array.isArray(task?.assigneeIds) ? task.assigneeIds : []) {
      const aid = String(assigneeId ?? "").trim();
      if (aid.length > 0 && userIds.has(aid) && !assigneeIds.includes(aid)) assigneeIds.push(aid);
    }
    out.push({
      id,
      title: coerceName(task?.title, id),
      description: String(task?.description ?? "").trim().slice(0, MAX_TASK_DESCRIPTION),
      priority,
      phaseId,
      order: Number.isFinite(task?.order) ? Math.floor(task.order) : 0,
      startDay,
      endDay: Math.max(startDay, endDayRaw),
      assigneeIds,
      color: coerceColor(task?.color),
    });
    if (out.length >= MAX_TEAM_TASKS) break;
  }
  // compact per-phase orders 0..n-1 (stable: ties keep array order)
  const byPhase = new Map<string, TeamTask[]>();
  for (const task of out) {
    const list = byPhase.get(task.phaseId) ?? [];
    list.push(task);
    byPhase.set(task.phaseId, list);
  }
  for (const list of byPhase.values()) {
    list.sort((a, b) => a.order - b.order);
    list.forEach((task, i) => {
      task.order = i;
    });
  }
  return out;
}

/** Normalize the manual day markers: keys must be integer epoch-day
 *  strings, values trimmed 1–24 char icon ids; capped. */
function normalizeDayMarkers(markers: Record<string, string> | undefined | null): Record<string, string> {
  const out: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(markers ?? {})) {
    if (count >= MAX_DAY_MARKERS) break;
    if (!/^-?\d+$/.test(key)) continue;
    const icon = String(value ?? "").trim();
    if (icon.length === 0 || icon.length > MAX_DAY_MARKER_ICON) continue;
    out[key] = icon;
    count += 1;
  }
  return out;
}

/** In-place normalization (idempotent by construction). */
export function normalizeTeamTask(state: TeamTaskState): void {
  state.roles = normalizeRoles(state.roles);
  state.phases = normalizePhases(state.phases);
  state.users = normalizeUsers(state.users, new Set(state.roles.map((r) => r.id)));
  state.tasks = normalizeTasks(
    state.tasks,
    new Set(state.phases.map((p) => p.id)),
    new Set(state.users.map((u) => u.id)),
  );
  state.dayMarkers = normalizeDayMarkers(state.dayMarkers);

  let maxId = Number.isFinite(state.nextId) ? Math.floor(state.nextId) : 0;
  for (const role of state.roles) maxId = Math.max(maxId, teamTaskIdCounter(role.id));
  for (const phase of state.phases) maxId = Math.max(maxId, teamTaskIdCounter(phase.id));
  for (const user of state.users) maxId = Math.max(maxId, teamTaskIdCounter(user.id));
  for (const task of state.tasks) maxId = Math.max(maxId, teamTaskIdCounter(task.id));
  state.nextId = Math.max(0, maxId);
}
