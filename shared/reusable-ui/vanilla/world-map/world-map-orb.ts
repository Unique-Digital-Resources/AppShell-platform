/**
 * Reusable UI (vanilla) — Circular World Map Orb (the 2D map instrument)
 * =====================================================================
 * A faithful port of the reference "2dMapOrb" instrument: a ROUND,
 * circle-clipped world map (the LOCAL vendor SVG asset) surrounded by the
 * full instrument chrome —
 *
 *   - the GLOBE disc: the equirectangular world rendered TWICE side by side
 *     in a translating track (drag = pan; horizontal wraps around
 *     seamlessly, vertical clamps to the ±85° polar band), under an
 *     atmosphere color overlay + a light sheen;
 *   - the DAY/NIGHT RING: a dashed circle with the SUN orb rotating to the
 *     map center's local solar time (label DAY / MORNING / SUNSET / EVENING
 *     / NIGHT), recoloring the sun, the map filter and the atmosphere by
 *     time of day (the reference's "time based colors" mode — its theme
 *     toggle buttons are deliberately dropped);
 *   - the CIRCULAR RULER: 360 one-degree ticks (major every 10°) with
 *     labels every 30° — the longitude dial;
 *   - the HORIZONTAL LATITUDE RULER: a 90%-width strip across the middle
 *     with ticks -90°…+90° (labels every 10°, accent zero) translating with
 *     the map's center latitude;
 *   - the THUMB: an accent dot riding the circular ruler at the center
 *     longitude (with a drop line into the globe).
 *
 * Domain wiring (the {@link WorldMapContext} contract — unchanged):
 *   - DRILL LEVELS come from `ctx.getSelection()` (re-rendered on
 *     `onSelectionChange`): world = neutral land; continent = member
 *     countries tinted, rest dimmed; country = that country + its provinces
 *     accented with visible province strokes; province = the province
 *     accented, its country the stroked outline. Selecting a region in the
 *     GEO LISTS (or clicking one on the map) also ANIMATES the pan to the
 *     region's center and drops the active marker on it.
 *   - PINNED LOCATIONS (`ctx.getLocations()`) render as markers that wrap
 *     around with the strip copies.
 *
 * Interactions: mouse drags run through the house `trackMouseDrag` helper,
 * touch/pen through element-level pointer capture; arrow keys pan,
 * Escape drills one level up. NO zoom (the reference instrument has none).
 *
 * Architecture position: shared/reusable-ui/vanilla (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14.3; docs/04 §12.
 */

import "../styles/world-map.css";
import type { GeoSelection, WorldMapContext } from "./context";
import { el, svgEl, trackMouseDrag, type MouseDragSession } from "../docking/dom";

/** URL of the local equirectangular world asset (public/vendor). */
const MAP_ASSET_URL = "/vendor/svg-world-map/world-states-provinces.svg";
/** The asset's viewBox (an equirectangular 2:1 world). */
const VB_W = 1000;
const VB_H = 507.224;
/** LONGITUDE CALIBRATION: the drawn x of the Greenwich meridian. The vendor
 *  asset is a stylized vector world (not a GIS projection) centered near
 *  10°E — its Europe/Africa anchors (GB/ES/DZ/KE/CN) consistently draw
 *  Greenwich at x≈466 rather than the geometric 555.6. Anchoring the dial's
 *  0° there keeps the ruler/thumb/sun readouts aligned with the DRAWN map
 *  (per-country art quirks of ±10° remain — inherent to the asset). */
const LNG_X0 = 466;

/** Country group ids: exactly two uppercase alphanumerics ("US", "DE"). */
const COUNTRY_ID_RE = /^[A-Z][A-Z0-9]$/;
/** Province ids: country code + "-" + subdivision ("US-MA", "AT-tyrol"). */
const PROVINCE_ID_RE = /^[A-Z][A-Z0-9]-/;
/** Anonymous editorial ids ("path10781", "g12513"). */
const ANON_ID_RE = /^(?:path|g)\d/;

/** Presentation attributes stripped from the cloned paths — all styling is
 *  done by the CSS classes so themes keep working. */
const STRIP_ATTRS = [
  "fill",
  "stroke",
  "stroke-width",
  "stroke-miterlimit",
  "stroke-opacity",
  "stroke-dasharray",
  "fill-opacity",
  "display",
  "id",
] as const;

// --------------------------------------------------------------------------
// Module-level asset cache (the ONE allowed shared mutable — one fetch and
// one DOMParser pass per page, shared by every orb instance).
// --------------------------------------------------------------------------

/** Parsed + cleaned map template (a flat `<g>` of classed, data-attributed
 *  paths). Reset to null when a fetch fails so the Retry button refetches. */
let worldMapTemplate: Promise<SVGGElement> | null = null;

function loadWorldMapTemplate(): Promise<SVGGElement> {
  if (worldMapTemplate) return worldMapTemplate;
  const attempt: Promise<SVGGElement> = fetch(MAP_ASSET_URL).then(
    (res) => {
      if (!res.ok) throw new Error(`world map fetch failed: HTTP ${res.status}`);
      return res.text();
    },
    (err: unknown) => {
      throw err instanceof Error ? err : new Error("world map fetch failed");
    },
  ).then((text) => {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const svg = doc.documentElement;
    if (svg == null || svg.nodeName !== "svg") {
      throw new Error("world map asset is not a valid SVG document");
    }
    // the parser types documentElement as HTMLElement — it is the <svg> root
    const template = buildMapTemplate(svg as unknown as SVGSVGElement);
    if (!template.firstChild) throw new Error("world map asset contained no countries");
    return template;
  });
  // A rejected attempt must not poison the cache — clear it so the next
  // mount (or the Retry button) starts a fresh fetch.
  worldMapTemplate = attempt.catch((err: unknown) => {
    worldMapTemplate = null;
    throw err;
  });
  return worldMapTemplate;
}

