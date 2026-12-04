import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { DocPage } from "@/lib/docs/blocks";
import { hrefOf, neighbours, pageMarkdown, tocOf } from "@/lib/docs/pages";
import { GITHUB_URL } from "@/lib/site";
import { Blocks } from "./Blocks";
import { Inline } from "./Inline";
import { Feedback, MobileToc, Toc } from "./PageChrome";

export function DocView({ page }: { page: DocPage }) {
  const toc = tocOf(page);
  const markdown = pageMarkdown(page);
  const path = hrefOf(page.slug);
  const editUrl = `${GITHUB_URL}/edit/main/apps/docs/content/${page.slug || "index"}.mdx`;
  const { prev, next } = neighbours(page.slug);

  return (
    <>
      <main className="doc-main" id="docs-content">
        <MobileToc items={toc} markdown={markdown} editUrl={editUrl} path={path} />
        {page.section ? (
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <span>{page.section}</span>
          </nav>
        ) : null}
        <article className="prose">
          <h1>{page.title}</h1>
          <p className="lead">
            <Inline text={page.description} />
          </p>
          <Blocks blocks={page.blocks} />
        </article>
        <div className="page-end">
          <Feedback />
          <nav className="pager" aria-label="Pagination">
            {prev ? (
              <Link className="pager-link" href={prev.href}>
                <ArrowLeft width={16} height={16} aria-hidden="true" />
                <span className="pager-text">
                  <span className="pager-label">Previous</span>
                  <span className="pager-title">{prev.title}</span>
                </span>
              </Link>
            ) : null}
            {next ? (
              <Link className="pager-link pager-next" href={next.href}>
                <span className="pager-text">
                  <span className="pager-label">Next</span>
                  <span className="pager-title">{next.title}</span>
                </span>
                <ArrowRight width={16} height={16} aria-hidden="true" />
              </Link>
            ) : null}
          </nav>
        </div>
      </main>
      <Toc items={toc} markdown={markdown} editUrl={editUrl} path={path} />
    </>
  );
}
