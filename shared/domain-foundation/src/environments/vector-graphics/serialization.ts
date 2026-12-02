/**
 * Vector-Graphics Domain Foundation — Serialization
 * =====================================================
 *
 * Round-trip compact text for the vector-effects state (the same role
 * `world3dToCompactString` plays for the 3D environment; a graphics
 * document embeds these lines verbatim in its [vectorfx] section).
 *
 * Format (one line per record):
 *
 *   fx "shapeId" "ve1" array 4 120 0 0 0
 *   fx "shapeId" "ve2" fisheye 0 0 160 0.65 disabled collapsed
 *   baked "shapeId" 2 4 x y x y x y 3 x y x y
 *
 *   - fx line: quoted shape id, quoted effect id, kind word, then the
 *     kind's params — array → count offsetX offsetY rotationStep scaleStep
 *     (5 numbers), fisheye → centerX centerY radius strength (4 numbers) —
 *     then optional trailing words `disabled` / `collapsed` (enabled +
 *     expanded are the defaults and are omitted on write).
 *   - baked line: quoted shape id, poly count N, then per poly the point
 *     count followed by that many x y pairs (rounded to 2 decimals on
 *     write — display precision, not geometry).
 *
 * Writer determinism (stable document diffs): shape ids are emitted in
 * SORTED order (the byShape map's insertion order is runtime noise), with
 * each shape's fx lines in STACK order (order composes — it is meaning, not
 * storage), followed by the shape's baked line when present.
 *
 * The parser is strict: unknown lines, unknown kinds, or malformed records
 * are errors; a successful parse runs the normalize + validate gate (a
 * parse either yields a fully valid state or an error).
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { isVectorEffectKind, vectorFxErrorToString } from "./error";
import { normalizeVectorEffects } from "./normalization";
import type {
  VectorArrayEffect,
  VectorEffect,
  VectorEffectsState,
  VectorFisheyeEffect,
  VecPt,
  VectorPoly,
} from "./types";
import { validateVectorEffects } from "./validation";

// ─── Writer ──────────────────────────────────────────────────────────────────

function num(n: number, digits = 4): string {
  const f = 10 ** digits;
  const r = Math.round(n * f) / f;
  return String(r);
}

function q(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Serialize the whole effects state to compact text (fx + baked lines). */
export function vectorFxToCompactString(state: VectorEffectsState): string {
  const lines: string[] = [];
  // sorted shape ids — stable diffs; stacks/baked keep their own meaning
  const shapeIds = new Set([...Object.keys(state.byShape), ...Object.keys(state.baked)]);
  for (const shapeId of [...shapeIds].sort()) {
    for (const effect of state.byShape[shapeId] ?? []) {
      const parts: string[] = ["fx", q(shapeId), q(effect.id)];
      if (effect.kind === "array") {
        parts.push(
          "array",
          num(effect.count, 0),
          num(effect.offsetX),
          num(effect.offsetY),
          num(effect.rotationStep),
          num(effect.scaleStep),
        );
      } else if (effect.kind === "fisheye") {
        parts.push("fisheye", num(effect.centerX), num(effect.centerY), num(effect.radius), num(effect.strength));
      } else {
        continue; // unknown kinds degrade away (never written)
      }
      if (!effect.enabled) parts.push("disabled");
      if (!effect.expanded) parts.push("collapsed");
      lines.push(parts.join(" "));
    }
    const baked = state.baked[shapeId];
    if (baked != null && baked.length > 0) {
      const parts: string[] = ["baked", q(shapeId), String(baked.length)];
      for (const poly of baked) {
        parts.push(String(poly.points.length));
        for (const p of poly.points) {
          parts.push(num(p.x, 2), num(p.y, 2));
        }
      }
      lines.push(parts.join(" "));
    }
  }
  return lines.join("\n");
}

// ─── Parser ──────────────────────────────────────────────────────────────────

/** One compact-line token: a bare word, a quoted string, or a number. */
type VfxToken =
  | { kind: "word"; value: string }
  | { kind: "string"; value: string }
  | { kind: "number"; value: number };

/** Minimal tokenizer for one compact line: words, "strings", numbers. */
function tokenize(line: string): VfxToken[] {
  const out: VfxToken[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === " " || ch === "\t") {
      i += 1;
      continue;
    }
    if (ch === '"') {
      let value = "";
      i += 1;
      while (i < line.length && line[i] !== '"') {
        if (line[i] === "\\" && i + 1 < line.length) {
          value += line[i + 1];
          i += 2;
        } else {
          value += line[i];
          i += 1;
        }
      }
      i += 1; // closing quote
      out.push({ kind: "string", value });
      continue;
    }
    let raw = "";
    while (i < line.length && line[i] !== " " && line[i] !== "\t") {
      raw += line[i];
      i += 1;
    }
    const asNumber = Number(raw);
    if (raw.length > 0 && Number.isFinite(asNumber) && /^[-+.]?\d/.test(raw)) {
      out.push({ kind: "number", value: asNumber });
    } else {
      out.push({ kind: "word", value: raw });
    }
  }
  return out;
}

