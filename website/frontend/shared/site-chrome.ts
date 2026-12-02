/**
 * Website shared — site chrome (nav bar + footer)
 * ===============================================
 * The shared page chrome every website page mounts: the sticky header with
 * the primary navigation (Home, Theme Editor, Components, Documentation —
 * the architecture explorer is live — Roadmap) and the prominent SOURCE
 * DOWNLOAD button, plus the page footer.
 * Pages pass their own page id so the active link is highlighted
 * (`aria-current="page"`). On narrow viewports the links collapse behind a
 * menu toggle; the download button stays visible.
 *
 * Like the rest of the website package this module is plain DOM assembly:
 * it builds its subtree, returns it with a dispose function, and never
 * imports from application/, shared/ or targets/.
 *
 * Architecture position: website/frontend/shared (site-wide chrome).
 * Spec: docs/02-formal-architecture-specification.md §26 (Deployment
 * Profiles — website frontend).
 */

import { h, parseSvg, icon, type Child } from "./dom";
import "./site.css";

/* ------------------------------------------------------------------ */
/* Site data                                                           */
/* ------------------------------------------------------------------ */

/** The website's pages (nav order). */
export type SitePageId = "home" | "theme-editor" | "components" | "api-console" | "docs" | "roadmap" | "archive";

/** One navigation entry. */
export interface SiteNavSpec {
  readonly id: SitePageId;
  readonly label: string;
  readonly path: string;
  /** Render a "coming soon" chip after the label. */
  readonly soon?: boolean;
}

/** The primary navigation (order = display order). */
export const SITE_NAV: readonly SiteNavSpec[] = [
  { id: "home", label: "Home", path: "/" },
  { id: "theme-editor", label: "Theme Editor", path: "/theme-editor" },
  { id: "components", label: "Components", path: "/components" },
  { id: "api-console", label: "API Console", path: "/api-console" },
  { id: "docs", label: "Documentation", path: "/documentation" },
  { id: "roadmap", label: "Roadmap", path: "/roadmap" },
];

/** The clean source archive served from `public/downloads/`. */
export const SOURCE_ARCHIVE: { readonly href: string; readonly file: string; readonly meta: string } = {
  href: "/downloads/appshell-source.zip",
  file: "appshell-source.zip",
  meta: "4.0 MB · 510 files",
};

/** The AppShell brand mark (2×2 rounded tiles). */
export const LOGO_MARK =
  `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">` +
  `<rect class="ash-logo-tile ash-logo-tile--a" x="2" y="2" width="9.2" height="9.2" rx="2.4"/>` +
  `<rect class="ash-logo-tile ash-logo-tile--b" x="12.8" y="2" width="9.2" height="9.2" rx="2.4"/>` +
  `<rect class="ash-logo-tile ash-logo-tile--c" x="2" y="12.8" width="9.2" height="9.2" rx="2.4"/>` +
  `<rect class="ash-logo-tile ash-logo-tile--d" x="12.8" y="12.8" width="9.2" height="9.2" rx="2.4"/>` +
  `</svg>`;

const ICON_DOWNLOAD =
  `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>` +
  `<polyline points="7 10 12 15 17 10"/>` +
  `<line x1="12" y1="15" x2="12" y2="3"/>`;

const ICON_MENU = `<line x1="4" y1="7" x2="20" y2="7"/>` + `<line x1="4" y1="12" x2="20" y2="12"/>` + `<line x1="4" y1="17" x2="20" y2="17"/>`;

/* ------------------------------------------------------------------ */
/* Header                                                              */
/* ------------------------------------------------------------------ */

/**
 * Builds the site header (sticky nav bar + download button). Returns the
 * `<header>` element and a dispose function that removes every listener.
 */
