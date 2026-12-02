/**
 * App Engine — Notification Service
 * ==================================
 * The runtime half of the observability pair: publishes user-facing
 * NOTIFICATION records (level, title, message, source, category, timestamp),
 * keeps a bounded recent list with unread tracking, and notifies
 * subscribers. The shell's notification center (status-bar bell + popover)
 * and any plugin consume this; domain engines and the website can publish
 * through the composition root's service instance.
 *
 * The MODEL (NotificationLevel, NotificationRecord) lives in the domain
 * foundation (src/observability) — this file is the behavior.
 *
 * Architecture position: shared/app-engine (reusable, headless runtime
 * infrastructure — the notifications stream of the app engine).
 * Spec: docs/02-formal-architecture-specification.md §4.1, §8.4.
 */

import type { NotificationLevel, NotificationRecord } from "@shared/domain-foundation";

/** How many recent records the ring keeps. */
const CAP = 200;

/** The record a publisher passes in (the service assigns id + timestamp). */
export interface NotificationInput {
  level: NotificationLevel;
  title: string;
  message?: string;
  source: string;
  category: string;
}

export class NotificationService {
  private records: NotificationRecord[] = [];
  private seenCount = 0;
  private seq = 0;
  private readonly listeners = new Set<() => void>();

  /** Publishes one notification (prepended; oldest dropped past the cap). */
  publish(input: NotificationInput): NotificationRecord {
    const record: NotificationRecord = {
      id: `n-${++this.seq}-${Date.now().toString(36)}`,
      level: input.level,
      title: input.title,
      message: input.message,
      source: input.source,
      category: input.category,
      timestamp: Date.now(),
    };
    this.records.unshift(record);
    if (this.records.length > CAP) this.records.length = CAP;
    for (const cb of [...this.listeners]) cb();
    return record;
  }

  /** The recent records, newest first. */
  all(): readonly NotificationRecord[] {
    return this.records;
  }

  /** Notifications published since the last markAllSeen (the bell badge). */
  unreadCount(): number {
    return Math.max(0, this.records.length - this.seenCount);
  }

  /** Marks every current record as seen (badge clears; records stay). */
  markAllSeen(): void {
    this.seenCount = this.records.length;
    for (const cb of [...this.listeners]) cb();
  }

  /** Drops every record. */
  clear(): void {
    this.records = [];
    this.seenCount = 0;
    for (const cb of [...this.listeners]) cb();
  }

  /** Subscribes to any change (publish / seen / clear). Returns unsubscriber. */
  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }
}
