/**
 * Team Application — UI Component Gallery
 * ==========================================
 * The team-tasks application's registry of its REUSABLE UI COMPONENTS for
 * the settings panel's UI Components tab (same contract as the graphics
 * app's gallery): the shared DOCKING UI plus the team views — kanban, gantt,
 * period calendar, table editor, world-map orb and the cascading geo lists.
 *
 * Architecture position: application/team-app (application-specific UI
 * coordination; consumed by the team composition as the UIManager's
 * `uiComponents` provider).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import type { UiComponentInfo } from "@shared/reusable-ui/vanilla/contracts";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import {
  DOCKING_UI_SETTING_KEYS,
  buildDockingPreview,
} from "../frontend/ui-component-gallery";
import "../frontend/ui-component-gallery.css";
import type { Settings } from "../command-system/settings-schema";

/** Mount a filled preview box; return the disposer. */
function mount(host: HTMLElement, box: HTMLElement): () => void {
  host.appendChild(box);
  return () => box.remove();
}

/** One static miniature mockup (DOM + inline styles). */
function staticPreview(kind: string, host: HTMLElement): () => void {
  const box = el("div", { class: "uicpv" });
  const wrap = el("div", { class: `uicpv-static uicpv-${kind}` });
  switch (kind) {
    case "kanban": {
      const board = el("div", { class: "uicpv-kanban" });
      const columns: [string, string[], string][] = [
        ["To Do", ["Design", "Review"], "var(--dock-ci)"],
        ["Doing", ["Port wheel"], "var(--dock-ct)"],
        ["Done", ["Seed", "Layout"], "var(--dock-ok, #3f9c58)"],
      ];
      for (const [title, cards, accent] of columns) {
        const col = el("div", { class: "uicpv-kb-col" });
        col.appendChild(el("span", { class: "uicpv-kb-title", style: `color:${accent}` }, [title]));
        for (const card of cards) {
          const c = el("div", { class: "uicpv-kb-card" });
          c.appendChild(el("span", {}, [card]));
          c.appendChild(el("span", { class: "uicpv-kb-avatars" }, ["◉ ◉"]));
          col.appendChild(c);
        }
        board.appendChild(col);
      }
      wrap.appendChild(board);
      break;
    }
    case "gantt": {
      const gantt = el("div", { class: "uicpv-gantt" });
      const ruler = el("div", { class: "uicpv-gantt-ruler" });
      for (let i = 0; i < 12; i++) {
        ruler.appendChild(el("span", { class: "uicpv-gantt-tick" }, [String(i + 1)]));
      }
      gantt.appendChild(ruler);
      const bars: [number, number, string][] = [
        [1, 4, "var(--dock-ci)"],
        [3, 5, "var(--dock-ct)"],
        [6, 4, "var(--dock-ce)"],
      ];
      for (const [start, len, color] of bars) {
        const row = el("div", { class: "uicpv-gantt-row" });
        row.appendChild(
          el("span", {
            class: "uicpv-gantt-bar",
            style: `left:${(start - 1) * (100 / 12)}%;width:${len * (100 / 12)}%;background:${color}`,
          }),
        );
        gantt.appendChild(row);
      }
      wrap.appendChild(gantt);
      break;
    }
    case "period-calendar": {
      const cal = el("div", { class: "uicpv-cal" });
      for (let i = 0; i < 35; i++) {
        const day = el("span", { class: "uicpv-cal-day" }, [String((i % 30) + 1)]);
        if (i >= 9 && i <= 13) day.classList.add("band-a");
        if (i >= 21 && i <= 24) day.classList.add("band-b");
        if (i === 16) day.classList.add("marked");
        cal.appendChild(day);
      }
      wrap.appendChild(cal);
      break;
    }
    case "table-editor": {
      const table = el("div", { class: "uicpv-table" });
      const head = el("div", { class: "uicpv-table-row head" });
      for (const c of ["", "A", "B", "C"]) head.appendChild(el("span", { class: "uicpv-table-cell" }, [c]));
      table.appendChild(head);
      for (const [r, values] of [
        ["1", ["Task", "Owner", "Sum"]],
        ["2", ["Design", "ana", "=SUM(B2:B4)"]],
      ] as [string, string[]][]) {
        const row = el("div", { class: "uicpv-table-row" });
        row.appendChild(el("span", { class: "uicpv-table-cell rowh" }, [r]));
        values.forEach((v, i) => {
          const cell = el("span", { class: "uicpv-table-cell" }, [v]);
          if (v.startsWith("=")) cell.classList.add("fx");
          if (i === 1 && r === "1") cell.classList.add("sel");
          row.appendChild(cell);
        });
        table.appendChild(row);
      }
      wrap.appendChild(table);
      break;
    }
    case "world-map": {
      const svg = `<svg viewBox="0 0 140 140" class="uicpv-svg" aria-hidden="true">
        <circle cx="70" cy="70" r="46" fill="var(--dock-bg-muted)" stroke="var(--dock-border)" stroke-width="1.4"/>
        <circle cx="70" cy="70" r="56" fill="none" stroke="var(--dock-ce)" stroke-width="1" stroke-dasharray="2 3" opacity="0.5"/>
        <path d="M52 52c4-6 12-8 18-5s9 10 5 15-2 12-9 13-13-3-14-10 0-10 0-13z" fill="var(--dock-ce)" opacity="0.45"/>
        <path d="M84 62c5-2 9 2 9 6s-4 8-8 7-6-5-5-8 2-4 4-5z" fill="var(--dock-ce)" opacity="0.4"/>
        <path d="M58 86c3-1 6 1 6 4s-3 6-6 5-4-4-3-6 2-2 3-3z" fill="var(--dock-ce)" opacity="0.4"/>
        <circle cx="88" cy="52" r="3.2" fill="var(--dock-ci)" stroke="var(--dock-card)" stroke-width="1.2"/>
      </svg>`;
      wrap.innerHTML = svg;
      break;
    }
    case "geo-lists": {
      const lists = el("div", { class: "uicpv-geo" });
      const data: [string, string[]][] = [
        ["Continents", ["Africa", "Asia", "Europe"]],
        ["Countries", ["Egypt", "Kenya", "Morocco"]],
        ["Regions", ["Cairo", "Alexandria", "Aswan"]],
      ];
      for (const [title, items] of data) {
        const list = el("div", { class: "uicpv-geo-list" });
        list.appendChild(el("span", { class: "uicpv-kb-title" }, [title]));
        items.forEach((item, i) => {
          const row = el("div", { class: "uicpv-geo-item" + (i === 0 ? " on" : "") }, [item]);
          list.appendChild(row);
        });
        lists.appendChild(list);
      }
      wrap.appendChild(lists);
      break;
    }
    default:
      wrap.appendChild(el("span", { class: "setting-desc" }, ["Preview"]));
      break;
  }
  box.appendChild(wrap);
  return mount(host, box);
}

