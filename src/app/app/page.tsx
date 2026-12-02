"use client";

/**
 * LEGACY application page route (`/app`) — a permanent redirect.
 *
 * Every application now has its own NAMED route (`/graphics-app`,
 * `/teams-app`); the old shared `/app` mount (and its `?app=` query deep
 * links) redirects to the persisted (or the default) application's route
 * via `mountLegacyAppRedirect` in `targets/web/bootstrap.ts`.
 *
 * Architecture position: application frontend host (spec:
 * application/frontend). The real UI lives in application/, shared/ and
 * targets/.
 */

import { useEffect, useRef } from "react";
import { mountLegacyAppRedirect } from "@targets/web/bootstrap";

export default function Page() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountLegacyAppRedirect(host);
  }, []);

  return <div id="app-host" ref={hostRef} />;
}
