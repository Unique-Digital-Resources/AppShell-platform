/**
 * Reusable UI (vanilla) — Component-Demos Gallery: SHELL & DOCKING demos
 * =======================================================================
 * The SHELL family: the two hand-built miniatures (the docking surface
 * and the application-shell chrome — deliberately NOT the real docking
 * system, whose context needs the app's 40+ method surface; themed DOM
 * mockups in the spirit of the app's reflective previews, built only from
 * `--dock-*` variables through the `.cg-dock-*` / `.cg-shell-*` classes)
 * plus the three CONTROL ATOMS the settings panel and every dialog reuse —
 * the boolean switch (`.setting-toggle`), the segmented toggles group
 * (`.setting-seg`) and the shared button (`.shell-btn`) — mounted as the
 * real, interactive atoms they are.
 *
 * Architecture position: shared/reusable-ui/vanilla/gallery (demo
 * chrome — inspired by, but never importing, the application's shell).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14; docs/01
 * §5 (the docking surface is the workspace itself).
 */

import { el } from "../docking/dom";
import type { ComponentDemo } from "./types";

// ─── `docking` — the docking-surface miniature ────────────────────────────────

/** Bar heights of the main panel's mini chart (px, bottom-aligned). */
const CHART_BARS: ReadonlyArray<{ height: number; kind: "hi" | "md" | "lo" }> = [
  { height: 34, kind: "lo" },
  { height: 52, kind: "md" },
  { height: 26, kind: "lo" },
  { height: 66, kind: "hi" },
  { height: 44, kind: "md" },
];

