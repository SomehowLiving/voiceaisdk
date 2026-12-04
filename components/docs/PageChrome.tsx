"use client";

import { ArrowUp, ChevronDown, Copy, ExternalLink, MessageSquare, ThumbsDown, ThumbsUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GithubIcon } from "@/components/site/icons";
import { copyText } from "@/lib/clipboard";
import type { TocItem } from "@/lib/docs/pages";

/* ---------- Scrollspy ---------- */

function useActiveHeading(items: TocItem[]) {
  const [active, setActive] = useState<string | undefined>(items[0]?.id);
  useEffect(() => {
    if (!items.length) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const offset = 96;
      let current = items[0].id;
      for (const item of items) {
        const el = document.getElementById(item.id);
        if (el && el.getBoundingClientRect().top <= offset) current = item.id;
      }
      // At the very bottom, the last heading may never reach the offset.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
        current = items[items.length - 1].id;
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("hashchange", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("hashchange", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [items]);
  return active;
}

function TocList({ items, active, className }: { items: TocItem[]; active?: string; className?: string }) {
  return (
    <ul className={className}>
      {items.map((item) => (
        <li key={item.id} data-depth={item.depth} style={{ paddingInlineStart: item.depth === 3 ? "0.75rem" : "0rem" }}>
          <a href={`#${item.id}`} aria-current={item.id === active ? "location" : undefined}>
            {item.text}
          </a>
        </li>
      ))}
    </ul>
  );
}

/* ---------- Page actions ---------- */

const CHAT_TARGETS: { id: string; label: string; url: (prompt: string) => string }[] = [
  { id: "v0", label: "Open in v0", url: (q) => `https://v0.dev/chat?q=${q}` },
  { id: "chatgpt", label: "Open in ChatGPT", url: (q) => `https://chatgpt.com/?q=${q}` },
  { id: "claude", label: "Open in Claude", url: (q) => `https://claude.ai/new?q=${q}` },
  { id: "t3", label: "Open in T3 Chat", url: (q) => `https://t3.chat/new?q=${q}` },
  { id: "scira", label: "Open in Scira", url: (q) => `https://scira.ai/?q=${q}` },
  { id: "cursor", label: "Open in Cursor", url: (q) => `cursor://anysphere.cursor-deeplink/prompt?text=${q}` },
];

export function PageActions({ markdown, editUrl, path }: { markdown: string; editUrl: string; path: string }) {
  const [copyLabel, setCopyLabel] = useState("Copy as Markdown");
  const [origin, setOrigin] = useState("");
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the origin is only known in the browser
    setOrigin(window.location.origin);
    const onPointer = (event: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, []);

  const prompt = encodeURIComponent(`Read ${origin}${path} so I can ask you questions about this page.`);

  return (
    <div className="page-actions">
      <a className="page-action" href={editUrl} target="_blank" rel="noreferrer">
        <span>
          <GithubIcon />
        </span>
        Edit on GitHub
      </a>
      <button
        type="button"
        className="page-action page-action-top"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      >
        <ArrowUp width={16} height={16} aria-hidden="true" />
        Scroll to top
      </button>
      <button
        type="button"
        className="page-action"
        onClick={async () => {
          try {
            await copyText(markdown);
            setCopyLabel("Copied!");
          } catch {
            setCopyLabel("Copy failed");
          }
          window.setTimeout(() => setCopyLabel("Copy as Markdown"), 1600);
        }}
      >
        <Copy width={16} height={16} aria-hidden="true" />
        <span>{copyLabel}</span>
      </button>
      <details className="page-action-menu" ref={menu}>
        <summary className="page-action">
          <ExternalLink width={16} height={16} aria-hidden="true" />
          Open in chat
          <ChevronDown className="page-action-chevron" width={14} height={14} aria-hidden="true" />
        </summary>
        <div className="menu" role="menu">
          {CHAT_TARGETS.map((target, i) => (
            <div key={target.id}>
              <a className="menu-item" role="menuitem" href={target.url(prompt)} target="_blank" rel="noreferrer">
                <span className="menu-icon">
                  <MessageSquare width={16} height={16} aria-hidden="true" />
                </span>
                <span className="menu-label">{target.label}</span>
                <span className="menu-icon">
                  <ExternalLink width={13} height={13} aria-hidden="true" />
                </span>
              </a>
              {i === 0 ? <hr /> : null}
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

/* ---------- Table of contents ---------- */

export function Toc({
  items,
  markdown,
  editUrl,
  path,
}: {
  items: TocItem[];
  markdown: string;
  editUrl: string;
  path: string;
}) {
  const active = useActiveHeading(items);
  return (
    <aside className="toc" aria-label="On this page">
      {items.length ? (
        <>
          <p className="toc-title">On this page</p>
          <TocList items={items} active={active} className="toc-list" />
        </>
      ) : null}
      <PageActions markdown={markdown} editUrl={editUrl} path={path} />
    </aside>
  );
}

export function MobileToc({
  items,
  markdown,
  editUrl,
  path,
}: {
  items: TocItem[];
  markdown: string;
  editUrl: string;
  path: string;
}) {
  const active = useActiveHeading(items);
  return (
    <details className="mobile-toc">
      <summary>
        On this page
        <ChevronDown width={16} height={16} aria-hidden="true" className="mobile-toc-chevron" />
      </summary>
      <TocList items={items} active={active} className="mobile-toc-list" />
      <div className="mobile-toc-actions">
        <PageActions markdown={markdown} editUrl={editUrl} path={path} />
      </div>
    </details>
  );
}

/* ---------- Feedback ---------- */

export function Feedback() {
  const [sent, setSent] = useState(false);
  const thanks = useRef<HTMLParagraphElement>(null);
  return (
    <section className="page-feedback">
      <div className="page-feedback-row">
        {sent ? (
          <p className="page-feedback-thanks" role="status" tabIndex={-1} ref={thanks}>
            Thanks for your feedback!
          </p>
        ) : (
          <>
            <p className="page-feedback-q">Was this page helpful?</p>
            <div className="page-feedback-actions">
              {(["yes", "no"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  className="feedback-button"
                  onClick={() => {
                    setSent(true);
                    requestAnimationFrame(() => thanks.current?.focus());
                  }}
                >
                  {value === "yes" ? (
                    <ThumbsUp width={16} height={16} aria-hidden="true" />
                  ) : (
                    <ThumbsDown width={16} height={16} aria-hidden="true" />
                  )}
                  {value === "yes" ? "Yes" : "No"}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
