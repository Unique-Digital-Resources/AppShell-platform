/**
 * App Engine — Log Service
 * =========================
 * The runtime half of the observability pair: bounded, in-memory structured
 * logging (level, category, source, message, timestamp) with subscription,
 * exposed to the application, the domain engines and the plugins. The shell
 * renders the tail through the notification center's log view.
 *
 * The MODEL (LogLevel, LogRecord) lives in the domain foundation
 * (src/observability) — this file is the behavior.
 *
 * Architecture position: shared/app-engine (reusable, headless runtime
 * infrastructure — the log stream of the app engine).
 * Spec: docs/02-formal-architecture-specification.md §4.1, §8.4.
 */

import type { LogRecord, LogLevel } from "@shared/domain-foundation";

/** How many records the ring buffer keeps. */
const CAP = 500;

export class LogService {
  private buffer: LogRecord[] = [];
  private seq = 0;
  private readonly listeners = new Set<() => void>();

  /** Writes one record (the level helpers call this). */
  log(level: LogLevel, category: string, source: string, message: string): void {
    const record: LogRecord = {
      id: `l-${++this.seq}-${Date.now().toString(36)}`,
      level,
      category,
      source,
      message,
      timestamp: Date.now(),
    };
    this.buffer.unshift(record);
    if (this.buffer.length > CAP) this.buffer.length = CAP;
    for (const cb of [...this.listeners]) cb();
  }

  debug(category: string, source: string, message: string): void {
    this.log("debug", category, source, message);
  }

  info(category: string, source: string, message: string): void {
    this.log("info", category, source, message);
  }

  warn(category: string, source: string, message: string): void {
    this.log("warn", category, source, message);
  }

  error(category: string, source: string, message: string): void {
    this.log("error", category, source, message);
  }

  /** The buffered records, newest first. */
  records(): readonly LogRecord[] {
    return this.buffer;
  }

  /** Drops every record. */
  clear(): void {
    this.buffer = [];
    for (const cb of [...this.listeners]) cb();
  }

  /** Subscribes to any change (log / clear). Returns unsubscriber. */
  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }
}
