import Link from "next/link";
import { Info, Lightbulb, TriangleAlert } from "lucide-react";
import type { Block, Card } from "@/lib/docs/blocks";
import { headingId } from "@/lib/docs/pages";
import { ProviderMark } from "@/components/providers/ProviderMark";
import { CodeBlock, PlainCode } from "./CodeBlock";
import { DocIcon } from "./DocIcon";
import { Inline } from "./Inline";
import { Tabs } from "./Tabs";

const CALLOUT_ICON = { note: Info, tip: Lightbulb, warning: TriangleAlert };

function CardItem({ card }: { card: Card }) {
  const body = (
    <div className="card-body">
      {card.mark || card.icon ? (
        <div className="card-icon">
          {card.mark ? <ProviderMark id={card.mark} size={20} /> : <DocIcon name={card.icon!} size={20} />}
        </div>
      ) : null}
      <p className="card-title">{card.title}</p>
      <div className="card-text">
        <p>
          <Inline text={card.text} />
        </p>
      </div>
    </div>
  );
  return card.href ? (
    <Link className="doc-card" href={card.href} data-card="">
      {body}
    </Link>
  ) : (
    <div className="doc-card">{body}</div>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "p":
      return (
        <p>
          <Inline text={block.text} />
        </p>
      );
    case "h2":
    case "h3": {
      const id = headingId(block);
      const Tag = block.type;
      return (
        <Tag id={id}>
          <a className="heading-anchor" href={`#${id}`}>
            <Inline text={block.text} />
          </a>
        </Tag>
      );
    }
    case "ul":
    case "ol": {
      const List = block.type;
      return (
        <List>
          {block.items.map((item, i) => (
            <li key={i}>
              <Inline text={item} />
            </li>
          ))}
        </List>
      );
    }
    case "code":
      return <CodeBlock lang={block.lang} code={block.code} title={block.title} />;
    case "tabs":
      return (
        <div className="not-prose">
          <Tabs
            tabs={block.tabs.map((tab) => ({
              label: tab.label,
              copy: tab.code,
              panel: <PlainCode lang={tab.lang} code={tab.code} copy={false} />,
            }))}
          />
        </div>
      );
    case "providerTabs":
      return (
        <div className="not-prose">
          <Tabs
            variant="provider"
            tabs={block.tabs.map((tab) => ({
              label: tab.label,
              icon: <ProviderMark id={tab.id} size={16} />,
              panel: (
                <>
                  <PlainCode lang={tab.lang} code={tab.code} />
                  <p className="tab-note">
                    <Inline text={tab.note} />
                  </p>
                </>
              ),
            }))}
          />
        </div>
      );
    case "callout": {
      const Icon = CALLOUT_ICON[block.kind];
      return (
        <aside className="callout" data-kind={block.kind}>
          <span className="callout-icon">
            <Icon width={16} height={16} aria-hidden="true" />
          </span>
          <div className="callout-body">
            {block.title ? <p className="callout-title">{block.title}</p> : null}
            <p>
              <Inline text={block.text} />
            </p>
          </div>
        </aside>
      );
    }
    case "cards":
      return (
        <div className="cards" style={{ "--cols": block.cols } as React.CSSProperties}>
          {block.items.map((card) => (
            <CardItem key={card.title} card={card} />
          ))}
        </div>
      );
    case "table":
      return (
        <div className="table-scroll" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {block.head.map((cell) => (
                  <th key={cell}>
                    <Inline text={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c}>
                      <Inline text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((block, i) => (
        <BlockView key={i} block={block} />
      ))}
    </>
  );
}
