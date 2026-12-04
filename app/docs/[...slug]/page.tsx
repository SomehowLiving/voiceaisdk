import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocView } from "@/components/docs/DocView";
import { PAGES, getPage } from "@/lib/docs/pages";
import { SITE_NAME } from "@/lib/site";

// The whole page depends on the slug, so there is no shared shell to prefetch.
export const instant = false;

export function generateStaticParams() {
  return PAGES.filter((page) => page.slug).map((page) => ({ slug: page.slug.split("/") }));
}

export async function generateMetadata({ params }: PageProps<"/docs/[...slug]">): Promise<Metadata> {
  const { slug } = await params;
  const page = getPage(slug.join("/"));
  if (!page) return {};
  return { title: `${page.metaTitle ?? page.title} - ${SITE_NAME}`, description: page.description };
}

export default async function DocsPage({ params }: PageProps<"/docs/[...slug]">) {
  const { slug } = await params;
  const page = getPage(slug.join("/"));
  if (!page) notFound();
  return <DocView page={page} />;
}
