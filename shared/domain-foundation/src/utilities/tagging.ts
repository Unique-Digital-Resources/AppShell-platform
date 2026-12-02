/**
 * Domain Foundation — Tagging Utility
 * =====================================
 *
 * A general-purpose, environment-agnostic TAG SPACE: a registry of tag
 * definitions (name + optional color) plus a many-to-many entity↔tag
 * relation keyed by OPAQUE entity ids (a scene object, a layer node, a
 * task, a dock — anything the host application identifies by id).
 *
 * Conventions (matching the sibling environments):
 *   - Stable, opaque identity: counter-issued "tg{n}" tag ids, never
 *     renumbered; the counter is part of the state.
 *   - Operations are value-type discriminated unions applied through
 *     applyTagOperation (clone → mutate → normalize → validate → commit);
 *     on failure the state is left untouched.
 *   - Orcomes carry the full previous state for undo.
 *   - NO DOM, no rendering here — the reusable UI components (e.g. the 3D
 *     scene-tree outliner's tag chips) consume the state through the
 *     application's context contracts.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

/** One tag definition (the vocabulary the entities draw from). */
export interface TagDefinition {
  /** Stable opaque id, e.g. "tg3". */
  id: string;
  name: string;
  /** CSS color or null (the UI falls back to its accent). */
  color: string | null;
}

/** The whole tag-space state. `byEntity` keys are the host's OPAQUE ids. */
export interface TagSpace {
  tags: TagDefinition[];
  /** Entity id → ordered list of tag ids (no duplicates — normalization). */
  byEntity: Record<string, string[]>;
  /** Monotonic tag-id counter ("tg{n}"), part of state (never reset). */
  nextId: number;
}

// ─── ranges ──────────────────────────────────────────────────────────────────

/** Maximum tags in the vocabulary (validation guard). */
export const MAX_TAGS = 64;

/** Maximum tags on one entity (validation + normalization clamp). */
export const MAX_TAGS_PER_ENTITY = 8;

/** Maximum tag name length (validation guard). */
export const MAX_TAG_NAME_LENGTH = 48;

/** A fresh, empty tag space. */
export function createTagSpace(): TagSpace {
  return { tags: [], byEntity: {}, nextId: 0 };
}

// ─── operations ──────────────────────────────────────────────────────────────

export interface TagOperationAddTag { type: "AddTag"; id: string; name: string; color?: string | null }
export interface TagOperationRemoveTag { type: "RemoveTag"; id: string }
export interface TagOperationRenameTag { type: "RenameTag"; id: string; name: string }
export interface TagOperationSetTagColor { type: "SetTagColor"; id: string; color: string | null }
export interface TagOperationTagEntity { type: "TagEntity"; entity: string; tag: string }
export interface TagOperationUntagEntity { type: "UntagEntity"; entity: string; tag: string }
export interface TagOperationSetEntityTags { type: "SetEntityTags"; entity: string; tags: string[] }
export interface TagOperationClearEntityTags { type: "ClearEntityTags"; entity: string }

export type TagOperation =
  | TagOperationAddTag
  | TagOperationRemoveTag
  | TagOperationRenameTag
  | TagOperationSetTagColor
  | TagOperationTagEntity
  | TagOperationUntagEntity
  | TagOperationSetEntityTags
  | TagOperationClearEntityTags;

/** Why a tag operation failed. */
export type TagError =
  | { kind: "DuplicateTagId"; id: string }
  | { kind: "UnknownTag"; id: string }
  | { kind: "EmptyTagName" }
  | { kind: "DuplicateTagName"; name: string }
  | { kind: "TooManyTags" }
  | { kind: "TooManyTagsOnEntity"; entity: string };

/** The outcome of a committed operation (undo payload included). */
export interface TagOutcome {
  name: string;
  label: string;
  /** The full previous state (deep clone) for snapshot undo. */
  previous: TagSpace;
}

// ─── helpers (pure reads) ────────────────────────────────────────────────────

/** The tag ids of an entity (empty array when none). */
export function tagsOfEntity(space: TagSpace, entity: string): string[] {
  return space.byEntity[entity] ?? [];
}

/** The entities carrying a tag (unordered). */
export function entitiesWithTag(space: TagSpace, tag: string): string[] {
  const out: string[] = [];
  for (const [entity, tags] of Object.entries(space.byEntity)) {
    if (tags.includes(tag)) out.push(entity);
  }
  return out;
}

/** The tag definition by id (null when unknown). */
export function tagById(space: TagSpace, id: string): TagDefinition | null {
  return space.tags.find((t) => t.id === id) ?? null;
}

/** Deep clone a tag space. */
export function cloneTagSpace(space: TagSpace): TagSpace {
  return structuredClone(space);
}

// ─── normalization + validation ──────────────────────────────────────────────

/** Deterministic repair: clamp per-entity tag lists (no duplicates, known
 *  ids only, ≤ MAX_TAGS_PER_ENTITY), trim names, drop malformed tags. */
