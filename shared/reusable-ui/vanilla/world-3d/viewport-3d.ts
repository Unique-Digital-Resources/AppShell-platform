/**
 * Reusable UI (vanilla) — 3D Viewport (three.js, Blender-style grid floor)
 * ==========================================================================
 *
 * The reusable 3D WORLD viewport component. Renders the world-3d domain
 * state (unordered scene tree + TRS transforms + modifier stacks + turntable
 * camera) with three.js and provides the navigation model of the reference
 * 3D application (Blender), reproduced from its PUBLIC documented behavior
 * (no source code consulted — mechanism re-derived from first principles):
 *
 *   GRID FLOOR (visual + mechanism 1:1 in spirit):
 *   - ground grid on the XY plane, Z up; minor lines with a MAJOR line every
 *     10 units (majors clearly bolder + brighter); the X axis line is RED,
 *     the Y axis line GREEN (bolder than the majors);
 *   - lines are shader-drawn and ANALYTICALLY ANTI-ALIASED (fwidth) with
 *     per-level widths + intensities, so they stay crisp at any zoom — the
 *     mechanism behind the reference's procedural grid;
 *   - DISPLAY-SPACE COLORS: three's output color-space transform exists only
 *     in built-in material shaders, so a custom ShaderMaterial would blend
 *     LINEAR working-space values (far too dark — the dark-theme bug) and
 *     setClearColor writes the framebuffer verbatim. Grid + background
 *     therefore flow as RAW sRGB channels end-to-end: alpha composites
 *     exactly like CSS on ANY theme;
 *   - ADAPTIVE SCALE: the grid's spacing is a power-of-ten "decade" that
 *     cross-fades as you zoom — zoom in and a 10× finer sub-grid fades in
 *     until it becomes the new minor grid; zoom out and the minors fade
 *     away until the majors take over. Never pops, always readable;
 *   - RADIAL DISTANCE FADE around the view center: solid near the center,
 *     dissolving gradually into the background "fog" (the infinite-floor
 *     look; orthographic derives the radius from the visible frustum);
 *   - THEME GUARD: if the grid and background luminances are too close, the
 *     grid lightens toward white — it stays readable on ANY theme.
 *
 *   NAVIGATION (mechanism 1:1 in spirit):
 *   - ZOOM TO CURSOR: wheel zoom dollies toward the world point under the
 *     cursor (ground-plane anchored; falls back to the view plane at the
 *     orbit target above the horizon) — the point stays exactly under the
 *     cursor while zooming, exactly like the reference;
 *   - TURNTABLE ORBIT around the view center (MMB drag, or Alt+LMB for
 *     two-button mice — the reference's "emulate 3-button mouse"); poles
 *     are clamped (elevation ±89.9°);
 *   - PAN moves the view center parallel to the screen (Shift+MMB /
 *     Shift+Alt+LMB), speed scaling with the zoom;
 *   - Ctrl+MMB vertical drag = zoom (reference parity);
 *   - touch: one finger orbits, two-finger pinch zooms to the midpoint,
 *     two-finger drag pans;
 *   - axis GIZMO (top-right): the reference's navigation ball — click an
 *     axis ball to snap to that view (animated smooth-view flight), drag
 *     the gizmo to orbit;
 *   - keyboard (canvas focused, numpad-style): 1/3/7 axis views (Ctrl for
 *     the opposite sides), 5 perspective⇄orthographic, . frame selected,
 *     Home frame all, Delete deletes the selection.
 *
 *   OBJECT RENDERING:
 *   - MODIFIER (array) INSTANCES: every object renders its EVALUATED stack
 *     (evaluateSceneInstances — instance 0 IS the object itself): one
 *     shared geometry + one shared material, one mesh per instance placed
 *     at the relative matrix M_base⁻¹·M_i (a single array reduces to the
 *     plain offset translation; capped at 400 instances per object);
 *   - SELECTION: the reference's SILHOUETTE OUTLINE — an inverted-hull
 *     clone (BackSide, slightly scaled up) per instance for solid kinds,
 *     an enlarged UNDERLAY ring for planes (no volume), tinted rays for
 *     empties. The ACTIVE object gets a brighter outline than the plain
 *     selection (selection mixed toward white).
 *
 *   TRANSFORM GIZMO (move / rotate / scale — three's TransformControls):
 *   - attaches to the ACTIVE object's node; G/R/S switch modes (the
 *     reference's muscle memory), the HUD toolbar toggles mode, space
 *     (Global/Local) and visibility; Ctrl/Cmd snaps to the grid decade /
 *     15° / 0.1 while held;
 *   - drags write the node's TRS back through the optional
 *     ctx.transformObject hook with one coalesceKey per drag (one drag =
 *     one undo step in the app); while dragging, the gizmo owns the node
 *     (updateScene defers until release) and suppresses pick + orbit.
 *
 * The component NEVER touches the domain engine or the layout — everything
 * flows through the {@link Viewport3dContext} contract (selection + camera
 * are transient mutations; gizmo transforms go to the optional
 * transformObject hook; structural intents go to `runCommand`).
 *
 * Theme: colors resolve from the shell's CSS variables (--board-bg,
 * --board-grid, --dock-ce …) and the component's own --vp3d-* tokens —
 * re-resolved on theme change; no hardcoded palette.
 *
 * Architecture position: shared/reusable-ui/vanilla/world-3d (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14.3, §18.
 */

import {
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Euler,
  FrontSide,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Camera,
  type Material,
} from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import {
  angleDeltaDegrees,
  evaluateSceneInstances,
  evaluatedInstanceCount,
  framingDistance,
  rayGroundIntersect,
  rayPlaneIntersect,
  sceneBounds,
  turntableEye,
  vec3,
  vec3Add,
  vec3Scale,
  vec3Sub,
  type Camera3dState,
  type SceneObject,
  type Transform3,
} from "@shared/domain-foundation";
import "../styles/viewport-3d.css";
import type { GizmoMode, Viewport3dActions, Viewport3dContext } from "./context";
import { el, svgEl } from "../docking/dom";

// ─── tuning constants (documented; the reference's feel, re-derived) ─────────

/** Turntable sensitivity: degrees of orbit per dragged pixel. */
const ORBIT_DEG_PER_PX = 0.4;
/** Wheel zoom: exponential factor per pixel of wheel delta (≈0.85/notch). */
const WHEEL_ZOOM_EXP = 0.0016;
/** Per-event zoom clamp (avoids teleporting on trackpad flings). */
const ZOOM_EVENT_CLAMP = 4;
/** Distance clamps (mirrors the domain's CAMERA_LIMITS). */
const MIN_DISTANCE = 0.05;
const MAX_DISTANCE = 5000;
/** Elevation clamp — the turntable never crosses the poles. */
const MAX_ELEVATION = 89.9;
/** Grid line intensities (relative alpha): majors clearly dominant, the
 *  finer sub-grid faint — the reference's hierarchy. */
const GRID_MINOR_ALPHA = 0.52;
const GRID_MAJOR_ALPHA = 0.95;
const GRID_SUB_ALPHA = 0.3;
/** Grid line widths in DEVICE pixels (the fwidth falloff is widened to
 *  match); axis lines are bolder than the majors. */
const GRID_MINOR_WIDTH = 1.15;
const GRID_MAJOR_WIDTH = 1.7;
const GRID_SUB_WIDTH = 1.0;
const GRID_AXIS_WIDTH = 2.2;
/** Radial fade: fully gone at this multiple of the camera distance. */
const GRID_FADE_RADIUS_FACTOR = 6;
/** …but never smaller than this (world units), so close-ups keep a floor. */
const GRID_FADE_RADIUS_MIN = 25;
/** Orthographic radial fade: half-diagonal of the visible frustum at the
 *  target plane × this factor (the floor always fills the view). */
const GRID_ORTHO_FADE_FACTOR = 1.35;
/** Theme guard: minimum luminance separation between grid and background. */
const GRID_CONTRAST_MIN = 0.06;

/** Selection silhouette: inverted-hull scale (relative, per axis). */
const OUTLINE_SCALE = 1.035;
/** Planes have no volume (a hull's backfaces never show) — an enlarged
 *  UNDERLAY ring instead, mostly covered by the base plane. */
const OUTLINE_PLANE_SCALE = 1.05;
/** Modifier instances: hard render cap per object (pathological stacks). */
const MAX_RENDER_INSTANCES = 400;

/** Camera-object draw size: the line frustum pyramid's depth (local −Z) and
 * base half extents; the up-triangle sits just above the eye. */
const CAMERA_DRAW_DEPTH = 1;
const CAMERA_DRAW_HALF = 0.35;
/** Camera-object FOV clamps in DEGREES (mirrors the domain CAMERA_LIMITS —
 *  a camera's size.x is its vertical FOV). */
const CAM_FOV_MIN = 5;
const CAM_FOV_MAX = 120;

/** Smooth-view flight duration (ms) for presets / framing. */
const FLIGHT_MS = 240;
/** Click-vs-drag threshold (px) for LMB picking. */
const CLICK_DRAG_PX = 4;

// ─── CSS-variable color resolution (themeable, no hardcoded palette) ─────────

interface Rgb {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Parse any CSS color the theme layer emits (hex / rgb() / rgba()). */
function parseCssColor(value: string, fallback: Rgb): Rgb {
  const v = value.trim().toLowerCase();
  let m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) {
    const n = parseInt(m[1], 16);
    return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255, a: 1 };
  }
  m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) {
    const h = m[1];
    const nib = (c: string) => parseInt(c + c, 16) / 255;
    return { r: nib(h[0]), g: nib(h[1]), b: nib(h[2]), a: 1 };
  }
  m = /^rgba?\(([^)]+)\)$/.exec(v);
  if (m) {
    const parts = m[1].split(",").map((p) => parseFloat(p.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      return { r: parts[0] / 255, g: parts[1] / 255, b: parts[2] / 255, a: parts.length > 3 ? parts[3] : 1 };
    }
  }
  return fallback;
}

/** The component's theme-dependent colors, resolved from CSS variables.
 *  Channels are RAW sRGB (display-space) values: the grid shader and the
 *  clear color consume them VERBATIM (no working-space conversion — see
 *  the header's grid-floor note), while three material colors convert
 *  properly via `setRGB(…, SRGBColorSpace)`. */
interface ViewportPalette {
  background: Rgb;
  grid: Rgb;
  /** The FINE sub-grid lines' own color (the viewportSubGrid token). */
  subGrid: Rgb;
  axisX: Rgb;
  axisY: Rgb;
  axisZ: Rgb;
  selection: Rgb;
  /** The ACTIVE object's outline color — selection mixed toward white. */
  selectionActive: Rgb;
}

const WHITE_RGB: Rgb = { r: 1, g: 1, b: 1, a: 1 };

/** Channel-wise mix of two colors (t = 0 → a, t = 1 → b). */
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => ({
  r: a.r + (b.r - a.r) * t,
  g: a.g + (b.g - a.g) * t,
  b: a.b + (b.b - a.b) * t,
  a: a.a + (b.a - a.a) * t,
});

/** Relative luminance of a display-space color (sRGB-channel approximation
 *  of the WCAG weights — plenty for a contrast guard). */
const luminanceOf = (c: Rgb): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

function resolvePalette(): ViewportPalette {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string => style.getPropertyValue(name).trim() || fallback;
  // the viewport's OWN tokens first (the "3D viewport" theme group) with
  // the board tokens as the fallback chain (applyThemeToDocument sets both)
  const background = parseCssColor(
    read("--vp3d-bg", read("--board-bg", "#101014")),
    { r: 0.063, g: 0.063, b: 0.078, a: 1 },
  );
  let grid = parseCssColor(
    read("--vp3d-grid", read("--board-grid", "#5a6472")),
    { r: 0.35, g: 0.39, b: 0.45, a: 1 },
  );
  const subGrid = parseCssColor(
    read("--vp3d-subgrid", read("--board-subgrid", "#242836")),
    { r: 0.14, g: 0.16, b: 0.21, a: 1 },
  );
  // DARK-THEME CONTRAST GUARD: if the grid's luminance is within
  // GRID_CONTRAST_MIN of the background's, lighten it toward white by the
  // deficit — the grid must stay readable on ANY theme
  const contrastDeficit = GRID_CONTRAST_MIN - Math.abs(luminanceOf(grid) - luminanceOf(background));
  if (contrastDeficit > 0) grid = mixRgb(grid, WHITE_RGB, contrastDeficit);
  const selection = parseCssColor(read("--dock-ce", "#ff8a3c"), { r: 1, g: 0.54, b: 0.24, a: 1 });
  return {
    background,
    grid,
    subGrid,
    axisX: parseCssColor(read("--vp3d-axis-x", "#ff5c5c"), { r: 1, g: 0.36, b: 0.36, a: 1 }),
    axisY: parseCssColor(read("--vp3d-axis-y", "#5cff74"), { r: 0.36, g: 1, b: 0.45, a: 1 }),
    axisZ: parseCssColor(read("--vp3d-axis-z", "#5c9dff"), { r: 0.36, g: 0.62, b: 1, a: 1 }),
    selection,
    // the active object's outline: the selection color mixed 55% toward
    // white — clearly brighter than a plain selection
    selectionActive: mixRgb(selection, WHITE_RGB, 0.55),
  };
}

// ─── grid floor shader (the reference's procedural-grid mechanism) ────────────

