/**
 * Application Frontend — UI Component Gallery
 * ==============================================
 * The graphics application's registry of its REUSABLE UI COMPONENTS for the
 * settings panel's UI Components tab: one entry per dockable component with
 * its icon, name, use-case subtitle, owned settings (rendered as the
 * component's options) and a PREVIEW builder. Previews are lightweight
 * reflective mockups — they re-render from the current settings whenever a
 * setting changes (the settings panel re-mounts them), so tweaking an
 * option updates the preview live.
 *
 * The DOCKING UI is a component like any other: it previews a miniature
 * workspace (panels + split sliders at the configured thickness + a tabs
 * strip + a floating embed) and owns the `ui.*` docking settings.
 *
 * Architecture position: application/frontend (application-specific UI
 * coordination; consumed by the composition root as the UIManager's
 * `uiComponents` provider).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import type { UiComponentInfo } from "@shared/reusable-ui/vanilla/contracts";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import { drawUnifiedThumb } from "@shared/reusable-ui/vanilla/colors/thumb";
import type { Settings } from "../command-system/settings-schema";
import "./ui-component-gallery.css";

/** The docking UI's owned setting keys (mirrors the Docking tab). */
export const DOCKING_UI_SETTING_KEYS: readonly string[] = [
  "ui.drag_hints",
  "ui.drop_overlay_blur",
  "ui.drop_box_padding",
  "ui.level_margin",
  "ui.splitter_thickness",
  "ui.min_panel_width",
  "ui.min_panel_height",
  "ui.float_min_width",
  "ui.float_min_height",
  "ui.embed_zone_min",
  "ui.embed_padding",
  "ui.show_connection_dots",
  "ui.show_dev_panel",
];

// ─── preview helpers ─────────────────────────────────────────────────────────

/** The preview box every builder fills (removed by the disposer). */
const pvBox = (): HTMLElement => el("div", { class: "uicpv" });

/** A mini canvas of `size` CSS px (dpr-aware). */
function pvCanvas(host: HTMLElement, size: number): HTMLCanvasElement {
  const canvas = el("canvas", { class: "uicpv-canvas" }) as HTMLCanvasElement;
  const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  host.appendChild(canvas);
  const g = canvas.getContext("2d");
  if (g) g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return canvas;
}

/** Draw a hue ring annulus (conic-like via fine segments). */
function drawHueRing(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
): void {
  const segments = 96;
  for (let i = 0; i < segments; i++) {
    const a0 = -Math.PI / 2 + (i / segments) * Math.PI * 2;
    const a1 = -Math.PI / 2 + ((i + 1) / segments) * Math.PI * 2;
    g.beginPath();
    g.arc(cx, cy, outerR, a0, a1);
    g.arc(cx, cy, innerR, a1, a0, true);
    g.closePath();
    g.fillStyle = `hsl(${(i / segments) * 360}, 100%, 50%)`;
    g.fill();
  }
}

/** Mount `box` into `host`; return the disposer. */
function mount(host: HTMLElement, box: HTMLElement): () => void {
  host.appendChild(box);
  return () => box.remove();
}

// ─── reflective previews (settings-driven) ───────────────────────────────────

/** Docking UI: miniature workspace — two panels joined by a SPLIT SLIDER at
 *  the configured thickness, a tabs strip and a floating embed chip.
 *  (Shared with the team app's component registry.) */
export function buildDockingPreview(settings: Settings, host: HTMLElement): () => void {
  const box = pvBox();
  const wrap = el("div", { class: "uicpv-dock" });

  // the Docking settings tab owns the splitter thickness (themes no longer
  // carry a splitter width) — the preview mirrors the effective value
  const spl = Math.max(1, settings.get("ui.splitter_thickness", 4));

  const panelA = el("div", { class: "uicpv-panel" }, [
    el("span", { class: "uicpv-panel-title" }, ["Layers"]),
  ]);
  const splitter = el("div", { class: "uicpv-splitter", style: `width:${spl}px` });
  const colB = el("div", { class: "uicpv-col" });
  const tabsBar = el("div", { class: "uicpv-tabsbar" });
  tabsBar.appendChild(el("span", { class: "uicpv-tab on" }, ["Board"]));
  tabsBar.appendChild(el("span", { class: "uicpv-tab" }, ["Nodes"]));
  // the bar ⇄ content divider is a SPLITTER too — same thickness as the rest
  const barSplitter = el("div", { class: "uicpv-splitter uicpv-splitter-h", style: `height:${spl}px` });
  const panelB = el("div", { class: "uicpv-panel grow" }, [
    el("span", { class: "uicpv-panel-title" }, ["Board"]),
  ]);
  colB.appendChild(tabsBar);
  colB.appendChild(barSplitter);
  colB.appendChild(panelB);
  const floatChip = el("div", { class: "uicpv-float" }, ["Color Wheel"]);
  panelB.appendChild(floatChip);

  const row = el("div", { class: "uicpv-row" });
  row.appendChild(panelA);
  row.appendChild(splitter);
  row.appendChild(colB);
  wrap.appendChild(row);
  box.appendChild(wrap);
  return mount(host, box);
}

