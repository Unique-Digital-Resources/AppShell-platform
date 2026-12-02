/**
 * Geo Domain Foundation — Type Model (GIS / map globe)
 * =========================================================
 * Headless GIS domain (the "geo" environment): the WORLD REGION TREE
 * (Continent → Country → Province — static reference data generated from
 * the local SVG world map + ISO 3166) plus the mutable geo state: the
 * drill SELECTION and the pinned LOCATIONS (a team's sites).
 *
 * The region tree itself is DATA, not state — `WORLD_REGIONS` (see
 * world-regions.ts) is the static, generated list the UI components read
 * through their context; the state only carries the selection + locations.
 *
 * Region id scheme (matches the SVG asset so the orb can highlight paths):
 *   - continents: "c-eu", "c-as", "c-na", "c-sa", "c-af", "c-oc", "c-an"
 *   - countries:  the ISO 3166-1 alpha-2 code ("US", "DE", "EG")
 *   - provinces:  the ISO 3166-2 subdivision code ("US-MA", "DE-BY")
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

/** One node of the static world region tree. */
export interface GeoRegion {
  id: string;
  name: string;
  /** The parent region id (null = continent). */
  parentId: string | null;
}

/** The three-level drill selection. */
export interface GeoSelectionState {
  continentId: string | null;
  countryId: string | null;
  provinceId: string | null;
}

/** A pinned location (a team's site). */
export interface GeoLocation {
  id: string;
  name: string;
  /** The region the location sits in (a country or province id). */
  regionId: string;
}

/** Engine state (the mutable part — the tree is static data). */
export interface GeoState {
  selection: GeoSelectionState;
  locations: GeoLocation[];
  /** Monotonic id counter, part of state. */
  nextId: number;
}
