/**
 * Scene Language — public boundary
 * =================================
 * The AppShell scene language: a CSS-like, minimal-diff script format for
 * driving an application's headless tool API (create / edit / remove scene
 * elements, declaring ONLY modified values — defaults and unchanged values
 * are never written). This barrel is the package's whole public surface:
 * types, parser, engine (diff planner + minimal printer + profile manifest).
 *
 * The language is profile-agnostic — an application provides a SceneStore
 * (kind + property tables + change applier) and receives the identical
 * grammar and diff semantics as every other application.
 *
 * Architecture position: shared/scene-language (reusable, headless
 * AI/human harness language over the domain foundations).
 * Spec: the Applications API page on the website's Documentation page.
 */

export * from "./types";
export * from "./parser";
export {
  applySceneScript,
  printScene,
  describeSceneProfile,
  sceneValuesEqual,
  formatSceneValue,
  type SceneProfileManifest,
  type SceneKindManifest,
} from "./engine";
