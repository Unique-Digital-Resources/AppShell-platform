/**
 * Application Composition — Headless Smoke Test
 * ===============================================
 * Verification script for the application layer: builds the FULL web
 * application via `createWebApplication()` and exercises the contracts
 * without a browser (under bun, LocalStorageBackend falls back to memory
 * automatically — docs/02 §6.4 platform independence makes this possible).
 *
 * Run:  bun application/composition/smoke-test.ts
 *
 * This file is a verification harness only — it is not imported by the
 * runtime and contains no framework or DOM usage.
 *
 * Architecture position: application/composition (verification harness).
 * Spec: docs/02-formal-architecture-specification.md §16 (Headless Operation
 * and Embedding), §18 (UI Integration Contract).
 */

import type { DockNode } from "@shared/domain-foundation";
import { createWebApplication } from "./web-application";

let passed = 0;
const failures: string[] = [];

function assert(cond: boolean, label: string): void {
  if (cond) {
    passed += 1;
    console.log(`  ok: ${label}`);
  } else {
    failures.push(label);
    console.error(`FAIL: ${label}`);
  }
}

/** Check whether a dock label exists anywhere in the tree. */
function hasLabel(root: DockNode, label: string): boolean {
  if (root.type === "panel") return root.label === label;
  switch (root.type) {
    case "row":
    case "col":
    case "tabs":
      return root.children.some((c) => hasLabel(c, label));
    case "embed":
      return (
        (root.centerNode != null && hasLabel(root.centerNode, label)) ||
        Object.values(root.zones).some((z) => z !== null && hasLabel(z, label)) ||
        root.floats.some((f) => hasLabel(f.node, label))
      );
  }
}

/** First dock id carrying `label` (null when absent) — seed ids resolved by
 *  LABEL, never by hardcoding the compact parser's numbering. */
function dockIdOf(root: DockNode, label: string): string | null {
  if (root.type === "panel") return root.label === label ? root.id : null;
  switch (root.type) {
    case "row":
    case "col":
    case "tabs":
      for (const c of root.children) {
        const found = dockIdOf(c, label);
        if (found != null) return found;
      }
      return null;
    case "embed":
      if (root.centerNode) {
        const found = dockIdOf(root.centerNode, label);
        if (found != null) return found;
      }
      for (const z of Object.values(root.zones)) {
        if (z !== null) {
          const found = dockIdOf(z, label);
          if (found != null) return found;
        }
      }
      for (const f of root.floats) {
        const found = dockIdOf(f.node, label);
        if (found != null) return found;
      }
      return null;
  }
}

console.log("== application layer smoke test (headless, bun) ==");

const app = createWebApplication();
const { ui, domain, engine, themes } = app;

// ---------------------------------------------------------------- seed layout
console.log("-- seed layout");
/** The seed's next dock id (resetLayout must restore exactly this). */
const seedNextId = ui.getNextId();
assert(ui.getLayout().type === "col", "seed root is a col");
assert(
  seedNextId === 22,
  `seed nextId === 22 (got ${seedNextId})`,
);
assert(
  hasLabel(ui.getLayout(), "Animation") &&
    hasLabel(ui.getLayout(), "Board") &&
    hasLabel(ui.getLayout(), "Layers") &&
    hasLabel(ui.getLayout(), "Scene Tree") &&
    hasLabel(ui.getLayout(), "3D Viewport") &&
    hasLabel(ui.getLayout(), "Color Wheel") &&
    hasLabel(ui.getLayout(), "Color Fills") &&
    hasLabel(ui.getLayout(), "Color Circle") &&
    hasLabel(ui.getLayout(), "Graph"),
  "seed contains Animation/Board/Layers/Scene Tree/3D Viewport/Graph + the color tools",
);
assert(ui.engineInfo().isDirty === false, "fresh application is not dirty");
assert(ui.engineInfo().runtimeState === "running", "engine runtime state is running");

