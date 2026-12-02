#!/usr/bin/env bun
/**
 * AppShell — the CLI layer over the Applications API
 * ====================================================
 * The command-line consumer of the headless Applications API stack:
 *
 *     app_engine API → domain-foundation APIs → domain-engine upper API
 *     + the scene language (the CSS-like, minimal-diff harness script)
 *
 * The same stack drives the API Console page and the HTTP endpoint; the CLI
 * is the shell-friendly face of it — usable by humans AND AI agents.
 *
 * Usage (from the project root):
 *   bun run cli -- <command> [options]
 *
 * Commands:
 *   apps                          List the headless applications.
 *   manifest <app>                The whole-stack manifest (JSON).
 *   kinds <app>                   Element kinds + property tables (readable).
 *   example <app> [id]            Print the example scripts (or one by id).
 *   print <app> [--base <FILE>]   Print the current scene — only non-default
 *                                 values (identity included).
 *   apply <app> [--base <FILE>] [--json] <SCRIPT>
 *                                 Apply a scene script (SCRIPT = a file path
 *                                 or '-' for stdin); prints the per-statement
 *                                 report + the resulting minimal scene.
 *   diff <app> [--base <FILE>] <SCRIPT>
 *                                 Dry-run: the report only.
 *   state <app> [--base <FILE>]   The serialized foundation state (feed it
 *                                 back via --base to continue a session).
 *
 * Sessions across CLI runs: `apply` ends with the serialized state — save it
 * (`bun run cli -- state vector > board.txt`), then continue later with
 * `--base board.txt`.
 *
 * Architecture position: cli/ (the command-line consumer of the headless
 * Applications API stack — the "CLI layer on top").
 * Spec: the Applications API page on the website's Documentation page.
 */

import { readFileSync } from "node:fs";
import { createHeadlessApp, type HeadlessAppKind } from "../application/app-api/headless";

/* ------------------------------------------------------------------ */
/* Small CLI plumbing                                                  */
/* ------------------------------------------------------------------ */

interface Args {
  command: string;
  positional: string[];
  flags: Map<string, string | boolean>;
}

function parseArgs(argv: readonly string[]): Args {
  const positional: string[] = [];
  const flags = new Map<string, string | boolean>();
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === "--json") {
      flags.set("json", true);
    } else if (arg === "--base") {
      flags.set("base", argv[i + 1] ?? "");
      i++;
    } else if (arg === "--help" || arg === "-h") {
      flags.set("help", true);
    } else if (arg.startsWith("--")) {
      flags.set(arg.slice(2), true);
    } else {
      positional.push(arg);
    }
    i++;
  }
  return { command: positional[0] ?? "help", positional: positional.slice(1), flags };
}

function fail(message: string): never {
  process.stderr.write(`appshell-cli: ${message}\n\n`);
  process.exit(1);
}

