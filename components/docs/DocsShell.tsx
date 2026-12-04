"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Menu, Search } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { BrandMark } from "@/components/site/icons";
import { GITHUB_URL, SITE_NAME } from "@/lib/site";
import { SearchDialog } from "./SearchDialog";
import { Sidebar } from "./Sidebar";

export function DocsShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [navPath, setNavPath] = useState(pathname);
  const [isMac, setIsMac] = useState(true);

  // Close the drawer after navigating.
  if (navPath !== pathname) {
    setNavPath(pathname);
    setNavOpen(false);
  }

  useEffect(() => {
    const root = document.documentElement;
    if (navOpen) root.setAttribute("data-nav-open", "");
    else root.removeAttribute("data-nav-open");
    return () => root.removeAttribute("data-nav-open");
  }, [navOpen]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- platform is only known in the browser
    setIsMac(/mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent));
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setSearchOpen((open) => !open);
      } else if (event.key === "Escape") {
        setNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="docs-root" data-nav-open={navOpen ? "" : undefined}>
      <header className="docs-header">
        <div className="docs-header-start">
          <button
            type="button"
            className="icon-button nav-toggle"
            aria-controls="docs-nav-drawer"
            aria-expanded={navOpen}
            aria-label="Toggle navigation"
            onClick={() => setNavOpen((open) => !open)}
          >
            <Menu width={20} height={20} aria-hidden="true" />
          </button>
          <Link className="docs-brand" href="/">
            <span className="docs-brand-mark" aria-hidden="true">
              <BrandMark />
            </span>
            <span className="docs-brand-name">{SITE_NAME}</span>
          </Link>
        </div>
        <div className="docs-header-spacer" />
        <div className="docs-header-end">
          <a className="docs-github" href={GITHUB_URL} target="_blank" rel="noreferrer">
            GitHub
            <ChevronRight width={14} height={14} aria-hidden="true" />
          </a>
          <button
            type="button"
            className="icon-button"
            aria-label="Search"
            aria-keyshortcuts="Meta+K Control+K"
            data-tooltip={isMac ? "Search (⌘K)" : "Search (Ctrl K)"}
            onClick={() => setSearchOpen(true)}
          >
            <Search width={18} height={18} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className="doc-grid">
        <aside id="docs-nav-drawer" className="nav-drawer" data-nav-drawer="" aria-label="Docs navigation">
          <Sidebar />
        </aside>
        {children}
      </div>
      <button
        type="button"
        className="nav-overlay"
        aria-label="Close navigation"
        tabIndex={-1}
        onClick={() => setNavOpen(false)}
      />
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
