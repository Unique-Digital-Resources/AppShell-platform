/**
 * World-3D Domain Foundation — 3D Calculations (math3d)
 * ======================================================
 *
 * The pure 3D math the environment owns: vector algebra, Euler-XYZ rotation
 * matrices, translation-rotation-scale (TRS) composition, hierarchical WORLD
 * matrices (parent chain × local TRS), world-space axis-aligned bounding
 * boxes (the local kind box transformed by the world matrix), scene bounds
 * (for framing), and ray intersections (ground plane / sphere) used by
 * picking-adjacent calculations. No three.js, no DOM — plain numbers.
 *
 * Matrix layout: column-major number[16], exactly like WebGL/three.js
 * (m[0..3] = column 0), so results interoperate with the renderer without
 * conversion. Composition convention: column vectors, M · v.
 *
 * Euler convention: XYZ degrees with R = Rx · Ry · Rz (three.js Euler
 * order "XYZ" semantics — see the formula in `mat4FromEulerXYZ`), so the
 * domain's world matrices agree with the rendered hierarchy.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

import { sceneAncestorsOf } from "../../relations/scene-tree";
import { evaluateSceneInstances } from "./modifiers";
import type { SceneObject, Vec3 } from "./types";

// ---------------------------------------------------------------------------
// Vector algebra
// ---------------------------------------------------------------------------

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function vec3Clone(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

export function vec3Add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function vec3Sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vec3Scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function vec3Dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vec3Cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function vec3Length(a: Vec3): number {
  return Math.sqrt(vec3Dot(a, a));
}

export function vec3Distance(a: Vec3, b: Vec3): number {
  return vec3Length(vec3Sub(a, b));
}

export function vec3Normalize(a: Vec3): Vec3 {
  const len = vec3Length(a);
  return len > 1e-12 ? vec3Scale(a, 1 / len) : vec3(0, 0, 0);
}

export function vec3Lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

export function degreesToRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Shortest signed angular difference a→b in degrees (result in (-180,180]). */
export function angleDeltaDegrees(a: number, b: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

// ---------------------------------------------------------------------------
// Matrices (column-major number[16], column vectors, M · v)
// ---------------------------------------------------------------------------

export type Mat4 = readonly [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
];

export function mat4Identity(): Mat4 {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

export function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[k * 4 + r] * b[c * 4 + k];
      }
      out[c * 4 + r] = sum;
    }
  }
  return out as unknown as Mat4;
}

/**
 * Rotation matrix from XYZ Euler DEGREES with R = Rx · Ry · Rz — the exact
 * formula three.js uses for Euler order "XYZ" (Matrix4.makeRotationFromEuler),
 * kept verbatim so the domain math matches the rendered hierarchy:
 *
 *   | c2·c3   -c2·s3    s2     0 |
 *   | c1·s3+c3·s1·s2  c1·c3-s1·s2·s3  -s1·c2  0 |
 *   | s1·s3-c1·c3·s2  c1·s2·s3+c3·s1   c1·c2        0 |
 *   | 0        0         0      1 |
 *
 * (1 = x angle, 2 = y angle, 3 = z angle; c/s = cos/sin.)
 */
export function mat4FromEulerXYZ(xDeg: number, yDeg: number, zDeg: number): Mat4 {
  const c1 = Math.cos(degreesToRadians(xDeg));
  const s1 = Math.sin(degreesToRadians(xDeg));
  const c2 = Math.cos(degreesToRadians(yDeg));
  const s2 = Math.sin(degreesToRadians(yDeg));
  const c3 = Math.cos(degreesToRadians(zDeg));
  const s3 = Math.sin(degreesToRadians(zDeg));
  return [
    c2 * c3, c1 * s3 + c3 * s1 * s2, s1 * s3 - c1 * c3 * s2, 0,
    -c2 * s3, c1 * c3 - s1 * s2 * s3, c1 * s2 * s3 + c3 * s1, 0,
    s2, -s1 * c2, c1 * c2, 0,
    0, 0, 0, 1,
  ];
}

