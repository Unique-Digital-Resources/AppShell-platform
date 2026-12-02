/**
 * Application Domain Engine — Node-Graph KIND Registry
 * ======================================================
 * The APP-SPECIFIC half of the nodes-graph system: what a graph node MEANS
 * in this app (the "functionalities of the current app's graphics
 * manipulations"). A LEAF module over the animatable registry so the
 * graphics-document codec (parse-time socket rebuilds), the node-graph
 * engine and the document engine all share ONE kind registry without
 * import cycles.
 *
 *   - "shape"  — one node per board shape (DERIVED: created/removed with
 *                its layer by the document engine's ensureShapeNodes; the
 *                payload binds `layerId` — the 1:1 layer↔shape link
 *                resolves the shape). Sockets = the app's
 *                ANIMATABLE_PROPERTIES: an INPUT per property (a connected
 *                source DRIVES the property — graph links override
 *                keyframes, like Blender drivers) and an OUTPUT per
 *                property exposing the shape's EFFECTIVE value
 *                (keyframe-animated / graph-driven / authored — animated
 *                values flow from the track editor INTO the graph).
 *   - "value"  — a constant number source (one "value" output; editable
 *                inline through the UI template).
 *   - "math"   — a small arithmetic processor (inputs a,b; output result;
 *                op = add/subtract/multiply/divide/min/max).
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine).
 */

import type { GraphNode, NodeSocket } from "@shared/domain-foundation";
import { ANIMATABLE_PROPERTIES, type AnimProperty } from "./animatable-registry";
import { builderKindOf, builderSocketsOf } from "../builder-app/builder-kinds";

/** Socket type tag for scalar numeric data (the app's only link type today). */
export const NUMBER_SOCKET_TYPE = "number";

/** The math operations a "math" node can apply (a ⊕ b). */
export const MATH_OPS = ["add", "subtract", "multiply", "divide", "min", "max"] as const;
export type MathOp = (typeof MATH_OPS)[number];

/** Display labels for the math ops. */
export const MATH_OP_LABELS: Record<MathOp, string> = {
  add: "Add",
  subtract: "Subtract",
  multiply: "Multiply",
  divide: "Divide",
  min: "Min",
  max: "Max",
};

/** Is `op` one of the math ops? */
export function isMathOp(op: string): op is MathOp {
  return (MATH_OPS as readonly string[]).includes(op);
}

/** Apply a math op (divide-by-zero → 0). */
export function applyMathOp(op: MathOp, a: number, b: number): number {
  switch (op) {
    case "add":
      return a + b;
    case "subtract":
      return a - b;
    case "multiply":
      return a * b;
    case "divide":
      return b === 0 ? 0 : a / b;
    case "min":
      return Math.min(a, b);
    case "max":
      return Math.max(a, b);
  }
}

/** The "shape" node's socket lists — one input + one output per animatable
 *  property (registry-driven: a future property plugs itself in here).
 *  Input and output share the property key as socket id, so a property ROW
 *  can carry both ends (DCC-style) in the UI template. */
export function shapeNodeSockets(): { inputs: NodeSocket[]; outputs: NodeSocket[] } {
  const inputs: NodeSocket[] = ANIMATABLE_PROPERTIES.map((p) => ({
    id: p.key,
    type: NUMBER_SOCKET_TYPE,
    label: p.label,
  }));
  const outputs: NodeSocket[] = ANIMATABLE_PROPERTIES.map((p) => ({
    id: p.key,
    type: NUMBER_SOCKET_TYPE,
    label: p.label,
  }));
  return { inputs, outputs };
}

/** The property key a socket id drives on a shape node (null for
 *  non-property / non-shape sockets). */
export function shapeSocketProperty(socketId: string): AnimProperty | null {
  return ANIMATABLE_PROPERTIES.some((p) => p.key === socketId) ? (socketId as AnimProperty) : null;
}

