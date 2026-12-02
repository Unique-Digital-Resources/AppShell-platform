/**
 * Color Domain Foundation — Serialization
 * ===========================================
 * JSON round-trip for the color state (mirrors the audio / node-graph
 * environments). The app's document codec ([colors] section) lives in the
 * application layer and builds on these types.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { normalizeColor } from "./normalization";
import { validateColor } from "./validation";
import type { ColorState } from "./types";

/** Serialize to a JSON-safe value (deep clone of the plain state). */
export function colorToJson(state: ColorState): unknown {
  return JSON.parse(JSON.stringify(state));
}

/** Parse + normalize + validate a JSON value into a fresh state. */
export function colorFromJson(value: unknown): { ok: true; state: ColorState } | { ok: false; error: string } {
  try {
    const state = structuredClone(value) as ColorState;
    if (state == null || !Array.isArray(state.palettes)) {
      return { ok: false, error: "color: not a color state" };
    }
    normalizeColor(state);
    const err = validateColor(state);
    if (err) return { ok: false, error: `color: ${err.kind}` };
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: `color: ${e instanceof Error ? e.message : String(e)}` };
  }
}
