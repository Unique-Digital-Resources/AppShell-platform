/**
 * Domain Foundation — Filtering Utility (named-slot FilterSet)
 * ============================================================
 *
 * A generic, reusable named-slot filtering utility: a FilterSet holds a set
 * of registered filter slots (stable key + human label + activity test +
 * matcher) and one current value per slot, and combines the ACTIVE slots
 * with AND semantics over arbitrary item lists. Usable by any system —
 * layer lists, command palettes, tables, timelines — without knowing
 * anything about the items beyond the matchers the caller registers.
 *
 * Pure data holder: no DOM, no events, no side effects. Values are stored
 * verbatim (even "inactive" ones) so UI state can round-trip untouched.
 *
 * Architecture position: shared/domain-foundation (reusable, headless domain structures).
 * Spec: docs/02-formal-architecture-specification.md §4.2.
 */

/** A filter slot value. null/undefined-ish means "inactive". */
export type FilterValue = string | number | boolean | null;

export interface FilterDefinition<T> {
  /** Stable slot key, e.g. "type". */
  key: string;
  /** Human label for UI surfaces. */
  label: string;
  /** Does this value activate the filter? (null / "" / false → inactive.) */
  isActive: (value: FilterValue) => boolean;
  /** Match an item against the active value. Only consulted while active. */
  match: (item: T, value: FilterValue) => boolean;
}

/** Case-insensitive substring test (both sides trimmed). */
export function textContains(text: string, query: string): boolean {
  return text.trim().toLowerCase().includes(query.trim().toLowerCase());
}

/**
 * A set of named filter slots over items of type T. An item matches when
 * EVERY active slot matches (AND semantics). Pure data holder — no DOM.
 */
export class FilterSet<T> {
  private readonly definitions = new Map<string, FilterDefinition<T>>();
  private readonly values = new Map<string, FilterValue>();

  constructor(defs: Iterable<FilterDefinition<T>>) {
    for (const def of defs) {
      if (this.definitions.has(def.key)) {
        throw new Error(`FilterSet: duplicate filter slot key "${def.key}"`);
      }
      this.definitions.set(def.key, def);
    }
  }

  /** The registered definition for `key`. Throws on unknown key. */
  private require(key: string): FilterDefinition<T> {
    const def = this.definitions.get(key);
    if (def === undefined) {
      throw new Error(`FilterSet: unknown filter slot key "${key}"`);
    }
    return def;
  }

  /** All registered slot keys, in registration order. */
  keys(): string[] {
    return [...this.definitions.keys()];
  }

  /** Slot label (throws on unknown key). */
  label(key: string): string {
    return this.require(key).label;
  }

  /** Set a slot's value (throws on unknown key). */
  setValue(key: string, value: FilterValue): void {
    this.require(key);
    this.values.set(key, value);
  }

  /** Current slot value (null when never set). Throws on unknown key. */
  getValue(key: string): FilterValue {
    this.require(key);
    return this.values.get(key) ?? null;
  }

  /** Deactivate one slot (value → null). Throws on unknown key, like the other keyed accessors. */
  clear(key: string): void {
    this.require(key);
    this.values.set(key, null);
  }

  /** Deactivate all slots. */
  clearAll(): void {
    this.values.clear();
  }

  /** Keys of currently active slots, in registration order. */
  get activeKeys(): string[] {
    const active: string[] = [];
    for (const def of this.definitions.values()) {
      if (def.isActive(this.values.get(def.key) ?? null)) active.push(def.key);
    }
    return active;
  }

  /** True when no slot is active. */
  get isEmpty(): boolean {
    return this.activeKeys.length === 0;
  }

  /** AND-combine all active slots. */
  matches(item: T): boolean {
    for (const def of this.definitions.values()) {
      const value = this.values.get(def.key) ?? null;
      if (!def.isActive(value)) continue;
      if (!def.match(item, value)) return false;
    }
    return true;
  }

  /** `matches` mapped over an array (order preserved). */
  filter(items: readonly T[]): T[] {
    return items.filter((item) => this.matches(item));
  }

  /** Human-readable "Label: value" strings for active slots (for toasts/headers). */
  describe(): string[] {
    const lines: string[] = [];
    for (const def of this.definitions.values()) {
      const value = this.values.get(def.key) ?? null;
      if (!def.isActive(value)) continue;
      lines.push(`${def.label}: ${String(value)}`);
    }
    return lines;
  }
}
