/**
 * AppShell — website Components Gallery page (route `/components`).
 *
 * The whole reusable UI kit as LIVE demos — the same master-detail shape as
 * the application settings' "UI Components" tab, but with EVERY reusable
 * component included (the demo catalog is injected by
 * targets/web/bootstrap, so this module never imports outside the website
 * package):
 *
 *   - LEFT: the scrollable, family-grouped component list (icon, label,
 *     use-case subtitle; click to select);
 *   - RIGHT: the selected component's LIVE preview (fully interactive —
 *     unlike the theme editor's non-interactive previews) plus its caption
 *     with the family badge.
 *
 * Architecture position: website/frontend/components (website page).
 * Spec: docs/02-formal-architecture-specification.md §26 (Deployment
 * Profiles — website frontend); §8.2 (Reusable UI Components).
 */

import { h, parseSvg } from "../shared/dom";
import { buildSiteHeader, buildSiteFooter } from "../shared/site-chrome";
import "./components.css";

/* ------------------------------------------------------------------ */
/* Public API (implemented by targets/web/bootstrap)                   */
/* ------------------------------------------------------------------ */

/** One gallery entry: a reusable component demo. */
export interface GalleryEntry {
  readonly id: string;
  readonly label: string;
  readonly subtitle: string;
  /** Family key (grouping). */
  readonly family: string;
  readonly icon: string;
  /** Canvas/WebGL demos re-mount on theme changes to re-paint. */
  readonly canvas: boolean;
  mount(host: HTMLElement): () => void;
}

/** One family of entries (grouping header in the list rail). */
export interface GalleryFamily {
  readonly key: string;
  readonly label: string;
  readonly description: string;
}

/** The gallery backend (the shared demo catalog). */
export interface GalleryApi {
  families(): readonly GalleryFamily[];
  entries(): readonly GalleryEntry[];
}

/* ------------------------------------------------------------------ */
/* Page mount                                                          */
/* ------------------------------------------------------------------ */

/**
 * Builds the Components Gallery page inside `host` and returns a dispose
 * function that removes all listeners, disposes the live preview and
 * clears the host.
 */
export function mountComponentsPage(host: HTMLElement, api: GalleryApi): () => void {
  const cleanups: Array<() => void> = [];
  const listen = (target: HTMLElement, type: string, listener: (event: Event) => void): void => {
    target.addEventListener(type, listener);
    cleanups.push(() => target.removeEventListener(type, listener));
  };

  const { el: header, dispose: disposeHeader } = buildSiteHeader("components");
  const { el: footer } = buildSiteFooter();
  const main = h("main", "ash-main");
  const page = h("div", "ash-page", header, main, footer);

  const families = api.families();
  const entries = api.entries();

  /* ----- page hero ----- */

  main.append(
    h(
      "section",
      "ash-page-hero",
      h(
        "div",
        "ash-container",
        h("span", "ash-kicker", "Components Gallery"),
        h("h1", "", "Reusable components"),
        h(
          "p",
          "ash-page-lead",
          `Every component of the reusable UI kit — ${entries.length} live demos across ` +
            `${families.length} families. Pick one from the list and play with it: these are ` +
            "the real components the applications are built from, running on canned data. " +
            "They follow the site theme — try the theme editor next door."
        )
      )
    )
  );

  /* ----- master-detail workspace ----- */

  /** Currently selected entry (closure state). */
  let selectedId = entries[0]?.id ?? "";

  const list = h("div", "cgal-list");
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Components");

  const previewSlot = h("div", "cgal-preview-slot");
  const detail = h("div", "cgal-detail", previewSlot);

  /** Disposes the currently mounted live preview (if any). */
  let disposePreview: (() => void) | null = null;

  const renderPreview = (): void => {
    if (disposePreview) {
      disposePreview();
      disposePreview = null;
    }
    previewSlot.replaceChildren();

    const entry = entries.find((item) => item.id === selectedId);
    if (!entry) {
      detail.replaceChildren(previewSlot);
      return;
    }

    const family = families.find((f) => f.key === entry.family);

    // the live, interactive preview
    const preview = h("div", "cgal-preview");
    const previewHost = h("div", "cgal-preview-host");
    preview.append(previewHost);

    // the caption: icon + label + subtitle + family badge
    const caption = h(
      "div",
      "cgal-caption",
      h("span", "cgal-caption-icon", parseSvg(entry.icon)),
      h(
        "div",
        "cgal-caption-text",
        h("h3", "", entry.label),
        h("p", "", entry.subtitle)
      ),
      family ? h("span", "cgal-family-badge", family.label) : null
    );

    previewSlot.append(preview, caption);
    disposePreview = entry.mount(previewHost);

    // highlight the selected list row
    for (const row of Array.from(list.querySelectorAll<HTMLElement>(".cgal-item"))) {
      const id = row.dataset.entryId;
      row.setAttribute("aria-selected", id === selectedId ? "true" : "false");
      row.classList.toggle("is-selected", id === selectedId);
    }
  };

  /* ----- the family-grouped list rail ----- */

  const renderList = (): void => {
    list.replaceChildren();
    for (const family of families) {
      const familyEntries = entries.filter((entry) => entry.family === family.key);
      if (familyEntries.length === 0) continue;

      list.append(
        h(
          "div",
          "cgal-family",
          h("h4", "cgal-family-title", family.label),
          h("p", "cgal-family-desc", family.description)
        )
      );

      for (const entry of familyEntries) {
        const row = h(
          "button",
          "cgal-item",
          h("span", "cgal-item-icon", parseSvg(entry.icon)),
          h(
            "span",
            "cgal-item-text",
            h("span", "cgal-item-label", entry.label),
            h("span", "cgal-item-sub", entry.subtitle)
          )
        );
        row.type = "button";
        row.dataset.entryId = entry.id;
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", entry.id === selectedId ? "true" : "false");
        if (entry.id === selectedId) row.classList.add("is-selected");
        listen(row, "click", () => {
          if (selectedId !== entry.id) {
            selectedId = entry.id;
            renderPreview();
          }
        });
        list.append(row);
      }
    }
  };

  const layout = h("div", "cgal-layout", list, detail);
  main.append(h("section", "cgal-zone", h("div", "ash-container", layout)));

  renderList();
  renderPreview();

  /* ----- mount + dispose ----- */

  host.append(page);

  return () => {
    if (disposePreview) disposePreview();
    disposePreview = null;
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    disposeHeader();
    host.replaceChildren();
  };
}
