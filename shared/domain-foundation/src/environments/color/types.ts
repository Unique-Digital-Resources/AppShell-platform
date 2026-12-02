/**
 * Color Domain Foundation — Type Model + Color Math
 * ===================================================
 *
 * Headless DIGITAL COLORS foundation (the "color" environment), two
 * concerns in one pure module:
 *
 *   1. COLOR MATH — hex ⇄ rgb ⇄ hsl ⇄ hsv conversions, canonical hex
 *      form ("#rrggbb" lowercase), the 24-bit numeric encoding used by
 *      timeline keyframes (0xRRGGBB) and channel-lerp helpers for
 *      ANIMATING between colors in RGB space.
 *   2. SWATCH / PALETTE MODEL — the processed-object side: palettes
 *      (named, renameable, bound to a docking panel as its tab) each
 *      owning an ordered list of swatches (a color + an optional ICON
 *      marker rendered in its center). The no-duplicate rule is an
 *      OPERATION semantic: adding a color that already exists MOVES the
 *      existing swatch to the first index instead of appending.
 *
 * Follows the domain-foundation conventions (mirrors audio / node-graph):
 *   - Stable, opaque counter-issued ids ("cp{n}" palettes, "sw{n}"
 *     swatches).
 *   - Operations are value-type discriminated unions applied through
 *     `applyColorOperation` (clone → mutate → normalize → validate).
 *   - Outcomes carry inverse data for undo.
 *   - Whole-state validation + deterministic normalization.
 *   - NO DOM, no canvas, no rendering — the wheel/circle/ramp/ranges
 *     editors are reusable UI components over this math.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

// ─── Color math ──────────────────────────────────────────────────────────────

/** RGB triple, channels 0–255 (integers after normalization). */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** HSL triple: hue 0–360 (degrees), saturation + lightness 0–1. */
export interface Hsl {
  h: number;
  s: number;
  l: number;
}

/** HSV triple: hue 0–360, saturation + value 0–1. */
export interface Hsv {
  h: number;
  s: number;
  v: number;
}

/** Is this a parseable hex color ("#rgb", "#rrggbb", "#rrggbbaa" — alpha
 *  dropped, the model is opaque)? */
export function isValidHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{3}$|^#[0-9a-fA-F]{6}$|^#[0-9a-fA-F]{8}$/.test(value.trim());
}

/** Canonicalize any valid hex form to "#rrggbb" lowercase (3-digit
 *  expanded, alpha dropped). Returns null for unparseable values. */
export function normalizeHexColor(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(v)) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  }
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{8}$/.test(v)) return v.slice(0, 7);
  return null;
}

/** Hex → RGB (black for invalid input — callers validate when it matters). */
export function hexToRgb(hex: string): Rgb {
  const n = normalizeHexColor(hex);
  if (!n) return { r: 0, g: 0, b: 0 };
  return {
    r: parseInt(n.slice(1, 3), 16),
    g: parseInt(n.slice(3, 5), 16),
    b: parseInt(n.slice(5, 7), 16),
  };
}

/** RGB → canonical hex (channels clamped + rounded). */
export function rgbToHex({ r, g, b }: Rgb): string {
  const c = (v: number): string =>
    Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** RGB → HSL (h 0–360, s/l 0–1). */
export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rr) h = ((gg - bb) / d + (gg < bb ? 6 : 0)) * 60;
  else if (max === gg) h = ((bb - rr) / d + 2) * 60;
  else h = ((rr - gg) / d + 4) * 60;
  return { h, s, l };
}

/** HSL → RGB. */
export function hslToRgb({ h, s, l }: Hsl): Rgb {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(1, s));
  const ll = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

/** RGB → HSV (h 0–360, s/v 0–1). */
export function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rr) h = ((gg - bb) / d + (gg < bb ? 6 : 0)) * 60;
    else if (max === gg) h = ((bb - rr) / d + 2) * 60;
    else h = ((rr - gg) / d + 4) * 60;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/** HSV → RGB. */
export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(1, s));
  const vv = Math.max(0, Math.min(1, v));
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

/** Hex ⇄ HSL / HSV convenience. */
export function hexToHsl(hex: string): Hsl {
  return rgbToHsl(hexToRgb(hex));
}
export function hslToHex(hsl: Hsl): string {
  return rgbToHex(hslToRgb(hsl));
}
export function hexToHsv(hex: string): Hsv {
  return rgbToHsv(hexToRgb(hex));
}
export function hsvToHex(hsv: Hsv): string {
  return rgbToHex(hsvToRgb(hsv));
}