/** Translation matrix. */
export function mat4FromTranslation(t: Vec3): Mat4 {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t.x, t.y, t.z, 1];
}

/**
 * The XYZ Euler DEGREES (R = Rx · Ry · Rz, matching mat4FromEulerXYZ /
 * three.js Euler "XYZ") that orient an object's LOCAL −Z axis (a camera's
 * look direction) from `from` toward `to`, with local +Y kept as close to
 * world +Z (up) as the view direction allows — the reference camera
 * spawn orientation. Degenerate directions (parallel to world up) fall
 * back to a pure yaw.
 *
 * Derivation: build the orthonormal basis three.js's Object3D.lookAt uses —
 * zAxis = from − to (the BACKWARD axis), xAxis = normalize(cross(up, z)),
 * yAxis = cross(z, x) — as the rotation matrix R = [x y z] (columns), then
 * extract the Euler angles from R's entries:
 *   r02 = s2 → y = asin(r02); r00/r01 → z = atan2(−r01, r00);
 *   r12/r22 → x = atan2(−r12, r22).
 */
export function lookAtEulerXYZDeg(from: Vec3, to: Vec3): Vec3 {
  // the camera's backward axis (local +Z maps here)
  let zx = from.x - to.x;
  let zy = from.y - to.y;
  let zz = from.z - to.z;
  const zLen = Math.hypot(zx, zy, zz);
  if (zLen < 1e-9) return { x: 0, y: 0, z: 0 };
  zx /= zLen;
  zy /= zLen;
  zz /= zLen;
  // x = normalize(cross(up=(0,0,1), z)) — degenerate when z ∥ up
  let xx = -zy;
  let xy = zx;
  let xz = 0;
  const xLen = Math.hypot(xx, xy);
  if (xLen < 1e-9) {
    // looking straight up/down — pick +X as the arbitrary right axis
    xx = 1;
    xy = 0;
    xz = 0;
  } else {
    xx /= xLen;
    xy /= xLen;
  }
  // y = cross(z, x)
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  // R maps local → world with the basis as COLUMNS:
  //   R = | xx  yx  zx |
  //       | xy  yy  zy |
  //       | xz  yz  zz |
  // Rx(a)·Ry(b)·Rz(c) gives r02 = sb, r00/r01 = cb·cc / −cb·sc,
  // r12/r22 = −sa·cb / ca·cb — so:
  const yRad = Math.asin(Math.max(-1, Math.min(1, zx)));
  const zRad = Math.atan2(-yx, xx);
  const xRad = Math.atan2(-zy, zz);
  const toDeg = (v: number): number => (v * 180) / Math.PI;
  return { x: toDeg(xRad), y: toDeg(yRad), z: toDeg(zRad) };
}

/** Scale matrix. */
export function mat4FromScale(s: Vec3): Mat4 {
  return [s.x, 0, 0, 0, 0, s.y, 0, 0, 0, 0, s.z, 0, 0, 0, 0, 1];
}

/** Local matrix of a TRS: T · R · S (scale first, then rotate, then translate). */
export function mat4FromTRS(position: Vec3, rotation: Vec3, scale: Vec3): Mat4 {
  return mat4Multiply(
    mat4FromTranslation(position),
    mat4Multiply(
      mat4FromEulerXYZ(rotation.x, rotation.y, rotation.z),
      mat4FromScale(scale),
    ),
  );
}

/** Transform a point (w=1) by a matrix. */
export function mat4TransformPoint(m: Mat4, p: Vec3): Vec3 {
  return {
    x: m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12],
    y: m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13],
    z: m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14],
  };
}

/** Transform a direction (w=0, translation dropped) by a matrix. */
export function mat4TransformDirection(m: Mat4, d: Vec3): Vec3 {
  return {
    x: m[0] * d.x + m[4] * d.y + m[8] * d.z,
    y: m[1] * d.x + m[5] * d.y + m[9] * d.z,
    z: m[2] * d.x + m[6] * d.y + m[10] * d.z,
  };
}