const dockingDemo: ComponentDemo = {
  id: "docking",
  label: "Docking Surface",
  subtitle: "The panel workspace — rows, columns, tabs and floating embeds with drag repositioning",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="9.5" y1="4" x2="9.5" y2="20"/><line x1="9.5" y1="12" x2="21" y2="12"/><circle cx="6.2" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="6.2" cy="16" r="1" fill="currentColor" stroke="none"/></svg>`,
  canvas: false,
  mount(host) {
    // Menubar strip: traffic dots + three menu lines of graded width.
    const menubar = el("div", { class: "cg-dock-menubar" }, [
      el("span", { class: "cg-dock-traffic" }),
      el("span", { class: "cg-dock-traffic" }),
      el("span", { class: "cg-dock-traffic" }),
      el("span", { class: "cg-dock-menu" }),
      el("span", { class: "cg-dock-menu" }),
      el("span", { class: "cg-dock-menu" }),
    ]);

    // Tab strip: the active "Board" tab + two inactive ones.
    const tabs = el("div", { class: "cg-dock-tabs" }, [
      el("span", { class: "cg-dock-tab on" }, ["Board"]),
      el("span", { class: "cg-dock-tab" }, ["Nodes"]),
      el("span", { class: "cg-dock-tab" }, ["Color"]),
    ]);

    // Side panel: a tree-ish stack of four rows (one selected, one
    // indented child, one hidden eye).
    const side = el("div", { class: "cg-dock-side" }, [
      el("span", { class: "cg-dock-side-title" }, ["Layers"]),
      el("div", { class: "cg-dock-row on" }, [
        el("span", { class: "cg-dock-twisty" }),
        el("span", {}, ["Hero Group"]),
        el("span", { class: "cg-dock-eye on" }),
      ]),
      el("div", { class: "cg-dock-row deep" }, [
        el("span", { class: "cg-dock-twisty" }),
        el("span", {}, ["Key Art"]),
        el("span", { class: "cg-dock-eye on" }),
      ]),
      el("div", { class: "cg-dock-row deep" }, [
        el("span", { class: "cg-dock-twisty" }),
        el("span", {}, ["Ink Lines"]),
        el("span", { class: "cg-dock-eye off" }),
      ]),
      el("div", { class: "cg-dock-row" }, [
        el("span", { class: "cg-dock-twisty" }),
        el("span", {}, ["Background"]),
        el("span", { class: "cg-dock-eye on" }),
      ]),
    ]);

    // Main panel: a five-bar mini chart on a baseline.
    const main = el("div", { class: "cg-dock-main" });
    for (const bar of CHART_BARS) {
      main.appendChild(el("span", { class: `cg-dock-bar ${bar.kind}`, style: `height:${bar.height}px` }));
    }

    // The two-pane split + the splitter between the panes.
    const body = el("div", { class: "cg-dock-body" }, [
      side,
      el("div", { class: "cg-dock-split", "aria-hidden": "true" }),
      main,
    ]);

    // The floating window chip overlapping the main panel's corner.
    const float = el("div", { class: "cg-dock-float" }, [
      el("span", { class: "cg-dock-float-dot" }),
      el("span", {}, ["Color Wheel"]),
    ]);
    main.appendChild(float);

    host.appendChild(
      el("div", { class: "cg-demo" }, [el("div", { class: "cg-fill" }, [
        el("div", { class: "cg-dock", role: "img", "aria-label": "Docking workspace miniature" }, [
          menubar,
          tabs,
          body,
        ]),
      ])]),
    );
    // Static mockup — nothing to dispose but the DOM itself.
    return () => {
      host.replaceChildren();
    };
  },
};

// ─── `shell-chrome` — the application-shell miniature ─────────────────────────

const shellChromeDemo: ComponentDemo = {
  id: "shell-chrome",
  label: "App Shell",
  subtitle: "The application chrome — menubar, statusbar and the command palette overlay",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M3 8.5h18" opacity="0.7"/><circle cx="6" cy="6.5" r="0.8" fill="currentColor" stroke="none"/><circle cx="8.6" cy="6.5" r="0.8" fill="currentColor" stroke="none"/><path d="M6 12h7M6 15.5h4.5" opacity="0.55"/></svg>`,
  canvas: false,
  mount(host) {
    // Menubar: two brand tiles + three menu labels + a right-side button.
    const menubar = el("div", { class: "cg-shell-menubar" }, [
      el("span", { class: "cg-shell-brand" }),
      el("span", { class: "cg-shell-brand alt" }),
      el("span", { class: "cg-shell-menu" }, ["File"]),
      el("span", { class: "cg-shell-menu" }, ["Edit"]),
      el("span", { class: "cg-shell-menu" }, ["View"]),
      el("span", { class: "cg-shell-btn", title: "Settings" }),
    ]);

    // The stage the palette ghost floats over (a quiet dot grid).
    const stage = el("div", { class: "cg-shell-stage" });

    // The command-palette ghost: three rows, the first active, one
    // carrying a kbd chip.
    stage.appendChild(
      el("div", { class: "cg-shell-palette", role: "img", "aria-label": "Command palette ghost" }, [
        el("div", { class: "cg-shell-cp-row on" }, [
          el("span", { class: "cg-shell-cp-glyph" }),
          el("span", {}, ["board.add-shape rect"]),
          el("span", { class: "cg-shell-kbd" }, ["B"]),
        ]),
        el("div", { class: "cg-shell-cp-row" }, [
          el("span", { class: "cg-shell-cp-glyph" }),
          el("span", {}, ["colors.set-pure"]),
        ]),
        el("div", { class: "cg-shell-cp-row" }, [
          el("span", { class: "cg-shell-cp-glyph" }),
          el("span", {}, ["layout.split right"]),
          el("span", { class: "cg-shell-kbd" }, ["⏎"]),
        ]),
      ]),
    );

    // Statusbar strip: status dot + the history readout + counts.
    const statusbar = el("div", { class: "cg-shell-statusbar" }, [
      el("span", { class: "cg-shell-status-dot" }),
      el("span", {}, ["history 3/3"]),
      el("span", { class: "cg-shell-count push" }, ["6 shapes"]),
      el("span", { class: "cg-shell-count" }, ["3 tracks"]),
      el("span", { class: "cg-shell-count" }, ["saved"]),
    ]);

    host.appendChild(
      el("div", { class: "cg-demo" }, [el("div", { class: "cg-fill" }, [
        el("div", { class: "cg-shell", role: "img", "aria-label": "Application shell miniature" }, [
          menubar,
          stage,
          statusbar,
        ]),
      ])]),
    );
    // Static mockup — nothing to dispose but the DOM itself.
    return () => {
      host.replaceChildren();
    };
  },
};

