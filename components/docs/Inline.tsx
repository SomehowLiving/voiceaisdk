import Link from "next/link";
import type { ReactNode } from "react";
import { ProviderMark } from "@/components/providers/ProviderMark";

// Renders the inline markdown subset used in docs content:
// `code`, **bold**, *em*, [label](href) and @[provider-id] marks.
const PATTERN = /`([^`]+)`|\*\*(.+?)\*\*|\*([^*\s][^*]*?)\*|\[([^\]]+)\]\(([^)\s]+)\)|@\[([a-z0-9-]+)\]\s?/g;

export function Inline({ text }: { text: string }): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(PATTERN)) {
    const index = m.index ?? 0;
    if (index > last) out.push(text.slice(last, index));
    const [, codeText, bold, em, label, href, mark] = m;
    if (codeText !== undefined) out.push(<code key={key++}>{codeText}</code>);
    else if (bold !== undefined)
      out.push(
        <strong key={key++}>
          <Inline text={bold} />
        </strong>,
      );
    else if (em !== undefined)
      out.push(
        <em key={key++}>
          <Inline text={em} />
        </em>,
      );
    else if (label !== undefined && href !== undefined) {
      const content = <Inline text={label} />;
      out.push(
        href.startsWith("/") || href.startsWith("#") ? (
          <Link key={key++} href={href}>
            {content}
          </Link>
        ) : (
          <a key={key++} href={href} target="_blank" rel="noreferrer" data-external="">
            {content}
          </a>
        ),
      );
    } else if (mark !== undefined) {
      out.push(<ProviderMark key={key++} id={mark} size={15} className="cell-mark" />);
    }
    last = index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}
