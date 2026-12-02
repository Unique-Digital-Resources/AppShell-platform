/**
 * Geo Domain Foundation — Normalization
 * ===========================================
 * Deterministic pass (mirrors the other environments): makes any
 * candidate state well-formed without changing meaning.
 *
 *   - the drill SELECTION is repaired level by level: a level that
 *     doesn't resolve (or doesn't belong to its parent) clears THAT
 *     level and every deeper level (the SelectRegion null semantics
 *     applied defensively);
 *   - location ids coerced (trimmed, 1–64 chars; duplicates drop, first
 *     wins), names trimmed + capped at 120 (empty falls back to the id),
 *     and locations whose regionId doesn't resolve to a country or
 *     province DROP (normalization cannot invent a region);
 *   - nextId raised above every parsed gl id.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { GeoLocation, GeoSelectionState, GeoState } from "./types";
import { geoIdCounter, geoRegionById, isContinentId, isCountryId, isProvinceId } from "./model";

/** Repair the selection chain in place (the first broken level clears
 *  itself and every deeper level). */
function normalizeSelection(sel: GeoSelectionState): void {
  const continentId = sel?.continentId ?? null;
  if (continentId == null || !isContinentId(continentId)) {
    sel.continentId = null;
    sel.countryId = null;
    sel.provinceId = null;
    return;
  }
  const countryId = sel.countryId ?? null;
  const country = countryId != null && isCountryId(countryId) ? geoRegionById(countryId) : null;
  if (country == null || country.parentId !== continentId) {
    sel.countryId = null;
    sel.provinceId = null;
    return;
  }
  const provinceId = sel.provinceId ?? null;
  const province = provinceId != null && isProvinceId(provinceId) ? geoRegionById(provinceId) : null;
  if (province == null || province.parentId !== countryId) {
    sel.provinceId = null;
  }
}

/** Normalize the locations (deduped, resolvable, capped names). */
function normalizeLocations(locations: GeoLocation[] | undefined | null): GeoLocation[] {
  const seen = new Set<string>();
  const out: GeoLocation[] = [];
  for (const location of locations ?? []) {
    const id = String(location?.id ?? "").trim();
    if (id.length === 0 || id.length > 64 || seen.has(id)) continue;
    const regionId = String(location?.regionId ?? "").trim();
    if (!isCountryId(regionId) && !isProvinceId(regionId)) continue; // unresolvable region → drop
    seen.add(id);
    out.push({
      id,
      name: String(location?.name ?? "").trim().slice(0, 120) || id,
      regionId,
    });
  }
  return out;
}

/** In-place normalization (idempotent by construction). */
export function normalizeGeo(state: GeoState): void {
  if (state.selection == null || typeof state.selection !== "object") {
    state.selection = { continentId: null, countryId: null, provinceId: null };
  }
  normalizeSelection(state.selection);
  state.locations = normalizeLocations(state.locations);

  let maxId = Number.isFinite(state.nextId) ? Math.floor(state.nextId) : 0;
  for (const location of state.locations) maxId = Math.max(maxId, geoIdCounter(location.id));
  state.nextId = Math.max(0, maxId);
}
