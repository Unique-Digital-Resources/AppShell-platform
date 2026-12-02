/**
 * Domain Foundation — Observability model (notifications + logs)
 * =============================================================
 * The pure, headless MODEL of the platform's observability surfaces: WHAT a
 * notification and a log record ARE (levels, fields, severity weighting) —
 * no services, no delivery, no UI. The app engine's NotificationService /
 * LogService (shared/app-engine/src/{notifications,logging}.ts) implement
 * the runtime behavior over these records; the shell renders them.
 *
 * Levels
 * ------
 * Notifications carry user-facing levels (info / success / warning / error);
 * logs carry developer-facing levels (debug / info / warn / error). Both
 * scales order strictly by `LEVEL_WEIGHT` so any consumer can filter.
 *
 * Architecture position: shared/domain-foundation (observability model).
 * Spec: docs/02-formal-architecture-specification.md §4.2; §8.4 (events).
 */

/** User-facing notification level. */
export type NotificationLevel = "info" | "success" | "warning" | "error";

/** Developer-facing log level. */
export type LogLevel = "debug" | "info" | "warn" | "error";

/** One notification record — something the user should see (the shell's
 *  notification center + toasts render these). */
export interface NotificationRecord {
  /** Stable unique id (service-assigned). */
  id: string;
  level: NotificationLevel;
  /** Short title ("Low color contrast"). */
  title: string;
  /** Optional longer message (the finding's detail). */
  message?: string;
  /** Which subsystem published it ("plugin:ui-accessibility"). */
  source: string;
  /** Coarse category ("accessibility", "engine", "document", …). */
  category: string;
  /** Unix epoch milliseconds. */
  timestamp: number;
}

/** One log record — a developer-facing trace line (the log view). */
export interface LogRecord {
  /** Stable unique id (service-assigned). */
  id: string;
  level: LogLevel;
  /** Coarse category ("commands", "settings", "plugins", …). */
  category: string;
  /** Which subsystem wrote it ("web-application", "board-engine", …). */
  source: string;
  message: string;
  timestamp: number;
}

/** Strict severity weights (higher = more severe) for filtering. */
export const LEVEL_WEIGHT: Readonly<Record<NotificationLevel | LogLevel, number>> = {
  debug: 10,
  info: 20,
  success: 20,
  warn: 40,
  warning: 40,
  error: 60,
};
