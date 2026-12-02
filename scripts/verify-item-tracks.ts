/**
 * Verification script (run with bun): parses the new default document and a
 * LEGACY document, checks the item-track reconciliation, and round-trips.
 */
import { parseGraphicsDocument, buildGraphicsDocument, DEFAULT_GRAPHICS_DOCUMENT } from "../application/domain-engine/graphics-document";
import { timelineToCompactString, timelineFromCompactString, createNodeGraphState, createTagSpace } from "../shared/domain-foundation";

let failures = 0;
function check(label: string, cond: boolean, extra?: string): void {
  if (cond) {
    console.log(`  ✓ ${label}`);
  } else {
    failures++;
    console.log(`  ✗ ${label}${extra ? ` — ${extra}` : ""}`);
  }
}

// ---- 1. the default document parses into the item-track model ----
console.log("1. default document");
{
  const r = parseGraphicsDocument(DEFAULT_GRAPHICS_DOCUMENT);
  check("parses", r.ok, r.ok ? undefined : r.error);
  if (r.ok) {
    const d = r.data;
    const names = d.timeline.tracks.map((t) => t.name);
    check("6 tracks (5 items + 1 audio)", d.timeline.tracks.length === 6, JSON.stringify(names));
    check("item tracks in layer order", JSON.stringify(names.slice(0, 5)) === JSON.stringify(["Note", "Circle", "Triangle", "Rect", "Background"]), JSON.stringify(names));
    check("audio track last", d.timeline.tracks[5].name === "Demo Audio" && d.timeline.tracks[5].type === "clip");
    check("5 anim links", d.animLinks.length === 5, JSON.stringify(d.animLinks));
    const note = d.timeline.tracks[0];
    check("Note kf channels = x", note.keyframes.every((k) => k.channel === "x"), JSON.stringify(note.keyframes.map((k) => k.channel)));
    check("Triangle kf channels = rotation", d.timeline.tracks[2].keyframes.every((k) => k.channel === "rotation"));
    check("group visual opacity 90", d.groupVisuals.get("gr1")?.opacity === 90);
    check("layer visual opacity 60", d.visuals.get("ly5")?.opacity === 60);
  }
}

