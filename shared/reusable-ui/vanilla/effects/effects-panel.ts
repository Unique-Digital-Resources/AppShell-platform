/**
 * Reusable UI (vanilla) — Effects-Stack Panel
 * ==============================================
 *
 * The Blender-modifier-panel / Inkscape-path-effect style stack editor,
 * DOMAIN-AGNOSTIC: it renders the effect kinds its host describes through
 * the {@link EffectsPanelContext} contract and routes every intent back as
 * a command — the 3D modifier stack and the 2D vector effect stack are two
 * hosts of the same component (it never imports a domain foundation).
 *
 *   - header: panel title, the edited SUBJECT chip, and an "Add Effect"
 *     button opening a popup menu of the host's effect kinds;
 *   - cards: drag handle, collapse twisty, kind glyph, kind name, and the
 *     eye (enable) / apply (flatten permanently) / remove actions;
 *   - card body (when expanded): the descriptor's summary line, one
 *     number-input + range-slider row per field, and the keyboard
 *     move-up / move-down buttons;
 *   - reorder: POINTER-Drag on the handle (drop indicator line between
 *     cards, index computed from card midpoints; Escape cancels) or the
 *     up/down buttons for keyboard users;
 *   - the list scrolls with the shell's auto-hide OVERLAY scrollbar system
 *     (plain overflow: auto — the shell discovers it; no native scrollbar).
 *
 * Commands issued (prefix = ctx.commandPrefix, e.g. "vector.effect"):
 *   .add {kind} · .toggle {subjectId, effectId} · .apply {subjectId, effectId}
 *   · .remove {subjectId, effectId} · .set-expanded {subjectId, effectId, expanded}
 *   · .set-params {subjectId, effectId, params} · .move {subjectId, effectId, toIndex}
 *
 * Architecture position: shared/reusable-ui/vanilla/effects (reusable
 * presentation, framework-free).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14.3, §18.
 */

import "../styles/effects.css";
import type { EffectsPanelContext, EffectKindDescriptor, EffectView } from "./context";
import { el, svgEl } from "../docking/dom";

// ─── Inline SVG glyphs (stroke = currentColor, viewBox 0 0 24 24) ────────────