/** Are two socket lists equal (by id/type/label)? — drift detection for
 *  ensureShapeNodes (a registry change refreshes existing nodes). */
export function socketsEqual(a: readonly NodeSocket[], b: readonly NodeSocket[]): boolean {
  return (
    a.length === b.length &&
    a.every((s, i) => s.id === b[i].id && s.type === b[i].type && s.label === b[i].label)
  );
}

/** Build a "shape" node for a layer (DERIVED — the document engine owns
 *  its lifecycle; only its POSITION is user-authored). The payload binds
 *  the LAYER id (the stable identity; the 1:1 layer↔shape link resolves
 *  the shape at evaluation time). */
export function createShapeGraphNode(
  id: string,
  name: string,
  layerId: string,
  x: number,
  y: number,
): GraphNode {
  const { inputs, outputs } = shapeNodeSockets();
  return { id, kind: "shape", name, x, y, inputs, outputs, payload: { layerId } };
}

/** Build a "value" node (constant number source). */
export function createValueGraphNode(id: string, x: number, y: number, value = 1): GraphNode {
  return {
    id,
    kind: "value",
    name: "Value",
    x,
    y,
    inputs: [],
    outputs: [{ id: "value", type: NUMBER_SOCKET_TYPE, label: "Value" }],
    payload: { value },
  };
}

/** Build a "math" node (a ⊕ b → result). */
export function createMathGraphNode(id: string, x: number, y: number, op: MathOp = "add"): GraphNode {
  return {
    id,
    kind: "math",
    name: MATH_OP_LABELS[op],
    x,
    y,
    inputs: [
      { id: "a", type: NUMBER_SOCKET_TYPE, label: "A" },
      { id: "b", type: NUMBER_SOCKET_TYPE, label: "B" },
    ],
    outputs: [{ id: "result", type: NUMBER_SOCKET_TYPE, label: "Result" }],
    payload: { op },
  };
}

/** Rebuild a node's socket lists + kind-derived fields from its kind +
 *  payload (the codec's parse-time path — sockets are NEVER persisted;
 *  they derive from this registry so new animatable properties appear in
 *  old documents automatically). Returns null for unknown kinds. */
export function rebuildNodeSockets(node: GraphNode): GraphNode | null {
  // BUILDER kinds (the application builder's registry): sockets derive
  // from the builder kind catalog exactly like the graphics kinds below.
  if (builderKindOf(node.kind)) {
    const { inputs, outputs } = builderSocketsOf(node.kind);
    return { ...node, inputs, outputs };
  }
  if (node.kind === "shape") {
    const { inputs, outputs } = shapeNodeSockets();
    return { ...node, inputs, outputs };
  }
  if (node.kind === "value") {
    return {
      ...node,
      inputs: [],
      outputs: [{ id: "value", type: NUMBER_SOCKET_TYPE, label: "Value" }],
    };
  }
  if (node.kind === "math") {
    const op = isMathOp(String(node.payload.op)) ? (node.payload.op as MathOp) : "add";
    return {
      ...node,
      name: node.name.length > 0 ? node.name : MATH_OP_LABELS[op],
      inputs: [
        { id: "a", type: NUMBER_SOCKET_TYPE, label: "A" },
        { id: "b", type: NUMBER_SOCKET_TYPE, label: "B" },
      ],
      outputs: [{ id: "result", type: NUMBER_SOCKET_TYPE, label: "Result" }],
      payload: { ...node.payload, op },
    };
  }
  return null;
}

/** The app's node kind labels (UI + naming). */
export const NODE_KIND_LABELS: Record<string, string> = {
  shape: "Shape",
  value: "Value",
  math: "Math",
};

/** Authorable (user-creatable / user-removable) node kinds — "shape" nodes
 *  are DERIVED (they follow their layers, like item tracks). */
export const AUTHORABLE_NODE_KINDS = ["value", "math"] as const;