/** Color wheel: the hue ring + inner shape + snap grid, all from settings. */
function buildWheelPreview(settings: Settings, host: HTMLElement): () => void {
  const box = pvBox();
  const shape = settings.get<string>("colors.wheel_shape", "triangle");
  const size = Math.min(150, Math.max(70, settings.get("colors.wheel_size", 180)));
  const thickness = Math.max(4, settings.get("colors.wheel_thickness", 24));
  const spacing = Math.max(0, settings.get("colors.wheel_spacing", 8));
  const snap = settings.get("colors.wheel_snap", false);
  const gridStyle = settings.get<string>("colors.wheel_grid_style", "lines");
  const shapeSnap = settings.get("colors.wheel_shape_snap", false);
  const shapeGridStyle = settings.get<string>("colors.wheel_shape_grid_style", "lines");

  const innerR = size / 2;
  const wheelInnerR = innerR + spacing;
  const wheelOuterR = wheelInnerR + Math.min(thickness, 30);
  const total = wheelOuterR * 2 + 10;
  const display = Math.min(total, 185);
  const canvas = pvCanvas(box, display);
  const g = canvas.getContext("2d");
  if (g) {
    g.scale(display / total, display / total);
    const cx = total / 2;
    const cy = total / 2;
    drawHueRing(g, cx, cy, wheelInnerR, wheelOuterR);
    if (snap) {
      const midR = (wheelInnerR + wheelOuterR) / 2;
      g.strokeStyle = "rgba(0,0,0,0.4)";
      g.fillStyle = "rgba(0,0,0,0.45)";
      g.lineWidth = 1;
      for (let i = 0; i < 24; i++) {
        const a = -Math.PI / 2 + (i / 24) * Math.PI * 2;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        if (gridStyle === "lines") {
          g.beginPath();
          g.moveTo(cx + cos * wheelInnerR, cy + sin * wheelInnerR);
          g.lineTo(cx + cos * wheelOuterR, cy + sin * wheelOuterR);
          g.stroke();
        } else {
          g.beginPath();
          g.arc(cx + cos * midR, cy + sin * midR, 1.6, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    // the inner shape (grayscale gradient + its snap grid + a unified thumb)
    if (shape !== "none") {
      const grad = g.createLinearGradient(cx - innerR, cy - innerR, cx + innerR, cy + innerR);
      grad.addColorStop(0, "#f5f5f5");
      grad.addColorStop(1, "#3c3c46");
      g.fillStyle = grad;
      g.beginPath();
      if (shape === "triangle") {
        g.moveTo(cx, cy - innerR);
        g.lineTo(cx + (innerR * Math.sqrt(3)) / 2, cy + innerR / 2);
        g.lineTo(cx - (innerR * Math.sqrt(3)) / 2, cy + innerR / 2);
        g.closePath();
      } else if (shape === "square") {
        const half = (innerR * Math.SQRT2) / 2;
        g.rect(cx - half, cy - half, half * 2, half * 2);
      } else {
        g.arc(cx, cy, innerR, 0, Math.PI * 2);
      }
      g.fill();
      // the shape's OWN snap grid (square → rectangular, disk → polar,
      // triangle → barycentric lines parallel to the edges)
      if (shapeSnap) {
        g.save();
        g.strokeStyle = "rgba(0,0,0,0.28)";
        g.fillStyle = "rgba(0,0,0,0.32)";
        g.lineWidth = 1;
        const steps = 4;
        g.beginPath();
        if (shape === "square") {
          const half = (innerR * Math.SQRT2) / 2;
          for (let i = 1; i < steps; i++) {
            const t = i / steps;
            if (shapeGridStyle === "lines") {
              g.moveTo(cx - half + t * half * 2, cy - half);
              g.lineTo(cx - half + t * half * 2, cy + half);
              g.moveTo(cx - half, cy - half + t * half * 2);
              g.lineTo(cx + half, cy - half + t * half * 2);
            }
          }
        } else if (shape === "triangle") {
          for (let i = 1; i < steps; i++) {
            const t = i / steps;
            // lines parallel to each edge, offset toward the opposite vertex
            const ax = cx, ay = cy - innerR;
            const bx = cx + (innerR * Math.sqrt(3)) / 2, by = cy + innerR / 2;
            const dx = cx - (innerR * Math.sqrt(3)) / 2, dy = cy + innerR / 2;
            if (shapeGridStyle === "lines") {
              g.moveTo(ax + (bx - ax) * t, ay + (by - ay) * t);
              g.lineTo(ax + (dx - ax) * t, ay + (dy - ay) * t);
              g.moveTo(bx + (ax - bx) * t, by + (ay - by) * t);
              g.lineTo(bx + (dx - bx) * t, by + (dy - by) * t);
              g.moveTo(dx + (ax - dx) * t, dy + (ay - dy) * t);
              g.lineTo(dx + (bx - dx) * t, dy + (by - dy) * t);
            }
          }
        }
        g.stroke();
        g.restore();
      }
      // the inner-shape pick thumb — the UNIFIED circular thumb
      drawUnifiedThumb(g, { x: cx + innerR * 0.42, y: cy - innerR * 0.34, radius: 5.5 });
    }
    // the hue thumb on the ring — the UNIFIED circular thumb
    const hueA = -Math.PI / 2 + (128 / 360) * Math.PI * 2;
    const thumbR = (wheelInnerR + wheelOuterR) / 2;
    drawUnifiedThumb(g, { x: cx + Math.cos(hueA) * thumbR, y: cy + Math.sin(hueA) * thumbR, radius: 6 });
  }
  return mount(host, box);
}

/** Color circle: a REGULAR hue disk with ONE thumb + the main/sub snap grid
 *  (harmony is detached — a delayed feature). */
function buildCirclePreview(settings: Settings, host: HTMLElement): () => void {
  const box = pvBox();
  const size = Math.min(150, Math.max(90, settings.get("colors.circle_size", 240)));
  const snapping = settings.get("colors.circle_snapping", false);
  const gridMode = settings.get<string>("colors.circle_grid_mode", "dots");
  const divisions = Math.max(2, Math.round(settings.get("colors.circle_grid_divisions", 12)));
  const subdivisions = Math.max(0, Math.round(settings.get("colors.circle_grid_subdivisions", 4)));
  const total = size + 24;
  const display = Math.min(total, 180);
  const canvas = pvCanvas(box, display);
  const g = canvas.getContext("2d");
  if (g) {
    g.scale(display / total, display / total);
    const cx = total / 2;
    const cy = total / 2;
    // hue disk: hue around, saturation fading inward
    const segments = 96;
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, size / 2);
      grad.addColorStop(0, `hsla(${(i / segments) * 360}, 90%, 72%, 0.25)`);
      grad.addColorStop(1, `hsl(${(i / segments) * 360}, 90%, 55%)`);
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, size / 2, a0, a1);
      g.closePath();
      g.fillStyle = grad;
      g.fill();
    }
    // MAIN grid + SUB grids — the enhanced polar grid
    if (snapping) {
      const ringCount = Math.max(1, Math.floor(divisions / 2) - 1);
      const subAlpha = 0.22;
      const mainAlpha = 0.4;
      const drawSpoke = (frac: number, alpha: number): void => {
        const a = -Math.PI / 2 + frac * Math.PI * 2;
        const r = size / 2 - 7;
        if (gridMode === "lines") {
          g.strokeStyle = `rgba(255,255,255,${alpha + 0.35})`;
          g.lineWidth = frac % 1 === 0 ? 1.5 : 1;
          g.beginPath();
          g.moveTo(cx + Math.cos(a) * 16, cy + Math.sin(a) * 16);
          g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          g.stroke();
        } else {
          g.fillStyle = `rgba(255,255,255,${alpha + 0.15})`;
          g.beginPath();
          g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, frac % 1 === 0 ? 2 : 1.3, 0, Math.PI * 2);
          g.fill();
        }
      };
      const drawRing = (frac: number, alpha: number): void => {
        const r = (size / 2 - 7) * frac;
        if (gridMode === "lines") {
          g.strokeStyle = `rgba(0,0,0,${alpha})`;
          g.lineWidth = frac === 1 ? 1.5 : 1;
          g.beginPath();
          g.arc(cx, cy, r, 0, Math.PI * 2);
          g.stroke();
        } else {
          // dots ride on the spokes at this radius
          for (let i = 0; i < divisions; i++) {
            const a = -Math.PI / 2 + (i / divisions) * Math.PI * 2;
            g.fillStyle = `rgba(255,255,255,${alpha + 0.15})`;
            g.beginPath();
            g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1.3, 0, Math.PI * 2);
            g.fill();
          }
        }
      };
      // main spokes + rings
      for (let i = 0; i < divisions; i++) drawSpoke(i / divisions, mainAlpha);
      for (let i = 1; i <= ringCount + 1; i++) drawRing(i / (ringCount + 1), mainAlpha * 0.8);
      // sub spokes + rings (lighter, between the main lines)
      if (subdivisions > 0) {
        for (let i = 0; i < divisions; i++) {
          for (let s = 1; s < subdivisions; s++) drawSpoke(i / divisions + s / (divisions * subdivisions), subAlpha);
        }
        const totalRings = (ringCount + 1) * subdivisions;
        for (let i = 1; i < totalRings; i++) {
          if (i % subdivisions !== 0) drawRing(i / totalRings, subAlpha * 0.8);
        }
      }
    }
    // ONE unified thumb (the base/current color) — harmony is a delayed feature
    const a = -Math.PI / 2 + (300 / 360) * Math.PI * 2;
    const r = size / 2 - 7;
    drawUnifiedThumb(g, { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, radius: 7 });
  }
  return mount(host, box);
}

