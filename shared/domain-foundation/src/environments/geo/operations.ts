/**
 * Geo Domain Foundation — Operations & Outcomes
 * ====================================================
 * Value-type structural operations for the geo state, mirroring the color
 * `applyColorOperation` pipeline:
 *
 *   SelectRegion {step} — advance the three-level drill selection
 *                        (Continent → Country → Province) one step.
 *   AddLocation  {location} — pin a named location to a country or
 *                        province (a team's site, a marker on the orb).
 *   RemoveLocation {id} — unpin a location.
 *
 * SELECTRegion step semantics (the WorldMapContext contract — see
 * shared/reusable-ui/vanilla/world-map/context.ts): a step addresses any
 * subset of the three levels; levels apply TOP-DOWN:
 *
 *   - an ABSENT key keeps that level's current value;
 *   - an EXPLICIT NULL clears that level AND every deeper level
 *     (continent null → country + province clear too);
 *   - a SET value must resolve AT THAT LEVEL (a continent id for
 *     continentId, a country id for countryId, a province id for
 *     provinceId — otherwise RegionNotFound) and resets every deeper
 *     level; setting a deeper level also re-focuses its ANCESTORS (the
 *     chain stays consistent: selecting "DE-BY" focuses "DE" and "c-eu").
 *
 * Each operation:
 *   1. clones the state (candidate),
 *   2. mutates the candidate,
 *   3. normalizes (shared pass),
 *   4. validates (steady-state gate),
 *   5. on success commits + returns a GeoOutcome with UndoData.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { cloneGeoState, geoRegionById, isContinentId, isCountryId, isProvinceId, parentGeoRegionOf } from "./model";
import { normalizeGeo } from "./normalization";
import { validateGeo } from "./validation";
import type { GeoError } from "./error";
import type { GeoLocation, GeoSelectionState, GeoState } from "./types";

// ─── Operation union ─────────────────────────────────────────────────────────

/** One step of the drill selection: absent keys keep their current value;
 *  explicit null clears that level AND every deeper level; a set value
 *  must resolve and resets the deeper levels (and re-focuses its
 *  ancestors). */
export interface GeoSelectionStep {
  continentId?: string | null;
  countryId?: string | null;
  provinceId?: string | null;
}

export interface GeoOperationSelectRegion {
  type: "SelectRegion";
  step: GeoSelectionStep;
}
export interface GeoOperationAddLocation {
  type: "AddLocation";
  location: GeoLocation;
}
export interface GeoOperationRemoveLocation {
  type: "RemoveLocation";
  id: string;
}

export type GeoOperation =
  | GeoOperationSelectRegion
  | GeoOperationAddLocation
  | GeoOperationRemoveLocation;

// ─── Outcome ─────────────────────────────────────────────────────────────────

/** Inverse payload. `previousState` is a deep clone taken before apply. */
export interface GeoUndoData {
  previousState: GeoState;
  createdIds: string[];
}

export interface GeoOutcome {
  /** Name for history entries, e.g. "geo.SelectRegion". */
  name: string;
  /** Human label for toast/feedback. */
  label: string;
  undo: GeoUndoData;
}

/** Commit a candidate state into `target` by replacing every field. */
function commitGeo(target: GeoState, candidate: GeoState): void {
  target.selection = candidate.selection;
  target.locations = candidate.locations;
  target.nextId = candidate.nextId;
}

/** Apply one selection step to `sel` in place (top-down). Returns the
 *  first resolution error or null. */
