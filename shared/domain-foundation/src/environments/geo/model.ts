/**
 * Geo Domain Foundation — Model Helpers
 * ===========================================
 * Pure constructors / finders / cloners over the geo state (the mutable
 * part — the region tree itself is static generated data), plus lazy
 * id-based lookups over WORLD_REGIONS (mirrors the color environment's
 * model.ts).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { GeoLocation, GeoRegion, GeoState } from "./types";
import { WORLD_REGIONS } from "./world-regions";

/** Create an empty geo state (no drill selection, no locations). */
export function createGeoState(): GeoState {
  return {
    selection: { continentId: null, countryId: null, provinceId: null },
    locations: [],
    nextId: 0,
  };
}

/** Deep clone (JSON-safe model). */
export function cloneGeoState(state: GeoState): GeoState {
  return structuredClone(state);
}

/** Find a pinned location by id. */
export function findGeoLocation(state: GeoState, id: string): GeoLocation | null {
  return state.locations.find((l) => l.id === id) ?? null;
}

/** Issue the next location id ("gl{n}") — bumps the counter. */
export function nextLocationId(state: GeoState): string {
  state.nextId += 1;
  return `gl${state.nextId}`;
}

/** Extract the numeric suffix of "gl3" style ids (0 when absent). */
export function geoIdCounter(id: string): number {
  const m = /^gl(\d+)$/.exec(id);
  return m ? Number(m[1]) : 0;
}

// ─── Static-tree lookups (lazy id → region index) ───────────────────────────

let regionIndex: Map<string, GeoRegion> | null = null;

function regionIndexRef(): Map<string, GeoRegion> {
  let index = regionIndex;
  if (index === null) {
    index = new Map(WORLD_REGIONS.map((region) => [region.id, region]));
    regionIndex = index;
  }
  return index;
}

/** Look a region up by id (any level); null when unknown. */
export function geoRegionById(id: string): GeoRegion | null {
  return regionIndexRef().get(id) ?? null;
}

/** The parent region of a region (null for continents and unknown ids). */
export function parentGeoRegionOf(id: string): GeoRegion | null {
  const region = regionIndexRef().get(id);
  return region?.parentId != null ? (regionIndexRef().get(region.parentId) ?? null) : null;
}

/** Is this id a CONTINENT (a root of the tree)? */
export function isContinentId(id: string): boolean {
  const region = regionIndexRef().get(id);
  return region != null && region.parentId === null;
}

/** Is this id a COUNTRY (its parent is a continent)? */
export function isCountryId(id: string): boolean {
  const parent = parentGeoRegionOf(id);
  return parent != null && parent.parentId === null;
}

/** Is this id a PROVINCE (its parent is a country)? */
export function isProvinceId(id: string): boolean {
  const parent = parentGeoRegionOf(id);
  return parent != null && parent.parentId !== null;
}
