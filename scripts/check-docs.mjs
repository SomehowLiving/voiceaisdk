// Checks the site against the SDK: every TypeScript sample must compile against packages/sdk, samples that
// use only the mock must also run, and every internal link must lead to a page. Run with `npm run check:docs`.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

// The site's own modules use extensionless imports and the "@/" alias.
registerHooks({
  resolve(specifier, context, next) {
    let path;
    if (specifier.startsWith("@/")) path = new URL(specifier.slice(2), pathToFileURL(root)).href;
    else if (specifier.startsWith(".") && context.parentURL?.startsWith(pathToFileURL(root + "lib/").href)) path = new URL(specifier, context.parentURL).href;
    if (path && !/\.\w+$/.test(path) && existsSync(fileURLToPath(path + ".ts"))) return next(path + ".ts", context);
    return next(specifier, context);
  },
});

const { PAGES, tocOf } = await import("../lib/docs/pages.ts");
const { NAV, flatLinks } = await import("../lib/docs/nav.ts");
const { POSTS } = await import("../lib/blog/posts.ts");

const sources = [
  ...PAGES.map((page) => ({ href: page.slug ? `/docs/${page.slug}` : "/docs", blocks: page.blocks, page })),
  ...POSTS.map((post) => ({ href: `/blog/${post.slug}`, blocks: post.blocks, page: post })),
];

const problems = [];
if (!(await import("./provider-table.mjs")).upToDate()) problems.push("lib/docs/provider-table.ts is out of date: run `npm run docs:providers`");

/* ---------- Links ---------- */

const anchors = new Map(sources.map((s) => [s.href, new Set(tocOf(s.page).map((item) => item.id))]));
for (const extra of ["/", "/blog"]) anchors.set(extra, new Set());
const checkLink = (from, href) => {
  if (!href?.startsWith("/")) return;
  const [path, hash] = href.split("#");
  if (!anchors.has(path)) problems.push(`${from}: broken link ${href}`);
  else if (hash && !anchors.get(path).has(hash)) problems.push(`${from}: no heading for ${href}`);
};
for (const { href, blocks } of sources) {
  for (const [, link] of JSON.stringify(blocks).matchAll(/\]\((\/[^)\s"\\]*)\)/g)) checkLink(href, link);
  for (const block of blocks) if (block.type === "cards") for (const card of block.items) checkLink(href, card.href);
}
for (const link of flatLinks(NAV)) checkLink("sidebar", link.href);
const inNav = new Set(flatLinks(NAV).map((link) => link.href));
for (const { href } of sources) if (href.startsWith("/docs") && !inNav.has(href)) problems.push(`${href}: not in the sidebar`);

/* ---------- Code samples ---------- */

const out = `${root}node_modules/.cache/check-docs/`;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const files = new Map();
const runnable = [];
for (const { href, blocks } of sources) {
  let n = 0;
  for (const block of blocks) {
    const samples = block.type === "code" ? [block] : block.type === "tabs" || block.type === "providerTabs" ? block.tabs : [];
    for (const sample of samples) {
      if (sample.lang !== "ts" && sample.lang !== "tsx") continue;
      const name = `${href.slice(1).replaceAll("/", "__") || "home"}__${++n}.${sample.lang}`;
      files.set(name, href);
      writeFileSync(out + name, `${sample.code}\nexport {};\n`);
      const imports = [...sample.code.matchAll(/from "([^"]+)"/g)].map((match) => match[1]);
      const offline = /^(node:.*|voiceai-sdk(\/(mock|audio|provider|provider\/testing))?)$/;
      // auto() needs a key or an installed model.
      const needsSetup = /\bauto\(/.test(sample.code);
      if (imports.length && !needsSetup && imports.every((name) => offline.test(name))) runnable.push(name);
    }
  }
}
writeFileSync(out + "package.json", '{"type":"module"}');
writeFileSync(
  out + "tsconfig.json",
  JSON.stringify({
    compilerOptions: {
      target: "ES2023",
      lib: ["ES2023", "ESNext.Disposable", "DOM", "DOM.Iterable"],
      module: "NodeNext",
      moduleResolution: "NodeNext",
      jsx: "react-jsx",
      types: ["node"],
      typeRoots: [`${root}node_modules/@types`],
      strict: true,
      skipLibCheck: true,
      outDir: "js",
      rootDir: root,
      noEmitOnError: true,
    },
    files: [`${root}scripts/check-docs.d.ts`, ...files.keys()],
  }),
);
let output = "";
try {
  execFileSync("npm", ["run", "build", "-w", "voiceai-sdk"], { cwd: root, stdio: "pipe" });
  execFileSync(process.execPath, [`${root}node_modules/typescript/bin/tsc`, "-p", out, "--pretty", "false"], { cwd: out, stdio: "pipe" });
} catch (error) {
  output = String(error.stdout) || String(error.stderr);
}
for (const line of output.split("\n")) {
  const match = /^([\w-]+\.tsx?)\((\d+),\d+\): error (TS\d+): (.*)/.exec(line);
  if (match) problems.push(`${files.get(match[1])} (${match[1]}:${match[2]}): ${match[4]}`);
  else if (/error/i.test(line)) problems.push(line);
}

if (!output) {
  const base = out.slice(root.length);
  await Promise.all(
    runnable.map(
      (name) =>
        new Promise((resolve) => {
          const file = `${out}js/${base}${name.replace(/\.tsx?$/, ".js")}`;
          execFile(process.execPath, [file], { cwd: out, timeout: 20_000 }, (error, stdout, stderr) => {
            if (error) problems.push(`${files.get(name)} (${name}) failed when run: ${(stderr || stdout).trim().split("\n").slice(-12).join("\n  ")}`);
            resolve();
          });
        }),
    ),
  );
}

console.log(problems.join("\n"));
console.log(`${sources.length} pages, ${files.size} samples compiled, ${output ? 0 : runnable.length} run, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
