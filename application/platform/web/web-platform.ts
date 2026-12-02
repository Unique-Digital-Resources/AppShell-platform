/**
 * Application Platform — Web Adapter
 * ====================================
 * Platform adapters implement capability contracts for a specific runtime;
 * the application core never touches browser APIs directly (Platform
 * Independence Rule). Everything platform-specific — storage, network
 * state, secure-context detection — is discovered here and handed to the
 * composition root as explicit capabilities.
 *
 * ```text
 * Domain / Application Request
 *           │
 *           ▼
 * Platform Capability Contract (StorageBackend, PlatformCapabilityInfo)
 *           │
 *           ▼
 * Platform Implementation (WebPlatformAdapter)
 *           │
 *           ▼
 * Browser API (localStorage, navigator, …)
 * ```
 *
 * `storage` is a `LocalStorageBackend`, which falls back to memory
 * internally when localStorage is unavailable (headless runs, SSR, private
 * modes) — so the same adapter works in browsers and under bun/node.
 *
 * Architecture position: application/platform/web (platform layer).
 * Spec: docs/02-formal-architecture-specification.md §6 (Platform and
 * Infrastructure Layer), §6.4 (Platform Independence Rule); docs/04 §3.3
 * Stage 4–5 (Platform Initialization).
 */

import { LocalStorageBackend, MemoryStorageBackend, type StorageBackend } from "@shared/app-engine";

/** A platform capability as presented to the application (discoverable,
 *  availability explicit — docs/02 §6.2). */
export interface PlatformCapabilityInfo {
  id: string;
  label: string;
  available: boolean;
}

export class WebPlatformAdapter {
  readonly storage: StorageBackend;

  constructor() {
    // LocalStorageBackend no-ops when localStorage is absent, so headless
    // runs (bun/node/SSR) get the memory backend instead — storage stays
    // functional everywhere (platform independence).
    this.storage = this.hasLocalStorage()
      ? new LocalStorageBackend()
      : new MemoryStorageBackend();
  }

  /** Detect the capabilities this web runtime provides (SSR-guarded). */
  capabilities(): PlatformCapabilityInfo[] {
    return [
      { id: "storage", label: "Persistent Storage (localStorage)", available: this.hasLocalStorage() },
      { id: "network", label: "Network (navigator.onLine)", available: this.isOnline() },
      { id: "secure-context", label: "Secure Context", available: this.isSecureContext() },
    ];
  }

  private hasLocalStorage(): boolean {
    try {
      return typeof globalThis !== "undefined" && "localStorage" in globalThis;
    } catch {
      return false;
    }
  }

  private isOnline(): boolean {
    try {
      return typeof navigator !== "undefined" && "onLine" in navigator
        ? navigator.onLine === true
        : false;
    } catch {
      return false;
    }
  }

  private isSecureContext(): boolean {
    try {
      return (
        typeof globalThis !== "undefined" &&
        Boolean((globalThis as { isSecureContext?: boolean }).isSecureContext)
      );
    } catch {
      return false;
    }
  }
}
