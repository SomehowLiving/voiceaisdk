"use client";

import p from "./pixel.module.css";
import { PixelStage, Tag, type Pen } from "./PixelStage";
import { ProviderMark } from "../providers/ProviderMark";

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeInOut = (x: number) => {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
};
const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const hash = (n: number) => {
  const t = 43758.5453 * Math.sin(127.1 * n);
  return t - Math.floor(t);
};

// Palette shared by every diagram.
const BOX = "#111216";
const DIM = "#2a2c33";
const MID = "#3a3d44";
const SOFT = "#5b5f69";
const WHITE = "#e6eaf0";
const AMBER = "#efa43b";
const LIGHT = "#ffd08a";
const DARK = "#a86a1e";
const PATH = "#5a4220";
const GREEN = "#8fbf8a";
const RED = "#c98585";

// The session: an amber block with a lit top edge.
function block(pen: Pen, x: number, y: number, size: number, alpha = 1) {
  pen.rect(x, y, size, size, AMBER, alpha);
  pen.rect(x, y, size, 2, LIGHT, alpha);
  pen.rect(x + size - 2, y + 2, 2, size - 2, DARK, alpha);
  pen.rect(x, y + Math.round(0.3 * size), size - 2, 1, DARK, alpha);
}

function outline(pen: Pen, x: number, y: number, w: number, h: number, color: string, alpha = 1) {
  pen.rect(x, y, w, 1, color, alpha);
  pen.rect(x, y + h - 1, w, 1, color, alpha);
  pen.rect(x, y, 1, h, color, alpha);
  pen.rect(x + w - 1, y, 1, h, color, alpha);
}

function dashed(pen: Pen, x: number, y: number, w: number, h: number, color: string, on = 3, off = 2) {
  for (let i = 0; i < w; i += on + off) {
    pen.rect(x + i, y, Math.min(on, w - i), 1, color);
    pen.rect(x + i, y + h - 1, Math.min(on, w - i), 1, color);
  }
  for (let i = 0; i < h; i += on + off) {
    pen.rect(x, y + i, 1, Math.min(on, h - i), color);
    pen.rect(x + w - 1, y + i, 1, Math.min(on, h - i), color);
  }
}

// A phone handset, standing in for the caller.
function phone(pen: Pen, x: number, y: number, color: string) {
  pen.rect(x, y, 4, 3, color);
  pen.rect(x, y + 2, 2, 6, color);
  pen.rect(x, y + 7, 4, 3, color);
}

/* ---------- Swap: the same code routed to a different provider ---------- */

const SWAP_PROVIDERS = [
  { id: "openai", name: "OpenAI Realtime", color: "#f5f5f5" },
  { id: "deepgram", name: "Deepgram", color: "#13ef93" },
  { id: "cartesia", name: "Cartesia", color: "#7b8cff" },
  { id: "aws", name: "AWS", color: "#ff9900" },
  { id: "gladia", name: "Gladia", color: "#ff4fb8" },
];

const SWAP_PATHS = SWAP_PROVIDERS.map((_, i) => {
  const pts: [number, number][] = [];
  const target = 12 + 14 * i;
  for (let x = 70; x < 104; x++) pts.push([x, 40]);
  for (let s = 0; s <= 40; s++) {
    const t = s / 40;
    const e = t * t * (3 - 2 * t);
    pts.push([104 + 40 * t, 40 + (target - 40) * e]);
  }
  for (let x = 145; x <= 187; x++) pts.push([x, target]);
  return pts;
});

function drawSwap(pen: Pen, t: number) {
  const which = Math.floor(t / 2.8) % SWAP_PROVIDERS.length;
  const local = t % 2.8;
  const travel = easeInOut(local / 1.3);
  const path = SWAP_PATHS[which];
  const head = Math.round(travel * (path.length - 1));
  pen.rect(12, 18, 54, 44, BOX);
  outline(pen, 12, 18, 54, 44, DIM);
  // The code panel: a few lines, with the import line highlighted.
  [30, 22, 38, 26, 34, 18].forEach((w, i) => pen.rect(18, 25 + 5 * i, w, 2, i === 0 ? PATH : MID));
  SWAP_PATHS.forEach((pts, i) => {
    for (let k = 0; k < pts.length; k += 2) if (pts[k][0] < 178) pen.rect(pts[k][0], pts[k][1], 1, 1, i === which ? PATH : DIM);
  });
  for (let k = 0; k <= head; k++) if (path[k][0] < 178) pen.rect(path[k][0], path[k][1], 1, 1, AMBER);
  const dir = Math.sign(12 + 14 * which - 40);
  pen.rect(102, 38, 5, 5, BOX);
  outline(pen, 102, 38, 5, 5, AMBER);
  pen.rect(107, 40 + 2 * dir, 2, 1, AMBER);
  SWAP_PROVIDERS.forEach((prov, i) => {
    const y = 12 + 14 * i;
    const lit = i === which;
    const on = lit ? span(local, 1.3, 1.55) : 0;
    outline(pen, 178, y - 5, 18, 11, lit ? prov.color : DIM, lit ? 0.4 + 0.6 * on : 1);
    if (on > 0) pen.rect(179, y - 4, 16, 9, prov.color, 0.18 * on);
  });
  const [hx, hy] = path[head];
  if (travel < 1) {
    for (let k = 1; k <= 3; k++) {
      const tail = path[Math.max(0, head - 4 * k)];
      pen.rect(tail[0] - 1, tail[1] - 1, 2, 2, AMBER, 0.5 - 0.14 * k);
    }
  }
  block(pen, hx - 4, hy - 4, 8, 1 - span(local, 2.55, 2.8));
}

