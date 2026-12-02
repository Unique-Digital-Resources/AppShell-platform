/**
 * Reusable UI (vanilla) — Spinner Input (the custom number box)
 * =============================================================
 * The SPINNER INPUT: the custom replacement for the browser's native
 * `<input type="number">` — a themed text field with a twin of tick buttons
 * (up/down). A click TICKS the value by the step; HOLDING a button spins
 * CONTINUOUSLY (a 350 ms start delay, then an interval that accelerates from
 * 110 ms down to 40 ms — the longer you hold, the faster it spins). The field
 * itself stays typeable: digits, minus and the locale decimal point parse on
 * commit (Enter / blur), invalid text snaps back to the last value. The
 * keyboard ticks too (ArrowUp/ArrowDown ±step, Shift ×10); the wheel over the
 * control ticks as well.
 *
 * The component owns NO value state: the context reads and writes it (the
 * house contract) — the same shape the settings rows and the color-range
 * number boxes use, so this atom drops in wherever the native number input
 * stood.
 *
 * Architecture position: shared/reusable-ui/vanilla/controls (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/docking.css";
import "./controls.css";
import { el } from "../docking/dom";

/* ------------------------------------------------------------------ */
/* Contract                                                           */
/* ------------------------------------------------------------------ */

/** The spinner's numeric bounds + resolution. */
export interface SpinnerOptions {
  min: number;
  max: number;
  /** One tick of the buttons / arrows (default 1). */
  step: number;
  /** Fractional digits to display (default 0 — integers). */
  decimals?: number;
  /** The field's CSS width (default "64px"). */
  width?: string;
  /** An aria label for the field. */
  label?: string;
  /** Render darkened + inert (the settings panel's DELAYED rows). */
  disabled?: boolean;
}

/** The spinner context — the embedding owns the value. */
export interface SpinnerContext {
  getValue(): number;
  onValueChange(cb: () => void): () => void;
  setValue(value: number): void;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

/** Format a value with the given decimals (default 0). */
const formatValue = (value: number, decimals: number): string =>
  value.toFixed(decimals);

/** Parse user text into a finite number (null when unparseable). */
function parseText(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

/* ------------------------------------------------------------------ */
/* Mount                                                              */
/* ------------------------------------------------------------------ */

/**
 * Mount the spinner input into `host`. Returns a dispose function that
 * stops every timer and removes every listener.
 */
export function mountSpinner(
  ctx: SpinnerContext,
  host: HTMLElement,
  options: SpinnerOptions,
): () => void {
  let destroyed = false;
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, fn: (event: Event) => void): void => {
    target.addEventListener(type, fn);
    cleanups.push(() => target.removeEventListener(type, fn));
  };

  const step = options.step > 0 ? options.step : 1;
  const decimals = options.decimals ?? 0;

  /* ---- DOM ---- */

  const field = el("input", {
    class: "ctl-spinner-field",
    type: "text",
    inputmode: "decimal",
    "aria-label": options.label ?? "Value",
    autocomplete: "off",
    spellcheck: "false",
  }) as HTMLInputElement;
  if (options.width) field.style.width = options.width;

  const up = el("button", {
    class: "ctl-spinner-btn ctl-spinner-btn--up",
    type: "button",
    tabindex: "-1",
    "aria-label": "Increase",
  }, ["▲"]) as HTMLButtonElement;
  const down = el("button", {
    class: "ctl-spinner-btn ctl-spinner-btn--down",
    type: "button",
    tabindex: "-1",
    "aria-label": "Decrease",
  }, ["▼"]) as HTMLButtonElement;

  const root = el("div", { class: "ctl-spinner", role: "group" }, [field, up, down]);
  if (options.disabled) root.classList.add("is-disabled");
  host.replaceChildren(root);
  field.setAttribute("aria-valuemin", String(options.min));
  field.setAttribute("aria-valuemax", String(options.max));

  /** Paint the field text (never fighting the focused, edited text). */
  const paint = (): void => {
    if (destroyed) return;
    if (document.activeElement !== field) {
      field.value = formatValue(ctx.getValue(), decimals);
    }
    field.setAttribute("aria-valuenow", String(ctx.getValue()));
  };

  const tick = (direction: 1 | -1, multiplier: number): void => {
    if (options.disabled) return;
    const next = clamp(
      ctx.getValue() + direction * step * multiplier,
      options.min,
      options.max,
    );
    ctx.setValue(next);
  };

  /* ---- continuous spinning (hold a tick button) ---- */

  interface SpinSession {
    timeout: number | undefined;
    interval: number | undefined;
    speed: number;
  }
  let spin: SpinSession | null = null;

  const stopSpin = (): void => {
    if (!spin) return;
    if (spin.timeout !== undefined) window.clearTimeout(spin.timeout);
    if (spin.interval !== undefined) window.clearInterval(spin.interval);
    spin = null;
  };

  const startSpin = (direction: 1 | -1): void => {
    stopSpin();
    tick(direction, 1); // the immediate first tick
    const session: SpinSession = { timeout: undefined, interval: undefined, speed: 110 };
    spin = session;
    session.timeout = window.setTimeout(() => {
      session.interval = window.setInterval(() => {
        // accelerate: every 10 spins shave 10 ms off the period (min 40 ms)
        tick(direction, 1);
        session.speed = Math.max(40, session.speed - 1.2);
        if (session.interval !== undefined) {
          window.clearInterval(session.interval);
          session.interval = window.setInterval(() => tick(direction, 1), session.speed);
        }
      }, session.speed);
    }, 350);
  };

  const holdButton = (button: HTMLButtonElement, direction: 1 | -1): void => {
    listen(button, "pointerdown", (event) => {
      if (destroyed || !(event instanceof PointerEvent)) return;
      event.preventDefault(); // keep the focus in the field
      startSpin(direction);
    });
    for (const endType of ["pointerup", "pointerleave", "pointercancel"] as const) {
      listen(button, endType, () => stopSpin());
    }
  };
  holdButton(up, 1);
  holdButton(down, -1);

  /* ---- field: typing, commit, keyboard ticks ---- */

  listen(field, "keydown", (event) => {
    const e = event as KeyboardEvent;
    if (destroyed) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      tick(e.key === "ArrowUp" ? 1 : -1, e.shiftKey ? 10 : 1);
      return;
    }
    if (e.key === "Escape") {
      field.value = formatValue(ctx.getValue(), decimals); // snap back
      field.blur();
    }
  });

  /** Commit the edited text (Enter / blur / change). */
  const commit = (): void => {
    if (destroyed) return;
    const parsed = parseText(field.value);
    if (parsed == null) {
      field.value = formatValue(ctx.getValue(), decimals);
      return;
    }
    ctx.setValue(clamp(parsed, options.min, options.max));
    field.value = formatValue(ctx.getValue(), decimals);
  };
  listen(field, "blur", () => commit());
  listen(field, "change", () => commit());
  listen(field, "keydown", (event) => {
    if ((event as KeyboardEvent).key === "Enter") commit();
  });

  /* ---- the wheel ticks too ---- */

  listen(root, "wheel", (event) => {
    if (destroyed) return;
    const e = event as WheelEvent;
    if (document.activeElement === field && field.selectionStart !== field.selectionEnd) return;
    e.preventDefault();
    tick(e.deltaY < 0 ? 1 : -1, 1);
  });

  const unsubscribe = ctx.onValueChange(() => paint());
  paint();

  return () => {
    destroyed = true;
    stopSpin();
    unsubscribe();
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    host.replaceChildren();
  };
}