/**
 * HSV → HSL with EXACT float math (no RGB round-trip): the HUE passes
 * through untouched — even for degenerate saturation/value — so converting
 * between the two editor models never quantizes the hue. Used by the color
 * store to keep the ranges' HSL props and the wheel's HSV floats in exact
 * agreement (no hex round-trip wobble between editors).
 */
export function hsvToHsl({ h, s, v }: Hsv): Hsl {
  const ss = Math.max(0, Math.min(1, s));
  const vv = Math.max(0, Math.min(1, v));
  const l = vv * (1 - ss / 2);
  const m = Math.min(l, 1 - l);
  const sl = l <= 0 || l >= 1 ? 0 : (vv - l) / m;
  return { h: ((h % 360) + 360) % 360, s: sl, l };
}

/**
 * HSL → HSV with EXACT float math (the twin of {@link hsvToHsl}) — the hue
 * passes through untouched, degenerate lightness included.
 */
export function hslToHsv({ h, s, l }: Hsl): Hsv {
  const ss = Math.max(0, Math.min(1, s));
  const ll = Math.max(0, Math.min(1, l));
  const v = ll + ss * Math.min(ll, 1 - ll);
  const sv = v <= 0 ? 0 : (2 * (v - ll)) / v;
  return { h: ((h % 360) + 360) % 360, s: sv, v };
}

/**
 * HUE-STICKY HSV read: when the hex is DEGENERATE (saturation 0 —
 * gray/white/black — or value 0 — pure black), the hue round-tripped from
 * 8-bit RGB is meaningless noise (black parses as h=0 = RED); the last
 * meaningful hue is used instead so dragging up from black returns to the
 * previous color's hue instead of jumping to red. Achromatic saturation is
 * still reported as-is — only the hue channel is sticky.
 */
export function hexToHsvSticky(hex: string, fallbackHue: number): Hsv {
  const hsv = hexToHsv(hex);
  if (hsv.s <= 0 || hsv.v <= 0) return { ...hsv, h: ((fallbackHue % 360) + 360) % 360 };
  return hsv;
}

/** HUE-STICKY HSL read — the HSL twin of {@link hexToHsvSticky}. */
export function hexToHslSticky(hex: string, fallbackHue: number): Hsl {
  const hsl = hexToHsl(hex);
  if (hsl.s <= 0 || hsl.l <= 0 || hsl.l >= 1) {
    return { ...hsl, h: ((fallbackHue % 360) + 360) % 360 };
  }
  return hsl;
}

/** Relative luminance 0–1 (perceptual weight). */
export function hexLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

// ─── Numeric encoding for timeline keyframes (0xRRGGBB) ─────────────────────

/** Encode "#rrggbb" as a 24-bit integer (keyframe value for the "color"
 *  channel). Invalid → 0 (black). */
export function encodeHexColor(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (r << 16) | (g << 8) | b;
}

/** Decode a 24-bit integer back to canonical hex. */
export function decodeHexColor(value: number): string {
  const v = Math.max(0, Math.min(0xffffff, Math.round(value)));
  return `#${((v >> 16) & 255).toString(16).padStart(2, "0")}${((v >> 8) & 255).toString(16).padStart(2, "0")}${(v & 255).toString(16).padStart(2, "0")}`;
}

/** Linear interpolation between two encoded colors in RGB space (per
 *  channel — the correct way to animate colors; interpolating the packed
 *  integers would bleed channels). */