export function SwapDiagram() {
  return (
    <PixelStage
      className={p.swap}
      cols={240}
      rows={80}
      draw={drawSwap}
      stillAt={1.9}
      step={(t) => (Math.floor(t / 2.8) % SWAP_PROVIDERS.length) * 2 + +(t % 2.8 >= 1.3)}
      label="The same code, sent by a switch to OpenAI Realtime, Deepgram, Cartesia, AWS or Gladia in turn."
      overlay={(state) => (
        <>
          <Tag x={39} y={12} cols={240} rows={80}>
            your code
          </Tag>
          <Tag x={39} y={68} cols={240} rows={80} minor>
            unchanged
          </Tag>
          <Tag x={104} y={50} cols={240} rows={80} minor>
            adapter
          </Tag>
          {SWAP_PROVIDERS.map((prov, i) => (
            <span
              key={prov.id}
              className={`${p.logo} ${2 * i + 1 === state ? p.logoLit : ""}`}
              style={
                {
                  "--x": `${(202 / 240) * 100}%`,
                  "--y": `${((12 + 14 * i - 6) / 80) * 100}%`,
                  "--w": "5%",
                } as React.CSSProperties
              }
            >
              <ProviderMark id={prov.id} size={48} />
            </span>
          ))}
          {state % 2 === 1 && (
            <Tag x={218} y={12 + 14 * Math.floor(state / 2)} cols={240} rows={80} align="left" tone="lit" minor>
              {SWAP_PROVIDERS[Math.floor(state / 2)].name}
            </Tag>
          )}
        </>
      )}
    />
  );
}

/* ---------- Transcribe: audio in, transcript out, ok or ok: false ---------- */

const LINES = [26, 16, 32, 20, 12];

function drawTranscribe(pen: Pen, t: number) {
  const local = t % 4.4;
  const failed = Math.floor(t / 4.4) % 2 === 1;
  const fade = 1 - span(local, 4.1, 4.4);
  pen.rect(28, 4, 40, 10, "#17181c");
  outline(pen, 28, 4, 40, 10, DIM);
  // A small live waveform inside the input box while audio arrives.
  if (local < 0.85) {
    for (let i = 0; i < 8; i++) {
      const h = 1 + Math.round(5 * Math.abs(Math.sin(9 * t + i * 1.1)));
      pen.rect(32 + i * 4, 9 - Math.floor(h / 2), 2, h, failed ? SOFT : WHITE, 0.8);
    }
  } else {
    for (let i = 0; i < 8; i++) pen.rect(32 + i * 4, 8, 2, 1, MID);
  }
  const drop = easeOut(span(local, 0.35, 0.8));
  if (local > 0.35 && local < 0.85) pen.rect(47, 15 + 10 * drop, 3, 3, AMBER);
  const busy = local > 0.8 && local < 3;
  block(pen, 40, 26, 16, busy ? 1 : 0.35);
  if (busy) {
    for (let i = 0; i < 4; i++) {
      if (hash(7 * Math.floor(9 * t) + i) > 0.45) pen.rect(43 + (i % 2) * 6, 33 + 4 * Math.floor(i / 2), 3, 2, LIGHT);
    }
  }
  const shown = failed ? 2 : LINES.length;
  LINES.slice(0, shown).forEach((w, i) => {
    const grow = easeOut(span(local, 1 + 0.32 * i, 1.25 + 0.32 * i));
    if (grow <= 0) return;
    const last = i === shown - 1;
    pen.rect(22, 47 + 4 * i, Math.round(w * grow), 2, last ? (failed ? RED : GREEN) : MID, fade);
  });
  const result = span(local, 2.9, 3.1) * fade;
  if (result > 0) pen.rect(46, 20, 4, 3, failed ? RED : GREEN, result);
}