/**
 * Build the reusable template: a flat `<g class="wmo-map-root">` with one
 * cloned `<path>` per kept land shape, carrying
 * `class="wmo-country[ wmo-province]"`, `data-country` and `data-province`.
 *
 * Kept: country landmass pieces (anonymous `path####` ids, lowercase
 * micro-nation ids — anything with a solid fill) and province paths/groups.
 * Stripped: `<text>` labels, label groups/paths (lowercase ids with
 * `fill="none"`), stroke-only decoration paths and non-path ornaments
 * (circles), plus the ocean/background elements outside country groups.
 */
function buildMapTemplate(svg: SVGSVGElement): SVGGElement {
  // svgEl's generic signature returns SVGElement; createElementNS("…", "g")
  // yields an SVGGElement at runtime (the same sound narrowing the docking
  // icons use)
  const template = svgEl("g", { class: "wmo-map-root" }) as unknown as SVGGElement;
  for (const child of Array.from(svg.children)) {
    if (!(child instanceof SVGGElement)) continue; // defs / rect / ocean path
    const countryId = child.getAttribute("id") ?? "";
    if (!COUNTRY_ID_RE.test(countryId)) continue; // the hidden "labels" group
    collectRegionPaths(child, countryId, null, template);
  }
  return template;
}

/** Depth-walk one country group, cloning the kept paths into `out`. */
function collectRegionPaths(
  node: Element,
  countryId: string,
  provinceId: string | null,
  out: SVGGElement,
): void {
  for (const child of Array.from(node.children)) {
    if (child instanceof SVGTextElement) continue; // stray labels
    const id = child.getAttribute("id") ?? "";
    if (child instanceof SVGGElement) {
      if (PROVINCE_ID_RE.test(id)) {
        // a province GROUP ("AT-tyrol") — its paths belong to that province
        collectRegionPaths(child, countryId, id, out);
      } else if (ANON_ID_RE.test(id) || id === "") {
        // anonymous editorial group — keep the country/province context
        collectRegionPaths(child, countryId, provinceId, out);
      }
      // lowercase label groups ("ao", "_x2D_abc") and anything unrecognized
      // are dropped wholesale
      continue;
    }
    if (!(child instanceof SVGPathElement)) continue; // circles & friends
    if (child.getAttribute("fill") === "none") continue; // label/decoration strokes
    const isProvince = PROVINCE_ID_RE.test(id);
    const province = isProvince ? (provinceId ?? id) : provinceId;
    const path = child.cloneNode(false) as SVGPathElement;
    for (const attr of STRIP_ATTRS) path.removeAttribute(attr);
    path.setAttribute("class", province ? "wmo-country wmo-province" : "wmo-country");
    path.setAttribute("data-country", countryId);
    if (province) path.setAttribute("data-province", province);
    out.appendChild(path);
  }
}

// --------------------------------------------------------------------------
// Time-of-day colors (the reference's "time" mode — always on)
// --------------------------------------------------------------------------

/** One time-of-day palette (sun + map filter + atmosphere + label). */
interface DayNightPalette {
  sunColor: string;
  sunGlow: string;
  mapFilter: string;
  atmosphere: string;
  label: string;
}

/** The palette by LOCAL hour (of the map center's longitude). */
function paletteForHour(h: number): DayNightPalette {
  if (h >= 8 && h < 16) {
    return {
      sunColor: "#fffbe6",
      sunGlow: "rgba(255, 255, 200, 0.9)",
      mapFilter: "sepia(0.6) hue-rotate(165deg) saturate(3.5) brightness(1.1)",
      atmosphere: "rgba(135, 206, 250, 0.2)",
      label: "DAY",
    };
  }
  if (h >= 6 && h < 8) {
    return {
      sunColor: "#fffacd",
      sunGlow: "rgba(255, 220, 150, 0.8)",
      mapFilter: "sepia(0.4) hue-rotate(150deg) saturate(2.5)",
      atmosphere: "rgba(200, 230, 255, 0.3)",
      label: "MORNING",
    };
  }
  if (h >= 16 && h < 18) {
    return {
      sunColor: "#ff4500",
      sunGlow: "rgba(255, 69, 0, 0.9)",
      mapFilter: "sepia(0.7) hue-rotate(-30deg) saturate(4.0) contrast(1.2)",
      atmosphere: "rgba(255, 100, 50, 0.4)",
      label: "SUNSET",
    };
  }
  if (h >= 18 && h < 20) {
    return {
      sunColor: "#d8bfd8",
      sunGlow: "rgba(200, 200, 255, 0.5)",
      mapFilter: "brightness(0.6) sepia(0.3) hue-rotate(220deg) saturate(1.5)",
      atmosphere: "rgba(75, 0, 130, 0.4)",
      label: "EVENING",
    };
  }
  return {
    sunColor: "#e0ffff",
    sunGlow: "rgba(255, 255, 255, 0.3)",
    mapFilter: "brightness(0.4) hue-rotate(180deg) saturate(2.0)",
    atmosphere: "rgba(0, 0, 100, 0.5)",
    label: "NIGHT",
  };
}

