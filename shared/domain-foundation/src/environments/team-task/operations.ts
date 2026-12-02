/**
 * Team-Task Domain Foundation — Operations & Outcomes
 * ========================================================
 * Value-type structural operations for the team-task state, mirroring the
 * color `applyColorOperation` pipeline:
 *
 *   AddUser    {user}             — add a team user (an avatar)
 *   RemoveUser {id}               — delete a user (tasks' assignee refs to
 *                                   the user drop via normalization)
 *   UpdateUser {id, patch}        — patch a user's name / color / roles
 *   AddRole    {role}             — add a role (a badge)
 *   RemoveRole {id}               — delete a role (users' refs drop)
 *   AddPhase   {phase}            — add a phase (a gantt band)
 *   RemovePhase {id}              — delete a phase; its TASKS DROP WITH IT
 *                                   (undo restores both — normalization
 *                                   drops tasks whose phaseId no longer
 *                                   resolves)
 *   UpdatePhase {id, patch}       — patch a phase's label / color
 *   AddTask    {task}             — add a task (kanban + gantt + calendar)
 *   RemoveTask {id}               — delete a task
 *   UpdateTask {id, patch}        — patch any task field except the id
 *   MoveTask   {id, phaseId, order} — reposition a task inside a phase
 *                                   (order = the target position; the
 *                                   phase's orders renumber 0..n-1)
 *   SetDayMarker {day, iconId}    — set/clear a manual calendar day marker
 *                                   (iconId = null clears the day)
 *
 * Each operation:
 *   1. clones the state (candidate),
 *   2. mutates the candidate,
 *   3. normalizes (shared pass),
 *   4. validates (steady-state gate),
 *   5. on success commits + returns a TeamTaskOutcome with UndoData.
 *
 * Operations validate what normalization could only silently mangle or
 * drop (unparseable colors, unresolvable refs, bad priorities, non-finite
 * numbers); trimming / canonicalization / clamping / capping is left to
 * the shared normalization pass.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { cloneTeamTaskState, findTeamTask, findTaskPhase, findTeamUser } from "./model";
import { normalizeTeamTask } from "./normalization";
import { validateTeamTask } from "./validation";
import type { TeamTaskError } from "./error";
import type { TeamTask, TeamTaskState, TeamUser, TaskPhase, TaskRole } from "./types";
import { MAX_DAY_MARKER_ICON, MAX_TEAM_ROLES, MAX_TEAM_USERS, MAX_TASK_PHASES, MAX_TEAM_TASKS, TASK_PRIORITY_ORDER } from "./types";
import { normalizeHexColor } from "../color/types";

// ─── Operation union ─────────────────────────────────────────────────────────

export interface TeamTaskOperationAddUser {
  type: "AddUser";
  user: TeamUser;
}
export interface TeamTaskOperationRemoveUser {
  type: "RemoveUser";
  id: string;
}
/** Patchable user fields (the id is addressed separately). */
export interface TeamUserPatch {
  name?: string;
  color?: string;
  roleIds?: string[];
}
export interface TeamTaskOperationUpdateUser {
  type: "UpdateUser";
  id: string;
  patch: TeamUserPatch;
}
export interface TeamTaskOperationAddRole {
  type: "AddRole";
  role: TaskRole;
}
export interface TeamTaskOperationRemoveRole {
  type: "RemoveRole";
  id: string;
}
export interface TeamTaskOperationAddPhase {
  type: "AddPhase";
  phase: TaskPhase;
}
export interface TeamTaskOperationRemovePhase {
  type: "RemovePhase";
  id: string;
}
/** Patchable phase fields (the id is addressed separately). */
export interface TaskPhasePatch {
  label?: string;
  color?: string;
}
export interface TeamTaskOperationUpdatePhase {
  type: "UpdatePhase";
  id: string;
  patch: TaskPhasePatch;
}
export interface TeamTaskOperationAddTask {
  type: "AddTask";
  task: TeamTask;
}
export interface TeamTaskOperationRemoveTask {
  type: "RemoveTask";
  id: string;
}
/** Patchable task fields (every field except the id). */
export type TeamTaskPatch = Partial<Omit<TeamTask, "id">>;
export interface TeamTaskOperationUpdateTask {
  type: "UpdateTask";
  id: string;
  patch: TeamTaskPatch;
}
export interface TeamTaskOperationMoveTask {
  type: "MoveTask";
  id: string;
  /** The target phase (must exist). */
  phaseId: string;
  /** The target POSITION within the phase (0 first); the phase's orders
   *  renumber 0..n-1 after the move (others compact). */
  order: number;
}
export interface TeamTaskOperationSetDayMarker {
  type: "SetDayMarker";
  /** The epoch-day to mark. */
  day: number;
  /** The icon id to set (1–24 chars) or null to CLEAR the day's marker. */
  iconId: string | null;
}

