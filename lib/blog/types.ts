import type { Block } from "@/lib/docs/blocks";

// Blog posts reuse the docs content model. Only p, h2, h3, ul, ol, code and table blocks are rendered.
export type Post = {
  slug: string;
  title: string;
  // One or two sentences, shown under the title and in the list.
  description: string;
  // ISO date, such as "2026-12-01".
  date: string;
  blocks: Block[];
};