// ------------------------------------------------- add-panel (command pipeline)
console.log("-- docking.add-panel via executeCommand");
ui.executeCommand("docking.add-panel", { label: "Test", contentType: "chart" });
assert(hasLabel(ui.getLayout(), "Test"), "layout contains the added panel");
assert(ui.getNextId() > seedNextId, `nextId advanced (got ${ui.getNextId()})`);
assert(ui.getToast()?.label === "added Test", `add toast (got ${ui.getToast()?.label})`);
assert(domain.isDirty(), "application is dirty after add");

// ---------------------------------------------------------------- undo / redo
console.log("-- undo / redo");
ui.undo();
assert(!hasLabel(ui.getLayout(), "Test"), "undo removed the added panel");
assert(domain.canRedo(), "redo available after undo");
ui.redo();
assert(hasLabel(ui.getLayout(), "Test"), "redo restored the added panel");

// ---------------------------------------------------------------- dispatchDrop
console.log("-- add-dock commands (context-menu Layout options)");
// explicit target (the right-clicked dock) → insert beside it; labels
// auto-uniquify against the panels already in the layout
ui.executeCommand("docking.add-layers", { targetId: "d6" });
assert(hasLabel(ui.getLayout(), "Layers 2"), "add-layers docked a second Layers panel beside the target");
ui.executeCommand("docking.add-board", { targetId: "d6" });
assert(hasLabel(ui.getLayout(), "Board 2"), "add-board docked a second Board panel");
// no explicit target → focused dock (none) → root's last child
ui.executeCommand("docking.add-node-graph");
assert(hasLabel(ui.getLayout(), "Nodes Graph"), "add-node-graph docked a graph panel (fallback targeting)");
ui.undo();
assert(!hasLabel(ui.getLayout(), "Nodes Graph"), "undo removed the added graph panel");
ui.undo();
assert(!hasLabel(ui.getLayout(), "Board 2"), "undo removed the added board panel");

console.log("-- dispatchDrop (insert + rejected)");
ui.resetLayout();
assert(hasLabel(ui.getLayout(), "Layers") && ui.getNextId() === seedNextId, "resetLayout restored the seed");
// resolve seed dock ids BY LABEL (the compact parser issues ids top-down,
// but the exact numbering follows the seed layout)
const layersId = dockIdOf(ui.getLayout(), "Layers");
const animationId = dockIdOf(ui.getLayout(), "Animation");
assert(layersId != null && animationId != null, "resolved the Layers + Animation seed ids");
ui.dispatchDrop(layersId!, animationId!, "right", "insert");
assert(ui.getToast()?.label === "insert → right", `insert toast (got ${ui.getToast()?.label})`);
assert(ui.getToast()?.mode === "insert", "insert toast mode is insert");
const afterDrop = ui.getLayout();
// the source (Layers) now sits directly beside the target (Animation)
// inside the same wrapped row
const besideRow = afterDrop.type === "col"
  ? afterDrop.children.find((c) => c.type === "row" && (c as { children?: Array<{ label?: string }> }).children?.some((k) => k.label === "Animation"))
  : null;
assert(
  besideRow != null && (besideRow as { children: Array<{ label?: string }> }).children.some((k) => k.label === "Layers"),
  "insert moved the source beside the target (wrapped in a row)",
);
ui.dispatchDrop(layersId!, layersId!, "right", "insert"); // source === target → rejected
assert(ui.getToast()?.label === "rejected: IneligibleDock", `rejected toast (got ${ui.getToast()?.label})`);

// ---------------------------------------------------------------- import / export
console.log("-- importLayout / exportLayout");
const importErr = ui.importLayout('col { panel "A" chart }');
assert(importErr === null, `importLayout returned null (got ${importErr})`);
assert(
  ui.exportLayout().includes('panel "A" chart'),
  `export contains 'panel "A" chart' (got:\n${ui.exportLayout()})`,
);
assert(ui.getToast()?.label === "tree imported", "tree imported toast");
assert(ui.engineInfo().isDirty === false, "import + markSaved clears dirty");
const badImport = ui.importLayout("this is not a tree");
assert(typeof badImport === "string" && badImport.length > 0, `invalid import returns an error message (got ${badImport})`);

