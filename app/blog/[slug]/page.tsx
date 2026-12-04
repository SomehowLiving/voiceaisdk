import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import s from "@/components/site/site.module.css";
import b from "@/components/blog/blog.module.css";
import { SiteNav } from "@/components/site/SiteNav";
import { SiteFooter } from "@/components/site/SiteFooter";
import { PostBody, formatDate } from "@/components/blog/PostBody";
import { POSTS } from "@/lib/blog/posts";
import { ROUTES, SITE_NAME } from "@/lib/site";

// The whole page depends on the slug, so there is no shared shell to prefetch.
export const instant = false;

const find = (slug: string) => POSTS.find((post) => post.slug === slug);

export function generateStaticParams() {
  return POSTS.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: PageProps<"/blog/[slug]">): Promise<Metadata> {
  const post = find((await params).slug);
  if (!post) return {};
  return { title: `${post.title} - ${SITE_NAME}`, description: post.description };
}

export default async function BlogPost({ params }: PageProps<"/blog/[slug]">) {
  const post = find((await params).slug);
  if (!post) notFound();
  return (
    <main className={s.page}>
      <SiteNav active="blog" />
      <div className={s.frame} id="content">
        <header className={b.header}>
          <nav aria-label="Breadcrumb" className={`${s.eyebrow} ${b.crumbs}`}>
            <Link href={ROUTES.blog}>Blog</Link>
          </nav>
          <h1 className={s.title}>{post.title}</h1>
          <p className={s.lede}>{post.description}</p>
          <p className={b.meta}>
            <time dateTime={post.date}>{formatDate(post.date)}</time>
          </p>
        </header>
        <article className={b.article}>
          <div className={b.prose}>
            <PostBody blocks={post.blocks} />
          </div>
          <p className={b.next}>
            More guides on the <Link href={ROUTES.blog}>{SITE_NAME} blog</Link>, or start with the{" "}
            <Link href={ROUTES.quickstart}>quickstart</Link>.
          </p>
        </article>
        <SiteFooter />
      </div>
    </main>
  );
}
