/**
 * Application Frontend — Audio Lane (waveform template + import)
 * =================================================================
 * The app's specialized TRACK-LANE content for AUDIO objects: the reusable
 * track editor owns the clip boxes (positioning, selection, drag-to-move);
 * this template renders the clip BODY — a DAW-style mirrored waveform drawn
 * from the audio object's downsampled peak array, plus a name/volume badge,
 * dimmed when muted. Audio clips are move-only (the asset fixes the
 * duration), so `clipResizable` reports false.
 *
 * Also hosts the import boundary: `pickAudioFile()` opens the browser file
 * picker, decodes the chosen file with the Web Audio API and downsamples the
 * channel data into display peaks. Decoding failures (and headless
 * environments) fall back to a synthesized demo pattern — the OBJECT model
 * never depends on decoding succeeding.
 *
 * Architecture position: application/frontend (application-specific UI
 * coordination; consumes the reusable track-editor lane template contract).
 * Spec: docs/02-formal-architecture-specification.md §8.2; docs/01 §5.
 */

import type { Clip } from "@shared/domain-foundation";
import type { TrackLaneTemplate } from "@shared/reusable-ui/vanilla/track-editor/context";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";
import type { AudioEngine, AudioObject } from "../domain-engine/audio-engine";
import type { GraphicsDocumentEngine } from "../domain-engine/document-engine";

import "./audio-lane.css";

/** Waveform clip body height (track row 36px − 2×4px inset). */
const CLIP_BODY_HEIGHT = 28;

/** Fallback audio accent (teal, matching the seeded audio clip color). */
const AUDIO_TINT = "#66D9C2";

/** An imported audio asset ready to become a processed object. */
export interface ImportedAudio {
  name: string;
  duration: number;
  peaks: number[];
}

/** Downsample decoded audio channel data into display peaks (0–100). */
function computePeaks(buffer: AudioBuffer): number[] {
  const target = Math.max(40, Math.min(600, Math.ceil(buffer.duration * 10)));
  const channels = Math.min(2, buffer.numberOfChannels);
  const data: Float32Array[] = [];
  for (let c = 0; c < channels; c++) data.push(buffer.getChannelData(c));
  const bucket = Math.floor(data[0].length / target) || 1;
  const peaks: number[] = [];
  for (let i = 0; i < target; i++) {
    let max = 0;
    const start = i * bucket;
    const end = Math.min(start + bucket, data[0].length);
    for (let s = start; s < end; s++) {
      for (let c = 0; c < channels; c++) {
        const v = Math.abs(data[c][s] ?? 0);
        if (v > max) max = v;
      }
    }
    peaks.push(Math.round(Math.min(1, max) * 100));
  }
  return peaks;
}

/** Synthesized voice-like demo pattern (no real asset required). */
function synthDemoPeaks(count: number, seed = 1): number[] {
  let s = seed;
  const rand = (): number => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const peaks: number[] = [];
  for (let i = 0; i < count; i++) {
    // syllable-ish bursts: envelope = |sin| * noise
    const env = Math.abs(Math.sin((i / count) * Math.PI * 6));
    peaks.push(Math.round(Math.min(100, (env * 0.7 + rand() * 0.3) * 100)));
  }
  return peaks;
}

/** A synthesized fallback asset (decode failure / headless / user cancel of
 *  a broken file — keeps the object model usable everywhere). */
function synthDemoAsset(name?: string): ImportedAudio {
  return {
    name: name ? name.replace(/\.[^.]+$/, "") : "Demo Audio",
    duration: 6,
    peaks: synthDemoPeaks(60, 7),
  };
}

/** A synthesized demo asset for the INSTANT add-demo command — no file
 *  picker, no decoding: one click adds a waveform-bearing audio track (the
 *  quick way to restore a removed audio track without an audio file at
 *  hand). */
export function demoAudioAsset(name?: string): ImportedAudio {
  return synthDemoAsset(name);
}

/**
 * Open the browser file picker and decode the chosen audio file into
 * display peaks. Resolves null when the user cancels; resolves a synthetic
 * demo asset when decoding is unavailable or fails.
 */
export function pickAudioFile(): Promise<ImportedAudio | null> {
  return new Promise((resolve) => {
    if (typeof document === "undefined" || typeof window === "undefined") {
      resolve(synthDemoAsset());
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "audio/*";
    input.style.display = "none";
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) {
        resolve(null);
        return;
      }
      void (async () => {
        try {
          const buffer = await file.arrayBuffer();
          const Ctor: typeof AudioContext | undefined =
            window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!Ctor) throw new Error("Web Audio unavailable");
          const ctx = new Ctor();
          try {
            const decoded = await ctx.decodeAudioData(buffer);
            resolve({
              name: file.name.replace(/\.[^.]+$/, "") || "Audio",
              duration: decoded.duration,
              peaks: computePeaks(decoded),
            });
          } finally {
            void ctx.close();
          }
        } catch {
          resolve(synthDemoAsset(file.name));
        }
      })();
    });
    input.addEventListener("cancel", () => {
      input.remove();
      resolve(null);
    });
    document.body.appendChild(input);
    input.click();
  });
}

/** Draw the mirrored waveform into a canvas sized for the clip. */
function drawWaveform(
  canvas: HTMLCanvasElement,
  peaks: readonly number[],
  width: number,
  height: number,
  color: string,
): void {
  const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
  const bw = Math.max(1, Math.round(width * dpr));
  const bh = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== bw) canvas.width = bw;
  if (canvas.height !== bh) canvas.height = bh;
  const g = canvas.getContext("2d");
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, width, height);
  if (peaks.length === 0) return;
  const mid = height / 2;
  g.fillStyle = color;
  for (let x = 0; x < width; x++) {
    // map the pixel column onto the peaks array (linear interpolation of the
    // max over the covered span)
    const from = Math.floor((x / width) * peaks.length);
    const to = Math.max(from + 1, Math.floor(((x + 1) / width) * peaks.length));
    let v = 0;
    for (let i = from; i < to && i < peaks.length; i++) {
      if (peaks[i] > v) v = peaks[i];
    }
    const h = Math.max(1, (v / 100) * (height / 2 - 1));
    g.fillRect(x, mid - h, 1, h * 2);
  }
}