export type TeamTaskOperation =
  | TeamTaskOperationAddUser
  | TeamTaskOperationRemoveUser
  | TeamTaskOperationUpdateUser
  | TeamTaskOperationAddRole
  | TeamTaskOperationRemoveRole
  | TeamTaskOperationAddPhase
  | TeamTaskOperationRemovePhase
  | TeamTaskOperationUpdatePhase
  | TeamTaskOperationAddTask
  | TeamTaskOperationRemoveTask
  | TeamTaskOperationUpdateTask
  | TeamTaskOperationMoveTask
  | TeamTaskOperationSetDayMarker;

// ─── Outcome ─────────────────────────────────────────────────────────────────

/** Inverse payload. `previousState` is a deep clone taken before apply. */
export interface TeamTaskUndoData {
  previousState: TeamTaskState;
  createdIds: string[];
}

export interface TeamTaskOutcome {
  /** Name for history entries, e.g. "team-task.AddTask". */
  name: string;
  /** Human label for toast/feedback. */
  label: string;
  undo: TeamTaskUndoData;
}

/** Commit a candidate state into `target` by replacing every field. */
function commitTeamTask(target: TeamTaskState, candidate: TeamTaskState): void {
  target.users = candidate.users;
  target.roles = candidate.roles;
  target.phases = candidate.phases;
  target.tasks = candidate.tasks;
  target.dayMarkers = candidate.dayMarkers;
  target.nextId = candidate.nextId;
}

/** Coerce a raw id: non-empty trimmed string of at most 64 chars. */
function validId(id: string): string | null {
  const v = String(id ?? "").trim();
  return v.length > 0 && v.length <= 64 ? v : null;
}

/** Coerce a display name: trimmed, non-empty, at most 120 chars. */
function validName(name: string): string | null {
  const v = String(name ?? "").trim();
  return v.length > 0 && v.length <= 120 ? v : null;
}

/**
 * Apply an operation to `state` in place.
 * On success returns a TeamTaskOutcome with UndoData; on failure returns a
 * TeamTaskError and leaves `state` untouched.
 */