/** Read `n` consecutive number tokens at `i` (all-or-nothing). */
function numbersAt(tokens: VfxToken[], i: number, n: number): { i: number; values: number[] } | null {
  const values: number[] = [];
  for (let k = 0; k < n; k++) {
    const t = tokens[i + k];
    if (t?.kind !== "number") return null;
    values.push(t.value);
  }
  return { i: i + n, values };
}

/** Parse the optional `disabled` / `collapsed` trailing flags at `i`. */
function parseFlags(
  tokens: VfxToken[],
  i: number,
): { i: number; enabled: boolean; expanded: boolean } | null {
  let enabled = true;
  let expanded = true;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t.kind === "word" && t.value === "disabled") {
      enabled = false;
    } else if (t.kind === "word" && t.value === "collapsed") {
      expanded = false;
    } else {
      return null; // unexpected trailing token
    }
    i += 1;
  }
  return { i, enabled, expanded };
}

/**
 * Parse compact text into an effects state (normalize + validate gate — a
 * parse either yields a fully valid state or an error). Unknown lines,
 * unknown kinds, and malformed records are errors (strict round-trip).
 */
export function vectorFxFromCompactString(
  text: string,
): { ok: true; state: VectorEffectsState } | { ok: false; error: string } {
  const byShape: Record<string, VectorEffect[]> = {};
  const baked: Record<string, VectorPoly[]> = {};

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    const tokens = tokenize(line);
    const head = tokens[0];

    if (head?.kind === "word" && head.value === "fx") {
      const shapeTok = tokens[1];
      const idTok = tokens[2];
      const kindTok = tokens[3];
      if (shapeTok?.kind !== "string" || idTok?.kind !== "string" || kindTok?.kind !== "word") {
        return { ok: false, error: `malformed fx line: ${line}` };
      }
      if (!isVectorEffectKind(kindTok.value)) {
        return { ok: false, error: `unknown effect kind "${kindTok.value}"` };
      }
      let effect: VectorEffect;
      let cursor: number;
      if (kindTok.value === "array") {
        // `fx "shape" "id" array count offsetX offsetY rotationStep scaleStep [flags]`
        const r = numbersAt(tokens, 4, 5);
        if (!r) return { ok: false, error: `array effect needs 5 numbers: ${line}` };
        cursor = r.i;
        const effectValue: VectorArrayEffect = {
          id: idTok.value,
          kind: "array",
          enabled: true,
          expanded: true,
          count: r.values[0],
          offsetX: r.values[1],
          offsetY: r.values[2],
          rotationStep: r.values[3],
          scaleStep: r.values[4],
        };
        effect = effectValue;
      } else {
        // `fx "shape" "id" fisheye centerX centerY radius strength [flags]`
        const r = numbersAt(tokens, 4, 4);
        if (!r) return { ok: false, error: `fisheye effect needs 4 numbers: ${line}` };
        cursor = r.i;
        const effectValue: VectorFisheyeEffect = {
          id: idTok.value,
          kind: "fisheye",
          enabled: true,
          expanded: true,
          centerX: r.values[0],
          centerY: r.values[1],
          radius: r.values[2],
          strength: r.values[3],
        };
        effect = effectValue;
      }
      const flags = parseFlags(tokens, cursor);
      if (!flags) return { ok: false, error: `unexpected token in fx line: ${line}` };
      effect.enabled = flags.enabled;
      effect.expanded = flags.expanded;
      (byShape[shapeTok.value] ?? (byShape[shapeTok.value] = [])).push(effect);
      continue;
    }

    if (head?.kind === "word" && head.value === "baked") {
      // `baked "shape" N cnt x y … cnt x y …`
      const shapeTok = tokens[1];
      const countTok = tokens[2];
      if (shapeTok?.kind !== "string" || countTok?.kind !== "number" || !Number.isInteger(countTok.value) || countTok.value < 1) {
        return { ok: false, error: `malformed baked line: ${line}` };
      }
      const polyCount = countTok.value;
      let i = 3;
      const polys: VectorPoly[] = [];
      for (let p = 0; p < polyCount; p++) {
        const cntTok = tokens[i];
        if (cntTok?.kind !== "number" || !Number.isInteger(cntTok.value) || cntTok.value < 0) {
          return { ok: false, error: `baked poly ${p + 1} needs a point count: ${line}` };
        }
        i += 1;
        const points: VecPt[] = [];
        const coords = numbersAt(tokens, i, cntTok.value * 2);
        if (!coords) {
          return { ok: false, error: `baked poly ${p + 1} needs ${cntTok.value} coordinate pairs: ${line}` };
        }
        i = coords.i;
        for (let k = 0; k < cntTok.value; k++) {
          points.push({ x: coords.values[k * 2], y: coords.values[k * 2 + 1] });
        }
        polys.push({ points });
      }
      if (i !== tokens.length) {
        return { ok: false, error: `unexpected token in baked line: ${line}` };
      }
      (baked[shapeTok.value] ?? (baked[shapeTok.value] = [])).push(...polys);
      continue;
    }

    return { ok: false, error: `unknown line: ${line}` };
  }

  const state: VectorEffectsState = { byShape, baked, nextId: 0 };
  normalizeVectorEffects(state);
  const verr = validateVectorEffects(state);
  if (verr) return { ok: false, error: vectorFxErrorToString(verr) };
  return { ok: true, state };
}
