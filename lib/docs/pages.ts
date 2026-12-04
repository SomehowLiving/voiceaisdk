import { type Block, type DocPage, plain, slugify } from "./blocks";
import { flatLinks, sectionOf } from "./nav";
import { startPages } from "./content/start";
import { providerPages } from "./content/providers";
import { integrationPages } from "./content/integrations";
import { guidePages } from "./content/guides";
import { conceptPages } from "./content/concepts";
import { referencePages } from "./content/reference";

export const PAGES: DocPage[] = [
  ...startPages,
  ...providerPages,
  ...integrationPages,
  ...guidePages,
  ...conceptPages,
  ...referencePages,
];

const BY_SLUG = new Map(PAGES.map((page) => [page.slug, page]));

export const hrefOf = (slug: string) => (slug ? `/docs/${slug}` : "/docs");

export function getPage(slug: string): DocPage | undefined {
  return BY_SLUG.get(slug);
}

/* ---------- Table of contents ---------- */

export type TocItem = { id: string; text: string; depth: 2 | 3 };

export const headingId = (block: Extract<Block, { type: "h2" | "h3" }>) => block.id ?? slugify(plain(block.text));

export function tocOf(page: DocPage): TocItem[] {
  const items: TocItem[] = [];
  for (const block of page.blocks) {
    if (block.type === "h2" || block.type === "h3") {
      items.push({ id: headingId(block), text: plain(block.text), depth: block.type === "h2" ? 2 : 3 });
    }
  }
  return items;
}

/* ---------- Previous / next ---------- */

export function neighbours(slug: string) {
  const links = flatLinks().filter((link) => BY_SLUG.has(link.href.replace(/^\/docs\/?/, "")));
  const index = links.findIndex((link) => link.href === hrefOf(slug));
  const at = (i: number) => {
    const link = links[i];
    if (!link) return undefined;
    const page = BY_SLUG.get(link.href.replace(/^\/docs\/?/, ""));
    return { href: link.href, title: page?.title ?? link.title };
  };
  return { prev: index > 0 ? at(index - 1) : undefined, next: index >= 0 ? at(index + 1) : undefined };
}

/* ---------- Markdown export ---------- */

const fence = (lang: string, src: string) => `\`\`\`${lang}\n${src}\n\`\`\``;

function blockToMarkdown(block: Block): string {
  switch (block.type) {
    case "p":
      return block.text.replace(/@\[[a-z0-9-]+\]\s?/g, "");
    case "h2":
      return `## ${block.text}`;
    case "h3":
      return `### ${block.text}`;
    case "ul":
      return block.items.map((item) => `- ${item}`).join("\n");
    case "ol":
      return block.items.map((item, i) => `${i + 1}. ${item}`).join("\n");
    case "code":
      return fence(block.lang, block.code);
    case "tabs":
      return block.tabs.map((tab) => `**${tab.label}**\n\n${fence(tab.lang, tab.code)}`).join("\n\n");
    case "providerTabs":
      return block.tabs.map((tab) => `**${tab.label}**\n\n${fence(tab.lang, tab.code)}\n\n${tab.note}`).join("\n\n");
    case "callout":
      return `> ${block.title ? `**${block.title}** ` : ""}${block.text}`;
    case "cards":
      return block.items.map((card) => `- [${card.title}](${card.href ?? "#"}): ${card.text}`).join("\n");
    case "table": {
      const row = (cells: string[]) => `| ${cells.map((c) => c.replace(/@\[[a-z0-9-]+\]\s?/g, "")).join(" | ")} |`;
      return [row(block.head), row(block.head.map(() => "---")), ...block.rows.map(row)].join("\n");
    }
  }
}

export function pageMarkdown(page: DocPage): string {
  return [`# ${page.title}`, page.description, ...page.blocks.map(blockToMarkdown)].join("\n\n") + "\n";
}

/* ---------- Search index ---------- */

export type SearchSection = { id: string; heading: string; text: string };
export type SearchDoc = {
  href: string;
  title: string;
  description: string;
  group: string;
  sections: SearchSection[];
};

function blockText(block: Block): string {
  switch (block.type) {
    case "p":
      return plain(block.text);
    case "ul":
    case "ol":
      return block.items.map(plain).join(" ");
    case "callout":
      return plain(`${block.title ?? ""} ${block.text}`);
    case "cards":
      return block.items.map((c) => `${c.title}. ${plain(c.text)}`).join(" ");
    case "table":
      return block.rows.map((r) => r.map(plain).join(" ")).join(" ");
    case "providerTabs":
      return block.tabs.map((t) => plain(t.note)).join(" ");
    default:
      return "";
  }
}

export function searchIndex(): SearchDoc[] {
  return PAGES.map((page) => {
    const sections: SearchSection[] = [{ id: "", heading: page.title, text: "" }];
    for (const block of page.blocks) {
      if (block.type === "h2" || block.type === "h3") {
        sections.push({ id: headingId(block), heading: plain(block.text), text: "" });
      } else {
        const text = blockText(block);
        if (text) {
          const current = sections[sections.length - 1];
          current.text = current.text ? `${current.text} ${text}` : text;
        }
      }
    }
    const href = hrefOf(page.slug);
    return {
      href,
      title: page.title,
      description: page.description,
      group: page.slug === "" || page.slug.startsWith("getting-started") || page.slug.startsWith("upgrade") ? "Get started" : sectionOf(href),
      sections,
    };
  });
}
