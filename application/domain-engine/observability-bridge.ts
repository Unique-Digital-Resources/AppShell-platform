/**
 * Domain Engine — Observability Bridge
 * =====================================
 * The domain-engine side of the notification + log systems: it bridges the
 * app engine's EVENT BUS into the observability services — every transient
 * toast becomes a logged line AND a kept notification (the notification
 * center doubles as the feedback history), settings changes are logged,
 * and the bridge itself logs its attach/detach lifecycle. Returns its
 * detacher for the composition's dispose chain.
 *
 * Architecture position: application/domain-engine (the composition glue
 * between the app engine's event stream and its observability services).
 * Spec: docs/02-formal-architecture-specification.md §8.4; docs/04 §12.
 */

import type { AppEngine, LogService, NotificationService } from "@shared/app-engine";

/** Attaches the bridge; returns the detacher (unsubscribes everything). */
export function attachObservabilityBridge(
  engine: AppEngine,
  notifications: NotificationService,
  logs: LogService,
): () => void {
  const subscriptionIds: number[] = [];

  // transient toasts are kept: the notification center doubles as the
  // feedback history (each toast = one info notification + one log line)
  subscriptionIds.push(
    engine.eventBus.subscribe("app.toast", (event) => {
      const payload = event.payload as { label?: string; mode?: string };
      const label = payload?.label ?? "";
      if (!label) return;
      logs.info("commands", "engine:toast", `toast: ${label}`);
      notifications.publish({
        level: "info",
        title: label,
        source: "engine:toast",
        category: "feedback",
      });
    }),
  );

  subscriptionIds.push(
    engine.eventBus.subscribe("app.settings.changed", () => {
      logs.debug("settings", "observability-bridge", "settings changed — theme re-applied");
    }),
  );

  logs.info("engine", "observability-bridge", "attached (toast + settings events bridged)");

  return () => {
    for (const id of subscriptionIds) engine.eventBus.unsubscribe(id);
    subscriptionIds.length = 0;
    logs.info("engine", "observability-bridge", "detached");
  };
}
