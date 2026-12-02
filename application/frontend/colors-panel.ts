/**
 * Application Frontend — Colors Panel (one SWATCHES GROUP tab)
 * ==============================================================
 * The app's swatches-group tab content: ONE instance of the reusable
 * swatch grid bound to ONE palette —
 *
 *   ┌ top section: the CURRENT ACTIVE FILL (a preview that paints the
 *   │           solid color OR the gradient the selection carries) + hex
 *   │           input + "Save swatch" + the group tool buttons (the former
 *   │           header row's rename / remove / add, moved here)
 *   └ swatches grid section — the responsive reusable component (scrolls
 *      VERTICALLY ONLY)
 *
 * The color EDITORS (wheel / circle / ramp / ranges) live in their OWN
 * docks (color-tool-panels.ts) — this panel is the swatches collection.
 * All mutations run as COMMANDS (colors.*); the shared current color
 * comes from the color store (it follows the selection).
 *
 * SAVING determines the swatch's TYPE AUTOMATICALLY from the current
 * fill: a solid selection saves a solid color swatch; a gradient
 * selection (linear or radial) saves the gradient — its stops AND the
 * points' LOCAL positions (the axis geometry) — and applying it restores
 * the whole fill. Future fill modes plug into the same fillType field.
 *
 * Architecture position: application/frontend (application-specific UI
 * coordination; consumes the reusable colors components).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import "./colors-panel.css";
import type { ColorPalette } from "@shared/domain-foundation";
import { normalizeHexColor } from "@shared/domain-foundation";
import { mountSwatchGrid } from "@shared/reusable-ui/vanilla/colors/picker-grid";
import type { ColorEditorContext, SwatchGridContext, SwatchView } from "@shared/reusable-ui/vanilla/colors/context";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import type { ColorsEngine } from "../domain-engine/colors-engine";
import type { GraphicsDocumentEngine } from "../domain-engine/document-engine";
import {
  getActiveSwatch,
  getCurrentColor,
  onActiveSwatchChange,
  onCurrentColorChange,
  runCoalescedGesture,
  setActiveSwatch,
  setActiveGradientStop,
} from "./color-store";

export interface ColorsPanelDeps {
  colors: ColorsEngine;
  doc: GraphicsDocumentEngine;
  runCommand: (id: string, data?: unknown) => boolean;
}

/** The swatch VIEW fields the grid consumes (fillType / fillAxis pass
 *  through for the auto-typed rendering). */
function swatchViewOf(s: {
  id: string;
  color: string;
  icon: string | null;
  gradient?: Array<{ position: number; color: string }> | null;
  fillType?: string | null;
  fillAxis?: SwatchView["fillAxis"];
}): SwatchView {
  return {
    id: s.id,
    color: s.color,
    icon: s.icon,
    gradient: s.gradient ?? null,
    fillType: s.fillType ?? null,
    fillAxis: s.fillAxis ?? null,
  };
}

/**
 * Mount one swatches-group panel bound to the palette of `panelId` (the
 * docking tab this content lives in). When no palette is bound (a fresh
 * panel before the self-healing ran), the panel renders its structure
 * with an empty grid — the binding microtask re-mounts content on the
 * next docking render.
 */