// ─── `switch` — the boolean switch atom ──────────────────────────────────────

const switchDemo: ComponentDemo = {
  id: "switch",
  label: "Switch",
  subtitle: "The boolean switch atom — the on/off knob every settings row uses",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="7" width="13.5" height="10" rx="5"/><circle cx="16.5" cy="12" r="3.2" fill="currentColor" stroke="none"/></svg>`,
  canvas: false,
  mount(host) {
    const row = el("div", { class: "cg-cell-row", "aria-label": "Switches" });
    const switches: HTMLButtonElement[] = [];
    for (const on of [true, true, false]) {
      const sw = el("button", { class: "setting-toggle", role: "switch" }) as HTMLButtonElement;
      sw.type = "button";
      sw.setAttribute("aria-checked", String(on));
      sw.setAttribute("aria-label", on ? "Switch, on" : "Switch, off");
      sw.appendChild(el("span", { class: "setting-toggle-knob" }));
      sw.addEventListener("click", () => {
        sw.setAttribute("aria-checked", String(sw.getAttribute("aria-checked") !== "true"));
      });
      switches.push(sw);
      row.appendChild(sw);
    }
    host.appendChild(el("div", { class: "cg-demo" }, [row]));
    return () => {
      for (const sw of switches) sw.replaceChildren();
      host.replaceChildren();
    };
  },
};

// ─── `toggle-group` — the segmented toggles-group atom ────────────────────────

const toggleGroupDemo: ComponentDemo = {
  id: "toggle-group",
  label: "Toggles Group",
  subtitle: "The segmented toggle-group atom — one lit option per value",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="8" width="19" height="8" rx="4"/><line x1="8.5" y1="8" x2="8.5" y2="16"/><circle cx="5.5" cy="12" r="1.2" fill="currentColor" stroke="none"/><line x1="15" y1="8" x2="15" y2="16"/><line x1="18.5" y1="8" x2="18.5" y2="16" opacity="0.45"/></svg>`,
  canvas: false,
  mount(host) {
    const row = el("div", { class: "cg-cell-row", "aria-label": "Toggle groups" });
    const groups: HTMLElement[] = [];
    const buildGroup = (label: string, options: string[], activeIndex: number): HTMLElement => {
      const group = el("div", { class: "setting-seg", role: "group", "aria-label": label });
      options.forEach((option, index) => {
        const btn = el("button", { class: "setting-seg-btn", type: "button" }) as HTMLButtonElement;
        btn.textContent = option;
        if (index === activeIndex) btn.classList.add("active");
        btn.addEventListener("click", () => {
          for (const other of Array.from(group.children)) {
            (other as HTMLElement).classList.toggle("active", other === btn);
          }
        });
        group.appendChild(btn);
      });
      return group;
    };
    const view = buildGroup("View style", ["dots", "lines", "grid"], 1);
    const filter = buildGroup("Filter", ["all", "active", "done"], 0);
    groups.push(view, filter);
    row.append(view, filter);
    host.appendChild(el("div", { class: "cg-demo" }, [row]));
    return () => {
      for (const group of groups) group.replaceChildren();
      host.replaceChildren();
    };
  },
};

// ─── `tabs-group` — the docking tabs group (REAL classes) ─────────────────────

/**
 * The TABS GROUP preview — built from the docking system's REAL classes
 * (`.lc-tabs` / `.lc-tabs-bar` / `.lc-tab` / `.tabs-bar-resize` /
 * `.lc-tabs-content` / `.lc-panel`), so the theme's tabStyle token drives
 * it exactly like the real workspace: a connected theme merges the active
 * tab into the content panel (same surface, top-corner radius, hairline
 * frame), a separated theme raises it as its own pill. Two tabs, one
 * active; the gallery version switches the active tab on click.
 */
