/**
 * Reusable UI (vanilla) — Animation Track Editor view
 * ====================================================
 *
 * Port of the reference `AnimationTrackEditor` component (vanilla TS class,
 * ui-components) as a factory-function component in the docking house style
 * (closures, not a class). Mounts a `.ate-root` timeline editor — transport
 * toolbar, track-label column, ruler canvas, keyframe/clip lanes, playhead
 * overlay — into `host` and returns a dispose function that releases every
 * subscription, rAF loop and observer.
 *
 * DOM and behavior are 1:1 with the source EXCEPT the state architecture —
 * the source owned its data; this component is CONTEXT-DRIVEN
 * (`TrackEditorViewContext`):
 *   - all reads come from `ctx.getState()` (fresh clone per render);
 *   - structural mutations go through `ctx.execute(op)` (undoable);
 *   - playhead/playing/loop/speed go through `ctx.mutatePlayhead`;
 *   - zoom (pixelsPerSecond) / snapInterval go through `ctx.mutate`.
 * Selection is VIEW-LOCAL state (the domain has none) and survives
 * re-renders. The source's `readOnly` option has no domain counterpart and
 * is not ported.
 *
 * Rendering model (docking-style channels):
 *   - `ctx.onStateChange`  → full re-render, or a targeted zoom update when
 *     ONLY pixelsPerSecond changed (reposition keyframes/clips + redraw
 *     ruler/grid instead of a rebuild);
 *   - `ctx.onPlayheadChange` → imperative updates ONLY (playhead overlay,
 *     time readout, play/loop button state, playback loop sync).
 *
 * All mouse drags (ruler scrub, keyframe drag, clip move/resize) run through
 * `trackMouseDrag` — never raw document listeners. A drag that ends for any
 * reason other than "mouseup" (lost pointer / blur / cancel) is DISCARDED
 * and the dragged element is restored from the engine state. A pure click
 * (no movement) never commits an operation — it only toggles selection.
 *
 * Architecture position: shared/reusable-ui/vanilla/track-editor (reusable
 * presentation, framework-free). Ported from the reference component
 * `src/lib/components/animation-track-editor/animation-track-editor.ts`
 * (DOM output 1:1).
 * Spec: docs/02-formal-architecture-specification.md §14.3, §18.
 */

import "../styles/track-editor.css";
import type { Clip, Keyframe, TimelineState, Track } from "@shared/domain-foundation";
import {
  channelColor,
  channelLabel,
  channelUnitLabel,
  gradientGroupStopIdOf,
  gradientStopChannels,
  groupChannels,
  type TrackChannelGroup,
  type TrackEditorViewContext,
} from "./context";
import { applyStyles, el, trackMouseDrag } from "../docking/dom";

// --------------------------------------------------------------------------
// Icons (inline SVG strings, verbatim from the reference component)
// --------------------------------------------------------------------------

