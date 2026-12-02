/**
 * Application Builder — Node Palette dock
 * ========================================
 * The BUILDER's node catalog: every builder node KIND (application/builder-
 * app/builder-kinds.ts) as a button, grouped by category → subcategory
 * (Layout: "Docking layout" + "CSS layout"; Components; Foundations:
 * Utilities / Relations / Environments; Objects). Each group is a labeled
 * COLLAPSIBLE section; each button runs the registered data-driven command
 * `builder.add-node` with the kind in the input (palette + menu + shortcut
 * parity — every button is one command, docs/01 §5).
 *
 * Architecture position: application/builder-app (application-specific UI
 * coordination).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import "./builder-panels.css";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import { builderKindGroups } from "./builder-kinds";

export interface BuilderPaletteDeps {
  /** Command runner (the same registry the palette / menus use). */
  runCommand: (id: string, data?: unknown) => boolean;
}

/** Mount the Node Palette dock content. */
export function mountBuilderPalette(deps: BuilderPaletteDeps, host: HTMLElement): () => void {
  const root = el("div", {
    class: "bp-root",
    role: "group",
    "aria-label": "Node palette — the builder's node kinds by category",
  });

  for (const group of builderKindGroups()) {
    // the section header: category · subcategory (+ the kind count)
    const title = group.subcategory === group.category
      ? group.category
      : `${group.category} · ${group.subcategory}`;
    const section = el("div", {
      class: "bp-section",
      "data-collapsed": "false",
      "data-category": group.category,
    });
    const head = el("button", {
      class: "bp-section-head",
      type: "button",
      "aria-expanded": "true",
      title: `${title} — ${group.kinds.length} kinds`,
    });
    head.appendChild(el("span", { class: "bp-twisty" }, ["▾"]));
    head.appendChild(el("span", { class: "bp-section-title" }, [title]));
    head.appendChild(el("span", { class: "bp-section-count" }, [String(group.kinds.length)]));
    head.addEventListener("click", () => {
      const collapsed = section.dataset.collapsed === "true";
      section.dataset.collapsed = collapsed ? "false" : "true";
      head.setAttribute("aria-expanded", collapsed ? "true" : "false");
    });

    const body = el("div", { class: "bp-section-body" });
    for (const def of group.kinds) {
      const button = el("button", {
        class: "bp-kind",
        type: "button",
        title: def.description,
        "data-cat": group.category,
      });
      button.appendChild(el("span", { class: "bp-kind-dot", "aria-hidden": "true" }));
      button.appendChild(el("span", { class: "bp-kind-label" }, [def.label]));
      button.addEventListener("click", () => {
        deps.runCommand("builder.add-node", { kind: def.kind });
      });
      body.appendChild(button);
    }

    section.append(head, body);
    root.appendChild(section);
  }

  host.replaceChildren(root);
  return () => {
    host.replaceChildren();
  };
}
