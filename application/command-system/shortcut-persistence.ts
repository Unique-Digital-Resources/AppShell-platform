/**
 * Application Command System — Shortcut Persistence
 * ====================================================
 * User-rebound keyboard shortcuts persist as a JSON map under the
 * `shortcuts.bindings` setting key: `{ commandId: chord }` — a command
 * mapped to `""` has its default cleared; commands absent from the map run
 * their registered default. Applied at boot AFTER command registration
 * bound the defaults; re-written by the UI Manager whenever a binding
 * changes (the Shortcuts settings tab is the only writer).
 *
 * Architecture position: application/command-system (shared application
 * commands; docs/02 §8.5 Shortcut Architecture).
 */

import {
  chordEquals,
  chordToString,
  parseChord,
  type AppEngine,
  type ShortcutRegistry,
} from "@shared/app-engine";
import type { Settings } from "./settings-schema";

/** Apply the persisted shortcut overrides at boot (after command
 *  registration bound every default). Corrupt payloads are ignored — the
 *  defaults keep running. */
export function applyPersistedShortcutBindings(
  shortcuts: ShortcutRegistry,
  settings: Settings,
): void {
  let parsed: Record<string, string> | null = null;
  try {
    const raw = settings.get("shortcuts.bindings", "");
    if (raw) {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        parsed = {};
        for (const [commandId, chord] of Object.entries(obj)) {
          if (typeof chord === "string") parsed[commandId] = chord;
        }
      }
    }
  } catch {
    parsed = null;
  }
  if (parsed == null) return;
  for (const [commandId, chord] of Object.entries(parsed)) {
    shortcuts.unbindCommand(commandId);
    if (chord !== "") shortcuts.bind(chord, commandId);
  }
}

/** Serialize the CURRENT bindings that differ from their commands'
 *  registered defaults into the `shortcuts.bindings` setting (a command
 *  with no default but a custom chord, or a default displaced/replaced/
 *  cleared, is an override). */
export function persistShortcutBindings(
  engine: AppEngine,
  shortcuts: ShortcutRegistry,
  settings: Settings,
): void {
  const overrides: Record<string, string> = {};
  for (const def of engine.commandRegistry.all()) {
    const bindings = shortcuts.bindingsFor(def.id);
    const defaultChord = def.defaultShortcut ? parseChord(def.defaultShortcut) : null;
    if (defaultChord == null) {
      if (bindings.length > 0) overrides[def.id] = chordToString(bindings[0].chord);
      continue;
    }
    const isDefault =
      bindings.length === 1 && chordEquals(bindings[0].chord, defaultChord);
    if (!isDefault) {
      overrides[def.id] = bindings.length > 0 ? chordToString(bindings[0].chord) : "";
    }
  }
  settings.set("shortcuts.bindings", Object.keys(overrides).length > 0 ? JSON.stringify(overrides) : "");
}
