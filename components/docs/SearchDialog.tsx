"use client";

import { useRouter } from "next/navigation";
import { CornerDownLeft, FileText, Hash, Search } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { SearchDoc } from "@/lib/docs/pages";

type Hit = {
  key: string;
  href: string;
  title: string;
  heading?: string;
  group: string;
  snippet: string;
  text: string;
  score: number;
};

const POPULAR = [
  "/docs",
  "/docs/getting-started/installation",
  "/docs/getting-started/quickstart",
  "/docs/getting-started/choose-a-provider",
  "/docs/providers",
  "/docs/providers/local",
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function terms(query: string) {
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0);
}

function snippetOf(text: string, words: string[], radius = 70) {
  const lower = text.toLowerCase();
  const first = words.map((w) => lower.indexOf(w)).filter((i) => i >= 0);
  const at = first.length ? Math.min(...first) : 0;
  const start = Math.max(0, at - radius);
  const end = Math.min(text.length, at + radius * 2);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

function search(index: SearchDoc[], query: string): Hit[] {
  const words = terms(query);
  if (!words.length) return [];
  const hits: Hit[] = [];
  for (const doc of index) {
    for (const section of doc.sections) {
      const heading = section.heading.toLowerCase();
      const title = doc.title.toLowerCase();
      const body = `${section.id ? "" : doc.description} ${section.text}`.toLowerCase();
      let score = 0;
      let all = true;
      for (const w of words) {
        const inTitle = title.includes(w);
        const inHeading = heading.includes(w);
        const inBody = body.includes(w);
        if (!inTitle && !inHeading && !inBody) {
          all = false;
          break;
        }
        score += (inTitle ? 6 : 0) + (inHeading ? 4 : 0) + (inBody ? 1 : 0);
      }
      if (!all) continue;
      if (!section.id) score += 2;
      const text = section.id ? section.text : `${doc.description} ${section.text}`;
      hits.push({
        key: `${doc.href}#${section.id}`,
        href: section.id ? `${doc.href}#${section.id}` : doc.href,
        title: doc.title,
        heading: section.id ? section.heading : undefined,
        group: doc.group,
        snippet: snippetOf(text, words),
        text,
        score,
      });
    }
  }
  hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  // Keep at most three sections per page so one long page doesn't crowd out the rest.
  const perPage = new Map<string, number>();
  return hits.filter((hit) => {
    const n = perPage.get(hit.title) ?? 0;
    perPage.set(hit.title, n + 1);
    return n < 3;
  });
}

function Highlight({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map(escapeRe).join("|")})`, "gi");
  const parts = text.split(re);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="search-mark">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [index, setIndex] = useState<SearchDoc[] | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [selected, setSelected] = useState(0);
  const [preview, setPreview] = useState(true);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      document.documentElement.setAttribute("data-search-open", "");
      input.current?.focus();
      input.current?.select();
    } else if (!open && dialog.open) {
      dialog.close();
    }
    if (!open) document.documentElement.removeAttribute("data-search-open");
  }, [open]);

  // Load the index the first time the dialog opens; it holds every page's text.
  useEffect(() => {
    if (!open || index) return;
    let live = true;
    import("@/lib/docs/pages").then((mod) => {
      if (live) setIndex(mod.searchIndex());
    });
    return () => {
      live = false;
    };
  }, [open, index]);

  const words = useMemo(() => terms(query), [query]);
  const allHits = useMemo(() => (index ? search(index, query) : []), [index, query]);
  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const hit of allHits) counts.set(hit.group, (counts.get(hit.group) ?? 0) + 1);
    return [...counts.entries()];
  }, [allHits]);

  const popular: Hit[] = useMemo(() => {
    if (!index) return [];
    return POPULAR.flatMap((href) => {
      const doc = index.find((d) => d.href === href);
      return doc
        ? [{ key: href, href, title: doc.title, group: doc.group, snippet: doc.description, text: doc.description, score: 0 }]
        : [];
    });
  }, [index]);

  const activeFilter = filter !== "All" && !groups.some(([g]) => g === filter) ? "All" : filter;
  const hits = words.length ? allHits.filter((h) => activeFilter === "All" || h.group === activeFilter) : popular;
  const current = hits[Math.min(selected, hits.length - 1)];

  const go = (hit: Hit | undefined) => {
    if (!hit) return;
    onClose();
    router.push(hit.href);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next =
        event.key === "ArrowDown" ? Math.min(hits.length - 1, selected + 1) : Math.max(0, selected - 1);
      setSelected(next);
      list.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(current);
    } else if (event.key.toLowerCase() === "j" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      setPreview((p) => !p);
    }
  };

  let body: ReactNode;
  if (!index) body = <p className="search-empty">Loading…</p>;
  else if (words.length && !hits.length) body = <p className="search-empty">No results found.</p>;
  else
    body = (
      <>
        <p className="search-group">{words.length ? "Results" : "Popular"}</p>
        {hits.map((hit, i) => (
          <a
            key={hit.key}
            href={hit.href}
            role="option"
            aria-selected={hit === current}
            data-index={i}
            className="search-item"
            onMouseMove={() => i !== selected && setSelected(i)}
            onClick={(event) => {
              event.preventDefault();
              go(hit);
            }}
          >
            <span className="search-item-icon">
              {hit.heading ? <Hash width={16} height={16} aria-hidden="true" /> : <FileText width={16} height={16} aria-hidden="true" />}
            </span>
            <span className="search-item-text">
              <span className="search-item-title">
                <Highlight text={hit.heading ? `${hit.title} › ${hit.heading}` : hit.title} words={words} />
              </span>
              {words.length ? (
                <span className="search-item-snippet">
                  <Highlight text={hit.snippet} words={words} />
                </span>
              ) : null}
            </span>
          </a>
        ))}
      </>
    );

  return (
    <dialog
      ref={ref}
      className="search-dialog"
      aria-label="Search docs"
      data-preview={preview ? "" : undefined}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      onKeyDown={onKeyDown}
    >
      <div className="search-top">
        <Search width={18} height={18} aria-hidden="true" />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label="Search docs"
          aria-expanded={hits.length > 0}
          aria-controls="docs-search-listbox"
          autoComplete="off"
          placeholder="Search documentation…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
        />
        <kbd>Esc</kbd>
      </div>
      <div className="search-grid">
        <div className="search-left">
          {words.length && allHits.length ? (
            <div className="search-filters">
              {[["All", allHits.length] as [string, number], ...groups].map(([name, count]) => (
                <button
                  key={name}
                  type="button"
                  className="search-filter"
                  aria-pressed={activeFilter === name}
                  onClick={() => {
                    setFilter(name);
                    setSelected(0);
                  }}
                >
                  {name}
                  <span>{count}</span>
                </button>
              ))}
            </div>
          ) : null}
          <div className="search-results" role="listbox" id="docs-search-listbox" aria-label="Search docs" ref={list}>
            {body}
          </div>
        </div>
        <div className="search-preview" aria-live="polite">
          {current ? (
            <>
              <p className="search-preview-path">
                {current.group}
                {current.heading ? ` / ${current.title}` : ""}
              </p>
              <p className="search-preview-title">{current.heading ?? current.title}</p>
              <p className="search-preview-text">
                <Highlight text={current.text.length > 900 ? `${current.text.slice(0, 900)}…` : current.text} words={words} />
              </p>
            </>
          ) : null}
        </div>
      </div>
      <div className="search-foot">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> navigate
        </span>
        <span>
          <kbd>
            <CornerDownLeft width={11} height={11} aria-hidden="true" />
          </kbd>{" "}
          open
        </span>
        <span className="search-foot-preview">
          <kbd>Ctrl J</kbd> preview
        </span>
      </div>
    </dialog>
  );
}
