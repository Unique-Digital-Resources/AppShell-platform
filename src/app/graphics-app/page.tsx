"use client";

/**
 * Graphics application page route (`/graphics-app`) — thin mount host.
 *
 * This is a mount shim required by the Next.js runtime; everything rendered
 * inside is vanilla TypeScript assembled by `targets/web/bootstrap.ts`
 * (`mountApplicationView`): the GRAPHICS EDITOR docking workspace — board,
 * track editor, layers, node graph and the color system — over the shared
 * app engine and shell. The "← Website" affordances navigate back to the
 * home page at `/`; the Application menu navigates to `/teams-app`.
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
    return mountApplicationView(host, "graphics");
  }, []);

  return <div id="app-host" ref={hostRef} />;
}
