/**
 * Color Domain Foundation — Operations & Outcomes
 * ==================================================
 * Value-type structural operations for the color state, mirroring the
 * audio `applyAudioOperation` pipeline:
 *
 *   AddPalette    — append a palette (a new picker tab)
 *   RemovePalette — delete a palette (its tab closes via the host app's
 *                   mediation, not here)
 *   RenamePalette — set the palette's name (the tab label follows)
 *   BindPalette   — set/clear the panel binding (bookkeeping the document
 *                   engine's self-healing drives; still an op so undo of a
 *                   bound change restores it)
 *   AddSwatch     — add a color as a swatch; NO DUPLICATES: when the color
 *                   already exists, its swatch MOVES to the first index
 *                   instead of appending (the user's explicit rule)
 *   RemoveSwatch  — delete a swatch
 *   MoveSwatch    — reposition a swatch (before another / to the end)
 *   SetSwatchIcon — set/clear the swatch's center icon marker
 *
 * Each operation:
 *   1. clones the state (candidate),
 *   2. mutates the candidate,
 *   3. normalizes (shared pass),
 *   4. validates (steady-state gate),
 *   5. on success commits + returns a ColorOutcome with UndoData.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { cloneColorState, findPalette } from "./model";
import { normalizeColor } from "./normalization";
import { validateColor } from "./validation";
import type { ColorError } from "./error";
import type { ColorPalette, ColorState, Swatch } from "./types";
import { normalizeHexColor, canonicalizeSwatchGradient, swatchSignature } from "./types";

export interface ColorOperationAddPalette {
  type: "AddPalette";
  palette: ColorPalette;
}
export interface ColorOperationRemovePalette {
  type: "RemovePalette";
  id: string;
}
export interface ColorOperationRenamePalette {
  type: "RenamePalette";
  id: string;
  name: string;
}
export interface ColorOperationBindPalette {
  type: "BindPalette";
  id: string;
  /** The docking panel id, or null to unbind. */
  panelId: string | null;
}
export interface ColorOperationAddSwatch {
  type: "AddSwatch";
  paletteId: string;
  swatch: Swatch;
}
export interface ColorOperationRemoveSwatch {
  type: "RemoveSwatch";
  paletteId: string;
  swatchId: string;
}
export interface ColorOperationMoveSwatch {
  type: "MoveSwatch";
  paletteId: string;
  swatchId: string;
  /** Place BEFORE this swatch; null = move to the end. */
  beforeId: string | null;
}
export interface ColorOperationSetSwatchIcon {
  type: "SetSwatchIcon";
  paletteId: string;
  swatchId: string;
  /** Icon marker id or null to clear. */
  icon: string | null;
}

export type ColorOperation =
  | ColorOperationAddPalette
  | ColorOperationRemovePalette
  | ColorOperationRenamePalette
  | ColorOperationBindPalette
  | ColorOperationAddSwatch
  | ColorOperationRemoveSwatch
  | ColorOperationMoveSwatch
  | ColorOperationSetSwatchIcon;

/** Inverse payload. `previousState` is a deep clone taken before apply. */
export interface ColorUndoData {
  previousState: ColorState;
  createdIds: string[];
}

export interface ColorOutcome {
  /** Name for history entries, e.g. "color.AddSwatch". */
  name: string;
  /** Human label for toast/feedback. */
  label: string;
  undo: ColorUndoData;
}

/** Commit a candidate state into `target` by replacing every field. */
function commitColor(target: ColorState, candidate: ColorState): void {
  target.palettes = candidate.palettes;
  target.nextId = candidate.nextId;
}

/**
 * Apply an operation to `state` in place.
 * On success returns a ColorOutcome with UndoData; on failure returns a
 * ColorError and leaves `state` untouched.
 */
