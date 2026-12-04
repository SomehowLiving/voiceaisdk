"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import s from "../site/site.module.css";
import { ArrowIcon, Brackets } from "../site/icons";
import { DotMatrix, DOTS } from "./DotMatrix";
import { PROVIDER_SLIDES } from "./scenes";

const N = PROVIDER_SLIDES.length;
const SLOTS = Array.from({ length: 3 * N }, (_, i) => i);
const REDUCED = "(prefers-reduced-motion: reduce)";

export function ProvidersCarousel() {
  const track = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  const [active, setActive] = useState(N + 1);
  const activeRef = useRef(active);
  useLayoutEffect(() => {
    activeRef.current = active;
  });
  const current = active % N;

  const geometry = useCallback(() => {
    const el = track.current;
    const a = el?.children[0];
    const b = el?.children[1];
    if (!el || !(a instanceof HTMLElement) || !(b instanceof HTMLElement)) return null;
    const pitch = b.offsetLeft - a.offsetLeft;
    const pad = (el.clientWidth - a.clientWidth) / 2;
    return { el, pitch, start: a.offsetLeft - pad };
  }, []);

  const scrollToSlot = useCallback(
    (slot: number, animate = true) => {
      const g = geometry();
      if (!g) return;
      const smooth = animate && !window.matchMedia(REDUCED).matches;
      g.el.scrollTo({ left: g.start + slot * g.pitch, behavior: smooth ? "smooth" : "auto" });
    },
    [geometry],
  );

  const goTo = useCallback(
    (index: number) => {
      const now = activeRef.current;
      let slot = now - (now % N) + index;
      if (slot - now > N / 2) slot -= N;
      if (now - slot > N / 2) slot += N;
      scrollToSlot(slot);
    },
    [scrollToSlot],
  );

  useEffect(() => {
    const g = geometry();
    if (!g) return;
    const { el } = g;
    el.scrollLeft = g.start + (N + 1) * g.pitch;
    let raf = 0;
    let settle = 0;
    const measure = () => {
      raf = 0;
      const geo = geometry();
      if (!geo) return;
      const pos = (el.scrollLeft - geo.start) / geo.pitch;
      Array.from(el.children).forEach((child, i) => {
        if (child instanceof HTMLElement) child.style.setProperty("--d", Math.min(1, Math.abs(i - pos)).toFixed(3));
      });
      const ind = indicator.current;
      if (ind) {
        const p = ((pos % N) + N) % N;
        const dots = ind.parentElement?.querySelectorAll("button");
        const step = dots && dots.length > 1 ? dots[1].offsetLeft - dots[0].offsetLeft : 0;
        const x = (p > N - 1 ? (N - 1) * (N - p) : p) * step;
        ind.style.transform = `translateX(${x.toFixed(1)}px)`;
      }
      const nearest = Math.round(pos);
      if (nearest !== activeRef.current) setActive(nearest);
    };
    const recentre = () => {
      const geo = geometry();
      if (!geo) return;
      const slot = Math.round((el.scrollLeft - geo.start) / geo.pitch);
      if (slot < N || slot >= 2 * N) {
        const delta = slot < N ? N : -N;
        const hadFocus = el.children[slot]?.contains(document.activeElement);
        el.scrollLeft += delta * geo.pitch;
        setActive(slot + delta);
        if (hadFocus) {
          requestAnimationFrame(() =>
            (el.children[slot + delta]?.querySelector("a") as HTMLElement | null)?.focus({ preventScroll: true }),
          );
        }
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
      window.clearTimeout(settle);
      settle = window.setTimeout(recentre, 160);
    };
    const onResize = () => {
      const geo = geometry();
      if (!geo) return;
      el.scrollLeft = geo.start + activeRef.current * geo.pitch;
      measure();
    };
    measure();
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(settle);
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, [geometry]);

  return (
    <>
      <div
        className={s.carousel}
        ref={track}
        tabIndex={0}
        role="region"
        aria-roledescription="carousel"
        aria-label="Providers"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") scrollToSlot(active + 1);
          if (e.key === "ArrowLeft") scrollToSlot(active - 1);
        }}
      >
        {SLOTS.map((slot) => {
          const p = PROVIDER_SLIDES[slot % N];
          const isActive = slot === active;
          const offCopy = Math.floor(slot / N) !== 1;
          return (
            <article
              key={slot}
              className={`${s.card} ${isActive ? s.cardActive : ""}`}
              aria-roledescription="slide"
              aria-label={`${(slot % N) + 1} of ${N}: ${p.name}`}
              aria-hidden={(offCopy && !isActive) || undefined}
            >
              <div className={s.cardArt}>
                {Math.abs(slot - active) <= 1 && (
                  <DotMatrix paint={p.paint} dots={DOTS} fps={30} stillAt={3} className={s.cardCanvas} />
                )}
              </div>
              <div className={s.cardText}>
                <p className={s.cardName}>{p.name}</p>
                <p className={s.cardLine}>{p.line}</p>
                <Link href={p.href} className={s.cardLink} tabIndex={isActive ? 0 : -1}>
                  Provider guide <ArrowIcon />
                </Link>
              </div>
              {isActive ? (
                <Brackets />
              ) : (
                <button
                  type="button"
                  className={s.cardSelect}
                  aria-label={`Show ${p.name}`}
                  tabIndex={offCopy ? -1 : 0}
                  onClick={() => {
                    scrollToSlot(slot);
                    requestAnimationFrame(() => {
                      const link = track.current?.children[slot]?.querySelector("a");
                      (link ?? track.current)?.focus({ preventScroll: true });
                    });
                  }}
                />
              )}
            </article>
          );
        })}
      </div>
      <div className={s.dots} role="group" aria-label="Choose a provider">
        <span className={s.dotIndicator} ref={indicator} aria-hidden="true" />
        {PROVIDER_SLIDES.map((p, i) => (
          <button
            key={p.id}
            type="button"
            className={s.dot}
            aria-label={p.name}
            aria-current={i === current}
            onClick={() => goTo(i)}
          />
        ))}
      </div>
    </>
  );
}
