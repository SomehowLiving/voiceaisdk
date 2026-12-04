import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocView } from "@/components/docs/DocView";
import { getPage } from "@/lib/docs/pages";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: `Overview - ${SITE_NAME}`,
  description: getPage("")?.description,
};

export default function DocsIndex() {
  const page = getPage("");
  if (!page) notFound();
  return <DocView page={page} />;
}
