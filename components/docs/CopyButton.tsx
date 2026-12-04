"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { copyText } from "@/lib/clipboard";

export function CopyButton({ text, label = "Copy code" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="code-copy"
      aria-label={copied ? "Copied" : label}
      data-copied={copied ? "" : undefined}
      onClick={async () => {
        try {
          await copyText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        } catch {}
      }}
    >
      {copied ? <Check width={15} height={15} aria-hidden="true" /> : <Copy width={15} height={15} aria-hidden="true" />}
    </button>
  );
}
