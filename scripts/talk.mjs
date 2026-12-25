// Builds the SDK, copies it into examples/talk with the packages it needs, and starts the page.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const example = `${root}examples/talk`;
const env = `${root}packages/sdk/.env.local`;

// Starting again would replace the SDK files a running page is using.
const url = `http://localhost:${process.env.PORT ?? 4010}`;
if (await fetch(`${url}/setup`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false)) {
  console.error(`The page is already running at ${url}. To restart it, press Ctrl+C where it runs, then run this again.`);
  process.exit(1);
}

if (spawnSync("bun", ["--version"]).error) {
  console.error("This page needs Bun. Install it from https://bun.sh, then run this again.");
  process.exit(1);
}

const run = (args, cwd) => {
  const { status } = spawnSync("npm", args, { cwd, stdio: ["ignore", "ignore", "inherit"] });
  if (status) process.exit(status);
};
console.log("Building the SDK");
run(["run", "build", "-w", "voiceai-sdk"], root);
// npm would keep the old copy, because its version has not changed.
rmSync(`${example}/node_modules/voiceai-sdk`, { recursive: true, force: true });
console.log("Installing what the page needs");
run(["install", "--prefer-offline", "--no-audit", "--no-fund", "--loglevel=error"], example);

const server = spawn("bun", [...(existsSync(env) ? [`--env-file=${env}`] : []), "server.ts"], { cwd: example, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => process.exit(code ?? 0));
