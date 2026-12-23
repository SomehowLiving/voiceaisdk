"use client";

import s from "../site/site.module.css";
import h from "./home.module.css";
import { DotMatrix, DOTS } from "./DotMatrix";
import { closingPaint } from "./scenes";
import { CopyCommand, HeroActions } from "../site/CopyButtons";

export function Closing({ command }: { command: string }) {
  return (
    <section className={s.closing} aria-labelledby="closing-title">
      <DotMatrix paint={closingPaint} dots={DOTS} fps={15} stillAt={2} className={s.closingCanvas} />
      <div className={s.closingText}>
        <h2 id="closing-title" className={h.title}>
          Start from the source.
        </h2>
        <CopyCommand command={command} />
        <HeroActions />
      </div>
    </section>
  );
}