const ICON_PLAY = `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4 3l9 5-9 5z"/></svg>`;
const ICON_PAUSE = `<svg viewBox="0 0 16 16" fill="currentColor"><rect x="4" y="3" width="3" height="10"/><rect x="9" y="3" width="3" height="10"/></svg>`;
const ICON_STOP = `<svg viewBox="0 0 16 16" fill="currentColor"><rect x="4" y="4" width="8" height="8"/></svg>`;
const ICON_PREV = `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M11 3L5 8l6 5z"/><rect x="3" y="3" width="1.5" height="10"/></svg>`;
const ICON_NEXT = `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M5 3l6 5-6 5z"/><rect x="11.5" y="3" width="1.5" height="10"/></svg>`;
const ICON_LOOP = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h8a2 2 0 0 1 2 2v1M3 6l2-2M3 6l2 2M13 10H5a2 2 0 0 1-2-2V7M13 10l-2-2M13 10l-2 2"/></svg>`;
const ICON_TRASH = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h10M6.5 4V2.5h3V4M5 4l.7 9h4.6L11 4"/></svg>`;
const ICON_EYE = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M1 8s3-5 7-5 7 5 7 5-3 5-7 5-7-5-7-5z"/><circle cx="8" cy="8" r="2"/></svg>`;
const ICON_LOCK = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="3" y="7" width="10" height="7" rx="1"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>`;
const ICON_CHEVRON = `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M6 3.5l5 4.5-5 4.5z"/></svg>`;
const ICON_PLUS = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 3.5v9M3.5 8h9"/></svg>`;
const ICON_TRASH_SM = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>`;

// --------------------------------------------------------------------------
// Constants & pure helpers
// --------------------------------------------------------------------------

/** Track-row height in px (source DEFAULT_ROW_HEIGHT). The left panel width
 *  (200px) is owned by the stylesheet. */
const ROW_HEIGHT = 36;

/** Per-property SUB-ROW height in px (compact lanes under a track's merged
 *  summary row — Blender dope-sheet / Godot animation-editor style). */
const SUB_ROW_HEIGHT = 24;

/** Nice ruler tick intervals in seconds (source list). */
const NICE_INTERVALS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60];

/** First "nice" tick interval >= 60px/pps (largest as fallback). */
const tickInterval = (pps: number): number => {
  const raw = 60 / pps;
  let interval = NICE_INTERVALS[0];
  for (const ni of NICE_INTERVALS) {
    if (ni >= raw) {
      interval = ni;
      break;
    }
    interval = ni;
  }
  return interval;
};

const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));

const snapTime = (t: number, snap: number): number => {
  if (!snap || snap <= 0) return t;
  return Math.round(t / snap) * snap;
};

const formatTime = (t: number): string => {
  if (t < 1) return `${(t * 1000).toFixed(0)}ms`;
  return `${t.toFixed(t < 10 ? 1 : 0)}s`;
};

/** Deterministic channel color lives in ./context (shared with the app's
 *  keyframe template). */

/** Canonical JSON of a timeline state with pixelsPerSecond stripped —
 *  deterministic deep-equality for the zoom-only fast path. */
function timelineEqualsExceptPps(a: TimelineState, b: TimelineState): boolean {
  const canon = (s: TimelineState): string =>
    JSON.stringify([
      s.duration,
      s.playhead,
      s.playing,
      s.loop,
      s.speed,
      s.snapInterval,
      s.nextId,
      s.tracks.map((t) => [
        t.id,
        t.name,
        t.type,
        t.owner,
        t.visible,
        t.locked,
        t.color,
        t.keyframes.map((k) => [k.id, k.time, k.value, k.transition, k.channel]),
        t.clips.map((c) => [c.id, c.start, c.end, c.label, c.color]),
      ]),
    ]);
  return canon(a) === canon(b);
}

// --------------------------------------------------------------------------
// Active track (view-local — the domain has no such concept)
// --------------------------------------------------------------------------

/** The toolbar track selector's choice. MODULE-LEVEL so it survives both
 *  re-renders (the whole tree rebuilds per state change) and dock remounts.
 *  Resolution is LAZY: the stored id is never auto-mutated — when it is null
 *  or no longer matches a track, the FIRST track is the active one. */
let activeTrackId: string | null = null;

/** The active track of a state: the stored id's track when it still exists,
 *  else the first track, else null (no tracks at all). */
const activeTrackOf = (state: TimelineState): Track | null => {
  if (activeTrackId != null) {
    const stored = state.tracks.find((t) => t.id === activeTrackId);
    if (stored != null) return stored;
  }
  return state.tracks.length > 0 ? state.tracks[0] : null;
};

// --------------------------------------------------------------------------
// Component
// --------------------------------------------------------------------------

/**
 * Mount the animation track editor into `host` (a docking panel body or any
 * block container). Returns a dispose function that cancels the playback
 * loop, disconnects the resize observer, unsubscribes the view context and
 * clears the host.
 */
export function mountTrackEditor(ctx: TrackEditorViewContext, host: HTMLElement): () => void {
  // ---- lifecycle ----
  let destroyed = false;

  // ---- view-local selection (the domain has none) ----
  const selectedKeyframes = new Set<string>();
  const selectedClips = new Set<string>();
  /** Tracks expanded into their per-property SUB-ROWS (view-local, like
   *  selection — collapsed = all keyframes merged on the track's main row).
   *  Reads/writes route through the context's optional persistence hooks so
   *  the state survives dock re-render remounts when the app provides them. */
  const expandedTracks = new Set<string>();

  const isTrackExpanded = (trackId: string): boolean =>
    ctx.isTrackExpanded != null ? ctx.isTrackExpanded(trackId) : expandedTracks.has(trackId);
  /** True once the current drag gesture actually moved — distinguishes a
   *  drag commit from a selection click. */
  let dragMoved = false;

  // ---- element refs (recreated on every full render) ----
  let root: HTMLDivElement | null = null;
  let rulerCanvas: HTMLCanvasElement | null = null;
  let leftScroll: HTMLDivElement | null = null;
  let rightScroll: HTMLDivElement | null = null;
  let trackArea: HTMLDivElement | null = null;
  let playheadOverlay: HTMLDivElement | null = null;
  let zoomInput: HTMLInputElement | null = null;
  let resizeObserver: ResizeObserver | null = null;
  /** Per-track label-column groups (main label + channel sub-labels) — the
   *  collapse toggle flips a class on these without a re-render. */
  const labelGroupEls = new Map<string, HTMLDivElement>();
  /** Per-track lane groups (main row + channel sub-rows). */
  const rowGroupEls = new Map<string, HTMLDivElement>();

  // ---- render-diff state (drives the zoom-only fast path) ----
  let lastRenderedState: TimelineState | null = null;
  let lastRenderedPps = 0;

  // ---- playback ----
  let playbackRAF: number | null = null;
  let lastFrameTime = 0;

  // --------------------------------------------------------------------
  // Playback (rAF loop; the clock lives in the view, the state in the engine)
  // --------------------------------------------------------------------

  const tick = (now: number): void => {
    if (destroyed) {
      playbackRAF = null;
      return;
    }
    const state = ctx.getState();
    if (!state.playing) {
      playbackRAF = null;
      return;
    }
    const dt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;
    let ended = false;
    ctx.mutatePlayhead((s) => {
      let t = s.playhead + dt * s.speed;
      if (t >= s.duration) {
        if (s.loop) t = 0;
        else {
          t = s.duration;
          s.playing = false;
          ended = true;
        }
      }
      s.playhead = t;
    });
    playbackRAF = ended ? null : requestAnimationFrame(tick);
  };

  /** Keep the rAF loop in sync with `state.playing` — play/pause can come
   *  from any channel (toolbar, keyboard, external commands, undo/redo). */
  const syncPlayback = (): void => {
    if (destroyed) return;
    const playing = ctx.getState().playing;
    if (playing && playbackRAF === null) {
      lastFrameTime = performance.now();
      playbackRAF = requestAnimationFrame(tick);
    } else if (!playing && playbackRAF !== null) {
      cancelAnimationFrame(playbackRAF);
      playbackRAF = null;
    }
  };

  // --------------------------------------------------------------------
  // Per-property sub-rows (Blender dope-sheet / Godot animation-editor model)
  // --------------------------------------------------------------------

  /** The track's distinct value channels (animated properties), in
   *  first-appearance-by-time order — keyframes are time-sorted so this is
   *  deterministic. Each channel with at least one keyframe owns one
   *  sub-row under the track's merged summary row. */
  const channelsOf = (track: Track): string[] => {
    const channels: string[] = [];
    for (const kf of track.keyframes) {
      if (kf.channel != null && !channels.includes(kf.channel)) channels.push(kf.channel);
    }
    return channels;
  };

  /** Toggle a track between the collapsed overview (all keyframes merged on
   *  its main row) and the expanded per-property sub-rows — a class flip on
   *  the label/lane groups, NO re-render (zoom fast-path positions stay). */
  const setTrackExpanded = (trackId: string, expanded: boolean): void => {
    if (expanded) expandedTracks.add(trackId);
    else expandedTracks.delete(trackId);
    ctx.setTrackExpanded?.(trackId, expanded); // app persistence (remounts)
    const labelGroup = labelGroupEls.get(trackId);
    const rowGroup = rowGroupEls.get(trackId);
    for (const g of [labelGroup, rowGroup]) g?.classList.toggle("ate-collapsed", !expanded);
    const chevron = labelGroup?.querySelector<HTMLButtonElement>(".ate-track-chevron");
    if (chevron) {
      chevron.classList.toggle("ate-open", expanded);
      chevron.setAttribute("aria-expanded", expanded ? "true" : "false");
      chevron.setAttribute("aria-label", expanded ? "Collapse property tracks" : "Expand property tracks");
    }
  };

  // --------------------------------------------------------------------
  // Selection (view-local)
  // --------------------------------------------------------------------

  /** Non-additive keyframe clicks clear ONLY keyframe selection (source
   *  behavior — clips keep their rings); additive clicks toggle. */
  const selectKeyframe = (kfId: string, additive: boolean): void => {
    if (!additive) selectedKeyframes.clear();
    if (selectedKeyframes.has(kfId)) selectedKeyframes.delete(kfId);
    else selectedKeyframes.add(kfId);
    updateSelectionDom();
  };

  const selectClip = (clipId: string, additive: boolean): void => {
    if (!additive) selectedClips.clear();
    if (selectedClips.has(clipId)) selectedClips.delete(clipId);
    else selectedClips.add(clipId);
    updateSelectionDom();
  };

  const updateSelectionDom = (): void => {
    if (!trackArea) return;
    // trackArea-wide queries cover BOTH instances of a keyframe — the merged
    // summary row and its property sub-row — so selection stays in sync
    trackArea.querySelectorAll<HTMLElement>("[data-kf-id]").forEach((kfEl) => {
      const id = kfEl.getAttribute("data-kf-id");
      kfEl.classList.toggle("ate-selected", id != null && selectedKeyframes.has(id));
    });
    trackArea.querySelectorAll<HTMLElement>("[data-clip-id]").forEach((clipEl) => {
      const id = clipEl.getAttribute("data-clip-id");
      clipEl.classList.toggle("ate-selected", id != null && selectedClips.has(id));
    });
  };

  /** Batch-remove every view-selected keyframe and clip: per track ONE
   *  RemoveKeyframes / RemoveClips operation with that track's selection.
   *  Clip tracks may carry BOTH (their clips place the object in time; their
   *  channeled keyframes animate its properties). */
  const deleteSelected = (): void => {
    const state = ctx.getState();
    for (const track of state.tracks) {
      const kfIds = track.keyframes.filter((k) => selectedKeyframes.has(k.id)).map((k) => k.id);
      if (kfIds.length > 0) ctx.execute({ type: "RemoveKeyframes", trackId: track.id, keyframeIds: kfIds });
      const clipIds = track.clips.filter((c) => selectedClips.has(c.id)).map((c) => c.id);
      if (clipIds.length > 0) ctx.execute({ type: "RemoveClips", trackId: track.id, clipIds });
    }
    selectedKeyframes.clear();
    selectedClips.clear();
    updateSelectionDom();
  };

  // --------------------------------------------------------------------
  // Toolbar actions (transport through ctx channels)
  // --------------------------------------------------------------------

  const togglePlay = (): void => {
    ctx.mutatePlayhead((s) => {
      s.playing = !s.playing;
    });
  };

  /** Stop = pause + playhead 0 (single playhead-channel mutation). */
  const stop = (): void => {
    ctx.mutatePlayhead((s) => {
      s.playing = false;
      s.playhead = 0;
    });
  };

  const toggleLoop = (): void => {
    ctx.mutatePlayhead((s) => {
      s.loop = !s.loop;
    });
  };

  /** Jump to the smallest keyframe time > playhead + 0.001, else to the end.
   *  Considers EVERY track's keyframes — clip tracks carry their object's
   *  animated properties (volume / pitch / …) too. */
  const nextKey = (): void => {
    ctx.mutatePlayhead((s) => {
      let next = s.duration;
      for (const track of s.tracks) {
        for (const kf of track.keyframes) {
          if (kf.time > s.playhead + 0.001 && kf.time < next) next = kf.time;
        }
      }
      s.playhead = clamp(next, 0, s.duration);
    });
  };

  /** Jump to the largest keyframe time < playhead - 0.001, else to 0. */
  const prevKey = (): void => {
    ctx.mutatePlayhead((s) => {
      let prev = -1;
      for (const track of s.tracks) {
        for (const kf of track.keyframes) {
          if (kf.time < s.playhead - 0.001 && kf.time > prev) prev = kf.time;
        }
      }
      s.playhead = prev >= 0 ? prev : 0;
    });
  };

  // --------------------------------------------------------------------
  // Animation management (whole animations: the toolbar's verify popup)
  // --------------------------------------------------------------------

  /** Open the remove-animation VERIFY POPUP — a small imperative modal
   *  INSIDE the editor root (translucent backdrop + centered dialog,
   *  mounted/removed directly, no view rebuild). Cancel / Escape / backdrop
   *  click close it; Remove runs the app's whole-animation removal (the
   *  engine itself refuses to remove the LAST animation — the popup's
   *  button is already disabled then, this is the belt-and-braces path). */
  const openRemoveAnimationConfirm = (animation: { id: string; name: string }): void => {
    const scope = root;
    if (scope == null) return;
    const anims = ctx.animations;
    if (anims == null) return;

    const backdrop = el("div", { class: "ate-confirm" });
    const box = el("div", {
      class: "ate-confirm-box",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": "Remove animation",
      tabindex: "-1",
    });

    const close = (): void => {
      scope.removeEventListener("keydown", onKey, true);
      backdrop.remove();
    };
    /** Capture-phase Escape — runs BEFORE the root's bubble-phase handler
     *  and stops it, so the popup owns Escape while it is open. */
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };

    box.appendChild(el("div", { class: "ate-confirm-title" }, ["Remove animation"]));
    box.appendChild(
      el("div", { class: "ate-confirm-msg" }, [
        `Remove the animation "${animation.name}"? Every track, keyframe and clip of that whole animation will be removed. This action cannot be undone.`,
      ]),
    );
    const actions = el("div", { class: "ate-confirm-actions" });
    const cancelBtn = el("button", { type: "button", class: "ate-btn" }, ["Cancel"]);
    cancelBtn.addEventListener("click", close);
    const confirmBtn = el(
      "button",
      { type: "button", class: "ate-btn ate-confirm-danger" },
      ["Remove"],
    );
    confirmBtn.addEventListener("click", () => {
      close();
      anims.remove(animation.id);
    });
    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    box.appendChild(actions);

    backdrop.addEventListener("mousedown", (e) => {
      if (e.target === backdrop) close();
    });
    scope.addEventListener("keydown", onKey, true);
    backdrop.appendChild(box);
    scope.appendChild(backdrop);
    box.focus();
  };

  // --------------------------------------------------------------------
  // Gestures (all through trackMouseDrag; non-mouseup endings are discarded)
  // --------------------------------------------------------------------

  /** Ruler scrub: set the playhead from x, continue on moves. No snapping
   *  (source behavior). */
  const onRulerMouseDown = (e: MouseEvent): void => {
    if (!rulerCanvas) return;
    e.preventDefault();
    const rect = rulerCanvas.getBoundingClientRect();
    const pps = ctx.getState().pixelsPerSecond;
    const setFromX = (clientX: number): void => {
      const t = (clientX - rect.left) / pps;
      ctx.mutatePlayhead((s) => {
        s.playhead = clamp(t, 0, s.duration);
      });
    };
    setFromX(e.clientX);
    trackMouseDrag({
      move: (ev) => setFromX(ev.clientX),
      end: () => {
        /* playhead was committed continuously — nothing to do */
      },
    });
  };

  /** Keyframe drag: live preview moves the ELEMENT only (engine untouched);
   *  the final time commits as one MoveKeyframe operation on mouseup. */
  const onKeyframeMouseDown = (e: MouseEvent, trackId: string, kfId: string, kfEl: HTMLElement): void => {
    const state = ctx.getState();
    const track = state.tracks.find((t) => t.id === trackId);
    if (!track || track.locked) return;
    const kf = track.keyframes.find((k) => k.id === kfId);
    if (!kf) return;
    e.preventDefault();
    e.stopPropagation();
    dragMoved = false;
    const pps = state.pixelsPerSecond;
    const snap = state.snapInterval;
    const duration = state.duration;
    const origTime = kf.time;
    const startX = e.clientX;
    let newTime = origTime;
    kfEl.classList.add("ate-dragging");
    /** Every DOM instance of this keyframe — the merged summary row AND its
     *  property sub-row render the same keyframe; the live preview moves
     *  them together (the commit re-render syncs everything anyway). */
    const twins = (): HTMLElement[] =>
      trackArea
        ? [...trackArea.querySelectorAll<HTMLElement>(`[data-kf-id="${kfId}"]`)]
        : [kfEl];
    trackMouseDrag({
      move: (ev) => {
        dragMoved = true;
        const dx = (ev.clientX - startX) / pps;
        newTime = clamp(snapTime(origTime + dx, snap), 0, duration);
        for (const el2 of twins()) el2.style.left = `${newTime * pps}px`;
      },
      end: (reason) => {
        kfEl.classList.remove("ate-dragging");
        if (reason !== "mouseup") {
          // lost pointer / blur / cancel — discard, restore from state
          for (const el2 of twins()) el2.style.left = `${origTime * pps}px`;
          return;
        }
        if (!dragMoved) return; // pure click — the click handler selects
        // NO-OP GUARD: a drag that stayed fully clamped (e.g. already at the
        // timeline end) changes nothing — no operation, no history entry.
        if (Math.abs(newTime - origTime) < 1e-9) return;
        const res = ctx.execute({ type: "MoveKeyframe", trackId, keyframeId: kfId, toTime: newTime });
        if (!res.ok) {
          for (const el2 of twins()) el2.style.left = `${origTime * pps}px`;
        }
      },
    });
  };

  /** Clip body drag + edge resize: live preview on the element; final
   *  start/end commits as one UpdateClip operation on mouseup. Audio clips
   *  (template-owned, non-resizable) accept the MOVE mode only. */
  const onClipMouseDown = (
    e: MouseEvent,
    trackId: string,
    clipId: string,
    mode: "move" | "resize-left" | "resize-right",
    clipEl: HTMLElement,
  ): void => {
    const state = ctx.getState();
    const track = state.tracks.find((t) => t.id === trackId);
    if (!track || track.locked) return;
    const clip = track.clips.find((c) => c.id === clipId);
    if (!clip) return;
    const template = ctx.laneTemplate;
    if (template != null && template.ownsClip(trackId, clip) && !template.clipResizable(trackId, clip)) {
      if (mode !== "move") return; // move-only content (audio duration is fixed)
    }
    e.preventDefault();
    e.stopPropagation();
    dragMoved = false;
    const pps = state.pixelsPerSecond;
    const snap = state.snapInterval;
    const duration = state.duration;
    const origStart = clip.start;
    const origEnd = clip.end;
    const startX = e.clientX;
    let newStart = origStart;
    let newEnd = origEnd;
    clipEl.classList.add("ate-dragging");
    trackMouseDrag({
      move: (ev) => {
        dragMoved = true;
        const dx = (ev.clientX - startX) / pps;
        if (mode === "move") {
          const dur = origEnd - origStart; // keep the duration constant
          newStart = clamp(snapTime(origStart + dx, snap), 0, duration - dur);
          newEnd = newStart + dur;
        } else if (mode === "resize-left") {
          newStart = clamp(snapTime(origStart + dx, snap), 0, origEnd - 0.05);
          newEnd = origEnd;
        } else {
          newEnd = clamp(snapTime(origEnd + dx, snap), origStart + 0.05, duration);
          newStart = origStart;
        }
        clipEl.style.left = `${newStart * pps}px`;
        clipEl.style.width = `${(newEnd - newStart) * pps}px`;
      },
      end: (reason) => {
        clipEl.classList.remove("ate-dragging");
        if (reason !== "mouseup") {
          // lost pointer / blur / cancel — discard, restore from state
          clipEl.style.left = `${origStart * pps}px`;
          clipEl.style.width = `${(origEnd - origStart) * pps}px`;
          return;
        }
        if (!dragMoved) return; // pure click — the click handler selects
        // NO-OP GUARD: a drag that stayed fully clamped (e.g. a clip already
        // at the end) changes nothing — no operation, no history entry.
        if (Math.abs(newStart - origStart) < 1e-9 && Math.abs(newEnd - origEnd) < 1e-9) return;
        const res = ctx.execute({ type: "UpdateClip", trackId, clipId, start: newStart, end: newEnd });
        if (!res.ok) {
          clipEl.style.left = `${origStart * pps}px`;
          clipEl.style.width = `${(origEnd - origStart) * pps}px`;
        }
      },
    });
  };

  // --------------------------------------------------------------------
  // Keyboard (on .ate-root, tabindex 0)
  // --------------------------------------------------------------------

  const onKeyDown = (e: KeyboardEvent): void => {
    let handled = true;
    switch (e.key) {
      case " ":
        e.preventDefault();
        togglePlay();
        break;
      case "ArrowLeft":
        ctx.mutatePlayhead((s) => {
          s.playhead = Math.max(0, s.playhead - (e.shiftKey ? 1 : 0.1));
        });
        break;
      case "ArrowRight":
        ctx.mutatePlayhead((s) => {
          s.playhead = Math.min(s.duration, s.playhead + (e.shiftKey ? 1 : 0.1));
        });
        break;
      case "Home":
        ctx.mutatePlayhead((s) => {
          s.playhead = 0;
        });
        break;
      case "End":
        ctx.mutatePlayhead((s) => {
          s.playhead = s.duration;
        });
        break;
      case "Delete":
      case "Backspace":
        deleteSelected();
        break;
      case "Escape":
        selectedKeyframes.clear();
        selectedClips.clear();
        updateSelectionDom();
        break;
      default:
        handled = false;
    }
    if (handled) e.preventDefault();
  };

  // --------------------------------------------------------------------
  // Imperative updates (playhead channel + zoom fast path)
  // --------------------------------------------------------------------

  /** Targeted playhead update: overlay position, time readout, play/loop
   *  button state — NO tree rebuild. Also keeps the playback loop in sync
   *  and refreshes the render snapshot (zoom fast-path correctness). */
  const updatePlayhead = (): void => {
    if (destroyed || !root) return;
    const state = ctx.getState();
    lastRenderedState = state;
    if (playheadOverlay) {
      playheadOverlay.style.left = `${state.playhead * state.pixelsPerSecond}px`;
      playheadOverlay.style.display = "block";
    }
    const info = root.querySelector<HTMLElement>("[data-time-info]");
    if (info) info.textContent = `${state.playhead.toFixed(2)}s / ${state.duration.toFixed(1)}s`;
    const playBtn = root.querySelector<HTMLElement>("[data-play-btn]");
    if (playBtn) {
      playBtn.innerHTML = state.playing ? ICON_PAUSE : ICON_PLAY;
      playBtn.classList.toggle("ate-active", state.playing);
    }
    const loopBtn = root.querySelector<HTMLElement>("[data-loop-btn]");
    if (loopBtn) loopBtn.classList.toggle("ate-active", state.loop);
    syncPlayback();
  };

  /** Resolve a CSS variable on the current root to a literal color for
   *  canvas use (canvas cannot consume var()); falls back to the source's
   *  hardcoded literal. */
  const cssColor = (name: string, fallback: string): string => {
    if (!root) return fallback;
    const v = getComputedStyle(root).getPropertyValue(name).trim();
    return v.length > 0 ? v : fallback;
  };

  // --------------------------------------------------------------------
  // Ruler + grid (devicePixelRatio-aware canvas)
  // --------------------------------------------------------------------

  const drawRuler = (): void => {
    if (!rulerCanvas || !root) return;
    const canvas = rulerCanvas;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    // skip redundant bitmap resizes — assigning canvas.width always clears
    // the bitmap, so an unchanged size must not re-clear it (the ruler is
    // redrawn synchronously here, but the skip still avoids needless work)
    const bw = Math.round(rect.width * dpr);
    const bh = Math.round(rect.height * dpr);
    const bitmapResized = canvas.width !== bw || canvas.height !== bh;
    if (bitmapResized) {
      canvas.width = bw;
      canvas.height = bh;
    }
    const g = canvas.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;
    const state = ctx.getState();
    const pps = state.pixelsPerSecond;
    const duration = state.duration;

    // Background
    g.fillStyle = cssColor("--ate-surface-2", "#28282E");
    g.fillRect(0, 0, w, h);

    const interval = tickInterval(pps);

    // Ticks + labels
    g.strokeStyle = cssColor("--ate-border", "#555560");
    g.fillStyle = cssColor("--ate-muted", "#888894");
    g.font = "9px ui-monospace, monospace";
    g.textAlign = "center";
    g.textBaseline = "middle";

    for (let t = 0; t <= duration; t += interval) {
      const x = t * pps;
      if (x > w + 10) break;
      // Major tick
      g.beginPath();
      g.moveTo(x, h - 8);
      g.lineTo(x, h);
      g.lineWidth = 1;
      g.stroke();
      // Label
      g.fillText(formatTime(t), x, h / 2);
      // Minor ticks (4 subdivisions)
      const minorStep = interval / 5;
      for (let i = 1; i < 5; i++) {
        const mx = (t + minorStep * i) * pps;
        if (mx > w) break;
        g.beginPath();
        g.moveTo(mx, h - 4);
        g.lineTo(mx, h);
        g.lineWidth = 0.5;
        g.stroke();
      }
    }
  };

  const drawGridLines = (): void => {
    if (!trackArea) return;
    trackArea.querySelectorAll(".ate-grid-line").forEach((line) => line.remove());
    const state = ctx.getState();
    const interval = tickInterval(state.pixelsPerSecond);
    const w = trackArea.clientWidth;
    for (let t = 0; t <= state.duration; t += interval) {
      const x = t * state.pixelsPerSecond;
      if (x > w + 10) break;
      const line = el("div", { class: "ate-grid-line" });
      line.style.left = `${x}px`;
      trackArea.appendChild(line);
    }
  };

  /** Zoom-only change: reposition every keyframe/clip element + redraw
   *  ruler, grid and playhead instead of rebuilding the tree (the source's
   *  `setZoom` fast path). TrackArea-wide queries cover the merged summary
   *  rows AND the per-property sub-rows. Template-owned clip content
   *  re-renders at the new density (e.g. the waveform redraws). */
  const applyZoomTargeted = (state: TimelineState): void => {
    lastRenderedState = state;
    lastRenderedPps = state.pixelsPerSecond;
    const pps = state.pixelsPerSecond;
    const template = ctx.laneTemplate;
    if (trackArea) {
      const kfTime = new Map<string, number>();
      const clipSpan = new Map<string, { start: number; end: number; clip: Clip; trackId: string }>();
      for (const track of state.tracks) {
        for (const kf of track.keyframes) kfTime.set(kf.id, kf.time);
        for (const clip of track.clips) clipSpan.set(clip.id, { start: clip.start, end: clip.end, clip, trackId: track.id });
      }
      trackArea.querySelectorAll<HTMLElement>("[data-kf-id]").forEach((kfEl) => {
        const id = kfEl.getAttribute("data-kf-id");
        const t = id != null ? kfTime.get(id) : undefined;
        if (t != null) kfEl.style.left = `${t * pps}px`;
      });
      trackArea.querySelectorAll<HTMLElement>("[data-clip-id]").forEach((clipEl) => {
        const id = clipEl.getAttribute("data-clip-id");
        const span = id != null ? clipSpan.get(id) : undefined;
        if (!span) return;
        clipEl.style.left = `${span.start * pps}px`;
        clipEl.style.width = `${(span.end - span.start) * pps}px`;
        if (template != null && template.ownsClip(span.trackId, span.clip)) {
          template.renderClipContent(span.trackId, span.clip, clipEl, pps);
        }
      });
    }
    drawRuler();
    drawGridLines();
    updatePlayhead();
    if (zoomInput) zoomInput.value = String(pps);
  };

  // --------------------------------------------------------------------
  // Rendering
  // --------------------------------------------------------------------

  const toolBtn = (icon: string, label: string, onClick: () => void): HTMLButtonElement => {
    const btn = el("button", { type: "button", class: "ate-btn", "aria-label": label, title: label });
    btn.innerHTML = icon;
    btn.addEventListener("click", onClick);
    return btn;
  };
  const sep = (): HTMLElement => el("div", { class: "ate-sep" });
  const spacer = (): HTMLElement => el("div", { class: "ate-spacer" });

  const renderToolbar = (state: TimelineState): HTMLElement => {
    const tb = el("div", { class: "ate-toolbar" });

    // Transport
    tb.appendChild(toolBtn(ICON_STOP, "Stop", stop));
    tb.appendChild(toolBtn(ICON_PREV, "Prev key", prevKey));
    const playBtn = toolBtn(state.playing ? ICON_PAUSE : ICON_PLAY, "Play/Pause", togglePlay);
    playBtn.classList.add("ate-play");
    if (state.playing) playBtn.classList.add("ate-active");
    playBtn.setAttribute("data-play-btn", "true");
    tb.appendChild(playBtn);
    tb.appendChild(toolBtn(ICON_NEXT, "Next key", nextKey));
    tb.appendChild(sep());

    // Loop
    const loopBtn = toolBtn(ICON_LOOP, "Loop", toggleLoop);
    if (state.loop) loopBtn.classList.add("ate-active");
    loopBtn.setAttribute("data-loop-btn", "true");
    tb.appendChild(loopBtn);

    // Speed
    tb.appendChild(el("span", { class: "ate-label" }, ["Speed:"]));
    const speedInput = el("input", { type: "number", class: "ate-input", step: "0.1", min: "0.1", max: "10" });
    speedInput.value = String(state.speed);
    applyStyles(speedInput, { width: "40px" });
    speedInput.addEventListener("change", () => {
      const v = clamp(Number(speedInput.value) || 1, 0.1, 10);
      ctx.mutatePlayhead((s) => {
        s.speed = v;
      });
      speedInput.value = String(v);
    });
    tb.appendChild(speedInput);
    tb.appendChild(sep());

    // Duration (undoable operation)
    tb.appendChild(el("span", { class: "ate-label" }, ["End:"]));
    const durInput = el("input", { type: "number", class: "ate-input", step: "0.5", min: "1" });
    durInput.value = String(state.duration);
    applyStyles(durInput, { width: "50px" });
    durInput.addEventListener("change", () => {
      const v = Math.max(1, Number(durInput.value) || 10); // 10 = source DEFAULT_DURATION
      durInput.value = String(v);
      ctx.execute({ type: "SetDuration", duration: v });
    });
    tb.appendChild(durInput);
    tb.appendChild(sep());

    // Zoom (transient mutation → targeted update, no rebuild)
    tb.appendChild(el("span", { class: "ate-label" }, ["Zoom:"]));
    const slider = el("input", { type: "range", min: "20", max: "400", step: "10" });
    slider.value = String(state.pixelsPerSecond);
    applyStyles(slider, { width: "80px", height: "20px", accentColor: "var(--ate-accent)" });
    slider.addEventListener("input", () => {
      ctx.mutate((s) => {
        s.pixelsPerSecond = Math.max(10, Number(slider.value));
      });
    });
    zoomInput = slider;
    tb.appendChild(slider);
    tb.appendChild(spacer());

    // ANIMATION-management cluster (WHOLE animations, not per-track): the
    // selection menu (one entry per animation — the board / 3D viewport /
    // props docks watch the ACTIVE one; switching changes every evaluated
    // value) + a create button + a remove button guarded by a verify popup.
    // Rendered only while the app provides the animations surface.
    if (ctx.animations != null) {
      const anims = ctx.animations;
      const list = anims.list();
      const activeAnimId = anims.activeId();
      const animSelect = el("select", {
        class: "ate-input ate-anim-select",
        "aria-label": "Active animation",
        title: "Active animation — the board, 3D viewport and property docks follow it",
      });
      for (const animation of list) {
        animSelect.appendChild(
          el("option", { value: animation.id, title: animation.name }, [animation.name]),
        );
      }
      if (list.some((a) => a.id === activeAnimId)) animSelect.value = activeAnimId;
      animSelect.addEventListener("change", () => {
        anims.select(animSelect.value);
      });
      tb.appendChild(animSelect);
      tb.appendChild(
        toolBtn(ICON_PLUS, "Create new animation", () => {
          anims.create();
        }),
      );
      const removeAnimBtn = toolBtn(ICON_TRASH_SM, "Remove current animation", () => {
        const currentId = anims.activeId();
        const current = anims.list().find((a) => a.id === currentId);
        if (current != null) openRemoveAnimationConfirm(current);
      });
      // the LAST animation can never be removed (a document always keeps
      // one) — the button disables rather than popping a refusal
      if (list.length <= 1) removeAnimBtn.disabled = true;
      tb.appendChild(removeAnimBtn);
    }

    // Time info
    const info = el("span", { class: "ate-label", "data-time-info": "true" });
    applyStyles(info, { fontFamily: "var(--font-mono, ui-monospace, monospace)" });
    info.textContent = `${state.playhead.toFixed(2)}s / ${state.duration.toFixed(1)}s`;
    tb.appendChild(info);

    return tb;
  };

  const renderTrackLabel = (track: Track, activeId: string | null): HTMLElement => {
    const label = el("div", { class: "ate-track-label", "data-track-id": track.id });
    label.style.height = `${ROW_HEIGHT}px`;
    if (!track.visible) label.classList.add("ate-hidden");
    if (track.id === activeId) label.classList.add("ate-track-active");

    // Clicking a track's label row makes it the ACTIVE track (the highlight
    // + the keyboard context follow; a class flip on the rows — no rebuild)
    label.addEventListener("click", (e) => {
      if (e.target instanceof HTMLElement && e.target.closest("button")) return;
      activeTrackId = track.id;
      leftScroll
        ?.querySelectorAll<HTMLElement>(".ate-track-label")
        .forEach((row) => row.classList.toggle("ate-track-active", row === label));
    });

    // Expander chevron — only tracks with at least one animated property
    // (channeled keyframes) expand into sub-rows; a fixed-width spacer keeps
    // label columns aligned when absent
    const channels = channelsOf(track);
    if (channels.length > 0) {
      const expanded = isTrackExpanded(track.id);
      const chevron = el("button", {
        type: "button",
        class: "ate-track-btn ate-track-chevron",
        "aria-label": expanded ? "Collapse property tracks" : "Expand property tracks",
        "aria-expanded": expanded ? "true" : "false",
      });
      chevron.innerHTML = ICON_CHEVRON;
      if (expanded) chevron.classList.add("ate-open");
      chevron.addEventListener("click", (e) => {
        e.stopPropagation();
        setTrackExpanded(track.id, !isTrackExpanded(track.id));
      });
      label.appendChild(chevron);
    } else {
      label.appendChild(el("span", { class: "ate-track-chevron-space" }));
    }

    if (track.owner) {
      label.appendChild(el("span", { class: "ate-track-owner" }, [track.owner]));
    }

    const name = el("span", { class: "ate-track-name" }, [track.name]);
    if (track.color) name.style.color = track.color;
    label.appendChild(name);

    // Visibility toggle
    const visBtn = el("button", { type: "button", class: "ate-track-btn", "aria-label": "Toggle visibility" });
    visBtn.innerHTML = ICON_EYE;
    if (track.visible) visBtn.classList.add("ate-on");
    visBtn.addEventListener("click", () => {
      ctx.execute({ type: "SetTrackMeta", trackId: track.id, patch: { visible: !track.visible } });
    });
    label.appendChild(visBtn);

    // Lock toggle
    const lockBtn = el("button", { type: "button", class: "ate-track-btn", "aria-label": "Toggle lock" });
    lockBtn.innerHTML = ICON_LOCK;
    if (track.locked) lockBtn.classList.add("ate-lock-on");
    lockBtn.addEventListener("click", () => {
      ctx.execute({ type: "SetTrackMeta", trackId: track.id, patch: { locked: !track.locked } });
    });
    label.appendChild(lockBtn);

    // Remove
    const rmBtn = el("button", { type: "button", class: "ate-track-btn", "aria-label": "Remove track" });
    rmBtn.innerHTML = ICON_TRASH;
    rmBtn.addEventListener("click", () => {
      ctx.execute({ type: "RemoveTrack", trackId: track.id });
    });
    label.appendChild(rmBtn);

    return label;
  };

  const renderKeyframe = (track: Track, kf: Keyframe, pps: number): HTMLElement => {
    const kfEl = el("div", { class: "ate-keyframe", "data-kf-id": kf.id, "data-track-id": track.id });
    if (selectedKeyframes.has(kf.id)) kfEl.classList.add("ate-selected");
    if (track.locked) kfEl.classList.add("ate-locked");
    if (kf.channel != null) {
      // channeled keyframe (one track per object; keyframes per property):
      // the channel tints the marker + rides the tooltip. The color rides
      // BOTH a CSS variable (the default diamond) and `color`, so template
      // glyphs drawn with currentColor inherit the property tint.
      kfEl.classList.add("ate-kf-chan");
      kfEl.style.setProperty("--ate-kf-chan-color", channelColor(kf.channel));
      kfEl.style.color = channelColor(kf.channel);
      kfEl.dataset.channel = kf.channel;
      kfEl.title = `${kf.channel} @ ${kf.time.toFixed(2)}s = ${
        Number.isInteger(kf.value) ? kf.value : kf.value.toFixed(2)
      }`;
    } else {
      kfEl.title = `keyframe @ ${kf.time.toFixed(2)}s = ${
        Number.isInteger(kf.value) ? kf.value : kf.value.toFixed(2)
      }`;
    }
    kfEl.style.left = `${kf.time * pps}px`;
    // the app's SHAPE-DESIGN template replaces the default diamond glyph
    // (per-property shapes: triangle, square, …) — the component keeps
    // positioning, tint, tooltip, selection and drag
    const kfTemplate = ctx.keyframeTemplate;
    if (kfTemplate != null) {
      kfEl.classList.add("ate-kf-templated");
      kfTemplate.renderKeyframe(track.id, kf, kfEl);
    }
    if (!track.locked) {
      kfEl.addEventListener("mousedown", (e) => onKeyframeMouseDown(e, track.id, kf.id, kfEl));
      kfEl.addEventListener("click", (e) => {
        e.stopPropagation();
        if (dragMoved) return; // it was a drag, not a click
        selectKeyframe(kf.id, e.shiftKey);
      });
    }
    return kfEl;
  };

  const renderClip = (track: Track, clip: Clip, pps: number): HTMLElement => {
    const clipEl = el("div", { class: "ate-clip", "data-clip-id": clip.id, "data-track-id": track.id });
    if (selectedClips.has(clip.id)) clipEl.classList.add("ate-selected");
    if (track.locked) clipEl.classList.add("ate-locked");
    clipEl.style.left = `${clip.start * pps}px`;
    clipEl.style.width = `${(clip.end - clip.start) * pps}px`;
    if (clip.color) {
      clipEl.style.background = `color-mix(in srgb, ${clip.color} 30%, var(--ate-surface-3))`;
      clipEl.style.borderColor = clip.color;
    }
    const template = ctx.laneTemplate;
    const owned = template != null && template.ownsClip(track.id, clip);
    if (owned) {
      // app-owned content (e.g. the audio waveform) replaces the label body
      clipEl.classList.add("ate-clip-templated");
      template.renderClipContent(track.id, clip, clipEl, pps);
    } else if (clip.label) {
      clipEl.textContent = clip.label;
    }
    if (!track.locked) {
      clipEl.addEventListener("mousedown", (e) => onClipMouseDown(e, track.id, clip.id, "move", clipEl));
      clipEl.addEventListener("click", (e) => {
        e.stopPropagation();
        if (dragMoved) return; // it was a drag, not a click
        selectClip(clip.id, e.shiftKey);
      });

      // Resize handles — hidden for move-only (template-owned) clips
      const resizable = !owned || template.clipResizable(track.id, clip);
      if (resizable) {
        const leftHandle = el("div", { class: "ate-clip-resize ate-clip-resize-left" });
        leftHandle.addEventListener("mousedown", (e) => {
          e.stopPropagation();
          onClipMouseDown(e, track.id, clip.id, "resize-left", clipEl);
        });
        clipEl.appendChild(leftHandle);

        const rightHandle = el("div", { class: "ate-clip-resize ate-clip-resize-right" });
        rightHandle.addEventListener("mousedown", (e) => {
          e.stopPropagation();
          onClipMouseDown(e, track.id, clip.id, "resize-right", clipEl);
        });
        clipEl.appendChild(rightHandle);
      }
    }
    return clipEl;
  };

  /** A track's MAIN timeline row — the merged SUMMARY lane: every keyframe
   *  of every animated property on one row (collapsed = all keyframes at the
   *  same row; expanded it stays as the overview, Blender dope-sheet
   *  style). Clip tracks render their clips AND their keyframes — the track
   *  is ONE media object's row: the clip places it in time, the channeled
   *  keyframes animate its properties. Keyframes append AFTER clips so the
   *  markers paint above clip bodies. */
  const renderTrackRow = (track: Track, pps: number): HTMLElement => {
    const row = el("div", { class: "ate-track-row", "data-track-id": track.id });
    row.style.height = `${ROW_HEIGHT}px`;
    if (!track.visible) row.classList.add("ate-hidden");
    for (const clip of track.clips) row.appendChild(renderClip(track, clip, pps));
    for (const kf of track.keyframes) row.appendChild(renderKeyframe(track, kf, pps));
    return row;
  };

  /** One PROPERTY's sub-row label (left column): the app template renders
   *  the content (display name, actions) — default: channel-colored dot +
   *  the unit label. Inside a prop GROUP the label carries the group's key
   *  in `dataset.group` (templates may adapt — unit labels like "X" assume
   *  the group header above). */
  const renderChannelLabel = (
    track: Track,
    channel: string,
    group?: TrackChannelGroup,
    depth = 0,
  ): HTMLElement => {
    const label = el("div", {
      class: "ate-chan-label",
      "data-track-id": track.id,
      "data-channel": channel,
    });
    label.style.height = `${SUB_ROW_HEIGHT}px`;
    if (depth > 0) label.style.paddingLeft = `${36 + (depth - 1) * 12}px`;
    label.style.setProperty("--ate-kf-chan-color", channelColor(channel));
    if (group != null) {
      label.dataset.group = group.key;
      label.dataset.groupLabel = group.label;
    }
    const template = ctx.keyframeTemplate;
    if (template?.renderChannelLabel != null) {
      template.renderChannelLabel(track.id, channel, label);
    } else {
      label.appendChild(el("span", { class: "ate-chan-dot" }));
      label.appendChild(
        el("span", { class: "ate-chan-name" }, [
          group != null ? channelUnitLabel(channel) : channelLabel(channel),
        ]),
      );
    }
    return label;
  };

  /** One PROPERTY's sub-row lane (right column): only that channel's
   *  keyframes, each with its shape design — the dedicated editing lane the
   *  summary row expands into. */
  const renderChannelRow = (track: Track, channel: string, pps: number): HTMLElement => {
    const row = el("div", {
      class: "ate-chan-row",
      "data-track-id": track.id,
      "data-channel": channel,
    });
    row.style.height = `${SUB_ROW_HEIGHT}px`;
    if (!track.visible) row.classList.add("ate-hidden");
    row.style.setProperty("--ate-kf-chan-color", channelColor(channel));
    for (const kf of track.keyframes) {
      if (kf.channel === channel) row.appendChild(renderKeyframe(track, kf, pps));
    }
    return row;
  };

  // --------------------------------------------------------------------
  // PROP GROUPS (the object-properties dock's model, applied here: a value
  // formed by child UNIT values is a prop GROUP — Position {X,Y,Z}, Fill
  // {Hue,Lightness,Contrast,Alpha}, … — and the system deals mainly with
  // the units. A track's sub-rows render one header + merged summary lane
  // per group, its unit rows beneath; single-unit groups collapse to the
  // unit row itself. Group expansion is view-local like track expansion.)
  // --------------------------------------------------------------------

  /** Groups currently COLLAPSED (empty = all expanded — the default: units
   *  are the primary editing surface), keyed "trackId::groupKey". */
  const collapsedGroups = new Set<string>();

  const isGroupExpanded = (trackId: string, groupKey: string): boolean =>
    !collapsedGroups.has(`${trackId}::${groupKey}`);

  /** Toggle one group's unit rows — a class flip on the label + lane
   *  sub-containers, NO re-render (zoom fast-path positions stay). */
  const setGroupExpanded = (trackId: string, groupKey: string, expanded: boolean): void => {
    const key = `${trackId}::${groupKey}`;
    if (expanded) collapsedGroups.delete(key);
    else collapsedGroups.add(key);
    const scope = root;
    if (!scope) return;
    scope
      .querySelectorAll<HTMLElement>(`[data-group-container="${trackId}::${groupKey}"]`)
      .forEach((container) => {
        container.classList.toggle("ate-group-collapsed", !expanded);
      });
    scope
      .querySelectorAll<HTMLButtonElement>(
        `.ate-group-label[data-track-id="${trackId}"][data-group="${groupKey}"] .ate-group-chevron`,
      )
      .forEach((chevron) => {
        chevron.classList.toggle("ate-open", expanded);
        chevron.setAttribute("aria-expanded", expanded ? "true" : "false");
        chevron.setAttribute(
          "aria-label",
          expanded ? `Collapse ${groupKey} channels` : `Expand ${groupKey} channels`,
        );
      });
  };

  /** One GROUP header row (left column): chevron + group name + unit count;
   *  the app template may render its own content (record-all button, …).
   *  `depth` is the group's NESTING level (0 = directly under the track) —
   *  deeper headers indent one step per level (the Fill tree). */
  const renderGroupLabel = (
    track: Track,
    group: TrackChannelGroup,
    depth = 0,
  ): HTMLElement => {
    const label = el("div", {
      class: "ate-chan-label ate-group-label",
      "data-track-id": track.id,
      "data-group": group.key,
    });
    label.style.height = `${SUB_ROW_HEIGHT}px`;
    if (depth > 0) label.style.paddingLeft = `${24 + depth * 12}px`;
    const expanded = isGroupExpanded(track.id, group.key);
    const chevron = el("button", {
      type: "button",
      class: "ate-track-btn ate-track-chevron ate-group-chevron",
      "aria-label": expanded ? `Collapse ${group.label} channels` : `Expand ${group.label} channels`,
      "aria-expanded": expanded ? "true" : "false",
    });
    chevron.innerHTML = ICON_CHEVRON;
    if (expanded) chevron.classList.add("ate-open");
    chevron.addEventListener("click", (e) => {
      e.stopPropagation();
      setGroupExpanded(track.id, group.key, !isGroupExpanded(track.id, group.key));
    });
    label.appendChild(chevron);
    const template = ctx.keyframeTemplate;
    if (template?.renderGroupLabel != null) {
      template.renderGroupLabel(track.id, group, label);
    } else {
      label.appendChild(el("span", { class: "ate-group-name" }, [group.label]));
      label.appendChild(
        el("span", { class: "ate-group-count" }, [String(group.channels.length)]),
      );
    }
    return label;
  };

  /** One GROUP's merged summary lane (right column): every keyframe of the
   *  group's channels on one row (each keyframe tinted by its own channel) —
   *  the composed GROUP value's overview, Blender dope-sheet style. */
  const renderGroupRow = (track: Track, group: TrackChannelGroup, pps: number): HTMLElement => {
    const row = el("div", {
      class: "ate-chan-row ate-group-row",
      "data-track-id": track.id,
      "data-group": group.key,
    });
    row.style.height = `${SUB_ROW_HEIGHT}px`;
    if (!track.visible) row.classList.add("ate-hidden");
    const members = new Set(group.channels);
    for (const kf of track.keyframes) {
      if (kf.channel != null && members.has(kf.channel)) row.appendChild(renderKeyframe(track, kf, pps));
    }
    return row;
  };

  /** One track's LABEL-COLUMN group: the main label + per prop GROUP: a
   *  header row + the group's unit sub-labels (single-unit groups render
   *  their one unit row directly — no redundant header, EXCEPT gradient
   *  stop groups whose header carries the STOP identity). GRADIENT groups
   *  enumerate the stop's FULL unit membership (all 5 channels, keyframed
   *  or not — the per-unit record buttons can START an animation, mirroring
   *  the props dock's Gradient section). Hidden while the track is collapsed
   *  via a class flip — no re-render, so the collapse toggle stays instant. */
  const renderLabelGroup = (track: Track, activeId: string | null): HTMLElement => {
    const group = el("div", { class: "ate-label-group", "data-track-id": track.id });
    group.appendChild(renderTrackLabel(track, activeId));
    const groups = groupChannels(channelsOf(track), {
      resolveGradientStopIndex: ctx.resolveGradientStopIndex,
      fillMode: ctx.fillModeOfTrack?.(track.id) ?? null,
    });
    if (groups.length > 0) {
      if (!isTrackExpanded(track.id)) group.classList.add("ate-collapsed");
      for (const propGroup of groups) {
        appendLabelGroupTree(track, propGroup, group, 0);
      }
    }
    labelGroupEls.set(track.id, group);
    return group;
  };

  /** Append ONE group tree to a label container: a group with SUBGROUPS
   *  renders its header + the nested trees (the FILL group's mode-based
   *  hierarchy — Fill > Color / Gradient Points > Point N > Color +
   *  Position (Local)); a leaf group renders its header + unit rows (the
   *  FULL membership for gradient stop groups; single-unit groups collapse
   *  to the unit row itself). */
  const appendLabelGroupTree = (
    track: Track,
    propGroup: TrackChannelGroup,
    parent: HTMLElement,
    depth: number,
  ): void => {
    const stopId = gradientGroupStopIdOf(propGroup.key);
    const channels = stopId != null ? gradientStopChannels(stopId) : propGroup.channels;
    const hasSubgroups = propGroup.subgroups != null && propGroup.subgroups.length > 0;
    if (!hasSubgroups && channels.length === 1 && stopId == null) {
      // the group IS the unit (Rotation, Opacity, Scale, …)
      parent.appendChild(renderChannelLabel(track, channels[0], propGroup, depth));
      return;
    }
    parent.appendChild(renderGroupLabel(track, { ...propGroup, channels }, depth));
    const sub = el("div", {
      class: "ate-chan-sub",
      "data-group-container": `${track.id}::${propGroup.key}`,
    });
    if (!isGroupExpanded(track.id, propGroup.key)) sub.classList.add("ate-group-collapsed");
    if (hasSubgroups) {
      for (const sg of propGroup.subgroups!) appendLabelGroupTree(track, sg, sub, depth + 1);
    } else {
      for (const channel of channels) {
        sub.appendChild(renderChannelLabel(track, channel, propGroup, depth + 1));
      }
    }
    parent.appendChild(sub);
  };

  /** One track's LANE group: the merged summary row + per prop GROUP: a
   *  merged group lane + the group's unit sub-rows (gradient groups carry
   *  the stop's FULL 5-unit membership — unkeyframed units render empty
   *  lanes that stay aligned with their label rows). */
  const renderRowGroup = (track: Track, pps: number): HTMLElement => {
    const group = el("div", { class: "ate-row-group", "data-track-id": track.id });
    group.appendChild(renderTrackRow(track, pps));
    const groups = groupChannels(channelsOf(track), {
      resolveGradientStopIndex: ctx.resolveGradientStopIndex,
      fillMode: ctx.fillModeOfTrack?.(track.id) ?? null,
    });
    if (groups.length > 0) {
      if (!isTrackExpanded(track.id)) group.classList.add("ate-collapsed");
      for (const propGroup of groups) {
        appendRowGroupTree(track, propGroup, group, pps);
      }
    }
    rowGroupEls.set(track.id, group);
    return group;
  };

  /** The lane-column twin of {@link appendLabelGroupTree}: merged summary
   *  lanes per group (nested included) + the leaf groups' unit lanes. */
  const appendRowGroupTree = (
    track: Track,
    propGroup: TrackChannelGroup,
    parent: HTMLElement,
    pps: number,
  ): void => {
    const stopId = gradientGroupStopIdOf(propGroup.key);
    const channels = stopId != null ? gradientStopChannels(stopId) : propGroup.channels;
    const hasSubgroups = propGroup.subgroups != null && propGroup.subgroups.length > 0;
    if (!hasSubgroups && channels.length === 1 && stopId == null) {
      parent.appendChild(renderChannelRow(track, channels[0], pps));
      return;
    }
    parent.appendChild(renderGroupRow(track, { ...propGroup, channels }, pps));
    const sub = el("div", {
      class: "ate-chan-sub",
      "data-group-container": `${track.id}::${propGroup.key}`,
    });
    if (!isGroupExpanded(track.id, propGroup.key)) sub.classList.add("ate-group-collapsed");
    if (hasSubgroups) {
      for (const sg of propGroup.subgroups!) appendRowGroupTree(track, sg, sub, pps);
    } else {
      for (const channel of channels) sub.appendChild(renderChannelRow(track, channel, pps));
    }
    parent.appendChild(sub);
  };

  /** Full re-render: rebuild the whole root DOM inside the host. */
  const render = (state: TimelineState): void => {
    if (destroyed) return;
    labelGroupEls.clear();
    rowGroupEls.clear();

    const newRoot = el("div", { class: "ate-root", tabindex: "0" });
    newRoot.appendChild(renderToolbar(state));

    const body = el("div", { class: "ate-body" });

    // Left panel (track labels + per-property sub-labels)
    const left = el("div", { class: "ate-left" });
    left.appendChild(el("div", { class: "ate-left-header" }, ["Tracks"]));
    const newLeftScroll = el("div", { class: "ate-left-scroll" });
    // the active track resolved for THIS render (lazy — the stored id is
    // never mutated); every label row reads it for the ate-track-active class
    const activeId = activeTrackOf(state)?.id ?? null;
    for (const track of state.tracks) newLeftScroll.appendChild(renderLabelGroup(track, activeId));
    left.appendChild(newLeftScroll);
    leftScroll = newLeftScroll;

    // Right panel (ruler + lanes + playhead overlay)
    const right = el("div", { class: "ate-right" });

    const ruler = el("div", { class: "ate-ruler" });
    const canvas = el("canvas");
    ruler.appendChild(canvas);
    ruler.addEventListener("mousedown", (e) => onRulerMouseDown(e));
    rulerCanvas = canvas;
    right.appendChild(ruler);

    const newRightScroll = el("div", { class: "ate-right-scroll" });
    const newTrackArea = el("div", { class: "ate-track-area" });
    for (const track of state.tracks) newTrackArea.appendChild(renderRowGroup(track, state.pixelsPerSecond));
    newRightScroll.appendChild(newTrackArea);
    rightScroll = newRightScroll;
    trackArea = newTrackArea;
    right.appendChild(newRightScroll);

    // Playhead overlay (spans ruler + tracks)
    const overlay = el("div", { class: "ate-playhead-overlay" });
    applyStyles(overlay, { display: "none" }); // shown after layout
    right.appendChild(overlay);
    playheadOverlay = overlay;

    body.appendChild(left);
    body.appendChild(right);
    newRoot.appendChild(body);
    host.replaceChildren(newRoot);
    root = newRoot;
    lastRenderedState = state;
    lastRenderedPps = state.pixelsPerSecond;

    // Vertical scroll sync right → left
    newRightScroll.addEventListener("scroll", () => {
      if (leftScroll) leftScroll.scrollTop = newRightScroll.scrollTop;
    });

    // Redraw the ruler whenever the root resizes (re-observed per render —
    // the source kept observing its first root, which broke after re-renders)
    resizeObserver?.disconnect();
    resizeObserver = new ResizeObserver(() => drawRuler());
    resizeObserver.observe(newRoot);

    // Keyboard
    newRoot.addEventListener("keydown", (e) => onKeyDown(e));

    // Draw ruler + grid + position the playhead once layout has settled
    requestAnimationFrame(() => {
      if (destroyed) return;
      drawRuler();
      drawGridLines();
      updatePlayhead();
    });

    // start the playback loop when mounting into a playing state
    syncPlayback();
  };

  // --------------------------------------------------------------------
  // Subscriptions + mount
  // --------------------------------------------------------------------

  const unsubState = ctx.onStateChange(() => {
    if (destroyed) return;
    const state = ctx.getState();
    const prev = lastRenderedState;
    if (prev && lastRenderedPps !== state.pixelsPerSecond && timelineEqualsExceptPps(prev, state)) {
      // zoom-only change — targeted reposition, no rebuild
      applyZoomTargeted(state);
    } else {
      render(state);
    }
  });

  const unsubPlayhead = ctx.onPlayheadChange(() => {
    if (destroyed) return;
    updatePlayhead();
  });

  // WHOLE-ANIMATION changes (switch / add / remove / rename) re-render the
  // whole component — the toolbar's animation selector + every track row
  // follow the newly active timeline
  const unsubAnimations = ctx.animations?.onChange(() => {
    if (destroyed) return;
    render(ctx.getState());
  });

  render(ctx.getState());

  return () => {
    if (destroyed) return;
    destroyed = true;
    if (playbackRAF !== null) {
      cancelAnimationFrame(playbackRAF);
      playbackRAF = null;
    }
    resizeObserver?.disconnect();
    resizeObserver = null;
    unsubState();
    unsubPlayhead();
    unsubAnimations?.();
    host.replaceChildren();
    root = null;
    rulerCanvas = null;
    leftScroll = null;
    rightScroll = null;
    trackArea = null;
    playheadOverlay = null;
    zoomInput = null;
    labelGroupEls.clear();
    rowGroupEls.clear();
  };
}