/** Color ramp: a gradient bar with stops at the configured thickness. */
function buildRampPreview(settings: Settings, host: HTMLElement): () => void {
  const box = pvBox();
  const thickness = Math.min(52, Math.max(8, settings.get("colors.ramp_thickness", 32)));
  const vertical = settings.get<string>("colors.ramp_orientation", "horizontal") === "vertical";
  const bar = el("div", { class: "uicpv-ramp" + (vertical ? " v" : "") });
  const track = el("div", {
    class: "uicpv-ramp-track",
    style: vertical
      ? `width:${thickness}px;height:130px;background:linear-gradient(to top,#d1345b,#f2b23e,#3f9c58)`
      : `height:${thickness}px;width:min(240px,100%);background:linear-gradient(to right,#d1345b,#f2b23e,#3f9c58)`,
  });
  // the center (0.5) snap marker — always shown in the preview
  track.appendChild(el("div", { class: vertical ? "uicpv-center-tick v" : "uicpv-center-tick h" }));
  bar.appendChild(track);
  for (const [pos, active] of [
    [8, false],
    [50, true],
    [88, false],
  ] as [number, boolean][]) {
    track.appendChild(
      el("div", {
        class: "uicpv-ramp-stop" + (active ? " on" : ""),
        style: vertical
          ? `bottom:calc(${pos}% - 7px);left:50%;transform:translateX(-50%)`
          : `left:calc(${pos}% - 7px);top:50%;transform:translateY(-50%)`,
      }),
    );
  }
  box.appendChild(bar);
  return mount(host, box);
}

