import type { Lang } from "@/lib/docs/blocks";
import { CopyButton } from "./CopyButton";
import { LANG_ICON_PATHS } from "./langIcons";
import { LANG_LABEL, TOKEN_COLORS, tokenize } from "./highlight";

export function CodeLines({ lang, code }: { lang: Lang; code: string }) {
  const lines = tokenize(lang, code);
  return (
    <code>
      {lines.map((tokens, n) => (
        <span className="line" key={n}>
          {tokens.map((token, i) => (
            <span
              key={i}
              style={{
                color: TOKEN_COLORS[token.kind],
                fontStyle: token.kind === "comment" ? "italic" : undefined,
              }}
            >
              {token.text}
            </span>
          ))}
          {n < lines.length - 1 ? "\n" : null}
        </span>
      ))}
    </code>
  );
}

export function LangIcon({ lang }: { lang: Lang }) {
  const d = LANG_ICON_PATHS[lang];
  if (!d) return null;
  return (
    <svg className="code-lang-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill="currentColor" />
    </svg>
  );
}

// A fenced code block with a header showing the language (or file name) and a copy button.
export function CodeBlock({ lang, code, title }: { lang: Lang; code: string; title?: string }) {
  const hasIcon = Boolean(LANG_ICON_PATHS[lang]);
  return (
    <div className="code-block" data-language={lang}>
      <div className="code-head" data-icon={hasIcon ? "" : undefined}>
        <LangIcon lang={lang} />
        <span>{title ?? LANG_LABEL[lang]}</span>
      </div>
      <pre tabIndex={0}>
        <CodeLines lang={lang} code={code} />
      </pre>
      <CopyButton text={code} />
    </div>
  );
}

// A bare block without a header, used inside tabs.
export function PlainCode({ lang, code, copy = true }: { lang: Lang; code: string; copy?: boolean }) {
  return (
    <div className="code-plain" data-language={lang}>
      <pre tabIndex={0}>
        <CodeLines lang={lang} code={code} />
      </pre>
      {copy ? <CopyButton text={code} /> : null}
    </div>
  );
}
