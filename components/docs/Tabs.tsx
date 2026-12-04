"use client";

import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";
import { CopyButton } from "./CopyButton";

type TabSpec = { label: string; icon?: ReactNode; copy?: string; panel: ReactNode };

// Accessible tabs: arrow keys move between tabs, Home/End jump to the ends.
export function Tabs({ tabs, variant = "code" }: { tabs: TabSpec[]; variant?: "code" | "provider" }) {
  const [active, setActive] = useState(0);
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const last = tabs.length - 1;
    const next =
      event.key === "ArrowRight"
        ? active === last
          ? 0
          : active + 1
        : event.key === "ArrowLeft"
          ? active === 0
            ? last
            : active - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : -1;
    if (next < 0) return;
    event.preventDefault();
    setActive(next);
    refs.current[next]?.focus();
  };

  const current = tabs[active];
  return (
    <div className={variant === "provider" ? "provider-tabs" : "doc-tabs"}>
      <div className="tabs-bar">
        <div role="tablist" className="tabs-list" aria-orientation="horizontal">
          {tabs.map((tab, i) => (
            <button
              key={tab.label}
              ref={(el) => {
                refs.current[i] = el;
              }}
              id={`${id}-tab-${i}`}
              role="tab"
              type="button"
              aria-selected={i === active}
              aria-controls={`${id}-panel-${i}`}
              tabIndex={i === active ? 0 : -1}
              onClick={() => setActive(i)}
              onKeyDown={onKeyDown}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
        {variant === "code" && current.copy ? (
          <div className="tabs-actions">
            <CopyButton text={current.copy} />
          </div>
        ) : null}
      </div>
      {tabs.map((tab, i) => (
        <div
          key={tab.label}
          role="tabpanel"
          id={`${id}-panel-${i}`}
          aria-labelledby={`${id}-tab-${i}`}
          hidden={i !== active}
          className="tabs-panel"
        >
          {tab.panel}
        </div>
      ))}
    </div>
  );
}
