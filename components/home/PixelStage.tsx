"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import p from "./pixel.module.css";

export type Pen = {
  ctx: CanvasRenderingContext2D;
  cols: number;
  rows: number;
  rect: (x: number, y: number, w: number, h: number, color: string, alpha?: number) => void;
};

const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

export function PixelStage({
  cols,
  rows,
  draw,
  stillAt,
  step,
  overlay,
  below,
  label,
  className,
}: {
  cols: number;
  rows: number;
  draw: (pen: Pen, t: number) => void;
  stillAt: number;
  step?: (t: number) => number;
  overlay?: (state: number) => ReactNode;
  below?: (state: number) => ReactNode;
  label: string;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState(() => (step ? step(stillAt) : 0));
  const reduced = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
  const drawRef = useRef(draw);
  const stepRef = useRef(step);
  useEffect(() => {
    drawRef.current = draw;
    stepRef.current = step;
  });

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    el.width = cols;
    el.height = rows;
    const pen: Pen = {
      ctx,
      cols,
      rows,
      rect(x, y, w, h, color, alpha = 1) {
        if (alpha <= 0 || w <= 0 || h <= 0) return;
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
        ctx.globalAlpha = 1;
      },
    };
    let last = NaN;
    const render = (t: number) => {
      ctx.clearRect(0, 0, cols, rows);
      drawRef.current(pen, t);
      const next = stepRef.current?.(t);
      if (next !== undefined && next !== last) {
        last = next;
        setState(next);
      }
    };
    if (reduced) {
      render(stillAt);
      return;
    }
    let raf = 0;
    let visible = false;
    let origin = 0;
    let elapsed = 0;
    const tick = (now: number) => {
      if (!origin) origin = now - elapsed * 1000;
      elapsed = (now - origin) / 1000;
      render(elapsed);
      raf = visible ? requestAnimationFrame(tick) : 0;
    };
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !raf) {
        origin = 0;
        raf = requestAnimationFrame(tick);
      }
    });
    io.observe(el);
    render(0);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [cols, rows, reduced, stillAt]);

  return (
    <div className={`${p.pixel} ${className ?? ""}`}>
      <div className={p.stage}>
        <canvas
          ref={canvas}
          role="img"
          aria-label={label}
          className={p.pixelCanvas}
          style={{ "--ratio": `${cols} / ${rows}` } as React.CSSProperties}
        />
        {overlay?.(state)}
      </div>
      {below?.(state)}
    </div>
  );
}

export function Tag({
  x,
  y,
  cols,
  rows,
  children,
  align = "center",
  tone,
  minor = false,
}: {
  x: number;
  y: number;
  cols: number;
  rows: number;
  children: ReactNode;
  align?: "center" | "left";
  tone?: "ok" | "fail" | "lit";
  minor?: boolean;
}) {
  return (
    <span
      className={`${p.tag} ${align === "center" ? p.center : ""} ${tone ? p[tone] : ""} ${minor ? p.minor : ""}`}
      style={{ "--x": `${(x / cols) * 100}%`, "--y": `${(y / rows) * 100}%` } as React.CSSProperties}
    >
      {children}
    </span>
  );
}