export function TranscribeDiagram() {
  return (
    <PixelStage
      cols={96}
      rows={72}
      draw={drawTranscribe}
      stillAt={3.4}
      step={(t) => {
        const local = t % 4.4;
        if (local < 2.9 || local > 4.1) return 0;
        return Math.floor(t / 4.4) % 2 === 1 ? 2 : 1;
      }}
      label="Audio streams into the session, transcript lines come out, and the result comes back as ok or ok: false."
      overlay={(state) => (
        <>
          {state > 0 && (
            <Tag x={48} y={69} cols={96} rows={72} tone={state === 1 ? "ok" : "fail"}>
              {state === 1 ? "final · ok: true" : "no speech · ok: false"}
            </Tag>
          )}
        </>
      )}
    />
  );
}

/* ---------- Speak: text goes to a voice, audio chunks stream to the caller ---------- */

function drawSpeak(pen: Pen, t: number) {
  const local = t % 5;
  const fade = 1 - span(local, 4.6, 5);
  // Your text: a speech bubble with lines.
  pen.rect(8, 15, 24, 15, MID);
  pen.rect(8, 15, 24, 2, SOFT);
  pen.rect(11, 30, 4, 3, MID);
  pen.rect(12, 20, 16, 1, SOFT);
  pen.rect(12, 24, 11, 1, SOFT);
  block(pen, 66, 13, 20);
  for (let i = 0; i < 3; i++) {
    const pulse = span(local, 0.95 + 0.45 * i, 1 + 0.45 * i) * (1 - span(local, 1 + 0.45 * i, 1.3 + 0.45 * i));
    if (pulse > 0) outline(pen, 64, 11, 24, 24, LIGHT, pulse);
  }
  for (let i = 0; i < 3; i++) {
    const k = easeInOut(span(local, 0.3 + 0.45 * i, 0.95 + 0.45 * i));
    if (k <= 0 || k >= 1) continue;
    const x = 19 + 51 * k;
    const y = 18 - 12 * Math.sin(k * Math.PI);
    pen.rect(x, y, 6, 4, WHITE);
    pen.rect(x + 1, y + 1, 4, 1, SOFT);
  }
  pen.rect(8, 54, 62, 1, DIM);
  for (let i = 0; i < 4; i++) {
    const on = easeOut(span(local, 1.9 + 0.3 * i, 2.1 + 0.3 * i));
    outline(pen, 9 + 16 * i, 52, 5, 5, on > 0 ? AMBER : DIM, on > 0 ? fade : 1);
    if (on > 0) pen.rect(10 + 16 * i, 53, 3, 3, AMBER, on * fade);
  }
  const send = easeInOut(span(local, 3.3, 3.9));
  if (send > 0 && send < 1) pen.rect(60 + 18 * send, 53, 3, 3, LIGHT);
  phone(pen, 82, 49, span(local, 3.9, 4.1) * fade > 0.5 ? AMBER : MID);
}

export function SpeakDiagram() {
  return (
    <PixelStage
      cols={96}
      rows={72}
      draw={drawSpeak}
      stillAt={4.2}
      label="Text travels into the voice, then audio chunks stream out to the caller."
      overlay={() => (
        <>
          <Tag x={19} y={39} cols={96} rows={72}>
            your text
          </Tag>
          <Tag x={76} y={39} cols={96} rows={72}>
            voice
          </Tag>
          <Tag x={36} y={64} cols={96} rows={72}>
            audio
          </Tag>
          <Tag x={85} y={64} cols={96} rows={72}>
            caller
          </Tag>
        </>
      )}
    />
  );
}

/* ---------- Conversation: connect, listen, get interrupted, speak, end ---------- */

const STATES = ["connected", "listening", "interrupted", "speaking", "ended"];

const convoState = (t: number) => {
  const l = t % 7.2;
  const s = l < 1.4 ? 0 : l < 3.4 ? 1 : l < 4.8 ? 2 : l < 5.6 ? 3 : 4;
  return s + 10 * Number(l >= 2.5 && l < 6.4);
};

