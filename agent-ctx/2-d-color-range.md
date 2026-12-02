# Task 2-d — ColorRange port (reusable-ui vanilla)

## What was done

Ported the original 1D color slider `ColorRange` (vanilla, from
`/tmp/my_ui_components_platform/src/lib/components/color-range/color-range.ts`)
into the project's reusable-UI package as the house-style mount function
`mountColorRange(ctx, host)`.

## Files

- **NEW** `shared/reusable-ui/vanilla/colors/color-range.ts`
  - `export function mountColorRange(ctx: ColorRangeContext, host: HTMLElement): () => void`
  - `export function formatRangeValue(mode: ColorRangeMode, value: number): string`
    (hue → `210°`, alpha → `0.80`, else `50%` — for the app ranges stack's
    value labels).
- **APPENDED** a `.col-range*` block to `shared/reusable-ui/vanilla/styles/color.css`
  (`.col-range` flex-center + touch-action none; `.col-range-canvas` display
  block / cursor pointer / touch-action none / border-radius 8px / outline
  none / `flex: none`; `:focus-visible` ring via `--board-accent`/`--dock-ci`).
  All existing blocks untouched (verified via git diff — additions only).

## Implementation notes (for later agents)

- **Stateless component**: no owned value. Every render reads
  `ctx.getMode() / getValue() / getBaseColor() / getResultColor() / getOptions()`.
  Subscribed to `onValueChange` + `onOptionsChange` → single `render()`.
- **Orientation**: horizontal unless the HOST is taller than wide
  (`host.clientHeight > host.clientWidth` → vertical; both orientations kept).
  The track's long dimension fills the host: `tLen = max(40, wrapper.clientWidth/-Height - 16)`
  (pad = 8); thickness = `max(6, round(options.thickness))`.
  The ResizeObserver observes the **host** (not the wrapper) — the wrapper's
  own size never changes when only the host's cross dimension changes, and
  the host 0-sized → laid-out transition must trigger the first render.
  Render is skipped while the host is 0-sized (both client dims 0).
- **Track cache** (the original `trackCache`): offscreen canvas keyed by
  `track-${mode}-${orientation}-${tLen}-${tThick}-${dpr}-${baseColor}`.
- **Gradients 1:1**: hue = 15°-step spectrum 0..360 (via domain-foundation
  `hsvToRgb({h, s:1, v:1})`); lightness AND contrast = `#000000` → base →
  `#ffffff` at 0/0.5/1; alpha = `rgba(base,0)` → `rgba(base,1)` over the 6px
  `#ffffff`/`#cccccc` checkerboard; rounded-rect clip `min(thickness/2, 6)`;
  `rgba(0,0,0,0.35)` lineWidth-1 border.
- **Thumb** drawn ON the canvas (no CustomButton overlay, per task):
  capsule — horizontal 10 × thickness+8, vertical thickness+8 × 10; halo
  `rgba(255,255,255,0.95)`, border `rgba(0,0,0,0.7)` lw 1.5; RESULT color
  center dot radius `min(w,h)/2 - 3` from `ctx.getResultColor()`.
- **Pointer 1:1**: pointerdown on the canvas → `setPointerCapture` + jump to
  the click fraction (`fractionToValue` via `COLOR_RANGE_SPEC`), pointermove
  drags, pointerup/pointercancel release. One coalescing token per gesture
  (`col-range-${Date.now()}-${random}`), passed on every setValue, cleared at
  gesture end. Pointers map through the last rendered layout
  (`getCanvasPoint` rect-scaling kept 1:1).
- **Keyboard 1:1**: Left/Down −step, Right/Up +step (Shift ×10), Home/End =
  min/max; steps from `COLOR_RANGE_SPEC[mode].step`; one fresh token per
  keypress (one keypress = one undo step).
- **a11y**: canvas is the focusable `role="slider"` (tabindex 0) with
  `aria-label` = `${mode} color range`, `aria-valuenow/min/max`, and
  `aria-valuetext` = `${mode} ${formatRangeValue(...)}` (e.g. `hue 210°`).

## Deliberate deviations from the original

1. No CustomButton thumb DOM overlay — thumb drawn on the canvas (task
   instruction), plus the result-color center dot.
2. `length`/`orientation` options replaced by host-driven fill + host aspect
   (the context contract only carries `thickness`).
3. Color math from `@shared/domain-foundation` (`hexToRgb`, `hsvToRgb`);
   invalid base color now yields black instead of the original's #4287f5
   fallback (the contract guarantees canonical `#rrggbb`).
4. CSS focus ring uses the house theme variable
   `var(--board-accent, var(--dock-ci, #d9ff66))` (= the original's
   rgba(217,255,102,0.55) CI green) — house CSS forbids hardcoded colors.
5. `.col-range-canvas { flex: none }` added so the flex wrapper never
   squeezes the fixed-geometry canvas.
6. Keyboard emits one `setValue` per keypress with a fresh token (the
   original emitted `input`+`change`; there is no event pair in the context).

## Verification

- `bunx tsc --noEmit`: **zero errors from my files** (pre-existing errors
  only in `examples/websocket/*` and `skills/image-edit/*`, untouched).
- `bun run lint`: **clean** — no warnings/errors at all.
- git diff confirms `color.css` only gained the appended block;
  `color-ranges.ts` shows a mode-only (chmod) change, no content edit.
