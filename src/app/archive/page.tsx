"use client";

/**
 * ARCHIVE page route (`/archive`) — thin mount host for the ORIGINAL
 * first-design home page.
 *
 * This is a mount shim required by the Next.js runtime; everything rendered
 * inside is vanilla TypeScript assembled by `targets/web/bootstrap.ts`
 * (`mountLegacyHomeView` → website/frontend/legacy-home/): the archived
 * landing-page design, kept mounted as a historical reference after the
 * home page was redesigned (route `/`).
 *
 * Architecture position: website frontend host (spec: website/frontend).
 * The real UI lives in website/, shared/ and targets/.
 */

import { useEffect, useRef } from "react";
import { mountLegacyHomeView } from "@targets/web/bootstrap";

export default function Page() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountLegacyHomeView(host);
  }, []);

  return <div id="website-host" ref={hostRef} />;
}