/** Volume-glyph button icon (the property's keyframe shape design). */
const ICON_ANIM_VOLUME = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="4.5"/></svg>`;
/** Pitch-glyph button icon. */
const ICON_ANIM_PITCH = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 13L2.5 5h11z"/></svg>`;

/**
 * Create the app's audio lane template bound to the audio + document
 * engines. The template reads the live audio objects (the track editor
 * re-renders on audio state changes through the composed context
 * subscription); the badge shows the EFFECTIVE volume at the playhead
 * (animated keyframes interpolate — the animation-change subscription below
 * keeps it live while scrubbing) and carries per-property animate buttons
 * that start/re-record volume & pitch keyframes on the audio's own track.
 */
export function createAudioLaneTemplate(deps: {
  audio: AudioEngine;
  doc: GraphicsDocumentEngine;
  runCommand: (id: string, data?: unknown) => boolean;
}): TrackLaneTemplate {
  const { audio, doc, runCommand } = deps;

  /** Mounted clip elements keyed by audio id — the animation-change
   *  subscription imperatively refreshes badges while scrubbing (no full
   *  re-render on playhead moves). Disconnected elements are pruned. */
  const mountedBadges = new Map<string, HTMLElement>();
  doc.onAnimationChange(() => {
    for (const [audioId, badge] of [...mountedBadges]) {
      if (!badge.isConnected) {
        mountedBadges.delete(audioId);
        continue;
      }
      updateBadgeText(badge, audioId);
    }
  });

  const updateBadgeText = (badge: HTMLElement, audioId: string): void => {
    const obj = audio.objects.find((o) => o.id === audioId);
    if (!obj) return;
    const eff = doc.audioEffectives(audioId);
    const volume = Math.round(eff?.volume ?? obj.volume);
    badge.textContent = obj.muted
      ? `${obj.name} · MUTED`
      : eff?.animated.has("volume")
        ? `${obj.name} · ◆${volume}%`
        : `${obj.name} · ${volume}%`;
  };

  const render = (trackId: string, clip: Clip, clipEl: HTMLElement, pps: number): void => {
    const obj = audio.audioOfTrack(trackId);
    if (!obj) return;
    renderAudioClipContent(obj, clip, clipEl, pps);
  };

  return {
    ownsClip: (trackId) => audio.audioOfTrack(trackId) != null,
    clipResizable: () => false, // the asset fixes the duration — move only
    renderClipContent: render,
  };

  /** Render one audio clip's body: waveform canvas + name/volume badge
   *  (with per-property animate buttons). */
  function renderAudioClipContent(
    obj: AudioObject,
    clip: Clip,
    clipEl: HTMLElement,
    pps: number,
  ): void {
    // dedicated content wrapper — never touches the component's resize handles
    let content = clipEl.querySelector<HTMLElement>(":scope > .al-content");
    if (!content) {
      content = el("div", { class: "al-content" });
      clipEl.appendChild(content);
    }

    // canvas (geometry from the component-set inline width)
    let canvas = content.querySelector<HTMLCanvasElement>("canvas.al-wave");
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.className = "al-wave";
      content.appendChild(canvas);
    }

    // badge (name + EFFECTIVE volume at the playhead / muted)
    let badge = content.querySelector<HTMLElement>(".al-badge");
    if (!badge) {
      badge = el("div", { class: "al-badge" });
      content.appendChild(badge);
    }
    mountedBadges.set(obj.id, badge);
    updateBadgeText(badge, obj.id);

    // per-property ANIMATE buttons (record volume / pitch keyframes on this
    // audio object's own track at the playhead) — the entry point for audio
    // property animation, sitting right on the clip
    let actions = content.querySelector<HTMLElement>(".al-actions");
    if (!actions) {
      actions = el("div", { class: "al-actions" });
      const mk = (property: "volume" | "pitch", icon: string, label: string): HTMLButtonElement => {
        const btn = el("button", {
          type: "button",
          class: "al-anim-btn",
          "aria-label": label,
          title: label,
        });
        btn.innerHTML = icon;
        btn.addEventListener("mousedown", (e) => e.stopPropagation());
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          runCommand("audio.animate-keyframe", { trackId: obj.trackId, property });
        });
        return btn;
      };
      actions.appendChild(mk("volume", ICON_ANIM_VOLUME, "Animate Volume (record keyframe at playhead)"));
      actions.appendChild(mk("pitch", ICON_ANIM_PITCH, "Animate Pitch (record keyframe at playhead)"));
      content.appendChild(actions);
    }

    const width = Math.max(1, (clip.end - clip.start) * pps);
    // tint: the clip's own border color (set by the component from the clip
    // color) once attached; the audio accent before that
    const border = clipEl.style.borderColor || AUDIO_TINT;
    drawWaveform(canvas, obj.peaks, width, CLIP_BODY_HEIGHT, border);

    clipEl.classList.toggle("al-muted", obj.muted);

    // re-draw once attached (computed colors + final height)
    if (!clipEl.isConnected && typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        if (!clipEl.isConnected) return;
        const tint = getComputedStyle(clipEl).borderColor || AUDIO_TINT;
        drawWaveform(canvas, obj.peaks, width, Math.max(8, clipEl.clientHeight || CLIP_BODY_HEIGHT), tint);
      });
    }
  }
}
