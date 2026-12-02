/**
 * Application Frontend — Effects Kind Descriptors
 * ==================================================
 * The app's EFFECT-KIND registry for the reusable effects-stack panel: how
 * each modifier/effect kind of the graphics app's two effect systems (the
 * 3D world's modifier stack and the 2D vector-effects stack) is presented —
 * its label, glyph, numeric fields (with ranges/steps) and the one-line
 * summary of a params record. Pure presentation metadata; every intent the
 * panel raises routes back through application commands.
 *
 * Architecture position: application/frontend (application-specific UI).
 * Spec: docs/02-formal-architecture-specification.md §8.2.
 */

import type { EffectKindDescriptor } from "@shared/reusable-ui/vanilla/effects/context";

const fmt = (n: number, digits = 2): string => {
  const v = Number(n.toFixed(digits));
  return String(v);
};

/** The 3D world's MODIFIER kinds (world-3d foundation). */
export const SCENE_MODIFIER_KINDS: readonly EffectKindDescriptor[] = [
  {
    kind: "array",
    label: "Array",
    glyph: "array",
    summary: (p) =>
      `${Math.round(p.count ?? 1)} instances, offset ${fmt(p.offsetX ?? 0, 2)} / ${fmt(
        p.offsetY ?? 0,
        2,
      )} / ${fmt(p.offsetZ ?? 0, 2)} (local)`,
    fields: [
      { key: "count", label: "Count", min: 1, max: 500, step: 1 },
      { key: "offsetX", label: "Offset X", step: 0.1, unit: "m" },
      { key: "offsetY", label: "Offset Y", step: 0.1, unit: "m" },
      { key: "offsetZ", label: "Offset Z", step: 0.1, unit: "m" },
    ],
  },
];

/** The 2D board's VECTOR-EFFECT kinds (vector-graphics foundation). */
export const VECTOR_EFFECT_KINDS: readonly EffectKindDescriptor[] = [
  {
    kind: "array",
    label: "Array",
    glyph: "array",
    summary: (p) =>
      `${Math.round(p.count ?? 1)} copies, move ${fmt(p.offsetX ?? 0, 0)} / ${fmt(
        p.offsetY ?? 0,
        0,
      )}${p.rotationStep ? `, rotate ${fmt(p.rotationStep ?? 0, 1)}°/copy` : ""}${
        p.scaleStep ? `, scale ${fmt((p.scaleStep ?? 0) * 100, 0)}%/copy` : ""
      }`,
    fields: [
      { key: "count", label: "Count", min: 1, max: 64, step: 1 },
      { key: "offsetX", label: "Offset X", step: 5, unit: "px" },
      { key: "offsetY", label: "Offset Y", step: 5, unit: "px" },
      { key: "rotationStep", label: "Rotation / copy", min: -180, max: 180, step: 1, unit: "°" },
      { key: "scaleStep", label: "Scale / copy", min: -1, max: 1, step: 0.01 },
    ],
  },
  {
    kind: "fisheye",
    label: "Fisheye",
    glyph: "fisheye",
    summary: (p) =>
      `${(p.strength ?? 0) >= 0 ? "bulge" : "pinch"} ${fmt(
        Math.abs(p.strength ?? 0) * 100,
        0,
      )}% within r=${fmt(p.radius ?? 0, 0)} at ${fmt(p.centerX ?? 0, 0)}, ${fmt(p.centerY ?? 0, 0)}`,
    fields: [
      { key: "centerX", label: "Center X", step: 5, unit: "px" },
      { key: "centerY", label: "Center Y", step: 5, unit: "px" },
      { key: "radius", label: "Radius", min: 1, step: 5, unit: "px" },
      { key: "strength", label: "Strength", min: -1, max: 1, step: 0.01 },
    ],
  },
];
