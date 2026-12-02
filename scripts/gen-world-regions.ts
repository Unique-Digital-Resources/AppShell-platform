/**
 * Build-time generator — geo world-regions static data
 * ==========================================================
 * Regenerates shared/domain-foundation/src/environments/geo/world-regions.ts
 * (the WORLD_REGIONS tree + its lazy traversal helpers). Run with:
 *
 *   bun run scripts/gen-world-regions.ts
 *
 * Sources (read HERE ONLY — a build-time script, never imported by app
 * code; the foundation itself stays headless and pure):
 *
 *   1. public/vendor/svg-world-map/world-states-provinces.svg — region
 *      TOPOLOGY, parsed with regex (no DOM): top-level <g id="XX"> groups
 *      (id ^[A-Z]{2}$) are COUNTRIES (lowercase ids like "ye" are label
 *      groups; ids like "Ocean"/"World" are skipped); inside each country
 *      group, children (either <g id=…> or <path id=…>) with ids matching
 *      ^XX-[A-Z0-9]{1,3}$ are PROVINCES (the same ids the world-map orb
 *      highlights).
 *   2. /home/z/country-data.json — country names + continent region codes
 *      (EU/AS/NA/SA/AF/OC/AN → c-eu/c-as/c-na/c-sa/c-af/c-oc/c-an).
 *      Countries missing from that file (or with an unknown region code)
 *      are skipped entirely.
 *   3. /home/z/iso-3166-2.json — province names (division names keyed by
 *      "XX-YYY" codes); ids missing from that file fall back to the code
 *      suffix after the dash.
 *
 * Province set per country = the ISO 3166-2 divisions UNION the SVG's
 * ISO-style child ids. (The SVG asset carries ISO-coded province ids for
 * only ~30 countries; the ISO division list completes the tree — the
 * cascading province lists need it — while the SVG-only ids stay in so
 * the orb can highlight every province path it has.)
 *
 * Output is deterministic (no timestamps): re-running on the same inputs
 * produces a byte-identical file.
 *
 * Architecture position: build-time script (scripts/, outside the layered packages).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SVG_PATH = join(ROOT, "public/vendor/svg-world-map/world-states-provinces.svg");
const COUNTRY_DATA_PATH = "/home/z/country-data.json";
const ISO_3166_2_PATH = "/home/z/iso-3166-2.json";
const OUT_PATH = join(ROOT, "shared/domain-foundation/src/environments/geo/world-regions.ts");

// ─── Inputs ──────────────────────────────────────────────────────────────────

interface CountryDataEntry {
  name: string;
  region: string;
}
interface IsoCountry {
  name: string;
  divisions: Record<string, string>;
}

/** The seven continents: ISO-ish region code → (region id, display name). */
const CONTINENTS: ReadonlyArray<{ code: string; id: string; name: string }> = [
  { code: "AF", id: "c-af", name: "Africa" },
  { code: "AN", id: "c-an", name: "Antarctica" },
  { code: "AS", id: "c-as", name: "Asia" },
  { code: "EU", id: "c-eu", name: "Europe" },
  { code: "NA", id: "c-na", name: "North America" },
  { code: "OC", id: "c-oc", name: "Oceania" },
  { code: "SA", id: "c-sa", name: "South America" },
];

interface Province {
  id: string;
  name: string;
}
interface Country {
  id: string;
  name: string;
  continentId: string;
  provinces: Province[];
}

// ─── SVG parsing (regex only, no DOM) ────────────────────────────────────────

/** Extract the id attribute of an opening tag (null when absent). */
function idOf(tag: string): string | null {
  const m = /\bid="([^"]*)"/.exec(tag);
  return m ? m[1] : null;
}

/**
 * Scan the SVG's group/path tags in document order with a depth stack:
 * a `<g id="XX">` (^[A-Z]{2}$) opened at depth 0 is a COUNTRY; every
 * `<g id=…>` / `<path id=…>` inside it matching ^XX-[A-Z0-9]{1,3}$ is a
 * PROVINCE of XX (nested groups like "US-MA" wrap multi-path provinces;
 * their sub-paths "US-MA-mainland" don't match and are skipped).
 */
