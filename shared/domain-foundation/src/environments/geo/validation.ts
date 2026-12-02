/**
 * Geo Domain Foundation — Validation
 * ========================================
 * Steady-state gate after normalization (mirrors the other environments):
 * the selection must be a consistent chain (each level resolves and
 * belongs to its parent — or is cleared together with every deeper
 * level), locations must have unique ids + resolvable country/province
 * regions, and nextId must cover every parsed id number.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { GeoState } from "./types";
import type { GeoError } from "./error";
import { geoIdCounter, geoRegionById, isContinentId, isCountryId, isProvinceId } from "./model";

/** Validate a NORMALIZED geo state. Returns the first error or null. */
export function validateGeo(state: GeoState): GeoError | null {
  const sel = state.selection;
  if (sel.continentId != null && !isContinentId(sel.continentId)) {
    return { kind: "RegionNotFound", id: sel.continentId };
  }
  if (sel.countryId != null) {
    if (sel.continentId == null) {
      return { kind: "InvalidState", message: "country selected without a continent" };
    }
    const country = geoRegionById(sel.countryId);
    if (country == null || !isCountryId(sel.countryId) || country.parentId !== sel.continentId) {
      return { kind: "RegionNotFound", id: sel.countryId };
    }
    if (sel.provinceId != null) {
      const province = geoRegionById(sel.provinceId);
      if (province == null || !isProvinceId(sel.provinceId) || province.parentId !== sel.countryId) {
        return { kind: "RegionNotFound", id: sel.provinceId };
      }
    }
  } else if (sel.provinceId != null) {
    return { kind: "InvalidState", message: "province selected without a country" };
  }

  const locationIds = new Set<string>();
  for (const location of state.locations) {
    if (locationIds.has(location.id)) return { kind: "DuplicateId", id: location.id };
    locationIds.add(location.id);
    if (location.name.length === 0 || location.name.length > 120) {
      return { kind: "InvalidName", reason: `location "${location.id}" name must be 1–120 chars` };
    }
    if (!isCountryId(location.regionId) && !isProvinceId(location.regionId)) {
      return { kind: "RegionNotFound", id: location.regionId };
    }
  }

  if (!Number.isFinite(state.nextId) || state.nextId < 0) {
    return { kind: "InvalidState", message: "nextId must be a non-negative integer" };
  }
  let maxId = 0;
  for (const location of state.locations) maxId = Math.max(maxId, geoIdCounter(location.id));
  if (Math.floor(state.nextId) < maxId) {
    return { kind: "InvalidState", message: `nextId (${state.nextId}) must cover every parsed id (max ${maxId})` };
  }
  return null;
}
