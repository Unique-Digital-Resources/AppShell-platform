/**
 * World-3D Domain Foundation — Serialization
 * ============================================
 *
 * Round-trip compact text for the world-3d state (the same role
 * `timelineToCompactString` plays for the animation-track environment; the
 * graphics document embeds these lines verbatim in its [scene3d] section).
 *
 * Format (one line per object, order-INSITIVE — the relation is unordered,
 * the writer emits deterministic name-sorted order for stable diffs):
 *
 *   view <azimuth> <elevation> <distance> <tx> <ty> <tz> <fov> <roll> persp|ortho [camId]
 *   obj "so1" "cube" "Cube" parent "so0" pos 1 2 0.5 rot 0 45 0 scale 1 1 1
 *       size 2 2 2 color "#8FE3A5" hidden collapsed
 *       array "sm1" 3 2.2 0 0 disabled collapsed
 *
 * Defaults are omitted on write and defaulted on read: no parent (root),
 * pos 0 0 0, rot 0 0 0, scale 1 1 1, size = the kind default, color = the
 * default scene color, visible, expanded. Modifier tokens (STACK ORDER —
 * they compose in sequence) append after the base modifiers: an `array`
 * token is `array "id" <count> <ox> <oy> <oz>` + optional `disabled` /
 * `collapsed` flags (enabled + expanded are the defaults). The view line's
 * trailing camId token (the VIEW-THROUGH camera object; absent = the
 * turntable viewport) is likewise optional — older documents parse with
 * cameraId = null.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { byNameThenId, orderedSceneForest } from "../../relations/scene-tree";
import {
  createSceneObject,
  defaultCamera3d,
  defaultKindSize,
  defaultSceneColor,
  identityTransform,
} from "./model";
import { normalizeWorld3d } from "./normalization";
import { validateWorld3d } from "./validation";
import { isSceneObjectKind, type World3dError } from "./error";
import type { Camera3dState, SceneObject, SceneObjectKind, World3dState } from "./types";

// ─── Writer ──────────────────────────────────────────────────────────────────

function num(n: number, digits = 4): string {
  const f = 10 ** digits;
  const r = Math.round(n * f) / f;
  return String(r);
}

function q(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Serialize the whole world state to compact text (view line + obj lines). */
export function world3dToCompactString(state: World3dState): string {
  const lines: string[] = [];
  const view = state.view;
  lines.push(
    `view ${num(view.azimuth, 3)} ${num(view.elevation, 3)} ${num(view.distance)} ` +
      `${num(view.target.x)} ${num(view.target.y)} ${num(view.target.z)} ` +
      `${num(view.fov, 2)} ${num(view.roll, 2)} ${view.ortho ? "ortho" : "persp"}` +
      // the optional VIEW-THROUGH camera token (absent = the turntable)
      (view.cameraId != null ? ` ${view.cameraId}` : ""),
  );
  // deterministic write order (name, then id) — the relation is unordered,
  // so ANY order round-trips; sorted output keeps document diffs stable
  for (const object of orderedSceneForest(state.objects, byNameThenId)) {
    const mods: string[] = [];
    if (object.parentId != null) mods.push(`parent ${q(object.parentId)}`);
    const t = object.transform;
    if (t.position.x !== 0 || t.position.y !== 0 || t.position.z !== 0) {
      mods.push(`pos ${num(t.position.x)} ${num(t.position.y)} ${num(t.position.z)}`);
    }
    if (t.rotation.x !== 0 || t.rotation.y !== 0 || t.rotation.z !== 0) {
      mods.push(`rot ${num(t.rotation.x, 3)} ${num(t.rotation.y, 3)} ${num(t.rotation.z, 3)}`);
    }
    if (t.scale.x !== 1 || t.scale.y !== 1 || t.scale.z !== 1) {
      mods.push(`scale ${num(t.scale.x)} ${num(t.scale.y)} ${num(t.scale.z)}`);
    }
    const def = defaultKindSize(object.kind);
    if (
      object.size.x !== def.x || object.size.y !== def.y || object.size.z !== def.z
    ) {
      mods.push(`size ${num(object.size.x)} ${num(object.size.y)} ${num(object.size.z)}`);
    }
    if (object.color !== defaultSceneColor()) mods.push(`color ${q(object.color)}`);
    if (!object.visible) mods.push("hidden");
    if (!object.expanded) mods.push("collapsed");
    // the ORDERED modifier stack — token order == stack order (composes!)
    for (const modifier of object.modifiers) {
      if (modifier.type !== "array") continue; // future kinds degrade away
      const parts = [
        `array ${q(modifier.id)} ${num(modifier.count, 0)}`,
        num(modifier.offset.x), num(modifier.offset.y), num(modifier.offset.z),
      ];
      if (!modifier.enabled) parts.push("disabled");
      if (!modifier.expanded) parts.push("collapsed");
      mods.push(parts.join(" "));
    }
    lines.push(
      `obj ${q(object.id)} ${object.kind} ${q(object.name)}${mods.length > 0 ? " " + mods.join(" ") : ""}`,
    );
  }
  return lines.join("\n");
}

