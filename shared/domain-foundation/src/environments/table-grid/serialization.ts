/**
 * Table-Grid Domain Foundation — Serialization
 * ====================================================
 * JSON round-trip for the table state (mirrors the color / audio
 * environments). The app's document codec (if any) lives in the
 * application layer and builds on these types.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { normalizeTable } from "./normalization";
import { validateTable } from "./validation";
import type { TableState } from "./types";

/** Serialize to a JSON-safe value (deep clone of the plain state). */
export function tableToJson(state: TableState): unknown {
  return JSON.parse(JSON.stringify(state));
}

/** Parse + normalize + validate a JSON value into a fresh state. */
export function tableFromJson(value: unknown): { ok: true; state: TableState } | { ok: false; error: string } {
  try {
    const state = structuredClone(value) as TableState;
    if (state == null || !Array.isArray(state.columns) || !Array.isArray(state.rows)) {
      return { ok: false, error: "table: not a table state" };
    }
    normalizeTable(state);
    const err = validateTable(state);
    if (err) return { ok: false, error: `table: ${err.kind}` };
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: `table: ${e instanceof Error ? e.message : String(e)}` };
  }
}
