# Task 2-b — ColorCircle + harmony engine port (reusable-ui)

## Scope (files touched — nothing else)

1. `shared/reusable-ui/vanilla/colors/harmony.ts` (NEW) — 1:1 port of the
   original `harmony-engine.ts`: `BUILT_IN_RULES`, `BUILT_IN_RULE_ORDER`,
   `getRule`, `getAllRules`, `defineCustomRule`, `removeCustomRule`,
   `getCustomRules`, `generateHues`, `defaultSaturations`,
   `defaultLightnesses`, `wrapHue`, `hueDelta`, `isConstrained`,
   `HarmonyDefinition`. Rule-id type is `HarmonyRuleId =
   CircleHarmony | (string & {})` (context's `CircleHarmony` widened only
   to admit `defineCustomRule`'s "custom-*" ids; built-in literal
   autocomplete kept). `BASE_OFFSET_INDEX` omitted (unused, not requested).
2. `shared/reusable-ui/vanilla/colors/color-circle.ts` (REPLACED) — 1:1
   port of the original Adobe-Color-style `ColorCircle` as
   `mountColorCircle(ctx: ColorCircleContext, host, onReady?)` returning a
   dispose function. Rendering/harmony/markers/links/grid/snapping/locks/
   add/remove/keyboard all match the original (verified line-by-line
   against the source at
   /tmp/my_ui_components_platform/src/lib/components/color-circle/).
3. `shared/reusable-ui/vanilla/styles/color.css` — only the `.col-circle*`
   block replaced (wrapper: 100%/flex-center/touch-action/min-height 0;
   canvas: block/cursor pointer/touch-action/outline none; focus-visible
   lemon ring). Every other block untouched.

## Binding model implementation

- Base entry mirrors `ctx.getColor()` via `syncBaseFromColor()` — HSL
  boundary conversion (project s/l 0..1 → internal sat 0..1, lightness
  ×100). Called: mount, every `onColorChange` (no rotation of others),
  harmony rebuild, base-removal promotion.
- Base drag: original rotate-non-locked + proportional saturation scaling,
  then `ctx.setColor(hslToHex(...), token)` with lightness kept; ONE token
  per gesture minted at pointerdown
  (`col-circle-{Date.now()}-{rand36}`), passed on every write.
- Non-base drag: component-local only (no setColor).
- Keyboard: original rotation semantics; when the base moved its new hue
  is written with a 600 ms burst token (house discipline, like
  color-ranges). Locked base → no write (hue unchanged ⇒ no-op guard).
- Options via `ctx.getOptions()` (size ≥ 80, gridDivisions ≥ 2 clamped);
  `onOptionsChange` → harmony change rebuilds palette from the rule
  preserving the base hue (original setHarmony) then re-mirrors the base
  from the color; other changes re-render (disk cache re-keys by display
  size × DPR automatically).
- Palette state (ids/hues/sats/lights/locks/baseIndex) is component-local;
  `nextColorId` is module-level like the original.

## Actions surface (`onReady(actions)`)

`addColor()` (base+30°, sat 1.0, inserted after base — original
addColor(baseIndex+1)), `addColorOnLine(i)` (same hue, sat×0.5, insert
i+1), `removeColor(i)` (min 1; base removal promotes middle — see
deviation 2), `toggleLock(i)`, `getEntries()` (hex via domain `hslToHex`),
`rules()` (getAllRules → {id,label}).

## Deliberate deviations from the original (all adaptation-driven)

1. Options/event API replaced by the context contract (no `on/off` emits —
   the app pulls via actions).
2. `removeColor(base)` promotes the middle entry then syncs it from the
   current color (mirror invariant); NO setColor — removing a palette
   entry must not change the current color.
3. `scheduleRender` rAF-dedupe flag (house board-view pattern; original
   queued one rAF per call).
4. Dock-aware display: canvas CSS/backing = `display =
   min(total, wrapper.clientWidth/Height)`; drawing under
   `g.scale(display/total)`; render skipped while the dock is 0-sized;
   pointer math unchanged (rect-based scale maps display → logical total).
5. Original's `options.baseHue` bookkeeping dropped (the base IS the color).
6. Canvas marker/painting uses the ported local `hsvToRgb`/`hslToHsv`
   (allowed by house rule 2); hex OUTPUT (`getEntries`, setColor) uses
   domain `hexToHsl`/`hslToHex`. Verified: 300k random colors —
   hexToHsl→hslToHex round-trip exact (base chip == current color) and
   domain path == original hsl→hsv→rgb→hex path (0 diffs).

## KNOWN TRANSITIONAL STATE (for the follow-up app task)

`application/frontend/colors-panel.ts:237` still calls
`mountColorCircle(editorContext, circleHost)` with the OLD
`ColorEditorContext` → TS2345 (missing getOptions/onOptionsChange) and a
runtime throw when a colors panel mounts. Out of 2-b's file scope. The app
task must: build a `ColorCircleContext` (editor context + options from the
settings store: harmony/size/snapping/gridMode/gridDivisions/
showHarmonyLinks), use the `onReady` actions for the harmony picker +
palette chips row (getEntries/addColor/addColorOnLine/removeColor/
toggleLock/rules), and give `.clp-ed-circle` a definite height (the
wrapper is now 100%×100% flex-center, dock-aware).

## Verification (from /home/z/my-project)

- `bunx tsc --noEmit`: the two new/ported files add ZERO errors. Only new
  project error is the transitional colors-panel.ts one above; the
  examples/ + skills/ errors are the pre-existing baseline.
- `bun run lint`: clean (no output, exit 0).
- Headless engine test (bun): all harmony checks pass (rules, order,
  hues/sats/lights defaults incl. wrap/delta/custom-registry lifecycle).
- dev.log: server healthy, `/` and `/app` compile + serve 200.