/** Approx local solar hour at a longitude (wraps into [0, 24)). */
function localHourAt(lng: number): number {
  const now = new Date();
  const utcHour = now.getUTCHours() + now.getUTCMinutes() / 60;
  let local = utcHour + lng / 15;
  local = ((local % 24) + 24) % 24;
  return local;
}

// --------------------------------------------------------------------------
// The component
// --------------------------------------------------------------------------

/** The instrument's minimum sensible size (px) — below it the chrome collapses. */
const MIN_INSTRUMENT = 180;
/** Globe diameter as a fraction of the instrument area (reference ratios:
 *  globe 0.65 / ruler 0.73 / day-night 0.81 of the base scale → 0.80 /
 *  0.90 / 1.00 of the instrument square). */
const GLOBE_FRAC = 0.8;
const RULER_FRAC = 0.9;
/** Strip width as a multiple of the globe diameter (the reference showed
 *  roughly a quarter of the world at once — no zoom, one fixed scale). */
const STRIP_PER_GLOBE = 4;
/** Web-Mercator polar cut: the vertical pan band is ±LAT_LIMIT. */
const LAT_LIMIT = 85.0511;
/** Pointer travel (px) above which a gesture counts as a drag, not a click. */
const DRAG_THRESHOLD_PX = 4;
/** Animated pan duration (ms). */
const PAN_MS = 650;
/** Sun refresh cadence (ms) — the solar time creeps with real time. */
const SUN_TICK_MS = 60_000;
/** Latitude ruler: px per degree at the reference instrument size (600px). */
const LAT_PX_PER_DEG_REF = 15;
const LAT_REF_SIZE = 600;

