/**
 * Application Domain Engine — Animation Track Seed Timeline
 * ===========================================================
 * Builds the default timeline the application boots with. The seed is pure
 * domain data (a `TimelineState` value) — it contains no UI, DOM, or engine
 * references so it can be used by any composition (web, headless, tests).
 *
 * Base scalars come from `createTimelineState()`: duration 10, zoom 100
 * (DEFAULT_PPS), playhead 0, playing false, loop false, speed 1,
 * snapInterval 0, nextId 0. Tracks are then built with the model factories
 * (`createTrack` / `createKeyframe` / `createClip`), issuing ids in creation
 * order so they are deterministic (counter ends at 17):
 *
 *   tr1   keyframe  "position.x"  owner Player   kf2 (0,0) kf3 (2.5,40) kf4 (5,160) kf5 (7.5,90)
 *   tr6   keyframe  "opacity"     owner Player   kf7 (0,1) kf8 (4,0.4) kf9 (8,1)
 *   tr10  keyframe  "rotation"    owner Player   kf11 (1,0) kf12 (6,180)
 *   tr13  clip      "Audio"       owner Audio    cl14 0→6 "Intro" #7DB8E8, cl15 6.5→10 "Outro" #7DB8E8
 *   tr16  clip      "Video"       owner Video    cl17 1→8 "Scene 1" #8FE3A5
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine owns
 * application-specific data models).
 */

import {
  createClip,
  createKeyframe,
  createTimelineState,
  createTrack,
  type TimelineState,
  type Track,
} from "@shared/domain-foundation";

/** Append keyframes (time, value pairs) to `track`, issuing ids in order. */
function addKeyframes(state: TimelineState, track: Track, entries: ReadonlyArray<readonly [number, number]>): void {
  for (const [time, value] of entries) {
    track.keyframes.push(createKeyframe(state, time, value));
  }
}

/** Build the default seed timeline (5 tracks: 3 keyframe + 2 clip). */
export function createSeedTimeline(): TimelineState {
  const state = createTimelineState();

  // Keyframe tracks (owner "Player")
  const position = createTrack(state, "keyframe", "position.x");
  position.owner = "Player";
  addKeyframes(state, position, [
    [0, 0],
    [2.5, 40],
    [5, 160],
    [7.5, 90],
  ]);

  const opacity = createTrack(state, "keyframe", "opacity");
  opacity.owner = "Player";
  addKeyframes(state, opacity, [
    [0, 1],
    [4, 0.4],
    [8, 1],
  ]);

  const rotation = createTrack(state, "keyframe", "rotation");
  rotation.owner = "Player";
  addKeyframes(state, rotation, [
    [1, 0],
    [6, 180],
  ]);

  // Clip tracks
  const audio = createTrack(state, "clip", "Audio");
  audio.owner = "Audio";
  const intro = createClip(state, 0, 6, "Intro");
  intro.color = "#7DB8E8";
  audio.clips.push(intro);
  const outro = createClip(state, 6.5, 10, "Outro");
  outro.color = "#7DB8E8";
  audio.clips.push(outro);

  const video = createTrack(state, "clip", "Video");
  video.owner = "Video";
  const scene = createClip(state, 1, 8, "Scene 1");
  scene.color = "#8FE3A5";
  video.clips.push(scene);

  state.tracks.push(position, opacity, rotation, audio, video);
  return state;
}