/** Color ranges: the four 1D sliders at the configured track thickness. */
function buildRangesPreview(settings: Settings, host: HTMLElement): () => void {
  const box = pvBox();
  const thickness = Math.min(36, Math.max(6, settings.get("colors.range_thickness", 16)));
  const wrap = el("div", { class: "uicpv-ranges" });
  const tracks: [string, number][] = [
    ["linear-gradient(to right, hsl(0 80% 55%), hsl(60 80% 55%), hsl(120 80% 55%), hsl(240 80% 55%), hsl(360 80% 55%))", 62],
    ["linear-gradient(to right, #1c1c22, #f2f2f5)", 78],
    ["linear-gradient(to right, #7a7a85, #f2f2f5, #7a7a85)", 50],
    ["linear-gradient(to right, rgba(209,52,91,0.05), #d1345b)", 84],
  ];
  for (const [bg, pos] of tracks) {
    const track = el("div", {
      class: "uicpv-range-track",
      style: `height:${thickness}px;background:${bg}`,
    });
    // the center snap marker — always shown in the preview
    track.appendChild(el("div", { class: "uicpv-center-tick h" }));
    track.appendChild(
      el("div", { class: "uicpv-range-thumb", style: `left:calc(${pos}% - 7px)` }),
    );
    wrap.appendChild(track);
  }
  box.appendChild(wrap);
  return mount(host, box);
}

/** Color fills: the combined dock mock — the 3-segment fill toggle (Solid
 * active) + two range tracks with unified ring thumbs + center ticks. */
function buildFillsPreview(_settings: Settings, host: HTMLElement): () => void {
  const box = pvBox();
  const wrap = el("div", { class: "uicpv-fills" });
  const toggle = el("div", { class: "uicpv-fills-toggle", role: "group", "aria-label": "Fill type" });
  for (const [label, on] of [
    ["Solid", true],
    ["Linear", false],
    ["Radial", false],
  ] as [string, boolean][]) {
    toggle.appendChild(el("span", { class: "uicpv-fillmode" + (on ? " on" : "") }, [label]));
  }
  wrap.appendChild(toggle);
  const tracks: [string, number][] = [
    ["linear-gradient(to right, hsl(0 80% 55%), hsl(60 80% 55%), hsl(120 80% 55%), hsl(240 80% 55%), hsl(360 80% 55%))", 62],
    ["linear-gradient(to right, rgba(79,125,217,0.05), #4f7dd9)", 78],
  ];
  for (const [bg, pos] of tracks) {
    const track = el("div", {
      class: "uicpv-range-track",
      style: `height:14px;background:${bg}`,
    });
    track.appendChild(el("div", { class: "uicpv-center-tick h" }));
    track.appendChild(
      el("div", { class: "uicpv-range-thumb", style: `left:calc(${pos}% - 7px)` }),
    );
    wrap.appendChild(track);
  }
  box.appendChild(wrap);
  return mount(host, box);
}

