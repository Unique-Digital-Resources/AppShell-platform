/**
 * Reusable UI (vanilla) — Effects-Stack Panel Context
 * =====================================================
 *
 * The UI Integration Contract for the reusable effects-stack panel (the
 * Blender-modifier-panel / Inkscape-path-effect style stack editor). The
 * panel is DOMAIN-AGNOSTIC: it renders whatever effect kinds the host
 * application describes through {@link EffectKindDescriptor} and routes
 * every user intent back through {@link EffectsPanelContext.runCommand} —
 * it never imports a domain foundation (the 3D modifier stack and the 2D
 * vector effect stack are two hosts of the same component).
 *
 * Command ids the panel issues (all prefixed with `commandPrefix`):
 *   - `.add`          { kind }                        — add an effect
 *   - `.toggle`       { subjectId, effectId }         — enable/disable
 *   - `.apply`        { subjectId, effectId }         — flatten permanently
 *   - `.remove`       { subjectId, effectId }         — remove from the stack
 *   - `.set-expanded` { subjectId, effectId, expanded } — collapse/expand card
 *   - `.set-params`   { subjectId, effectId, params } — merge numeric params
 *   - `.move`         { subjectId, effectId, toIndex } — reorder the stack
 *
 * Architecture position: shared/reusable-ui/vanilla/effects (contract only).
 * Spec: docs/02-formal-architecture-specification.md §8.2, §14.3, §18.
 */

/** One numeric parameter row of an effect card (label + input range hints). */
export interface EffectFieldSpec {
  /** Params-record key this field edits. */
  key: string;
  /** Human label of the field. */
  label: string;
  /** Soft minimum (number input + range slider hint). */
  min?: number;
  /** Soft maximum (number input + range slider hint). */
  max?: number;
  /** Input step (also the slider's granularity). */
  step?: number;
  /** Unit suffix shown in the field label (e.g. "°", "px"). */
  unit?: string;
}

/** One effect kind the host application contributes to the panel. */
export interface EffectKindDescriptor {
  /** Kind id (must match the EffectView.kind values it describes). */
  kind: string;
  /** Human label (the card title). */
  label: string;
  /** The card / menu glyph. */
  glyph: "array" | "fisheye";
  /** One-line human summary of a params record (the card's header line). */
  summary: (params: Record<string, number>) => string;
  /** The kind's numeric fields, in display order. */
  fields: EffectFieldSpec[];
}

/** The panel's read-only projection of one effect (rendered as one card). */
export interface EffectView {
  id: string;
  kind: string;
  enabled: boolean;
  expanded: boolean;
  /** Stack position (0 = first evaluated); used for reorder commands. */
  index: number;
  params: Record<string, number>;
}

/**
 * The effects-stack panel contract. The application implements it against
 * its own domain state (one source of truth); the component only consumes
 * it (dependency inversion, exactly like the board / scene-tree contexts).
 */
export interface EffectsPanelContext {
  /** Panel title (the header line, e.g. "Effects"). */
  readonly title: string;
  /** Command prefix for every intent the panel routes back, e.g.
   *  "scene3d.modifier" | "vector.effect". */
  readonly commandPrefix: string;
  /** The effect kinds the host offers (the Add menu + card descriptors). */
  readonly kinds: readonly EffectKindDescriptor[];
  /** The currently edited subject (the shape/object whose stack shows),
   *  or null when nothing is selected. */
  getSubject(): { id: string; label: string; typeLabel: string } | null;
  /** Notified when the subject (or its label) changed. */
  onSubjectChange(cb: () => void): () => void;
  /** The subject's effect stack, in stack order. */
  getEffects(): readonly EffectView[];
  /** Notified when the effect stack changed. */
  onEffectsChange(cb: () => void): () => void;
  /** Execute an application command by id (see the module header). */
  runCommand(commandId: string, data?: unknown): void;
}
