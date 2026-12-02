/**
 * Reusable UI (vanilla) — Swatch Grid (the picker tabs' content)
 * =================================================================
 * The RESPONSIVE COLORS PICKER GRID — one reusable component, INSTANCED
 * once per picker tab (each instance bound to its palette through the
 * SwatchGridContext). The component owns the grid structure:
 *
 *   - CSS-grid auto-fill swatch cells (responsive, any panel width);
 *   - the current-color SELECTION RING on the matching swatch;
 *   - the ICON MARKER rendered at a swatch's center (SWATCH_ICONS
 *     registry, contrast-aware glyph color);
 *   - HTML5 drag & drop REPOSITIONING with a drop indicator;
 *   - per-swatch remove (× on hover) + icon-marker chooser (popover with
 *     the icon set + "none");
 *   - click selects/applies the color.
 *
 * The app owns the data + semantics through the context (structure vs.
 * specialization — the house embedded-template split, inverted: here the
 * whole grid is reusable because swatch semantics are generic).
 *
 * Architecture position: shared/reusable-ui/vanilla/colors (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/color.css";
import { hexLuminance } from "@shared/domain-foundation";
import { SWATCH_ICONS, swatchIconSvg, type SwatchGridContext, type SwatchView } from "./context";
import { el } from "../docking/dom";

export function mountSwatchGrid(ctx: SwatchGridContext, host: HTMLElement): () => void {
  let destroyed = false;
  /** The open icon-chooser popover keyed by swatch id. */
  let openIconFor: string | null = null;

  const root = el("div", { class: "col-grid", role: "listbox", "aria-label": "Color swatches" });
  host.replaceChildren(root);

  /** One icon-chooser popover (recreated per open). */
  const openIconChooser = (swatch: SwatchView, anchor: HTMLElement): void => {
    closeIconChooser();
    openIconFor = swatch.id;
    const pop = el("div", { class: "col-icon-pop", role: "menu", "aria-label": "Swatch icon marker" });
    const none = el("button", { type: "button", class: "col-icon-opt", title: "No icon" }, ["∅"]);
    none.addEventListener("click", (e) => {
      e.stopPropagation();
      ctx.setSwatchIcon(swatch.id, null);
      closeIconChooser();
    });
    // the icon buttons
    const iconsRow = el("div", { class: "col-icon-row" });
    for (const icon of SWATCH_ICONS) {
      const btn = el("button", {
        type: "button",
        class: "col-icon-opt" + (swatch.icon === icon.id ? " col-icon-active" : ""),
        title: icon.label,
        "aria-label": icon.label,
      });
      btn.innerHTML = icon.svg;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        ctx.setSwatchIcon(swatch.id, icon.id);
        closeIconChooser();
      });
      iconsRow.appendChild(btn);
    }
    pop.append(none, iconsRow);
    root.appendChild(pop);
    // position near the anchor cell (clamped to the grid)
    const ar = anchor.getBoundingClientRect();
    const rr = root.getBoundingClientRect();
    pop.style.left = `${Math.max(2, Math.min(Math.max(2, rr.width - 160), ar.left - rr.left))}px`;
    pop.style.top = `${Math.max(2, ar.top - rr.top - 46)}px`;
  };

  const closeIconChooser = (): void => {
    openIconFor = null;
    root.querySelector(".col-icon-pop")?.remove();
  };

  const render = (): void => {
    if (destroyed) return;
    const { swatches } = ctx.getState();
    root.replaceChildren();
    closeIconChooser();

    if (swatches.length === 0) {
      root.appendChild(
        el("div", { class: "col-grid-empty" }, ["No swatches yet — set a color above and save it."]),
      );
      return;
    }

    for (const swatch of swatches) {
      // the selection ring: EXACT identity (the active swatch) wins over a
      // coincidental color match — the app supplies the identity hook
      const isActive = ctx.isActiveSwatch
        ? ctx.isActiveSwatch(swatch.id)
        : ctx.isCurrentColor(swatch.color);
      const isGradient = swatch.gradient != null && swatch.gradient.length >= 2;
      const cell = el("div", {
        class:
          "col-cell" +
          (isActive ? " col-cell-current" : "") +
          (isGradient ? " col-cell-grad" : ""),
        role: "option",
        "aria-selected": isActive ? "true" : "false",
        "aria-label": isGradient
          ? `${swatch.fillType === "radial" ? "Radial" : "Linear"} gradient swatch (${swatch.gradient!.length} stops)`
          : `Swatch ${swatch.color}`,
        title: isGradient
          ? `${swatch.fillType === "radial" ? "Radial" : "Linear"} gradient · ${swatch.gradient!.length} stops — ${swatch.gradient!.map((s) => s.color).join(" → ")}`
          : swatch.color,
        draggable: "true",
        "data-swatch": swatch.id,
      });
      applyCellColor(cell, swatch);

      // icon marker (centered, contrast-aware — gradient cells read the
      // middle stop's luminance)
      const iconSvg = swatch.icon != null ? swatchIconSvg(swatch.icon) : null;
      if (iconSvg) {
        const glyph = el("span", { class: "col-cell-icon", "aria-hidden": "true" });
        glyph.innerHTML = iconSvg;
        const lumColor = isGradient
          ? swatch.gradient![Math.floor(swatch.gradient!.length / 2)].color
          : swatch.color;
        glyph.style.color = hexLuminance(lumColor) > 0.55 ? "#101014" : "#ffffff";
        cell.appendChild(glyph);
      }

      // hover actions: remove (×) + icon marker (◈)
      const remove = el("button", {
        type: "button",
        class: "col-cell-x",
        title: "Remove swatch",
        "aria-label": `Remove swatch ${swatch.color}`,
      }, ["×"]);
      remove.addEventListener("click", (e) => {
        e.stopPropagation();
        ctx.removeSwatch(swatch.id);
      });
      const mark = el("button", {
        type: "button",
        class: "col-cell-mark",
        title: "Mark with an icon",
        "aria-label": `Mark swatch ${swatch.color} with an icon`,
      }, ["◈"]);
      mark.addEventListener("click", (e) => {
        e.stopPropagation();
        if (openIconFor === swatch.id) {
          closeIconChooser();
        } else {
          openIconChooser(swatch, cell);
        }
      });
      cell.append(remove, mark);

      cell.addEventListener("click", () => ctx.selectSwatch(swatch.id));
      root.appendChild(cell);
    }
  };

  /** Paint a cell: solid swatches take their color; GRADIENT swatches paint
   *  their stops as a CSS gradient — LINEAR at 135° (the direction reads at
   *  a glance in a square cell), RADIAL from the swatch's captured LOCAL
   *  geometry (the center/end points mapped into the cell) or the cell's
   *  center when no geometry rode along (color-then-position stop syntax). */
  const applyCellColor = (cell: HTMLElement, swatch: SwatchView): void => {
    if (swatch.gradient != null && swatch.gradient.length >= 2) {
      const stops = swatch.gradient
        .map((s) => `${s.color} ${(s.position * 100).toFixed(1)}%`)
        .join(", ");
      if (swatch.fillType === "radial") {
        const ax = swatch.fillAxis;
        const cx = ax?.center != null ? `${(ax.center.x * 100).toFixed(1)}% ${(ax.center.y * 100).toFixed(1)}%` : "50% 50%";
        cell.style.background = `radial-gradient(circle farthest-side at ${cx}, ${stops})`;
      } else {
        cell.style.background = `linear-gradient(135deg, ${stops})`;
      }
    } else {
      cell.style.background = swatch.color;
    }
  };

  // ---- HTML5 drag & drop repositioning ----
  let dragId: string | null = null;

  const onDragStart = (e: DragEvent): void => {
    const cell = e.target instanceof Element ? e.target.closest("[data-swatch]") : null;
    if (!cell) return;
    dragId = cell.getAttribute("data-swatch");
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      try {
        e.dataTransfer.setData("text/plain", dragId ?? "");
      } catch {
        /* some engines restrict; the local dragId carries the payload */
      }
    }
  };

  const onDragOver = (e: DragEvent): void => {
    if (dragId == null) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    const over = e.target instanceof Element ? e.target.closest("[data-swatch]") : null;
    root.querySelectorAll(".col-cell-drop").forEach((n) => n.classList.remove("col-cell-drop"));
    if (over && over.getAttribute("data-swatch") !== dragId) over.classList.add("col-cell-drop");
  };

  const onDrop = (e: DragEvent): void => {
    e.preventDefault();
    const over = e.target instanceof Element ? e.target.closest("[data-swatch]") : null;
    root.querySelectorAll(".col-cell-drop").forEach((n) => n.classList.remove("col-cell-drop"));
    if (dragId == null) return;
    const beforeId = over ? over.getAttribute("data-swatch") : null;
    if (beforeId === dragId) {
      dragId = null;
      return;
    }
    ctx.moveSwatch(dragId, beforeId);
    dragId = null;
  };

  const onDragEnd = (): void => {
    dragId = null;
    root.querySelectorAll(".col-cell-drop").forEach((n) => n.classList.remove("col-cell-drop"));
  };

  const onDocClick = (e: MouseEvent): void => {
    if (e.target instanceof Element && e.target.closest(".col-icon-pop")) return;
    if (e.target instanceof Element && e.target.closest(".col-cell-mark")) return;
    closeIconChooser();
  };

  root.addEventListener("dragstart", onDragStart);
  root.addEventListener("dragover", onDragOver);
  root.addEventListener("drop", onDrop);
  root.addEventListener("dragend", onDragEnd);
  document.addEventListener("click", onDocClick);

  const unsubscribe = ctx.onStateChange(render);
  render();

  return () => {
    destroyed = true;
    unsubscribe();
    root.removeEventListener("dragstart", onDragStart);
    root.removeEventListener("dragover", onDragOver);
    root.removeEventListener("drop", onDrop);
    root.removeEventListener("dragend", onDragEnd);
    document.removeEventListener("click", onDocClick);
    host.replaceChildren();
  };
}
