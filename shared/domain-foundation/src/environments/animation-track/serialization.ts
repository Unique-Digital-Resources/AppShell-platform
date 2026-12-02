/**
 * Animation-Track Domain Foundation — Serialization
 * ===================================================
 *
 * Timeline JSON + compact-text serializers and parsers — the
 * animation-track environment's serialization contract (pure logic:
 * tokenizer + parser + printer), mirroring the docking environment's
 * approach.
 *
 * Supports two formats:
 *  1. JSON — timelineToJson / timelineFromJson: the full structural
 *     representation. Ids are adopted as-is so the format round-trips
 *     losslessly; unknown fields default like the docking JSON reader.
 *  2. Compact text — timelineToCompactString / timelineFromCompactString:
 *     a human-readable line format:
 *
 *     timeline 10 2.5 false false 1 0.25 100 6
 *     track "tr1" "Property 1" keyframe owner "Group A" color "#FF5C5C" hidden locked {
 *       kf "kf1" 0.5 1 linear
 *       kf "kf2" 2.25 0 ease-in
 *     }
 *     track "tr2" "Audio" clip {
 *       clip "cl1" 0 3.5 "Intro" color "#7DB8E8"
 *     }
 *
 *     - header: duration playhead playing loop speed snapInterval
 *       pixelsPerSecond nextId
 *     - track modifiers: `owner "…"`, `color "…"`, `hidden` (visible=false),
 *       `locked` — present only when set
 *     - keyframe line: kf id time value transition [channel] — the optional
 *       trailing word names the value channel (property) the keyframe
 *       transitions; omitted means unchanneled
 *     - clip line: clip id start end label [color "…"]
 *
 * Both import paths normalize + validate before adopting and reject on
 * validation failure. Strings are quoted with backslash escapes so every
 * label/name/color round-trips exactly.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2 (Serialization contracts).
 */

import {
  DEFAULT_DURATION,
  DEFAULT_PPS,
  KEYFRAME_TRANSITIONS,
  type Clip,
  type Keyframe,
  type KeyframeTransition,
  type TimelineState,
  type Track,
  type TrackType,
} from "./types";
import { normalizeTimeline } from "./normalization";
import { validateTimeline } from "./validation";
import { timelineErrorToString } from "./error";

/** Result contract shared by both import paths. */
export type TimelineImportResult =
  | { ok: true; state: TimelineState }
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
function readStringOrNull(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function readKeyframeFromJSON(data: unknown): Keyframe {
  if (data === null || typeof data !== "object") throw new Error("timeline: keyframe must be an object");
  const d = data as Record<string, unknown>;
  if (typeof d.id !== "string") throw new Error("timeline: keyframe missing id");
  const transition =
    typeof d.transition === "string" && KEYFRAME_TRANSITIONS.includes(d.transition)
      ? (d.transition as KeyframeTransition)
      : "linear";
  return {
    id: d.id,
    time: readNumber(d.time, 0),
    value: readNumber(d.value, 0),
    transition,
    channel: readStringOrNull(d.channel),
  };
}

function readClipFromJSON(data: unknown): Clip {
  if (data === null || typeof data !== "object") throw new Error("timeline: clip must be an object");
  const d = data as Record<string, unknown>;
  if (typeof d.id !== "string") throw new Error("timeline: clip missing id");
  return {
    id: d.id,
    start: readNumber(d.start, 0),
    end: readNumber(d.end, 0),
    label: readString(d.label, ""),
    color: readStringOrNull(d.color),
  };
}

function readTrackFromJSON(data: unknown): Track {
  if (data === null || typeof data !== "object") throw new Error("timeline: track must be an object");
  const d = data as Record<string, unknown>;
  if (typeof d.id !== "string") throw new Error("timeline: track missing id");
  if (d.type !== "keyframe" && d.type !== "clip") {
    throw new Error(`timeline: unknown track type: ${String(d.type)}`);
  }
  const rawKeyframes: unknown[] = Array.isArray(d.keyframes) ? d.keyframes : [];
  const rawClips: unknown[] = Array.isArray(d.clips) ? d.clips : [];
  return {
    id: d.id,
    name: readString(d.name, ""),
    type: d.type,
    owner: readStringOrNull(d.owner),
    keyframes: rawKeyframes.map((k) => readKeyframeFromJSON(k)),
    clips: rawClips.map((c) => readClipFromJSON(c)),
    visible: readBoolean(d.visible, true),
    locked: readBoolean(d.locked, false),
    color: readStringOrNull(d.color),
  };
}

function readStateFromJSON(data: unknown): TimelineState {
  if (data === null || typeof data !== "object") throw new Error("timeline: expected a JSON object");
  const d = data as Record<string, unknown>;
  const rawTracks: unknown[] = Array.isArray(d.tracks) ? d.tracks : [];
  return {
    tracks: rawTracks.map((t) => readTrackFromJSON(t)),
    duration: readNumber(d.duration, DEFAULT_DURATION),
    playhead: readNumber(d.playhead, 0),
    playing: readBoolean(d.playing, false),
    loop: readBoolean(d.loop, false),
    speed: readNumber(d.speed, 1),
    snapInterval: readNumber(d.snapInterval, 0),
    pixelsPerSecond: readNumber(d.pixelsPerSecond, DEFAULT_PPS),
    nextId: readNumber(d.nextId, 0),
  };
}

// ─── Compact text tokenizer ──────────────────────────────────────────────────

interface Token {
  type: "word" | "string" | "lbrace" | "rbrace";
  value: string;
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "{") {
      tokens.push({ type: "lbrace", value: ch });
      i++;
      continue;
    }
    if (ch === "}") {
      tokens.push({ type: "rbrace", value: ch });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let str = "";
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === "\\" && i + 1 < text.length) {
          str += text[i + 1];
          i += 2;
          continue;
        }
        str += text[i];
        i++;
      }
      if (i >= text.length) throw new Error("timeline: unterminated string");
      i++; // skip closing quote
      tokens.push({ type: "string", value: str });
      continue;
    }
    // word — read until whitespace, brace, or quote
    let word = "";
    while (i < text.length && !/[\s{}"']/.test(text[i])) {
      word += text[i];
      i++;
    }
    if (word) tokens.push({ type: "word", value: word });
  }
  return tokens;
}

