/**
 * Runtime integration test (headless, bun): boots the FULL application and
 * exercises the new item-track + group compositing flows through the real
 * engines (no browser — docs/02 §16 headless operation).
 */
import { createWebApplication } from "../application/composition/web-application";

let failures = 0;
function check(label: string, cond: boolean, extra?: string): void {
  if (cond) {
    console.log(`  ✓ ${label}`);
  } else {
    failures++;
    console.log(`  ✗ ${label}${extra ? ` — ${extra}` : ""}`);
  }
}
const fmt = (v: unknown): string => JSON.stringify(v);

console.log("1. boot — item tracks derived from the document");
const app = createWebApplication();
const { doc, layers, timeline, board, undo, world3d } = app;
{
  const names = timeline.state.tracks.map((t) => `${t.name}(${t.type[0]})`);
  check("6 tracks", timeline.state.tracks.length === 6, fmt(names));
  check("item tracks named after layers", fmt(timeline.state.tracks.slice(0, 5).map((t) => t.name)) === fmt(["Note", "Circle", "Triangle", "Rect", "Background"]), fmt(names));
  check("audio track present", timeline.state.tracks[5].name === "Demo Audio");
  check("group visual defaults seeded", layers.getGroupVisual("gr1").opacity === 90);
}

console.log("2. group opacity/blend editing (the panel's commands)");
{
  layers.mutate((s) => {
    s.selectedIds = ["gr1"];
    s.activeId = "gr1";
  });
  const r = doc.setOpacityOnSelected(50);
  check("setOpacityOnSelected on a group succeeds", r.ok, r.ok ? undefined : r.error);
  check("group visual opacity = 50", layers.getGroupVisual("gr1").opacity === 50);
  // board render props cascade onto descendants
  const circleLayer = layers.state.nodes.find((n) => n.name === "Circle")!;
  const circleVisual = layers.getVisual(circleLayer.id)!;
  const props = doc.itemRenderProps(circleVisual.shapeId);
  check("descendant alpha = 0.8 * 0.5 = 0.4", props != null && Math.abs(props.alpha - 0.4) < 1e-9, fmt(props));
  const rb = doc.setBlendModeOnSelected("multiply");
  check("setBlendModeOnSelected on a group succeeds", rb.ok, rb.ok ? undefined : rb.error);
  check("group blend = multiply", layers.getGroupVisual("gr1").blendMode === "multiply");
  const props2 = doc.itemRenderProps(circleVisual.shapeId);
  check("descendant composite inherits multiply", props2?.composite === "multiply", fmt(props2));
  // own blend still wins for the item
  doc.setOpacityOnSelected(90);
  check("group opacity back to 90", layers.getGroupVisual("gr1").opacity === 90);
}

console.log("3. record keyframes (item.animate-* flow)");
{
  layers.mutate((s) => {
    s.selectedIds = ["ly4"];
    s.activeId = "ly4";
  }); // Rect
  timeline.mutatePlayhead((s) => {
    s.playhead = 2;
  });
  const r = doc.addKeyframeForLayer("ly4", "x");
  check("record x keyframe on Rect", r.ok, r.ok ? undefined : r.error);
  const track = doc.itemTrackOfLayer("ly4");
  check("Rect item track exists", track != null);
  check("keyframe carries channel x", track?.keyframes.some((k) => k.channel === "x") ?? false, fmt(track?.keyframes));
  // re-record at the same playhead updates the value (no duplicate)
  const shape = board.state.items.find((it) => it.id === "ly4")!;
  board.mutate(() => undefined);
  doc.executeBoardOp({ type: "MoveShapes", moves: [{ id: shape.id, x: 333, y: shape.y }] });
  const track2 = doc.itemTrackOfLayer("ly4");
  const xkfs = track2?.keyframes.filter((k) => k.channel === "x") ?? [];
  check("auto-key re-recorded the move at playhead 2 (single kf)", xkfs.length === 1 && xkfs[0].value === 333 && xkfs[0].time === 2, fmt(xkfs));
  // a move at another playhead (no keyframe there) NEVER creates one —
  // keyframes are user-recorded only (auto-key OFF semantics); the
  // authored geometry changes but the keyframed animation still renders
  timeline.mutatePlayhead((s) => {
    s.playhead = 5;
  });
  doc.executeBoardOp({ type: "MoveShapes", moves: [{ id: shape.id, x: 100, y: shape.y }] });
  const xkfs2 = (doc.itemTrackOfLayer("ly4")?.keyframes ?? []).filter((k) => k.channel === "x");
  check("no keyframe auto-added at playhead 5 (user-recorded only)", xkfs2.length === 1 && xkfs2[0].time === 2, fmt(xkfs2));
  // the keyframed animation still overrides the board position at the playhead
  const ovr = doc.itemTransformOverride(shape.id);
  check("override x = 333 at playhead 5 (keyframe wins)", ovr?.x === 333, fmt(ovr));
  // the authored geometry DID change (the move was not lost)
  check("authored x moved to 100", board.state.items.find((it) => it.id === shape.id)?.x === 100, fmt(board.state.items.find((it) => it.id === shape.id)));
  // scrub → the single keyframe still holds
  timeline.mutatePlayhead((s) => {
    s.playhead = 3.5;
  });
  const ovr2 = doc.itemTransformOverride(shape.id);
  check("held x = 333 at playhead 3.5 (single keyframe)", ovr2?.x === 333, fmt(ovr2));
  // moving a PLAIN item (no animated channels) does not create keyframes
  const bg = board.state.items.find((it) => it.id === "ly1")!;
  const before = doc.itemTrackOfLayer("ly1")?.keyframes.length ?? 0;
  doc.executeBoardOp({ type: "MoveShapes", moves: [{ id: bg.id, x: bg.x + 10, y: bg.y }] });
  check("plain item move creates no keyframes", (doc.itemTrackOfLayer("ly1")?.keyframes.length ?? 0) === before);
}

