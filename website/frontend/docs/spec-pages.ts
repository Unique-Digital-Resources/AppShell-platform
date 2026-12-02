/**
 * AppShell — website Documentation page, the SPEC markdown pages.
 * ==============================================================
 * The four specification documents (docs/01..04) rendered as documentation
 * pages. The exact markdown sources are copied into `public/specs/` and
 * fetched lazily on first page open, then rendered with `marked` into a
 * typography container (`.docs-md`) styled over the `--dock-*` tokens.
 * A failed fetch degrades to a fallback row instead of a blank page.
 *
 * Vanilla DOM assembly; returns a dispose function that cancels any pending
 * fetch render. Imports only website-shared modules + marked.
 *
 * Architecture position: website/frontend/docs (website page content).
 * Spec: docs/02-formal-architecture-specification.md §26 (Deployment
 * Profiles — website frontend).
 */

import { marked } from "marked";
import { h } from "../shared/dom";

/* ------------------------------------------------------------------ */
/* The SPEC pages                                                      */
/* ------------------------------------------------------------------ */

/** One SPEC markdown page (also drives the side menu + the overview rows). */
export interface SpecPageDef {
  /** Page id — the URL-hash deep link (`#spec-02`). */
  readonly id: string;
  /** Label in the side menu's "Rules & Specifications" group. */
  readonly menuLabel: string;
  /** The served markdown copy (under `public/specs/`). */
  readonly file: string;
  /** Path inside the source archive (shown on the overview download list). */
  readonly sourcePath: string;
  /** Page heading. */
  readonly title: string;
  /** Page lead. */
  readonly purpose: string;
}

/** The four specification documents, in reading order. */
export const SPEC_PAGES: readonly SpecPageDef[] = [
  {
    id: "spec-01",
    menuLabel: "Short Introduction",
    file: "/specs/01-short-introduction.md",
    sourcePath: "docs/01-short-introduction.md",
    title: "Short Introduction",
    purpose: "The core idea, layers, packages and properties in plain language.",
  },
  {
    id: "spec-02",
    menuLabel: "Formal Architecture",
    file: "/specs/02-formal-architecture-specification.md",
    sourcePath: "docs/02-formal-architecture-specification.md",
    title: "Formal Architecture Specification",
    purpose: "Layers, ownership boundaries, packages and dependency rules.",
  },
  {
    id: "spec-03",
    menuLabel: "Contract & State Model",
    file: "/specs/03-contract-and-state-model-specification.md",
    sourcePath: "docs/03-contract-and-state-model-specification.md",
    title: "Contract and State-Model Specification",
    purpose: "Interfaces, state models and data contracts between the layers.",
  },
  {
    id: "spec-04",
    menuLabel: "Interaction & Lifecycle",
    file: "/specs/04-system-interaction-and-lifecycle-specification.md",
    sourcePath: "docs/04-system-interaction-and-lifecycle-specification.md",
    title: "System Interaction and Lifecycle Specification",
    purpose: "How the systems interact during actual application execution.",
  },
];

/* ------------------------------------------------------------------ */
/* Page builder                                                        */
/* ------------------------------------------------------------------ */

/**
 * Builds one SPEC page body: fetches the markdown copy (lazily — the page
 * is only opened on demand) and renders it into the `.docs-md` typography
 * container. Returns the element + a dispose function that cancels a
 * still-pending fetch render and clears the element.
 */
export function buildSpecPage(def: SpecPageDef): { el: HTMLElement; dispose(): void } {
  const host = h("div", "docs-md-host");
  let disposed = false;

  const load = async (): Promise<void> => {
    host.replaceChildren(h("p", "docs-md-status", `Loading ${def.title}…`));
    try {
      const response = await fetch(def.file);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      if (disposed) return;
      const html = marked.parse(text, { async: false });
      const md = h("div", "docs-md");
      md.innerHTML = html;
      host.replaceChildren(md);
    } catch {
      if (disposed) return;
      host.replaceChildren(
        h(
          "p",
          "docs-md-error",
          `Could not load ${def.file} — the document is also inside the downloadable source archive.`
        )
      );
    }
  };

  void load();

  return {
    el: host,
    dispose: () => {
      disposed = true;
      host.replaceChildren();
    },
  };
}
