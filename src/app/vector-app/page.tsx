"use client";

/**
 * Vector studio page route (`/vector-app`) — thin mount host.
 *
 * This is a mount shim required by the Next.js runtime; everything rendered
 * inside is vanilla TypeScript assembled by `targets/web/bootstrap.ts`
 * (`mountApplicationView`): the FOCUSED VECTOR docking workspace — exactly
 * two docks (the vector board + the vector tools strip) — over the same
 * app engine, docking shell, theming and contextual command system as the
 * graphics editor (its own persisted document; see
 * application/vector-app/vector-config.ts).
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
    return mountApplicationView(host, "vector");
  }, []);

  return <div id="app-host" ref={hostRef} />;
}
