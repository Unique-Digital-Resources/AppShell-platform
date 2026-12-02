"use client";

/**
 * Application Builder page route (`/builder-app`) — thin mount host.
 *
 * This is a mount shim required by the Next.js runtime; everything rendered
 * inside is vanilla TypeScript assembled by `targets/web/bootstrap.ts`
 * (`mountApplicationView`): the FOCUSED APPLICATION BUILDER docking
 * workspace — exactly three docks (the Application Graph over the builder's
 * own node kinds, the Node Palette and the Node Inspector) — over the same
 * app engine, docking shell, theming and contextual command system as the
 * graphics editor (its own persisted document + starter graph; see
 * application/builder-app/builder-config.ts).
 *
 * Architecture position: application frontend host (spec:
 * application/frontend). The real UI lives in application/, shared/ and
 * targets/.
 */

import { useEffect, useRef } from "react";
import { mountApplicationView } from "@targets/web/bootstrap";

export default function Page() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountApplicationView(host, "builder");
  }, []);

  return <div id="app-host" ref={hostRef} />;
}