function parseSvgTopology(svg: string): { countries: string[]; provinces: Map<string, Set<string>> } {
  const countries: string[] = [];
  const provinces = new Map<string, Set<string>>();
  const stack: Array<{ id: string | null; country: string | null }> = [];

  const addProvince = (countryId: string, provinceId: string): void => {
    let set = provinces.get(countryId);
    if (!set) {
      set = new Set<string>();
      provinces.set(countryId, set);
    }
    set.add(provinceId);
  };

  const tagPattern = /<g\b[^>]*>|<\/g>|<path\b[^>]*>/g;
  for (const match of svg.matchAll(tagPattern)) {
    const tag = match[0];
    if (tag.startsWith("</g")) {
      stack.pop();
      continue;
    }
    const id = idOf(tag);
    if (tag.startsWith("<g")) {
      let country = stack.length > 0 ? stack[stack.length - 1].country : null;
      if (stack.length === 0 && id !== null && /^[A-Z]{2}$/.test(id)) {
        country = id; // top-level country group
        countries.push(id);
      } else if (country !== null && id !== null && provincePattern(country).test(id)) {
        addProvince(country, id); // province-carrying sub-group
      }
      stack.push({ id, country });
    } else {
      const country = stack.length > 0 ? stack[stack.length - 1].country : null;
      if (country !== null && id !== null && provincePattern(country).test(id)) {
        addProvince(country, id);
      }
    }
  }
  if (stack.length !== 0) {
    throw new Error(`SVG parse failed: ${stack.length} unclosed <g> groups`);
  }
  return { countries, provinces };
}

/** ^XX-[A-Z0-9]{1,3}$ for a country code (cached per call site is fine). */
function provincePattern(countryId: string): RegExp {
  return new RegExp(`^${countryId}-[A-Z0-9]{1,3}$`);
}

// ─── Assembly ────────────────────────────────────────────────────────────────

/** The province name fallback: the code suffix after the dash. */
function suffixOf(code: string): string {
  return code.slice(code.indexOf("-") + 1);
}

function buildCountries(): Country[] {
  const svg = readFileSync(SVG_PATH, "utf8");
  const countryData = JSON.parse(readFileSync(COUNTRY_DATA_PATH, "utf8")) as Record<string, CountryDataEntry>;
  const iso = JSON.parse(readFileSync(ISO_3166_2_PATH, "utf8")) as Record<string, IsoCountry>;
  const { countries, provinces } = parseSvgTopology(svg);

  const continentByCode = new Map(CONTINENTS.map((c) => [c.code, c.id]));
  const out: Country[] = [];
  for (const countryId of countries) {
    const entry = countryData[countryId];
    const continentId = entry ? continentByCode.get(entry.region) : undefined;
    if (!entry || !continentId) continue; // missing from country-data / unknown region → skip

    // province set = ISO 3166-2 divisions ∪ SVG ISO-style child ids
    const divisions = iso[countryId]?.divisions ?? {};
    const byId = new Map<string, string>();
    for (const [code, name] of Object.entries(divisions)) {
      byId.set(code, String(name ?? "").trim() || suffixOf(code));
    }
    for (const code of provinces.get(countryId) ?? []) {
      if (!byId.has(code)) byId.set(code, suffixOf(code)); // name fallback: code suffix
    }
    const provinceList: Province[] = [...byId.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1));

    out.push({ id: countryId, name: String(entry.name ?? "").trim() || countryId, continentId, provinces: provinceList });
  }
  return out;
}

// ─── Emission ────────────────────────────────────────────────────────────────

function regionLine(id: string, name: string, parentId: string | null): string {
  const parent = parentId === null ? "null" : JSON.stringify(parentId);
  return `  { id: ${JSON.stringify(id)}, name: ${JSON.stringify(name)}, parentId: ${parent} },`;
}

