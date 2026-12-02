/**
 * Layer-Tree Domain Foundation — Serialization
 * ================================================
 *
 * Layer-tree JSON + compact-text serializers and parsers — the layer-tree
 * environment's serialization contract (pure logic: tokenizer + parser +
 * printer), mirroring the other environments' approach.
 *
 * Supports two formats:
 *  1. JSON — layerTreeToJson / layerTreeFromJson: the full structural
 *     representation. Ids are adopted as-is so the format round-trips
 *     losslessly; unknown fields default like the docking JSON reader.
 *  2. Compact text — layerTreeToCompactString / layerTreeFromCompactString:
 *     a human-readable brace format:
 *
 *     layer-tree 6
 *     layer "ly1" "Background"
 *     group "gr1" "Artwork" collapsed {
 *       layer "ly2" "Circle 1"
 *       layer "ly3" "Rect 1"
 *     }
 *     layer "ly4" "Top"
 *
 *     - header: `layer-tree {nextId}`
 *     - nesting braces carry the parenting (parentId is derived, so the
 *       canonical contiguous layout is reconstructed exactly)
 *     - group modifier `collapsed` present only when expanded === false
 *     - selection/activeId are transient view state and NOT serialized
 *
 * Both import paths normalize + validate before adopting and reject on
 * validation failure. Strings are quoted with backslash escapes so every
 * name round-trips exactly.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2 (Serialization contracts).
 */

import type { LayerNode, LayerNodeKind, LayerTreeState } from "./types";
import { createGroupNode, createLayerNode, createLayerTreeState } from "./model";
import { normalizeLayerTree } from "./normalization";
import { validateLayerTree } from "./validation";
import { layerTreeErrorToString, type LayerTreeError } from "./error";

/** Result contract shared by both import paths. */
export type LayerTreeImportResult =
  | { ok: true; state: LayerTreeState }
  | { ok: false; error: string };

// ─── JSON reader ─────────────────────────────────────────────────────────────

function readString(v: unknown, fallback: string): string {
  return typeof v === "string" ? v : fallback;
}

function readNodeFromJSON(data: unknown): LayerNode {
  if (data === null || typeof data !== "object") throw new Error("layer-tree: node must be an object");
  const d = data as Record<string, unknown>;
  if (typeof d.id !== "string") throw new Error("layer-tree: node missing id");
  const kind: LayerNodeKind = d.kind === "group" ? "group" : "layer";
  return {
    id: d.id,
    kind,
    name: readString(d.name, ""),
    parentId: typeof d.parentId === "string" ? d.parentId : null,
    expanded: typeof d.expanded === "boolean" ? d.expanded : true,
  };
}

/** Serialize the state to a JSON-safe value. */
export function layerTreeToJson(state: LayerTreeState): unknown {
  return {
    nodes: state.nodes.map((n) => ({ ...n })),
    selectedIds: [...state.selectedIds],
    activeId: state.activeId,
    nextId: state.nextId,
  };
}

