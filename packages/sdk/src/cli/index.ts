#!/usr/bin/env node
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { parseArgs } from "node:util";
import { doctor } from "./doctor.ts";
import { loadKeys } from "./setup.ts";
import { startTalk } from "./talk.ts";

const HELP = `Give your agent a voice. Any provider, one line.

  talk [--port 4010]   Talk to the SDK in your browser
  doctor [--live]      Show which keys and models are ready, and with --live try each key

Both read .env.local and .env in the current folder.`;

// Node gives up on an address after 250 ms, which slow connections need just to reach another continent.
setDefaultAutoSelectFamilyAttemptTimeout?.(2000);

let command: string | undefined;
let values: { port?: string; live?: boolean; help?: boolean } = {};
try {
  const parsed = parseArgs({ allowPositionals: true, options: { port: { type: "string" }, live: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  command = parsed.positionals[0];
  values = parsed.values;
} catch (error) {
  fail((error as Error).message);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (values.help || !command) console.log(HELP);
else if (command === "doctor") {
  loadKeys();
  process.exit((await doctor({ live: values.live })) ? 0 : 1);
} else if (command === "talk") {
  if ("Bun" in globalThis) fail("The talk page needs Node 22 or later. Without --bun, bunx runs it with Node.");
  loadKeys();
  const port = Number(values.port ?? process.env.PORT ?? 4010);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail(`"${values.port ?? process.env.PORT}" is not a port`);
  if (!(await doctor())) process.exit(1);
  const { url } = await startTalk({ port }).catch((error: NodeJS.ErrnoException) =>
    fail(error.code === "EADDRINUSE" ? `Port ${port} is in use. If the page is already running there, press Ctrl+C where it runs, or use --port.` : error.message),
  );
  console.log(`\nTalk to it at ${url}\n`);
} else fail(`There is no command "${command}".\n\n${HELP}`);
