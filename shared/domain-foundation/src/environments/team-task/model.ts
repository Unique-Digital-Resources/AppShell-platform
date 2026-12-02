/**
 * Team-Task Domain Foundation — Model Helpers
 * ================================================
 * Pure constructors / finders / cloners over the team-task state (mirrors the
 * color environment's model.ts).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { TeamTask, TaskPhase, TaskRole, TeamTaskState, TeamUser } from "./types";

/** Create an empty team-task state. */
export function createTeamTaskState(): TeamTaskState {
  return { users: [], roles: [], phases: [], tasks: [], dayMarkers: {}, nextId: 0 };
}

/** Deep clone (JSON-safe model). */
export function cloneTeamTaskState(state: TeamTaskState): TeamTaskState {
  return structuredClone(state);
}

/** Find a team user by id. */
export function findTeamUser(state: TeamTaskState, id: string): TeamUser | null {
  return state.users.find((u) => u.id === id) ?? null;
}

/** Find a role by id. */
export function findTaskRole(state: TeamTaskState, id: string): TaskRole | null {
  return state.roles.find((r) => r.id === id) ?? null;
}

/** Find a phase by id. */
export function findTaskPhase(state: TeamTaskState, id: string): TaskPhase | null {
  return state.phases.find((p) => p.id === id) ?? null;
}

/** Find a task by id. */
export function findTeamTask(state: TeamTaskState, id: string): TeamTask | null {
  return state.tasks.find((t) => t.id === id) ?? null;
}

/** All tasks of one phase, ordered by `order` (ascending) — a NEW array of
 *  references (does not mutate the state's task array). */
export function tasksOfPhase(state: TeamTaskState, phaseId: string): TeamTask[] {
  return state.tasks.filter((t) => t.phaseId === phaseId).sort((a, b) => a.order - b.order);
}

/** Issue the next user id ("tu{n}") — bumps the counter. */
export function nextUserId(state: TeamTaskState): string {
  state.nextId += 1;
  return `tu${state.nextId}`;
}

/** Issue the next role id ("tr{n}") — bumps the counter. */
export function nextRoleId(state: TeamTaskState): string {
  state.nextId += 1;
  return `tr${state.nextId}`;
}

/** Issue the next phase id ("ph{n}") — bumps the counter. */
export function nextPhaseId(state: TeamTaskState): string {
  state.nextId += 1;
  return `ph${state.nextId}`;
}

/** Issue the next task id ("tk{n}") — bumps the counter. */
export function nextTaskId(state: TeamTaskState): string {
  state.nextId += 1;
  return `tk${state.nextId}`;
}

/** Extract the numeric suffix of "tu3"/"tr2"/"ph5"/"tk12" style ids
 *  (0 when absent). */
export function teamTaskIdCounter(id: string): number {
  const m = /^(?:tu|tr|ph|tk)(\d+)$/.exec(id);
  return m ? Number(m[1]) : 0;
}
