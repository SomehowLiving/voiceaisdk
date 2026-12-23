import Link from "next/link";
import s from "./site.module.css";
import { ArrowIcon, BrandMark } from "./icons";
import { GITHUB_URL, ROUTES, SITE_NAME } from "@/lib/site";

// 5x7 pixel glyphs for the footer wordmark.
const GLYPHS: Record<string, string[]> = {
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  C: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
};

function Wordmark({ text }: { text: string }) {
  return (
    <div className={s.wordmark} aria-hidden="true">
      {text.split("").map((ch, i) => (
        <div className={s.glyph} key={i}>
          {(GLYPHS[ch] ?? []).flatMap((row, r) =>
            row.split("").map((px, c) => (
              <span key={`${r}-${c}`} className={px === "#" ? s.on : undefined} />
            )),
          )}
        </div>
      ))}
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className={s.footer}>
      <div className={s.footerTop}>
        <div className={s.footerBrand}>
          <Link className={s.brand} href="/">
            <BrandMark />
            <span>{SITE_NAME}</span>
          </Link>
          <p>
            A TypeScript SDK for voice agents that run on the device, on your server, or in the cloud. A
            developer preview, built in the open.
          </p>
        </div>
        <div className={s.footerCol}>
          <p className={s.eyebrow}>Docs</p>
          <Link href={ROUTES.quickstart}>Quickstart</Link>
          <Link href={ROUTES.providers}>Providers</Link>
          <Link href={ROUTES.integrations}>Connect audio</Link>
        </div>
        <div className={s.footerCol}>
          <p className={s.eyebrow}>Project</p>
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
          <Link href={ROUTES.blog}>Blog</Link>
          <Link href={ROUTES.security}>Security</Link>
          <Link href={ROUTES.roadmap}>Not built yet</Link>
        </div>
      </div>
      <div className={s.footerRow}>
        <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
          GitHub
          <ArrowIcon />
        </a>
        <Link href={ROUTES.benchmarks}>
          Benchmarks
          <ArrowIcon />
        </Link>
        <Link href={ROUTES.docs}>
          Docs
          <ArrowIcon />
        </Link>
      </div>
      <Wordmark text="VOICEAI" />
      <div className={s.footerBase}>
        <span>2026 VoiceAI SDK</span>
        <span>Developer preview</span>
      </div>
    </footer>
  );
}
