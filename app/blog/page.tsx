import type { Metadata } from "next";
import Link from "next/link";
import s from "@/components/site/site.module.css";
import b from "@/components/blog/blog.module.css";
import { SiteNav } from "@/components/site/SiteNav";
import { SiteFooter } from "@/components/site/SiteFooter";
import { ArrowIcon } from "@/components/site/icons";
import { formatDate } from "@/components/blog/PostBody";
import { POSTS } from "@/lib/blog/posts";
import { SITE_NAME } from "@/lib/site";

const LEDE =
  "Guides for building voice agents in TypeScript: speech-to-text, text-to-speech, phone calls, agent frameworks, and tests without a microphone.";

export const metadata: Metadata = {
  title: `Blog - ${SITE_NAME}`,
  description: LEDE,
};

export default function BlogIndex() {
  return (
    <main className={s.page}>
      <SiteNav active="blog" />
      <div className={s.frame} id="content">
        <header className={b.header}>
          <p className={s.eyebrow}>Blog</p>
          <h1 className={s.title}>Guides for voice agents in TypeScript</h1>
          <p className={s.lede}>{LEDE}</p>
        </header>
        <ul className={b.list}>
          {POSTS.map((post) => (
            <li className={b.item} key={post.slug}>
              <Link href={`/blog/${post.slug}`}>
                <h2>{post.title}</h2>
                <time className={b.meta} dateTime={post.date}>
                  {formatDate(post.date)}
                </time>
                <p>{post.description}</p>
                <span className={b.arrow}>
                  <ArrowIcon />
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <SiteFooter />
      </div>
    </main>
  );
}
