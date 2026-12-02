import { NextResponse } from "next/server";
import {
  applyAppshellRequest,
  getAppshellManifest,
  type AppshellRequest,
} from "@targets/web/appshell-api";

/**
 * The Applications API HTTP endpoint — `/api/appshell`.
 *
 *   GET  → the self-describing capability manifest (layering, grammar,
 *          apps, kinds, property tables, examples, usage — the discovery
 *          surface for AI agents and humans).
 *   POST → apply a scene script (or print the current scene): returns the
 *          per-statement report, the minimal printed scene, the serialized
 *          state and the recent log lines. Stateless by design — feed the
 *          response's `state` back as the next request's `base`.
 *
 * This is a thin Next.js host route; the service block itself lives in
 * targets/web (dependency direction: src/app → targets only).
 */

export async function GET() {
  return NextResponse.json(getAppshellManifest());
}

export async function POST(request: Request) {
  let body: AppshellRequest;
  try {
    body = (await request.json()) as AppshellRequest;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: "the body must be JSON: { app, scene, base?, action? } (see GET /api/appshell usage)",
      },
      { status: 400 },
    );
  }
  if (body.scene != null && typeof body.scene !== "string") {
    return NextResponse.json({ ok: false, error: "scene must be a string" }, { status: 400 });
  }
  if (body.base != null && typeof body.base !== "string") {
    return NextResponse.json({ ok: false, error: "base must be a string (the previous response's state)" }, { status: 400 });
  }
  const response = applyAppshellRequest(body);
  return NextResponse.json(response);
}
