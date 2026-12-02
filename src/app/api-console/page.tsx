"use client";

/**
 * API Console page route (`/api-console`) — thin mount host.
 *
 * This is a mount shim required by the Next.js runtime; everything rendered
 * inside is vanilla TypeScript assembled by `targets/web/bootstrap.ts`
 * (`mountApiConsoleView`): the website API Console page — the headless
 * Applications API stack (app-engine API → domain-foundation APIs → the
 * app's tool upper API) driven live from the browser through the CSS-like
 * scene language.
 *
 * Architecture position: website frontend host (spec: website/frontend).
 * The real UI lives in website/, shared/ and targets/.
 */

import { useEffect, useRef } from "react";
import { mountApiConsoleView } from "@targets/web/bootstrap";

export default function Page() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountApiConsoleView(host);
  }, []);

  return <div id="website-host" ref={hostRef} />;
}