export function applyColorOperation(
  state: ColorState,
  op: ColorOperation,
): { ok: true; outcome: ColorOutcome } | { ok: false; error: ColorError } {
  // Snapshot BEFORE mutation (for undo). Independent of `state`.
  const previousState = cloneColorState(state);

  // Operate on a candidate clone so failures leave the original untouched.
  const candidate = cloneColorState(state);

  const created: string[] = [];
  let name = "";
  let label = "";
  let error: ColorError | null = null;

  switch (op.type) {
    case "AddPalette": {
      if (candidate.palettes.some((p) => p.id === op.palette.id)) {
        error = { kind: "DuplicateId", id: op.palette.id };
      } else {
        candidate.palettes.push(structuredClone(op.palette));
        created.push(op.palette.id);
        name = "color.AddPalette";
        label = `add palette ${op.palette.name}`;
      }
      break;
    }
    case "RemovePalette": {
      const before = candidate.palettes.length;
      candidate.palettes = candidate.palettes.filter((p) => p.id !== op.id);
      if (candidate.palettes.length === before) {
        error = { kind: "PaletteNotFound", id: op.id };
      } else {
        name = "color.RemovePalette";
        label = "remove palette";
      }
      break;
    }
    case "RenamePalette": {
      const palette = findPalette(candidate, op.id);
      if (!palette) {
        error = { kind: "PaletteNotFound", id: op.id };
      } else {
        palette.name = op.name;
        name = "color.RenamePalette";
        label = `rename palette to ${op.name}`;
      }
      break;
    }
    case "BindPalette": {
      const palette = findPalette(candidate, op.id);
      if (!palette) {
        error = { kind: "PaletteNotFound", id: op.id };
      } else {
        palette.panelId = op.panelId;
        name = "color.BindPalette";
        label = "bind palette panel";
      }
      break;
    }
    case "AddSwatch": {
      const palette = findPalette(candidate, op.paletteId);
      if (!palette) {
        error = { kind: "PaletteNotFound", id: op.paletteId };
        break;
      }
      // canonicalize the payload: a gradient swatch's base color IS its
      // first stop's color; a solid swatch needs a parseable hex
      const gradient = canonicalizeSwatchGradient(op.swatch.gradient ?? null);
      const color = gradient != null ? gradient[0].color : normalizeHexColor(op.swatch.color);
      if (color == null) {
        error = { kind: "InvalidColor", value: op.swatch.color };
        break;
      }
      if (palette.swatches.some((s) => s.id === op.swatch.id)) {
        error = { kind: "DuplicateId", id: op.swatch.id };
        break;
      }
      // NO-DUPLICATE RULE (by signature): a swatch of the same color (solid)
      // or the same stop list + FILL TYPE (gradient) already exists → MOVE it
      // to the first index (no second copy is added). The fill type is part
      // of the signature — a radial gradient is NOT a duplicate of the same
      // stops saved as linear.
      const signature =
        gradient != null
          ? swatchSignature({ color, gradient, fillType: op.swatch.fillType ?? null })
          : `s:${color}`;
      const existing = palette.swatches.find((s) => swatchSignature(s) === signature);
      if (existing) {
        palette.swatches = [existing, ...palette.swatches.filter((s) => s.id !== existing.id)];
        // keep the new icon marker if one was provided and the existing
        // swatch carries none
        if (existing.icon == null && op.swatch.icon != null) existing.icon = op.swatch.icon;
        name = "color.AddSwatch";
        label = "moved swatch to front (already saved)";
        break;
      }
      if (palette.swatches.length >= 512) {
        error = { kind: "PaletteFull", id: op.paletteId };
        break;
      }
      palette.swatches.unshift({ ...op.swatch, color, gradient });
      created.push(op.swatch.id);
      name = "color.AddSwatch";
      label = gradient != null ? `add gradient swatch (${gradient.length} stops)` : `add swatch ${color}`;
      break;
    }
    case "RemoveSwatch": {
      const palette = findPalette(candidate, op.paletteId);
      if (!palette) {
        error = { kind: "PaletteNotFound", id: op.paletteId };
        break;
      }
      const before = palette.swatches.length;
      palette.swatches = palette.swatches.filter((s) => s.id !== op.swatchId);
      if (palette.swatches.length === before) {
        error = { kind: "SwatchNotFound", id: op.swatchId };
      } else {
        name = "color.RemoveSwatch";
        label = "remove swatch";
      }
      break;
    }
    case "MoveSwatch": {
      const palette = findPalette(candidate, op.paletteId);
      if (!palette) {
        error = { kind: "PaletteNotFound", id: op.paletteId };
        break;
      }
      const swatch = palette.swatches.find((s) => s.id === op.swatchId);
      if (!swatch) {
        error = { kind: "SwatchNotFound", id: op.swatchId };
        break;
      }
      const rest = palette.swatches.filter((s) => s.id !== op.swatchId);
      if (op.beforeId == null) {
        palette.swatches = [...rest, swatch];
      } else {
        const idx = rest.findIndex((s) => s.id === op.beforeId);
        if (idx < 0) {
          error = { kind: "SwatchNotFound", id: op.beforeId };
          break;
        }
        palette.swatches = [...rest.slice(0, idx), swatch, ...rest.slice(idx)];
      }
      name = "color.MoveSwatch";
      label = "move swatch";
      break;
    }
    case "SetSwatchIcon": {
      const palette = findPalette(candidate, op.paletteId);
      if (!palette) {
        error = { kind: "PaletteNotFound", id: op.paletteId };
        break;
      }
      const swatch = palette.swatches.find((s) => s.id === op.swatchId);
      if (!swatch) {
        error = { kind: "SwatchNotFound", id: op.swatchId };
        break;
      }
      swatch.icon = op.icon;
      name = "color.SetSwatchIcon";
      label = op.icon == null ? "clear swatch icon" : `mark swatch ${op.icon}`;
      break;
    }
  }

  if (error == null) {
    normalizeColor(candidate);
    error = validateColor(candidate);
  }
  if (error != null) {
    return { ok: false, error };
  }

  commitColor(state, candidate);
  return {
    ok: true,
    outcome: { name, label, undo: { previousState, createdIds: created } },
  };
}