// ─── static previews (settings-less components) ──────────────────────────────

/** Generic miniature mockups for the settings-less components. */
function buildStaticPreview(kind: string, host: HTMLElement): () => void {
  const box = pvBox();
  const wrap = el("div", { class: `uicpv-static uicpv-${kind}` });
  switch (kind) {
    case "board": {
      const canvas = pvCanvas(wrap, 190);
      const g = canvas.getContext("2d");
      if (g) {
        g.fillStyle = "rgba(127,127,140,0.4)";
        for (let x = 10; x < 190; x += 18) {
          for (let y = 10; y < 190; y += 18) {
            g.beginPath();
            g.arc(x, y, 1, 0, Math.PI * 2);
            g.fill();
          }
        }
        const shape = (stroke: string, fill: string, path: () => void): void => {
          g.strokeStyle = stroke;
          g.fillStyle = fill;
          g.lineWidth = 1.6;
          g.beginPath();
          path();
          g.fill();
          g.stroke();
        };
        shape("#d1345b", "rgba(209,52,91,0.25)", () => g.arc(70, 78, 30, 0, Math.PI * 2));
        shape("#3f9c58", "rgba(63,156,88,0.25)", () => g.rect(108, 110, 58, 42));
        shape("#4f7dd9", "rgba(79,125,217,0.25)", () => {
          g.moveTo(140, 52);
          g.lineTo(172, 100);
          g.lineTo(108, 100);
          g.closePath();
        });
      }
      break;
    }
    case "track-editor": {
      const lanes = el("div", { class: "uicpv-ate" });
      const rows: [string, number[]][] = [
        ["Cube", [22, 58, 96]],
        ["Position", [30, 64, 110]],
        ["Fill", [40, 88]],
      ];
      for (const [label, marks] of rows) {
        const row = el("div", { class: "uicpv-ate-row" });
        row.appendChild(el("span", { class: "uicpv-ate-label" }, [label]));
        const lane = el("div", { class: "uicpv-ate-lane" });
        for (const m of marks) lane.appendChild(el("span", { class: "uicpv-kf", style: `left:${m}px` }));
        lane.appendChild(el("span", { class: "uicpv-playhead" }));
        row.appendChild(lane);
        lanes.appendChild(row);
      }
      wrap.appendChild(lanes);
      break;
    }
    case "layers": {
      const stack = el("div", { class: "uicpv-layers" });
      for (const [name, depth, eye] of [
        ["Group", 0, true],
        ["Circle", 1, true],
        ["Rect", 1, false],
        ["Triangle", 0, true],
      ] as [string, number, boolean][]) {
        const row = el("div", { class: "uicpv-layer" + (depth ? " deep" : "") });
        row.appendChild(el("span", { class: "uicpv-glyph" }, [depth ? "◆" : "▣"]));
        row.appendChild(el("span", { class: "uicpv-layer-name" }, [name]));
        row.appendChild(el("span", { class: "uicpv-eye" + (eye ? "" : " off") }, [eye ? "◉" : "◌"]));
        stack.appendChild(row);
      }
      wrap.appendChild(stack);
      break;
    }
    case "node-graph": {
      wrap.innerHTML = `<svg viewBox="0 0 210 130" class="uicpv-svg" aria-hidden="true">
        <path d="M62 40 C 92 40, 92 66, 118 66" fill="none" stroke="var(--dock-ci)" stroke-width="1.6"/>
        <path d="M62 92 C 92 92, 92 66, 118 66" fill="none" stroke="var(--dock-ct)" stroke-width="1.6"/>
        <path d="M158 66 C 176 66, 176 40, 196 40" fill="none" stroke="var(--dock-ce)" stroke-width="1.6"/>
        <rect x="18" y="26" width="44" height="28" rx="5" class="uicpv-node"/>
        <rect x="18" y="78" width="44" height="28" rx="5" class="uicpv-node"/>
        <rect x="118" y="52" width="40" height="28" rx="5" class="uicpv-node on"/>
        <circle cx="62" cy="40" r="3.4" fill="var(--dock-ci)"/>
        <circle cx="62" cy="92" r="3.4" fill="var(--dock-ct)"/>
        <circle cx="158" cy="66" r="3.4" fill="var(--dock-ce)"/>
      </svg>`;
      break;
    }
    case "scene-3d": {
      wrap.innerHTML = `<svg viewBox="0 0 210 130" class="uicpv-svg" aria-hidden="true">
        <path d="M105 34 L196 96 M105 34 L14 96 M14 96 L196 96" fill="none" stroke="rgba(127,127,140,0.55)" stroke-width="1.2"/>
        <path d="M105 34 L105 118 M14 96 L105 118 M196 96 L105 118" fill="none" stroke="rgba(127,127,140,0.3)" stroke-width="1"/>
        <path d="M20 62 L188 62 M52 40 L52 118 M150 40 L150 118" stroke="rgba(127,127,140,0.28)" stroke-width="0.8"/>
        <path d="M105 44 l22 12 v22 l-22 12 -22 -12 v-22 z" fill="rgba(79,125,217,0.22)" stroke="var(--dock-ct)" stroke-width="1.5"/>
        <path d="M105 22 l22 12 v22 l-22 12 -22 -12 v-22 z" fill="rgba(79,125,217,0.4)" stroke="var(--dock-ct)" stroke-width="1.5"/>
      </svg>`;
      break;
    }
    case "scene-tree": {
      const tree = el("div", { class: "uicpv-tree" });
      for (const [name, depth, tag] of [
        ["Scene", 0, null],
        ["Camera", 1, "cam"],
        ["Cube", 1, "obj"],
        ["Empty", 1, null],
      ] as [string, number, string | null][]) {
        const row = el("div", { class: "uicpv-tree-row" });
        row.appendChild(el("span", { class: "uicpv-twisty" }, [depth ? "∟" : "▾"]));
        const nameEl = el("span", { class: "uicpv-tree-name" }, [name]);
        if (depth) nameEl.setAttribute("style", "padding-left:8px");
        row.appendChild(nameEl);
        if (tag) row.appendChild(el("span", { class: "uicpv-tag" }, [tag]));
        tree.appendChild(row);
      }
      wrap.appendChild(tree);
      break;
    }
    case "effects": {
      const stack = el("div", { class: "uicpv-fx" });
      for (const [name, on] of [
        ["Array", true],
        ["Fisheye", false],
      ] as [string, boolean][]) {
        const row = el("div", { class: "uicpv-fx-row" });
        row.appendChild(el("span", { class: "uicpv-glyph" }, ["✦"]));
        row.appendChild(el("span", { class: "uicpv-layer-name" }, [name]));
        row.appendChild(el("span", { class: "uicpv-eye" + (on ? "" : " off") }, [on ? "◉" : "◌"]));
        stack.appendChild(row);
      }
      wrap.appendChild(stack);
      break;
    }
    case "object-properties": {
      const panel = el("div", { class: "uicpv-objp" });
      const group = (title: string, rows: [string, boolean][]): void => {
        const g = el("div", { class: "uicpv-objp-group" });
        g.appendChild(el("span", { class: "uicpv-objp-title" }, [title]));
        for (const [label, dot] of rows) {
          const r = el("div", { class: "uicpv-objp-row" });
          r.appendChild(el("span", { class: "uicpv-objp-lbl" }, [label]));
          r.appendChild(el("span", { class: "uicpv-objp-input" }));
          r.appendChild(el("span", { class: "uicpv-dot" + (dot ? " on" : "") }));
          g.appendChild(r);
        }
        panel.appendChild(g);
      };
      group("Position", [["X", true], ["Y", false], ["Z", false]]);
      group("Fill", [["Hue", false], ["Alpha", true]]);
      wrap.appendChild(panel);
      break;
    }
    case "board-tools": {
      const bar = el("div", { class: "uicpv-tools" });
      for (const glyph of ["−", "＋", "⤢", "⌖"]) {
        bar.appendChild(el("span", { class: "uicpv-tool" }, [glyph]));
      }
      wrap.appendChild(bar);
      break;
    }
    case "color-picker": {
      const grid = el("div", { class: "uicpv-swatches" });
      const colors = [
        "#d1345b", "#f2b23e", "#3f9c58", "#4f7dd9", "#9a5fd1",
        "#e079b8", "#54c8b8", "#8a8a95", "#d1345b", "#f2b23e",
        "#3f9c58", "#4f7dd9", "#9a5fd1", "#e079b8", "#54c8b8",
      ];
      colors.forEach((c, i) => {
        grid.appendChild(
          el("span", {
            class: "uicpv-swatch" + (i === 3 ? " on" : ""),
            style: `background:${c}`,
          }),
        );
      });
      wrap.appendChild(grid);
      break;
    }
    default:
      wrap.appendChild(el("span", { class: "setting-desc" }, ["Preview"]));
      break;
  }
  box.appendChild(wrap);
  return mount(host, box);
}

