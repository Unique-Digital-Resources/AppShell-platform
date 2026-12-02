"use client";

/**
 * Website home page route (`/`) — thin mount host.
 *
 * This is a mount shim required by the Next.js runtime; everything rendered
 * inside is vanilla TypeScript assembled by `targets/web/bootstrap.ts`
 * (`mountWebsiteView`). The home page contains the "Open Application" card,
 * which navigates to the application page at `/app`.
 *
 * Architecture position: website frontend host (spec: website/frontend).
 * The real UI lives in website/, application/, shared/ and targets/.
 */

import { useEffect, useRef } from "react";
import { mountWebsiteView } from "@targets/web/bootstrap";

export default function Page() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountWebsiteView(host);
  }, []);

  return <div id="website-host" ref={hostRef} />;
}