export function normalizeTagSpace(space: TagSpace): void {
  const seen = new Set<string>();
  const kept: TagDefinition[] = [];
  for (const raw of space.tags) {
    if (raw == null || typeof raw !== "object") continue;
    const name = String(raw.name ?? "").trim().slice(0, MAX_TAG_NAME_LENGTH);
    if (name.length === 0) continue;
    const id = typeof raw.id === "string" && /^tg\d+$/.test(raw.id) ? raw.id : `tg${++space.nextId}`;
    if (seen.has(id)) continue;
    seen.add(id);
    kept.push({ id, name, color: typeof raw.color === "string" && raw.color.length > 0 ? raw.color : null });
  }
  space.tags = kept;
  // advance the counter past every kept id (stability across clones)
  for (const t of kept) {
    const n = Number(t.id.slice(2));
    if (Number.isFinite(n) && n > space.nextId) space.nextId = n;
  }
  const known = new Set(kept.map((t) => t.id));
  const byEntity: Record<string, string[]> = {};
  for (const [entity, tags] of Object.entries(space.byEntity ?? {})) {
    if (!Array.isArray(tags)) continue;
    const list: string[] = [];
    for (const tag of tags) {
      if (typeof tag === "string" && known.has(tag) && !list.includes(tag)) list.push(tag);
      if (list.length >= MAX_TAGS_PER_ENTITY) break;
    }
    if (list.length > 0) byEntity[entity] = list;
  }
  space.byEntity = byEntity;
}

/** Steady-state gate: the invariants normalization guarantees. */
export function validateTagSpace(space: TagSpace): TagError | null {
  if (space.tags.length > MAX_TAGS) return { kind: "TooManyTags" };
  const names = new Set<string>();
  for (const tag of space.tags) {
    if (tag.name.trim().length === 0) return { kind: "EmptyTagName" };
    const key = tag.name.toLowerCase();
    if (names.has(key)) return { kind: "DuplicateTagName", name: tag.name };
    names.add(key);
  }
  const known = new Set(space.tags.map((t) => t.id));
  for (const [entity, tags] of Object.entries(space.byEntity)) {
    if (tags.length > MAX_TAGS_PER_ENTITY) return { kind: "TooManyTagsOnEntity", entity };
    for (const tag of tags) {
      if (!known.has(tag)) return { kind: "UnknownTag", id: tag };
    }
  }
  return null;
}

// ─── the operation pipeline ──────────────────────────────────────────────────

/** Issue the next tag id without consuming (drafting). */
export function nextTagId(space: TagSpace): string {
  return `tg${space.nextId + 1}`;
}

/**
 * Apply a tag operation to `space` IN PLACE through the canonical pipeline
 * (normalize → mutate → normalize → validate). Returns the outcome with the
 * PREVIOUS state snapshot on success, or the error (state untouched).
 */
