/**
 * App Engine — Plugin System
 * ===========================
 * The runtime plugin registry: plugins register with an id/name/version +
 * optional SETTINGS (declarative definitions the settings panel's Plugins
 * tab renders as the plugin's own collapsible box), get activated with a
 * {@link PluginContext} (notifications, logs, events, their own persisted
 * settings) and can be deactivated again. Enable state and settings values
 * persist through the given StorageBackend (the platform storage — the
 * web backend writes `appshell:plugins`).
 *
 * Plugins are pure runtime extensions: they never become dependencies of
 * the engines — they only OBSERVE (events, settings) and PUBLISH
 * (notifications, logs). The built-in UI accessibility plugin
 * (shared/reusable-ui/vanilla/plugins/ui-accessibility.ts) is the
 * reference implementation: it watches the live theme tokens, computes
 * color-contrast findings and publishes notifications.
 *
 * Architecture position: shared/app-engine (reusable, headless runtime
 * infrastructure — the plugin lifecycle).
 * Spec: docs/02-formal-architecture-specification.md §4.1, §8.6.
 */

import type { StorageBackend } from "./persistence";
import type { EventBus } from "./events";
import type { NotificationService } from "./notifications";
import type { LogService } from "./logging";

/** One plugin setting (the settings panel renders these as rows in the
 *  plugin's collapsible box; type drives the control). */
export interface PluginSettingDefinition {
  /** Setting key — resolved as `plugins.<pluginId>.<key>` in storage. */
  key: string;
  label: string;
  description?: string;
  type: "bool" | "number" | "string" | "select";
  /** Default value (as a string; bools are "true"/"false"). */
  default: string;
  /** Select options (type "select"). */
  options?: string[];
}

/** The capability bundle a plugin receives on activation. */
export interface PluginContext {
  notifications: NotificationService;
  logs: LogService;
  events: EventBus;
  /** The plugin's OWN setting value (stored override or the default). */
  getSetting(key: string): string;
  /** Subscribes to one setting's changes; returns the unsubscriber. */
  onSettingChange(key: string, cb: (value: string) => void): () => void;
}

/** One plugin. `activate` receives the context; `deactivate` (optional)
 *  releases everything the plugin grabbed. */
export interface Plugin {
  id: string;
  name: string;
  version: string;
  description?: string;
  settings?: readonly PluginSettingDefinition[];
  activate(ctx: PluginContext): void;
  deactivate?(): void;
}

/** The persisted state: `{ pluginId: { enabled, settings } }`. */
interface PluginPersistedState {
  enabled: boolean;
  settings: Record<string, string>;
}

const STORAGE_KEY = "plugins";

/** The registry: registration + (de)activation + persisted enable state
 *  and settings values + change subscription (the Plugins settings tab
 *  re-renders through it). */
export class PluginRegistry {
  private readonly plugins = new Map<string, Plugin>();
  private readonly active = new Map<string, PluginContext>();
  private state: Record<string, PluginPersistedState> = {};
  private readonly listeners = new Set<() => void>();
  private seq = 0;

  constructor(
    private readonly deps: {
      notifications: NotificationService;
      logs: LogService;
      events: EventBus;
      storage: StorageBackend | null;
    },
  ) {
    this.load();
  }

  /* ---- persistence ---- */