// ---- 2. legacy document migration ----
console.log("2. legacy document migration");
{
  const legacy = `!graphics v1

[meta]
name "Legacy"

[layers]
layer "ly5" "Note" shape rect 180 100 140x90 color "#FFD8A8"
group "gr1" "Artwork" {
  layer "ly2" "Circle" shape circle 60 -60 100x100 color "#B9A0FF"
  layer "ly3" "Triangle" shape triangle -40 80 110x100 color "#8FE3A5"
}
layer "ly1" "Background" shape rect 0 0 560x330 color "#FFFFFF"

[board]
view 0 0 1

[timeline]
timeline 10 0 false false 1 0 100 18
track "tr1" "Note · x" keyframe owner "Note" {
  kf "kf2" 0 180 linear
  kf "kf3" 4 260 ease
}
track "tr4" "Note · rotation" keyframe owner "Note" {
  kf "kf5" 0 0 linear
  kf "kf6" 6 45 ease
}
track "tr7" "Triangle · rotation" keyframe owner "Triangle" {
  kf "kf8" 0 0 linear
  kf "kf9" 5 90 ease-in
}
track "tr10" "Sections" clip owner "Timeline" {
  clip "cl11" 0 4 "Intro"
}
track "tr12" "Demo Audio" clip owner "Audio" {
  clip "cl13" 1 8.5 "Demo Audio"
}
track "tr14" "Orphan" keyframe owner "Nothing" {
  kf "kf15" 2 10 linear
}

[anim]
anim "tr1" "ly5" "x"
anim "tr4" "ly5" "rotation"
anim "tr7" "ly3" "rotation"

[audio]
audio "au1" "Demo Audio" 7.5 track "tr12" peaks "1,2,3"
`;
  const r = parseGraphicsDocument(legacy);
  check("parses", r.ok, r.ok ? undefined : r.error);
  if (r.ok) {
    const d = r.data;
    const names = d.timeline.tracks.map((t) => t.name);
    // expected: Note (merged tr1), Circle (new), Triangle (tr7), Background (new), Demo Audio (tr12)
    check("5 tracks after migration", d.timeline.tracks.length === 5, JSON.stringify(names));
    check("layer order", JSON.stringify(names.slice(0, 4)) === JSON.stringify(["Note", "Circle", "Triangle", "Background"]), JSON.stringify(names));
    check("Sections dropped", !names.includes("Sections"));
    check("Orphan dropped", !names.includes("Orphan"));
    const note = d.timeline.tracks[0];
    check("Note track merged keyframes (4)", note.keyframes.length === 4, JSON.stringify(note.keyframes));
    check("legacy channels stamped x/rotation", note.keyframes.some((k) => k.channel === "x") && note.keyframes.some((k) => k.channel === "rotation"), JSON.stringify(note.keyframes.map((k) => k.channel)));
    check("one anim link per layer (4, incl. new tracks)", d.animLinks.length === 4 && d.animLinks.every((l, i) => l.layerId === ["ly5", "ly2", "ly3", "ly1"][i]), JSON.stringify(d.animLinks));
    check("nextId bumped past issued", d.timeline.nextId >= 16, String(d.timeline.nextId));
    // round-trip the migrated data
    const text = buildGraphicsDocument({
      name: d.name,
      layerTree: d.layerTree,
      visuals: d.visuals,
      groupVisuals: d.groupVisuals,
      boardItems: [...d.shapes.values()],
      boardView: d.boardView,
      boardSettings: d.boardSettings,
      timeline: d.timeline,
      animLinks: d.animLinks,
      audio: d.audio,
      graph: d.graph,
      colors: d.colors,
      scene3d: d.scene3d,
      vectorFx: d.vectorFx,
      objectProps: { byObject: {} },
      tags: createTagSpace(),
      dockingText: "",
    });
    const r2 = parseGraphicsDocument(text);
    check("round-trip parses", r2.ok, r2.ok ? undefined : r2.error);
    if (r2.ok) {
      check("round-trip stable (same track ids)", JSON.stringify(r2.data.timeline.tracks.map((t) => t.id)) === JSON.stringify(d.timeline.tracks.map((t) => t.id)));
      check("round-trip stable (kf channels)", JSON.stringify(r2.data.timeline.tracks[0].keyframes) === JSON.stringify(d.timeline.tracks[0].keyframes));
      const text2 = buildGraphicsDocument({
        name: r2.data.name, layerTree: r2.data.layerTree, visuals: r2.data.visuals,
        groupVisuals: r2.data.groupVisuals, boardItems: [...r2.data.shapes.values()],
        boardView: r2.data.boardView, boardSettings: r2.data.boardSettings,
        timeline: r2.data.timeline, animLinks: r2.data.animLinks, audio: r2.data.audio,
        graph: r2.data.graph,
        colors: r2.data.colors,
        scene3d: r2.data.scene3d,
        objectProps: r2.data.objectProps,
        vectorFx: r2.data.vectorFx,
      tags: createTagSpace(),
        dockingText: "",
      });
      check("writer idempotent", text === text2);
    }
  }
}

// ---- 3. compact serialization with channels ----
console.log("3. compact serialization");
{
  const compact = `timeline 10 0 false false 1 0 100 5
track "tr1" "Note" keyframe owner "Note" {
  kf "kf2" 0 180 linear x
  kf "kf3" 4 260 ease rotation
}
track "tr4" "Audio" clip {
  clip "cl5" 1 8.5 "Demo"
}`;
  const r = timelineFromCompactString(compact);
  check("parses", r.ok, r.ok ? undefined : r.error);
  if (r.ok) {
    check("channel x on kf2", r.state.tracks[0].keyframes[0].channel === "x");
    check("channel rotation on kf3", r.state.tracks[0].keyframes[1].channel === "rotation");
    const out = timelineToCompactString(r.state);
    check("round-trips", out.trim() === compact.trim(), out);
  }
}

// ---- 4. default document round-trip stability ----
console.log("4. default round-trip");
{
  const r = parseGraphicsDocument(DEFAULT_GRAPHICS_DOCUMENT);
  if (r.ok) {
    const d = r.data;
    const text = buildGraphicsDocument({
      name: d.name, layerTree: d.layerTree, visuals: d.visuals, groupVisuals: d.groupVisuals,
      boardItems: [...d.shapes.values()], boardView: d.boardView, boardSettings: d.boardSettings,
      timeline: d.timeline, animLinks: d.animLinks, audio: d.audio, graph: d.graph, colors: d.colors, scene3d: d.scene3d, vectorFx: d.vectorFx,
      objectProps: { byObject: {} },
      tags: createTagSpace(), dockingText: "",
    });
    const r2 = parseGraphicsDocument(text);
    check("re-parses", r2.ok, r2.ok ? undefined : r2.error);
    if (r2.ok) {
      check("track ids stable", JSON.stringify(r2.data.timeline.tracks.map((t) => t.id)) === JSON.stringify(d.timeline.tracks.map((t) => t.id)));
      check("anim links stable", JSON.stringify(r2.data.animLinks) === JSON.stringify(d.animLinks));
    }
  }
}

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
