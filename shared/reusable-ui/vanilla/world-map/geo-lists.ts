/**
 * Reusable UI (vanilla) — Cascading Geo Lists (continent → country → province)
 * ==============================================================================
 * The list-side companion of the world-map orb: THREE side-by-side
 * scrollable columns (Continent / Country / Province) sharing the SAME
 * selection state through the {@link GeoListsContext} contract (the app
 * decides which components to mount — orb and lists stay in sync through
 * the app's state, never by talking to each other).
 *
 *   - column 1 always lists the continents; column 2 appears once a
 *     continent is selected (else a "Select a continent first" hint), and
 *     column 3 likewise once a country is selected;
 *   - clicking an entry drills: `select({ continentId })` /
 *     `select({ countryId, provinceId: null })` / `select({ provinceId })`
 *     (explicit nulls clear the deeper levels, per the GeoSelectionStep
 *     semantics);
 *   - a "×" chip in each column header clears that level (and deeper);
 *   - the selected entry gets the accent highlight + a check marker; the
 *     lists re-render from `ctx.onSelectionChange` while preserving each
 *     column's scroll position;
 *   - entries are real `<button>`s with `aria-pressed` (keyboard-first);
 *     list clicks are EVENT-DELEGATED per column;
 *   - the columns wrap to a stacked layout when the host is narrow (flex
 *     wrap — pure CSS, no media queries).
 *
 * Architecture position: shared/reusable-ui/vanilla/world-map (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14.3; docs/04 §12.
 */

import "../styles/world-map.css";
import type { GeoListsContext, GeoRegionView } from "./context";
import { el } from "../docking/dom";

/** The three drill levels, in cascade order. */
type GeoLevel = "continent" | "country" | "province";

interface GeoColumn {
  level: GeoLevel;
  title: string;
  list: HTMLElement;
  hint: HTMLElement;
  clear: HTMLButtonElement;
}

export function mountGeoLists(ctx: GeoListsContext, host: HTMLElement): () => void {
  let destroyed = false;

  const root = el("div", { class: "gl-root" });
  const cols = el("div", { class: "gl-cols" });
  root.appendChild(cols);
  host.replaceChildren(root);

  // ---- column factory (structure is static; only the lists re-render) ----

  const makeColumn = (level: GeoLevel, title: string): void => {
    const clear = el(
      "button",
      { type: "button", class: "gl-clear", title: `Clear ${title}`, "aria-label": `Clear ${title} selection`, hidden: true },
      ["×"],
    );
    const head = el("div", { class: "gl-col-head" }, [el("span", { class: "gl-col-title" }, [title]), clear]);
    const list = el("div", { class: "gl-list", role: "group", "aria-label": `${title} list` });
    const hint = el("div", { class: "gl-hint", hidden: true });
    cols.appendChild(el("section", { class: "gl-col", "aria-label": title }, [head, list, hint]));

    const column: GeoColumn = { level, title, list, hint, clear };
    columns.push(column);

    // one delegated click listener per column (not per entry)
    list.addEventListener("click", (ev: MouseEvent) => {
      const btn =
        ev.target instanceof Element ? ev.target.closest<HTMLButtonElement>("button.gl-item") : null;
      if (!btn) return;
      const id = btn.dataset.id ?? "";
      if (id === "") return;
      if (level === "continent") ctx.select({ continentId: id, countryId: null, provinceId: null });
      else if (level === "country") ctx.select({ countryId: id, provinceId: null });
      else ctx.select({ provinceId: id });
    });

    clear.addEventListener("click", () => {
      if (level === "continent") ctx.select({ continentId: null });
      else if (level === "country") ctx.select({ countryId: null });
      else ctx.select({ provinceId: null });
    });
  };

  const columns: GeoColumn[] = [];
  makeColumn("continent", "Continent");
  makeColumn("country", "Country");
  makeColumn("province", "Province");
  const [continentCol, countryCol, provinceCol] = columns;

  // ---- rendering ----

  /** Fill one column's list. Preserves the scroll position and brings the
   *  selected entry into view without scrolling any ancestor container. */
  const fillList = (
    col: GeoColumn,
    regions: GeoRegionView[],
    selectedId: string | null,
    emptyMessage: string,
  ): void => {
    const { list, hint } = col;
    const scrollTop = list.scrollTop;
    list.replaceChildren();
    if (regions.length === 0) {
      hint.textContent = emptyMessage;
      hint.hidden = false;
      return;
    }
    hint.hidden = true;
    for (const region of regions) {
      const on = region.id === selectedId;
      list.appendChild(
        el(
          "button",
          {
            type: "button",
            class: on ? "gl-item gl-item-on" : "gl-item",
            "aria-pressed": on ? "true" : "false",
            "data-id": region.id,
          },
          [
            el("span", { class: "gl-item-name" }, [region.name]),
            el("span", { class: "gl-item-check", "aria-hidden": "true" }, ["✓"]),
          ],
        ),
      );
    }
    // restore the scroll, then reveal the selected entry if it is offscreen
    list.scrollTop = scrollTop;
    const sel = selectedId != null ? (list.querySelector(".gl-item-on") as HTMLElement | null) : null;
    if (sel) {
      const above = sel.offsetTop < list.scrollTop;
      const below = sel.offsetTop + sel.offsetHeight > list.scrollTop + list.clientHeight;
      if (above || below) list.scrollTop = sel.offsetTop - 20;
    }
  };

  /** Swap a column's content for a hint panel (nothing selected above it). */
  const showHint = (col: GeoColumn, message: string): void => {
    col.list.replaceChildren();
    col.hint.textContent = message;
    col.hint.hidden = false;
  };

  const render = (): void => {
    if (destroyed) return;
    const sel = ctx.getSelection();

    // column 1 — continents (always present)
    fillList(continentCol, ctx.getContinents(), sel.continentId, "No continents");

    // column 2 — countries of the selected continent
    if (sel.continentId != null) {
      fillList(countryCol, ctx.getCountries(sel.continentId), sel.countryId, "No countries");
    } else {
      showHint(countryCol, "Select a continent first");
    }

    // column 3 — provinces of the selected country
    if (sel.countryId != null) {
      fillList(provinceCol, ctx.getProvinces(sel.countryId), sel.provinceId, "No provinces");
    } else {
      showHint(provinceCol, "Select a country first");
    }

    // the header "×" chips exist only while their level is selected
    continentCol.clear.hidden = sel.continentId == null;
    countryCol.clear.hidden = sel.countryId == null;
    provinceCol.clear.hidden = sel.provinceId == null;
  };

  const unsubscribe = ctx.onSelectionChange(render);
  render();

  // ---- dispose ----

  return () => {
    if (destroyed) return;
    destroyed = true;
    unsubscribe();
    // the delegated listeners live on per-instance nodes dropped below
    host.replaceChildren();
  };
}