// ─── Compact text parser ─────────────────────────────────────────────────────

class CompactParser {
  private pos = 0;
  constructor(private tokens: Token[]) {}

  private peek(): Token | null {
    return this.tokens[this.pos] ?? null;
  }
  private next(): Token | null {
    return this.tokens[this.pos++] ?? null;
  }
  private expect(type: Token["type"]): Token {
    const t = this.next();
    if (!t || t.type !== type) throw new Error(`timeline: expected ${type}, got ${t ? t.type : "EOF"}`);
    return t;
  }
  private expectWord(value: string): void {
    const t = this.expect("word");
    if (t.value !== value) throw new Error(`timeline: expected '${value}', got '${t.value}'`);
  }
  private expectString(): string {
    return this.expect("string").value;
  }
  private expectNumber(): number {
    const t = this.expect("word");
    const n = Number(t.value);
    if (!Number.isFinite(n)) throw new Error(`timeline: invalid number: ${t.value}`);
    return n;
  }
  private expectBool(): boolean {
    const t = this.expect("word");
    if (t.value === "true") return true;
    if (t.value === "false") return false;
    throw new Error(`timeline: expected true/false, got '${t.value}'`);
  }

  parseTimeline(): TimelineState {
    this.expectWord("timeline");
    const duration = this.expectNumber();
    const playhead = this.expectNumber();
    const playing = this.expectBool();
    const loop = this.expectBool();
    const speed = this.expectNumber();
    const snapInterval = this.expectNumber();
    const pixelsPerSecond = this.expectNumber();
    const nextId = this.expectNumber();
    const tracks: Track[] = [];
    while (this.peek() !== null) {
      tracks.push(this.parseTrack());
    }
    return { tracks, duration, playhead, playing, loop, speed, snapInterval, pixelsPerSecond, nextId };
  }

  private parseTrack(): Track {
    this.expectWord("track");
    const id = this.expectString();
    const name = this.expectString();
    const typeTok = this.expect("word");
    if (typeTok.value !== "keyframe" && typeTok.value !== "clip") {
      throw new Error(`timeline: unknown track type: ${typeTok.value}`);
    }
    const type = typeTok.value as TrackType;

    let owner: string | null = null;
    let color: string | null = null;
    let visible = true;
    let locked = false;
    for (;;) {
      const t = this.peek();
      if (!t) throw new Error("timeline: unexpected end of track header");
      if (t.type === "lbrace") break;
      if (t.type === "word" && t.value === "owner") {
        this.pos++;
        owner = this.expectString();
        continue;
      }
      if (t.type === "word" && t.value === "color") {
        this.pos++;
        color = this.expectString();
        continue;
      }
      if (t.type === "word" && t.value === "hidden") {
        this.pos++;
        visible = false;
        continue;
      }
      if (t.type === "word" && t.value === "locked") {
        this.pos++;
        locked = true;
        continue;
      }
      throw new Error(`timeline: unexpected token in track header: ${t.type === "word" ? t.value : t.type}`);
    }

    this.expect("lbrace");
    const keyframes: Keyframe[] = [];
    const clips: Clip[] = [];
    for (;;) {
      const t = this.peek();
      if (!t) throw new Error("timeline: unexpected end of track body");
      if (t.type === "rbrace") break;
      if (t.type === "word" && t.value === "kf") {
        keyframes.push(this.parseKeyframe());
        continue;
      }
      if (t.type === "word" && t.value === "clip") {
        clips.push(this.parseClip());
        continue;
      }
      throw new Error(`timeline: expected 'kf' or 'clip', got ${t.type === "word" ? t.value : t.type}`);
    }
    this.expect("rbrace");

    return { id, name, type, owner, keyframes, clips, visible, locked, color };
  }

