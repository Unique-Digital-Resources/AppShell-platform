# Task 2-a — Color Wheel faithful port (mountColorWheel)

Agent: color-wheel-porter (Task 2-a)
Date: 2025 (session task)

## What was done

Ported the original standalone `ColorWheelPicker`
(`/tmp/my_ui_components_platform/src/lib/components/color-wheel/color-wheel-picker.ts`)
1:1 into the project's reusable-UI package as the house-style mount function
`mountColorWheel(ctx, host)` returning a dispose function.

### Files touched (ONLY these)

1. `shared/reusable-ui/vanilla/colors/color-wheel.ts` — fully replaced
   (the old SV/SL dual-mode wheel with the mode button is gone).
2. `shared/reusable-ui/vanilla/styles/color.css` — replaced ONLY the
   `.col-wheel*` block (`.col-wheel`, `.col-wheel-canvas`,
   `.col-mode-btn(:hover)` — the mode button no longer exists). All other
   blocks (circle / ramp / ranges / grid / icon chooser) untouched.

### Ported 1:1

- Geometry: `innerR = size/2`, `wheelInnerR = innerR + spacing`,
  `wheelOuterR = wheelInnerR + thickness`, `total = wheelOuterR*2`,
  `cx = cy = total/2`; option clamps size >= 40, thickness >= 4, spacing >= 0.
- Hue wheel: conic gradient (start −π/2, 15° stops, even-odd annulus) with the
  720-half-degree-segment fallback; cached per `wheel-${total}-${dpr}`.
- Inner shapes, all cached per shape+total+dpr+hue+rotation:
  - triangle: per-pixel barycentric renderer with 2×2 supersampling
    (V = α+β, S = β/V; vertices A top / B bottom-right / C bottom-left),
    composited via temp canvas + drawImage;
  - square: inscribed square (side = innerR·√2), 3 stacked gradient layers,
    rotated when `rotateShape`;
  - disk: the same 3 layers over the circumscribing square clipped to the
    circle, rotated when `rotateShape`;
  - none: solid current-color disc, no inner marker.
- `getShapeRotation`: triangle `hueRad − 120°`, square/disk `hueRad − 45°`.
- Markers: hue marker on the ring mid-radius (markerR = clamp(thickness/2−1,
  4, 9), white halo lw 2.5 / dark ring lw 1 / pure-hue dot); inner marker
  (r 7, halo lw 3, ring lw 1.5, selected-color dot r 3.5); positions from the
  original `getInnerMarkerPosition` math (square / disk-constrained /
  barycentric).
- Interaction: pointerdown/move/up + pointercancel with setPointerCapture,
  ring hit-test `wheelInnerR−1 .. wheelOuterR+1` vs inner `<= innerR`,
  `updateHueFromPoint` via `atan2(dx, −dy)` degrees (0 top, clockwise),
  `updateInnerFromPoint` per shape (un-rotate then map; triangle clamps to
  the nearest edge via normalized barycentric).
- Keyboard on the focusable canvas (tabindex 0, role application, aria-label,
  aria-valuetext `Hue {h}°, {hex}`): Left/Right = hue −/+ (Ctrl = saturation,
  Shift = ×10), Up/Down = value +/− (hue when shape "none"), Home/End = hue
  0/360; handled keys preventDefault + stopPropagation.
- rAF-scheduled renders with the scheduleRender guard; ResizeObserver on the
  wrapper.

### Context-contract adaptation (per the task's house rules)

- Color: read `ctx.getColor()`, write `ctx.setColor(hex, token)`; ONE
  coalesce token `"col-wheel-" + Date.now() + "-" + random` minted at
  pointerdown, passed on every setColor of that gesture, cleared at
  pointerup/pointercancel.
- Options: read `ctx.getOptions()` (clamped like the original constructor;
  original defaults: triangle / 180 / 24 / 8 / rotate=false when absent),
  subscribe `ctx.onOptionsChange` → re-read + updateCanvasSize + invalidate
  caches + re-render.