function drawConversation(pen: Pen, t: number) {
  const l = t % 7.2;
  const s = convoState(t) % 10;
  const slide = easeInOut(span(l, 2.1, 2.8));
  const gone = span(l, 6.2, 6.8);
  if (slide > 0 && gone < 1) {
    const x = Math.round(32 + 34 * slide);
    if (slide < 1) block(pen, x, 22, 16, 0.35);
    dashed(pen, x, 22, 16, 16, DARK, 2, 2);
    if (gone > 0) pen.rect(x, 22, 16, 16, "#0a0a0c", gone);
  }
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const i = 4 * r + c;
      let x = 32 + 4 * c;
      let y = 22 + 4 * r;
      let a = 1;
      if (s === 0) {
        const e = easeOut(span(l, 0.04 * i, 0.04 * i + 0.7));
        x += (hash(i) - 0.5) * 70 * (1 - e);
        y += (hash(i + 30) - 0.5) * 40 * (1 - e);
        a = e;
      } else if (s === 4) {
        const e = span(l, 5.6 + 0.3 * hash(i), 6.6);
        x += (hash(i + 60) - 0.5) * 30 * e;
        y += e * e * 36;
        a = 1 - e;
      }
      const top = r === 0;
      const right = c === 3;
      const color = s === 2 ? (top ? "#d6e2f7" : right ? "#4f5f80" : "#9cb8e6") : top ? LIGHT : right ? DARK : AMBER;
      pen.rect(x, y, 4, 4, color, a);
    }
  }
  if (s === 1 || s === 3) {
    // Listening sweeps a scan line; speaking pulses bars above the block.
    if (s === 1) pen.rect(32 + Math.round(((1.6 * l) % 1) * 14), 28, 2, 8, "#fff4de", 0.7);
    else
      for (let i = 0; i < 4; i++) {
        const h = 1 + Math.round(4 * Math.abs(Math.sin(10 * t + i)));
        pen.rect(33 + 4 * i, 19 - h, 2, h, WHITE, 0.8);
      }
  }
  if (s === 2) {
    pen.rect(37, 14, 2, 5, WHITE);
    pen.rect(41, 14, 2, 5, WHITE);
  }
}

export function ConversationDiagram() {
  return (
    <PixelStage
      cols={96}
      rows={72}
      draw={drawConversation}
      stillAt={2.9}
      step={convoState}
      label="A session connects, listens, is interrupted by the caller, speaks again and ends."
      overlay={(state) =>
        state >= 10 && (
          <Tag x={74} y={44} cols={96} rows={72}>
            transcript
          </Tag>
        )
      }
      below={(state) => (
        <div className={p.timeline}>
          {STATES.map((name, i) => (
            <span key={name} className={i === state % 10 ? p.now : undefined}>
              {name}
            </span>
          ))}
        </div>
      )}
    />
  );
}

/* ---------- Tests: three tests pass against mock(), network cut off ---------- */

const TESTS = [30, 22, 34];
const passed = (t: number) => {
  const l = t % 4.6;
  return TESTS.filter((_, i) => l > 1 + 0.8 * i).length;
};

function drawTests(pen: Pen, t: number) {
  const l = t % 4.6;
  const fade = 1 - span(l, 4.25, 4.6);
  dashed(pen, 2, 6, 76, 50, DARK);
  block(pen, 10, 24, 14);
  TESTS.forEach((w, i) => {
    const y = 18 + 12 * i;
    const running = l > 0.5 + 0.8 * i && l <= 1 + 0.8 * i;
    const done = l > 1 + 0.8 * i;
    pen.rect(38, y + 1, w, 2, MID);
    if (running) pen.rect(32, y, 4, 4, AMBER, 0.5 + 0.5 * Math.sin(18 * t));
    else if (done) pen.rect(32, y, 4, 4, GREEN, fade);
    else outline(pen, 32, y, 4, 4, DIM);
  });
  for (let x = 79; x < 92; x += 3) pen.rect(x, 31, 2, 1, DIM);
  const blink = Math.floor(1.5 * t) % 2 === 0 ? 1 : 0.4;
  for (const [dx, dy] of [
    [0, -2],
    [2, -2],
    [1, -1],
    [0, 0],
    [2, 0],
  ])
    pen.rect(84 + dx, 31 + dy, 1, 1, RED, blink);
  // The provider's cloud, unreachable from the test.
  pen.rect(97, 27, 6, 3, MID);
  pen.rect(95, 29, 12, 3, MID);
  pen.rect(94, 31, 14, 3, MID);
}

export function TestsDiagram() {
  return (
    <PixelStage
      className={p.tests}
      cols={112}
      rows={64}
      draw={drawTests}
      stillAt={3.8}
      step={passed}
      label="Three tests pass against the mock voice session inside the test process, with the network cut off."
      overlay={(state) => (
        <>
          <Tag x={5} y={2} cols={112} rows={64} align="left">
            your test process
          </Tag>
          <Tag x={101} y={41} cols={112} rows={64}>
            network
          </Tag>
          <Tag x={40} y={61} cols={112} rows={64} tone={state === 3 ? "ok" : undefined}>
            {`${state} pass · 0 fail`}
          </Tag>
        </>
      )}
    />
  );
}