  private load(): void {
    try {
      const raw = this.deps.storage?.load(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, PluginPersistedState>;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
      for (const [id, value] of Object.entries(parsed)) {
        if (!value || typeof value !== "object") continue;
        this.state[id] = {
          enabled: value.enabled !== false,
          settings: value.settings && typeof value.settings === "object" ? { ...value.settings } : {},
        };
      }
    } catch {
      /* corrupt payload — start fresh */
    }
  }

  private persist(): void {
    try {
      this.deps.storage?.save(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      /* storage unavailable — stays session-scoped */
    }
  }

  /* ---- registration ---- */

  /** Registers a plugin and activates it when enabled (default true). */
  register(plugin: Plugin): void {
    if (this.plugins.has(plugin.id)) return;
    this.plugins.set(plugin.id, plugin);
    if (this.isEnabled(plugin.id)) this.activate(plugin.id);
    this.notifyChange();
    this.deps.logs.info("plugins", "plugin-registry", `registered ${plugin.id} v${plugin.version}`);
  }

  /** Unregisters + deactivates a plugin. */
  unregister(id: string): void {
    this.deactivate(id);
    this.plugins.delete(id);
    this.notifyChange();
  }

  get(id: string): Plugin | null {
    return this.plugins.get(id) ?? null;
  }

  all(): readonly Plugin[] {
    return [...this.plugins.values()];
  }

  /** The ids of the currently ACTIVE plugins. */
  activeIds(): readonly string[] {
    return [...this.active.keys()];
  }

  isActive(id: string): boolean {
    return this.active.has(id);
  }

  /* ---- enable state ---- */

  isEnabled(id: string): boolean {
    return this.state[id]?.enabled !== false;
  }

  /** Enables/disables a plugin live (activates / deactivates + persists). */
  setEnabled(id: string, on: boolean): void {
    if (!this.plugins.has(id)) return;
    const entry = this.state[id] ?? { enabled: true, settings: {} };
    entry.enabled = on;
    this.state[id] = entry;
    this.persist();
    if (on) this.activate(id);
    else this.deactivate(id);
    this.notifyChange();
    this.deps.logs.info("plugins", "plugin-registry", `${on ? "enabled" : "disabled"} ${id}`);
  }

  /* ---- activation ---- */

  private activate(id: string): void {
    if (this.active.has(id)) return;
    const plugin = this.plugins.get(id);
    if (!plugin) return;
    const settingListeners = new Map<string, Set<(value: string) => void>>();
    const ctx: PluginContext = {
      notifications: this.deps.notifications,
      logs: this.deps.logs,
      events: this.deps.events,
      getSetting: (key) => {
        const stored = this.state[id]?.settings[key];
        const def = plugin.settings?.find((s) => s.key === key);
        return stored ?? def?.default ?? "";
      },
      onSettingChange: (key, cb) => {
        const set = settingListeners.get(key) ?? new Set();
        set.add(cb);
        settingListeners.set(key, set);
        return () => {
          set.delete(cb);
        };
      },
    };
    this.active.set(id, ctx);
    try {
      plugin.activate(ctx);
      this.deps.logs.info("plugins", "plugin-registry", `activated ${id}`);
    } catch (error) {
      this.active.delete(id);
      this.deps.logs.error(
        "plugins",
        "plugin-registry",
        `activation of ${id} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private deactivate(id: string): void {
    if (!this.active.has(id)) return;
    const plugin = this.plugins.get(id);
    this.active.delete(id);
    try {
      plugin?.deactivate?.();
    } catch (error) {
      this.deps.logs.error(
        "plugins",
        "plugin-registry",
        `deactivation of ${id} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Deactivates every active plugin (the application's dispose path). */
  deactivateAll(): void {
    for (const id of [...this.active.keys()]) this.deactivate(id);
  }

  /* ---- settings values ---- */

  /** One plugin setting's live value (stored override or default). */
  settingValue(pluginId: string, key: string): string {
    const plugin = this.plugins.get(pluginId);
    const stored = this.state[pluginId]?.settings[key];
    return stored ?? plugin?.settings?.find((s) => s.key === key)?.default ?? "";
  }

  /** Writes one plugin setting (persists + notifies the plugin live). */
  setSettingValue(pluginId: string, key: string, value: string): void {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) return;
    const entry = this.state[pluginId] ?? { enabled: true, settings: {} };
    entry.settings[key] = value;
    this.state[pluginId] = entry;
    this.persist();
    this.notifyChange();
    this.deps.logs.debug("plugins", "plugin-registry", `${pluginId}.${key} = ${value}`);
  }

  /* ---- subscription ---- */

  /** Subscribes to registry changes (register/enable/settings). */
  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private notifyChange(): void {
    for (const cb of [...this.listeners]) cb();
  }

  /** Debug counter (ids are stateless; retained for parity with siblings). */
  get revision(): number {
    return ++this.seq;
  }
}