export function applyTagOperation(
  space: TagSpace,
  op: TagOperation,
): { ok: true; outcome: TagOutcome } | { ok: false; error: TagError } {
  normalizeTagSpace(space);
  const previous = cloneTagSpace(space);

  switch (op.type) {
    case "AddTag": {
      if (space.tags.length >= MAX_TAGS) return { ok: false, error: { kind: "TooManyTags" } };
      const name = op.name.trim().slice(0, MAX_TAG_NAME_LENGTH);
      if (name.length === 0) return { ok: false, error: { kind: "EmptyTagName" } };
      if (space.tags.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
        return { ok: false, error: { kind: "DuplicateTagName", name } };
      }
      if (space.tags.some((t) => t.id === op.id)) return { ok: false, error: { kind: "DuplicateTagId", id: op.id } };
      space.tags.push({ id: op.id, name, color: op.color ?? null });
      const n = Number(op.id.slice(2));
      if (Number.isFinite(n) && n > space.nextId) space.nextId = n;
      break;
    }
    case "RemoveTag": {
      space.tags = space.tags.filter((t) => t.id !== op.id);
      for (const tags of Object.values(space.byEntity)) {
        const at = tags.indexOf(op.id);
        if (at >= 0) tags.splice(at, 1);
      }
      break;
    }
    case "RenameTag": {
      const tag = space.tags.find((t) => t.id === op.id);
      if (!tag) return { ok: false, error: { kind: "UnknownTag", id: op.id } };
      const name = op.name.trim().slice(0, MAX_TAG_NAME_LENGTH);
      if (name.length === 0) return { ok: false, error: { kind: "EmptyTagName" } };
      if (space.tags.some((t) => t.id !== op.id && t.name.toLowerCase() === name.toLowerCase())) {
        return { ok: false, error: { kind: "DuplicateTagName", name } };
      }
      tag.name = name;
      break;
    }
    case "SetTagColor": {
      const tag = space.tags.find((t) => t.id === op.id);
      if (!tag) return { ok: false, error: { kind: "UnknownTag", id: op.id } };
      tag.color = op.color;
      break;
    }
    case "TagEntity": {
      if (!space.tags.some((t) => t.id === op.tag)) return { ok: false, error: { kind: "UnknownTag", id: op.tag } };
      const list = space.byEntity[op.entity] ?? (space.byEntity[op.entity] = []);
      if (list.includes(op.tag)) break; // idempotent
      if (list.length >= MAX_TAGS_PER_ENTITY) return { ok: false, error: { kind: "TooManyTagsOnEntity", entity: op.entity } };
      list.push(op.tag);
      break;
    }
    case "UntagEntity": {
      const list = space.byEntity[op.entity];
      if (!list) break;
      const at = list.indexOf(op.tag);
      if (at >= 0) list.splice(at, 1);
      break;
    }
    case "SetEntityTags": {
      const known = new Set(space.tags.map((t) => t.id));
      const list: string[] = [];
      for (const tag of op.tags) {
        if (!known.has(tag)) return { ok: false, error: { kind: "UnknownTag", id: tag } };
        if (!list.includes(tag)) list.push(tag);
      }
      if (list.length > MAX_TAGS_PER_ENTITY) return { ok: false, error: { kind: "TooManyTagsOnEntity", entity: op.entity } };
      if (list.length === 0) delete space.byEntity[op.entity];
      else space.byEntity[op.entity] = list;
      break;
    }
    case "ClearEntityTags": {
      delete space.byEntity[op.entity];
      break;
    }
  }

  normalizeTagSpace(space);
  const verr = validateTagSpace(space);
  if (verr) {
    // restore the pre-state — the operation is rejected wholesale
    space.tags = previous.tags;
    space.byEntity = previous.byEntity;
    space.nextId = previous.nextId;
    return { ok: false, error: verr };
  }

  const name = `tags.${op.type.toLowerCase()}`;
  return {
    ok: true,
    outcome: { name, label: `${op.type} → ${"id" in op ? op.id : "entity" in op ? op.entity : ""}`, previous },
  };
}

/** Human message for a tag error (toasts). */
export function tagErrorToString(error: TagError): string {
  switch (error.kind) {
    case "DuplicateTagId": return `duplicate tag id ${error.id}`;
    case "UnknownTag": return `unknown tag ${error.id}`;
    case "EmptyTagName": return "tag name is empty";
    case "DuplicateTagName": return `a tag named "${error.name}" already exists`;
    case "TooManyTags": return "too many tags";
    case "TooManyTagsOnEntity": return "too many tags on one item";
  }
}

// ─── compact codec (document [tags] sections) ────────────────────────────────

/** Quote a string for the compact format ("" only when needed). */
function quote(value: string): string {
  return /["\s]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
}

/** Serialize the tag space: `tag <id> <name> [color]` + `ent <id> <tags…>`. */
export function tagSpaceToCompactString(space: TagSpace): string {
  const lines: string[] = [];
  for (const tag of space.tags) {
    lines.push(
      `tag ${tag.id} ${quote(tag.name)}${tag.color != null ? ` ${tag.color}` : ""}`,
    );
  }
  for (const [entity, tags] of Object.entries(space.byEntity)) {
    if (tags.length === 0) continue;
    lines.push(`ent ${quote(entity)} ${tags.join(" ")}`);
  }
  return lines.join("\n");
}

/**
 * Parse the compact format (absent/empty → a fresh empty space). Unknown
 * entity ids are KEPT — the host drops them when their entity is gone
 * (opaque ids, exactly like the vectorfx shape stacks).
 */
export function tagSpaceFromCompactString(text: string): { ok: true; state: TagSpace } | { ok: false; error: string } {
  const space = createTagSpace();
  let counter = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    counter += 1;
    const parts = line.match(/"[^"]*(?:\\"[^"]*)*"|\S+/g) ?? [];
    const unquote = (v: string): string =>
      v.startsWith('"') && v.endsWith('"') && v.length >= 2 ? v.slice(1, -1).replace(/\\"/g, '"') : v;
    const head = parts[0];
    if (head === "tag") {
      if (parts.length < 3) return { ok: false, error: `tag line needs id + name: ${line}` };
      const id = parts[1];
      const name = unquote(parts[2]);
      const color = parts[3] != null ? unquote(parts[3]) : null;
      space.tags.push({ id, name, color });
    } else if (head === "ent") {
      if (parts.length < 3) return { ok: false, error: `ent line needs entity + tags: ${line}` };
      const entity = unquote(parts[1]);
      const tags = parts.slice(2);
      space.byEntity[entity] = tags;
    } else {
      return { ok: false, error: `unknown line "${line}"` };
    }
  }
  // ids are opaque here — normalization repairs counter + unknown refs
  normalizeTagSpace(space);
  void counter;
  return { ok: true, state: space };
}
