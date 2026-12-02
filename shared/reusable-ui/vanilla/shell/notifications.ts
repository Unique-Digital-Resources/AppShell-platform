/**
 * Reusable UI (vanilla) — Notification Center (the status-bar bell)
 * ==================================================================
 * The shell's notifications + logs surface: a bell button in the status
 * footer (with the unread badge) opening a popover that lists the recent
 * notifications (level glyph, title, message, source + relative time) and
 * — on the Logs toggle — the log tail. The popover is SMART-POSITIONED with
 * the same discipline as the dock context menu (mounted hidden, measured,
 * then placed viewport-clamped at the bell — never clipped, never
 * overflowing). Backed by the ShellContext's {@link NotificationFeed} (the
 * app engine's NotificationService/LogService through the UI Manager);
 * omitting the feed hides the whole surface.
 *
 * Architecture position: shared/reusable-ui/vanilla/shell (presentation).
 * Spec: docs/02-formal-architecture-specification.md §8.4; docs/04 §12.
 */

import type { NotificationFeed, ShellLogRecord, ShellNotification } from "../contracts";
import { h } from "./dom";

/** How many rows each list renders at most. */
const MAX_ROWS = 60;

const BELL_SVG =
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>` +
  `<path d="M13.7 21a2 2 0 0 1-3.4 0"/>` +
  `</svg>`;

const LEVEL_GLYPH: Readonly<Record<ShellNotification["level"], string>> = {
  info: "●",
  success: "✓",
  warning: "▲",
  error: "✕",
};

const LOG_GLYPH: Readonly<Record<ShellLogRecord["level"], string>> = {
  debug: "·",
  info: "●",
  warn: "▲",
  error: "✕",
};

/** Compact relative time ("now", "3m", "2h", "14:05"). */
function timeLabel(timestamp: number): string {
  const delta = Math.max(0, Date.now() - timestamp);
  if (delta < 45_000) return "now";
  if (delta < 3_600_000) return `${Math.round(delta / 60_000)}m`;
  if (delta < 86_400_000) return `${Math.round(delta / 3_600_000)}h`;
  const d = new Date(timestamp);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Mounts the bell + popover into `host` (the status footer's start cluster).
 * Returns a dispose function removing everything again.
 */
export function mountNotificationCenter(feed: NotificationFeed, host: HTMLElement): () => void {
  const bell = document.createElement("button");
  bell.className = "snc-bell";
  bell.type = "button";
  bell.title = "Notifications";
  bell.setAttribute("aria-label", "Notifications");
  bell.setAttribute("aria-expanded", "false");
  bell.dataset.role = "notification-bell";
  const glyph = document.createElement("span");
  glyph.className = "snc-bell-glyph";
  glyph.innerHTML = BELL_SVG;
  const badge = document.createElement("span");
  badge.className = "snc-badge";
  badge.dataset.role = "notification-badge";
  bell.append(glyph, badge);

  let popover: HTMLElement | null = null;
  let showLogs = false;
  /** The open-scoped listeners (set while the popover is open). */
  let onDocPointer: ((event: Event) => void) | null = null;
  let onKey: ((event: KeyboardEvent) => void) | null = null;
  let onWheel: ((event: WheelEvent) => void) | null = null;
  let onResize: (() => void) | null = null;

  const closePopover = (): void => {
    if (onDocPointer) document.removeEventListener("pointerdown", onDocPointer, true);
    if (onKey) document.removeEventListener("keydown", onKey, true);
    if (onWheel) document.removeEventListener("wheel", onWheel, { capture: true } as EventListenerOptions);
    if (onResize) window.removeEventListener("resize", onResize);
    onDocPointer = null;
    onKey = null;
    onWheel = null;
    onResize = null;
    popover?.remove();
    popover = null;
    bell.classList.remove("is-open");
    bell.setAttribute("aria-expanded", "false");
  };

  const rowOf = (note: ShellNotification): HTMLElement => {
    const body = h("div", "snc-row-body", h("span", "snc-row-title", note.title));
    if (note.message) body.append(h("span", "snc-row-message", note.message));
    body.append(h("span", "snc-row-meta", `${note.source} · ${timeLabel(note.timestamp)}`));
    return h("div", `snc-row snc-${note.level}`, h("span", "snc-glyph", LEVEL_GLYPH[note.level]), body);
  };

  const logRowOf = (record: ShellLogRecord): HTMLElement => {
    const body = h("div", "snc-row-body", h("span", "snc-row-title", record.message));
    body.append(h("span", "snc-row-meta", `${record.source} · ${record.category} · ${timeLabel(record.timestamp)}`));
    return h("div", `snc-row snc-log-${record.level}`, h("span", "snc-glyph", LOG_GLYPH[record.level]), body);
  };

  const renderPopover = (): void => {
    if (!popover) return;
    const notifications = feed.notifications().slice(0, MAX_ROWS);
    const logs = feed.logs().slice(0, MAX_ROWS);

    const list = h("div", "snc-list");
    if (!showLogs) {
      if (notifications.length === 0) {
        list.append(h("div", "snc-empty", "No notifications — quiet so far."));
      }
      for (const note of notifications) list.append(rowOf(note));
    } else {
      if (logs.length === 0) {
        list.append(h("div", "snc-empty", "No log records yet."));
      }
      for (const record of logs) list.append(logRowOf(record));
    }

    const clearBtn = h("button", "snc-clear", showLogs ? "Clear logs" : "Clear all");
    clearBtn.type = "button";
    clearBtn.addEventListener("click", () => {
      if (showLogs) feed.clearLogs();
      else feed.clearNotifications();
    });

    const logsToggle = h("button", "snc-logs-toggle", showLogs ? "◂ Notifications" : "Logs ▸");
    logsToggle.type = "button";
    logsToggle.addEventListener("click", () => {
      showLogs = !showLogs;
      renderPopover();
    });

    const counts = h("span", "snc-count", showLogs ? `${logs.length} records` : `${notifications.length} shown`);

    popover.replaceChildren();
    popover.append(
      h(
        "div",
        "snc-head",
        h("span", "snc-title", showLogs ? "Activity log" : "Notifications"),
        counts,
        logsToggle,
        clearBtn,
      ),
      list,
    );
  };

  const openPopover = (): void => {
    if (popover) {
      closePopover();
      return;
    }
    feed.markAllSeen();
    popover = h("div", "snc-pop");
    popover.dataset.role = "notification-center";
    popover.setAttribute("role", "dialog");
    popover.setAttribute("aria-label", "Notification center");
    // SMART POSITIONING (context-menu parity): mount hidden, render the
    // content, MEASURE, then place — the popover is anchored to the bell
    // (left edge aligned, opening upward — the bell lives in the status
    // footer) and viewport-CLAMPED on both axes like the dock context menu,
    // so it never clips regardless of the bell's position, the viewport's
    // size, or the feed's length (the list keeps its own scroll).
    popover.style.position = "fixed";
    popover.style.visibility = "hidden";
    document.body.append(popover);
    renderPopover();
    const rect = bell.getBoundingClientRect();
    const w = popover.offsetWidth;
    const hgt = popover.offsetHeight;
    let left = rect.left; // anchor to the bell's left edge
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    let top = rect.top - hgt - 6; // prefer opening upward, gap above the bell
    if (top < 8) top = 8;
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
    popover.style.visibility = "";
    bell.classList.add("is-open");
    bell.setAttribute("aria-expanded", "true");

    onDocPointer = (event: Event): void => {
      if (!popover) return;
      if (event.target instanceof Node && popover.contains(event.target)) return;
      if (event.target instanceof Node && bell.contains(event.target)) return;
      closePopover();
    };
    document.addEventListener("pointerdown", onDocPointer, true);
    // scrolling (or resizing) OUTSIDE the popover dismisses it — the same
    // discipline as the context menu; the notification LIST's own scroll
    // never dismisses (wheel inside the popover is ignored)
    onWheel = (event: WheelEvent): void => {
      if (!popover) return;
      if (event.target instanceof Node && popover.contains(event.target)) return;
      closePopover();
    };
    document.addEventListener("wheel", onWheel, { capture: true, passive: true });
    onResize = (): void => closePopover();
    window.addEventListener("resize", onResize);
    onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") closePopover();
    };
    document.addEventListener("keydown", onKey, true);
  };

  const update = (): void => {
    const unread = feed.unreadCount();
    badge.textContent = unread > 0 ? String(Math.min(unread, 99)) : "";
    badge.classList.toggle("has-unread", unread > 0);
    bell.classList.toggle("has-unread", unread > 0);
    if (popover) renderPopover();
  };

  bell.addEventListener("click", openPopover);

  const unsubscribe = feed.onFeedChange(update);
  update();
  host.append(bell);

  return () => {
    unsubscribe();
    closePopover();
    bell.remove();
  };
}
