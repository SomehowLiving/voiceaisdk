// The docs content model. Pages are arrays of blocks; inline text uses a small
// markdown subset: `code`, **bold**, *em*, [label](href), and @[provider-id] for a provider mark.

export type Lang = "ts" | "tsx" | "bash" | "json" | "text";

export type IconName =
  | "home"
  | "package"
  | "rocket"
  | "route"
  | "server"
  | "table"
  | "hard-drive"
  | "memory-stick"
  | "users"
  | "plug"
  | "blocks"
  | "book-open"
  | "shapes"
  | "library"
  | "arrow-up-circle"
  | "bot"
  | "wand"
  | "monitor-play"
  | "terminal"
  | "layout-grid"
  | "phone"
  | "mic"
  | "audio-lines"
  | "radio"
  | "shield"
  | "gauge"
  | "list-checks"
  | "trash"
  | "flask"
  | "message"
  | "file-code"
  | "alert"
  | "help"
  | "network"
  | "key";

export type CodeTab = { label: string; lang: Lang; code: string };

export type ProviderTab = { id: string; label: string; lang: Lang; code: string; note: string };

export type Card = {
  title: string;
  text: string;
  href?: string;
  icon?: IconName;
  // A provider or integration id; shows its mark instead of an icon.
  mark?: string;
};

export type Block =
  | { type: "p"; text: string }
  | { type: "h2"; text: string; id?: string }
  | { type: "h3"; text: string; id?: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "code"; lang: Lang; code: string; title?: string }
  | { type: "tabs"; tabs: CodeTab[] }
  | { type: "providerTabs"; tabs: ProviderTab[] }
  | { type: "callout"; kind: "note" | "tip" | "warning"; title?: string; text: string }
  | { type: "cards"; cols: 2 | 3; items: Card[] }
  | { type: "table"; head: string[]; rows: string[][] };

export type DocPage = {
  // Path under /docs, without a leading slash. "" is the overview.
  slug: string;
  title: string;
  description: string;
  // Breadcrumb shown above the title, such as "Providers".
  section?: string;
  // Browser tab title, when it should differ from `title`.
  metaTitle?: string;
  blocks: Block[];
};

/* ---------- Authoring helpers ---------- */

const dedent = (src: string) => {
  const lines = src.replace(/^\n/, "").replace(/\s+$/, "").split("\n");
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)![0].length));
  return lines.map((l) => l.slice(indent)).join("\n");
};

export const p = (text: string): Block => ({ type: "p", text });
export const h2 = (text: string, id?: string): Block => ({ type: "h2", text, id });
export const h3 = (text: string, id?: string): Block => ({ type: "h3", text, id });
export const ul = (...items: string[]): Block => ({ type: "ul", items });
export const ol = (...items: string[]): Block => ({ type: "ol", items });
export const code = (lang: Lang, src: string, title?: string): Block => ({ type: "code", lang, code: dedent(src), title });
export const ts = (src: string) => code("ts", src);
export const sh = (src: string) => code("bash", src);
export const tabs = (...t: CodeTab[]): Block => ({ type: "tabs", tabs: t.map((x) => ({ ...x, code: dedent(x.code) })) });
export const providerTabs = (...t: ProviderTab[]): Block => ({
  type: "providerTabs",
  tabs: t.map((x) => ({ ...x, code: dedent(x.code) })),
});
export const note = (title: string | undefined, text: string): Block => ({ type: "callout", kind: "note", title, text });
export const tip = (title: string | undefined, text: string): Block => ({ type: "callout", kind: "tip", title, text });
export const warn = (title: string | undefined, text: string): Block => ({ type: "callout", kind: "warning", title, text });
export const cards = (cols: 2 | 3, items: Card[]): Block => ({ type: "cards", cols, items });
export const table = (head: string[], rows: string[][]): Block => ({ type: "table", head, rows });

// npm / pnpm / yarn / bun install tabs for one or more packages.
export const install = (...pkgs: string[]): Block => {
  const list = pkgs.join(" ");
  return tabs(
    { label: "npm", lang: "bash", code: `npm install ${list}` },
    { label: "pnpm", lang: "bash", code: `pnpm add ${list}` },
    { label: "yarn", lang: "bash", code: `yarn add ${list}` },
    { label: "bun", lang: "bash", code: `bun add ${list}` },
  );
};

export const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/`/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");

// Plain text of an inline string, for search and Markdown export.
export const plain = (text: string) =>
  text
    .replace(/@\[[a-z0-9-]+\]\s?/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1");
