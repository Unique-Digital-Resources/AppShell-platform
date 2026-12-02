"use client";

/**
 * Components gallery page route (`/components`) — thin mount host.
 *
 * This is a mount shim required by the Next.js runtime; everything rendered
 * inside is vanilla TypeScript assembled by `targets/web/bootstrap.ts`
 * (`mountComponentsView`): the reusable-components gallery — every
 * component of the shared vanilla UI kit as a LIVE, interactive demo
 * (master-detail: family-grouped list | preview + caption), running on
 * canned data and following the site theme.
 *
 * Architecture position: website frontend host (spec: website/frontend).
 * The real UI lives in website/, shared/ and targets/.
 */

import { useEffect, useRef } from "react";
import { mountComponentsView } from "@targets/web/bootstrap";

export default function Page() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountComponentsView(host);
  }, []);

  return <div id="website-host" ref={hostRef} />;
}