/** Common SVG shell for every panel icon. */
function icon(classname: string, children: SVGElement[]): SVGElement {
  const svg = svgEl("svg", {
    class: classname,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.8",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  for (const child of children) svg.appendChild(child);
  return svg;
}

function dot(cx: number, cy: number): SVGElement {
  return svgEl("circle", { cx, cy, r: "1.6", fill: "currentColor", stroke: "none" });
}

/** Drag-handle glyph: 6 dots (two grip columns). */
function handleGlyph(): SVGElement {
  return icon("fx-i-handle", [
    dot(9.5, 6), dot(14.5, 6),
    dot(9.5, 12), dot(14.5, 12),
    dot(9.5, 18), dot(14.5, 18),
  ]);
}

/** Twisty glyph: a solid ▶ triangle (CSS rotates it when expanded). */
function twistyGlyph(): SVGElement {
  return icon("fx-i-twisty", [svgEl("path", { d: "M8 5.5L18.5 12L8 18.5Z", fill: "currentColor", stroke: "none" })]);
}

/** Kind glyphs: 3 offset rounded squares (array) / bulge grid (fisheye). */
function kindGlyph(glyph: "array" | "fisheye" | "unknown"): SVGElement {
  if (glyph === "array") {
    return icon("fx-i-kind", [
      svgEl("rect", { x: "2.5", y: "2.5", width: "10", height: "10", rx: "2" }),
      svgEl("rect", { x: "7", y: "7", width: "10", height: "10", rx: "2" }),
      svgEl("rect", { x: "11.5", y: "11.5", width: "10", height: "10", rx: "2" }),
    ]);
  }
  if (glyph === "fisheye") {
    return icon("fx-i-kind", [
      svgEl("circle", { cx: "12", cy: "12", r: "9" }),
      svgEl("path", { d: "M9 4.6c-2.1 2.3-2.1 12.5 0 14.8" }),
      svgEl("path", { d: "M15 4.6c2.1 2.3 2.1 12.5 0 14.8" }),
      svgEl("path", { d: "M4.6 9c2.3-2.1 12.5-2.1 14.8 0" }),
    ]);
  }
  // unknown kind: a plain rounded square (the host did not describe it)
  return icon("fx-i-kind", [svgEl("rect", { x: "4.5", y: "4.5", width: "15", height: "15", rx: "3" })]);
}

/** Eye glyph (open = enabled, struck-through = disabled). */
function eyeGlyph(enabled: boolean): SVGElement {
  if (enabled) {
    return icon("fx-i-eye", [
      svgEl("path", { d: "M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z" }),
      svgEl("circle", { cx: "12", cy: "12", r: "3" }),
    ]);
  }
  return icon("fx-i-eye", [
    svgEl("path", { d: "M3 3l18 18" }),
    svgEl("path", { d: "M10.6 5.2A9.8 9.8 0 0 1 12 5c5 0 9 4.5 10 7-.4 1-1.2 2.3-2.4 3.4M6.5 6.7C4.2 8.2 2.6 10.4 2 12c1 2.5 5 7 10 7 1.5 0 2.9-.4 4.1-1" }),
    svgEl("path", { d: "M9.9 9.9a3 3 0 0 0 4.2 4.2" }),
  ]);
}

/** Apply (flatten) glyph: a check. */
function applyGlyph(): SVGElement {
  return icon("fx-i-apply", [svgEl("path", { d: "M5 12.5l4.5 4.5L19 7" })]);
}

/** Remove glyph: a cross. */
function removeGlyph(): SVGElement {
  return icon("fx-i-remove", [svgEl("path", { d: "M6 6l12 12M18 6L6 18" })]);
}

/** Add glyph: a plus. */
function plusGlyph(): SVGElement {
  return icon("fx-i-plus", [svgEl("path", { d: "M12 5v14M5 12h14" })]);
}

/** Move glyphs: chevrons. */
function upGlyph(): SVGElement {
  return icon("fx-i-up", [svgEl("path", { d: "M6 14.5l6-6 6 6" })]);
}

function downGlyph(): SVGElement {
  return icon("fx-i-down", [svgEl("path", { d: "M6 9.5l6 6 6-6" })]);
}

// ─── Panel ───────────────────────────────────────────────────────────────────

/**
 * Mount the effects-stack panel into `host` (a dock panel body). Returns a
 * dispose function removing listeners and DOM.
 */
export function mountEffectsPanel(ctx: EffectsPanelContext, host: HTMLElement): () => void {
  let destroyed = false;
  /** The Add-effect popup is open. */
  let menuOpen = false;

  const root = el("div", { class: "fx-root" });
  const head = el("div", { class: "fx-head" });
  const title = el("span", { class: "fx-title" }, [ctx.title]);
  const subjectChip = el("span", { class: "fx-subject", "data-on": "false" }, ["nothing selected"]);
  const addBtn = el("button", {
    type: "button",
    class: "fx-add",
    "aria-haspopup": "menu",
    "aria-expanded": "false",
    title: "Add effect",
  }) as HTMLButtonElement;
  addBtn.appendChild(plusGlyph());
  addBtn.appendChild(el("span", { class: "fx-add-label" }, ["Add Effect"]));
  head.appendChild(title);
  head.appendChild(subjectChip);
  head.appendChild(addBtn);
  const list = el("div", {
    class: "fx-list",
    role: "list",
    "aria-label": "Effect stack",
  });
  root.appendChild(head);
  root.appendChild(list);
  host.replaceChildren(root);

  // ── Add-effect popup menu ────────────────────────────────────────────────

  let menu: HTMLElement | null = null;

  const closeMenu = (): void => {
    if (!menuOpen && menu == null) return;
    menuOpen = false;
    if (menu != null) {
      menu.remove();
      menu = null;
    }
    addBtn.setAttribute("aria-expanded", "false");
  };

  const openMenu = (): void => {
    if (menuOpen || ctx.kinds.length === 0) return;
    menuOpen = true;
    menu = el("div", { class: "fx-add-menu", role: "menu", "aria-label": "Add effect" });
    for (const descriptor of ctx.kinds) {
      const item = el("button", {
        type: "button",
        class: "fx-add-item",
        role: "menuitem",
        title: `Add ${descriptor.label} effect`,
      });
      item.appendChild(kindGlyph(descriptor.glyph));
      item.appendChild(el("span", { class: "fx-add-item-label" }, [descriptor.label]));
      item.addEventListener("click", () => {
        const subjectId = ctx.getSubject()?.id;
        closeMenu();
        if (subjectId != null) ctx.runCommand(ctx.commandPrefix + ".add", { kind: descriptor.kind });
      });
      menu.appendChild(item);
    }
    head.appendChild(menu);
    addBtn.setAttribute("aria-expanded", "true");
  };

  addBtn.addEventListener("click", () => {
    if (addBtn.disabled) return;
    if (menuOpen) closeMenu();
    else openMenu();
  });

  // outside click closes the menu; Escape closes the menu / cancels a drag
  const onDocPointerDown = (ev: PointerEvent): void => {
    if (!menuOpen || menu == null) return;
    const target = ev.target as Node | null;
    if (menu.contains(target) || addBtn.contains(target)) return;
    closeMenu();
  };
  const onDocKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key !== "Escape") return;
    if (drag != null) {
      endDrag(false);
      return;
    }
    if (menuOpen) closeMenu();
  };
  document.addEventListener("pointerdown", onDocPointerDown, true);
  document.addEventListener("keydown", onDocKeyDown, true);

  // ── Drag-to-reorder session ──────────────────────────────────────────────

  interface DragSession {
    effectId: string;
    fromIndex: number;
    toIndex: number;
    card: HTMLElement;
    pointerId: number;
  }
  let drag: DragSession | null = null;
  let dropLine: HTMLElement | null = null;

  /** Where a pointer Y would insert the dragged card (midpoints of the others). */
  const insertionIndexAt = (clientY: number, dragged: HTMLElement): number => {
    const others = Array.from(list.querySelectorAll<HTMLElement>(".fx-card")).filter((c) => c !== dragged);
    for (let i = 0; i < others.length; i++) {
      const rect = others[i].getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) return i;
    }
    return others.length;
  };

  const showDropLine = (insertAt: number, dragged: HTMLElement): void => {
    if (dropLine == null) dropLine = el("div", { class: "fx-drop", "aria-hidden": "true" });
    const others = Array.from(list.querySelectorAll<HTMLElement>(".fx-card")).filter((c) => c !== dragged);
    if (insertAt < others.length) list.insertBefore(dropLine, others[insertAt]);
    else list.appendChild(dropLine);
  };

  const startDrag = (session: DragSession, ev: PointerEvent): void => {
    drag = session;
    session.card.classList.add("fx-dragging");
    try {
      (ev.target as HTMLElement).setPointerCapture(ev.pointerId);
    } catch {
      // capture is best-effort; the drag also self-cancels on pointerup/Escape
    }
  };

  const updateDrag = (clientY: number): void => {
    if (drag == null) return;
    // inserting before others[toIndex] after removal == final index toIndex
    drag.toIndex = insertionIndexAt(clientY, drag.card);
    showDropLine(drag.toIndex, drag.card);
  };

  const endDrag = (commit: boolean): void => {
    if (drag == null) return;
    const session = drag;
    drag = null;
    session.card.classList.remove("fx-dragging");
    if (dropLine != null) {
      dropLine.remove();
      dropLine = null;
    }
    if (commit && session.toIndex !== session.fromIndex) {
      const subjectId = ctx.getSubject()?.id;
      if (subjectId != null) {
        ctx.runCommand(ctx.commandPrefix + ".move", {
          subjectId,
          effectId: session.effectId,
          toIndex: session.toIndex,
        });
      }
    }
  };

  // ── Rendering ─────────────────────────────────────────────────────────────

  const renderHead = (): void => {
    const subject = ctx.getSubject();
    subjectChip.textContent = subject ? `${subject.label} (${subject.typeLabel})` : "nothing selected";
    subjectChip.setAttribute("data-on", subject ? "true" : "false");
    subjectChip.title = subject ? `${subject.label} (${subject.typeLabel})` : "nothing selected";
    addBtn.disabled = subject == null;
    if (subject == null) closeMenu();
  };

  /** Focus/typing continuity across the wholesale re-render. */
  const captureFocus = (): { effectId: string; key: string } | null => {
    const active = document.activeElement as HTMLElement | null;
    if (active == null || !list.contains(active)) return null;
    const card = active.closest<HTMLElement>(".fx-card");
    const key = active.getAttribute("data-key");
    if (card == null || key == null) return null;
    return { effectId: card.getAttribute("data-id") ?? "", key };
  };

  const restoreFocus = (focus: { effectId: string; key: string } | null): void => {
    if (focus == null) return;
    const input = list.querySelector<HTMLElement>(
      `.fx-card[data-id="${cssEscape(focus.effectId)}"] .fx-num[data-key="${cssEscape(focus.key)}"]`,
    );
    if (input != null) input.focus();
  };

  const renderList = (): void => {
    if (destroyed) return;
    if (drag != null) endDrag(false); // the drag target was rebuilt — cancel
    const scrollTop = list.scrollTop;
    const focus = captureFocus();
    list.replaceChildren();

    const subject = ctx.getSubject();
    if (subject == null) {
      list.appendChild(el("div", { class: "fx-empty" }, ["Select an object to edit its effects."]));
      return;
    }
    const effects = ctx.getEffects();
    if (effects.length === 0) {
      list.appendChild(el("div", { class: "fx-empty" }, [`No effects on ${subject.label} — add the first one.`]));
      return;
    }
    for (const view of effects) {
      list.appendChild(buildCard(view, effects, subject.id));
    }
    list.scrollTop = scrollTop;
    restoreFocus(focus);
  };

  const buildCard = (view: EffectView, all: readonly EffectView[], subjectId: string): HTMLElement => {
    const descriptor: EffectKindDescriptor | undefined = ctx.kinds.find((k) => k.kind === view.kind);
    const kindLabel = descriptor?.label ?? view.kind;
    const card = el("div", {
      class: "fx-card",
      role: "listitem",
      "data-id": view.id,
      "data-enabled": view.enabled ? "true" : "false",
      "data-expanded": view.expanded ? "true" : "false",
    });

    // header row: handle · twisty · glyph · name · eye · apply · remove
    const cardHead = el("div", { class: "fx-card-head" });

    const handle = el("button", {
      type: "button",
      class: "fx-handle",
      "aria-label": "Reorder",
      title: "Reorder (drag, or use the arrows inside the card)",
    });
    handle.appendChild(handleGlyph());
    handle.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || drag != null) return;
      ev.preventDefault();
      startDrag(
        { effectId: view.id, fromIndex: view.index, toIndex: view.index, card, pointerId: ev.pointerId },
        ev,
      );
    });
    handle.addEventListener("pointermove", (ev) => {
      if (drag == null || ev.pointerId !== drag.pointerId) return;
      updateDrag(ev.clientY);
    });
    const releaseDrag = (ev: PointerEvent): void => {
      if (drag == null || ev.pointerId !== drag.pointerId) return;
      endDrag(true);
    };
    handle.addEventListener("pointerup", releaseDrag);
    handle.addEventListener("pointercancel", (ev) => {
      if (drag == null || ev.pointerId !== drag.pointerId) return;
      endDrag(false);
    });
    // keyboard parity for the drag affordance (the footer buttons mirror it)
    handle.addEventListener("keydown", (ev) => {
      if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
      ev.preventDefault();
      ev.stopPropagation();
      const delta = ev.key === "ArrowUp" ? -1 : 1;
      const to = view.index + delta;
      if (to < 0 || to >= all.length) return;
      ctx.runCommand(ctx.commandPrefix + ".move", { subjectId, effectId: view.id, toIndex: to });
    });

    const twisty = el("button", {
      type: "button",
      class: "fx-twisty",
      "aria-expanded": view.expanded ? "true" : "false",
      "aria-label": view.expanded ? `Collapse ${kindLabel}` : `Expand ${kindLabel}`,
      title: view.expanded ? "Collapse" : "Expand",
    });
    twisty.appendChild(twistyGlyph());
    twisty.addEventListener("click", () => {
      ctx.runCommand(ctx.commandPrefix + ".set-expanded", {
        subjectId,
        effectId: view.id,
        expanded: !view.expanded,
      });
    });

    const glyphHost = el("span", { class: "fx-glyph", "aria-hidden": "true" });
    glyphHost.appendChild(kindGlyph(descriptor?.glyph ?? "unknown"));

    const name = el("span", { class: "fx-name" }, [kindLabel]);
    name.title = `${kindLabel} · ${view.id}`;

    const eye = el("button", {
      type: "button",
      class: "fx-eye",
      "data-on": view.enabled ? "true" : "false",
      "aria-label": view.enabled ? `Disable ${kindLabel}` : `Enable ${kindLabel}`,
      "aria-pressed": view.enabled ? "true" : "false",
      title: view.enabled ? "Disable" : "Enable",
    });
    eye.appendChild(eyeGlyph(view.enabled));
    eye.addEventListener("click", () => {
      ctx.runCommand(ctx.commandPrefix + ".toggle", { subjectId, effectId: view.id });
    });

    const apply = el("button", {
      type: "button",
      class: "fx-apply",
      "aria-label": `Apply ${kindLabel} permanently`,
      title: "Apply (flatten permanently)",
    });
    apply.appendChild(applyGlyph());
    apply.addEventListener("click", () => {
      ctx.runCommand(ctx.commandPrefix + ".apply", { subjectId, effectId: view.id });
    });

    const remove = el("button", {
      type: "button",
      class: "fx-remove",
      "aria-label": `Remove ${kindLabel}`,
      title: "Remove",
    });
    remove.appendChild(removeGlyph());
    remove.addEventListener("click", () => {
      ctx.runCommand(ctx.commandPrefix + ".remove", { subjectId, effectId: view.id });
    });

    cardHead.appendChild(handle);
    cardHead.appendChild(twisty);
    cardHead.appendChild(glyphHost);
    cardHead.appendChild(name);
    cardHead.appendChild(eye);
    cardHead.appendChild(apply);
    cardHead.appendChild(remove);
    card.appendChild(cardHead);

    // body: only when expanded (CSS also guards via [data-expanded="false"])
    if (view.expanded) {
      card.appendChild(buildCardBody(view, descriptor, subjectId, all.length, kindLabel));
    }
    return card;
  };

  const buildCardBody = (
    view: EffectView,
    descriptor: EffectKindDescriptor | undefined,
    subjectId: string,
    stackSize: number,
    kindLabel: string,
  ): HTMLElement => {
    const body = el("div", { class: "fx-card-body" });

    const summary = el("div", { class: "fx-summary" });
    summary.textContent = descriptor ? descriptor.summary(view.params) : view.kind;
    body.appendChild(summary);

    for (const field of descriptor?.fields ?? []) {
      body.appendChild(buildFieldRow(view, field, subjectId, kindLabel));
    }

    // keyboard reorder affordances
    const footer = el("div", { class: "fx-card-footer" });
    const moveUp = el("button", {
      type: "button",
      class: "fx-move-up",
      disabled: view.index <= 0 ? true : undefined,
      "aria-label": `Move ${kindLabel} up`,
      title: "Move up",
    });
    moveUp.appendChild(upGlyph());
    moveUp.addEventListener("click", () => {
      if (view.index <= 0) return;
      ctx.runCommand(ctx.commandPrefix + ".move", { subjectId, effectId: view.id, toIndex: view.index - 1 });
    });
    const moveDown = el("button", {
      type: "button",
      class: "fx-move-down",
      disabled: view.index >= stackSize - 1 ? true : undefined,
      "aria-label": `Move ${kindLabel} down`,
      title: "Move down",
    });
    moveDown.appendChild(downGlyph());
    moveDown.addEventListener("click", () => {
      if (view.index >= stackSize - 1) return;
      ctx.runCommand(ctx.commandPrefix + ".move", { subjectId, effectId: view.id, toIndex: view.index + 1 });
    });
    footer.appendChild(moveUp);
    footer.appendChild(moveDown);
    body.appendChild(footer);

    return body;
  };

  /** One field row: label + number input + range slider (shared commit). */
  const buildFieldRow = (
    view: EffectView,
    field: { key: string; label: string; min?: number; max?: number; step?: number; unit?: string },
    subjectId: string,
    kindLabel: string,
  ): HTMLElement => {
    const row = el("div", { class: "fx-field" });
    const current = view.params[field.key] ?? 0;
    let last = current; // commit dedupe across change / Enter / blur

    const labelText = field.unit != null ? `${field.label} (${field.unit})` : field.label;
    const label = el("label", { class: "fx-field-label" }, [labelText]);

    const num = el("input", {
      class: "fx-num",
      type: "number",
      min: field.min != null ? String(field.min) : undefined,
      max: field.max != null ? String(field.max) : undefined,
      step: field.step != null ? String(field.step) : "any",
      value: String(current),
      "data-key": field.key,
      "aria-label": `${kindLabel} ${labelText}`,
    }) as HTMLInputElement;

    // range sliders need concrete bounds; hosts without a range get a
    // neutral 0..100 fallback (the number input stays unbounded)
    const sliderMin = field.min ?? 0;
    const sliderMax = field.max ?? 100;
    const sliderStep = field.step ?? Math.max((sliderMax - sliderMin) / 100, 0.001);
    // Bounds FIRST, value LAST: Chromium re-snaps a range input's value when
    // min/step are set after it (value 0 with min −0.5 renders as 0.5), and a
    // param outside the slider's (soft) bounds would leave the handle past
    // the track — the number input keeps the true value either way.
    const sliderShown = Math.min(sliderMax, Math.max(sliderMin, current));
    const slider = el("input", {
      class: "fx-slider",
      type: "range",
      min: String(sliderMin),
      max: String(sliderMax),
      step: String(sliderStep),
      value: String(sliderShown),
      "data-key": field.key,
      "aria-label": `${kindLabel} ${labelText}`,
    }) as HTMLInputElement;

    const commit = (raw: string): void => {
      // browsers sanitize a malformed <input type="number"> value to "" —
      // treat that (and non-finite parses) as "revert", never as 0
      const v = raw.trim() === "" ? NaN : Number(raw);
      if (!Number.isFinite(v)) {
        num.value = String(current); // revert malformed input
        slider.value = String(current);
        return;
      }
      if (v === last) return;
      last = v;
      ctx.runCommand(ctx.commandPrefix + ".set-params", {
        subjectId,
        effectId: view.id,
        params: { [field.key]: v },
      });
    };

    num.addEventListener("change", () => commit(num.value));
    num.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter") return;
      ev.preventDefault();
      ev.stopPropagation();
      commit(num.value);
    });
    num.addEventListener("blur", () => commit(num.value));
    // slider: live preview into the number input, commit on release
    slider.addEventListener("input", () => {
      num.value = slider.value;
    });
    slider.addEventListener("change", () => commit(slider.value));

    row.appendChild(label);
    row.appendChild(num);
    row.appendChild(slider);
    return row;
  };

  // ── Wire-up ───────────────────────────────────────────────────────────────

  const unsubscribeSubject = ctx.onSubjectChange(() => {
    renderHead();
    renderList();
  });
  const unsubscribeEffects = ctx.onEffectsChange(() => {
    renderList();
  });

  renderHead();
  renderList();

  return () => {
    if (destroyed) return;
    destroyed = true;
    endDrag(false);
    closeMenu();
    unsubscribeSubject();
    unsubscribeEffects();
    document.removeEventListener("pointerdown", onDocPointerDown, true);
    document.removeEventListener("keydown", onDocKeyDown, true);
    host.replaceChildren();
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Escape an id for use inside a CSS attribute selector. */
function cssEscape(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}