/** Parse a JSON layer-tree (normalize + validate before adopting). */
export function layerTreeFromJson(data: unknown): LayerTreeImportResult {
  try {
    if (data === null || typeof data !== "object") {
      return { ok: false, error: "layer-tree: document must be an object" };
    }
    const d = data as Record<string, unknown>;
    const rawNodes: unknown[] = Array.isArray(d.nodes) ? d.nodes : [];
    const state: LayerTreeState = {
      nodes: rawNodes.map((n) => readNodeFromJSON(n)),
      selectedIds: Array.isArray(d.selectedIds)
        ? d.selectedIds.filter((s): s is string => typeof s === "string")
        : [],
      activeId: typeof d.activeId === "string" ? d.activeId : null,
      nextId: typeof d.nextId === "number" ? d.nextId : 0,
    };
    return adopt(state);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// ─── Compact-text tokenizer/printer ──────────────────────────────────────────

/** Split a compact line into tokens: quoted strings (with escapes) + bare words. */
function tokenizeCompactLine(line: string): { ok: true; tokens: string[] } | { ok: false; error: string } {
  const tokens: string[] = [];
  let i = 0;
  while (i < line.length) {
    while (i < line.length && /\s/.test(line[i])) i++;
    if (i >= line.length) break;
    if (line[i] === '"') {
      i++;
      let value = "";
      while (i < line.length && line[i] !== '"') {
        if (line[i] === "\\" && i + 1 < line.length) {
          const next = line[i + 1];
          if (next === "n") value += "\n";
          else if (next === "t") value += "\t";
          else if (next === "r") value += "\r";
          else value += next; // \" and \\ and anything else
          i += 2;
        } else {
          value += line[i];
          i++;
        }
      }
      if (i >= line.length) return { ok: false, error: `layer-tree: unterminated string in line: ${line}` };
      i++;
      tokens.push(value);
    } else {
      let word = "";
      while (i < line.length && !/\s/.test(line[i])) {
        word += line[i];
        i++;
      }
      tokens.push(word);
    }
  }
  return { ok: true, tokens };
}

function quoteCompact(value: string): string {
  let out = '"';
  for (const ch of value) {
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\r") out += "\\r";
    else out += ch;
  }
  return out + '"';
}

// ─── Compact printer ─────────────────────────────────────────────────────────

/** Print the state as the compact brace format (canonical, 2-space indent). */
export function layerTreeToCompactString(state: LayerTreeState): string {
  const lines: string[] = [`layer-tree ${state.nextId}`];
  const walk = (parentId: string | null, depth: number): void => {
    for (const node of state.nodes) {
      if (node.parentId !== parentId) continue;
      const indent = "  ".repeat(depth);
      if (node.kind === "group") {
        const collapsed = node.expanded ? "" : " collapsed";
        lines.push(`${indent}group ${quoteCompact(node.id)} ${quoteCompact(node.name)}${collapsed} {`);
        walk(node.id, depth + 1);
        lines.push(`${indent}}`);
      } else {
        lines.push(`${indent}layer ${quoteCompact(node.id)} ${quoteCompact(node.name)}`);
      }
    }
  };
  walk(null, 0);
  return lines.join("\n") + "\n";
}

// ─── Compact parser ──────────────────────────────────────────────────────────

/**
 * Parse the compact brace format. A single pass with an explicit stack: a
 * group line ending in `{` pushes that group's id; `}` pops it. The stack
 * top is the parentId of every subsequent node until the matching `}`.
 */
export function layerTreeFromCompactString(text: string): LayerTreeImportResult {
  const state = createLayerTreeState();
  const stack: string[] = [];
  let headerParsed = false;

  const lines = text.split("\n");
  for (let ln = 0; ln < lines.length; ln++) {
    const line = lines[ln].trim();
    if (line.length === 0) continue;
    const r = tokenizeCompactLine(line);
    if (!r.ok) return { ok: false, error: r.error };
    const tokens = r.tokens;

    if (!headerParsed) {
      if (tokens[0] !== "layer-tree" || tokens.length !== 2 || !/^\d+$/.test(tokens[1] ?? "")) {
        return { ok: false, error: `layer-tree: expected "layer-tree {nextId}" header` };
      }
      state.nextId = Number(tokens[1]);
      headerParsed = true;
      continue;
    }

    if (tokens[0] === "}") {
      if (stack.length === 0) {
        return { ok: false, error: `layer-tree: unbalanced "}" (line ${ln + 1})` };
      }
      stack.pop();
      continue;
    }

    if (tokens[0] === "layer" || tokens[0] === "group") {
      const isGroup = tokens[0] === "group";
      const id = tokens[1];
      const name = tokens[2];
      if (id === undefined || name === undefined) {
        return { ok: false, error: `layer-tree: malformed ${tokens[0]} line (line ${ln + 1})` };
      }
      // allowed shapes: layer id name | group id name [collapsed] [{]
      if (tokens.length > 3 && !(isGroup && (tokens.length === 4 || tokens.length === 5))) {
        return { ok: false, error: `layer-tree: malformed ${tokens[0]} line (line ${ln + 1})` };
      }
      const parentId = stack.length > 0 ? stack[stack.length - 1] : null;
      const node = isGroup ? createGroupNode(id, name, parentId) : createLayerNode(id, name, parentId);
      if (isGroup) {
        if (tokens.includes("collapsed")) node.expanded = false;
        if (tokens[tokens.length - 1] === "{") stack.push(id);
      }
      state.nodes.push(node);
      continue;
    }

    return { ok: false, error: `layer-tree: unexpected line (line ${ln + 1}): ${line}` };
  }

  if (stack.length > 0) {
    return { ok: false, error: "layer-tree: unbalanced braces (a group was never closed)" };
  }
  return adopt(state);
}

// ─── Shared adoption gate ────────────────────────────────────────────────────

function adopt(state: LayerTreeState): LayerTreeImportResult {
  normalizeLayerTree(state);
  const err: LayerTreeError | null = validateLayerTree(state);
  if (err) return { ok: false, error: layerTreeErrorToString(err) };
  return { ok: true, state };
}
