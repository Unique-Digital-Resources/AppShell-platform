/**
 * Audio Domain Foundation — Serialization
 * ==========================================
 *
 * Audio JSON + compact-text serializers and parsers — the audio
 * environment's serialization contract (pure logic: tokenizer + parser +
 * printer), mirroring the animation-track environment's approach.
 *
 * Supports two formats:
 *  1. JSON — audioToJson / audioFromJson: the full structural
 *     representation. Ids are adopted as-is so the format round-trips
 *     losslessly; unknown fields default like the animation-track JSON
 *     reader.
 *  2. Compact text — audioToCompactString / audioFromCompactString: a
 *     human-readable line format (mirrors the app document's [audio]
 *     section shape):
 *
 *     audio 3
 *     object "au1" "Demo Audio" 7.5 track "tr15" volume 80 pitch 100 peaks "0,8,22"
 *
 *     - header: nextId
 *     - object line: object id name duration track "…" [volume N] [pitch N]
 *       [muted] [peaks "…"] — modifiers present only when set (defaults:
 *       volume 100, pitch 100, unmuted, no peaks)
 *
 * Both import paths normalize + validate before adopting and reject on
 * validation failure. Strings are quoted with backslash escapes so every
 * name round-trips exactly.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2 (Serialization contracts).
 */

import {
  DEFAULT_AUDIO_PITCH,
  DEFAULT_AUDIO_VOLUME,
  type AudioObject,
  type AudioState,
} from "./types";
import { normalizeAudio } from "./normalization";
import { validateAudio } from "./validation";
import { audioErrorToString } from "./error";

/** Result contract shared by both import paths. */
export type AudioImportResult =
  | { ok: true; state: AudioState }
  | { ok: false; error: string };

// ─── JSON reader ─────────────────────────────────────────────────────────────

function readNumber(v: unknown, fallback: number): number {
  return typeof v === "number" ? v : fallback;
}
function readString(v: unknown, fallback: string): string {
  return typeof v === "string" ? v : fallback;
}
function readBoolean(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function readAudioObjectFromJSON(data: unknown): AudioObject {
  if (data === null || typeof data !== "object") throw new Error("audio: object must be an object");
  const d = data as Record<string, unknown>;
  if (typeof d.id !== "string") throw new Error("audio: object missing id");
  const rawPeaks: unknown[] = Array.isArray(d.peaks) ? d.peaks : [];
  return {
    id: d.id,
    name: readString(d.name, "Audio"),
    duration: readNumber(d.duration, 1),
    trackId: readString(d.trackId, ""),
    volume: readNumber(d.volume, DEFAULT_AUDIO_VOLUME),
    pitch: readNumber(d.pitch, DEFAULT_AUDIO_PITCH),
    muted: readBoolean(d.muted, false),
    peaks: rawPeaks.map((p) => readNumber(p, 0)),
  };
}

function readStateFromJSON(data: unknown): AudioState {
  if (data === null || typeof data !== "object") throw new Error("audio: state must be an object");
  const d = data as Record<string, unknown>;
  const rawObjects: unknown[] = Array.isArray(d.objects) ? d.objects : [];
  return {
    objects: rawObjects.map(readAudioObjectFromJSON),
    nextId: readNumber(d.nextId, 0),
  };
}

// ─── Compact tokenizer (words / strings / numbers, line-oriented) ────────────

type CompactToken =
  | { kind: "word"; value: string }
  | { kind: "string"; value: string }
  | { kind: "number"; value: number };

function tokenizeLine(line: string): CompactToken[] {
  const tokens: CompactToken[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === " " || ch === "\t") {
      i++;
      continue;
    }
    if (ch === '"') {
      i++;
      let value = "";
      while (i < line.length && line[i] !== '"') {
        if (line[i] === "\\" && i + 1 < line.length) {
          const next = line[i + 1];
          if (next === '"' || next === "\\") {
            value += next;
            i += 2;
            continue;
          }
        }
        value += line[i];
        i++;
      }
      if (i >= line.length) throw new Error("audio: unterminated string");
      i++; // closing quote
      tokens.push({ kind: "string", value });
      continue;
    }
    const start = i;
    while (i < line.length && line[i] !== " " && line[i] !== "\t" && line[i] !== '"') i++;
    const word = line.slice(start, i);
    if (word.length === 0) throw new Error("audio: empty token");
    const num = Number(word);
    tokens.push(
      word !== "" && !Number.isNaN(num) && /^[-+.]?\d/.test(word)
        ? { kind: "number", value: num }
        : { kind: "word", value: word },
    );
  }
  return tokens;
}

// ─── Compact parser ──────────────────────────────────────────────────────────