export function mountColorsPanel(deps: ColorsPanelDeps, panelId: string, host: HTMLElement): () => void {
  const { colors, runCommand } = deps;
  const disposers: Array<() => void> = [];

  const root = el("div", { class: "clp-root" });

  // ── top section: the current active FILL + save + the group tools ────
  //    (one section — the swatches grid below is the OTHER section)
  const topSection = el("div", { class: "clp-top" });
  const currentRow = el("div", { class: "clp-current" });
  const preview = el("span", {
    class: "clp-preview",
    role: "img",
    "aria-label": "Current active fill",
    title: "The current active fill — the selection's solid color or gradient",
  });
  const hexInput = el("input", {
    type: "text",
    class: "clp-hex",
    "aria-label": "Current color (hex)",
    spellcheck: "false",
    maxlength: "9",
  }) as HTMLInputElement;
  const saveBtn = el("button", {
    type: "button",
    class: "clp-save-btn",
    title: "Save the current fill as a swatch in this group (solid / linear / radial — the type follows the fill; duplicates jump to the front)",
  }, ["＋ Save swatch"]);
  // the group TOOL BUTTONS (the former header row's): rename the group
  // (renames the tab), remove it, add a new one — moved into the current
  // row, in the place the removed "Gradient swatch" button used to sit
  const renameBtn = el("button", {
    type: "button",
    class: "clp-mini-btn",
    title: "Rename this swatches group (renames the tab)",
    "aria-label": "Rename group",
  }, ["✎"]);
  const removeBtn = el("button", {
    type: "button",
    class: "clp-mini-btn",
    title: "Remove this swatches group (closes its tab)",
    "aria-label": "Remove group",
  }, ["🗑"]);
  const addPickerBtn = el("button", {
    type: "button",
    class: "clp-mini-btn",
    title: "Add a new swatches-group tab to this tab group",
    "aria-label": "Add swatches group",
  }, ["+"]);
  currentRow.append(preview, hexInput, saveBtn, renameBtn, addPickerBtn, removeBtn);
  topSection.appendChild(currentRow);
  root.appendChild(topSection);

  // ── swatches grid section (scrolls VERTICALLY ONLY) ──────────────────
  const gridHost = el("div", { class: "clp-grid-host" });
  root.appendChild(gridHost);

  root.style.width = "100%";
  host.replaceChildren(root);

  // ---- the editor context (the shared current color's write path) ----
  let hexToken: string | null = null;
  let hexTokenAt = 0;
  const editorContext: ColorEditorContext = {
    getColor: () => getCurrentColor(),
    onColorChange: (cb) => onCurrentColorChange(cb),
    setColor: (hex, coalesceKey) => {
      // typing bursts share a token for 600 ms (house gesture discipline)
      let token = coalesceKey;
      if (token == null) {
        const now = Date.now();
        if (hexToken == null || now - hexTokenAt > 600) {
          hexToken = `clp-hex-${now}-${Math.random().toString(36).slice(2, 8)}`;
        }
        hexTokenAt = now;
        token = hexToken;
      }
      const payload = token;
      runCoalescedGesture(payload, () => {
        runCommand("colors.set-current", { color: hex, coalesce: payload });
      });
    },
  };

  // ---- the swatch grid context (bound to THIS palette) ----
  const paletteOfPanel = (): ColorPalette | null => colors.paletteOfPanel(panelId);

  const gridContext: SwatchGridContext = {
    getState: () => {
      const palette = paletteOfPanel();
      return { swatches: palette ? palette.swatches.map(swatchViewOf) : [] };
    },
    // the palette AND the current color / active swatch drive re-renders —
    // the selection ring must follow every current-color change, not only
    // palette mutations
    onStateChange: (cb) => {
      const u1 = colors.onStateChange(cb);
      const u2 = onCurrentColorChange(cb);
      const u3 = onActiveSwatchChange(cb);
      return () => {
        u1();
        u2();
        u3();
      };
    },
    isCurrentColor: (color) => color === getCurrentColor(),
    isActiveSwatch: (id) => {
      const active = getActiveSwatch();
      const palette = paletteOfPanel();
      return active != null && palette != null && active.paletteId === palette.id && active.swatchId === id;
    },
    selectSwatch: (id) => {
      const palette = paletteOfPanel();
      const swatch = palette?.swatches.find((s) => s.id === id);
      if (!swatch) return;
      if (swatch.gradient != null && swatch.gradient.length >= 2) {
        // a GRADIENT swatch — apply the WHOLE saved fill: the mode (linear
        // or radial), the stops AND their LOCAL positions (the axis);
        // the active stop lands on the FIRST point (it becomes the current
        // color)
        const stops = swatch.gradient.map((s) => ({ position: s.position, color: s.color }));
        const fillType = swatch.fillType === "radial" ? "radial" : "linear";
        runCommand("colors.set-gradient", {
          stops,
          shading: fillType,
          axis: swatch.fillAxis ?? undefined,
        });
        const layerId = deps.doc.singleSelectedLayerId();
        if (layerId != null) {
          setActiveGradientStop({ layerId, index: 0 }, stops[0].color);
        } else {
          editorContext.setColor(stops[0].color);
        }
      } else {
        // a SOLID swatch — the plain current-color application
        runCommand("colors.set-current", { color: swatch.color });
      }
      // the identity ring follows THIS swatch (after the write — the
      // colors.set-current command clears the active swatch for non-swatch
      // color sources)
      if (palette != null) setActiveSwatch({ paletteId: palette.id, swatchId: swatch.id });
    },
    removeSwatch: (id) => {
      const palette = paletteOfPanel();
      if (palette) runCommand("colors.remove-swatch", { paletteId: palette.id, swatchId: id });
    },
    moveSwatch: (id, beforeId) => {
      const palette = paletteOfPanel();
      if (palette) runCommand("colors.move-swatch", { paletteId: palette.id, id, beforeId });
    },
    setSwatchIcon: (id, icon) => {
      const palette = paletteOfPanel();
      if (palette) runCommand("colors.set-swatch-icon", { paletteId: palette.id, swatchId: id, icon });
    },
  };

  // ---- the tool buttons (rename / remove / add — the group commands) ----
  renameBtn.addEventListener("click", () => {
    const palette = paletteOfPanel();
    if (!palette) return;
    const input = el("input", {
      type: "text",
      class: "clp-hex clp-rename",
      value: palette.name,
      "aria-label": "Swatches group name",
      maxlength: "120",
    }) as HTMLInputElement;
    // the tool button's place is taken by the input while editing
    renameBtn.replaceWith(input);
    input.focus();
    input.select();
    const commit = () => {
      const name = input.value.trim();
      input.replaceWith(renameBtn);
      if (name.length > 0 && name !== palette.name) {
        runCommand("colors.rename-picker", { paletteId: palette.id, name });
      }
    };
    input.addEventListener("blur", commit, { once: true });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") input.blur();
      if (e.key === "Escape") {
        input.value = palette.name;
        input.blur();
      }
      e.stopPropagation();
    });
  });

  removeBtn.addEventListener("click", () => {
    const palette = paletteOfPanel();
    if (palette) runCommand("colors.remove-picker", { paletteId: palette.id });
  });

  addPickerBtn.addEventListener("click", () => {
    runCommand("colors.add-picker", {});
  });

  // ---- save swatch: the TYPE follows the current fill automatically ----
  saveBtn.addEventListener("click", () => {
    const palette = paletteOfPanel();
    if (!palette) return;
    const layerId = deps.doc.singleSelectedLayerId();
    const fill = deps.doc.shapeGradientFillOfLayer(layerId);
    if (fill != null && fill.stops.length >= 2 && fill.shading !== "solid") {
      // a GRADIENT fill — save the stops + the points' LOCAL positions and
      // the mode (linear / radial); a future fill mode carries the same
      // fillType field
      runCommand("colors.add-swatch", {
        paletteId: palette.id,
        color: fill.stops[0].color,
        gradient: fill.stops.map((s) => ({ position: s.position, color: s.color })),
        fillType: fill.shading === "radial" ? "radial" : "linear",
        fillAxis: fill.axis,
      });
      return;
    }
    // a SOLID fill (or nothing selected) — the plain color swatch
    runCommand("colors.add-swatch", { paletteId: palette.id, color: getCurrentColor() });
  });

  hexInput.addEventListener("input", () => {
    const hex = normalizeHexColor(hexInput.value);
    if (hex != null) editorContext.setColor(hex);
  });
  hexInput.addEventListener("keydown", (e) => e.stopPropagation());

  // ---- rendering ----
  /** The preview paints the CURRENT ACTIVE FILL: the selection's gradient
   *  (stops as a CSS linear/radial gradient) when one is selected, the
   *  current solid color otherwise. */
  const renderPreview = (): void => {
    const layerId = deps.doc.singleSelectedLayerId();
    const fill = deps.doc.shapeGradientFillOfLayer(layerId);
    if (fill != null && fill.stops.length >= 2 && fill.shading !== "solid") {
      const stops = fill.stops
        .map((s) => `${s.color} ${(s.position * 100).toFixed(1)}%`)
        .join(", ");
      preview.style.background =
        fill.shading === "radial"
          ? `radial-gradient(circle farthest-side at 50% 50%, ${stops})`
          : `linear-gradient(135deg, ${stops})`;
      preview.title = `Current active fill — ${fill.shading} gradient · ${fill.stops.length} points`;
      return;
    }
    preview.style.background = getCurrentColor();
    preview.title = `Current active fill — ${getCurrentColor()}`;
  };

  const renderCurrent = (): void => {
    const hex = getCurrentColor();
    if (document.activeElement !== hexInput) hexInput.value = hex;
    renderPreview();
  };

  /** The tool buttons + save availability follow the palette binding. */
  const renderTools = (): void => {
    const has = paletteOfPanel() != null;
    renameBtn.style.display = has ? "" : "none";
    removeBtn.style.display = has ? "" : "none";
  };

  // mount the reusable grid once; its own subscriptions re-render
  disposers.push(
    mountSwatchGrid(gridContext, gridHost),
    colors.onStateChange(renderTools),
    onCurrentColorChange(renderCurrent),
    deps.doc.onBoardChange(renderCurrent),
    deps.doc.onLayersChange(renderCurrent),
    deps.doc.onBoardChange(renderPreview),
  );

  renderTools();
  renderCurrent();

  return () => {
    for (const d of disposers) d();
    disposers.length = 0;
    host.replaceChildren();
  };
}
