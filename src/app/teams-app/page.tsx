"use client";

/**
 * Team application page route (`/teams-app`) — thin mount host.
 *
 * This is a mount shim required by the Next.js runtime; everything rendered
 * inside is vanilla TypeScript assembled by `targets/web/bootstrap.ts`
 * (`mountApplicationView`): the TEAM-USERS-TASKS docking workspace — kanban,
 * gantt, period calendar, the circular world map + geo lists and the
 * spreadsheet editors — over the same shared app engine and shell as the
 * graphics app. The "← Website" affordances navigate back to the home page
 * at `/`; the Application menu navigates to `/graphics-app`.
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
    return mountApplicationView(host, "team");
  }, []);

  return <div id="app-host" ref={hostRef} />;
}