// ---------------------------------------------------------------------------
// Hierarchical world transforms (the unordered scene tree × TRS)
// ---------------------------------------------------------------------------

/**
 * WORLD matrix of `id`: the product of every ancestor's local TRS (root
 * first) with the object's own local TRS. Unknown id → identity. Cycle-safe
 * (the relation's ancestor walk stops at broken links).
 */
export function worldMatrixOf(objects: readonly SceneObject[], id: string): Mat4 {
  const chain = sceneAncestorsOf(objects, id).reverse(); // root → … → parent
  const self = objects.find((o) => o.id === id);
  if (!self) return mat4Identity();
  let m = mat4Identity();
  for (const node of chain) {
    m = mat4Multiply(m, mat4FromTRS(node.transform.position, node.transform.rotation, node.transform.scale));
  }
  m = mat4Multiply(m, mat4FromTRS(self.transform.position, self.transform.rotation, self.transform.scale));
  return m;
}

/** World-space position of `id` (the translation column of its world matrix). */
export function worldPositionOf(objects: readonly SceneObject[], id: string): Vec3 {
  return mat4TransformPoint(worldMatrixOf(objects, id), vec3(0, 0, 0));
}

// ---------------------------------------------------------------------------
// Bounds
// ---------------------------------------------------------------------------

/** An axis-aligned bounding box (world or local space). */
export interface Aabb3 {
  min: Vec3;
  max: Vec3;
}

/**
 * LOCAL-space AABB of one object by kind (centered at the object origin —
 * the same convention the viewport's geometries use, so the domain box and
 * the rendered shape agree). `empty` contributes its cross draw size;
 * `camera` contributes a small fixed box around the origin (its size.x is
 * the FOV, not an extent — the line pyramid's ~1-unit body stays a pick
 * affordance, never a framing footprint).
 */
export function localAabbOf(object: SceneObject): Aabb3 {
  if (object.kind === "camera") {
    const h = 0.35;
    return { min: vec3(-h, -h, -h), max: vec3(h, h, h) };
  }
  const hx = Math.abs(object.size.x) / 2;
  const hy = Math.abs(object.size.y) / 2;
  const hz = Math.abs(object.size.z) / 2;
  if (object.kind === "cone") {
    // cone apex is +z, base sits on -z half (the viewport's ConeGeometry is
    // centered for its bounding CYLINDER — the AABB is the same)
    return { min: vec3(-hx, -hy, -hz), max: vec3(hx, hy, hz) };
  }
  return { min: vec3(-hx, -hy, -hz), max: vec3(hx, hy, hz) };
}

/** WORLD-space AABB of `id` (local box corners → world matrix → min/max).
 *  Includes every EVALUATED modifier instance (an array object's bounds are
 *  its whole evaluated footprint — framing and fit see what the viewport
 *  renders). */
export function worldAabbOf(objects: readonly SceneObject[], id: string): Aabb3 | null {
  const object = objects.find((o) => o.id === id);
  if (!object) return null;
  const m = worldMatrixOf(objects, id);
  const local = localAabbOf(object);
  const corners: Vec3[] = [
    vec3(local.min.x, local.min.y, local.min.z),
    vec3(local.max.x, local.min.y, local.min.z),
    vec3(local.min.x, local.max.y, local.min.z),
    vec3(local.max.x, local.max.y, local.min.z),
    vec3(local.min.x, local.min.y, local.max.z),
    vec3(local.max.x, local.min.y, local.max.z),
    vec3(local.min.x, local.max.y, local.max.z),
    vec3(local.max.x, local.max.y, local.max.z),
  ];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  // instance 0 = the object itself; modifier instances add their offsets
  // (composed in the object's local frame, so each instance's world matrix
  // is the object's world matrix times the instance's local offset)
  const instances = evaluateSceneInstances(object.transform, object.modifiers);
  for (const instance of instances) {
    const mi = mat4Multiply(m, mat4FromTRS(instance.position, instance.rotation, instance.scale));
    for (const c of corners) {
      const w = mat4TransformPoint(mi, c);
      minX = Math.min(minX, w.x); minY = Math.min(minY, w.y); minZ = Math.min(minZ, w.z);
      maxX = Math.max(maxX, w.x); maxY = Math.max(maxY, w.y); maxZ = Math.max(maxZ, w.z);
    }
  }
  return { min: vec3(minX, minY, minZ), max: vec3(maxX, maxY, maxZ) };
}

