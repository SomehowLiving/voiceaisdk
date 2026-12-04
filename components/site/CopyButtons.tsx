"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import s from "./site.module.css";
import h from "../home/home.module.css";
import { ArrowIcon } from "./icons";
import { copyText } from "@/lib/clipboard";
import { QUICKSTART_PROMPT, ROUTES } from "@/lib/site";

type CopyState = "idle" | "copied" | "failed";

export function DocsButton() {
  return (
    <Link className={s.primary} href={ROUTES.docs}>
      Read the docs
      <ArrowIcon />
    </Link>
  );
}

export function CopyCommand({ command }: { command: string }) {
  const [state, setState] = useState<CopyState>("idle");
  const onClick = useCallback(async () => {
    try {
      await copyText(command);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 1600);
  }, [command]);
  return (
    <button type="button" className={s.command} aria-label={`Copy: ${command}`} onClick={onClick}>
      <span>{command}</span>
      <span className={s.commandHint} aria-live="polite">
        {state === "copied" ? "copied" : state === "failed" ? "failed" : "copy"}
      </span>
    </button>
  );
}

// Small marks for the agent chips. Simple geometric glyphs, not vendor logos.
const AGENT_MARKS: Record<string, React.ReactNode> = {
  claude: (
    <svg viewBox="0 0 16 16" fill="currentColor">
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x="7.2" y="1" width="1.6" height="6.4" transform={`rotate(${i * 45} 8 8)`} />
      ))}
    </svg>
  ),
  chatgpt: (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
      <path d="M8 1.8 13.4 4.9v6.2L8 14.2 2.6 11.1V4.9z" />
      <path d="M8 5.2 10.6 6.7v2.9L8 11.1 5.4 9.6V6.7z" />
    </svg>
  ),
  grok: (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="7.4" cy="8.6" r="4.6" />
      <path d="M3.5 13.5 13.5 2.5" />
    </svg>
  ),
  cursor: (
    <svg viewBox="0 0 16 16" fill="currentColor">
      <path d="M8 1.5 14 5v6l-6 3.5L2 11V5z" opacity=".55" />
      <path d="M8 1.5 14 5 8 8.5 2 5z" />
    </svg>
  ),
};

export function CopyPrompt() {
  const [state, setState] = useState<CopyState>("idle");
  const onClick = useCallback(async () => {
    try {
      await copyText(QUICKSTART_PROMPT);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 1800);
  }, []);
  return (
    <>
      <button
        type="button"
        className={h.prompt}
        data-copied={state === "copied" || undefined}
        onClick={onClick}
        aria-label="Copy quick start prompt for your agent"
      >
        <span className={h.agents} aria-hidden="true">
          {(["claude", "chatgpt", "grok", "cursor"] as const).map((a) => (
            <i key={a} className={`${h.agent} ${h[a]}`}>
              {AGENT_MARKS[a]}
            </i>
          ))}
        </span>
        <span className={h.promptLabel}>
          <span>{state === "failed" ? "Couldn't copy, try again" : "Copy quick start prompt"}</span>
          <span className={h.promptDone}>Copied to clipboard</span>
        </span>
      </button>
      <span className={h.srOnly} role="status">
        {state === "copied" ? "Prompt copied to clipboard" : state === "failed" ? "Copy failed" : ""}
      </span>
    </>
  );
}

export function HeroActions() {
  return (
    <div className={s.heroActions}>
      <DocsButton />
      <CopyPrompt />
    </div>
  );
}