export function mountWorldMapOrb(ctx: WorldMapContext, host: HTMLElement): () => void {
  let destroyed = false;
  let mapBuilt = false;

  // ---- view-local state (closures only) ----
  /** Instrument square side (px; 0 until first layout). */
  let S = 0;
  /** Globe diameter / ruler diameter (px, derived from S). */
  let globe = 0;
  let ruler = 0;
  /** Track geometry: strip width (2 copies => 2W) + strip height (px). */
  let W = 0;
  let stripH = 0;
  /** The CENTER of the viewport, continuous longitude (deg, unbounded for
   *  wrap-free thumb rotation) + latitude (deg, clamped to the polar band). */
  let lngCont = 0;
  let lat = 20;
  /** The active animated pan (null when idle). */
  let panRaf: number | null = null;
  /** Gesture bookkeeping (drag vs click). */
  let dragSession: MouseDragSession | null = null;
  let activePointerId: number | null = null;
  let dragging = false;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let lastX = 0;
  let lastY = 0;
  let lastT = 0;
  let velocityX = 0; // px/ms (measured during the drag → inertia)
  let inertiaRaf: number | null = null;
  const INERTIA_START = 0.25;
  const INERTIA_STOP = 0.02;

  // ---- region indexes (per instance; cover BOTH strip copies) ----
  const countryIndex = new Map<string, SVGPathElement[]>();
  const provinceIndex = new Map<string, SVGPathElement[]>();
  /** Lazily computed bbox centers per region id (SVG user units). */
  const centerCache = new Map<string, { x: number; y: number } | null>();

  // ---- DOM shell (the instrument) ----
  const root = el("div", { class: "wmo-root" });
  const stage = el("div", { class: "wmo-stage" });
  const instrument = el("div", {
    class: "wmo-instrument",
    role: "group",
    tabindex: "0",
    "aria-label":
      "World map instrument — drag to pan, click a region to drill down; the sun marks local time at the center longitude",
  });

  // LAYER 1 — the globe disc (map track + atmosphere + light overlays)
  const globeEl = el("div", { class: "wmo-globe" });
  const track = el("div", { class: "wmo-track" });
  const markersEl = el("div", { class: "wmo-markers", "aria-hidden": "true" });
  const atmosphere = el("div", { class: "wmo-atmosphere", "aria-hidden": "true" });
  const light = el("div", { class: "wmo-light", "aria-hidden": "true" });
  globeEl.append(track, atmosphere, light);

  // LAYER 2 — the day/night ring + the rotating sun
  const ring = el("div", { class: "wmo-ring", "aria-hidden": "true" });
  const sunRotor = el("div", { class: "wmo-sun-rotor", "aria-hidden": "true" });
  const sun = el("div", { class: "wmo-sun" });
  const sunLabel = el("div", { class: "wmo-sun-label" }, ["NOON"]);
  sun.appendChild(sunLabel);
  sunRotor.appendChild(sun);

  // LAYER 3 — the circular longitude ruler (ticks + labels built in layout())
  const rulerRing = el("div", { class: "wmo-ruler-ring", "aria-hidden": "true" });

  // LAYER 4 — the horizontal latitude ruler (ticks built in layout())
  const latRuler = el("div", { class: "wmo-lat-ruler", "aria-hidden": "true" });
  latRuler.appendChild(el("div", { class: "wmo-lat-line" }));
  const latStrip = el("div", { class: "wmo-lat-strip" });
  latRuler.appendChild(latStrip);

  // LAYER 5 — the longitude thumb (rides the circular ruler)
  const thumbRotor = el("div", { class: "wmo-thumb-rotor", "aria-hidden": "true" });
  thumbRotor.appendChild(el("div", { class: "wmo-thumb" }));

  // loading / error overlays
  const loadingEl = el("div", { class: "wmo-loading" }, [
    el("span", { class: "wmo-spinner", "aria-hidden": "true" }),
    el("span", undefined, ["Loading map…"]),
  ]);
  const retryBtn = el("button", { type: "button", class: "wmo-retry" }, ["Retry"]);
  const errorEl = el("div", { class: "wmo-error", hidden: true }, [
    el("span", undefined, ["Could not load the world map."]),
    retryBtn,
  ]);

  instrument.append(globeEl, ring, sunRotor, rulerRing, latRuler, thumbRotor, loadingEl, errorEl);
  stage.appendChild(instrument);
  root.appendChild(stage);
  host.replaceChildren(root);

  // ---- small helpers ----

  /** Positive modulo (the wrap-around primitive). */
  const wrapPos = (v: number, m: number): number => ((v % m) + m) % m;

  const addTo = (map: Map<string, SVGPathElement[]>, key: string, path: SVGPathElement): void => {
    const list = map.get(key);
    if (list) list.push(path);
    else map.set(key, [path]);
  };

  // ---- geometry (SVG user units ⇄ degrees ⇄ strip px) ----

  /** The strip px y of a latitude. */
  const yOfLat = (deg: number): number => ((90 - deg) / 180) * stripH;
  /** The strip px x of a longitude (relative to the strip's left edge;
   *  calibrated — see {@link LNG_X0}). */
  const xOfLng = (deg: number): number => (LNG_X0 + (deg * VB_W) / 360) * (W / VB_W);
  /** The viewport-left strip px (wrapped into [0, W)). */
  const oxOf = (): number => wrapPos(xOfLng(lngCont) - globe / 2, W);
  /** The viewport-top strip px (clamped to the ±LAT_LIMIT band). */
  const oyOf = (): number => {
    const yMin = yOfLat(LAT_LIMIT);
    const yMax = yOfLat(-LAT_LIMIT) - globe;
    const y = yOfLat(lat) - globe / 2;
    if (yMax < yMin) return (yMin + yOfLat(-LAT_LIMIT) - globe) / 2; // degenerate: center
    return Math.min(yMax, Math.max(yMin, y));
  };
  /** The latitude the viewport is clamped to. */
  const clampLat = (deg: number): number => {
    const halfBand = (globe / stripH) * 90; // half the visible band, degrees
    const max = 90 - halfBand;
    const min = -90 + halfBand;
    if (max < min) return 0;
    return Math.min(max, Math.max(min, deg));
  };

  // ---- the instrument update (thumb / lat strip / sun + colors) ----

  const updateInstruments = (): void => {
    if (S <= 0) return;
    // 1. the map track
    track.style.transform = `translate(${(-oxOf()).toFixed(2)}px, ${(-oyOf()).toFixed(2)}px)`;
    // 2. the longitude thumb (continuous rotation — no wrap jumps)
    thumbRotor.style.transform = `rotate(${(-lngCont).toFixed(2)}deg)`;
    // 3. the latitude strip (CSS centers it; the offset slides lat under
    //    the center line)
    latStrip.style.transform = `translateX(calc(-50% - ${(lat * latPxPerDeg()).toFixed(2)}px))`;
    // 4. the sun + the time-of-day palette (wrapped longitude)
    const wrappedLng = wrapPos(lngCont + 180, 360) - 180;
    const hour = localHourAt(wrappedLng);
    sunRotor.style.transform = `rotate(${((hour - 12) * 15).toFixed(2)}deg)`;
    const palette = paletteForHour(hour);
    instrument.style.setProperty("--wmo-sun-color", palette.sunColor);
    instrument.style.setProperty("--wmo-sun-glow", palette.sunGlow);
    instrument.style.setProperty("--wmo-map-filter", palette.mapFilter);
    instrument.style.setProperty("--wmo-atmosphere", palette.atmosphere);
    sunLabel.textContent = palette.label;
  };

  /** Latitude ruler scale (px per degree) — the reference's 15px/deg at 600px. */
  const latPxPerDeg = (): number => Math.max(6, Math.round((S / LAT_REF_SIZE) * LAT_PX_PER_DEG_REF));

  // ---- layout: size the instrument + build the rulers ----

  const buildCircularRuler = (): void => {
    rulerRing.replaceChildren();
    const radius = ruler / 2;
    for (let i = 0; i < 360; i++) {
      const isMajor = i % 10 === 0;
      const tick = el("div", { class: isMajor ? "wmo-tick major" : "wmo-tick minor" });
      tick.style.transform = `translate(-50%, 0) rotate(${i}deg)`;
      tick.style.transformOrigin = `center ${radius}px`;
      rulerRing.appendChild(tick);
    }
    for (let i = 0; i < 360; i += 30) {
      const label = el("div", { class: "wmo-tick-label" }, [String(i)]);
      const rad = (i * Math.PI) / 180;
      const r = radius - 25;
      label.style.left = `${radius + r * Math.sin(rad)}px`;
      label.style.top = `${radius - r * Math.cos(rad)}px`;
      rulerRing.appendChild(label);
    }
  };

  const buildLatRuler = (): void => {
    latStrip.replaceChildren();
    const px = latPxPerDeg();
    latStrip.style.width = `${(180 + 10) * px}px`;
    for (let deg = -90; deg <= 90; deg++) {
      const item = el("div", { class: "wmo-lat-item" });
      item.style.left = `${(deg + 90) * px}px`;
      let tickClass = "wmo-lat-tick minor";
      if (deg % 10 === 0) {
        tickClass = "wmo-lat-tick major";
        const label = el("div", { class: deg === 0 ? "wmo-lat-label zero" : "wmo-lat-label" }, [
          `${Math.abs(deg)}°`,
        ]);
        item.appendChild(label);
      } else if (deg % 5 === 0) {
        tickClass = "wmo-lat-tick medium";
      }
      item.appendChild(el("div", { class: tickClass }));
      latStrip.appendChild(item);
    }
  };

  const layout = (): void => {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (w < 40 || h < 40) return; // host not laid out (hidden dock panel)
    const next = Math.max(MIN_INSTRUMENT, Math.min(w, h) - 8);
    if (next === S) return;
    S = next;
    globe = Math.round(S * GLOBE_FRAC);
    ruler = Math.round(S * RULER_FRAC);
    W = globe * STRIP_PER_GLOBE;
    stripH = (W * VB_H) / VB_W;

    instrument.style.width = `${S}px`;
    instrument.style.height = `${S}px`;
    globeEl.style.width = `${globe}px`;
    globeEl.style.height = `${globe}px`;
    rulerRing.style.width = `${ruler}px`;
    rulerRing.style.height = `${ruler}px`;
    thumbRotor.style.width = `${ruler}px`;
    thumbRotor.style.height = `${ruler}px`;

    // the map strips render at the fixed scale
    track.style.width = `${2 * W}px`;
    track.style.height = `${stripH.toFixed(2)}px`;
    for (const s of [svgA, svgB]) {
      if (!s) continue;
      s.setAttribute("width", String(W));
      s.setAttribute("height", stripH.toFixed(2));
    }
    if (svgB) svgB.style.left = `${W}px`; // the wrap-around copy
    markersEl.style.width = `${2 * W}px`;
    markersEl.style.height = `${stripH.toFixed(2)}px`;

    buildCircularRuler();
    buildLatRuler();
    lat = clampLat(lat);
    if (mapBuilt) renderMarkers();
    updateInstruments();
  };

  // ---- drag panning (mouse via trackMouseDrag, touch/pen via capture) ----

  const stopInertia = (): void => {
    if (inertiaRaf != null) {
      cancelAnimationFrame(inertiaRaf);
      inertiaRaf = null;
    }
  };

  const stopPan = (): void => {
    if (panRaf != null) {
      cancelAnimationFrame(panRaf);
      panRaf = null;
    }
  };

  const beginDrag = (clientX: number, clientY: number): void => {
    if (dragging || S <= 0) return;
    stopInertia();
    stopPan();
    dragging = true;
    dragMoved = false;
    dragStartX = clientX;
    dragStartY = clientY;
    lastX = clientX;
    lastY = clientY;
    lastT = performance.now();
    velocityX = 0;
    instrument.classList.add("wmo-dragging", "wmo-instant");
  };

  /** Pan by the event delta + measure the release velocity for inertia. */
  const dragMove = (clientX: number, clientY: number, measureVelocity: boolean): void => {
    if (!dragging || W <= 0) return;
    const dx = clientX - lastX;
    const dy = clientY - lastY;
    if (Math.abs(clientX - dragStartX) + Math.abs(clientY - dragStartY) > DRAG_THRESHOLD_PX) {
      dragMoved = true;
    }
    const now = performance.now();
    const dt = now - lastT;
    if (measureVelocity && dt > 0) velocityX = dx / dt; // px/ms
    lastX = clientX;
    lastY = clientY;
    lastT = now;
    lngCont -= (dx / W) * 360;
    lat = clampLat(lat + (dy / stripH) * 180);
    updateInstruments();
  };

  const endDrag = (): void => {
    if (!dragging) return;
    dragging = false;
    instrument.classList.remove("wmo-dragging", "wmo-instant");
    if (!destroyed && Math.abs(velocityX) > INERTIA_START) startInertia(velocityX);
  };

  const startInertia = (v0Start: number): void => {
    let v0 = v0Start;
    let last = performance.now();
    instrument.classList.add("wmo-instant");
    const step = (): void => {
      if (destroyed) {
        inertiaRaf = null;
        instrument.classList.remove("wmo-instant");
        return;
      }
      const now = performance.now();
      const dt = Math.min(48, now - last);
      last = now;
      v0 *= Math.pow(0.994, dt); // frame-rate independent decay
      if (Math.abs(v0) < INERTIA_STOP) {
        inertiaRaf = null;
        instrument.classList.remove("wmo-instant");
        return;
      }
      lngCont -= (v0 * dt * 360) / W;
      updateInstruments();
      inertiaRaf = requestAnimationFrame(step);
    };
    inertiaRaf = requestAnimationFrame(step);
  };

  const onPointerDown = (ev: PointerEvent): void => {
    if (ev.target instanceof Element && ev.target.closest(".wmo-loading, .wmo-error")) return;
    if (ev.pointerType === "mouse") {
      if (ev.button !== 0 || dragSession != null) return;
      beginDrag(ev.clientX, ev.clientY);
      dragSession = trackMouseDrag({
        move: (e) => dragMove(e.clientX, e.clientY, true),
        end: () => {
          dragSession = null;
          endDrag();
        },
      });
      return;
    }
    // touch / pen: element-level pointer capture (no document listeners)
    if (activePointerId !== null) return;
    try {
      instrument.setPointerCapture(ev.pointerId);
    } catch {
      return;
    }
    activePointerId = ev.pointerId;
    beginDrag(ev.clientX, ev.clientY);
  };

  const onPointerMove = (ev: PointerEvent): void => {
    if (activePointerId !== ev.pointerId) return;
    dragMove(ev.clientX, ev.clientY, false);
  };

  const onPointerUp = (ev: PointerEvent): void => {
    if (activePointerId !== ev.pointerId) return;
    activePointerId = null;
    try {
      instrument.releasePointerCapture(ev.pointerId);
    } catch {
      /* already released */
    }
    endDrag();
  };

  // ---- hover (delegated; one class-churn per region change) ----

  let hoverKey: string | null = null;
  let hoverPaths: SVGPathElement[] = [];

  const updateHover = (target: Element | null): void => {
    if (!mapBuilt) return;
    const path = target instanceof Element ? (target.closest("path[data-country]") as SVGPathElement | null) : null;
    let key: string | null = null;
    let paths: SVGPathElement[] = [];
    if (path) {
      const sel = ctx.getSelection();
      const countryId = path.getAttribute("data-country");
      const provinceId = path.getAttribute("data-province");
      const selCountry = effectiveCountryId(sel);
      if (provinceId && countryId && selCountry === countryId) {
        key = `p:${provinceId}`;
        paths = provinceIndex.get(provinceId) ?? [];
      } else if (countryId) {
        key = `c:${countryId}`;
        paths = countryIndex.get(countryId) ?? [];
      }
    }
    if (key === hoverKey) return;
    for (const p of hoverPaths) p.classList.remove("wmo-hover");
    hoverKey = key;
    hoverPaths = paths;
    for (const p of hoverPaths) p.classList.add("wmo-hover");
  };

  const onPointerOver = (ev: PointerEvent): void => {
    if (dragging) return;
    updateHover(ev.target instanceof Element ? ev.target : null);
  };

  const onPointerOut = (ev: PointerEvent): void => {
    if (dragging) return;
    const to = ev.relatedTarget;
    const stillOnMap = to instanceof Element && to.closest("path[data-country]") != null;
    if (!stillOnMap) updateHover(null);
  };

  // ---- drill activation (delegated click) ----

  /** The country the current selection lives in (selected or derived from
   *  the province id's "XX-" prefix). */
  const effectiveCountryId = (sel: GeoSelection): string | null =>
    sel.countryId ?? (sel.provinceId != null ? sel.provinceId.split("-")[0] : null);

  const activate = (target: Element | null): void => {
    const sel = ctx.getSelection();
    const path =
      target instanceof Element ? (target.closest("path[data-country]") as SVGPathElement | null) : null;
    if (!path) {
      // ocean / polar band: step one level back up
      if (sel.provinceId != null) ctx.select({ provinceId: null });
      else if (sel.countryId != null) ctx.select({ countryId: null });
      return;
    }
    const countryId = path.getAttribute("data-country");
    const provinceId = path.getAttribute("data-province");
    if (!countryId) return;
    const selCountry = effectiveCountryId(sel);
    if (selCountry === countryId) {
      // inside the selected country: provinces drill one level deeper
      if (provinceId && provinceId !== sel.provinceId) ctx.select({ provinceId });
    } else if (countryId !== sel.countryId) {
      // another country: jump the selection there (the app resolves its
      // continent)
      ctx.select({ countryId });
    }
  };

  const onClick = (ev: MouseEvent): void => {
    if (dragging || dragMoved) return; // that was a pan, not a click
    if (ev.target instanceof Element && ev.target.closest(".wmo-loading, .wmo-error")) return;
    activate(ev.target instanceof Element ? ev.target : null);
  };

  // ---- keyboard ----

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (S <= 0) return;
    const panLng = 10;
    const panLat = 6;
    switch (ev.key) {
      case "ArrowLeft":
        ev.preventDefault();
        stopInertia();
        lngCont -= panLng;
        updateInstruments();
        break;
      case "ArrowRight":
        ev.preventDefault();
        stopInertia();
        lngCont += panLng;
        updateInstruments();
        break;
      case "ArrowUp":
        ev.preventDefault();
        stopInertia();
        lat = clampLat(lat + panLat);
        updateInstruments();
        break;
      case "ArrowDown":
        ev.preventDefault();
        stopInertia();
        lat = clampLat(lat - panLat);
        updateInstruments();
        break;
      case "Escape": {
        ev.preventDefault();
        const sel = ctx.getSelection();
        if (sel.provinceId != null) ctx.select({ provinceId: null });
        else if (sel.countryId != null) ctx.select({ countryId: null });
        else if (sel.continentId != null) ctx.select({ continentId: null });
        break;
      }
      default:
        break;
    }
  };

  // ---- drill-level highlight state ----

  let styledOn: SVGPathElement[] = [];
  let styledContIn: SVGPathElement[] = [];
  let styledCountryOf: SVGPathElement[] = [];

  const swapClass = (prev: SVGPathElement[], next: SVGPathElement[], cls: string): SVGPathElement[] => {
    if (prev !== next) for (const p of prev) p.classList.remove(cls);
    for (const p of next) p.classList.add(cls);
    return next;
  };

  // ---- markers + region centers ----

  /** Bbox center of a region (SVG user units); the largest piece wins (the
   *  mainland heuristic for multi-island countries). Cached per region. */
  const regionCenter = (regionId: string): { x: number; y: number } | null => {
    if (centerCache.has(regionId)) return centerCache.get(regionId) ?? null;
    const paths = provinceIndex.get(regionId) ?? countryIndex.get(regionId);
    let best: { x: number; y: number } | null = null;
    let bestArea = -1;
    if (paths) {
      for (const path of paths) {
        try {
          const b = path.getBBox();
          const area = b.width * b.height;
          if (area > bestArea) {
            bestArea = area;
            best = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
          }
        } catch {
          /* not rendered (hidden panel) — skip this piece */
        }
      }
    }
    centerCache.set(regionId, best);
    return best;
  };

  const renderMarkers = (): void => {
    markersEl.replaceChildren();
    if (!mapBuilt || W <= 0) return;
    const k = W / VB_W; // SVG user units → strip px
    // pinned locations (one pin per strip copy — they wrap with the map)
    for (const location of ctx.getLocations()) {
      const center = regionCenter(location.regionId);
      if (!center) continue; // e.g. a continent-level or unmapped region
      for (const copy of [0, 1]) {
        const marker = el("div", { class: "wmo-marker", title: location.name });
        marker.style.left = `${((center.x + copy * VB_W) * k).toFixed(2)}px`;
        marker.style.top = `${(center.y * k).toFixed(2)}px`;
        markersEl.appendChild(marker);
      }
    }
    // the active marker on the selected country/province (like the
    // reference's selectCountry circleMarker)
    const sel = ctx.getSelection();
    const activeId = sel.provinceId ?? sel.countryId;
    if (activeId != null) {
      const center = regionCenter(activeId);
      if (center) {
        for (const copy of [0, 1]) {
          const marker = el("div", { class: "wmo-marker wmo-marker-active" });
          marker.style.left = `${((center.x + copy * VB_W) * k).toFixed(2)}px`;
          marker.style.top = `${(center.y * k).toFixed(2)}px`;
          markersEl.appendChild(marker);
        }
      }
    }
  };

  // ---- animated pan to a selection ----

  /** Adjust `target` by ±360 so it is the shortest rotation from `from`. */
  const nearestLng = (from: number, target: number): number => {
    let t = target;
    while (t - from > 180) t -= 360;
    while (t - from < -180) t += 360;
    return t;
  };

  /** The center (SVG user units) the selection should pan to — the selected
   *  country/province's mainland center, or the member-centroid for a
   *  continent. Null at world level (no pan). */
  const selectionCenter = (): { x: number; y: number } | null => {
    const sel = ctx.getSelection();
    if (sel.provinceId != null) return regionCenter(sel.provinceId);
    if (sel.countryId != null) return regionCenter(sel.countryId);
    if (sel.continentId != null) {
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (const country of ctx.getCountries(sel.continentId)) {
        const c = regionCenter(country.id);
        if (c) {
          sx += c.x;
          sy += c.y;
          n += 1;
        }
      }
      return n > 0 ? { x: sx / n, y: sy / n } : null;
    }
    return null;
  };

  const animatePanTo = (targetLng: number, targetLat: number): void => {
    stopInertia();
    stopPan();
    const fromLng = lngCont;
    const fromLat = lat;
    const toLng = nearestLng(fromLng, targetLng);
    const toLat = clampLat(targetLat);
    if (Math.abs(toLng - fromLng) < 0.01 && Math.abs(toLat - fromLat) < 0.01) return;
    const t0 = performance.now();
    const ease = (t: number): number => 1 - Math.pow(1 - t, 3); // ease-out cubic
    instrument.classList.add("wmo-instant");
    const step = (): void => {
      if (destroyed) {
        panRaf = null;
        return;
      }
      const now = performance.now();
      const t = Math.min(1, (now - t0) / PAN_MS);
      const e = ease(t);
      lngCont = fromLng + (toLng - fromLng) * e;
      lat = fromLat + (toLat - fromLat) * e;
      updateInstruments();
      if (t < 1) {
        panRaf = requestAnimationFrame(step);
      } else {
        panRaf = null;
        instrument.classList.remove("wmo-instant");
      }
    };
    panRaf = requestAnimationFrame(step);
  };

  // ---- selection-driven state (highlight + pan + markers) ----

  const applyState = (): void => {
    const sel = ctx.getSelection();
    const level = sel.provinceId != null ? "province" : sel.countryId != null ? "country" : sel.continentId != null ? "continent" : "world";
    // ONE attribute drives the "dim the rest" cascade in CSS
    track.dataset.drill = level;

    if (mapBuilt) {
      // the accent-filled region: the selected country (its pieces + its
      // provinces) — or just the selected province at the deepest level
      let onPaths: SVGPathElement[] = [];
      if (sel.provinceId != null) {
        onPaths = provinceIndex.get(sel.provinceId) ?? countryIndex.get(effectiveCountryId(sel) ?? "") ?? [];
      } else if (sel.countryId != null) {
        onPaths = countryIndex.get(sel.countryId) ?? [];
      }
      styledOn = swapClass(styledOn, onPaths, "wmo-on");

      // continent level: tint every member country's paths
      let contInPaths: SVGPathElement[] = [];
      if (level === "continent" && sel.continentId != null) {
        for (const country of ctx.getCountries(sel.continentId)) {
          const paths = countryIndex.get(country.id);
          if (paths) contInPaths = contInPaths.concat(paths);
        }
      }
      styledContIn = swapClass(styledContIn, contInPaths, "wmo-cont-in");

      // province level: the containing country becomes the stroked outline
      let countryOfPaths: SVGPathElement[] = [];
      if (sel.provinceId != null) {
        countryOfPaths = countryIndex.get(effectiveCountryId(sel) ?? "") ?? [];
      }
      styledCountryOf = swapClass(styledCountryOf, countryOfPaths, "wmo-country-of");

      // the hover region may have changed meaning across levels — recompute
      for (const p of hoverPaths) p.classList.remove("wmo-hover");
      hoverKey = null;
      hoverPaths = [];

      // pan to the selection + refresh the markers (incl. the active one)
      renderMarkers();
      const center = selectionCenter();
      if (center && S > 0) {
        // SVG user units → degrees (calibrated — see LNG_X0)
        const targetLng = ((center.x - LNG_X0) * 360) / VB_W;
        const targetLat = 90 - (center.y / VB_H) * 180;
        animatePanTo(targetLng, targetLat);
      }
    }
  };

  // ---- map build (from the shared template) ----

  let svgA: SVGSVGElement | null = null;
  let svgB: SVGSVGElement | null = null;

  const buildMap = (template: SVGGElement): void => {
    const cloneA = template.cloneNode(true) as SVGGElement;
    const cloneB = template.cloneNode(true) as SVGGElement;
    // svgEl returns SVGElement; createElementNS("…", "svg") is an
    // SVGSVGElement at runtime (sound narrowing cast)
    const stripA = svgEl("svg", { class: "wmo-map", viewBox: `0 0 ${VB_W} ${VB_H}`, "aria-hidden": "true" }) as unknown as SVGSVGElement;
    const stripB = svgEl("svg", { class: "wmo-map", viewBox: `0 0 ${VB_W} ${VB_H}`, "aria-hidden": "true" }) as unknown as SVGSVGElement;
    svgA = stripA;
    svgB = stripB;
    stripA.style.left = "0px";
    stripA.appendChild(cloneA);
    stripB.appendChild(cloneB);
    track.replaceChildren(stripA, stripB, markersEl);
    // size the strips for the current instrument (later resizes via layout())
    const w = W || 400;
    const sh = (w * VB_H) / VB_W;
    for (const s of [stripA, stripB]) {
      s.setAttribute("width", String(w));
      s.setAttribute("height", sh.toFixed(2));
    }
    stripB.style.left = `${w}px`;
    markersEl.style.width = `${2 * w}px`;
    markersEl.style.height = `${sh.toFixed(2)}px`;
    // ONE pass builds the region indexes for both copies
    track.querySelectorAll("path[data-country]").forEach((node) => {
      const path = node as SVGPathElement;
      const countryId = path.getAttribute("data-country");
      if (countryId) addTo(countryIndex, countryId, path);
      const provinceId = path.getAttribute("data-province");
      if (provinceId) addTo(provinceIndex, provinceId, path);
    });
    mapBuilt = true;
  };

  const startLoad = (): void => {
    loadingEl.hidden = false;
    errorEl.hidden = true;
    loadWorldMapTemplate().then(
      (template) => {
        if (destroyed) return;
        buildMap(template);
        loadingEl.hidden = true;
        layout();
        applyState();
      },
      (err: unknown) => {
        if (destroyed) return;
        loadingEl.hidden = true;
        errorEl.hidden = false;
        console.warn("[world-map-orb] map asset unavailable", err);
      },
    );
  };

  // ---- wire up ----

  instrument.addEventListener("pointerdown", onPointerDown);
  instrument.addEventListener("pointermove", onPointerMove);
  instrument.addEventListener("pointerup", onPointerUp);
  instrument.addEventListener("pointercancel", onPointerUp);
  instrument.addEventListener("pointerover", onPointerOver);
  instrument.addEventListener("pointerout", onPointerOut);
  instrument.addEventListener("click", onClick);
  instrument.addEventListener("keydown", onKeyDown);
  retryBtn.addEventListener("click", startLoad);

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => layout());
    resizeObserver.observe(host);
  }

  const unsubscribe = ctx.onSelectionChange(() => applyState());

  // the solar time creeps with real time — refresh the sun periodically
  const sunTimer = window.setInterval(() => {
    if (!destroyed && !dragging) updateInstruments();
  }, SUN_TICK_MS);

  layout();
  updateInstruments();
  startLoad();

  // ---- dispose ----

  return () => {
    if (destroyed) return;
    destroyed = true;
    unsubscribe();
    stopInertia();
    stopPan();
    window.clearInterval(sunTimer);
    if (dragSession != null) {
      dragSession.cancel();
      dragSession = null;
    }
    resizeObserver?.disconnect();
    resizeObserver = null;
    instrument.removeEventListener("pointerdown", onPointerDown);
    instrument.removeEventListener("pointermove", onPointerMove);
    instrument.removeEventListener("pointerup", onPointerUp);
    instrument.removeEventListener("pointercancel", onPointerUp);
    instrument.removeEventListener("pointerover", onPointerOver);
    instrument.removeEventListener("pointerout", onPointerOut);
    instrument.removeEventListener("click", onClick);
    instrument.removeEventListener("keydown", onKeyDown);
    host.replaceChildren();
  };
}
