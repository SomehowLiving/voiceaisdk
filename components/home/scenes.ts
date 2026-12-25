import type { Paint } from "./DotMatrix";

type Ctx = CanvasRenderingContext2D;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
export const hash = (n: number) => {
  const t = 43758.5453 * Math.sin(127.1 * n);
  return t - Math.floor(t);
};

function glow(ctx: Ctx, x: number, y: number, r: number, color: string, alpha: number) {
  if (alpha <= 0) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  ctx.globalAlpha = 1;
}

function band(ctx: Ctx, stops: [number, string][], y0: number, y1: number) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [at, c] of stops) g.addColorStop(at, c);
  ctx.fillStyle = g;
  ctx.fillRect(-60, y0, 600, y1 - y0);
}

// Frame a 480x400 scene so it fills the card, then fade the bottom under the caption.
function scene(draw: (ctx: Ctx, t: number) => void): Paint {
  return (ctx, w, h, t) => {
    const k = 1.2 * Math.max(w / 480, h / 400);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#08080a";
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(k, 0, 0, k, w / 2 - 240 * k, 0.4 * h - 170 * k);
    draw(ctx, t);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    const g = ctx.createLinearGradient(0, 0.6 * h, 0, h);
    g.addColorStop(0, "rgba(8,8,10,0)");
    g.addColorStop(1, "rgba(8,8,10,0.85)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0.6 * h, w, 0.4 * h);
  };
}

/* Whisper: a laptop with a live waveform on screen. */
const whisper = scene((ctx, t) => {
  band(ctx, [[0, "#0a0704"], [1, "#1c1309"]], -60, 460);
  glow(ctx, 240, 150, 240, "rgba(232,163,60,1)", 0.25);
  ctx.fillStyle = "#6a4a22";
  ctx.fillRect(116, 52, 248, 166);
  ctx.fillStyle = "#0b0805";
  ctx.fillRect(126, 62, 228, 146);
  ctx.fillStyle = "#a07636";
  ctx.beginPath();
  ctx.moveTo(96, 218);
  ctx.lineTo(384, 218);
  ctx.lineTo(408, 236);
  ctx.lineTo(72, 236);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#6a4a22";
  ctx.fillRect(214, 222, 52, 4);
  for (let i = 0; i < 19; i++) {
    const env = 0.3 + 0.7 * Math.sin((Math.PI * (i + 0.5)) / 19);
    const amp = env * (0.25 + 0.75 * Math.abs(Math.sin(3.1 * t + 0.7 * i) * Math.sin(1.7 * t + 0.31 * i)));
    const h = 6 + amp * 92;
    ctx.fillStyle = i % 4 === 0 ? "#ffd08a" : "#e8a33c";
    ctx.fillRect(147 + i * 10, 140 - h / 2, 6, h);
  }
  glow(ctx, 240, 140, 80, "rgba(255,190,100,1)", 0.3);
  ctx.fillStyle = "#e8a33c";
  if (Math.sin(5 * t) > 0) ctx.fillRect(136, 72, 6, 6);
  ctx.fillRect(147, 73, 22, 4);
});

/* Sarvam: rings of sound spreading from one voice, over a warm dusk. */
const sarvam = scene((ctx, t) => {
  band(ctx, [[0, "#0d0503"], [1, "#2a0f06"]], -60, 460);
  glow(ctx, 240, 145, 240, "rgba(255,120,40,1)", 0.28);
  for (let i = 0; i < 7; i++) {
    const age = (t * 0.22 + i / 7) % 1;
    const radius = 18 + 190 * age;
    const dots = 24 + 6 * i;
    ctx.globalAlpha = 0.85 * (1 - age);
    ctx.fillStyle = i % 2 ? "#ffd2a8" : "#ff8a3d";
    for (let k = 0; k < dots; k++) {
      const angle = (k / dots) * Math.PI * 2 + (i % 2 ? t : -t) * 0.12;
      ctx.fillRect(240 + Math.cos(angle) * radius - 2, 145 + Math.sin(angle) * radius * 0.72 - 2, 4, 4);
    }
  }
  ctx.globalAlpha = 1;
  glow(ctx, 240, 145, 40 + 6 * Math.sin(3 * t), "rgba(255,190,120,1)", 0.9);
  ctx.fillStyle = "#fff1e0";
  ctx.fillRect(233, 138, 14, 14);
});

/* Deepgram: a spectrogram streaming in from the right, with a bright playhead. */
const deepgram = scene((ctx, t) => {
  band(ctx, [[0, "#020806"], [1, "#06140d"]], -60, 460);
  glow(ctx, 300, 150, 260, "rgba(20,230,140,1)", 0.18);
  const speed = 46;
  const shift = (t * speed) % 12;
  for (let x = 40; x < 400; x += 12) {
    const col = Math.floor((x + t * speed) / 12);
    const age = (400 - x) / 360;
    for (let b = 0; b < 13; b++) {
      const formant = Math.max(
        0,
        Math.sin(col * 0.37 + b * 0.85) * 0.6 + Math.sin(col * 0.11 - b * 0.4) * 0.5 + hash(col * 13 + b) * 0.35 - 0.2,
      );
      if (formant <= 0.05) continue;
      ctx.globalAlpha = Math.min(1, formant) * (1 - 0.6 * age);
      ctx.fillStyle = formant > 0.8 ? "#d8fff0" : "#2ff0a0";
      ctx.fillRect(x - shift, 70 + b * 12, 9, 9);
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#c8ffe9";
  ctx.fillRect(398, 62, 3, 160);
  glow(ctx, 400, 140, 70, "rgba(120,255,200,1)", 0.6);
  ctx.fillStyle = "#0a2a1c";
  ctx.fillRect(-60, 236, 600, 4);
});

/* Kokoro: a row of white bars speaking, reflected in the floor. */
const kokoro = scene((ctx, t) => {
  band(ctx, [[0, "#040404"], [1, "#101010"]], -60, 460);
  glow(ctx, 240, 140, 210, "rgba(255,255,255,1)", 0.1);
  ctx.fillStyle = "#262626";
  ctx.fillRect(-60, 226, 600, 2);
  for (let i = 0; i < 15; i++) {
    const center = 1 - Math.abs(i - 7) / 9;
    const talk = 0.55 + 0.45 * Math.sin(1.3 * t);
    const h = 14 + 140 * center * talk * (0.25 + 0.75 * Math.abs(Math.sin(4 * t + 0.55 * i)));
    const x = 240 + (i - 7) * 22 - 6;
    ctx.fillStyle = "#f2f2f2";
    ctx.fillRect(x, 140 - h / 2, 12, h);
    ctx.globalAlpha = 0.16;
    ctx.fillRect(x, 230, 12, h * 0.3);
    ctx.globalAlpha = 1;
  }
  glow(ctx, 240, 140, 90, "rgba(255,255,255,1)", 0.25);
});

/* Moonshine: a waveform feeding a transcript that types itself out. */
const moonshine = scene((ctx, t) => {
  band(ctx, [[0, "#03050c"], [1, "#08122a"]], -60, 460);
  glow(ctx, 240, 150, 240, "rgba(50,110,255,1)", 0.2);
  ctx.fillStyle = "#0c1a3a";
  ctx.fillRect(110, 58, 260, 182);
  ctx.strokeStyle = "#2f6bff";
  ctx.lineWidth = 3;
  ctx.strokeRect(110, 58, 260, 182);
  for (let i = 0; i < 29; i++) {
    const h = 4 + 26 * Math.abs(Math.sin(3.2 * t + i * 0.6) * Math.sin(1.1 * t + i * 0.23));
    ctx.fillStyle = "#5b8cff";
    ctx.fillRect(126 + i * 8, 88 - h / 2, 4, h);
  }
  ctx.fillStyle = "#1d3366";
  ctx.fillRect(126, 110, 228, 2);
  const widths = [196, 150, 182, 110];
  const cycle = t % 5.2;
  let cursorX = 126;
  let cursorY = 126;
  widths.forEach((w, i) => {
    const p = smooth((cycle - 0.4 - i * 1.05) / 0.95);
    if (p <= 0) return;
    const y = 126 + i * 26;
    ctx.fillStyle = "#d6e2ff";
    ctx.fillRect(126, y, w * p, 8);
    cursorX = 126 + w * p + 4;
    cursorY = y;
  });
  if (Math.sin(7 * t) > 0) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(cursorX, cursorY - 2, 5, 12);
  }
});

/* Your own provider: a ripple travelling across a perspective grid. */
const custom = scene((ctx, t) => {
  band(ctx, [[0, "#02040a"], [1, "#071428"]], -60, 460);
  glow(ctx, 240, 120, 260, "rgba(40,130,255,1)", 0.25);
  for (let r = 9; r >= 0; r--) {
    const d = r / 9;
    const scale = 1 - d * 0.62;
    const y = 250 - d * 160;
    for (let c = -10; c <= 10; c++) {
      const dist = Math.sqrt(c * c + (r * 1.2) ** 2);
      const wave = Math.sin(dist * 0.9 - t * 4) * Math.exp(-dist * 0.1);
      const lift = wave * 26 * scale;
      const size = 3 + 6 * scale;
      const x = 240 + c * 26 * scale;
      ctx.globalAlpha = 0.35 + 0.65 * clamp01(0.5 + wave);
      ctx.fillStyle = wave > 0.45 ? "#d6ebff" : "#3d8bff";
      ctx.fillRect(x - size / 2, y - lift - size / 2, size, size);
    }
  }
  ctx.globalAlpha = 1;
});

/* Silero: a ring of bars pulsing around a core. */
const silero = scene((ctx, t) => {
  band(ctx, [[0, "#07020a"], [1, "#180620"]], -60, 460);
  glow(ctx, 240, 145, 230, "rgba(255,60,170,1)", 0.25);
  ctx.lineWidth = 7;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const len = 8 + 52 * Math.abs(Math.sin(3 * t + 0.5 * i) * Math.sin(1.3 * t + 0.21 * i));
    ctx.strokeStyle = len > 44 ? "#ffd1ec" : "#ff4fb8";
    ctx.beginPath();
    ctx.moveTo(240 + Math.cos(a) * 62, 145 + Math.sin(a) * 62);
    ctx.lineTo(240 + Math.cos(a) * (62 + len), 145 + Math.sin(a) * (62 + len));
    ctx.stroke();
  }
  ctx.fillStyle = "#2a0a22";
  ctx.beginPath();
  ctx.arc(240, 145, 50, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ff8fd2";
  ctx.lineWidth = 4;
  ctx.stroke();
  glow(ctx, 240, 145, 50, "rgba(255,120,200,1)", 0.35);
});

/* Mock: a conversation, bubbles rising on alternating sides. */
const mock = scene((ctx, t) => {
  band(ctx, [[0, "#020807"], [1, "#06171a"]], -60, 460);
  glow(ctx, 240, 150, 240, "rgba(40,210,200,1)", 0.2);
  const step = 0.9;
  const base = Math.floor(t / step);
  const frac = t / step - base;
  for (let j = 0; j < 4; j++) {
    const idx = base - j;
    const p = (frac + j) / 4;
    const y = 236 - p * 200;
    const a = Math.min(1, p * 6) * (1 - smooth((p - 0.7) / 0.3));
    const left = idx % 2 === 0;
    const x = left ? 128 : 236;
    const w = 116;
    ctx.globalAlpha = a;
    ctx.fillStyle = left ? "#0f3b3a" : "#2ed3c6";
    ctx.fillRect(x, y, w, 40);
    ctx.fillRect(left ? x + 10 : x + w - 22, y + 40, 12, 8);
    ctx.fillStyle = left ? "#9ff3ea" : "#063331";
    ctx.fillRect(x + 12, y + 11, 70 + 20 * hash(idx), 6);
    ctx.fillRect(x + 12, y + 23, 40 + 30 * hash(idx + 5), 6);
  }
  ctx.globalAlpha = 1;
});

/* The other cloud voices: one rolling field of dots, in the colors and rhythm of each. */
const field = (dark: string, dim: string, bright: string, fx: number, fy: number, speed: number) =>
  scene((ctx, t) => {
    band(ctx, [[0, "#070709"], [1, dark]], -60, 460);
    for (let row = 0; row < 15; row++) {
      for (let col = 0; col < 27; col++) {
        const wave = Math.sin(col * fx + t * speed) + Math.sin(row * fy - t * speed * 0.7 + col * 0.12);
        const level = clamp01((wave + 1.2) / 3.2) * Math.sin((Math.PI * (row + 0.5)) / 15);
        const size = 2 + 9 * level;
        ctx.globalAlpha = 0.2 + 0.8 * level;
        ctx.fillStyle = level > 0.7 ? bright : dim;
        ctx.fillRect(48 + col * 15 - size / 2, 30 + row * 16 - size / 2, size, size);
      }
    }
    ctx.globalAlpha = 1;
  });
const elevenlabs = field("#1a1814", "#b9b0a0", "#ffffff", 0.9, 0.15, 2.2);
const cartesia = field("#120d2a", "#7c67f0", "#e2dbff", 0.28, 0.42, 1.4);
const assemblyai = field("#071a2c", "#2f86dd", "#d3ebff", 0.45, 0.8, 1.8);
const openai = field("#15171a", "#7f858d", "#f1f3f5", 0.2, 0.7, 1);
const groq = field("#260c06", "#e2472a", "#ffd9cc", 0.65, 0.3, 3);

export type ProviderSlide = {
  id: string;
  name: string;
  line: string;
  href: string;
  paint: Paint;
};

export const PROVIDER_SLIDES: ProviderSlide[] = [
  { id: "deepgram", name: "Deepgram", line: "Cloud speech in both directions, with partial results as the caller talks.", href: "/docs/providers/deepgram", paint: deepgram },
  { id: "elevenlabs", name: "ElevenLabs", line: "Listens and speaks in more than 90 languages.", href: "/docs/providers/elevenlabs", paint: elevenlabs },
  { id: "cartesia", name: "Cartesia", line: "44 languages in both directions, with a voice picked for each.", href: "/docs/providers/cartesia", paint: cartesia },
  { id: "assemblyai", name: "AssemblyAI", line: "Streaming transcripts and speech, processed in the US or the EU.", href: "/docs/providers/assemblyai", paint: assemblyai },
  { id: "openai", name: "OpenAI", line: "Cloud speech-to-text, live or for recordings.", href: "/docs/providers/openai", paint: openai },
  { id: "groq", name: "Groq", line: "Whisper in the cloud, one turn at a time.", href: "/docs/providers/groq", paint: groq },
  { id: "sarvam", name: "Sarvam", line: "Hindi, nine more Indian languages and English, heard and spoken in the cloud.", href: "/docs/providers/sarvam", paint: sarvam },
  { id: "moonshine", name: "Moonshine", line: "English speech-to-text on your own server. No account, no key.", href: "/docs/providers/whisper", paint: moonshine },
  { id: "whisper", name: "Whisper", line: "Speech-to-text in many languages, on your own machine.", href: "/docs/providers/whisper", paint: whisper },
  { id: "kokoro", name: "Kokoro", line: "28 English voices that run without the cloud.", href: "/docs/providers/kokoro", paint: kokoro },
  { id: "silero", name: "Silero", line: "Tells speech from noise, so turns end in the right place.", href: "/docs/providers/silero", paint: silero },
  { id: "mock", name: "Mock", line: "Scripted conversations in your test process.", href: "/docs/providers/mock", paint: mock },
  { id: "custom", name: "Your own", line: "Any other speech service, behind the same API.", href: "/docs/providers/custom", paint: custom },
];

/* The closing backdrop: warm lights drifting behind the call to action. */
export const closingPaint: Paint = (() => {
  const lights = [
    { x: 0.5, y: 0.55, r: 0.42, color: "rgba(214,110,40,0.85)", drift: 0.03 },
    { x: 0.25, y: 0.45, r: 0.3, color: "rgba(140,64,22,0.6)", drift: 0.06 },
    { x: 0.78, y: 0.5, r: 0.3, color: "rgba(140,64,22,0.6)", drift: 0.06 },
  ];
  return (ctx: Ctx, w: number, h: number, t: number) => {
    const n = Math.max(w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#0b0a09";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "lighter";
    lights.forEach((l, i) => {
      const x = (l.x + Math.sin(0.21 * t + 1.7 * i) * l.drift) * w;
      const y = (l.y + Math.cos(0.17 * t + 2.3 * i) * l.drift * 0.6) * h;
      const r = l.r * n * 1.5 * (1 + 0.06 * Math.sin(0.33 * t + i));
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, l.color);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    });
    ctx.globalCompositeOperation = "source-over";
  };
})();