- Color math via `@shared/domain-foundation` (`hexToHsv`, `hsvToHex`,
  `hsvToRgb`); the project's `Hsv.s/.v` are 0..1 fractions (the original's
  0..100 percentages are converted at the boundaries).
- Dock-aware sizing: backing store = total×dpr with the dpr transform
  (original behavior); each render sets `canvas.style.width/height` to
  `min(total, wrapper.clientWidth, wrapper.clientHeight)` and skips entirely
  when the dock isn't laid out (clientWidth/Height <= 0). Pointer math scales
  through getBoundingClientRect (original `getCanvasPoint`).
- DOM built with `el`/`applyStyles` from `../docking/dom`; all CSS lives in
  `styles/color.css` (no style injection).
- Dispose: unsubscribes, removes all listeners, releases pointer capture,
  disconnects the observer, drops caches, `host.replaceChildren()`;
  `destroyed` flag guards every render/handler.

## Deliberate deviations (all intentional, reported)

1. **Mount signature**: `ctx: ColorEditorContext & Partial<ColorOptionsContext<ColorWheelOptions>>`
   instead of strict `ColorWheelContext`. Reason: the CURRENT app call site
   (`application/frontend/colors-panel.ts:236`, a file this task must not
   touch) passes a plain `ColorEditorContext` — a strict signature would
   break `tsc` project-wide today. The intersection accepts a full
   `ColorWheelContext` (forward-compatible with the app-side wiring task) and
   falls back to the original constructor defaults when the options half is
   missing.
2. **drawBarycentric composite**: `drawImage(temp, minX, minY, cssW, cssH)`
   (4-arg) instead of the original's 2-arg `drawImage(temp, minX, minY)`.
   The 2-arg form sizes the destination by the image's *pixel* dimensions in
   user units, which inflates the triangle by dpr× on high-DPI screens
   (identical output at dpr = 1). The 4-arg form implements the original's
   documented intent ("drawImage respects the dpr transform").
3. **Home/End keys**: implemented as `setHue(0)` / `setHue(360)` instead of
   the original's literal `adjustHue(±360)` — modulo 360 those are no-ops in
   the original; the task spec explicitly requires "Home/End = hue 0/360".
   (360 normalizes to 0 through the hex round-trip — both land on red-top.)
4. **Keyboard writes carry no explicit coalesce token** (only pointer
   gestures mint one, per the task rule); the app's editor bridge already
   coalesces token-less bursts for 600 ms (house discipline).
5. Minor robustness, no behavioral change: cache contexts are re-fetched if
   `getContext("2d")` ever returned null (the original would crash); explicit
   cache invalidation on hue changes is covered by the cache keys (which
   include hue); `updateAria` runs inside render so external color changes
   (selection, undo) also refresh the aria text.

## Verification

- `bunx tsc --noEmit`: project output identical to the pre-change baseline —
  only PRE-EXISTING errors in untouched files (`examples/websocket/*` missing
  socket.io modules; `skills/image-edit/scripts/image-edit.ts` SDK type
  mismatch). Zero errors from the touched files.
- `bun run lint`: clean, no warnings/errors.
- Dev server (`dev.log`): `/app` route (which bundles this module via
  targets/web/bootstrap → web-application → colors-panel) recompiled 200 OK,
  no errors.
- Throwaway math invariant script (in /tmp, deleted; NOT project test code):
  hex↔hsv round trips, hue mapping angles (top 0 / right 90 / bottom 180 /
  left 270), and the triangle barycentric inverse↔forward round trip all
  pass against the project's color math.

## Notes for later tasks in this session

- The app currently mounts the wheel with a bare `ColorEditorContext`, so it
  renders with the original defaults (triangle, size 180, thickness 24,
  spacing 8, rotateShape false). The app-side settings task should pass the
  full `ColorWheelContext` (`getOptions` + `onOptionsChange`) — the component
  is ready and re-renders live on option changes.
- Natural wheel size with defaults is 248×248 CSS px; the component shrinks
  to fit its host cell (display = min(total, host box)) and never grows
  beyond the natural size.