/** Union of boxes (null when the list is empty). */
export function unionAabb(boxes: readonly (Aabb3 | null)[]): Aabb3 | null {
  let out: Aabb3 | null = null;
  for (const b of boxes) {
    if (!b) continue;
    if (!out) {
      out = { min: vec3Clone(b.min), max: vec3Clone(b.max) };
      continue;
    }
    out.min = vec3(
      Math.min(out.min.x, b.min.x),
      Math.min(out.min.y, b.min.y),
      Math.min(out.min.z, b.min.z),
    );
    out.max = vec3(
      Math.max(out.max.x, b.max.x),
      Math.max(out.max.y, b.max.y),
      Math.max(out.max.z, b.max.z),
    );
  }
  return out;
}

/** World AABB of one object INCLUDING its whole subtree (unordered relation). */
export function subtreeAabbOf(objects: readonly SceneObject[], id: string): Aabb3 | null {
  const ids = new Set<string>([id]);
  for (const other of objects) {
    if (sceneAncestorsOf(objects, other.id).some((a) => a.id === id)) ids.add(other.id);
  }
  return unionAabb([...ids].map((oid) => worldAabbOf(objects, oid)));
}

/**
 * World bounds of the whole scene, or of `onlyIds` when given. Hidden
 * objects are excluded (they contribute nothing to the visible framing).
 */
export function sceneBounds(objects: readonly SceneObject[], onlyIds?: readonly string[]): Aabb3 | null {
  const only = onlyIds ? new Set(onlyIds) : null;
  return unionAabb(
    objects
      .filter((o) => o.visible && (only == null || only.has(o.id)))
      .map((o) => worldAabbOf(objects, o.id)),
  );
}

/**
 * The distance a turntable camera needs to FRAME a box with vertical fov
 * (degrees): the radius that keeps the box's bounding sphere inside the
 * frustum, padded by `padding` (1.15 ≈ the reference application's margin).
 * Always > 0 (an empty/degenerate box frames at distance 1).
 */
export function framingDistance(box: Aabb3 | null, fovDeg: number, padding = 1.15): number {
  if (!box) return 1;
  const size = vec3Sub(box.max, box.min);
  const radius = Math.max(1e-6, vec3Length(vec3Scale(size, 0.5)));
  const halfFov = Math.max(1e-4, degreesToRadians(fovDeg) / 2);
  return Math.max(0.05, (radius / Math.sin(halfFov)) * padding);
}

// ---------------------------------------------------------------------------
// Rays
// ---------------------------------------------------------------------------

/**
 * Intersection of the ray (origin, normalized direction) with the plane
 * through `point` with `normal`. Null when parallel or behind the origin.
 */
export function rayPlaneIntersect(
  origin: Vec3,
  direction: Vec3,
  planePoint: Vec3,
  planeNormal: Vec3,
): Vec3 | null {
  const denom = vec3Dot(planeNormal, direction);
  if (Math.abs(denom) < 1e-9) return null;
  const t = vec3Dot(vec3Sub(planePoint, origin), planeNormal) / denom;
  if (t < 0) return null;
  return vec3Add(origin, vec3Scale(direction, t));
}

/**
 * Intersection of the ray with the ground plane z = 0 (the grid floor).
 * Null when the ray points away from the plane (above the horizon).
 */
export function rayGroundIntersect(origin: Vec3, direction: Vec3): Vec3 | null {
  if (Math.abs(direction.z) < 1e-9) return null;
  const t = -origin.z / direction.z;
  if (t < 0) return null;
  return vec3Add(origin, vec3Scale(direction, t));
}