// ---------------------------------------------------------------- selection
console.log("-- toggleSelect / rangeSelect / clearSelection");
assert(ui.importLayout('col { panel "A" chart panel "B" table panel "C" text }') === null, "flat 3-panel layout imported");
ui.toggleSelect("d2");
assert(ui.getSelectedIds().size === 1 && ui.getSelectedIds().has("d2"), "toggleSelect selects d2");
ui.toggleSelect("d3");
assert(ui.getSelectedIds().size === 2, "toggleSelect adds d3");
ui.rangeSelect("d4");
assert(ui.getSelectedIds().size === 3, `rangeSelect extends to d4 (got ${ui.getSelectedIds().size})`);
ui.clearSelection();
assert(ui.getSelectedIds().size === 0, "clearSelection empties the selection");

// ------------------------------------- tabs commands (new registered commands)
console.log("-- tabs commands (set-active-tab / set-bar-side / reorder-tab / combine-tabs)");
assert(ui.importLayout('tabs "T" top { panel "A" chart panel "B" table }') === null, "tabs layout imported");
ui.setActiveTab("d1", 1);
ui.setTabBarSide("d1", "left");
ui.reorderTab("d1", 0, 1);
let out = ui.exportLayout();
assert(out.includes('tabs "T" left'), `bar side applied (got:\n${out})`);
assert(out.indexOf('panel "B" table') < out.indexOf('panel "A" chart'), "tab reorder swapped A/B");
assert(
  ui.importLayout('tabs "P" top { tabs "C" top { panel "A" chart panel "B" table } panel "D" text }') === null,
  "nested tabs layout imported",
);
ui.combineTabs("d2");
out = ui.exportLayout();
assert(!out.includes('tabs "C"'), `child tabs group merged away (got:\n${out})`);
assert(
  out.includes('panel "D" text') && out.includes('panel "A" chart') && out.includes('panel "B" table'),
  "child tabs spliced into the parent group",
);
assert(ui.getToast()?.label === "combined tabs", "combined tabs toast");

// ---------------------------------------------------------------- settings roundtrip
console.log("-- settings writer/reader roundtrip");
ui.settingsWriter().set("ui.density", "compact");
assert(ui.settings().getString("ui.density", "normal") === "compact", "settings set/get roundtrip");
assert(app.settings.get("ui.density", "normal" as string) === "compact", "Settings service sees the same value");
assert(ui.settingsSnapshot()["ui.density"] === "compact", "snapshot reflects the change");
assert(ui.settingsDefinitions().length === 46, `46 setting definitions (got ${ui.settingsDefinitions().length})`);
assert(
  ui.settingsDefinitions().some((d) => d.name === "ui.theme_id" && d.default === "midnight"),
  "definitions expose name/description/default",
);

// ---------------------------------------------------------------- themes
console.log("-- themes");
ui.executeCommand("app.set-theme", { themeId: "graphite" });
assert(ui.activeThemeId() === "graphite", "app.set-theme command switches the theme");
assert(themes.activeId === "graphite", "registry active id updated");
ui.setTheme("paper");
assert(ui.activeThemeId() === "paper", "ui.setTheme('paper') switches the active theme");
assert(app.settings.get("ui.theme_id", "midnight" as string) === "paper", "theme persisted to settings");
assert(ui.getToast()?.label === "theme: Paper", `theme toast (got ${ui.getToast()?.label})`);
assert(ui.themes().length === 4, `4 themes exposed (got ${ui.themes().length})`);