function applySelectionStep(sel: GeoSelectionState, step: GeoSelectionStep): GeoError | null {
  if ("continentId" in step) {
    const value = step.continentId;
    if (value == null) {
      sel.continentId = null;
      sel.countryId = null;
      sel.provinceId = null;
    } else {
      if (!isContinentId(value)) return { kind: "RegionNotFound", id: value };
      sel.continentId = value;
      sel.countryId = null;
      sel.provinceId = null;
    }
  }
  if ("countryId" in step) {
    const value = step.countryId;
    if (value == null) {
      sel.countryId = null;
      sel.provinceId = null;
    } else {
      if (!isCountryId(value)) return { kind: "RegionNotFound", id: value };
      const continent = parentGeoRegionOf(value);
      if (continent == null) return { kind: "RegionNotFound", id: value };
      sel.continentId = continent.id; // re-focus the ancestor
      sel.countryId = value;
      sel.provinceId = null;
    }
  }
  if ("provinceId" in step) {
    const value = step.provinceId;
    if (value == null) {
      sel.provinceId = null;
    } else {
      if (!isProvinceId(value)) return { kind: "RegionNotFound", id: value };
      const country = parentGeoRegionOf(value);
      const continent = country != null ? parentGeoRegionOf(country.id) : null;
      if (country == null || continent == null) return { kind: "RegionNotFound", id: value };
      sel.continentId = continent.id; // re-focus the ancestors
      sel.countryId = country.id;
      sel.provinceId = value;
    }
  }
  return null;
}

/**
 * Apply an operation to `state` in place.
 * On success returns a GeoOutcome with UndoData; on failure returns a
 * GeoError and leaves `state` untouched.
 */
export function applyGeoOperation(
  state: GeoState,
  op: GeoOperation,
): { ok: true; outcome: GeoOutcome } | { ok: false; error: GeoError } {
  // Snapshot BEFORE mutation (for undo). Independent of `state`.
  const previousState = cloneGeoState(state);

  // Operate on a candidate clone so failures leave the original untouched.
  const candidate = cloneGeoState(state);

  const created: string[] = [];
  let name = "";
  let label = "";
  let error: GeoError | null = null;

  switch (op.type) {
    case "SelectRegion": {
      error = applySelectionStep(candidate.selection, op.step);
      if (error == null) {
        name = "geo.SelectRegion";
        const sel = candidate.selection;
        const focus = geoRegionById(sel.provinceId ?? sel.countryId ?? sel.continentId ?? "");
        label = focus == null ? "clear region selection" : `select ${focus.name}`;
      }
      break;
    }
    case "AddLocation": {
      const id = String(op.location?.id ?? "").trim();
      if (id.length === 0 || id.length > 64) {
        error = { kind: "InvalidState", message: "location id must be 1–64 chars" };
        break;
      }
      if (candidate.locations.some((l) => l.id === id)) {
        error = { kind: "DuplicateId", id };
        break;
      }
      const locationName = String(op.location?.name ?? "").trim();
      if (locationName.length === 0 || locationName.length > 120) {
        error = { kind: "InvalidName", reason: "location name must be 1–120 chars (trimmed)" };
        break;
      }
      // the location's region must resolve to a COUNTRY or PROVINCE
      // (pinning to a bare continent is not a location)
      const regionId = String(op.location?.regionId ?? "").trim();
      if (!isCountryId(regionId) && !isProvinceId(regionId)) {
        error = { kind: "RegionNotFound", id: op.location?.regionId };
        break;
      }
      candidate.locations.push({
        ...structuredClone(op.location),
        id,
        name: locationName,
        regionId,
      });
      created.push(id);
      name = "geo.AddLocation";
      label = `add location ${locationName}`;
      break;
    }
    case "RemoveLocation": {
      const before = candidate.locations.length;
      candidate.locations = candidate.locations.filter((l) => l.id !== op.id);
      if (candidate.locations.length === before) {
        error = { kind: "LocationNotFound", id: op.id };
      } else {
        name = "geo.RemoveLocation";
        label = "remove location";
      }
      break;
    }
  }

  if (error == null) {
    normalizeGeo(candidate);
    error = validateGeo(candidate);
  }
  if (error != null) {
    return { ok: false, error };
  }

  commitGeo(state, candidate);
  return {
    ok: true,
    outcome: { name, label, undo: { previousState, createdIds: created } },
  };
}
