/**
 * Reusable UI (vanilla) — Scene Tree (3D outliner)
 * ==================================================
 *
 * The outliner companion of the 3D viewport: renders the world-3d scene as
 * the UNORDERED scene tree — deterministic display order derived from the
 * relation's sort keys (name, then id), NEVER from storage order, because
 * sibling order carries no meaning in a scene graph (the layers editor's
 * ordered stack is the deliberate contrast).
 *
 *   - rows: disclosure twisty (any kind may nest), kind glyph, name,
 *     visibility eye;
 *   - click selects (active), Ctrl/Cmd+click toggles, Shift+click ranges
 *     over the visible rows; the viewport mirrors the same selection;
 *   - double-click renames inline (committed through the app's command);
 *   - the twisty collapses/expands (a TRANSIENT view-state flip — never an
 *     undo step, Blender-parity outliner behavior);
 *   - FILTERING (the header funnel): a name substring, an object TYPE and
 *     a TAG; matches + their ancestor chains stay visible and the
 *     expansion gates are bypassed while filtering (matches reveal under
 *     collapsed parents, like Blender's outliner filter). The count shows
 *     "visible/total" and a ✕ clears every filter at once;
 *   - the eye toggles visibility (also a command);
 *   - DRAG-TO-PARENT: rows are HTML5-draggable — dropping onto another row
 *     parents the dragged object UNDER it (scene3d.reparent), dropping onto
 *     the header / the empty list area clears the parent (scene root). The
 *     dragged row + its whole subtree are rejected as targets (cycle guard),
 *     and the drop target highlights while hovered;
 *   - TAGGING (the reusable-foundation tagging utility, when the context
 *     exposes it): per-row tag chips, a per-row tag popover (toggle the
 *     existing tags / create a new one), and a header tag manager (rename /
 *     recolor / remove) — every intent routes through scene3d.tag.* commands;
 *   - the list scrolls with the shell's auto-hide OVERLAY scrollbar system
 *     (plain overflow: auto — the shell discovers it; no native scrollbar).
 *
 * The component never touches the domain engine — everything flows through
 * the {@link SceneTreeContext} contract.
 *
 * Architecture position: shared/reusable-ui/vanilla/world-3d (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14.3, §18.
 */

import "../styles/viewport-3d.css";
import { orderedSceneChildrenOf, byNameThenId, sceneDescendantsOf } from "@shared/domain-foundation";
import type { SceneObject, SceneObjectKind, TagDefinition } from "@shared/domain-foundation";
import type { SceneTreeContext, SceneTreeRow } from "./context";
import { el, svgEl } from "../docking/dom";