  private parseKeyframe(): Keyframe {
    this.expectWord("kf");
    const id = this.expectString();
    const time = this.expectNumber();
    const value = this.expectNumber();
    let transition: KeyframeTransition = "linear";
    let channel: string | null = null;
    // optional transition word, then an optional trailing channel word. The
    // channel never collides with statement keywords ("kf"/"clip" begin the
    // NEXT entry) — those are excluded so line boundaries stay unambiguous.
    const t = this.peek();
    if (t && t.type === "word" && KEYFRAME_TRANSITIONS.includes(t.value)) {
      transition = t.value as KeyframeTransition;
      this.pos++;
    }
    const c = this.peek();
    if (
      c && c.type === "word" &&
      c.value !== "kf" && c.value !== "clip" &&
      /^[A-Za-z][\w.-]*$/.test(c.value)
    ) {
      channel = c.value;
      this.pos++;
    }
    return { id, time, value, transition, channel };
  }

  private parseClip(): Clip {
    this.expectWord("clip");
    const id = this.expectString();
    const start = this.expectNumber();
    const end = this.expectNumber();
    const label = this.expectString();
    let color: string | null = null;
    const t = this.peek();
    if (t && t.type === "word" && t.value === "color") {
      this.pos++;
      color = this.expectString();
    }
    return { id, start, end, label, color };
  }
}

// ─── Import adoption (normalize + validate before adopting) ──────────────────

function adoptImportedState(state: TimelineState): TimelineImportResult {
  normalizeTimeline(state);
  const err = validateTimeline(state);
  if (err) return { ok: false, error: timelineErrorToString(err) };
  return { ok: true, state };
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ─── Public API ──────────────────────────────────────────────────────────────

/** Serialize a timeline state to JSON (ids and all fields preserved). */
export function timelineToJson(state: TimelineState): string {
  return JSON.stringify(state);
}

/** Parse a JSON timeline produced by `timelineToJson` (or a compatible
 *  document). Normalizes + validates before adopting; rejects on failure. */
export function timelineFromJson(text: string): TimelineImportResult {
  try {
    const data: unknown = JSON.parse(text);
    return adoptImportedState(readStateFromJSON(data));
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

function escapeString(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Serialize a timeline state to the compact text format (multi-line). */
export function timelineToCompactString(state: TimelineState): string {
  const lines: string[] = [];
  lines.push(
    `timeline ${state.duration} ${state.playhead} ${state.playing ? "true" : "false"} ` +
      `${state.loop ? "true" : "false"} ${state.speed} ${state.snapInterval} ` +
      `${state.pixelsPerSecond} ${state.nextId}`,
  );
  for (const track of state.tracks) {
    const head: string[] = ["track", escapeString(track.id), escapeString(track.name), track.type];
    if (track.owner !== null) head.push("owner", escapeString(track.owner));
    if (track.color !== null) head.push("color", escapeString(track.color));
    if (!track.visible) head.push("hidden");
    if (track.locked) head.push("locked");
    lines.push(`${head.join(" ")} {`);
    if (track.type === "keyframe") {
      for (const kf of track.keyframes) {
        const parts = [`  kf ${escapeString(kf.id)} ${kf.time} ${kf.value} ${kf.transition}`];
        if (kf.channel !== null) parts.push(kf.channel);
        lines.push(parts.join(" "));
      }
    } else {
      // a clip track is one media object's row: its clips place it in time,
      // its channeled keyframes animate its properties (both ride the body —
      // the parser accepts 'kf' and 'clip' entries in any order)
      for (const clip of track.clips) {
        const parts = [
          `  clip ${escapeString(clip.id)} ${clip.start} ${clip.end} ${escapeString(clip.label)}`,
        ];
        if (clip.color !== null) parts.push(`color ${escapeString(clip.color)}`);
        lines.push(parts.join(" "));
      }
      for (const kf of track.keyframes) {
        const parts = [`  kf ${escapeString(kf.id)} ${kf.time} ${kf.value} ${kf.transition}`];
        // clip-track keyframes are always channeled (normalization dropped
        // unchanneled ones) — the channel is guaranteed present
        if (kf.channel !== null) parts.push(kf.channel);
        lines.push(parts.join(" "));
      }
    }
    lines.push("}");
  }
  return lines.join("\n");
}

/** Parse the compact text format produced by `timelineToCompactString`.
 *  Normalizes + validates before adopting; rejects on failure. */
export function timelineFromCompactString(text: string): TimelineImportResult {
  try {
    const parser = new CompactParser(tokenize(text));
    return adoptImportedState(parser.parseTimeline());
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}