// ─── the registry ────────────────────────────────────────────────────────────

/** The graphics app's reusable UI component registry (the UIManager's
 *  `uiComponents` provider → the settings panel's UI Components tab). */
export function createGraphicsUiComponents(settings: Settings): UiComponentInfo[] {
  const staticPreview = (kind: string) => (host: HTMLElement): (() => void) =>
    buildStaticPreview(kind, host);
  return [
    {
      id: "docking",
      label: "Docking UI",
      subtitle: "The panel workspace — rows, columns, tabs and floating embeds with drag repositioning and split sliders",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="9.5" y1="4" x2="9.5" y2="20"/><line x1="9.5" y1="12" x2="21" y2="12"/><circle cx="6.2" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="6.2" cy="16" r="1" fill="currentColor" stroke="none"/></svg>`,
      settingsKeys: DOCKING_UI_SETTING_KEYS,
      buildPreview: (host) => buildDockingPreview(settings, host),
      // the docking surface is the WORKSPACE itself — not one of the
      // components embedded in it: its entry is excluded from the UI
      // Components selection list and its settings + preview live in the
      // settings panel's Docking tab (sticky preview above the rows)
      isDockingSurface: true,
    },
    {
      id: "color-wheel",
      label: "Color Wheel",
      subtitle: "Multi-shape hue wheel picker — drives the current color with exact HSV values",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.4"/><path d="M12 3.6v3M12 17.4v3M3.6 12h3M17.4 12h3" opacity="0.4"/><path d="M12 8l3.4 5.6h-6.8z" fill="currentColor" stroke="none"/></svg>`,
      settingsKeys: [
        "colors.wheel_shape",
        "colors.wheel_size",
        "colors.wheel_thickness",
        "colors.wheel_spacing",
        "colors.wheel_rotate_shape",
        "colors.wheel_snap",
        "colors.wheel_grid_style",
        "colors.wheel_shape_snap",
        "colors.wheel_shape_grid_style",
      ],
      buildPreview: (host) => buildWheelPreview(settings, host),
    },
    {
      id: "color-circle",
      label: "Color Circle",
      subtitle: "Regular color circle — one thumb over the hue disk with a snapping polar grid",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.4" stroke-dasharray="2.4 2.2"/><circle cx="12" cy="3.8" r="1.8" fill="currentColor" stroke="none"/></svg>`,
      settingsKeys: [
        "colors.circle_size",
        "colors.circle_snapping",
        "colors.circle_grid_mode",
        "colors.circle_grid_divisions",
        "colors.circle_grid_subdivisions",
        "colors.circle_harmony",
        "colors.circle_show_harmony_links",
      ],
      buildPreview: (host) => buildCirclePreview(settings, host),
    },
    {
      id: "color-ramp",
      label: "Color Ramp",
      subtitle: "Multi-stop gradient editor — the active stop is the current color",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="9" width="18" height="6" rx="1.4"/><circle cx="8" cy="12" r="2.1" fill="var(--dock-card)"/><circle cx="15.6" cy="12" r="2.1" fill="var(--dock-card)"/></svg>`,
      settingsKeys: [
        "colors.ramp_thickness",
        "colors.ramp_orientation",
        "colors.ramp_snapping",
        "colors.ramp_center_markers",
        "colors.ramp_center_marker_mode",
      ],
      buildPreview: (host) => buildRampPreview(settings, host),
    },
    {
      id: "color-ranges",
      label: "Color Ranges",
      subtitle: "1D sliders for hue, lightness, contrast and alpha over the current color",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="7" x2="21" y2="7"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="17" x2="21" y2="17"/><circle cx="15" cy="7" r="2" fill="var(--dock-card)"/><circle cx="8" cy="12" r="2" fill="var(--dock-card)"/><circle cx="12.5" cy="17" r="2" fill="var(--dock-card)"/></svg>`,
      settingsKeys: [
        "colors.range_thickness",
        "colors.range_snapping",
        "colors.range_center_markers",
        "colors.range_center_marker_mode",
      ],
      buildPreview: (host) => buildRangesPreview(settings, host),
    },
    {
      id: "color-fills",
      label: "Color Fills",
      subtitle: "Combined color ranges + gradient ramp with the solid / linear / radial fill toggle",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><defs><linearGradient id="uicpv-cfpvg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="currentColor" stop-opacity="0.9"/><stop offset="1" stop-color="currentColor" stop-opacity="0.12"/></linearGradient></defs><rect x="3" y="10" width="18" height="7" rx="1.4"/><path d="M11 10h8.6a1.4 1.4 0 0 1 1.4 1.4v4.2a1.4 1.4 0 0 1-1.4 1.4H11z" fill="url(#uicpv-cfpvg)" stroke="none"/><circle cx="7.4" cy="13.5" r="2" fill="var(--dock-card)"/></svg>`,
      settingsKeys: [
        "colors.range_thickness",
        "colors.range_snapping",
        "colors.range_center_markers",
        "colors.range_center_marker_mode",
        "colors.ramp_thickness",
        "colors.ramp_orientation",
        "colors.ramp_snapping",
        "colors.ramp_center_markers",
        "colors.ramp_center_marker_mode",
      ],
      buildPreview: (host) => buildFillsPreview(settings, host),
    },
    {
      id: "color-picker",
      label: "Color Picker",
      subtitle: "Swatch palette groups with the picker tabs — drag, mark and apply saved colors",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.4" stroke-dasharray="2.6 2.2"/></svg>`,
      settingsKeys: [],
      buildPreview: staticPreview("color-picker"),
    },
    {
      id: "board",
      label: "Board",
      subtitle: "2D vector canvas — shapes, groups, gradients and live effect outlines",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="3"/><path d="M17 6l3 5h-6z"/><rect x="7" y="15" width="10" height="4" rx="1"/></svg>`,
      settingsKeys: ["board.minimap_visible"],
      buildPreview: staticPreview("board"),
    },
    {
      id: "board-tools",
      label: "Board Tools",
      subtitle: "Board command groups — selection, align, distribute, justify, grid, minimap — plus zoom, fit and framing controls",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/><line x1="8" y1="11" x2="14" y2="11"/><line x1="11" y1="8" x2="11" y2="14"/></svg>`,
      settingsKeys: ["board.minimap_visible"],
      buildPreview: staticPreview("board-tools"),
    },
    {
      id: "track-editor",
      label: "Track Editor",
      subtitle: "Animation timeline — tracks with prop groups, unit channels and keyframes",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18"/><path d="M9 3v4M15 10v4M6 17v4"/></svg>`,
      settingsKeys: [],
      buildPreview: staticPreview("track-editor"),
    },
    {
      id: "layers",
      label: "Layers",
      subtitle: "Ordered layer stack with groups, visibility, locks and drag reordering",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5" opacity="0.55"/><path d="M3 17.5l9 5 9-5" opacity="0.3"/></svg>`,
      settingsKeys: [],
      buildPreview: staticPreview("layers"),
    },
    {
      id: "node-graph",
      label: "Node Graph",
      subtitle: "Procedural color-node graph wired to shapes — drive fills from nodes",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="7" height="6" rx="1.4"/><rect x="14" y="14" width="7" height="6" rx="1.4"/><path d="M10 7c5 0 4 10 4 10" opacity="0.55"/></svg>`,
      settingsKeys: [],
      buildPreview: staticPreview("node-graph"),
    },
    {
      id: "scene-3d",
      label: "3D Viewport",
      subtitle: "Three.js scene viewport — grid floor, turntable camera, gizmos and picking",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 3v9m0 0l8-4.5M12 12L4 7.5" opacity="0.6"/></svg>`,
      settingsKeys: [],
      buildPreview: staticPreview("scene-3d"),
    },
    {
      id: "scene-tree",
      label: "Scene Tree",
      subtitle: "Outliner for 3D scene objects — parenting, visibility and tags",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="3" width="8" height="6" rx="1.4"/><rect x="3" y="15" width="7" height="6" rx="1.4"/><rect x="14" y="15" width="7" height="6" rx="1.4"/><path d="M12 9v3M6.5 15v-1.5h11V15" opacity="0.6"/></svg>`,
      settingsKeys: [],
      buildPreview: staticPreview("scene-tree"),
    },
    {
      id: "effects-stack",
      label: "Effects Stack",
      subtitle: "Modifier and vector-effect stacks for the active object or shape",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.4 5.2 5.6.7-4.2 3.9 1.2 5.6L12 15.6l-5 2.8 1.2-5.6L4 8.9l5.6-.7z"/></svg>`,
      settingsKeys: [],
      buildPreview: staticPreview("effects"),
    },
    {
      id: "object-properties",
      label: "Object Properties",
      subtitle: "The active object's transform prop groups with animation register dots",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 8h8M8 12h8M8 16h5" opacity="0.7"/><circle cx="16.6" cy="16" r="1.7" fill="currentColor" stroke="none"/></svg>`,
      settingsKeys: [],
      buildPreview: staticPreview("object-properties"),
    },
  ];
}