// ─── Parser ──────────────────────────────────────────────────────────────────

/** One compact-line token: a bare word, a quoted string, or a number. */
type W3Token =
  | { kind: "word"; value: string }
  | { kind: "string"; value: string }
  | { kind: "number"; value: number };

/** Minimal tokenizer for one compact line: words, "strings", numbers. */
function tokenize(line: string): W3Token[] {
  const out: W3Token[] = [];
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

/**
 * Parse compact text into a world state (normalize + validate gate — a
 * parse either yields a fully valid state or an error). Unknown lines are
 * errors (strict round-trip).
 */
export function world3dFromCompactString(text: string): { ok: true; state: World3dState } | { ok: false; error: World3dError | string } {
  const objects: SceneObject[] = [];
  let view: Camera3dState = defaultCamera3d();
  let nextId = 0;
  let nextModifierId = 0;

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    const tokens = tokenize(line);
    const head = tokens[0];
    if (head?.kind === "word" && head.value === "view") {
      // numbers first (azimuth, elevation, distance, target xyz, fov, roll),
      // then the projection word, then the OPTIONAL view-through camera id
      const nums: number[] = [];
      let i = 1;
      while (i < tokens.length && tokens[i].kind === "number") {
        nums.push((tokens[i] as { kind: "number"; value: number }).value);
        i += 1;
      }
      if (nums.length < 7) return { ok: false, error: "view line needs 7 numbers + projection" };
      const proj = tokens[i];
      if (proj?.kind !== "word" || (proj.value !== "persp" && proj.value !== "ortho")) {
        return { ok: false, error: "view line needs a persp|ortho projection token" };
      }
      // optional trailing camera id (view-through mode; older docs → null)
      const camTok = tokens[i + 1];
      const cameraId =
        camTok != null && (camTok.kind === "word" || camTok.kind === "string") && camTok.value.length > 0
          ? camTok.value
          : null;
      view = {
        azimuth: nums[0],
        elevation: nums[1],
        distance: nums[2],
        target: { x: nums[3], y: nums[4], z: nums[5] },
        fov: nums[6],
        ortho: proj.value === "ortho",
        // roll is optional (older documents have 7 numbers) — 0 = unrolled
        roll: nums.length > 7 ? nums[7] : 0,
        cameraId,
      };
      continue;
    }
    if (head?.kind === "word" && head.value === "obj") {
      const id = tokens[1];
      const kindTok = tokens[2];
      const name = tokens[3];
      if (id?.kind !== "string" || kindTok?.kind !== "word" || name?.kind !== "string") {
        return { ok: false, error: `malformed obj line: ${line}` };
      }
      if (!isSceneObjectKind(kindTok.value)) {
        return { ok: false, error: `unknown object kind "${kindTok.value}"` };
      }
      const object = createSceneObject(id.value, kindTok.value as SceneObjectKind, name.value, null);
      // modifiers
      const readTriple = (i: number): { i: number; xyz: { x: number; y: number; z: number } | null } => {
        const a = tokens[i + 1];
        const b = tokens[i + 2];
        const c = tokens[i + 3];
        if (a?.kind === "number" && b?.kind === "number" && c?.kind === "number") {
          return { i: i + 3, xyz: { x: a.value, y: b.value, z: c.value } };
        }
        return { i, xyz: null };
      };
      for (let i = 4; i < tokens.length; i++) {
        const mod = tokens[i];
        if (mod.kind !== "word") return { ok: false, error: `unexpected modifier at token ${i}: ${line}` };
        switch (mod.value) {
          case "parent": {
            const v = tokens[++i];
            if (v?.kind !== "string") return { ok: false, error: `parent must be a quoted id: ${line}` };
            object.parentId = v.value;
            break;
          }
          case "pos": {
            const r = readTriple(i);
            if (!r.xyz) return { ok: false, error: `pos needs 3 numbers: ${line}` };
            object.transform.position = r.xyz;
            i = r.i;
            break;
          }
          case "rot": {
            const r = readTriple(i);
            if (!r.xyz) return { ok: false, error: `rot needs 3 numbers: ${line}` };
            object.transform.rotation = r.xyz;
            i = r.i;
            break;
          }
          case "scale": {
            const r = readTriple(i);
            if (!r.xyz) return { ok: false, error: `scale needs 3 numbers: ${line}` };
            object.transform.scale = r.xyz;
            i = r.i;
            break;
          }
          case "size": {
            const r = readTriple(i);
            if (!r.xyz) return { ok: false, error: `size needs 3 numbers: ${line}` };
            object.size = r.xyz;
            i = r.i;
            break;
          }
          case "color": {
            const v = tokens[++i];
            if (v?.kind !== "string") return { ok: false, error: `color must be a quoted hex: ${line}` };
            object.color = v.value;
            break;
          }
          case "hidden":
            object.visible = false;
            break;
          case "collapsed":
            object.expanded = false;
            break;
          case "array": {
            // `array "sm1" <count> <ox> <oy> <oz> [disabled] [collapsed]`
            const mid = tokens[++i];
            const countTok = tokens[i + 1];
            if (mid?.kind !== "string" || countTok?.kind !== "number") {
              return { ok: false, error: `array modifier needs a quoted id + count: ${line}` };
            }
            const off = readTriple(i + 1);
            if (!off.xyz) return { ok: false, error: `array modifier needs 3 offset numbers: ${line}` };
            i = off.i;
            let enabled = true;
            let expanded = true;
            // optional trailing flags (stop at the next keyword token)
            while (i + 1 < tokens.length) {
              const flag = tokens[i + 1];
              if (flag?.kind === "word" && flag.value === "disabled") {
                enabled = false;
                i += 1;
              } else if (flag?.kind === "word" && flag.value === "collapsed") {
                expanded = false;
                i += 1;
              } else {
                break;
              }
            }
            object.modifiers.push({
              id: mid.value,
              type: "array",
              enabled,
              expanded,
              count: countTok.value,
              offset: off.xyz,
            });
            break;
          }
          default:
            return { ok: false, error: `unknown obj modifier "${mod.value}": ${line}` };
        }
      }
      objects.push(object);
      const n = Number(/^so(\d+)$/.exec(object.id)?.[1] ?? NaN);
      if (Number.isFinite(n) && n > nextId) nextId = n;
      for (const modifier of object.modifiers) {
        const m = Number(/^sm(\d+)$/.exec(modifier.id)?.[1] ?? NaN);
        if (Number.isFinite(m) && m > nextModifierId) nextModifierId = m;
      }
      continue;
    }
    return { ok: false, error: `unknown line: ${line}` };
  }

  const state: World3dState = {
    objects,
    selectedIds: [],
    activeId: null,
    nextId,
    nextModifierId,
    view,
  };
  normalizeWorld3d(state);
  const verr = validateWorld3d(state);
  if (verr) return { ok: false, error: verr };
  return { ok: true, state };
}

// ─── JSON round-trip (foundation parity with the sibling environments) ───────

/** Serialize to plain JSON (document exchange format). */
export function world3dToJson(state: World3dState): string {
  return JSON.stringify(state);
}

/** Parse JSON into a validated world state. */
export function world3dFromJson(text: string): { ok: true; state: World3dState } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(text) as World3dState;
    const state: World3dState = {
      objects: Array.isArray(parsed.objects) ? parsed.objects : [],
      selectedIds: Array.isArray(parsed.selectedIds) ? parsed.selectedIds : [],
      activeId: typeof parsed.activeId === "string" ? parsed.activeId : null,
      nextId: Number.isFinite(parsed.nextId) ? parsed.nextId : 0,
      nextModifierId: Number.isFinite(parsed.nextModifierId) ? parsed.nextModifierId : 0,
      view: { ...defaultCamera3d(), ...(parsed.view ?? {}) },
    };
    normalizeWorld3d(state);
    const verr = validateWorld3d(state);
    if (verr) return { ok: false, error: JSON.stringify(verr) };
    return { ok: true, state };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

/** Fresh default object helper re-export for codec users. */
export { identityTransform };