const GRID_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const GRID_FRAG = /* glsl */ `
varying vec3 vWorld;
uniform float uMinorScale;   // world units per minor line (a power of ten)
uniform float uMinorFade;    // 0..1 — minor level fading out (too dense)
uniform float uSubBlend;     // 0..1 — finer sub-grid fading in (zoom in)
uniform vec3 uGridColor;     // RAW sRGB channels (display space — the shader
                             // output skips three's color-space transform, so
                             // blending must composite in display space)
uniform vec3 uSubColor;      // the fine sub-grid lines' own token color
uniform vec3 uAxisXColor;
uniform vec3 uAxisYColor;
uniform float uAxisAlpha;
uniform vec2 uFadeCenter;    // world-space center of the radial fade
uniform float uFadeRadius;   // world radius where the grid is fully gone

// Anti-aliased grid-line factor at 'scale' spacing (pristine-grid method:
// distance to the nearest line in DEVICE PIXELS, widened to 'widthPx' with
// a one-pixel analytic falloff — crisp at any zoom, the mechanism behind
// the reference's procedural grid, which stays sharp at every scale).
float gridLine(vec2 p, float scale, float widthPx) {
  vec2 c = p / scale;
  vec2 g = abs(fract(c - 0.5) - 0.5) / fwidth(c);
  float d = min(g.x, g.y);
  return 1.0 - clamp(d - (widthPx - 1.0) * 0.5, 0.0, 1.0);
}

void main() {
  vec2 p = vWorld.xy;

  float minor = gridLine(p, uMinorScale, ${GRID_MINOR_WIDTH.toFixed(2)});
  float major = gridLine(p, uMinorScale * 10.0, ${GRID_MAJOR_WIDTH.toFixed(2)});
  float sub   = gridLine(p, uMinorScale * 0.1, ${GRID_SUB_WIDTH.toFixed(2)});

  // majors clearly dominate; the finer sub-grid stays faint
  float aMinor = minor * uMinorFade * ${GRID_MINOR_ALPHA.toFixed(2)};
  float aMajor = major * ${GRID_MAJOR_ALPHA.toFixed(2)};
  float aSub   = sub * uSubBlend * ${GRID_SUB_ALPHA.toFixed(2)};

  // axis lines (bolder than the majors): X along y=0 (red), Y along x=0
  // (green) — the reference's floor coloring.
  float axisHalfW = (${GRID_AXIS_WIDTH.toFixed(2)} - 1.0) * 0.5;
  float px = max(fwidth(p.x), 1e-9);
  float py = max(fwidth(p.y), 1e-9);
  float ax = 1.0 - clamp(abs(p.y) / py - axisHalfW, 0.0, 1.0);
  float ay = 1.0 - clamp(abs(p.x) / px - axisHalfW, 0.0, 1.0);

  // radial distance fade: solid center, then a gradual dissolve into the
  // background "fog" — the reference's infinite-floor look
  float d = length(p - uFadeCenter);
  float fade = 1.0 - smoothstep(uFadeRadius * 0.45, uFadeRadius, d);

  float gridA = max(max(aMinor, aMajor), aSub) * fade;
  // the winning line's color — the sub-grid lines carry their own token
  // color (step: 1 when a main line wins, 0 when the sub line wins)
  float mainWins = step(aSub, max(aMinor, aMajor));
  vec3 rgb = mix(uSubColor, uGridColor, mainWins);
  float alpha = gridA;

  if (max(ax, ay) > 0.0) {
    vec3 axisRgb = ax >= ay ? uAxisXColor : uAxisYColor;
    float axisA = max(ax, ay) * uAxisAlpha * fade;
    rgb = mix(rgb, axisRgb, clamp(axisA, 0.0, 1.0));
    alpha = max(alpha, axisA);
  }

  if (alpha <= 0.001) discard;
  gl_FragColor = vec4(rgb, alpha);
}
`;

/** three Matrix4 of a domain TRS (Euler "XYZ" DEGREES — the shared
 *  convention; see domain math3d.ts, which mirrors three's formula). */
const matrixFromTransform = (t: Transform3): Matrix4 =>
  new Matrix4().compose(
    new Vector3(t.position.x, t.position.y, t.position.z),
    new Quaternion().setFromEuler(
      new Euler(
        MathUtils.degToRad(t.rotation.x),
        MathUtils.degToRad(t.rotation.y),
        MathUtils.degToRad(t.rotation.z),
        "XYZ",
      ),
    ),
    new Vector3(t.scale.x, t.scale.y, t.scale.z),
  );

// ─── component ───────────────────────────────────────────────────────────────

/**
 * Mount the 3D viewport into `host` (a dock panel body). Returns a dispose
 * function releasing the WebGL context, listeners and subscriptions.
 * `onActions` (optional) receives the live view actions while mounted.
 */
