/**
 * Geo Domain Foundation — Serialization
 * ============================================
 * JSON round-trip for the geo state (mirrors the color / audio
 * environments) — the MUTABLE part only (the region tree is generated
 * static data). The app's document codec (if any) lives in the
 * application layer and builds on these types.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { normalizeGeo } from "./normalization";
import { validateGeo } from "./validation";
import type { GeoState } from "./types";

/** Serialize to a JSON-safe value (deep clone of the plain state). */
export function geoToJson(state: GeoState): unknown {
  return JSON.parse(JSON.stringify(state));
}

/** Parse + normalize + validate a JSON value into a fresh state. */
export function geoFromJson(value: unknown): { ok: true; state: GeoState } | { ok: false; error: string } {
  try {
    const state = structuredClone(value) as GeoState;
    if (state == null || !Array.isArray(state.locations) || state.selection == null) {
      return { ok: false, error: "geo: not a geo state" };
    }
    normalizeGeo(state);
    const err = validateGeo(state);
    if (err) return { ok: false, error: `geo: ${err.kind}` };
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: `geo: ${e instanceof Error ? e.message : String(e)}` };
  }
}