export function buildSiteHeader(active: SitePageId): { el: HTMLElement; dispose(): void } {
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, listener: (event: Event) => void): void => {
    target.addEventListener(type, listener);
    cleanups.push(() => target.removeEventListener(type, listener));
  };

  /* ----- brand ----- */

  const brand = h("a", "ash-brand", parseSvg(LOGO_MARK), h("span", "ash-brand-name", "AppShell"));
  brand.href = "/";
  brand.setAttribute("aria-label", "AppShell — home");

  /* ----- nav links ----- */

  const nav = h("nav", "ash-nav");
  nav.setAttribute("aria-label", "Primary");

  for (const item of SITE_NAV) {
    const link = h("a", "ash-nav-link", item.label);
    link.href = item.path;
    if (item.id === active) {
      link.classList.add("is-active");
      link.setAttribute("aria-current", "page");
    }
    if (item.soon) link.append(h("span", "ash-soon-chip", "coming soon"));
    // the mobile menu closes as soon as a destination is chosen
    listen(link, "click", () => header.classList.remove("ash-nav-open"));
    nav.append(link);
  }

  /* ----- download button ----- */

  const download = h(
    "a",
    "ash-nav-cta",
    icon(ICON_DOWNLOAD),
    h("span", "ash-nav-cta-label", "Download")
  );
  download.href = SOURCE_ARCHIVE.href;
  download.setAttribute("download", SOURCE_ARCHIVE.file);
  download.setAttribute("target", "_blank");
  download.setAttribute("rel", "noopener");
  download.setAttribute("aria-label", `Download the project source archive (${SOURCE_ARCHIVE.meta})`);

  /* ----- mobile menu toggle ----- */

  const toggle = h("button", "ash-nav-toggle", icon(ICON_MENU));
  toggle.type = "button";
  toggle.setAttribute("aria-label", "Toggle navigation menu");
  toggle.setAttribute("aria-expanded", "false");
  listen(toggle, "click", () => {
    const open = header.classList.toggle("ash-nav-open");
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
  });
  listen(document, "keydown", (event) => {
    if (!(event instanceof KeyboardEvent) || event.key !== "Escape") return;
    header.classList.remove("ash-nav-open");
    toggle.setAttribute("aria-expanded", "false");
  });

  /* ----- assemble ----- */

  const header = h(
    "header",
    "ash-header",
    h("div", "ash-container ash-header-inner", brand, nav, download, toggle)
  );

  return {
    el: header,
    dispose: () => {
      for (const cleanup of cleanups) cleanup();
      cleanups.length = 0;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Footer                                                              */
/* ------------------------------------------------------------------ */

/**
 * Builds the site footer (brand line + package map + source link).
 * Returns the `<footer>` element (no listeners — nothing to dispose).
 */
export function buildSiteFooter(): { el: HTMLElement } {
  const sourceLink = h("a", "ash-footer-download", "source (.zip)");
  sourceLink.href = SOURCE_ARCHIVE.href;
  sourceLink.setAttribute("download", SOURCE_ARCHIVE.file);
  sourceLink.setAttribute("target", "_blank");
  sourceLink.setAttribute("rel", "noopener");

  const footer = h(
    "footer",
    "ash-footer",
    h(
      "div",
      "ash-container ash-footer-inner",
      h(
        "p",
        "ash-footer-left",
        h("strong", "", "AppShell"),
        " — Modular Cross-Platform Application Framework"
      ),
      h("p", "ash-footer-right", "shared/ · application/ · website/ · targets/ · ", sourceLink)
    )
  );
  return { el: footer };
}

/* ------------------------------------------------------------------ */
/* Section factory (shared page-band pattern)                          */
/* ------------------------------------------------------------------ */

/** The accent tones a section can carry. */
export type SectionTone = "ci" | "ct" | "ce" | "fg";

/** One page band: kicker + heading + lead + content. */
export interface SectionSpec {
  readonly id?: string;
  readonly kicker: string;
  readonly heading: Child;
  readonly lead: string | null;
  readonly tone: SectionTone;
  readonly content: readonly Child[];
}

/** Builds the shared section band (`section.ash-section--rule[data-tone]`). */
export function buildSection(spec: SectionSpec): HTMLElement {
  const head = h(
    "div",
    "ash-section-head",
    h("span", "ash-kicker", spec.kicker),
    h("h2", "", spec.heading),
    spec.lead === null ? null : h("p", "ash-section-lead", spec.lead)
  );
  const section = h(
    "section",
    "ash-section ash-section--rule",
    h("div", "ash-container", head, ...spec.content)
  );
  if (spec.id) section.id = spec.id;
  section.dataset.tone = spec.tone;
  return section;
}
