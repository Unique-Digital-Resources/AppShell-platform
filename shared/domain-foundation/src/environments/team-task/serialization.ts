/**
 * Team-Task Domain Foundation — Serialization
 * ==================================================
 * JSON round-trip for the team-task state (mirrors the color / audio
 * environments). The app's document codec (if any) lives in the
 * application layer and builds on these types.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { normalizeTeamTask } from "./normalization";
import { validateTeamTask } from "./validation";
import type { TeamTaskState } from "./types";

/** Serialize to a JSON-safe value (deep clone of the plain state). */
export function teamTaskToJson(state: TeamTaskState): unknown {
  return JSON.parse(JSON.stringify(state));
}

/** Parse + normalize + validate a JSON value into a fresh state. */
export function teamTaskFromJson(value: unknown): { ok: true; state: TeamTaskState } | { ok: false; error: string } {
  try {
    const state = structuredClone(value) as TeamTaskState;
    if (
      state == null ||
      !Array.isArray(state.users) ||
      !Array.isArray(state.roles) ||
      !Array.isArray(state.phases) ||
      !Array.isArray(state.tasks)
    ) {
      return { ok: false, error: "team-task: not a team-task state" };
    }
    normalizeTeamTask(state);
    const err = validateTeamTask(state);
    if (err) return { ok: false, error: `team-task: ${err.kind}` };
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: `team-task: ${e instanceof Error ? e.message : String(e)}` };
  }
}