// ------------------------------------------------- shell surfaces + subscriptions
console.log("-- shell surfaces (commands / shortcuts / engine info / open state)");
const commands = ui.commands();
assert(commands.length === 181, `181 commands registered (got ${commands.length})`);
assert(commands.some((c) => c.id === "docking.add-layers"), "add-dock command docking.add-layers registered");
assert(commands.some((c) => c.id === "docking.add-node-graph"), "add-dock command docking.add-node-graph registered");
assert(commands.some((c) => c.id === "docking.add-color-wheel"), "add-dock command docking.add-color-wheel registered");
assert(commands.some((c) => c.id === "docking.add-color-circle"), "add-dock command docking.add-color-circle registered");
assert(commands.some((c) => c.id === "docking.add-color-fills"), "add-dock command docking.add-color-fills registered");
assert(!commands.some((c) => c.id === "docking.add-color-ramp"), "the standalone color-ramp dock command is gone (the fills dock owns it)");
assert(!commands.some((c) => c.id === "docking.add-color-ranges"), "the standalone color-ranges dock command is gone (the fills dock owns it)");
assert(commands.some((c) => c.id === "colors.set-gradient"), "gradient command colors.set-gradient registered");
assert(commands.some((c) => c.id === "docking.reorder-tab"), "new command docking.reorder-tab registered");
assert(commands.some((c) => c.id === "docking.combine-tabs"), "new command docking.combine-tabs registered");
assert(commands.some((c) => c.id === "docking.set-bar-side"), "new command docking.set-bar-side registered");
assert(commands.some((c) => c.id === "timeline.toggle-play"), "timeline command registered");
assert(commands.some((c) => c.id === "board.add-circle"), "board command registered");
assert(commands.some((c) => c.id === "layers.group-selected"), "layers command registered");
assert(commands.some((c) => c.id === "document.export"), "document command registered");
assert(
  commands.some((c) => c.id === "board.add-circle" && c.context === "board"),
  "board command carries its content context",
);
assert(
  commands.some((c) => c.id === "timeline.toggle-play" && c.context === "track-editor"),
  "timeline command carries its content context",
);
const paletteCmd = commands.find((c) => c.id === "app.command-palette.open");
assert(paletteCmd?.shortcut === "Ctrl+K", `palette shortcut chord (got ${paletteCmd?.shortcut})`);
assert(commands[0].category.localeCompare(commands[commands.length - 1].category) <= 0, "commands sorted by category");
const bindings = ui.shortcutBindings();
assert(bindings.length === 18, `18 default shortcut bindings (got ${bindings.length})`);
assert(bindings.some((b) => b.commandId === "app.undo" && b.chord.ctrl && b.chord.key === "z"), "Ctrl+Z bound to app.undo");
const info = ui.engineInfo();
assert(
  info.commandCount === 181 && info.themeCount === 4 && info.shortcutCount === 18,
  `engineInfo counts (cmd=${info.commandCount} theme=${info.themeCount} sc=${info.shortcutCount})`,
);
assert(info.historyCount > 0 && info.canUndo, "history recorded entries and can undo");
ui.executeCommand("app.command-palette.open");
assert(ui.isPaletteOpen(), "app.command-palette.open event opens the palette");
ui.executeCommand("app.settings.open");
assert(ui.isSettingsOpen() && !ui.isPaletteOpen(), "settings open closes the palette (mutual exclusion)");

console.log("-- listener subscriptions");
assert(ui.importLayout('col { panel "X" chart panel "Y" table }') === null, "flat layout re-imported for listener checks");
let layoutChanges = 0;
let uiStateChanges = 0;
let stateChanges = 0;
let settingsChanges = 0;
const unsubs = [
  ui.onLayoutChange(() => { layoutChanges += 1; }),
  ui.onUiStateChange(() => { uiStateChanges += 1; }),
  ui.onStateChange(() => { stateChanges += 1; }),
  ui.view().onSettingsChange(() => { settingsChanges += 1; }),
];
ui.addPanel("Listener", "table");
assert(layoutChanges >= 1, `onLayoutChange fired for a structural change (got ${layoutChanges})`);
assert(uiStateChanges >= 1, `onUiStateChange fired for toast/selection updates (got ${uiStateChanges})`);
ui.setPaletteOpen(false);
assert(stateChanges >= 1, `onStateChange fired for shell state (got ${stateChanges})`);
ui.settingsWriter().set("ui.density", "normal");
assert(settingsChanges >= 1, `onSettingsChange fired for settings changes (got ${settingsChanges})`);
for (const u of unsubs) u();
const layoutBefore = layoutChanges;
ui.addPanel("Unsub", "text");
assert(layoutChanges === layoutBefore, "unsubscribed listeners no longer fire");