/** Kind glyphs (14×14 inline SVG, stroke = currentColor). */
function kindGlyph(kind: SceneObjectKind): SVGElement {
  const svg = svgEl("svg", {
    class: "st3d-kind",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.8",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  switch (kind) {
    case "empty":
      svg.appendChild(svgEl("path", { d: "M5 19L19 5M12 12l0 0" }));
      svg.appendChild(svgEl("path", { d: "M19 19L5 5" }));
      svg.appendChild(svgEl("circle", { cx: "12", cy: "12", r: "1.4" }));
      break;
    case "cube":
      svg.appendChild(svgEl("path", { d: "M12 3l8 4.5v9L12 21l-8-4.5v-9z" }));
      svg.appendChild(svgEl("path", { d: "M12 12l8-4.5M12 12L4 7.5M12 12v9" }));
      break;
    case "sphere":
      svg.appendChild(svgEl("circle", { cx: "12", cy: "12", r: "8.5" }));
      svg.appendChild(svgEl("path", { d: "M3.5 12h17M12 3.5c4 4.5 4 12.5 0 17M12 3.5c-4 4.5-4 12.5 0 17" }));
      break;
    case "cylinder":
      svg.appendChild(svgEl("ellipse", { cx: "12", cy: "6", rx: "7", ry: "3" }));
      svg.appendChild(svgEl("path", { d: "M5 6v12M19 6v12" }));
      svg.appendChild(svgEl("path", { d: "M5 18a7 3 0 0 0 14 0" }));
      break;
    case "cone":
      svg.appendChild(svgEl("path", { d: "M12 3l7 15H5z" }));
      svg.appendChild(svgEl("ellipse", { cx: "12", cy: "18", rx: "7", ry: "2.6" }));
      break;
    case "torus":
      svg.appendChild(svgEl("circle", { cx: "12", cy: "12", r: "8" }));
      svg.appendChild(svgEl("circle", { cx: "12", cy: "12", r: "3.4" }));
      break;
    case "plane":
      svg.appendChild(svgEl("path", { d: "M3 16l9-6 9 6-9 5z" }));
      break;
  }
  return svg;
}

/** Eye glyph (visibility toggle). */
function eyeGlyph(hidden: boolean): SVGElement {
  const svg = svgEl("svg", {
    viewBox: "0 0 24 24",
    width: "13",
    height: "13",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.8",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  if (hidden) {
    svg.appendChild(svgEl("path", { d: "M3 3l18 18" }));
    svg.appendChild(svgEl("path", { d: "M10.6 5.2A9.8 9.8 0 0 1 12 5c5 0 9 4.5 10 7-.4 1-1.2 2.3-2.4 3.4M6.5 6.7C4.2 8.2 2.6 10.4 2 12c1 2.5 5 7 10 7 1.5 0 2.9-.4 4.1-1" }));
    svg.appendChild(svgEl("path", { d: "M9.9 9.9a3 3 0 0 0 4.2 4.2" }));
  } else {
    svg.appendChild(svgEl("path", { d: "M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z" }));
    svg.appendChild(svgEl("circle", { cx: "12", cy: "12", r: "3" }));
  }
  return svg;
}

/** Tag glyph (a small label icon). */
function tagGlyph(): SVGElement {
  const svg = svgEl("svg", {
    viewBox: "0 0 24 24",
    width: "12",
    height: "12",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.8",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  svg.appendChild(svgEl("path", { d: "M4 4h7l9 9-7 7-9-9z" }));
  svg.appendChild(svgEl("circle", { cx: "8.5", cy: "8.5", r: "1.3" }));
  return svg;
}

/** Funnel glyph (the filter toggle). */
function funnelGlyph(): SVGElement {
  const svg = svgEl("svg", {
    viewBox: "0 0 24 24",
    width: "12",
    height: "12",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.8",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  svg.appendChild(svgEl("path", { d: "M4 5h16l-6 7v6l-4 2v-8z" }));
  return svg;
}

/** Human labels for the object kinds (the type filter's options). */
const KIND_LABELS: Record<SceneObjectKind, string> = {
  empty: "Empty",
  camera: "Camera",
  cube: "Cube",
  sphere: "Sphere",
  cylinder: "Cylinder",
  cone: "Cone",
  torus: "Torus",
  plane: "Plane",
};

/**
 * Mount the scene-tree outliner into `host` (a dock panel body). Returns a
 * dispose function removing listeners and DOM.
 */
export function mountSceneTree(ctx: SceneTreeContext, host: HTMLElement): () => void {
  let destroyed = false;
  /** id of the row being renamed inline (null = none). */
  let renamingId: string | null = null;
  /** anchor of the last plain click (for Shift ranges). */
  let anchorIndex = -1;
  /** the per-row tag popover is open for this object id (null = none). */
  let tagPopoverFor: string | null = null;
  /** the header tag manager popover is open. */
  let tagManagerOpen = false;
  /** the id being dragged (HTML5 drag) — its subtree rejects drops. */
  let dragId: string | null = null;
  let dragSubtree = new Set<string>();
  // ---- FILTERS (type · name · tag) ----
  /** name substring query ("" = off). */
  let filterName = "";
  /** kind filter ("" = off). */
  let filterKind: SceneObjectKind | "" = "";
  /** tag-id filter ("" = off). */
  let filterTag = "";
  /** the filter bar is expanded (the funnel toggle in the header). */
  let filterBarOpen = false;
  const hasTags = ctx.getTags != null && ctx.onTagsChange != null;

  const anyFilter = (): boolean => filterName !== "" || filterKind !== "" || filterTag !== "";

  const root = el("div", { class: "st3d-root" });
  const head = el("div", { class: "st3d-head" }, ["Scene"]);
  const count = el("span", { class: "st3d-count" }, ["0"]);
  head.appendChild(count);
  // the FILTER toggle (funnel) — highlights while any filter is active
  const filterBtn = el("button", {
    type: "button",
    class: "st3d-hbtn",
    title: "Filter objects (type · name · tag)",
    "aria-label": "Filter objects",
    "aria-expanded": "false",
  });
  filterBtn.appendChild(funnelGlyph());
  filterBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    filterBarOpen = !filterBarOpen;
    render();
  });
  head.appendChild(filterBtn);
  let tagManagerBtn: HTMLButtonElement | null = null;
  if (hasTags) {
    tagManagerBtn = el("button", {
      type: "button",
      class: "st3d-hbtn",
      title: "Manage tags (rename / recolor / remove)",
      "aria-label": "Manage tags",
    }) as HTMLButtonElement;
    tagManagerBtn.appendChild(tagGlyph());
    tagManagerBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      tagPopoverFor = null;
      tagManagerOpen = !tagManagerOpen;
      render();
    });
    head.appendChild(tagManagerBtn);
  }
  const list = el("div", {
    class: "st3d-list",
    role: "tree",
    "aria-label": "Scene objects",
    tabindex: "0",
  });
  root.appendChild(head);

  // ── the FILTER BAR (type · name · tag) — toggled by the header funnel ──
  const filterBar = el("div", { class: "st3d-filters", role: "search", "aria-label": "Filter scene objects" });
  const nameInput = el("input", {
    class: "st3d-filter-input",
    type: "text",
    placeholder: "name…",
    "aria-label": "Filter by name",
    maxlength: "48",
  }) as HTMLInputElement;
  nameInput.addEventListener("input", () => {
    filterName = nameInput.value;
    render();
  });
  nameInput.addEventListener("keydown", (ev) => {
    ev.stopPropagation();
    if (ev.key === "Escape") {
      nameInput.value = "";
      filterName = "";
      render();
    }
  });
  const kindSelect = el("select", {
    class: "st3d-filter-select",
    "aria-label": "Filter by type",
  }) as HTMLSelectElement;
  kindSelect.addEventListener("change", () => {
    filterKind = kindSelect.value === "" ? "" : (kindSelect.value as SceneObjectKind);
    render();
  });
  const tagSelect = el("select", {
    class: "st3d-filter-select",
    "aria-label": "Filter by tag",
  }) as HTMLSelectElement;
  tagSelect.addEventListener("change", () => {
    filterTag = tagSelect.value;
    render();
  });
  const clearBtn = el("button", {
    type: "button",
    class: "st3d-filter-clear",
    title: "Clear every filter",
    "aria-label": "Clear filters",
  }, ["✕"]);
  clearBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    nameInput.value = "";
    filterName = "";
    filterKind = "";
    filterTag = "";
    render();
  });
  filterBar.append(nameInput, kindSelect, tagSelect, clearBtn);
  root.appendChild(filterBar);
  root.appendChild(list);
  host.replaceChildren(root);

  /** Rebuild the filter selects' options for the current tag space (the
   *  kind options are static; the tag options follow the vocabulary). */
  const refreshFilterOptions = (tags: readonly TagDefinition[]): void => {
    const kindWanted = filterKind === "" ? "" : filterKind;
    kindSelect.replaceChildren(
      el("option", { value: "" }, ["Type: all"]),
      ...(Object.keys(KIND_LABELS) as SceneObjectKind[]).map((kind) =>
        el("option", { value: kind }, [`Type: ${KIND_LABELS[kind]}`]),
      ),
    );
    kindSelect.value = kindWanted;
    tagSelect.replaceChildren(
      el("option", { value: "" }, ["Tag: all"]),
      ...tags.map((tag) => el("option", { value: tag.id }, [`Tag: ${tag.name}`])),
    );
    if (filterTag !== "" && !tags.some((t) => t.id === filterTag)) filterTag = "";
    tagSelect.value = filterTag;
  };

  /** Does one object pass the active filters? */
  const rowPasses = (object: SceneObject, byEntity: Record<string, string[]>): boolean => {
    if (filterKind !== "" && object.kind !== filterKind) return false;
    if (filterName !== "" && !object.name.toLowerCase().includes(filterName.toLowerCase())) return false;
    if (filterTag !== "" && !(byEntity[object.id] ?? []).includes(filterTag)) return false;
    return true;
  };

  /** Visible rows (depth-first, display-ordered). While a filter is active
   *  the expansion gates are BYPASSED (matches show even under collapsed
   *  parents, like Blender's outliner filter) and only the passing rows +
   *  their ancestor chains are visible. `parentHidden` marks rows under an
   *  invisible ancestor (dimmed). */
  const computeRows = (objects: readonly SceneObject[]): Array<SceneTreeRow & { parentHidden: boolean }> => {
    const rows: Array<SceneTreeRow & { parentHidden: boolean }> = [];
    const filtering = anyFilter();
    let visibleIds: Set<string> | null = null;
    if (filtering) {
      const byEntity = hasTags ? ctx.getTags!().byEntity : {};
      const parentOf = new Map<string, string | null>();
      for (const o of objects) parentOf.set(o.id, o.parentId);
      visibleIds = new Set<string>();
      for (const object of objects) {
        if (!rowPasses(object, byEntity)) continue;
        visibleIds.add(object.id);
        let cur = parentOf.get(object.id) ?? null;
        while (cur != null && !visibleIds.has(cur)) {
          visibleIds.add(cur);
          cur = parentOf.get(cur) ?? null;
        }
      }
    }
    const walk = (parentId: string | null, depth: number, parentHidden: boolean): void => {
      for (const object of orderedSceneChildrenOf(objects, parentId, byNameThenId)) {
        if (visibleIds != null && !visibleIds.has(object.id)) continue;
        const children = orderedSceneChildrenOf(objects, object.id, byNameThenId);
        rows.push({
          object,
          depth,
          hasChildren: children.length > 0,
          parentHidden,
        });
        // filtered mode ignores the expanded gates (the filter decides);
        // unfiltered mode honors them
        if ((filtering || (object.expanded && children.length > 0)) && children.length > 0) {
          walk(object.id, depth + 1, parentHidden || !object.visible);
        }
      }
    };
    walk(null, 0, false);
    return rows;
  };

  // ── popovers (built during render, closed by outside pointerdown) ──────

  const buildTagPopover = (objectId: string): HTMLElement => {
    const space = ctx.getTags!();
    const objectTags = new Set(space.byEntity[objectId] ?? []);
    const pop = el("div", { class: "st3d-popover", role: "menu", "aria-label": "Object tags" });
    pop.appendChild(el("div", { class: "st3d-popover-title" }, ["Tags"]));
    if (space.tags.length === 0) {
      pop.appendChild(el("div", { class: "st3d-popover-empty" }, ["No tags yet — create one below."]));
    }
    for (const tag of space.tags) {
      const item = el("button", {
        type: "button",
        class: "st3d-popover-item",
        role: "menuitemcheckbox",
        "aria-checked": objectTags.has(tag.id) ? "true" : "false",
        "data-on": objectTags.has(tag.id) ? "true" : "false",
      });
      const chip = el("span", { class: "st3d-chip" });
      if (tag.color) chip.style.background = tag.color;
      chip.textContent = tag.name;
      item.appendChild(chip);
      item.appendChild(el("span", { class: "st3d-check" }, [objectTags.has(tag.id) ? "✓" : ""]));
      item.addEventListener("click", (ev) => {
        ev.stopPropagation();
        ctx.runCommand("scene3d.tag.toggle", { objectId, tagId: tag.id });
      });
      pop.appendChild(item);
    }
    const form = el("div", { class: "st3d-popover-form" });
    const input = el("input", {
      class: "st3d-popover-input",
      type: "text",
      placeholder: "new tag…",
      "aria-label": "New tag name",
      maxlength: "48",
    }) as HTMLInputElement;
    const add = el("button", { type: "button", class: "st3d-popover-add" }, ["+"]);
    add.title = "Create the tag and add it to this object";
    const commit = (): void => {
      const name = input.value.trim();
      if (name.length === 0) return;
      ctx.runCommand("scene3d.tag.add", { name, objectId });
      input.value = "";
    };
    add.addEventListener("click", (ev) => {
      ev.stopPropagation();
      commit();
    });
    input.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") commit();
      else if (ev.key === "Escape") {
        tagPopoverFor = null;
        render();
      }
    });
    input.addEventListener("click", (ev) => ev.stopPropagation());
    form.append(input, add);
    pop.appendChild(form);
    return pop;
  };

  const buildTagManager = (): HTMLElement => {
    const space = ctx.getTags!();
    const pop = el("div", { class: "st3d-popover st3d-popover-manager", role: "menu", "aria-label": "Manage tags" });
    pop.appendChild(el("div", { class: "st3d-popover-title" }, ["Tag manager"]));
    if (space.tags.length === 0) {
      pop.appendChild(el("div", { class: "st3d-popover-empty" }, ["No tags yet — add one from a row's tag button."]));
    }
    for (const tag of space.tags) {
      const rowEl = el("div", { class: "st3d-manager-row" });
      const colorInput = el("input", {
        class: "st3d-manager-color",
        type: "color",
        "aria-label": `Color of tag ${tag.name}`,
      }) as HTMLInputElement;
      colorInput.value = tag.color ?? "#ff8a3c";
      colorInput.addEventListener("input", () => {
        ctx.runCommand("scene3d.tag.set-color", { tagId: tag.id, color: colorInput.value });
      });
      colorInput.addEventListener("click", (ev) => ev.stopPropagation());
      const nameInput = el("input", {
        class: "st3d-manager-name",
        type: "text",
        value: tag.name,
        "aria-label": `Rename tag ${tag.name}`,
        maxlength: "48",
      }) as HTMLInputElement;
      nameInput.addEventListener("change", () => {
        const name = nameInput.value.trim();
        if (name.length > 0 && name !== tag.name) {
          ctx.runCommand("scene3d.tag.rename", { tagId: tag.id, name });
        } else {
          nameInput.value = tag.name;
        }
      });
      nameInput.addEventListener("keydown", (ev) => {
        ev.stopPropagation();
        if (ev.key === "Enter") nameInput.blur();
      });
      nameInput.addEventListener("click", (ev) => ev.stopPropagation());
      const remove = el("button", {
        type: "button",
        class: "st3d-manager-remove",
        title: `Remove tag ${tag.name} (from every object)`,
        "aria-label": `Remove tag ${tag.name}`,
      }, ["✕"]);
      remove.addEventListener("click", (ev) => {
        ev.stopPropagation();
        ctx.runCommand("scene3d.tag.remove", { tagId: tag.id });
      });
      rowEl.append(colorInput, nameInput, remove);
      pop.appendChild(rowEl);
    }
    return pop;
  };

  // outside interactions close the popovers
  const onDocPointerDown = (ev: PointerEvent): void => {
    if (!tagPopoverFor && !tagManagerOpen) return;
    const target = ev.target as Node | null;
    if (target != null && root.contains(target)) return;
    tagPopoverFor = null;
    tagManagerOpen = false;
    render();
  };
  const onDocKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key !== "Escape") return;
    if (tagPopoverFor != null || tagManagerOpen) {
      tagPopoverFor = null;
      tagManagerOpen = false;
      render();
    }
  };
  document.addEventListener("pointerdown", onDocPointerDown, true);
  document.addEventListener("keydown", onDocKeyDown, true);

  // ── rendering ─────────────────────────────────────────────────────────

  const render = (): void => {
    if (destroyed) return;
    const world = ctx.getWorld();
    const rows = computeRows(world.objects);
    const filtering = anyFilter();
    count.textContent = filtering ? `${rows.length}/${world.objects.length}` : String(world.objects.length);

    // the filter bar + the funnel toggle reflect the current filter state
    filterBar.style.display = filterBarOpen ? "flex" : "none";
    filterBtn.setAttribute("aria-expanded", filterBarOpen ? "true" : "false");
    filterBtn.classList.toggle("active", filtering);
    clearBtn.style.display = filtering ? "" : "none";
    if (hasTags) refreshFilterOptions(ctx.getTags!().tags);
    else refreshFilterOptions([]);

    const selected = new Set(world.selectedIds);
    const tagSpace = hasTags ? ctx.getTags!() : null;

    const scrollTop = list.scrollTop;
    list.replaceChildren();

    if (rows.length === 0) {
      list.appendChild(
        el(
          "div",
          { class: "st3d-empty" },
          [filtering ? "No objects match the filters." : "No scene objects — add one from the context menu or the command palette."],
        ),
      );
    }

    rows.forEach((row, index) => {
      const isSel = selected.has(row.object.id);
      const isActive = isSel && row.object.id === world.activeId;
      const rowEl = el("div", {
        class: "st3d-row",
        role: "treeitem",
        "aria-selected": isSel ? "true" : "false",
        "data-id": row.object.id,
        "data-sel": isSel ? "true" : "false",
        "data-active": isActive ? "true" : "false",
        "data-hidden": !row.object.visible ? "true" : "false",
        "data-hidden-parent": row.parentHidden ? "true" : "false",
        draggable: "true",
      });
      rowEl.style.paddingLeft = `${6 + row.depth * 14}px`;

      // ---- drag-to-parent (HTML5) ----
      rowEl.addEventListener("dragstart", (ev) => {
        if (renamingId === row.object.id) return;
        dragId = row.object.id;
        dragSubtree = new Set([row.object.id]);
        for (const d of sceneDescendantsOf(world.objects, row.object.id)) {
          dragSubtree.add(d.id);
        }
        if (ev.dataTransfer) {
          ev.dataTransfer.setData("text/scene-object", row.object.id);
          ev.dataTransfer.effectAllowed = "move";
        }
        rowEl.classList.add("st3d-dragging");
      });
      rowEl.addEventListener("dragend", () => {
        dragId = null;
        dragSubtree = new Set();
        list.querySelectorAll(".st3d-dragging").forEach((n) => n.classList.remove("st3d-dragging"));
        list.querySelectorAll(".st3d-drop-into").forEach((n) => n.classList.remove("st3d-drop-into"));
      });
      rowEl.addEventListener("dragover", (ev) => {
        if (dragId == null || dragSubtree.has(row.object.id)) return;
        ev.preventDefault();
        ev.stopPropagation();
        rowEl.classList.add("st3d-drop-into");
      });
      rowEl.addEventListener("dragleave", () => rowEl.classList.remove("st3d-drop-into"));
      rowEl.addEventListener("drop", (ev) => {
        const id = ev.dataTransfer ? ev.dataTransfer.getData("text/scene-object") : "";
        rowEl.classList.remove("st3d-drop-into");
        if (id.length === 0 || dragSubtree.has(row.object.id)) return;
        ev.preventDefault();
        ev.stopPropagation();
        // parent the dragged object UNDER this row (unordered relation)
        ctx.runCommand("scene3d.reparent", { objectId: id, parentId: row.object.id });
      });

      // twisty / spacer (in filter mode the expansion gates are bypassed —
      // the twisty would misleadingly appear to do nothing, so it dims)
      if (row.hasChildren) {
        const twisty = el("button", {
          type: "button",
          class: "st3d-twisty",
          "data-open": row.object.expanded ? "true" : "false",
          "data-filter-locked": filtering ? "true" : "false",
          "aria-label": row.object.expanded ? `Collapse ${row.object.name}` : `Expand ${row.object.name}`,
          "aria-expanded": row.object.expanded ? "true" : "false",
          title: filtering ? "Expansion is locked while a filter is active" : "",
        }, ["▶"]);
        if (!filtering) {
          twisty.addEventListener("click", (ev) => {
            ev.stopPropagation();
            ctx.runCommand("scene3d.set-expanded", {
              id: row.object.id,
              expanded: !row.object.expanded,
            });
          });
        }
        rowEl.appendChild(twisty);
      } else {
        rowEl.appendChild(el("span", { class: "st3d-twisty-spacer" }));
      }

      rowEl.appendChild(kindGlyph(row.object.kind));

      if (renamingId === row.object.id) {
        const input = el("input", {
          class: "st3d-rename",
          type: "text",
          value: row.object.name,
          "aria-label": `Rename ${row.object.name}`,
        }) as HTMLInputElement;
        rowEl.appendChild(input);
        const commit = (): void => {
          const name = input.value.trim();
          renamingId = null;
          if (name.length > 0 && name !== row.object.name) {
            ctx.runCommand("scene3d.rename", { id: row.object.id, name });
          } else {
            render();
          }
        };
        input.addEventListener("keydown", (ev) => {
          ev.stopPropagation();
          if (ev.key === "Enter") commit();
          else if (ev.key === "Escape") {
            renamingId = null;
            render();
          }
        });
        input.addEventListener("blur", commit);
        // focus + select after insertion
        requestAnimationFrame(() => {
          input.focus();
          input.select();
        });
        rowEl.appendChild(el("span", { class: "st3d-twisty-spacer" }));
      } else {
        const nameEl = el("span", { class: "st3d-name" }, [row.object.name]);
        nameEl.title = `${row.object.name} (${row.object.kind}) — drag onto another row to parent`;
        rowEl.appendChild(nameEl);
      }

      // ---- tag chips ----
      if (tagSpace != null) {
        const chips = el("span", { class: "st3d-chips" });
        for (const tagId of tagSpace.byEntity[row.object.id] ?? []) {
          const tag = tagSpace.tags.find((t) => t.id === tagId);
          if (!tag) continue;
          const chip = el("span", { class: "st3d-chip", title: `Tag: ${tag.name}` }, [tag.name]);
          if (tag.color) chip.style.background = tag.color;
          chips.appendChild(chip);
        }
        if (chips.childElementCount > 0) rowEl.appendChild(chips);

        const tagBtn = el("button", {
          type: "button",
          class: "st3d-tagbtn",
          "aria-label": `Tags of ${row.object.name}`,
          title: "Tags",
        });
        tagBtn.appendChild(tagGlyph());
        tagBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          tagManagerOpen = false;
          tagPopoverFor = tagPopoverFor === row.object.id ? null : row.object.id;
          render();
        });
        rowEl.appendChild(tagBtn);

        if (tagPopoverFor === row.object.id) {
          rowEl.classList.add("st3d-popover-host");
          const pop = buildTagPopover(row.object.id);
          rowEl.appendChild(pop);
        }
      }

      // visibility eye
      const eye = el("button", {
        type: "button",
        class: "st3d-eye",
        "data-hidden": !row.object.visible ? "true" : "false",
        "aria-label": row.object.visible ? `Hide ${row.object.name}` : `Show ${row.object.name}`,
        title: row.object.visible ? "Hide" : "Show",
      });
      eye.appendChild(eyeGlyph(!row.object.visible));
      eye.addEventListener("click", (ev) => {
        ev.stopPropagation();
        ctx.runCommand("scene3d.toggle-visibility", { id: row.object.id });
      });
      rowEl.appendChild(eye);

      // selection
      rowEl.addEventListener("click", (ev) => {
        const id = row.object.id;
        const current = new Set(world.selectedIds);
        if (ev.ctrlKey || ev.metaKey) {
          if (current.has(id)) current.delete(id);
          else current.add(id);
          ctx.selectObjects([...current], current.has(id) ? id : world.activeId);
          anchorIndex = index;
          return;
        }
        if (ev.shiftKey && anchorIndex >= 0) {
          const [from, to] = anchorIndex < index ? [anchorIndex, index] : [index, anchorIndex];
          ctx.selectObjects(
            rows.slice(from, to + 1).map((r) => r.object.id),
            rows[index].object.id,
          );
          return;
        }
        ctx.selectObjects([id], id);
        anchorIndex = index;
      });

      rowEl.addEventListener("dblclick", (ev) => {
        ev.stopPropagation();
        renamingId = row.object.id;
        render();
      });

      list.appendChild(rowEl);
    });

    // the header tag manager popover
    if (hasTags && tagManagerOpen && tagManagerBtn != null) {
      const wrap = el("div", { class: "st3d-manager-anchor" });
      wrap.appendChild(buildTagManager());
      head.appendChild(wrap);
    }

    list.scrollTop = scrollTop;
    // keep the active row revealed
    const activeEl = list.querySelector('.st3d-row[data-active="true"]') as HTMLElement | null;
    if (activeEl) {
      const above = activeEl.offsetTop < list.scrollTop;
      const below = activeEl.offsetTop + activeEl.offsetHeight > list.scrollTop + list.clientHeight;
      if (above || below) list.scrollTop = activeEl.offsetTop - 20;
    }
  };

  // ---- unparent drop targets: the header + the empty list area ----
  const unparentDrop = (ev: DragEvent): void => {
    const id = ev.dataTransfer ? ev.dataTransfer.getData("text/scene-object") : "";
    if (id.length === 0 || dragId === id) return;
    ev.preventDefault();
    ev.stopPropagation();
    // dropping on the root surface clears the parent (scene root)
    ctx.runCommand("scene3d.reparent", { objectId: id, parentId: null });
  };
  const unparentOver = (ev: DragEvent): void => {
    if (dragId == null) return;
    ev.preventDefault();
    ev.stopPropagation();
  };
  head.addEventListener("dragover", unparentOver);
  head.addEventListener("drop", unparentDrop);
  list.addEventListener("dragover", (ev) => {
    // only the EMPTY area of the list unparents (rows stopPropagation)
    if (dragId == null) return;
    if ((ev.target as HTMLElement).closest(".st3d-row")) return;
    ev.preventDefault();
    ev.stopPropagation();
  });
  list.addEventListener("drop", (ev) => {
    if ((ev.target as HTMLElement).closest(".st3d-row")) return;
    unparentDrop(ev);
  });

  // keyboard navigation over the visible rows (Up/Down move the selection)
  list.addEventListener("keydown", (ev) => {
    const world = ctx.getWorld();
    const rows = computeRows(world.objects);
    if (rows.length === 0) return;
    const currentIndex = world.activeId != null ? rows.findIndex((r) => r.object.id === world.activeId) : -1;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      ev.stopPropagation();
      const delta = ev.key === "ArrowDown" ? 1 : -1;
      const next = Math.min(rows.length - 1, Math.max(0, (currentIndex < 0 ? 0 : currentIndex) + delta));
      const id = rows[next].object.id;
      ctx.selectObjects([id], id);
      anchorIndex = next;
    } else if (ev.key === "Escape") {
      ev.stopPropagation();
      ctx.selectObjects([], null);
    }
  });

  const unsubscribe = ctx.onWorldChange(render);
  const unsubscribeTags = hasTags ? ctx.onTagsChange?.(render) ?? null : null;
  render();

  return () => {
    if (destroyed) return;
    destroyed = true;
    unsubscribe();
    unsubscribeTags?.();
    document.removeEventListener("pointerdown", onDocPointerDown, true);
    document.removeEventListener("keydown", onDocKeyDown, true);
    host.replaceChildren();
  };
}