export function mountViewport3D(
  ctx: Viewport3dContext,
  host: HTMLElement,
  onActions?: (actions: Viewport3dActions) => void,
): () => void {
  let destroyed = false;

  // ---- DOM shell (canvas + HUD overlays) ----
  const root = el("div", {
    class: "vp3d-root",
    role: "application",
    "aria-label": "3D viewport — orbit with middle mouse or Alt+left mouse, pan with Shift, zoom with the wheel",
  });
  const canvas = el("canvas", { class: "vp3d-canvas", tabindex: "0", "aria-label": "3D viewport canvas" });
  root.appendChild(canvas);

  const hudTopLeft = el("div", { class: "vp3d-hud vp3d-tl" });
  const hudBottomLeft = el("div", { class: "vp3d-hud vp3d-bl" });
  const hudBottomRight = el("div", { class: "vp3d-hud vp3d-br" });
  const hudMode = el("span", { class: "vp3d-badge" });
  const hudActive = el("span", { class: "vp3d-active-name" });
  // the top-left HUD stacks: the badges row (built here) + the transform
  // gizmo toolbar row (built with the gizmo, further down)
  const hudBadgesRow = el("div", { class: "vp3d-hud-row" });
  hudBadgesRow.appendChild(hudMode);
  hudBadgesRow.appendChild(hudActive);
  hudTopLeft.appendChild(hudBadgesRow);
  const hudGrid = el("span", { class: "vp3d-badge" });
  hudBottomLeft.appendChild(hudGrid);
  hudBottomRight.appendChild(
    el("span", { class: "vp3d-hint" }, ["drag empty area / MMB orbit · Shift pan · wheel zoom · cube views · ring rolls · 1 3 7 5 · G R S"]),
  );

  // the axis navigation gizmo (top-right) — built below, after the renderer
  const gizmoHost = el("div", { class: "vp3d-gizmo-host" });

  root.appendChild(hudTopLeft);
  root.appendChild(gizmoHost);
  root.appendChild(hudBottomLeft);
  root.appendChild(hudBottomRight);
  host.replaceChildren(root);

  // ---- three.js core ----
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new Scene();
  const perspCam = new PerspectiveCamera(50, 1, 0.1, 4000);
  const orthoCam = new OrthographicCamera(-1, 1, 1, -1, 0.01, 4000);
  for (const cam of [perspCam, orthoCam]) cam.up.set(0, 0, 1);

  const objectGroup = new Group();
  scene.add(objectGroup);

  // studio-ish lighting: hemisphere fill + key + rim (world-fixed, Z-up)
  const hemi = new HemisphereLight(0xe8edff, 0x2c3138, 1.15);
  scene.add(hemi);
  const key = new DirectionalLight(0xffffff, 1.5);
  key.position.set(5, -7, 10);
  scene.add(key);
  const rim = new DirectionalLight(0xcfe0ff, 0.55);
  rim.position.set(-8, 5, 6);
  scene.add(rim);

  let palette = resolvePalette();
  // DISPLAY-SPACE CLEAR COLOR: the numeric Color constructor stores RAW
  // channels (setStyle would convert to LINEAR working space, which the
  // framebuffer never converts back) — the canvas background matches the
  // theme's CSS color exactly.
  renderer.setClearColor(new Color(palette.background.r, palette.background.g, palette.background.b), 1);

  // ---- grid floor ----
  const gridUniforms = {
    uMinorScale: { value: 1 },
    uMinorFade: { value: 1 },
    uSubBlend: { value: 0 },
    // Vector3 — RAW sRGB channels in, raw pixels out (display space)
    uGridColor: { value: new Vector3(1, 1, 1) },
    uSubColor: { value: new Vector3(0.14, 0.16, 0.21) },
    uAxisXColor: { value: new Vector3(1, 0.4, 0.4) },
    uAxisYColor: { value: new Vector3(0.4, 1, 0.45) },
    uAxisAlpha: { value: 0.85 },
    uFadeCenter: { value: new Vector2(0, 0) },
    uFadeRadius: { value: 100 },
  };
  const gridMaterial = new ShaderMaterial({
    vertexShader: GRID_VERT,
    fragmentShader: GRID_FRAG,
    uniforms: gridUniforms,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const gridMesh = new Mesh(new PlaneGeometry(1, 1), gridMaterial);
  gridMesh.renderOrder = -1; // drawn first; objects composite on top
  gridMesh.frustumCulled = false;
  gridMesh.raycast = () => {
    /* the floor is never a pick target */
  };
  scene.add(gridMesh);

  const applyPalette = (): void => {
    palette = resolvePalette();
    // raw display-space channels everywhere the output transform is
    // missing (clear color + the grid ShaderMaterial — see header)
    renderer.setClearColor(new Color(palette.background.r, palette.background.g, palette.background.b), 1);
    gridUniforms.uGridColor.value.set(palette.grid.r, palette.grid.g, palette.grid.b);
    gridUniforms.uSubColor.value.set(palette.subGrid.r, palette.subGrid.g, palette.subGrid.b);
    gridUniforms.uAxisXColor.value.set(palette.axisX.r, palette.axisX.g, palette.axisX.b);
    gridUniforms.uAxisYColor.value.set(palette.axisY.r, palette.axisY.g, palette.axisY.b);
  };
  applyPalette();

  // ---- camera rig (the component's live mirror of the domain camera) ----
  let camera: Camera3dState = structuredClone(ctx.getWorld().view);
  /** The camera value this component last pushed (echo suppression). */
  let pushedCamera: Camera3dState | null = null;

  const pushCamera = (): void => {
    pushedCamera = structuredClone(camera);
    ctx.setCamera(structuredClone(camera));
  };

  /** A flight-in-progress (smooth view). */
  let flight: {
    from: Camera3dState;
    to: Camera3dState;
    start: number;
  } | null = null;

  const flyTo = (to: Partial<Camera3dState>): void => {
    flight = {
      from: structuredClone(camera),
      to: {
        target: to.target ?? camera.target,
        azimuth: to.azimuth ?? camera.azimuth,
        elevation: to.elevation ?? camera.elevation,
        distance: to.distance ?? camera.distance,
        fov: to.fov ?? camera.fov,
        ortho: to.ortho ?? camera.ortho,
        roll: to.roll ?? camera.roll,
        cameraId: to.cameraId ?? camera.cameraId,
      },
      start: performance.now(),
    };
  };

  const clampCamera = (cam: Camera3dState): Camera3dState => ({
    target: cam.target,
    azimuth: cam.azimuth,
    elevation: Math.min(MAX_ELEVATION, Math.max(-MAX_ELEVATION, cam.elevation)),
    distance: Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, cam.distance)),
    fov: cam.fov,
    ortho: cam.ortho,
    roll: cam.roll,
    // the view-mode pointer passes through (a camera id, or the turntable)
    cameraId: cam.cameraId,
  });

  // ---- object meshes (rebuilt on structural change; updated otherwise) ----
  const nodesById = new Map<string, Object3D>();
  /** Instance meshes per object id (one per EVALUATED modifier instance). */
  const meshesById = new Map<string, Mesh[]>();
  /** Selection-outline hulls per object id (one per instance). */
  const hullsById = new Map<string, Mesh[]>();
  /** SHARED per-object materials (state applied once per object, not per
   *  instance — every instance mesh references the same material). */
  const baseMatsById = new Map<string, MeshStandardMaterial>();
  const hullMatsById = new Map<string, MeshBasicMaterial>();
  const emptyLineMatsById = new Map<string, LineBasicMaterial>();
  const cameraLineMatsById = new Map<string, LineBasicMaterial>();
  /** "Both" display mode: per-object wireframe OVERLAY material + meshes
   *  (one per instance, sharing the base geometry — visible only while the
   *  object's display prop is "both"). */
  const wireMatsById = new Map<string, MeshBasicMaterial>();
  const wireMeshesById = new Map<string, Mesh[]>();
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  let structureSignature = "";

  /** Dispose every tracked geometry/material. They are all SHARED per object
   *  (base + hulls + empty rays reference the same resources), so they are
   *  disposed exactly once no matter how many instances exist. */
  const disposeAllResources = (): void => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    geometries.length = 0;
    materials.length = 0;
  };

  /** The camera OBJECT the view renders THROUGH, when view.cameraId names a
   *  live camera (null = the TURNTABLE viewport). Resolved against both the
   *  domain objects and the rendered node graph — a camera whose node is not
   *  built yet renders as the turntable for a frame (the rebuild lands before
   *  the next render). */
  const viewCameraObject = (): { object: SceneObject; node: Object3D } | null => {
    const id = camera.cameraId;
    if (id == null) return null;
    const object = ctx.getWorld().objects.find((o) => o.id === id && o.kind === "camera");
    if (!object) return null;
    const node = nodesById.get(id);
    if (!node) return null;
    return { object, node };
  };

  /** True while rendering through a camera object (navigation is OFF — only
   *  picking + the transform gizmo stay live; moving the camera updates the
   *  view through the world-change re-render). */
  const inCameraView = (): boolean => viewCameraObject() != null;

  /** Kind → geometry, honoring the object's base size (Z-up world). */
  const buildGeometry = (object: SceneObject): BufferGeometry => {
    const s = object.size;
    switch (object.kind) {
      case "cube":
        return new BoxGeometry(s.x, s.y, s.z);
      case "sphere": {
        const r = Math.max(s.x, s.y) / 2;
        return new SphereGeometry(r, 32, 20);
      }
      case "cylinder": {
        const g = new CylinderGeometry(s.x / 2, s.y / 2, s.z, 32);
        g.rotateX(Math.PI / 2); // stand along Z (Y-axis default → Z-up world)
        return g;
      }
      case "cone": {
        const g = new ConeGeometry(s.x / 2, s.z, 32);
        g.rotateX(Math.PI / 2); // apex points +Z
        return g;
      }
      case "torus": {
        const tube = Math.max(0.02, s.z / 2);
        const radius = Math.max(tube + 0.02, Math.min(s.x, s.y) / 2 - tube);
        return new TorusGeometry(radius, tube, 14, 48); // lies flat on XY
      }
      case "plane":
        return new PlaneGeometry(s.x, s.y); // XY = the ground plane (Z-up)
      case "empty": {
        // the reference's plain-axes empty: single rays along +X/+Y/+Z.
        // Vertex colors are LINEAR working-space values (three renders
        // through the sRGB output transform) — convert from sRGB.
        const l = Math.max(0.05, Math.min(s.x, s.y, s.z));
        const toLinear = (c: number): number =>
          c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        const positions = new Float32Array([
          0, 0, 0, l, 0, 0,
          0, 0, 0, 0, l, 0,
          0, 0, 0, 0, 0, l,
        ]);
        const axis = (c: Rgb): number[] => [toLinear(c.r), toLinear(c.g), toLinear(c.b)];
        const x = axis(palette.axisX);
        const y = axis(palette.axisY);
        const z = axis(palette.axisZ);
        const colors = new Float32Array([
          x[0], x[1], x[2], x[0], x[1], x[2],
          y[0], y[1], y[2], y[0], y[1], y[2],
          z[0], z[1], z[2], z[0], z[1], z[2],
        ]);
        const g = new BufferGeometry();
        g.setAttribute("position", new BufferAttribute(positions, 3));
        g.setAttribute("color", new BufferAttribute(colors, 3));
        return g;
      }
      case "camera": {
        // the reference's camera object: a line FRUSTUM PYRAMID opening
        // along the look direction (local −Z, its size.x is the FOV, not an
        // extent) + the UP-TRIANGLE above the eye (local +Y up)
        const w = CAMERA_DRAW_HALF;
        const d = CAMERA_DRAW_DEPTH;
        const t = 0.16; // up-triangle base half width
        const u = 0.42; // up-triangle base height above the eye
        const tu = 0.72; // up-triangle tip
        const positions = new Float32Array([
          // apex → base corners (the pyramid)
          0, 0, 0, w, w, -d,
          0, 0, 0, -w, w, -d,
          0, 0, 0, w, -w, -d,
          0, 0, 0, -w, -w, -d,
          // the base rectangle
          w, w, -d, -w, w, -d,
          -w, w, -d, -w, -w, -d,
          -w, -w, -d, w, -w, -d,
          w, -w, -d, w, w, -d,
          // the up triangle
          -t, u, 0, t, u, 0,
          t, u, 0, 0, tu, 0,
          0, tu, 0, -t, u, 0,
        ]);
        const g = new BufferGeometry();
        g.setAttribute("position", new BufferAttribute(positions, 3));
        return g;
      }
    }
  };

  const makeObjectNode = (object: SceneObject): Object3D => {
    const node = new Object3D();
    node.userData.sceneId = object.id;
    node.name = object.name;

    // EVALUATED modifier instances (instance 0 IS the object itself). The
    // object node carries the BASE transform (updateScene sets it), each
    // instance child the RELATIVE matrix M_base⁻¹·M_i — a single array
    // modifier reduces to the plain offset translation. Pathological stacks
    // are capped at MAX_RENDER_INSTANCES rendered instances.
    const total = evaluatedInstanceCount(object.modifiers);
    const evaluated = evaluateSceneInstances(object.transform, object.modifiers);
    const instances = total > MAX_RENDER_INSTANCES ? evaluated.slice(0, MAX_RENDER_INSTANCES) : evaluated;
    const baseInverse = matrixFromTransform(instances[0] ?? object.transform).invert();
    const relPosition = new Vector3();
    const relQuaternion = new Quaternion();
    const relScale = new Vector3();
    const placeAtInstance = (target: Object3D, t: Transform3): void => {
      matrixFromTransform(t).premultiply(baseInverse).decompose(relPosition, relQuaternion, relScale);
      target.position.copy(relPosition);
      target.quaternion.copy(relQuaternion);
      target.scale.copy(relScale);
    };

    if (object.kind === "empty") {
      // the reference's plain-axes empty — the cross is drawn at EVERY
      // instance transform (shared geometry + shared material)
      const geometry = buildGeometry(object);
      geometries.push(geometry);
      const lineMaterial = new LineBasicMaterial({ vertexColors: true });
      materials.push(lineMaterial);
      emptyLineMatsById.set(object.id, lineMaterial);
      for (const instance of instances) {
        const lines = new LineSegments(geometry, lineMaterial);
        lines.userData.sceneId = object.id;
        placeAtInstance(lines, instance);
        node.add(lines);
        // empties pick through their rays (the raycaster's Line threshold
        // is distance-relative — see pickAt)
      }
      return node;
    }

    if (object.kind === "camera") {
      // the reference's camera object: a line frustum pyramid + up triangle
      // (shared geometry + shared material, one set per EVALUATED instance)
      // and an INVISIBLE SOLID BOX as the raycast target — material.visible
      // = false skips rendering but the raycaster still hits the mesh (the
      // line pyramid itself is a thin wire, a poor pick target) — carrying
      // the SELECTION HULL like every solid kind (an enlarged inverted-hull
      // box rim, visible only while selected)
      const geometry = buildGeometry(object);
      geometries.push(geometry);
      const lineMaterial = new LineBasicMaterial({ color: new Color(object.color) });
      materials.push(lineMaterial);
      cameraLineMatsById.set(object.id, lineMaterial);
      const pickGeometry = new BoxGeometry(
        CAMERA_DRAW_HALF * 2 + 0.15,
        CAMERA_DRAW_HALF * 2 + 0.15,
        CAMERA_DRAW_DEPTH + 0.1,
      );
      pickGeometry.translate(0, 0, -CAMERA_DRAW_DEPTH / 2);
      geometries.push(pickGeometry);
      const pickMaterial = new MeshBasicMaterial({ visible: false });
      materials.push(pickMaterial);
      const hullMaterial = new MeshBasicMaterial({
        color: new Color(1, 1, 1),
        side: BackSide,
        depthWrite: false,
        transparent: false,
      });
      materials.push(hullMaterial);
      hullMatsById.set(object.id, hullMaterial);
      const meshes: Mesh[] = [];
      const hulls: Mesh[] = [];
      for (const instance of instances) {
        const lines = new LineSegments(geometry, lineMaterial);
        lines.userData.sceneId = object.id;
        placeAtInstance(lines, instance);
        node.add(lines);
        const pick = new Mesh(pickGeometry, pickMaterial);
        pick.userData.sceneId = object.id;
        placeAtInstance(pick, instance);
        node.add(pick);
        const hull = new Mesh(pickGeometry, hullMaterial);
        hull.userData.sceneId = object.id;
        hull.scale.setScalar(OUTLINE_SCALE);
        hull.renderOrder = 2;
        hull.visible = false;
        hull.raycast = () => {
          /* outlines are never pick targets */
        };
        pick.add(hull);
        meshes.push(pick);
        hulls.push(hull);
      }
      meshesById.set(object.id, meshes);
      hullsById.set(object.id, hulls);
      return node;
    }

    // solids + planes: ONE shared geometry + ONE shared base material,
    // one mesh per instance
    const geometry = buildGeometry(object);
    geometries.push(geometry);
    const material = new MeshStandardMaterial({
      color: new Color(object.color),
      roughness: 0.62,
      metalness: 0.05,
      flatShading: object.kind === "cube" || object.kind === "plane" || object.kind === "cone",
    });
    materials.push(material);
    baseMatsById.set(object.id, material);

    // "Both" DISPLAY MODE overlay: a wireframe twin of every instance mesh
    // (own material so the wire can glow brighter than the base), toggled
    // per the [objprops] display prop in updateScene
    const wireMaterial = new MeshBasicMaterial({
      color: new Color(object.color),
      wireframe: true,
      transparent: true,
      opacity: 0.55,
    });
    materials.push(wireMaterial);
    wireMatsById.set(object.id, wireMaterial);

    // SELECTION OUTLINE (the reference's silhouette): solid kinds get an
    // INVERTED HULL — a clone sharing the geometry, BackSide, slightly
    // scaled up, drawn AFTER the base with depth test on, so only the
    // silhouette rim survives. Planes have no volume (a hull's backfaces
    // are never visible) — an enlarged UNDERLAY drawn BEFORE the base
    // instead: the base plane covers its center, leaving a rim.
    const isPlane = object.kind === "plane";
    const hullMaterial = new MeshBasicMaterial({
      color: new Color(1, 1, 1),
      side: isPlane ? FrontSide : BackSide,
      depthWrite: false,
      transparent: false,
    });
    materials.push(hullMaterial);
    hullMatsById.set(object.id, hullMaterial);

    const meshes: Mesh[] = [];
    const hulls: Mesh[] = [];
    const wires: Mesh[] = [];
    for (const instance of instances) {
      const mesh = new Mesh(geometry, material);
      mesh.userData.sceneId = object.id;
      placeAtInstance(mesh, instance);
      node.add(mesh);

      // the "both" display-mode wireframe twin (rides ON the instance like
      // the hull; raycast-exempt, visible per the display prop)
      const wire = new Mesh(geometry, wireMaterial);
      wire.userData.sceneId = object.id;
      wire.renderOrder = 3;
      wire.visible = false;
      wire.raycast = () => {
        /* overlays are never pick targets */
      };
      mesh.add(wire);
      wires.push(wire);

      // the hull rides ON its instance: a child inherits the instance's
      // transform, and its extra scale multiplies the parent's — a uniform
      // relative rim around every instance
      const hull = new Mesh(geometry, hullMaterial);
      hull.userData.sceneId = object.id;
      hull.scale.setScalar(isPlane ? OUTLINE_PLANE_SCALE : OUTLINE_SCALE);
      hull.renderOrder = isPlane ? -0.5 : 2;
      hull.visible = false;
      hull.raycast = () => {
        /* outlines are never pick targets */
      };
      mesh.add(hull);
      meshes.push(mesh);
      hulls.push(hull);
    }
    meshesById.set(object.id, meshes);
    hullsById.set(object.id, hulls);
    wireMeshesById.set(object.id, wires);
    return node;
  };

  /** Full rebuild (ids/kinds/parents/sizes/modifiers changed). */
  const rebuildScene = (objects: readonly SceneObject[]): void => {
    objectGroup.clear();
    nodesById.clear();
    meshesById.clear();
    hullsById.clear();
    baseMatsById.clear();
    hullMatsById.clear();
    emptyLineMatsById.clear();
    cameraLineMatsById.clear();
    disposeAllResources();
    const pending: SceneObject[] = [...objects];
    // parent-first attachment (unordered relation: array order is noise)
    let guard = 0;
    while (pending.length > 0 && guard < objects.length * objects.length + 8) {
      guard += 1;
      for (let i = pending.length - 1; i >= 0; i--) {
        const object = pending[i];
        const parent = object.parentId == null ? null : nodesById.get(object.parentId) ?? null;
        if (object.parentId != null && parent == null) continue; // parent not attached yet
        const node = makeObjectNode(object);
        nodesById.set(object.id, node);
        (parent ?? objectGroup).add(node);
        pending.splice(i, 1);
      }
    }
    // cycle/broken leftovers attach at the root (normalized states never hit this)
    for (const object of pending) {
      const node = makeObjectNode(object);
      nodesById.set(object.id, node);
      objectGroup.add(node);
    }
  };

  /** Cheap per-change update (transforms, colors, visibility, selection,
   *  visual props, animation overrides). Per-object state lands on the
   *  SHARED materials (once per object) and the node — every instance
   *  follows automatically. */
  const updateScene = (objects: readonly SceneObject[], selectedIds: readonly string[], activeId: string | null): void => {
    const selected = new Set(selectedIds);
    for (const object of objects) {
      const node = nodesById.get(object.id);
      if (!node) continue;
      // while a gizmo drag owns this node, the gizmo is the transform
      // authority — updateScene must not fight it (the release commit
      // re-syncs from the domain state)
      if (!(gizmo.dragging && gizmo.object === node)) {
        const t = object.transform;
        // ANIMATION OVERRIDE (the playhead's scene3d channels): the
        // animated axes win over the authored transform — the merge is
        // per-axis so only registered channels override
        const ov = ctx.getAnimOverride?.(object.id);
        node.position.set(ov?.position?.x ?? t.position.x, ov?.position?.y ?? t.position.y, ov?.position?.z ?? t.position.z);
        node.rotation.copy(new Euler(
          (ov?.rotation?.x ?? t.rotation.x) * Math.PI / 180,
          (ov?.rotation?.y ?? t.rotation.y) * Math.PI / 180,
          (ov?.rotation?.z ?? t.rotation.z) * Math.PI / 180,
          "XYZ",
        ));
        node.scale.set(ov?.scale?.x ?? t.scale.x, ov?.scale?.y ?? t.scale.y, ov?.scale?.z ?? t.scale.z);
      }
      node.visible = object.visible;

      const isSel = selected.has(object.id);
      const isActive = isSel && object.id === activeId;

      // VISUAL PROPS ([objprops]): shading (smooth/flat) + display mode
      // (wireframe / solid / both). Unset props keep the KIND defaults
      // (cubes/planes/cones are flat-shaded by default — the pre-props look)
      const props = ctx.getObjectProps?.(object.id);
      const material = baseMatsById.get(object.id);
      if (material) {
        const flatDefault = object.kind === "cube" || object.kind === "plane" || object.kind === "cone";
        const flat = props?.shading != null ? props.shading === "flat" : flatDefault;
        if (material.flatShading !== flat) {
          material.flatShading = flat;
          material.needsUpdate = true; // shader recompile (user action — rare)
        }
        const display = props?.display ?? "solid";
        material.wireframe = display === "wireframe";
        for (const wire of wireMeshesById.get(object.id) ?? []) wire.visible = display === "both";
      }
      const wireMaterial = wireMatsById.get(object.id);
      if (wireMaterial) wireMaterial.color.set(object.color);

      if (material) {
        material.color.set(object.color);
        // emissive takes LINEAR-space channels (setRGB with the sRGB tag
        // converts) — a subtle selection glow under the silhouette outline
        const tint = isActive ? 0.22 : isSel ? 0.1 : 0;
        material.emissive.setRGB(
          palette.selection.r * tint,
          palette.selection.g * tint,
          palette.selection.b * tint,
          SRGBColorSpace,
        );
      }

      // silhouette outline: the plain selection color, BRIGHTER for the
      // active object (selection mixed toward white)
      const hullMaterial = hullMatsById.get(object.id);
      if (hullMaterial) {
        const c = isActive ? palette.selectionActive : palette.selection;
        hullMaterial.color.setRGB(c.r, c.g, c.b, SRGBColorSpace);
        for (const hull of hullsById.get(object.id) ?? []) hull.visible = isSel;
      }

      // empties: tint the rays when selected (their only affordance)
      const lineMaterial = emptyLineMatsById.get(object.id);
      if (lineMaterial) {
        lineMaterial.vertexColors = !isSel;
        if (isSel) {
          const c = isActive ? palette.selectionActive : palette.selection;
          lineMaterial.color.setRGB(c.r, c.g, c.b, SRGBColorSpace);
        } else {
          lineMaterial.color.setRGB(1, 1, 1);
        }
        lineMaterial.needsUpdate = true;
      }

      // cameras: the line pyramid follows the object's base color, tinting
      // to the selection color while selected (the wire's only affordance;
      // the hull box rim carries the accent outline)
      const camLineMaterial = cameraLineMatsById.get(object.id);
      if (camLineMaterial) {
        if (isSel) {
          const c = isActive ? palette.selectionActive : palette.selection;
          camLineMaterial.color.setRGB(c.r, c.g, c.b, SRGBColorSpace);
        } else {
          camLineMaterial.color.set(object.color);
        }
      }
    }
  };

  const structureSig = (objects: readonly SceneObject[]): string =>
    objects
      .map((o) => `${o.id}:${o.kind}:${o.parentId ?? ""}:${o.size.x.toFixed(3)},${o.size.y.toFixed(3)},${o.size.z.toFixed(3)}:${JSON.stringify(o.modifiers)}`)
      .join("|");

  // ---- rendering / camera application ----
  let width = 1;
  let height = 1;

  const applyCameraToThree = (): void => {
    // CAMERA VIEW: render from the camera OBJECT's world transform. Its
    // local −Z is the look direction and local +Y up — three.js cameras
    // also look down −Z, so the object's world orientation maps DIRECTLY
    // onto the render camera's quaternion (NO lookAt; the global cam.up =
    // +Z belongs to the turntable rig only). FOV = the object's size.x
    // (clamped); the ortho frustum derives from fov + the distance to the
    // turntable target (the turntable ortho's trick) so 5 keeps framing.
    const viewCam = viewCameraObject();
    if (viewCam) {
      const pos = new Vector3();
      const quat = new Quaternion();
      viewCam.node.getWorldPosition(pos);
      viewCam.node.getWorldQuaternion(quat);
      // FOV: the authored size.x, then the ANIMATION override's focal length
      // (mm, 36mm-sensor conversion), then the FISHEYE widening (the
      // [objprops] strength or its animated value — a wide-angle lens look)
      const animOv = ctx.getAnimOverride?.(viewCam.object.id);
      let fov = Math.min(CAM_FOV_MAX, Math.max(CAM_FOV_MIN, viewCam.object.size.x));
      if (animOv?.focal != null && animOv.focal > 0) {
        fov = Math.min(CAM_FOV_MAX, Math.max(CAM_FOV_MIN, (2 * Math.atan(18 / animOv.focal) * 180) / Math.PI));
      }
      const fisheye = Math.max(
        0,
        Math.min(1, animOv?.fisheye ?? ctx.getObjectProps?.(viewCam.object.id)?.fisheye ?? 0),
      );
      fov = Math.min(CAM_FOV_MAX, fov * (1 + fisheye * 1.5));
      const dist = pos.distanceTo(
        new Vector3(camera.target.x, camera.target.y, camera.target.z),
      );
      const near = Math.max(0.01, dist * 0.004);
      const far = dist * 200 + 4000;
      if (camera.ortho) {
        const halfH = Math.max(0.001, dist * Math.tan((fov * Math.PI) / 360));
        const halfW = halfH * (width / Math.max(1, height));
        orthoCam.left = -halfW;
        orthoCam.right = halfW;
        orthoCam.top = halfH;
        orthoCam.bottom = -halfH;
        orthoCam.near = near;
        orthoCam.far = far;
        orthoCam.position.copy(pos);
        orthoCam.quaternion.copy(quat);
        orthoCam.updateProjectionMatrix();
      } else {
        perspCam.fov = fov;
        perspCam.aspect = width / Math.max(1, height);
        perspCam.near = near;
        perspCam.far = far;
        perspCam.position.copy(pos);
        perspCam.quaternion.copy(quat);
        perspCam.updateProjectionMatrix();
      }
      return;
    }
    const eye = turntableEye(camera);
    const target = new Vector3(camera.target.x, camera.target.y, camera.target.z);
    const eyeV = new Vector3(eye.x, eye.y, eye.z);
    const near = Math.max(0.01, camera.distance * 0.004);
    const far = camera.distance * 200 + 4000;
    // the roll axis: the view forward direction (screen normal)
    const forward0 = target.clone().sub(eyeV).normalize();
    const rollQuat = new Quaternion().setFromAxisAngle(forward0, (camera.roll * Math.PI) / 180);
    const upRolled = new Vector3(0, 0, 1).applyQuaternion(rollQuat);
    if (camera.ortho) {
      const halfH = Math.max(0.001, camera.distance * Math.tan((camera.fov * Math.PI) / 360));
      const halfW = halfH * (width / Math.max(1, height));
      orthoCam.left = -halfW;
      orthoCam.right = halfW;
      orthoCam.top = halfH;
      orthoCam.bottom = -halfH;
      orthoCam.near = near;
      orthoCam.far = far;
      orthoCam.position.copy(eyeV);
      orthoCam.up.copy(upRolled);
      orthoCam.lookAt(target);
      orthoCam.updateProjectionMatrix();
    } else {
      perspCam.fov = camera.fov;
      perspCam.aspect = width / Math.max(1, height);
      perspCam.near = near;
      perspCam.far = far;
      perspCam.position.copy(eyeV);
      perspCam.up.copy(upRolled);
      perspCam.lookAt(target);
      perspCam.updateProjectionMatrix();
    }
  };

  /** World-space eye / right / up / forward of the current rig (for pan +
   *  gizmo). Derived from the LIVE camera matrix — exact for any ROLL. */
  const rigBasis = (): { eye: Vector3; right: Vector3; up: Vector3; forward: Vector3 } => {
    const viewCam = viewCameraObject();
    let eye: Vector3;
    if (viewCam) {
      eye = new Vector3();
      viewCam.node.getWorldPosition(eye);
    } else {
      const eye3 = turntableEye(camera);
      eye = new Vector3(eye3.x, eye3.y, eye3.z);
    }
    const cam = camera.ortho ? orthoCam : perspCam;
    cam.updateMatrixWorld();
    const right = new Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const up = new Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize();
    const forward = new Vector3().setFromMatrixColumn(cam.matrixWorld, 2).normalize().negate();
    return { eye, right, up, forward };
  };

  /** The NDC ray through a canvas-relative pointer position. */
  const pointerRay = (ev: { clientX: number; clientY: number }): { origin: Vector3; dir: Vector3 } => {
    const rect = canvas.getBoundingClientRect();
    const ndc = new Vector2(
      ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -(((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1),
    );
    const cam = camera.ortho ? orthoCam : perspCam;
    cam.updateMatrixWorld();
    const origin = new Vector3();
    const dir = new Vector3();
    if (camera.ortho) {
      // orthographic: a point on the near plane at the cursor, straight
      // along the camera's local −Z — exact for the turntable AND the
      // view-through camera (unproject folds roll + frustum in)
      origin.set(ndc.x, ndc.y, -1).unproject(cam);
      dir.set(0, 0, -1).transformDirection(cam.matrixWorld);
    } else {
      origin.copy(cam.position);
      dir.set(ndc.x, ndc.y, 0.5).unproject(cam).sub(origin).normalize();
    }
    return { origin, dir };
  };

  /**
   * The zoom ANCHOR: the world point under the cursor — the ground-plane
   * hit when the ray reaches the floor near the view, else the point at
   * the target distance along the ray (the reference anchors zoom at the
   * geometry under the cursor; the floor + target-depth approximation
   * reproduces the feel for any scene).
   */
  const zoomAnchor = (ev: { clientX: number; clientY: number }): { x: number; y: number; z: number } => {
    const { origin, dir } = pointerRay(ev);
    const ground = rayGroundIntersect(
      vec3(origin.x, origin.y, origin.z),
      vec3(dir.x, dir.y, dir.z),
    );
    if (ground) {
      const r = Math.hypot(ground.x - camera.target.x, ground.y - camera.target.y);
      if (r < Math.max(GRID_FADE_RADIUS_MIN, camera.distance * GRID_FADE_RADIUS_FACTOR)) {
        return ground;
      }
    }
    const plane = rayPlaneIntersect(
      vec3(origin.x, origin.y, origin.z),
      vec3(dir.x, dir.y, dir.z),
      vec3(camera.target.x, camera.target.y, camera.target.z),
      vec3(0, 0, 1),
    );
    if (plane) return plane;
    return vec3(camera.target.x, camera.target.y, camera.target.z);
  };

  const zoomAt = (ev: { clientX: number; clientY: number }, factor: number): void => {
    if (inCameraView()) return; // navigation is off in camera view
    flight = null;
    const anchor = zoomAnchor(ev);
    const k = Math.min(ZOOM_EVENT_CLAMP, Math.max(1 / ZOOM_EVENT_CLAMP, factor));
    const nextDistance = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, camera.distance * k));
    const applied = nextDistance / camera.distance;
    camera.distance = nextDistance;
    camera.target = vec3Add(anchor, vec3Scale(vec3Sub(camera.target, anchor), applied));
    pushCamera();
  };

  const orbitBy = (dxPx: number, dyPx: number): void => {
    if (inCameraView()) return; // navigation is off in camera view
    flight = null;
    camera.azimuth -= dxPx * ORBIT_DEG_PER_PX;
    camera.elevation += dyPx * ORBIT_DEG_PER_PX;
    camera = clampCamera(camera);
    pushCamera();
  };

  /** Roll the view around the screen normal (the compass ring's rotation). */
  const rollBy = (deg: number): void => {
    if (inCameraView()) return; // navigation is off in camera view
    flight = null;
    camera.roll = ((camera.roll + deg + 180) % 360 + 360) % 360 - 180;
    pushCamera();
  };

  const setRoll = (deg: number): void => {
    if (inCameraView()) return; // navigation is off in camera view
    flight = null;
    camera.roll = ((deg + 180) % 360 + 360) % 360 - 180;
    pushCamera();
  };

  const panBy = (dxPx: number, dyPx: number): void => {
    if (inCameraView()) return; // navigation is off in camera view
    flight = null;
    const worldPerPx = (2 * camera.distance * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, height);
    const { right, up } = rigBasis();
    camera.target = vec3Add(
      vec3Add(camera.target, vec3Scale(vec3(right.x, right.y, right.z), -dxPx * worldPerPx)),
      vec3Scale(vec3(up.x, up.y, up.z), dyPx * worldPerPx),
    );
    pushCamera();
  };

  // ---- adaptive grid scale (the reference's dynamic grid mechanism) ----
  /** The comfortable minor-line spacing the decade choice targets (px). */
  const GRID_TARGET_PX = 35;
  let gridScale = 1; // power of ten: world units per minor line

  const updateGrid = (): void => {
    // guard transient zero-size frames (docks mid-layout) — they must never
    // poison the decade choice
    if (height < 2 || width < 2) return;
    // The grid's view anchor: the turntable target/distance + fov, or — in
    // CAMERA VIEW — the view-through camera's ground-plane hit, its distance
    // and ITS fov (the pyramid's own framing, not the turntable's)
    let anchorX = camera.target.x;
    let anchorY = camera.target.y;
    let viewDist = camera.distance;
    let fovDeg = camera.fov;
    const viewCam = viewCameraObject();
    if (viewCam) {
      fovDeg = Math.min(CAM_FOV_MAX, Math.max(CAM_FOV_MIN, viewCam.object.size.x));
      const pos = new Vector3();
      const quat = new Quaternion();
      viewCam.node.getWorldPosition(pos);
      viewCam.node.getWorldQuaternion(quat);
      const look = new Vector3(0, 0, -1).applyQuaternion(quat);
      const hit = rayGroundIntersect(vec3(pos.x, pos.y, pos.z), vec3(look.x, look.y, look.z));
      if (hit) {
        anchorX = hit.x;
        anchorY = hit.y;
        viewDist = Math.max(
          MIN_DISTANCE,
          Math.hypot(hit.x - pos.x, hit.y - pos.y, hit.z - pos.z),
        );
      } else {
        // looking above the horizon: anchor at the turntable target
        viewDist = Math.max(
          MIN_DISTANCE,
          pos.distanceTo(new Vector3(camera.target.x, camera.target.y, camera.target.z)),
        );
      }
    }
    const pxPerUnit = height / (2 * viewDist * Math.tan((fovDeg * Math.PI) / 360));

    // ABSOLUTE decade selection (self-healing, never sticks): pick the
    // power-of-ten scale whose minor spacing lands closest to GRID_TARGET_PX,
    // then drive the crossfades from the fractional position inside the
    // decade. f = -0.5: minors roomy (sub-grid finishing its fade-in);
    // f = +0.5: minors dense (finishing their fade-out before the flip).
    const t = Math.log10(Math.max(pxPerUnit, 1e-9));
    const ideal = Math.log10(GRID_TARGET_PX) - t;
    const decade = Math.round(ideal);
    const f = ideal - decade; // [-0.5, +0.5]
    gridScale = Math.min(10000, Math.max(0.001, 10 ** decade));

    gridUniforms.uMinorScale.value = gridScale;
    // minors fade out as they get dense (f → +0.5); fully gone at the flip
    gridUniforms.uMinorFade.value = Math.min(1, Math.max(0, (0.5 - f) / 0.3));
    // the finer sub-grid fades in as the minors get roomy (f → -0.5)
    gridUniforms.uSubBlend.value = Math.min(1, Math.max(0, (-0.2 - f) / 0.3));

    // the floor quad follows the view center (snapped to the major grid so
    // the shader's fract() stays numerically stable at any pan/zoom).
    // Fade radius: perspective derives it from the view distance;
    // orthographic from the VISIBLE FRUSTUM extent (half-diagonal at the
    // target plane) — the floor always fills the view either way.
    let fadeRadius: number;
    if (camera.ortho) {
      const halfH = Math.max(0.001, viewDist * Math.tan((fovDeg * Math.PI) / 360));
      const halfW = halfH * (width / Math.max(1, height));
      fadeRadius = Math.max(GRID_FADE_RADIUS_MIN, Math.hypot(halfW, halfH) * GRID_ORTHO_FADE_FACTOR);
    } else {
      fadeRadius = Math.max(GRID_FADE_RADIUS_MIN, viewDist * GRID_FADE_RADIUS_FACTOR);
    }
    const major = gridScale * 10;
    const cx = Math.round(anchorX / major) * major;
    const cy = Math.round(anchorY / major) * major;
    gridUniforms.uFadeCenter.value.set(cx, cy);
    gridUniforms.uFadeRadius.value = fadeRadius;
    const size = fadeRadius * 2.2;
    gridMesh.scale.set(size, size, 1);
    gridMesh.position.set(cx, cy, 0);

    hudGrid.textContent = `grid ${formatGridScale(gridScale)}`;
  };

  function formatGridScale(scale: number): string {
    if (scale >= 1) {
      const v = scale >= 10 ? Math.round(scale) : scale;
      return `${v} m`;
    }
    if (scale >= 0.01) return `${Math.round(scale * 100)} cm`;
    return `${Math.round(scale * 1000)} mm`;
  }

  // ---- transform gizmo (move / rotate / scale — three's TransformControls) ----

  /** The gizmo's live UI state — viewport-local only, NEVER domain state. */
  let gizmoMode: GizmoMode = "translate";
  let gizmoSpace: "world" | "local" = "world";
  let gizmoVisible = true;
  /** True while a gizmo drag owns the pointer (suppresses pick + orbit). */
  let gizmoBusy = false;

  const gizmo = new TransformControls(perspCam, canvas);
  const gizmoHelper = gizmo.getHelper();
  gizmo.size = 0.9;
  scene.add(gizmoHelper);

  // a drag writes the node's TRS back through the (optional) app hook —
  // one stable coalesceKey per drag = one undo step (the app coalesces its
  // SetTransform); the viewport calls it defensively
  gizmo.addEventListener("objectChange", () => {
    const target = gizmo.object;
    if (target == null) return;
    const id = target.userData.sceneId;
    if (typeof id !== "string") return;
    ctx.transformObject?.(
      id,
      {
        position: { x: target.position.x, y: target.position.y, z: target.position.z },
        rotation: {
          x: MathUtils.radToDeg(target.rotation.x),
          y: MathUtils.radToDeg(target.rotation.y),
          z: MathUtils.radToDeg(target.rotation.z),
        },
        scale: { x: target.scale.x, y: target.scale.y, z: target.scale.z },
      },
      `gizmo:${id}`,
    );
  });

  gizmo.addEventListener("dragging-changed", () => {
    if (gizmo.dragging) {
      flight = null; // a gizmo drag cancels any camera flight
      gizmoBusy = true;
      root.classList.add("vp3d-gizmo-dragging");
    } else {
      gizmoBusy = false;
      root.classList.remove("vp3d-gizmo-dragging");
    }
  });

  // Ctrl/Cmd SNAP: translation steps the current grid decade, rotation
  // steps 15°, scale steps 0.1 — held on the keyboard or via pointer chords
  let snapHeld = false;
  const updateSnap = (held: boolean): void => {
    if (snapHeld === held) return;
    snapHeld = held;
    gizmo.translationSnap = held ? gridScale : null;
    gizmo.rotationSnap = held ? MathUtils.degToRad(15) : null;
    gizmo.scaleSnap = held ? 0.1 : null;
  };

  // HUD TOOLBAR (top-left, under the badges): mode / space / visibility
  const gizmoToolbar = el("div", {
    class: "vp3d-gizmo-toolbar",
    role: "toolbar",
    "aria-label": "Transform gizmo tools",
  });
  const toolSvg = (build: (svg: SVGElement) => void): SVGElement => {
    const svg = svgEl("svg", { viewBox: "0 0 24 24", width: "14", height: "14", "aria-hidden": "true" });
    build(svg);
    return svg;
  };
  const strokePath = (d: string): SVGElement => svgEl("path", { d });

  // move: cross arrows
  const btnMove = el("button", {
    class: "vp3d-gtool",
    type: "button",
    title: "Move (G)",
    "aria-label": "Move (G)",
    "aria-pressed": "true",
  }, [toolSvg((s) => {
    s.appendChild(strokePath("M12 3v18M3 12h18"));
    s.appendChild(strokePath("M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"));
  })]);
  // rotate: circular arrow
  const btnRotate = el("button", {
    class: "vp3d-gtool",
    type: "button",
    title: "Rotate (R)",
    "aria-label": "Rotate (R)",
    "aria-pressed": "false",
  }, [toolSvg((s) => {
    s.appendChild(strokePath("M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"));
    s.appendChild(strokePath("M21 3v5h-5"));
  })]);
  // scale: diagonal expand arrows
  const btnScale = el("button", {
    class: "vp3d-gtool",
    type: "button",
    title: "Scale (S)",
    "aria-label": "Scale (S)",
    "aria-pressed": "false",
  }, [toolSvg((s) => {
    s.appendChild(strokePath("M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"));
  })]);
  // space: globe icon + the current orientation label
  const spaceLabel = el("span", {}, ["Global"]);
  const btnSpace = el("button", {
    class: "vp3d-gtool vp3d-gtool-space",
    type: "button",
    title: "Transform space: Global (click for Local)",
    "aria-label": "Transform space: Global (click for Local)",
  }, [toolSvg((s) => {
    s.appendChild(svgEl("circle", { cx: "12", cy: "12", r: "9" }));
    s.appendChild(strokePath("M3 12h18"));
    s.appendChild(strokePath("M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18"));
  }), spaceLabel]);
  // visibility: eye (slash across when hidden)
  const btnEye = el("button", {
    class: "vp3d-gtool vp3d-gtool-eye",
    type: "button",
    title: "Hide gizmo",
    "aria-label": "Hide gizmo",
    "aria-pressed": "true",
  }, [toolSvg((s) => {
    s.appendChild(strokePath("M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"));
    s.appendChild(svgEl("circle", { cx: "12", cy: "12", r: "2.5" }));
    s.appendChild(svgEl("line", { class: "vp3d-eyeoff", x1: "4", y1: "4", x2: "20", y2: "20" }));
  })]);
  gizmoToolbar.append(btnMove, btnRotate, btnScale, btnSpace, btnEye);
  hudTopLeft.appendChild(gizmoToolbar);

  // view-mode toggle (in the top-left BADGES row): viewport ⇄ camera view.
  // Routes through the app's scene3d.toggle-camera-view command — it owns
  // the "which camera" policy (active selected camera, else the first one)
  // and the no-camera toast
  const btnCamView = el("button", {
    class: "vp3d-camtoggle",
    type: "button",
    title: "Toggle camera view (Numpad 0)",
    "aria-label": "Toggle camera view (Numpad 0)",
    "aria-pressed": "false",
  }, [toolSvg((s) => {
    // a camera glyph: body + lens wedge
    s.appendChild(svgEl("rect", { x: "2.5", y: "7", width: "11", height: "10", rx: "1.6" }));
    s.appendChild(strokePath("M13.5 10.5l7-3.5v10l-7-3.5"));
  })]);
  btnCamView.addEventListener("click", () => ctx.runCommand("scene3d.toggle-camera-view"));
  hudBadgesRow.appendChild(btnCamView);

  const syncToolbar = (): void => {
    for (const [btn, mode] of [
      [btnMove, "translate"],
      [btnRotate, "rotate"],
      [btnScale, "scale"],
    ] as const) {
      const active = String(gizmoMode === mode);
      btn.setAttribute("data-active", active);
      btn.setAttribute("aria-pressed", active);
    }
    spaceLabel.textContent = gizmoSpace === "world" ? "Global" : "Local";
    const spaceTitle = `Transform space: ${gizmoSpace === "world" ? "Global" : "Local"} (click for ${gizmoSpace === "world" ? "Local" : "Global"})`;
    btnSpace.setAttribute("title", spaceTitle);
    btnSpace.setAttribute("aria-label", spaceTitle);
    btnEye.setAttribute("data-active", String(gizmoVisible));
    btnEye.setAttribute("aria-pressed", String(gizmoVisible));
    const eyeTitle = gizmoVisible ? "Hide gizmo" : "Show gizmo";
    btnEye.setAttribute("title", eyeTitle);
    btnEye.setAttribute("aria-label", eyeTitle);
  };

  /** Attach the gizmo to the ACTIVE object's NODE (never an instance mesh) —
   *  only while a gizmo is visible AND the active object exists. */
  const syncGizmoAttachment = (): void => {
    const world = ctx.getWorld();
    const node = world.activeId != null ? nodesById.get(world.activeId) ?? null : null;
    const attach = gizmoVisible && node != null;
    if (attach) {
      if (gizmo.object !== node) gizmo.attach(node);
    } else {
      gizmo.detach();
    }
    gizmo.enabled = gizmoVisible;
    gizmoHelper.visible = attach;
  };

  const setGizmoMode = (mode: GizmoMode): void => {
    gizmoMode = mode;
    gizmo.setMode(mode);
    syncToolbar();
  };
  const setGizmoSpace = (space: "world" | "local"): void => {
    gizmoSpace = space;
    gizmo.setSpace(space);
    syncToolbar();
  };
  const setGizmoVisible = (visible: boolean): void => {
    gizmoVisible = visible;
    syncGizmoAttachment();
    syncToolbar();
  };
  const getGizmoState = (): { mode: GizmoMode; space: "world" | "local"; visible: boolean } => ({
    mode: gizmoMode,
    space: gizmoSpace,
    visible: gizmoVisible,
  });

  btnMove.addEventListener("click", () => setGizmoMode("translate"));
  btnRotate.addEventListener("click", () => setGizmoMode("rotate"));
  btnScale.addEventListener("click", () => setGizmoMode("scale"));
  btnSpace.addEventListener("click", () => setGizmoSpace(gizmoSpace === "world" ? "local" : "world"));
  btnEye.addEventListener("click", () => setGizmoVisible(!gizmoVisible));
  syncToolbar();

  // ---- navigation compass (view cube + circular roll ruler, top-right) ----
  // The ADVANCED view control: a 26-view cube (6 faces + 8 corners + 12
  // edges — every axis-aligned view direction, the REAL geometry being the
  // click targets: faces are the quads, edges the cube's own edge segments,
  // vertices its corners) framed by a CLOCK-LIKE circular ruler ring that
  // rotates the view PERPENDICULAR to the screen (the roll, AUTO-SNAPPED
  // to the 15° ticks while dragging). The cube's projection mirrors the
  // live camera; dragging the cube orbits, dragging the ring rolls.
  const CUBE_HS = 30; // cube half-size in svg units
  const RING_R = 66; // the ruler ring radius

  const compassSvg = svgEl("svg", {
    class: "vp3d-compass",
    viewBox: "-75 -75 150 150",
    role: "toolbar",
    "aria-label": "View navigation compass — click a cube face, corner or edge for that view; drag the ring to roll",
  });
  gizmoHost.appendChild(compassSvg);

  // ── the roll ruler ring (built once; the needle rotates per frame) ──
  const ringGroup = svgEl("g", { class: "vp3d-ring" }) as SVGGElement;
  compassSvg.appendChild(ringGroup);
  ringGroup.appendChild(svgEl("circle", { class: "vp3d-ring-track", r: String(RING_R), cx: "0", cy: "0" }));
  // tick marks: minor every 15°, major every 90° with a degree label
  for (let deg = 0; deg < 360; deg += 15) {
    const major = deg % 90 === 0;
    const a = ((deg - 90) * Math.PI) / 180; // 0° at the top, clockwise
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const r1 = RING_R - (major ? 8 : 4.5);
    const tick = svgEl("line", {
      class: major ? "vp3d-ring-tick vp3d-ring-tick-major" : "vp3d-ring-tick",
      x1: (cos * r1).toFixed(2),
      y1: (sin * r1).toFixed(2),
      x2: (cos * RING_R).toFixed(2),
      y2: (sin * RING_R).toFixed(2),
    });
    ringGroup.appendChild(tick);
    if (major) {
      const lr = RING_R - 15;
      const label = svgEl("text", {
        class: "vp3d-ring-lbl",
        x: (cos * lr).toFixed(2),
        y: (sin * lr).toFixed(2),
        "text-anchor": "middle",
        "dominant-baseline": "central",
      }) as unknown as SVGTextElement;
      label.textContent = String(deg);
      ringGroup.appendChild(label);
    }
  }
  // the needle: the current roll (0 = straight up)
  const ringNeedle = svgEl("g", { class: "vp3d-ring-needle" }) as SVGGElement;
  ringNeedle.appendChild(svgEl("path", { d: "M0 -52 L4.2 -40 L-4.2 -40 Z" }));
  ringGroup.appendChild(ringNeedle);
  // the ring's DRAG surface (a thick transparent stroke annulus)
  const ringHit = svgEl("circle", {
    class: "vp3d-ring-hit",
    r: String(RING_R - 2),
    cx: "0",
    cy: "0",
  });
  compassSvg.appendChild(ringHit);

  // ── the view cube (rebuilt per frame from the live camera basis) ──
  const cubeGroup = svgEl("g", { class: "vp3d-cube" }) as SVGGElement;
  compassSvg.appendChild(cubeGroup);

  /** One cube hotspot: its world direction + view label. */
  interface CubeHotspot {
    /** Unit world direction the view flies to (also the face/edge/corner
     *  normal used for projection sorting). */
    dir: Vector3;
    label: string;
  }

  // 6 faces (axis-aligned normals)
  const faceDefs: Array<CubeHotspot & { axis: "x" | "y" | "z"; sign: 1 | -1 }> = [
    { dir: new Vector3(1, 0, 0), label: "+X", axis: "x", sign: 1 },
    { dir: new Vector3(-1, 0, 0), label: "−X", axis: "x", sign: -1 },
    { dir: new Vector3(0, 1, 0), label: "+Y", axis: "y", sign: 1 },
    { dir: new Vector3(0, -1, 0), label: "−Y", axis: "y", sign: -1 },
    { dir: new Vector3(0, 0, 1), label: "+Z", axis: "z", sign: 1 },
    { dir: new Vector3(0, 0, -1), label: "−Z", axis: "z", sign: -1 },
  ];
  // 8 corners + 12 edges: every remaining axis-aligned view direction
  const cornerDefs: CubeHotspot[] = [];
  for (const sx of [1, -1]) {
    for (const sy of [1, -1]) {
      for (const sz of [1, -1]) {
        cornerDefs.push({
          dir: new Vector3(sx, sy, sz).normalize(),
          label: `${sx > 0 ? "+" : "−"}X${sy > 0 ? "+" : "−"}Y${sz > 0 ? "+" : "−"}Z`,
        });
      }
    }
  }
  const edgeDefs: CubeHotspot[] = [];
  const edgeAxisPairs: Array<["x" | "y" | "z", "x" | "y" | "z"]> = [
    ["x", "y"],
    ["x", "z"],
    ["y", "z"],
  ];
  for (const [a, b] of edgeAxisPairs) {
    for (const sa of [1, -1]) {
      for (const sb of [1, -1]) {
        const v = new Vector3(
          a === "x" ? sa : b === "x" ? sb : 0,
          a === "y" ? sa : b === "y" ? sb : 0,
          a === "z" ? sa : b === "z" ? sb : 0,
        ).normalize();
        edgeDefs.push({
          dir: v,
          label: `${a.toUpperCase()}${sa > 0 ? "+" : "−"}/${b.toUpperCase()}${sb > 0 ? "+" : "−"}`,
        });
      }
    }
  }

  /** Fly to the view along a world direction (uniform for faces, corners
   *  and edges): azimuth from the XY heading, elevation from Z. */
  const viewFromDirection = (dir: Vector3): void => {
    const d = dir.clone().normalize();
    const azimuth = (Math.atan2(d.y, d.x) * 180) / Math.PI;
    const elevation = Math.min(
      MAX_ELEVATION,
      Math.max(-MAX_ELEVATION, (Math.asin(Math.min(1, Math.max(-1, d.z))) * 180) / Math.PI),
    );
    const toAz = camera.azimuth + angleDeltaDegrees(camera.azimuth, azimuth);
    flyTo({ azimuth: toAz, elevation });
  };

  // ── compass pointer interactions ──
  type CompassDrag =
    | { kind: "orbit"; startX: number; startY: number; moved: boolean }
    | { kind: "roll"; startAngle: number; startRoll: number }
    | { kind: "hotspot"; spot: CubeHotspot; startX: number; startY: number; moved: boolean }
    | null;
  let compassDrag: CompassDrag = null;

  /** The pointer's angle on the ring, degrees CLOCKWISE from the top. */
  const ringAngleOf = (ev: { clientX: number; clientY: number }): number => {
    const rect = compassSvg.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const scale = 150 / Math.max(1, rect.width); // viewBox 150 units wide
    const dx = (ev.clientX - cx) * scale;
    const dy = (ev.clientY - cy) * scale;
    return (Math.atan2(dx, -dy) * 180) / Math.PI;
  };

  compassSvg.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    if (inCameraView()) return; // orbit / roll / presets are off in camera view
    ev.stopPropagation();
    ev.preventDefault();
    try {
      compassSvg.setPointerCapture(ev.pointerId);
    } catch {
      /* best-effort capture */
    }
    const target = ev.target as Element;
    if (target.closest(".vp3d-ring-hit")) {
      compassDrag = { kind: "roll", startAngle: ringAngleOf(ev), startRoll: camera.roll };
      return;
    }
    const spotEl = target.closest("[data-hotspot]") as SVGElement | null;
    if (spotEl != null) {
      const idx = Number(spotEl.getAttribute("data-hotspot-idx") ?? "-1");
      const kind = spotEl.getAttribute("data-hotspot-kind");
      const spot =
        kind === "face" ? faceDefs[idx] : kind === "corner" ? cornerDefs[idx] : edgeDefs[idx];
      if (spot) {
        compassDrag = { kind: "hotspot", spot, startX: ev.clientX, startY: ev.clientY, moved: false };
        return;
      }
    }
    compassDrag = { kind: "orbit", startX: ev.clientX, startY: ev.clientY, moved: false };
  });

  compassSvg.addEventListener("pointermove", (ev) => {
    if (compassDrag == null) return;
    if (compassDrag.kind === "roll") {
      let delta = ringAngleOf(ev) - compassDrag.startAngle;
      if (delta > 180) delta -= 360;
      if (delta <= -180) delta += 360;
      // AUTO-SNAP: the roll quantizes to the ruler's 15° ticks while
      // dragging — the needle lands on a tick, never between ticks
      const target = compassDrag.startRoll + delta;
      setRoll(Math.round(target / 15) * 15);
      return;
    }
    if (compassDrag.kind === "orbit") {
      const dx = ev.clientX - compassDrag.startX;
      const dy = ev.clientY - compassDrag.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) compassDrag.moved = true;
      if (compassDrag.moved) orbitBy(dx * 0.5, dy * 0.5);
      compassDrag.startX = ev.clientX;
      compassDrag.startY = ev.clientY;
      return;
    }
    // hotspot: waiting for release (a tiny drag tolerance, then orbit)
    const dx = ev.clientX - compassDrag.startX;
    const dy = ev.clientY - compassDrag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) compassDrag.moved = true;
    if (compassDrag.moved) orbitBy(dx * 0.5, dy * 0.5);
    compassDrag.startX = ev.clientX;
    compassDrag.startY = ev.clientY;
  });

  const endCompassDrag = (ev: PointerEvent): void => {
    if (compassDrag == null) return;
    const drag = compassDrag;
    compassDrag = null;
    if (drag.kind === "hotspot" && !drag.moved) {
      // CLICK-TO-FLIP: clicking the hotspot whose direction equals the
      // CURRENT view direction flies to the OPPOSITE direction — faces
      // switch an absolute X/Y/Z view to its opposite (the same treatment
      // for vertices and edges: a corner view flips to the opposite corner,
      // an edge view to the opposite edge).
      const eye = turntableEye(camera);
      const viewDir = new Vector3(
        eye.x - camera.target.x,
        eye.y - camera.target.y,
        eye.z - camera.target.z,
      ).normalize();
      if (viewDir.dot(drag.spot.dir) > 0.999) {
        viewFromDirection(drag.spot.dir.clone().negate());
        return;
      }
      viewFromDirection(drag.spot.dir);
      return;
    }
    // a click (not drag) on the RING: snap the roll to the nearest 15° tick
    if (drag.kind === "roll") {
      const angle = ringAngleOf(ev);
      if (Math.abs(((angle - drag.startAngle + 540) % 360) - 180) > 174) {
        // the pointer barely moved — treat as a tick snap
        const snapped = Math.round(angle / 15) * 15;
        flyTo({ roll: ((snapped + 180) % 360 + 360) % 360 - 180 });
      }
    }
  };
  compassSvg.addEventListener("pointerup", endCompassDrag);
  compassSvg.addEventListener("pointercancel", () => {
    compassDrag = null;
  });
  compassSvg.addEventListener("dblclick", (ev) => {
    if (inCameraView()) return;
    const target = ev.target as Element;
    if (target.closest(".vp3d-ring-hit, .vp3d-ring")) {
      flyTo({ roll: 0 });
    }
  });

  // ── per-frame compass update (needle + cube projection) ──
  // STABLE DOM: the cube's elements (6 faces + 3 axis labels + 12 edges +
  // 8 vertices) are built ONCE; per frame only their GEOMETRY ATTRIBUTES
  // update. The previous per-frame replaceChildren() rebuilt every element
  // 60×/s — :hover state never survived a frame (browsers only re-evaluate
  // hover on the next mouse move), so hover highlights flickered and
  // effectively never showed. Element identity is now preserved; the faces
  // re-order (painter's algorithm) ONLY when the depth order changes.
  interface FaceRefs {
    poly: SVGPolygonElement;
    key: string;
    axis: "x" | "y" | "z";
    sign: 1 | -1;
    normal: Vector3;
    corners: Array<[number, number, number]>;
  }
  interface EdgeRefs {
    hit: SVGLineElement;
    core: SVGLineElement;
    a: [number, number, number];
    b: [number, number, number];
  }
  interface VertexRefs {
    hit: SVGRectElement;
    core: SVGRectElement;
    sx: number;
    sy: number;
  }

  const FACE_INPUTS: Array<{
    key: string;
    axis: "x" | "y" | "z";
    sign: 1 | -1;
    corners: Array<[number, number, number]>;
  }> = [
    { key: "px", axis: "x", sign: 1, corners: [[1, 1, 1], [1, 1, -1], [1, -1, -1], [1, -1, 1]] },
    { key: "nx", axis: "x", sign: -1, corners: [[-1, 1, 1], [-1, -1, 1], [-1, -1, -1], [-1, 1, -1]] },
    { key: "py", axis: "y", sign: 1, corners: [[1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1]] },
    { key: "ny", axis: "y", sign: -1, corners: [[1, -1, 1], [1, -1, -1], [-1, -1, -1], [-1, -1, 1]] },
    { key: "pz", axis: "z", sign: 1, corners: [[1, 1, 1], [1, -1, 1], [-1, -1, 1], [-1, 1, 1]] },
    { key: "nz", axis: "z", sign: -1, corners: [[1, 1, -1], [-1, 1, -1], [-1, -1, -1], [1, -1, -1]] },
  ];

  /** Each cube edge maps to the view along its OUTWARD diagonal: an edge
   *  along axis A at signs (sB, sC) of the other axes views from
   *  normalize(sB·B + sC·C) — the edgeDefs pairs are exactly those
   *  diagonals ([x,y] = Z-edges, [x,z] = Y-edges, [y,z] = X-edges). */
  const EDGE_PAIRS: Array<[[number, number, number], [number, number, number], number]> = [
    // bottom square (z = −1): two X-edges + two Y-edges
    [[1, -1, -1], [-1, -1, -1], 11], // along X at y−,z− → view (0,−1,−1)
    [[-1, -1, -1], [-1, 1, -1], 7], // along Y at x−,z− → view (−1,0,−1)
    [[-1, 1, -1], [1, 1, -1], 9], // along X at y+,z− → view (0,1,−1)
    [[1, 1, -1], [1, -1, -1], 5], // along Y at x+,z− → view (1,0,−1)
    // top square (z = +1)
    [[1, -1, 1], [-1, -1, 1], 10], // along X at y−,z+ → view (0,−1,+1)
    [[-1, -1, 1], [-1, 1, 1], 6], // along Y at x−,z+ → view (−1,0,+1)
    [[-1, 1, 1], [1, 1, 1], 8], // along X at y+,z+ → view (0,1,+1)
    [[1, 1, 1], [1, -1, 1], 4], // along Y at x+,z+ → view (1,0,+1)
    // vertical Z-edges (XY diagonal views)
    [[1, -1, -1], [1, -1, 1], 1], // at x+,y− → view (1,−1,0)
    [[-1, -1, -1], [-1, -1, 1], 3], // at x−,y− → view (−1,−1,0)
    [[-1, 1, -1], [-1, 1, 1], 2], // at x−,y+ → view (−1,1,0)
    [[1, 1, -1], [1, 1, 1], 0], // at x+,y+ → view (1,1,0)
  ];

  // ---- build the stable cube DOM once ----
  const facesGroup = svgEl("g", { class: "vp3d-cube-faces" }) as SVGGElement;
  const labelsGroup = svgEl("g", { class: "vp3d-cube-labels" }) as SVGGElement;
  const edgesGroup = svgEl("g", { class: "vp3d-cube-edges" }) as SVGGElement;
  const verticesGroup = svgEl("g", { class: "vp3d-cube-vertices" }) as SVGGElement;
  cubeGroup.append(facesGroup, labelsGroup, edgesGroup, verticesGroup);

  const faceRefs: FaceRefs[] = FACE_INPUTS.map((f) => ({
    poly: svgEl("polygon", {
      class: `vp3d-cube-face vp3d-face-${f.axis}${f.sign < 0 ? " neg" : ""}`,
      "data-hotspot": "true",
      "data-hotspot-kind": "face",
      "data-hotspot-idx": String(faceDefs.findIndex((d) => d.axis === f.axis && d.sign === f.sign)),
      tabindex: "0",
    }) as unknown as SVGPolygonElement,
    key: f.key,
    axis: f.axis,
    sign: f.sign,
    normal: new Vector3(
      f.axis === "x" ? f.sign : 0,
      f.axis === "y" ? f.sign : 0,
      f.axis === "z" ? f.sign : 0,
    ),
    corners: f.corners,
  }));
  for (const fr of faceRefs) facesGroup.appendChild(fr.poly);

  // axis letters on the three POSITIVE faces (shown while the face faces
  // the camera; repositioned per frame)
  const axisLabels = new Map<"x" | "y" | "z", SVGTextElement>();
  for (const axis of ["x", "y", "z"] as const) {
    const label = svgEl("text", {
      class: "vp3d-cube-lbl",
      "text-anchor": "middle",
      "dominant-baseline": "central",
    }) as unknown as SVGTextElement;
    label.textContent = axis.toUpperCase();
    label.style.display = "none";
    labelsGroup.appendChild(label);
    axisLabels.set(axis, label);
  }

  const edgeRefs: EdgeRefs[] = EDGE_PAIRS.map(([a, b, defIdx]) => {
    const edge = svgEl("g", {
      class: "vp3d-cube-edge",
      "data-hotspot": "true",
      "data-hotspot-kind": "edge",
      "data-hotspot-idx": String(defIdx),
      tabindex: "0",
    });
    const hit = svgEl("line", { class: "vp3d-edge-hit" }) as unknown as SVGLineElement;
    const core = svgEl("line", { class: "vp3d-edge-core" }) as unknown as SVGLineElement;
    edge.append(hit, core);
    edgesGroup.appendChild(edge);
    return { hit, core, a, b };
  });

  const vertexRefs: VertexRefs[] = Array.from({ length: 8 }, (_, idx) => {
    const vertex = svgEl("g", {
      class: "vp3d-cube-vertex",
      "data-hotspot": "true",
      "data-hotspot-kind": "corner",
      "data-hotspot-idx": String(idx),
      tabindex: "0",
    });
    const hit = svgEl("rect", { class: "vp3d-vertex-hit", width: "13", height: "13" }) as unknown as SVGRectElement;
    const core = svgEl("rect", { class: "vp3d-vertex-core", width: "6.8", height: "6.8" }) as unknown as SVGRectElement;
    vertex.append(hit, core);
    verticesGroup.appendChild(vertex);
    return { hit, core, sx: 0, sy: 0 };
  });

  /** Last face painter-order signature — re-order only when it changes. */
  let faceOrderSig = "";

  const updateGizmo = (): void => {
    const { right, up, forward } = rigBasis();
    // the needle mirrors the current roll (clockwise from top)
    ringNeedle.setAttribute("transform", `rotate(${camera.roll.toFixed(2)})`);
    // project the unit cube's 8 corners through the camera basis
    // (loop order matches cornerDefs / vertexRefs: sx [1,-1] × sy [1,-1] × sz [1,-1])
    const cornerPts: Array<{ x: number; y: number; z: number; sx: number; sy: number }> = [];
    for (const sx of [1, -1]) {
      for (const sy of [1, -1]) {
        for (const sz of [1, -1]) {
          const v = new Vector3(sx * CUBE_HS, sy * CUBE_HS, sz * CUBE_HS);
          cornerPts.push({
            x: sx, y: sy, z: sz,
            sx: v.dot(right),
            sy: -v.dot(up),
          });
        }
      }
    }
    const pt = (x: number, y: number, z: number): { sx: number; sy: number } =>
      cornerPts.find((c) => c.x === x && c.y === y && c.z === z)!;

    // faces: update points + facing state in place; collect centers + depth.
    // depth = normal·forward (forward points INTO the screen): BACK faces
    // are positive, FRONT (camera-visible) faces negative.
    const faces: Array<{ ref: FaceRefs; pts: string; center: { x: number; y: number }; depth: number; facing: boolean }> = [];
    for (const ref of faceRefs) {
      const pts = ref.corners.map(([x, y, z]) => pt(x, y, z));
      const depth = ref.normal.dot(forward);
      const facing = depth < -0.001;
      ref.poly.setAttribute("points", pts.map((q) => `${q.sx.toFixed(2)},${q.sy.toFixed(2)}`).join(" "));
      ref.poly.setAttribute("data-facing", facing ? "true" : "false");
      faces.push({
        ref,
        pts: "",
        center: {
          x: pts.reduce((s, q) => s + q.sx, 0) / pts.length,
          y: pts.reduce((s, q) => s + q.sy, 0) / pts.length,
        },
        depth,
        facing,
      });
    }
    // painter's order: BACK faces first (descending depth), FRONT faces last
    // on top — re-append ONLY when the order changed
    faces.sort((a, b) => b.depth - a.depth);
    const sig = faces.map((f) => f.ref.key).join(",");
    if (sig !== faceOrderSig) {
      faceOrderSig = sig;
      for (const f of faces) facesGroup.appendChild(f.ref.poly);
    }
    // axis labels ride the POSITIVE faces' centers while they face the camera
    for (const axis of ["x", "y", "z"] as const) {
      const f = faces.find((x) => x.ref.axis === axis && x.ref.sign === 1);
      const label = axisLabels.get(axis);
      if (!f || !label) continue;
      if (f.facing) {
        label.style.display = "";
        label.setAttribute("x", f.center.x.toFixed(2));
        label.setAttribute("y", f.center.y.toFixed(2));
      } else {
        label.style.display = "none";
      }
    }
    // edges: update the projected segment endpoints in place
    for (const er of edgeRefs) {
      const pa = pt(er.a[0], er.a[1], er.a[2]);
      const pb = pt(er.b[0], er.b[1], er.b[2]);
      for (const line of [er.hit, er.core]) {
        line.setAttribute("x1", pa.sx.toFixed(2));
        line.setAttribute("y1", pa.sy.toFixed(2));
        line.setAttribute("x2", pb.sx.toFixed(2));
        line.setAttribute("y2", pb.sy.toFixed(2));
      }
    }
    // vertices: update the projected corner positions in place
    cornerPts.forEach((c, idx) => {
      const vr = vertexRefs[idx];
      if (!vr) return;
      const hx = (c.sx - 6.5).toFixed(2);
      const hy = (c.sy - 6.5).toFixed(2);
      vr.hit.setAttribute("x", hx);
      vr.hit.setAttribute("y", hy);
      vr.hit.setAttribute("transform", `rotate(45 ${c.sx.toFixed(2)} ${c.sy.toFixed(2)})`);
      vr.core.setAttribute("x", (c.sx - 3.4).toFixed(2));
      vr.core.setAttribute("y", (c.sy - 3.4).toFixed(2));
      vr.core.setAttribute("transform", `rotate(45 ${c.sx.toFixed(2)} ${c.sy.toFixed(2)})`);
    });
  };

  // ---- view presets & framing (the reference's smooth-view flights) ----
  function viewPreset(preset: "front" | "back" | "right" | "left" | "top" | "bottom" | "user"): void {
    if (inCameraView()) return; // the turntable is parked in camera view
    const table: Record<typeof preset, { azimuth: number; elevation: number }> = {
      front: { azimuth: -90, elevation: 0 },
      back: { azimuth: 90, elevation: 0 },
      right: { azimuth: 0, elevation: 0 },
      left: { azimuth: 180, elevation: 0 },
      top: { azimuth: -90, elevation: MAX_ELEVATION },
      bottom: { azimuth: -90, elevation: -MAX_ELEVATION },
      user: { azimuth: 45, elevation: 30 },
    };
    const { azimuth, elevation } = table[preset];
    // shortest-way azimuth flight
    const toAz = camera.azimuth + angleDeltaDegrees(camera.azimuth, azimuth);
    flyTo({ azimuth: toAz, elevation });
  }

  function toggleProjection(): void {
    flyTo({ ortho: !camera.ortho });
  }

  function frame(ids?: string[]): void {
    if (inCameraView()) return; // the turntable is parked in camera view
    const world = ctx.getWorld();
    const box = sceneBounds(world.objects, ids && ids.length > 0 ? ids : undefined);
    if (!box) {
      flyTo({ target: vec3(0, 0, 0), distance: 14 });
      return;
    }
    const center = vec3Scale(vec3Add(box.min, box.max), 0.5);
    const dist = framingDistance(box, camera.fov);
    flyTo({ target: center, distance: Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, dist)) });
  }

  // ---- picking ----
  const raycaster = new Raycaster();
  const pickAt = (ev: { clientX: number; clientY: number }): string | null => {
    const { origin, dir } = pointerRay(ev);
    raycaster.set(origin, dir);
    raycaster.params.Line = { threshold: Math.max(0.02, camera.distance * 0.02) };
    const hits = raycaster.intersectObjects(objectGroup.children, true);
    for (const hit of hits) {
      let node: Object3D | null = hit.object;
      while (node) {
        const id = node.userData.sceneId;
        if (typeof id === "string") return id;
        node = node.parent;
      }
    }
    return null;
  };

  // ---- pointer navigation state machine ----
  type NavMode = "none" | "orbit" | "pan" | "zoom-drag";
  let nav: NavMode = "none";
  let lastX = 0;
  let lastY = 0;
  let downX = 0;
  let downY = 0;
  let downShift = false;
  let downCtrl = false;
  let downButton = -1;
  /** this pointer-down belonged to the transform gizmo (hovering a handle
   *  or mid-drag) — no nav mode entry, no click-pick on release */
  let downOnGizmo = false;
  /** the plain-LMB press started on EMPTY area (no object pick) — a drag
   *  from here orbits the view (Blender-style), Shift drags pan */
  let downOnEmpty = false;
  /** the plain-LMB press may still become an orbit drag (until moved) */
  let pendingLmbOrbit = false;
  /** active touch pointers (pointerType "touch") for pinch/drag */
  const touches = new Map<number, { x: number; y: number }>();
  let pinchDist = 0;

  const isOrbitButton = (button: number, altKey: boolean): boolean =>
    button === 1 || (button === 0 && altKey);

  canvas.addEventListener("pointerdown", (ev) => {
    canvas.focus({ preventScroll: true });
    if (ev.pointerType === "touch") {
      touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      }
      return;
    }
    ev.preventDefault(); // block middle-click autoscroll / text selection
    nav = "none";
    downButton = ev.button;
    downShift = ev.shiftKey;
    downCtrl = ev.ctrlKey;
    downX = lastX = ev.clientX;
    downY = lastY = ev.clientY;
    // Ctrl/Cmd held at press → gizmo snapping for the gesture
    updateSnap(ev.ctrlKey || ev.metaKey);
    // the transform gizmo owns this press (a handle hovered or a drag in
    // flight): record it — no nav mode entry, and endNav skips the pick
    // (gizmoBusy mirrors gizmo.dragging for the drag's whole duration)
    downOnGizmo = gizmoBusy || gizmo.dragging || gizmo.axis != null;
    if (!downOnGizmo && isOrbitButton(ev.button, ev.altKey)) {
      nav = downShift ? "pan" : downCtrl ? "zoom-drag" : "orbit";
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch {
        /* inactive/synthetic pointers cannot capture — the gesture still works
           through the move/up listeners */
      }
      root.classList.add(nav === "pan" ? "vp3d-panning" : "vp3d-orbiting");
      return;
    }
    // BLENDER-STYLE LMB ON EMPTY AREA: a plain left press over NO object
    // orbits the view (Shift+LMB pans) — pressing an object stays a
    // click-select; the drag only engages after CLICK_DRAG_PX of movement
    if (!downOnGizmo && ev.button === 0 && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
      downOnEmpty = pickAt(ev) == null;
      pendingLmbOrbit = downOnEmpty;
      if (pendingLmbOrbit) {
        try {
          canvas.setPointerCapture(ev.pointerId);
        } catch {
          /* best-effort capture */
        }
      }
    }
  });

  canvas.addEventListener("pointermove", (ev) => {
    if (ev.pointerType === "touch") {
      if (!touches.has(ev.pointerId)) return;
      const prev = touches.get(ev.pointerId)!;
      touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (touches.size === 1) {
        orbitBy(ev.clientX - prev.x, ev.clientY - prev.y);
      } else if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDist > 0 && Math.abs(dist - pinchDist) > 0.5) {
          zoomAt({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }, pinchDist / dist);
          pinchDist = dist;
        }
        panBy((ev.clientX - prev.x) * 0.5, (ev.clientY - prev.y) * 0.5);
      }
      return;
    }
    // pointer chords re-evaluate snap on every move (Ctrl/Cmd held or not)
    updateSnap(ev.ctrlKey || ev.metaKey);
    // BLENDER-STYLE: a plain-LMB press on EMPTY area becomes an orbit once
    // the pointer moves past the click threshold (Shift = pan instead)
    if (pendingLmbOrbit && nav === "none") {
      const moved = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (moved > CLICK_DRAG_PX) {
        nav = ev.shiftKey ? "pan" : "orbit";
        root.classList.add(nav === "pan" ? "vp3d-panning" : "vp3d-orbiting");
      }
    }
    if (nav === "none") return;
    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    if (nav === "orbit") orbitBy(dx, dy);
    else if (nav === "pan") panBy(dx, dy);
    else if (nav === "zoom-drag") zoomAt(ev, Math.exp(dy * 0.008));
  });

  const endNav = (ev: PointerEvent): void => {
    if (ev.pointerType === "touch") {
      touches.delete(ev.pointerId);
      pinchDist = 0;
      return;
    }
    const wasNav = nav;
    nav = "none";
    pendingLmbOrbit = false;
    root.classList.remove("vp3d-orbiting", "vp3d-panning");
    // LMB without modifiers: click-pick (not a drag) — unless the transform
    // gizmo owned the gesture (its handles are not scene picks) or the
    // press became an orbit/pan drag on empty area
    if (wasNav === "none" && downButton === 0 && !ev.altKey && !downOnGizmo && !gizmoBusy) {
      const moved = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (moved <= CLICK_DRAG_PX) {
        const world = ctx.getWorld();
        const hit = pickAt(ev);
        if (hit == null) {
          if (!downCtrl && !downShift) ctx.selectObjects([], null);
          return;
        }
        const current = new Set(world.selectedIds);
        if (downCtrl || downShift) {
          if (current.has(hit)) current.delete(hit);
          else current.add(hit);
          ctx.selectObjects([...current], current.has(hit) ? hit : world.activeId);
        } else {
          ctx.selectObjects([hit], hit);
        }
      }
    }
  };
  canvas.addEventListener("pointerup", endNav);
  canvas.addEventListener("pointercancel", endNav);

  canvas.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    // wheel up (negative deltaY) zooms IN: the factor shrinks the distance
    const factor = Math.exp(ev.deltaY * WHEEL_ZOOM_EXP);
    zoomAt(ev, factor);
  }, { passive: false });

  // contextmenu is NOT prevented — right-click opens the shell's universal
  // context menu (the reference's object-mode behavior)

  canvas.addEventListener("keydown", (ev) => {
    const stop = (): void => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    // Ctrl/Cmd held → gizmo snapping (cleared by the matching keyup)
    if (ev.key === "Control" || ev.key === "Meta") updateSnap(true);
    // gizmo-mode shortcuts must leave browser chords (Ctrl+S save…) alone
    const plain = !ev.ctrlKey && !ev.metaKey && !ev.altKey;
    switch (ev.key) {
      case "1":
        stop();
        viewPreset(ev.ctrlKey ? "back" : "front");
        break;
      case "3":
        stop();
        viewPreset(ev.ctrlKey ? "left" : "right");
        break;
      case "7":
        stop();
        viewPreset(ev.ctrlKey ? "bottom" : "top");
        break;
      case "5":
        stop();
        toggleProjection();
        break;
      case "0":
      case "Numpad0": // numpad 0 with NumLock off
        // the reference's camera-view muscle memory: viewport ⇄ camera
        stop();
        ctx.runCommand("scene3d.toggle-camera-view");
        break;
      case ".":
      case "Decimal": // numpad period
        stop();
        frame(ctx.getWorld().selectedIds);
        break;
      case "Home":
        stop();
        frame();
        break;
      case "Delete":
      case "Backspace":
        stop();
        ctx.runCommand("scene3d.delete-selected");
        break;
      // the reference's G/R/S muscle memory (x deliberately NOT bound —
      // no delete-axis affordance here)
      case "g":
      case "G":
        if (plain) {
          stop();
          setGizmoMode("translate");
        }
        break;
      case "r":
      case "R":
        if (plain) {
          stop();
          setGizmoMode("rotate");
        }
        break;
      case "s":
      case "S":
        if (plain) {
          stop();
          setGizmoMode("scale");
        }
        break;
      default:
        break;
    }
  });

  canvas.addEventListener("keyup", (ev) => {
    if (ev.key === "Control" || ev.key === "Meta") updateSnap(false);
  });

  // ---- resize ----
  // FLICKER FIX: the drawing buffer is resized INSIDE the animation frame,
  // right before the render — a synchronous setSize from the ResizeObserver
  // (mid-layout) clears the WebGL buffer and the browser composites a blank
  // frame before the next rAF paints it (the dock-resize flicker). The
  // observer only marks the geometry dirty here.
  let resizeDirty = true;
  let observedWidth = 1;
  let observedHeight = 1;
  const resize = (): void => {
    const rect = root.getBoundingClientRect();
    observedWidth = Math.max(1, Math.floor(rect.width));
    observedHeight = Math.max(1, Math.floor(rect.height));
    resizeDirty = true;
  };
  const ro = new ResizeObserver(() => resize());
  ro.observe(root);

  // ---- HUD ----
  const updateHud = (): void => {
    const viewCam = viewCameraObject();
    if (viewCam) {
      // camera view: the badge names the camera, distinct look
      hudMode.textContent = viewCam.object.name;
      hudMode.classList.add("vp3d-badge-cam");
    } else {
      hudMode.textContent = camera.ortho ? "Orthographic" : "Perspective";
      hudMode.classList.remove("vp3d-badge-cam");
    }
    btnCamView.setAttribute("data-active", String(viewCam != null));
    btnCamView.setAttribute("aria-pressed", String(viewCam != null));
    const world = ctx.getWorld();
    const selCount = world.selectedIds.length;
    if (selCount === 0) {
      hudActive.textContent = "";
    } else {
      const active = world.objects.find((o) => o.id === world.activeId);
      const name = active?.name ?? "—";
      hudActive.textContent = selCount === 1 ? name : `${name} (+${selCount - 1})`;
    }
  };

  // ---- world sync ----
  const onWorldChange = (): void => {
    if (destroyed) return;
    const world = ctx.getWorld();
    // camera: adopt EXTERNAL changes only (echo suppression)
    const incoming = world.view;
    // view-mode self-heal: a cameraId that no longer references a live
    // camera object falls back to the turntable (deleted camera / stale
    // document) — cleared through ctx.setCamera so the state heals too
    if (
      incoming.cameraId != null &&
      !world.objects.some((o) => o.id === incoming.cameraId && o.kind === "camera")
    ) {
      const healed: Camera3dState = { ...structuredClone(incoming), cameraId: null };
      camera = healed;
      flight = null;
      pushedCamera = structuredClone(healed);
      ctx.setCamera(structuredClone(healed));
    } else {
      const same = (a: Camera3dState, b: Camera3dState): boolean =>
        a.azimuth === b.azimuth && a.elevation === b.elevation && a.distance === b.distance &&
        a.fov === b.fov && a.ortho === b.ortho && a.roll === b.roll &&
        a.cameraId === b.cameraId &&
        a.target.x === b.target.x && a.target.y === b.target.y && a.target.z === b.target.z;
      if (pushedCamera == null || !same(pushedCamera, incoming)) {
        if (!same(camera, incoming)) {
          camera = structuredClone(incoming);
          flight = null;
        }
      }
    }
    const sig = structureSig(world.objects);
    if (sig !== structureSignature) {
      structureSignature = sig;
      rebuildScene(world.objects);
    }
    updateScene(world.objects, world.selectedIds, world.activeId);
    syncGizmoAttachment();
    updateHud();
  };

  // ---- render loop ----
  let rafId = 0;
  const tick = (now: number): void => {
    if (destroyed) return;
    rafId = requestAnimationFrame(tick);
    // flights (smooth view)
    if (flight) {
      const t = Math.min(1, (now - flight.start) / FLIGHT_MS);
      const e = 1 - Math.pow(1 - t, 3); // ease-out cubic
      const { from, to } = flight;
      // shortest-way roll interpolation (both wrapped to (−180, 180])
      let rollDelta = to.roll - from.roll;
      if (rollDelta > 180) rollDelta -= 360;
      if (rollDelta <= -180) rollDelta += 360;
      camera = clampCamera({
        target: vec3Add(from.target, vec3Scale(vec3Sub(to.target, from.target), e)),
        azimuth: from.azimuth + (to.azimuth - from.azimuth) * e,
        elevation: from.elevation + (to.elevation - from.elevation) * e,
        distance: from.distance * Math.pow(to.distance / from.distance, e),
        fov: to.fov,
        ortho: to.ortho,
        roll: from.roll + rollDelta * e,
        cameraId: to.cameraId,
      });
      if (t >= 1) {
        flight = null;
        pushCamera();
      }
    }
    // skip invisible hosts (closed tabs / zero-size docks)
    if (root.clientWidth < 2 || root.clientHeight < 2) return;
    // apply a pending resize FIRST (buffer + render in one frame task —
    // the dock-resize flicker fix)
    if (resizeDirty) {
      resizeDirty = false;
      width = observedWidth;
      height = observedHeight;
      renderer.setSize(width, height, false);
    }
    applyCameraToThree();
    updateGrid();
    updateGizmo();
    // re-bind the transform gizmo's math to the LIVE camera every frame
    // (the property is a no-op setter when unchanged)
    gizmo.camera = camera.ortho ? orthoCam : perspCam;
    renderer.render(scene, camera.ortho ? orthoCam : perspCam);
  };

  // ---- wire-up ----
  const unsubscribeWorld = ctx.onWorldChange(onWorldChange);
  // OBJECT-PROPS + ANIMATION-OVERRIDE feeds: a shading/display/fisheye edit
  // or a playhead re-evaluation re-runs the (cheap) world sync — transforms
  // + materials + the camera-view fov all refresh in one pass
  const unsubscribeProps = ctx.onObjectPropsChange?.(() => onWorldChange()) ?? null;
  const unsubscribeAnim = ctx.onAnimOverrideChange?.(() => onWorldChange()) ?? null;
  const unsubscribeTheme = ctx.onThemeChange?.(() => {
    applyPalette();
    // empties bake axis colors into vertices — rebuild for the new palette
    structureSignature = "";
    onWorldChange();
  }) ?? null;

  onActions?.({
    viewPreset,
    toggleProjection,
    frame,
    getCamera: () => structuredClone(camera),
    setGizmoMode,
    setGizmoSpace,
    setGizmoVisible,
    getGizmoState,
  });

  resize();
  onWorldChange();
  // paint the FIRST frame synchronously — a freshly mounted viewport that
  // waits a full rAF shows a blank buffer for one composite (a flash when
  // the dock tree re-renders)
  if (root.clientWidth >= 2 && root.clientHeight >= 2) {
    width = observedWidth;
    height = observedHeight;
    renderer.setSize(width, height, false);
    resizeDirty = false;
    applyCameraToThree();
    updateGrid();
    renderer.render(scene, camera.ortho ? orthoCam : perspCam);
  }
  rafId = requestAnimationFrame(tick);

  // ---- dispose ----
  return () => {
    if (destroyed) return;
    destroyed = true;
    cancelAnimationFrame(rafId);
    ro.disconnect();
    unsubscribeWorld();
    unsubscribeProps?.();
    unsubscribeAnim?.();
    unsubscribeTheme?.();
    // the transform gizmo first (it references the scene's objects)
    gizmo.detach();
    gizmo.dispose();
    scene.remove(gizmoHelper);
    // every shared object resource, exactly once (see disposeAllResources)
    disposeAllResources();
    nodesById.clear();
    meshesById.clear();
    hullsById.clear();
    baseMatsById.clear();
    hullMatsById.clear();
    emptyLineMatsById.clear();
    cameraLineMatsById.clear();
    gridMaterial.dispose();
    gridMesh.geometry.dispose();
    renderer.dispose();
    host.replaceChildren();
  };
}