const tabsGroupDemo: ComponentDemo = {
  id: "tabs-group",
  label: "Tabs Group",
  subtitle: "The docking tabs group — two tabs, the active one following the theme's join style",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="10" height="12.5" rx="2" /><path d="M13 9.5h8V19a1.6 1.6 0 0 1-1.6 1.6H13"/><path d="M3 7l2.2-3h9.6L13 7" opacity="0.7"/></svg>`,
  canvas: false,
  mount(host) {
    const bar = el("div", { class: "lc-tabs-bar lc-tabs-bar-horiz", role: "tablist" });
    const tabA = el("div", { class: "lc-tab active", role: "tab", "aria-selected": "true" }, ["Board"]);
    const tabB = el("div", { class: "lc-tab", role: "tab", "aria-selected": "false" }, ["Layers"]);
    bar.append(tabA, tabB);

    const barContainer = el("div", { class: "lc-tabs-bar-container" }, [bar]);
    // the real view sets these inline (position for the auto-hidden corner
    // cluster; flex so the bar never stretches) — mirrored here
    barContainer.style.position = "relative";
    barContainer.style.flex = "0 0 auto";
    const resize = el("div", { class: "tabs-bar-resize tabs-bar-resize-h", "aria-hidden": "true" });

    const bodyA = el("div", { class: "lc-panel-body cg-tabs-body" }, [
      el("span", { class: "cg-tabs-strip" }),
      el("span", { class: "cg-tabs-strip short" }),
      el("span", { class: "cg-tabs-strip" }),
    ]);
    const bodyB = el("div", { class: "lc-panel-body cg-tabs-body" }, [
      el("span", { class: "cg-tabs-strip" }),
      el("span", { class: "cg-tabs-strip short" }),
    ]);
    const panelA = el("div", { class: "lc-panel" }, [bodyA]);
    const panelB = el("div", { class: "lc-panel" }, [bodyB]);
    panelB.style.display = "none";
    const content = el("div", { class: "lc-tabs-content" }, [panelA, panelB]);

    const tabs = el("div", { class: "lc-tabs" }, [barContainer, resize, content]);
    host.appendChild(el("div", { class: "cg-demo" }, [el("div", { class: "cg-fill" }, [tabs])]));

    // gallery interactivity: clicking a tab switches the active one (the
    // theme-editor hosts are pointer-events: none — the clicks never arrive)
    const activate = (tab: HTMLElement, panel: HTMLElement, other: HTMLElement, otherTab: HTMLElement): void => {
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");
      otherTab.classList.remove("active");
      otherTab.setAttribute("aria-selected", "false");
      panel.style.display = "";
      other.style.display = "none";
    };
    tabA.addEventListener("click", () => activate(tabA, panelA, panelB, tabB));
    tabB.addEventListener("click", () => activate(tabB, panelB, panelA, tabA));

    return () => {
      host.replaceChildren();
    };
  },
};

// ─── `shell-button` — the shared button atom ─────────────────────────────────

const shellButtonDemo: ComponentDemo = {
  id: "shell-button",
  label: "Button",
  subtitle: "The shared button atom — default, primary and danger variants",
  family: "shell-docking",
  icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="18" height="10" rx="2.5"/><path d="M7 12h4" opacity="0.8"/><path d="M14.5 10.5 17 12l-2.5 1.5v-3Z" fill="currentColor" stroke="none"/></svg>`,
  canvas: false,
  mount(host) {
    const row = el("div", { class: "cg-cell-row", "aria-label": "Buttons" });
    const buttons = [
      el("button", { class: "shell-btn", type: "button" }, ["Default"]),
      el("button", { class: "shell-btn shell-btn-primary", type: "button" }, ["Primary"]),
      el("button", { class: "shell-btn shell-btn-danger", type: "button" }, ["Danger"]),
    ] as HTMLButtonElement[];
    for (const btn of buttons) row.appendChild(btn);
    host.appendChild(el("div", { class: "cg-demo" }, [row]));
    return () => {
      for (const btn of buttons) btn.replaceChildren();
      host.replaceChildren();
    };
  },
};

/** The SHELL-AND-DOCKING family demos, in gallery display order. */
export const SHELL_DEMOS: readonly ComponentDemo[] = [
  dockingDemo,
  tabsGroupDemo,
  shellChromeDemo,
  switchDemo,
  toggleGroupDemo,
  shellButtonDemo,
];
