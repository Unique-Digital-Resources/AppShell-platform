/**
 * Application Domain Engine — Canvas-2D Board Seed
 * ==================================================
 * Builds the default board the application boots with. The seed is pure
 * domain data (a `BoardState` value) — it contains no UI, DOM, or engine
 * references so it can be used by any composition (web, headless, tests).
 *
 * Mirrors the source component's playground demo scene
 * (ui-components-clone/src/components/board/board-playground.tsx): three
 * shapes around the origin —
 *
 *   sh1  rect      (-120, -40)  120×90   #D9FF66
 *   sh2  circle    ( 60,  -60)  100×100  #B9A0FF
 *   sh3  triangle  (-40,   80)  110×100  #8FE3A5
 *
 * — with an identity view ({0, 0, 1}), DEFAULT_BOARD_SETTINGS, an empty
 * selection, and nextId 3. Ids are issued deterministically by running the
 * model factory (`createShape`) against a SCRATCH state, so the seed never
 * touches the counter of the state it returns (which is set from the scratch
 * counter afterwards).
 *
 * Architecture position: application/domain-engine (application-specific systems).
 * Spec: docs/02-formal-architecture-specification.md §5.1 (Domain Engine owns
 * application-specific data models).
 */

import {
  createBoardState,
  createShape,
  type BoardState,
} from "@shared/domain-foundation";

/** Build the default seed board (3 shapes: rect + circle + triangle). */
export function createSeedBoard(): BoardState {
  // Scratch state — exists only to issue sh1..sh3 in creation order.
  const scratch = createBoardState();
  const rect = createShape(scratch, "rect", -120, -40, 120, 90, 0, "#D9FF66");
  const circle = createShape(scratch, "circle", 60, -60, 100, 100, 0, "#B9A0FF");
  const triangle = createShape(scratch, "triangle", -40, 80, 110, 100, 0, "#8FE3A5");

  const state = createBoardState();
  state.items.push(rect, circle, triangle);
  state.nextId = scratch.nextId; // 3 — past every issued id
  return state;
}