function parseCompact(text: string): AudioState {
  const lines = text.split("\n");
  let nextId = 0;
  const objects: AudioObject[] = [];
  let sawHeader = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length === 0) continue;

    if (!sawHeader) {
      const tokens = tokenizeLine(line);
      if (tokens.length !== 2 || tokens[0].kind !== "word" || tokens[0].value !== "audio" || tokens[1].kind !== "number") {
        throw new Error("audio: expected header `audio <nextId>`");
      }
      nextId = tokens[1].value;
      sawHeader = true;
      continue;
    }

    const tokens = tokenizeLine(line);
    if (tokens.length === 0 || tokens[0].kind !== "word" || tokens[0].value !== "object") {
      throw new Error(`audio: unexpected line: ${line}`);
    }
    if (tokens.length < 4 || tokens[1].kind !== "string" || tokens[2].kind !== "string" || tokens[3].kind !== "number") {
      throw new Error(`audio: malformed object line: ${line}`);
    }
    const obj: AudioObject = {
      id: tokens[1].value,
      name: tokens[2].value,
      duration: tokens[3].value,
      trackId: "",
      volume: DEFAULT_AUDIO_VOLUME,
      pitch: DEFAULT_AUDIO_PITCH,
      muted: false,
      peaks: [],
    };
    let i = 4;
    while (i < tokens.length) {
      const mod = tokens[i];
      if (mod.kind !== "word") throw new Error(`audio: expected modifier word: ${line}`);
      switch (mod.value) {
        case "track": {
          const t = tokens[i + 1];
          if (!t || t.kind !== "string") throw new Error(`audio: track must be a quoted id: ${line}`);
          obj.trackId = t.value;
          i += 2;
          break;
        }
        case "volume": {
          const t = tokens[i + 1];
          if (!t || t.kind !== "number") throw new Error(`audio: volume must be a number: ${line}`);
          obj.volume = t.value;
          i += 2;
          break;
        }
        case "pitch": {
          const t = tokens[i + 1];
          if (!t || t.kind !== "number") throw new Error(`audio: pitch must be a number: ${line}`);
          obj.pitch = t.value;
          i += 2;
          break;
        }
        case "muted": {
          obj.muted = true;
          i += 1;
          break;
        }
        case "peaks": {
          const t = tokens[i + 1];
          if (!t || t.kind !== "string") throw new Error(`audio: peaks must be a quoted string: ${line}`);
          obj.peaks = t.value
            .split(",")
            .map((s) => s.trim())
            .filter((s) => s.length > 0)
            .map((s) => Number(s));
          i += 2;
          break;
        }
        default:
          throw new Error(`audio: unknown modifier "${mod.value}": ${line}`);
      }
    }
    if (obj.trackId === "") throw new Error(`audio: missing track link: ${line}`);
    objects.push(obj);
  }

  if (!sawHeader) throw new Error("audio: missing header");
  return { objects, nextId };
}

// ─── Import adoption (normalize + validate before adopting) ──────────────────

function adoptImportedState(state: AudioState): AudioImportResult {
  normalizeAudio(state);
  const err = validateAudio(state);
  if (err) return { ok: false, error: audioErrorToString(err) };
  return { ok: true, state };
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ─── Public API ──────────────────────────────────────────────────────────────

/** Serialize an audio state to JSON (ids and all fields preserved). */
export function audioToJson(state: AudioState): string {
  return JSON.stringify(state);
}

/** Parse a JSON audio state produced by `audioToJson` (or a compatible
 *  document). Normalizes + validates before adopting; rejects on failure. */
export function audioFromJson(text: string): AudioImportResult {
  try {
    const data: unknown = JSON.parse(text);
    return adoptImportedState(readStateFromJSON(data));
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

function escapeString(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
}

function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** Serialize an audio state to the compact text format (multi-line). */
export function audioToCompactString(state: AudioState): string {
  const lines: string[] = [`audio ${state.nextId}`];
  for (const obj of state.objects) {
    const mods: string[] = ["track", escapeString(obj.trackId)];
    if (obj.volume !== DEFAULT_AUDIO_VOLUME) mods.push("volume", String(obj.volume));
    if (obj.pitch !== DEFAULT_AUDIO_PITCH) mods.push("pitch", String(obj.pitch));
    if (obj.muted) mods.push("muted");
    if (obj.peaks.length > 0) mods.push("peaks", escapeString(obj.peaks.join(",")));
    lines.push(
      `object ${escapeString(obj.id)} ${escapeString(obj.name)} ${round(obj.duration)} ${mods.join(" ")}`,
    );
  }
  return lines.join("\n");
}

/** Parse the compact text format produced by `audioToCompactString`.
 *  Normalizes + validates before adopting; rejects on failure. */
export function audioFromCompactString(text: string): AudioImportResult {
  try {
    return adoptImportedState(parseCompact(text));
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}
