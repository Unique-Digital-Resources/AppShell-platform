"use client";

/**
 * Documentation page route (`/documentation`) — thin mount host.
 *
 * NOTE the route is `/documentation` (NOT `/docs`): the preview gateway's
 * WAF blocks the bare `/docs` path with 405, so the site uses the long
 * spelling everywhere (nav, links, this route).
 *
 * This is a mount shim required by the Next.js runtime; everything rendered
 * inside is vanilla TypeScript assembled by `targets/web/bootstrap.ts`
 * (`mountDocsView`): the website documentation page — marked COMING SOON,
 * pointing at the four specification documents that ship inside the source
 * archive today.
 *
 * Architecture position: website frontend host (spec: website/frontend).
 * The real UI lives in website/, shared/ and targets/.
 */

import { useEffect, useRef } from "react";
import { mountDocsView } from "@targets/web/bootstrap";

export default function Page() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountDocsView(host);
  }, []);

  return <div id="website-host" ref={hostRef} />;
}