function buildOutput(countries: Country[]): string {
  const continentsSorted = [...CONTINENTS].sort((a, b) => a.name.localeCompare(b.name));
  const countryBlocks = new Map<string, Country[]>(
    continentsSorted.map((c) => [c.id, [] as Country[]]),
  );
  for (const country of countries) countryBlocks.get(country.continentId)?.push(country);
  for (const block of countryBlocks.values()) {
    block.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1));
  }

  const lines: string[] = [];
  for (const continent of continentsSorted) {
    lines.push(regionLine(continent.id, continent.name, null));
  }
  for (const continent of continentsSorted) {
    for (const country of countryBlocks.get(continent.id) ?? []) {
      lines.push(regionLine(country.id, country.name, continent.id));
    }
  }
  for (const continent of continentsSorted) {
    for (const country of countryBlocks.get(continent.id) ?? []) {
      for (const province of country.provinces) {
        lines.push(regionLine(province.id, province.name, country.id));
      }
    }
  }

  const provinceCount = countries.reduce((sum, c) => sum + c.provinces.length, 0);
  const header = `/**
 * Geo Domain Foundation — World Regions (generated static reference data)
 * ==========================================================================
 * GENERATED FILE — do not edit by hand. Regenerate with:
 *
 *   bun run scripts/gen-world-regions.ts
 *
 * Provenance (see scripts/gen-world-regions.ts):
 *   - Region topology: public/vendor/svg-world-map/world-states-provinces.svg
 *     (top-level <g id="XX"> groups = countries; children with ISO-style
 *     "XX-YYY" ids = provinces — the ids the world-map orb highlights).
 *   - Country names + continent codes: /home/z/country-data.json.
 *   - Province names: /home/z/iso-3166-2.json (ids absent from that file
 *     fall back to the code suffix after the dash).
 *
 * Province set per country = ISO 3166-2 divisions UNION the SVG's ISO-style
 * child ids (the SVG asset carries ISO-coded province ids for only ~30
 * countries; the ISO division list completes the cascading province lists).
 *
 * Layout: ${continentsSorted.length} continents (parentId null), then all
 * countries grouped by continent, then all provinces grouped by country —
 * every block sorted alphabetically by name (ties by id). Counts:
 * ${continentsSorted.length} continents, ${countries.length} countries,
 * ${provinceCount} provinces.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import type { GeoRegion } from "./types";

/** The static world region tree: 7 continents (parentId null), then every
 *  country (parentId = its continent), then every province (parentId = its
 *  country). Region ids match the SVG asset so the orb can highlight paths. */
export const WORLD_REGIONS: readonly GeoRegion[] = [
${lines.join("\n")}
];
`;

  const helpers = `
// ─── Lazy traversal indexes (built on first call, module-level cache) ────────

interface WorldRegionIndex {
  /** Parent key ("" for a null parent) → direct children, in WORLD_REGIONS
   *  order (continents, then per-continent countries, then per-country
   *  provinces — i.e. already name-sorted within each block). Never
   *  exposed directly — regionsOfParent hands out fresh copies. */
  readonly byParent: Map<string, GeoRegion[]>;
  /** Country id → continent id. */
  readonly continentOfCountry: Map<string, string>;
}

let worldRegionIndex: WorldRegionIndex | null = null;

function buildWorldRegionIndex(): WorldRegionIndex {
  const continentIds = new Set(WORLD_REGIONS.filter((r) => r.parentId === null).map((r) => r.id));
  const byParent = new Map<string, GeoRegion[]>();
  const continentOfCountry = new Map<string, string>();
  for (const region of WORLD_REGIONS) {
    const key = region.parentId ?? "";
    const children = byParent.get(key);
    if (children) children.push(region);
    else byParent.set(key, [region]);
    if (region.parentId !== null && continentIds.has(region.parentId)) {
      continentOfCountry.set(region.id, region.parentId);
    }
  }
  return { byParent, continentOfCountry };
}

function worldRegionIndexRef(): WorldRegionIndex {
  let index = worldRegionIndex;
  if (index === null) {
    index = buildWorldRegionIndex();
    worldRegionIndex = index;
  }
  return index;
}

/** The continent id of a COUNTRY id (null for continents, provinces and
 *  unknown ids). */
export function continentOf(countryId: string): string | null {
  return worldRegionIndexRef().continentOfCountry.get(countryId) ?? null;
}

/** The direct children of a region (parentId null = the seven continents).
 *  Returns a FRESH array (callers may mutate it — the cache is never
 *  exposed); unknown parents yield an empty list. */
export function regionsOfParent(parentId: string | null): GeoRegion[] {
  const children = worldRegionIndexRef().byParent.get(parentId ?? "");
  return children ? [...children] : [];
}
`;
  return header + helpers;
}

// ─── Main ────────────────────────────────────────────────────────────────────

const countries = buildCountries();
const provinceCount = countries.reduce((sum, c) => sum + c.provinces.length, 0);

// sanity gates (fail loudly rather than emit a broken tree)
if (countries.length < 200) throw new Error(`suspiciously few countries: ${countries.length}`);
if (provinceCount < 1000) throw new Error(`suspiciously few provinces: ${provinceCount}`);
const continentSet = new Set(countries.map((c) => c.continentId));
for (const continent of CONTINENTS) {
  if (!continentSet.has(continent.id)) {
    console.warn(`note: continent "${continent.name}" (${continent.id}) has no countries in the SVG`);
  }
}

const output = buildOutput(countries);
writeFileSync(OUT_PATH, output, "utf8");
console.log(
  `world-regions.ts: ${CONTINENTS.length} continents, ${countries.length} countries, ${provinceCount} provinces -> ${OUT_PATH}`,
);