function readTextFile(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function readStdin(): string {
  try {
    // fd 0 read synchronously — works when a script is piped in
    return readFileSync(0, "utf8").trim();
  } catch {
    fail("stdin is not piped — pass a script file path instead of '-'");
  }
}

function readScript(path: string): string {
  if (path === "-") return readStdin();
  const text = readTextFile(path);
  if (text === null) fail(`cannot read scene script '${path}'`);
  return text;
}

const USAGE = `AppShell CLI — the Applications API from the shell

Usage: bun run cli -- <command> [options]

Commands:
  apps                          list the headless applications
  manifest <app>                the whole-stack manifest (JSON)
  kinds <app>                   element kinds + property tables
  example <app> [id]            the example scene scripts (or one by id)
  print <app> [--base FILE]     the current scene, only non-default values
  apply <app> [--base FILE] [--json] <SCRIPT|->   apply a scene script
  diff <app> [--base FILE] <SCRIPT|->            dry-run: the report only
  state <app> [--base FILE]     the serialized foundation state

Apps: vector (the vector studio board) · builder (the application builder graph)
Base: --base FILE continues from a saved state; without it the default seed
loads. Save the next state from the 'apply' / 'state' output.`;

/* ------------------------------------------------------------------ */
/* Command implementations                                             */
/* ------------------------------------------------------------------ */

function loadBase(args: Args): string | undefined {
  const base = args.flags.get("base");
  if (typeof base !== "string" || base === "" || base === "default") return undefined;
  const text = readTextFile(base);
  if (text === null) fail(`cannot read base state file '${base}'`);
  return text;
}

function appOf(id: string): HeadlessAppKind {
  if (id === "vector" || id === "builder") return id;
  fail(`unknown app '${id}' — expected 'vector' or 'builder'`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  switch (args.command) {
    case "apps": {
      console.log("Headless applications (Applications API stack, no UI):");
      for (const kind of ["vector", "builder"] as const) {
        const app = createHeadlessApp(kind);
        const manifest = app.manifest();
        console.log(`\n${kind} — ${manifest.label}`);
        console.log(`  ${manifest.description}`);
        console.log(`  foundations: ${app.engineApi.foundations.list().map((f) => f.id).join(", ")}`);
        console.log(`  scene kinds: ${manifest.scene.kinds.map((k) => k.kind).join(", ")}`);
        console.log(`  examples:   ${app.scene.examples().map((e) => e.id).join(", ")}`);
        app.dispose();
      }
      console.log(`\nRun 'bun run cli -- kinds <app>' for the property tables.`);
      break;
    }

    case "manifest": {
      const app = createHeadlessApp(appOf(args.positional[0] ?? ""));
      console.log(JSON.stringify(app.manifest(), null, 2));
      app.dispose();
      break;
    }

    case "kinds": {
      const app = createHeadlessApp(appOf(args.positional[0] ?? ""));
      const manifest = app.manifest();
      console.log(`Scene profile '${manifest.scene.profileId}' (${manifest.label})`);
      console.log(`Printed scene name: "${manifest.scene.sceneName}"\n`);
      for (const kind of manifest.scene.kinds) {
        console.log(`${kind.kind} — ${kind.description}`);
        console.log(`  identity: ${kind.identity}${kind.identityProps ? ` (${kind.identityProps.join(", ")})` : ""}`);
        for (const prop of kind.props) {
          const parts = [`type ${prop.type}`];
          if (prop.values) parts.push(`one of ${prop.values.join(" | ")}`);
          if (prop.default !== undefined && prop.default !== null) parts.push(`default ${JSON.stringify(prop.default)}`);
          if (prop.required) parts.push("REQUIRED on create");
          if (prop.description) parts.push(`— ${prop.description}`);
          console.log(`  ${prop.name}: ${parts.join(" ")}`);
        }
        console.log("");
      }
      app.dispose();
      break;
    }

    case "example": {
      const app = createHeadlessApp(appOf(args.positional[0] ?? ""));
      const wanted = args.positional[1];
      for (const example of app.scene.examples()) {
        if (wanted && example.id !== wanted) continue;
        console.log(`/* ${example.title} — ${example.description} */`);
        console.log(example.script.trimEnd());
        console.log("");
      }
      app.dispose();
      break;
    }

    case "print": {
      const app = createHeadlessApp(appOf(args.positional[0] ?? ""), loadBase(args));
      console.log(app.scene.print());
      app.dispose();
      break;
    }

    case "state": {
      const app = createHeadlessApp(appOf(args.positional[0] ?? ""), loadBase(args));
      console.log(app.state());
      app.dispose();
      break;
    }

    case "apply":
    case "diff": {
      const app = createHeadlessApp(appOf(args.positional[0] ?? ""), loadBase(args));
      const scriptPath = args.positional[1];
      if (typeof scriptPath !== "string") {
        fail(`usage: cli ${args.command} <app> [--base FILE] <SCRIPT-file>`);
      }
      const script = readScript(scriptPath);
      const dryRun = args.command === "diff";

      if (args.flags.get("json")) {
        const report = app.scene.apply(script);
        const payload = {
          ok: report.ok,
          applied: report.applied,
          statements: report.statements,
          errors: report.errors,
          parseError: report.parseError,
          scene: dryRun ? undefined : app.scene.print(),
          state: dryRun ? undefined : app.state(),
        };
        console.log(JSON.stringify(payload, null, 2));
        app.dispose();
        break;
      }

      const report = app.scene.apply(script);
      if (report.parseError) {
        console.log(`parse error (line ${report.parseError.line}:${report.parseError.column}): ${report.parseError.message}`);
        console.log("nothing applied — fix the syntax and re-run.");
        app.dispose();
        process.exitCode = 1;
        break;
      }
      console.log(dryRun ? "Diff (dry-run — state untouched):" : `Applied ${report.applied} change(s):`);
      for (const statement of report.statements) {
        const where = statement.name ? `${statement.kind} ${statement.name}` : statement.kind;
        if (statement.result === "error") {
          console.log(`  error    ${where} — ${statement.error}`);
          process.exitCode = 1;
        } else if (statement.result === "unchanged" || statement.result === "missing") {
          console.log(`  ${statement.result === "unchanged" ? "no-op" : "missing"}  ${where}`);
        } else {
          console.log(`  ${statement.result.padEnd(7)}  ${statement.label ?? where}`);
        }
      }
      for (const error of report.errors) {
        console.log(`  (line ${error.line}) ${error.message}`);
      }
      if (!dryRun) {
        console.log("\n--- scene (only non-default values) ---");
        console.log(app.scene.print());
        console.log("--- state (feed back via --base) ---");
        console.log(app.state());
      }
      app.dispose();
      break;
    }

    case "help":
    default: {
      console.log(USAGE);
      break;
    }
  }
}

void main();