console.log("4. layer lifecycle ↔ item tracks (one transaction)");
{
  // materialize the SCENE3D tracks first (one per world object — they are
  // created lazily by the world3d reconciliation, which in a browser session
  // runs long before a user adds a layer; without this the undo below fires
  // the reconciliation mid-section and shifts the counts)
  world3d.mutate(() => {});
  const tracksBefore = timeline.state.tracks.length;
  const id = doc.addShapeLayer("circle");
  check("layer added", id !== "");
  check("item track created with the layer", timeline.state.tracks.length === tracksBefore + 1, `got ${timeline.state.tracks.length}`);
  const newTrack = doc.itemTrackOfLayer(id);
  check("new track named after layer", newTrack?.name === layers.state.nodes.find((n) => n.id === id)?.name, fmt(newTrack?.name));
  // single undo removes BOTH the layer and its track
  undo.undo();
  check("undo removes layer", !layers.state.nodes.some((n) => n.id === id));
  check("undo removes its track", timeline.state.tracks.length === tracksBefore, `got ${timeline.state.tracks.length}`);
  undo.redo();
  check("redo restores both", layers.state.nodes.some((n) => n.id === id) && timeline.state.tracks.length === tracksBefore + 1);
  undo.undo(); // clean up
}

console.log("5. rename syncs the track");
{
  layers.mutate((s) => {
    s.selectedIds = ["ly5"];
    s.activeId = "ly5";
  });
  doc.renameSelected("Sticky");
  check("track renamed with layer", doc.itemTrackOfLayer("ly5")?.name === "Sticky", fmt(doc.itemTrackOfLayer("ly5")?.name));
  doc.renameSelected("Note");
}

console.log("6. document serialization round-trips the live state");
{
  const text = doc.exportDocument();
  const r = doc.importDocument(text);
  check("live document re-imports", r.ok, r.ok ? undefined : r.error);
  // the scene3d object tracks ride between the layer tracks and the audio
  // (their internal order follows the world-object map — compare as a set)
  {
    const names = timeline.state.tracks.map((t) => t.name);
    const layerTracks = names.slice(0, 5);
    const audioTrack = names[names.length - 1];
    const sceneTracks = names.slice(5, -1);
    check(
      "tracks stable after re-import",
      fmt(layerTracks) === fmt(["Note", "Circle", "Triangle", "Rect", "Background"]) &&
        audioTrack === "Demo Audio" &&
        fmt([...sceneTracks].sort()) ===
          fmt(["Stage", "Cube", "Torus", "Sphere", "Column", "Cone", "Ground Patch"].sort()),
      fmt(names),
    );
  }
  check("group visual opacity survives", layers.getGroupVisual("gr1").opacity === 90);
}

app.dispose();
console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
