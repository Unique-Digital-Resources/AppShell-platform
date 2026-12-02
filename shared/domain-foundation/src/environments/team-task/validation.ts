/**
 * Team-Task Domain Foundation — Validation
 * ==============================================
 * Steady-state gate after normalization (mirrors the other environments):
 * unique ids, resolvable refs (phaseId / assigneeIds / roleIds),
 * priorities within TASK_PRIORITY_ORDER, valid day ranges, and a nextId
 * that covers every parsed id number (so the next issued id never
 * collides).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { TeamTaskState } from "./types";
import { TASK_PRIORITY_ORDER } from "./types";
import { isValidHexColor } from "../color/types";
import type { TeamTaskError } from "./error";
import { teamTaskIdCounter } from "./model";

/** Validate a NORMALIZED team-task state. Returns the first error or null. */
export function validateTeamTask(state: TeamTaskState): TeamTaskError | null {
  const roleIds = new Set<string>();
  for (const role of state.roles) {
    if (roleIds.has(role.id)) return { kind: "DuplicateId", id: role.id };
    roleIds.add(role.id);
    if (role.label.length === 0 || role.label.length > 120) {
      return { kind: "InvalidName", reason: `role "${role.id}" label must be 1–120 chars` };
    }
    if (!isValidHexColor(role.color)) return { kind: "InvalidColor", value: role.color };
  }

  const phaseIds = new Set<string>();
  for (const phase of state.phases) {
    if (phaseIds.has(phase.id)) return { kind: "DuplicateId", id: phase.id };
    phaseIds.add(phase.id);
    if (phase.label.length === 0 || phase.label.length > 120) {
      return { kind: "InvalidName", reason: `phase "${phase.id}" label must be 1–120 chars` };
    }
    if (!isValidHexColor(phase.color)) return { kind: "InvalidColor", value: phase.color };
  }

  const userIds = new Set<string>();
  for (const user of state.users) {
    if (userIds.has(user.id)) return { kind: "DuplicateId", id: user.id };
    userIds.add(user.id);
    if (user.name.length === 0 || user.name.length > 120) {
      return { kind: "InvalidName", reason: `user "${user.id}" name must be 1–120 chars` };
    }
    if (!isValidHexColor(user.color)) return { kind: "InvalidColor", value: user.color };
    const seenRoles = new Set<string>();
    for (const roleId of user.roleIds) {
      if (!roleIds.has(roleId)) return { kind: "RoleNotFound", id: roleId };
      if (seenRoles.has(roleId)) {
        return { kind: "InvalidState", message: `user "${user.id}" lists role "${roleId}" twice` };
      }
      seenRoles.add(roleId);
    }
  }

  const taskIds = new Set<string>();
  for (const task of state.tasks) {
    if (taskIds.has(task.id)) return { kind: "DuplicateId", id: task.id };
    taskIds.add(task.id);
    if (task.title.length === 0 || task.title.length > 120) {
      return { kind: "InvalidName", reason: `task "${task.id}" title must be 1–120 chars` };
    }
    if (!isValidHexColor(task.color)) return { kind: "InvalidColor", value: task.color };
    if (!TASK_PRIORITY_ORDER.includes(task.priority)) {
      return { kind: "InvalidPriority", value: String(task.priority) };
    }
    if (!phaseIds.has(task.phaseId)) return { kind: "PhaseNotFound", id: task.phaseId };
    if (!Number.isInteger(task.order) || task.order < 0) {
      return { kind: "InvalidState", message: `task "${task.id}" order must be a non-negative integer` };
    }
    if (!Number.isInteger(task.startDay) || !Number.isInteger(task.endDay) || task.endDay < task.startDay) {
      return {
        kind: "InvalidState",
        message: `task "${task.id}" needs integer days with endDay >= startDay`,
      };
    }
    const seenAssignees = new Set<string>();
    for (const assigneeId of task.assigneeIds) {
      if (!userIds.has(assigneeId)) return { kind: "UserNotFound", id: assigneeId };
      if (seenAssignees.has(assigneeId)) {
        return { kind: "InvalidState", message: `task "${task.id}" lists assignee "${assigneeId}" twice` };
      }
      seenAssignees.add(assigneeId);
    }
  }

  if (!Number.isFinite(state.nextId) || state.nextId < 0) {
    return { kind: "InvalidState", message: "nextId must be a non-negative integer" };
  }
  let maxId = 0;
  for (const role of state.roles) maxId = Math.max(maxId, teamTaskIdCounter(role.id));
  for (const phase of state.phases) maxId = Math.max(maxId, teamTaskIdCounter(phase.id));
  for (const user of state.users) maxId = Math.max(maxId, teamTaskIdCounter(user.id));
  for (const task of state.tasks) maxId = Math.max(maxId, teamTaskIdCounter(task.id));
  if (Math.floor(state.nextId) < maxId) {
    return { kind: "InvalidState", message: `nextId (${state.nextId}) must cover every parsed id (max ${maxId})` };
  }
  return null;
}