export function lerpEncodedColors(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

// ─── Swatch / palette model ──────────────────────────────────────────────────

/** One gradient stop of a swatch (same shape as the canvas-2d shape
 *  gradients: position 0–1 + canonical hex). */
export interface SwatchGradientStop {
  position: number;
  color: string;
}

/** One saved color: the color itself + an optional ICON marker rendered
 *  in the swatch's center (the reusable grid owns the icon glyph set;
 *  the id is an opaque short string persisted here). A swatch may instead
 *  (or additionally) hold a GRADIENT — a saved fill recipe of 2–16 sorted
 *  stops (applying it converts the target shape to that gradient);
 *  `color` stays the swatch's base color (the first stop's) so the
 *  current-color fallback keeps working. */
export interface Swatch {
  /** Stable opaque id, e.g. "sw4". */
  id: string;
  /** Canonical "#rrggbb" (a gradient swatch: its FIRST stop's color). */
  color: string;
  /** Icon marker id or null (UI glyph set decides rendering). */
  icon: string | null;
  /** Gradient stops (sorted by position, 2–16, canonical colors) or null
   *  for a plain solid swatch. */
  gradient?: SwatchGradientStop[] | null;
  /** The saved fill MODE this swatch captures — determined automatically
   *  from the fill it was saved from (solid / linear / radial; extensible
   *  for future fill modes). Absent/null + no gradient = solid; with a
   *  gradient it defaults to "linear". */
  fillType?: SwatchFillType | null;
  /** The gradient's LOCAL geometry captured with the fill (the gradient
   *  points' local positions: the linear axis endpoints, the radial
   *  center / radius / radius-end) — applying the swatch restores the
   *  points where they were. Absent = the shape keeps its own axis. */
  fillAxis?: SwatchFillAxis | null;
}

/** The fill modes a swatch can capture (the color system's shading
 *  models; future modes plug in here). */
export type SwatchFillType = "solid" | "linear" | "radial";

/** A gradient fill's LOCAL geometry in the shape's normalized space. */
export interface SwatchFillAxis {
  /** Linear axis start. */
  start?: { x: number; y: number } | null;
  /** Linear axis end. */
  end?: { x: number; y: number } | null;
  /** Radial center. */
  center?: { x: number; y: number } | null;
  /** Radial radius (normalized to the bounding-box diagonal). */
  radius?: number | null;
  /** Radial radius-end handle (the free point). */
  radiusEnd?: { x: number; y: number } | null;
}

/** A named, renameable palette of swatches — the model behind ONE picker
 *  tab: the palette's name is the tab's (renameable) label, and
 *  `panelId` binds it to its docking panel (the tab container). */
export interface ColorPalette {
  /** Stable opaque id, e.g. "cp1". */
  id: string;
  /** Display name (the tab label). */
  name: string;
  /** Ordered swatches (index 0 = first grid cell). */
  swatches: Swatch[];
  /** The docking panel id this palette is shown in (null = unbound; the
   *  document engine's self-healing pairs unbound palettes with unbound
   *  color-picker panels). */
  panelId: string | null;
}

/** Engine state: the palette list + the shared id counter. */
export interface ColorState {
  palettes: ColorPalette[];
  /** Monotonic id counter, part of state (like AudioState.nextId). */
  nextId: number;
}

/** Upper bound per palette (defensive import cap). */
export const MAX_SWATCHES_PER_PALETTE = 512;

/** Upper bound of gradient stops per swatch (parity with shape gradients). */
export const MAX_SWATCH_GRADIENT_STOPS = 16;

/**
 * Canonicalize raw gradient stops: positions clamped to [0,1] + rounded to
 * 4 decimals, colors canonicalized (stops with unparseable colors drop),
 * sorted by position, capped at MAX_SWATCH_GRADIENT_STOPS. Returns null
 * when fewer than 2 stops survive (not a gradient — a solid swatch).
 */
export function canonicalizeSwatchGradient(
  stops: ReadonlyArray<{ position: number; color: string }> | null | undefined,
): SwatchGradientStop[] | null {
  if (stops == null) return null;
  const out: SwatchGradientStop[] = [];
  for (const stop of stops) {
    const color = normalizeHexColor(String(stop?.color ?? ""));
    if (color == null) continue;
    const position = Math.max(0, Math.min(1, Number(stop?.position)));
    if (!Number.isFinite(position)) continue;
    out.push({ position: Math.round(position * 10000) / 10000, color });
  }
  out.sort((a, b) => a.position - b.position);
  if (out.length < 2) return null;
  return out.slice(0, MAX_SWATCH_GRADIENT_STOPS);
}

/**
 * A swatch's DUPLICATE SIGNATURE: solid swatches compare by base color,
 * gradient swatches by their full stop list ("g:0:#aabbcc;1:#ffffff" /
 * "s:#aabbcc"). The no-duplicate rule matches signatures — a solid red and
 * a red→blue gradient are different swatches.
 */
export function swatchSignature(
  swatch: Pick<Swatch, "color" | "gradient"> & { fillType?: SwatchFillType | null },
): string {
  const gradient = canonicalizeSwatchGradient(swatch.gradient ?? null);
  if (gradient != null) {
    // the FILL TYPE is part of the identity: a radial and a linear gradient
    // of the same stops are DIFFERENT swatches (saving a radial never
    // "moves" an identical-linear swatch to the front instead)
    const fillType = swatch.fillType === "radial" ? "radial" : "linear";
    return `g:${fillType}:${gradient.map((s) => `${s.position.toFixed(4)}:${s.color}`).join(";")}`;
  }
  return `s:${normalizeHexColor(swatch.color) ?? swatch.color}`;
}