// ------------------------------------------------- gradient fills (color ramp)
console.log("-- gradient fills (the color ramp's domain path)");
{
  const doc = app.doc;
  const layers = app.layers;
  // select the Circle layer (ly2)
  layers.mutate((s: { selectedIds: string[] }) => { s.selectedIds = ["ly2"]; });
  assert(doc.singleSelectedLayerId() === "ly2", "single selection resolves the layer");
  assert(doc.selectedShapeGradient("ly2") == null, "the seeded shape starts solid");
  // convert to a gradient via the command route (the ramp's add-stop path)
  ui.executeCommand("colors.set-gradient", {
    stops: [
      { position: 0, color: "#ff4d4d" },
      { position: 0.5, color: "#d9ff66" },
      { position: 1, color: "#4dc7ff" },
    ],
  });
  const stops = doc.selectedShapeGradient("ly2");
  assert(stops != null && stops.length === 3, "colors.set-gradient wrote a 3-stop gradient");
  assert(stops != null && stops[0].color === "#ff4d4d" && stops[2].color === "#4dc7ff", "stop colors normalized + ordered");
  // activate the middle stop + write the current color into it
  ui.executeCommand("colors.activate-stop", { index: 1 });
  ui.executeCommand("colors.set-current", { color: "#800080", coalesce: "smoke-token" });
  const after = doc.selectedShapeGradient("ly2");
  assert(after != null && after[1].color === "#800080", "the ACTIVE stop's color changed (the current color wrote into it)");
  // one undo undoes the stop-color write (coalesced SetItems)
  ui.undo();
  const undone = doc.selectedShapeGradient("ly2");
  assert(undone != null && undone[1].color === "#d9ff66", "undo restored the active stop's color");
  // back to solid in ONE transaction
  ui.executeCommand("colors.set-solid");
  assert(doc.selectedShapeGradient("ly2") == null, "colors.set-solid cleared the gradient");
  // the [layers] document section round-trips the gradient modifier
  ui.executeCommand("colors.set-gradient", { stops: [{ position: 0, color: "#123456" }, { position: 1, color: "#654321" }] });
  const exported = doc.exportDocument();
  assert(exported.includes("grad 2"), "the document text carries the gradient modifier");
  assert(doc.selectedShapeGradient("ly2") != null, "the gradient re-parsed through the document pipeline");
}

// ---------------------------------------------------------------- dispose
console.log("-- dispose");
const signalSubsBefore = domain.signalBus.subscriberCount;
const eventSubsBefore = engine.eventBus.handlerCount;
app.dispose();
assert(domain.signalBus.subscriberCount === 0, `signal subscriptions removed (before=${signalSubsBefore})`);
assert(engine.eventBus.handlerCount === 0, `event subscriptions removed (before=${eventSubsBefore})`);
let threw = false;
try {
  // post-dispose calls must be inert, never throw
  ui.undo();
  ui.redo();
  ui.executeCommand("docking.add-panel", { label: "AfterDispose", contentType: "text" });
  ui.dispatchDrop("d1", "d2", "right", "insert");
  ui.showToast("after dispose", "insert");
  ui.setPaletteOpen(true);
  ui.setTheme("carmine");
} catch (e) {
  threw = true;
  console.error("post-dispose throw:", e);
}
assert(!threw, "post-dispose calls do not throw");

console.log("== ==");
console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.error("FAILURES:\n  - " + failures.join("\n  - "));
  throw new Error(`smoke test failed: ${failures.length} assertion(s)`);
}
