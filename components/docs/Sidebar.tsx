"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NAV, type NavGroup, type NavItem, type NavLink } from "@/lib/docs/nav";
import { ProviderMark } from "@/components/providers/ProviderMark";
import { DocIcon } from "./DocIcon";

const normalize = (path: string) => (path.length > 1 ? path.replace(/\/$/, "") : path);

function contains(group: NavGroup, path: string): boolean {
  if (group.href === path) return true;
  return group.items.some((item) => (item.kind === "link" ? item.href === path : contains(item, path)));
}

function LinkIcon({ item }: { item: Pick<NavLink, "icon" | "mark"> }) {
  if (item.mark) return <ProviderMark id={item.mark} size={14} className="nav-icon" />;
  if (item.icon) return <DocIcon name={item.icon} size={14} className="nav-icon" />;
  return null;
}

function NavLinkItem({ item, path }: { item: NavLink; path: string }) {
  return (
    <li>
      <Link className="nav-link" href={item.href} aria-current={item.href === path ? "page" : undefined}>
        <span className="nav-row">
          <LinkIcon item={item} />
          <span className="nav-label">{item.title}</span>
        </span>
      </Link>
    </li>
  );
}

function NavGroupItem({
  group,
  path,
  trail,
  toggled,
  onToggle,
}: {
  group: NavGroup;
  path: string;
  trail: string;
  toggled: Record<string, boolean>;
  onToggle: (key: string, open: boolean) => void;
}) {
  const key = `${trail}/${group.title}`;
  const open = toggled[key] ?? (group.defaultOpen || contains(group, path));
  const chevron = (
    <span className="nav-chevron" aria-hidden="true">
      <ChevronRight width={13} height={13} />
    </span>
  );
  return (
    <li className="nav-group">
      <details open={open} onToggle={(event) => onToggle(key, event.currentTarget.open)}>
        <summary
          className="nav-summary"
          onClick={(event) => {
            // The label of a linked group navigates; only the chevron area toggles.
            if (group.href && (event.target as HTMLElement).closest("a")) event.preventDefault();
          }}
        >
          {group.href ? (
            <Link className="nav-summary-link" href={group.href} aria-current={group.href === path ? "page" : undefined}>
              <LinkIcon item={group} />
              <span className="nav-label">{group.title}</span>
            </Link>
          ) : (
            <>
              <LinkIcon item={group} />
              <span className="nav-label">{group.title}</span>
            </>
          )}
          {chevron}
        </summary>
        <div className="nav-children">
          <NavList items={group.items} path={path} trail={key} toggled={toggled} onToggle={onToggle} />
        </div>
      </details>
    </li>
  );
}

function NavList({
  items,
  path,
  trail,
  toggled,
  onToggle,
}: {
  items: NavItem[];
  path: string;
  trail: string;
  toggled: Record<string, boolean>;
  onToggle: (key: string, open: boolean) => void;
}) {
  return (
    <ul className="nav-list">
      {items.map((item) =>
        item.kind === "link" ? (
          <NavLinkItem key={item.href + item.title} item={item} path={path} />
        ) : (
          <NavGroupItem key={item.title} group={item} path={path} trail={trail} toggled={toggled} onToggle={onToggle} />
        ),
      )}
    </ul>
  );
}

export function Sidebar() {
  const path = normalize(usePathname());
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const ref = useRef<HTMLElement>(null);

  // Keep the current page visible in the sidebar's own scroll area.
  useEffect(() => {
    const scroller = ref.current?.closest<HTMLElement>("[data-nav-drawer]");
    const active = ref.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!scroller || !active) return;
    const top = active.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    if (top < 0 || top > scroller.clientHeight - 40) {
      scroller.scrollTop += top - scroller.clientHeight / 3;
    }
  }, [path]);

  return (
    <nav ref={ref} aria-label="Docs">
      <NavList
        items={NAV}
        path={path}
        trail=""
        toggled={toggled}
        onToggle={(key, open) => setToggled((prev) => (prev[key] === open ? prev : { ...prev, [key]: open }))}
      />
    </nav>
  );
}
