"use client";

/**
 * Roadmap page route (`/roadmap`) — thin mount host.
 *
 * This is a mount shim required by the Next.js runtime; everything rendered
 * inside is vanilla TypeScript assembled by `targets/web/bootstrap.ts`
 * (`mountRoadmapView`): the project roadmap — the pre-alpha status, the
 * Now → Next → Future phase timeline and every item tagged with the
 * project part it belongs to (App Engine, Domain Foundation, Domain
 * Engines, Reusable UI, API/MCP, AI Agents, Platforms, Website).
 *
 * Architecture position: website frontend host (spec: website/frontend).
 * The real UI lives in website/, shared/ and targets/.
 */

import { useEffect, useRef } from "react";
import { mountRoadmapView } from "@targets/web/bootstrap";

export default function Page() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountRoadmapView(host);
  }, []);

  return <div id="website-host" ref={hostRef} />;
}