/** The team app's reusable UI component registry (the UIManager's
 *  `uiComponents` provider → the settings panel's UI Components tab). */
export function createTeamUiComponents(settings: Settings): UiComponentInfo[] {
  return [
    {
      id: "docking",
      label: "Docking UI",
      subtitle: "The panel workspace — rows, columns, tabs and floating embeds with drag repositioning and split sliders",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="9.5" y1="4" x2="9.5" y2="20"/><line x1="9.5" y1="12" x2="21" y2="12"/><circle cx="6.2" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="6.2" cy="16" r="1" fill="currentColor" stroke="none"/></svg>`,
      settingsKeys: DOCKING_UI_SETTING_KEYS,
      buildPreview: (host) => buildDockingPreview(settings, host),
      // the docking surface is the WORKSPACE itself — excluded from the UI
      // Components list; its settings + preview live in the Docking tab
      isDockingSurface: true,
    },
    {
      id: "kanban",
      label: "Kanban Board",
      subtitle: "Drag-and-drop task cards across status columns with avatars and badges",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="5.4" height="16" rx="1.4"/><rect x="9.4" y="4" width="5.4" height="16" rx="1.4"/><rect x="15.8" y="4" width="5.4" height="16" rx="1.4"/><path d="M5.7 9h1M5.7 12h1M12 9h1M12 12h1M18.3 9h1" opacity="0.6"/></svg>`,
      settingsKeys: [],
      buildPreview: (host) => staticPreview("kanban", host),
    },
    {
      id: "gantt",
      label: "Gantt Chart",
      subtitle: "Day-ruler timeline with phase bands, bar drags and resize handles",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18" opacity="0.5"/><rect x="4" y="8" width="9" height="3.4" rx="1.2" fill="currentColor" stroke="none" opacity="0.85"/><rect x="8" y="13" width="10" height="3.4" rx="1.2" fill="currentColor" stroke="none" opacity="0.55"/><rect x="14" y="18" width="6" height="3.4" rx="1.2" fill="currentColor" stroke="none" opacity="0.35"/><path d="M9 3v18M15 3v18" opacity="0.25"/></svg>`,
      settingsKeys: [],
      buildPreview: (host) => staticPreview("gantt", host),
    },
    {
      id: "period-calendar",
      label: "Period Calendar",
      subtitle: "Month calendar with period bands, intersections, day icons and markers",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><rect x="5.6" y="12.6" width="8.4" height="6.4" rx="1.2" fill="currentColor" stroke="none" opacity="0.4"/><rect x="10.4" y="12.6" width="5" height="6.4" rx="1.2" fill="currentColor" stroke="none" opacity="0.22"/></svg>`,
      settingsKeys: [],
      buildPreview: (host) => staticPreview("period-calendar", host),
    },
    {
      id: "table-editor",
      label: "Table Editor",
      subtitle: "Excel-grade spreadsheet — range selection, merges, formulas and cell colors",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16M15 4v16"/><rect x="9.8" y="10.8" width="10" height="4.6" rx="1" fill="currentColor" stroke="none" opacity="0.3"/></svg>`,
      settingsKeys: [],
      buildPreview: (host) => staticPreview("table-editor", host),
    },
    {
      id: "world-map",
      label: "World Map Orb",
      subtitle: "Stylized globe instrument — wrap-around pan, rulers and location selection",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.4"/><path d="M3.6 12h16.8M12 3.6c2.6 2.4 2.6 14.4 0 16.8M12 3.6c-2.6 2.4-2.6 14.4 0 16.8"/><circle cx="15.8" cy="8.6" r="1.4" fill="currentColor" stroke="none"/></svg>`,
      settingsKeys: [],
      buildPreview: (host) => staticPreview("world-map", host),
    },
    {
      id: "geo-lists",
      label: "Geo Lists",
      subtitle: "Cascading region lists — continents, countries and provinces with counts",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="5.4" height="16" rx="1.4"/><rect x="9.4" y="4" width="5.4" height="16" rx="1.4"/><rect x="15.8" y="4" width="5.4" height="16" rx="1.4"/><path d="M4.4 8h2.6M10.8 8h2.6M17.2 8h2.6M4.4 11.4h2.6M10.8 11.4h2.6" opacity="0.6"/></svg>`,
      settingsKeys: [],
      buildPreview: (host) => staticPreview("geo-lists", host),
    },
  ];
}