export function applyTeamTaskOperation(
  state: TeamTaskState,
  op: TeamTaskOperation,
): { ok: true; outcome: TeamTaskOutcome } | { ok: false; error: TeamTaskError } {
  // Snapshot BEFORE mutation (for undo). Independent of `state`.
  const previousState = cloneTeamTaskState(state);

  // Operate on a candidate clone so failures leave the original untouched.
  const candidate = cloneTeamTaskState(state);

  const created: string[] = [];
  let name = "";
  let label = "";
  let error: TeamTaskError | null = null;

  switch (op.type) {
    case "AddUser": {
      const id = validId(op.user.id);
      if (id == null) {
        error = { kind: "InvalidState", message: "user id must be 1–64 chars" };
        break;
      }
      if (candidate.users.some((u) => u.id === id)) {
        error = { kind: "DuplicateId", id };
        break;
      }
      const userName = validName(op.user.name);
      if (userName == null) {
        error = { kind: "InvalidName", reason: "user name must be 1–120 chars (trimmed)" };
        break;
      }
      const color = normalizeHexColor(String(op.user.color ?? ""));
      if (color == null) {
        error = { kind: "InvalidColor", value: op.user.color };
        break;
      }
      if (candidate.users.length >= MAX_TEAM_USERS) {
        error = { kind: "LimitReached", what: "users" };
        break;
      }
      for (const roleId of op.user.roleIds ?? []) {
        if (!candidate.roles.some((r) => r.id === roleId)) {
          error = { kind: "RoleNotFound", id: roleId };
          break;
        }
      }
      if (error != null) break;
      candidate.users.push({
        ...structuredClone(op.user),
        id,
        name: userName,
        color,
      });
      created.push(id);
      name = "team-task.AddUser";
      label = `add user ${userName}`;
      break;
    }
    case "RemoveUser": {
      const before = candidate.users.length;
      candidate.users = candidate.users.filter((u) => u.id !== op.id);
      if (candidate.users.length === before) {
        error = { kind: "UserNotFound", id: op.id };
      } else {
        name = "team-task.RemoveUser";
        label = "remove user";
      }
      break;
    }
    case "UpdateUser": {
      const user = findTeamUser(candidate, op.id);
      if (!user) {
        error = { kind: "UserNotFound", id: op.id };
        break;
      }
      if (op.patch.name !== undefined) {
        const userName = validName(op.patch.name);
        if (userName == null) {
          error = { kind: "InvalidName", reason: "user name must be 1–120 chars (trimmed)" };
          break;
        }
        user.name = op.patch.name;
      }
      if (op.patch.color !== undefined) {
        const color = normalizeHexColor(String(op.patch.color ?? ""));
        if (color == null) {
          error = { kind: "InvalidColor", value: op.patch.color };
          break;
        }
        user.color = op.patch.color;
      }
      if (op.patch.roleIds !== undefined) {
        for (const roleId of op.patch.roleIds) {
          if (!candidate.roles.some((r) => r.id === roleId)) {
            error = { kind: "RoleNotFound", id: roleId };
            break;
          }
        }
        if (error != null) break;
        user.roleIds = [...op.patch.roleIds];
      }
      name = "team-task.UpdateUser";
      label = `update user ${user.name.trim()}`;
      break;
    }
    case "AddRole": {
      const id = validId(op.role.id);
      if (id == null) {
        error = { kind: "InvalidState", message: "role id must be 1–64 chars" };
        break;
      }
      if (candidate.roles.some((r) => r.id === id)) {
        error = { kind: "DuplicateId", id };
        break;
      }
      const roleLabel = validName(op.role.label);
      if (roleLabel == null) {
        error = { kind: "InvalidName", reason: "role label must be 1–120 chars (trimmed)" };
        break;
      }
      const color = normalizeHexColor(String(op.role.color ?? ""));
      if (color == null) {
        error = { kind: "InvalidColor", value: op.role.color };
        break;
      }
      if (candidate.roles.length >= MAX_TEAM_ROLES) {
        error = { kind: "LimitReached", what: "roles" };
        break;
      }
      candidate.roles.push({
        ...structuredClone(op.role),
        id,
        label: roleLabel,
        color,
      });
      created.push(id);
      name = "team-task.AddRole";
      label = `add role ${roleLabel}`;
      break;
    }
    case "RemoveRole": {
      const before = candidate.roles.length;
      candidate.roles = candidate.roles.filter((r) => r.id !== op.id);
      if (candidate.roles.length === before) {
        error = { kind: "RoleNotFound", id: op.id };
      } else {
        name = "team-task.RemoveRole";
        label = "remove role";
      }
      break;
    }
    case "AddPhase": {
      const id = validId(op.phase.id);
      if (id == null) {
        error = { kind: "InvalidState", message: "phase id must be 1–64 chars" };
        break;
      }
      if (candidate.phases.some((p) => p.id === id)) {
        error = { kind: "DuplicateId", id };
        break;
      }
      const phaseLabel = validName(op.phase.label);
      if (phaseLabel == null) {
        error = { kind: "InvalidName", reason: "phase label must be 1–120 chars (trimmed)" };
        break;
      }
      const color = normalizeHexColor(String(op.phase.color ?? ""));
      if (color == null) {
        error = { kind: "InvalidColor", value: op.phase.color };
        break;
      }
      if (candidate.phases.length >= MAX_TASK_PHASES) {
        error = { kind: "LimitReached", what: "phases" };
        break;
      }
      candidate.phases.push({
        ...structuredClone(op.phase),
        id,
        label: phaseLabel,
        color,
      });
      created.push(id);
      name = "team-task.AddPhase";
      label = `add phase ${phaseLabel}`;
      break;
    }
    case "RemovePhase": {
      const before = candidate.phases.length;
      candidate.phases = candidate.phases.filter((p) => p.id !== op.id);
      if (candidate.phases.length === before) {
        error = { kind: "PhaseNotFound", id: op.id };
      } else {
        // tasks of the removed phase drop via normalization (undo restores)
        name = "team-task.RemovePhase";
        label = "remove phase (and its tasks)";
      }
      break;
    }
    case "UpdatePhase": {
      const phase = findTaskPhase(candidate, op.id);
      if (!phase) {
        error = { kind: "PhaseNotFound", id: op.id };
        break;
      }
      if (op.patch.label !== undefined) {
        const phaseLabel = validName(op.patch.label);
        if (phaseLabel == null) {
          error = { kind: "InvalidName", reason: "phase label must be 1–120 chars (trimmed)" };
          break;
        }
        phase.label = op.patch.label;
      }
      if (op.patch.color !== undefined) {
        const color = normalizeHexColor(String(op.patch.color ?? ""));
        if (color == null) {
          error = { kind: "InvalidColor", value: op.patch.color };
          break;
        }
        phase.color = op.patch.color;
      }
      name = "team-task.UpdatePhase";
      label = `update phase ${phase.label.trim()}`;
      break;
    }
    case "AddTask": {
      const id = validId(op.task.id);
      if (id == null) {
        error = { kind: "InvalidState", message: "task id must be 1–64 chars" };
        break;
      }
      if (candidate.tasks.some((t) => t.id === id)) {
        error = { kind: "DuplicateId", id };
        break;
      }
      const title = validName(op.task.title);
      if (title == null) {
        error = { kind: "InvalidName", reason: "task title must be 1–120 chars (trimmed)" };
        break;
      }
      const color = normalizeHexColor(String(op.task.color ?? ""));
      if (color == null) {
        error = { kind: "InvalidColor", value: op.task.color };
        break;
      }
      if (!TASK_PRIORITY_ORDER.includes(op.task.priority)) {
        error = { kind: "InvalidPriority", value: String(op.task.priority) };
        break;
      }
      if (!findTaskPhase(candidate, String(op.task.phaseId ?? ""))) {
        error = { kind: "PhaseNotFound", id: op.task.phaseId };
        break;
      }
      for (const assigneeId of op.task.assigneeIds ?? []) {
        if (!candidate.users.some((u) => u.id === assigneeId)) {
          error = { kind: "UserNotFound", id: assigneeId };
          break;
        }
      }
      if (error != null) break;
      if (
        !Number.isFinite(op.task.order) ||
        !Number.isFinite(op.task.startDay) ||
        !Number.isFinite(op.task.endDay)
      ) {
        error = { kind: "InvalidState", message: "task order/startDay/endDay must be finite numbers" };
        break;
      }
      if (candidate.tasks.length >= MAX_TEAM_TASKS) {
        error = { kind: "LimitReached", what: "tasks" };
        break;
      }
      candidate.tasks.push({
        ...structuredClone(op.task),
        id,
        title,
        color,
      });
      created.push(id);
      name = "team-task.AddTask";
      label = `add task ${title}`;
      break;
    }
    case "RemoveTask": {
      const before = candidate.tasks.length;
      candidate.tasks = candidate.tasks.filter((t) => t.id !== op.id);
      if (candidate.tasks.length === before) {
        error = { kind: "TaskNotFound", id: op.id };
      } else {
        name = "team-task.RemoveTask";
        label = "remove task";
      }
      break;
    }
    case "UpdateTask": {
      const task = findTeamTask(candidate, op.id);
      if (!task) {
        error = { kind: "TaskNotFound", id: op.id };
        break;
      }
      const patch = op.patch;
      if (patch.title !== undefined) {
        const title = validName(patch.title);
        if (title == null) {
          error = { kind: "InvalidName", reason: "task title must be 1–120 chars (trimmed)" };
          break;
        }
        task.title = patch.title;
      }
      if (patch.color !== undefined) {
        const color = normalizeHexColor(String(patch.color ?? ""));
        if (color == null) {
          error = { kind: "InvalidColor", value: patch.color };
          break;
        }
        task.color = patch.color;
      }
      if (patch.priority !== undefined && !TASK_PRIORITY_ORDER.includes(patch.priority)) {
        error = { kind: "InvalidPriority", value: String(patch.priority) };
        break;
      }
      if (patch.phaseId !== undefined && !findTaskPhase(candidate, patch.phaseId)) {
        error = { kind: "PhaseNotFound", id: patch.phaseId };
        break;
      }
      if (patch.assigneeIds !== undefined) {
        for (const assigneeId of patch.assigneeIds) {
          if (!candidate.users.some((u) => u.id === assigneeId)) {
            error = { kind: "UserNotFound", id: assigneeId };
            break;
          }
        }
        if (error != null) break;
      }
      if (
        (patch.order !== undefined && !Number.isFinite(patch.order)) ||
        (patch.startDay !== undefined && !Number.isFinite(patch.startDay)) ||
        (patch.endDay !== undefined && !Number.isFinite(patch.endDay))
      ) {
        error = { kind: "InvalidState", message: "task order/startDay/endDay must be finite numbers" };
        break;
      }
      // apply the validated fields verbatim; normalization trims/clamps
      if (patch.description !== undefined) task.description = patch.description;
      if (patch.priority !== undefined) task.priority = patch.priority;
      if (patch.phaseId !== undefined) task.phaseId = patch.phaseId;
      if (patch.assigneeIds !== undefined) task.assigneeIds = [...patch.assigneeIds];
      if (patch.order !== undefined) task.order = patch.order;
      if (patch.startDay !== undefined) task.startDay = patch.startDay;
      if (patch.endDay !== undefined) task.endDay = patch.endDay;
      name = "team-task.UpdateTask";
      label = `update task ${task.title.trim()}`;
      break;
    }
    case "MoveTask": {
      const task = findTeamTask(candidate, op.id);
      if (!task) {
        error = { kind: "TaskNotFound", id: op.id };
        break;
      }
      if (!findTaskPhase(candidate, op.phaseId)) {
        error = { kind: "PhaseNotFound", id: op.phaseId };
        break;
      }
      if (!Number.isFinite(op.order)) {
        error = { kind: "InvalidState", message: "order must be a finite number" };
        break;
      }
      // Splice-based reposition: remove the task, insert it at the target
      // position within the target phase, then renumber that phase's
      // orders 0..n-1 (others compact). The array order of `tasks` is the
      // creation order and stays untouched — the `order` field is the
      // authoritative position within a phase.
      const others = candidate.tasks.filter((t) => t.id !== op.id);
      const inPhase = others
        .filter((t) => t.phaseId === op.phaseId)
        .sort((a, b) => a.order - b.order); // stable: ties keep array order
      const insertAt = Math.max(0, Math.min(Math.floor(op.order), inPhase.length));
      task.phaseId = op.phaseId;
      inPhase.splice(insertAt, 0, task);
      inPhase.forEach((t, i) => {
        t.order = i;
      });
      name = "team-task.MoveTask";
      label = "move task";
      break;
    }
    case "SetDayMarker": {
      if (!Number.isInteger(op.day)) {
        error = { kind: "InvalidState", message: "day must be an integer epoch-day" };
        break;
      }
      const key = String(op.day);
      if (op.iconId == null) {
        delete candidate.dayMarkers[key];
        name = "team-task.SetDayMarker";
        label = "clear day marker";
      } else {
        const icon = String(op.iconId).trim();
        if (icon.length === 0 || icon.length > MAX_DAY_MARKER_ICON) {
          error = { kind: "InvalidState", message: "icon id must be 1–24 chars" };
          break;
        }
        candidate.dayMarkers[key] = icon;
        name = "team-task.SetDayMarker";
        label = `mark day ${op.day}`;
      }
      break;
    }
  }

  if (error == null) {
    normalizeTeamTask(candidate);
    error = validateTeamTask(candidate);
  }
  if (error != null) {
    return { ok: false, error };
  }

  commitTeamTask(state, candidate);
  return {
    ok: true,
    outcome: { name, label, undo: { previousState, createdIds: created } },
  };
}
