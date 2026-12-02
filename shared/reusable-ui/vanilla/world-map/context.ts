/**
 * Reusable UI (vanilla) — World Map Contexts (the orb + the geo lists)
 * =====================================================================
 * The UI Integration Contracts for the GEO components:
 *
 *   - `WorldMapContext` — the CIRCULAR WORLD MAP ORB: a round-clipped
 *     world (SVG paths from the LOCAL vendor asset) with three drill
 *     levels — Continent → Country → Province. Clicking a region drills
 *     in; the selection highlights. No theme toggles (the original demo's
 *     toggles are deliberately dropped).
 *   - `GeoListsContext` — the CASCADING LIST SELECTION: three side-by-side
 *     lists (Continent, then Country when one is selected, then Province)
 *     sharing the same selection state.
 *
 * Both consume the SAME contract — the app decides which to mount (they can
 * be docked side by side and stay in sync through the app's state).
 *
 * Architecture position: shared/reusable-ui/vanilla/world-map (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/04 §12.
 */

/** The three-level region drill selection. */
export interface GeoSelection {
  continentId: string | null;
  countryId: string | null;
  provinceId: string | null;
}

/** One step of a drill selection (absent keys keep their current value;
 *  explicit null clears that level AND every deeper level). */
export interface GeoSelectionStep {
  continentId?: string | null;
  countryId?: string | null;
  provinceId?: string | null;
}

/** A named region in the tree (continent / country / province). */
export interface GeoRegionView {
  id: string;
  name: string;
}

/** A pinned geo LOCATION (a team's site — rendered as a marker). */
export interface GeoLocationView {
  id: string;
  name: string;
  /** The region the location sits in (any level). */
  regionId: string;
}

/**
 * The shared geo contract (the orb + the lists both consume it).
 *
 * Region ids follow the SVG world map: continents "c-eu"…, countries the
 * ISO alpha-2 ("US"), provinces the ISO subdivision ("US-MA").
 */
export interface WorldMapContext {
  getContinents(): GeoRegionView[];
  getCountries(continentId: string): GeoRegionView[];
  getProvinces(countryId: string): GeoRegionView[];
  /** The current drill selection. */
  getSelection(): GeoSelection;
  onSelectionChange(cb: () => void): () => void;
  /** Drill one step (see GeoSelectionStep semantics). */
  select(step: GeoSelectionStep): void;
  /** Pinned locations (markers on the orb). */
  getLocations(): GeoLocationView[];
}

/** Alias for the lists component (same contract, clearer name at the
 *  mounting site). */
export type GeoListsContext = WorldMapContext;