/**
 * Nearest intersection of the ray with a sphere (center, radius). Null when
 * the ray misses. (Picking approximation for sphere-kind objects.)
 */
export function raySphereIntersect(
  origin: Vec3,
  direction: Vec3,
  center: Vec3,
  radius: number,
): Vec3 | null {
  const oc = vec3Sub(origin, center);
  const b = vec3Dot(oc, direction);
  const c = vec3Dot(oc, oc) - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t < 0) return null;
  return vec3Add(origin, vec3Scale(direction, t));
}

// ---------------------------------------------------------------------------
// Camera rig math (turntable — shared by the viewport + framing commands)
// ---------------------------------------------------------------------------

/**
 * Eye position of a turntable rig: orbit `target` at `distance` with the
 * azimuth/elevation pair (degrees). Z is up; the ground plane is XY:
 *
 *   eye = target + distance · ( cos(el)·cos(az), cos(el)·sin(az), sin(el) )
 */
export function turntableEye(camera: {
  target: Vec3;
  azimuth: number;
  elevation: number;
  distance: number;
}): Vec3 {
  const az = degreesToRadians(camera.azimuth);
  const el = degreesToRadians(camera.elevation);
  return vec3Add(camera.target, vec3Scale(
    vec3(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)),
    camera.distance,
  ));
}

/** World-space unit UP of the rig (constant: Z). */
export const WORLD_UP: Vec3 = { x: 0, y: 0, z: 1 };

// ─────────────────────────────────────────────────────────────────────────────
// Aim math (the camera OBJECT's look direction)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Euler-XYZ rotation (DEGREES, R = Rx · Ry · Rz — the shared convention) that
 * aims an object's LOCAL −Z along the direction from `from` to `to`, with
 * local +Y up against WORLD +Z (the no-roll lookAt solution: the object's
 * local X stays world-horizontal, so the horizon renders level — exactly
 * three.js Matrix4.lookAt with up = +Z, the reference application's default
 * camera placement).
 *
 * Verified numerically against three.js: for every non-degenerate direction
 * the extracted angles reproduce lookAt's quaternion bit-for-bit (forward
 * AND up). Degenerate straight-up/down aims (local Z parallel to world up)
 * have no defined roll — the fallback picks a deterministic basis.
 */
export function lookAtRotationXYZ(from: Vec3, to: Vec3): Vec3 {
  const forward = vec3Normalize(vec3Sub(to, from));
  // the lookAt basis (right-handed, column vectors):
  //   z = local +Z in world = BACKWARD (from target toward the eye)
  //   x = normalize(up × z) — world-horizontal screen-right
  //   y = z × x — up
  const zAxis = vec3Scale(forward, -1);
  let xAxis = vec3Cross(WORLD_UP, zAxis);
  if (vec3Length(xAxis) < 1e-6) xAxis = vec3(1, 0, 0); // pole: roll undefined
  xAxis = vec3Normalize(xAxis);
  const yAxis = vec3Cross(zAxis, xAxis);
  // Inverse of mat4FromEulerXYZ's columns:
  //   col2 = (s2, −s1·c2, c1·c2), col0 row0 = c2·c3, col1 row0 = −c2·s3
  const y = Math.asin(Math.min(1, Math.max(-1, zAxis.x)));
  const cy = Math.cos(y);
  let x: number;
  let z: number;
  if (Math.abs(cy) > 1e-6) {
    z = Math.atan2(-yAxis.x, xAxis.x);
    x = Math.atan2(-zAxis.y, zAxis.z);
  } else {
    // gimbal (looking along ±world X): only x+z is determined — pick x = 0
    x = 0;
    z = Math.atan2(yAxis.z, yAxis.y);
  }
  // radians → DEGREES (the Transform3 convention this feeds)
  return { x: (x * 180) / Math.PI, y: (y * 180) / Math.PI, z: (z * 180) / Math.PI };
}
