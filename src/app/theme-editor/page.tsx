"use client";

/**
 * Theme editor page route (`/theme-editor`) — thin mount host.
 *
 * This is a mount shim required by the Next.js runtime; everything rendered
 * inside is vanilla TypeScript assembled by `targets/web/bootstrap.ts`
 * (`mountThemeEditorView`): the daisyUI-style theme editor — theme select
 * list | design-token categories | live non-interactive previews of the
 * reusable components — editing the SAME theme registry and persistence the
 * applications use.
 *
 * Architecture position: website frontend host (spec: website/frontend).
 * The real UI lives in website/, shared/ and targets/.
 */

import { useEffect, useRef } from "react";
import { mountThemeEditorView } from "@targets/web/bootstrap";

export default function Page() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountThemeEditorView(host);
  }, []);

  return <div id="website-host" ref={hostRef} />;
}
