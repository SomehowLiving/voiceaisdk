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

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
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

/* Local: Whisper and Piper on a laptop, with a live waveform on screen. */
const local = scene((ctx, t) => {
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

/* OpenAI Realtime: one model listening and talking, rings pulsing from a bright core. */
const openai = scene((ctx, t) => {
  band(ctx, [[0, "#050505"], [1, "#121212"]], -60, 460);
  glow(ctx, 240, 145, 230, "rgba(255,255,255,1)", 0.1);
  for (let k = 0; k < 4; k++) {
    const p = (0.42 * t + k / 4) % 1;
    const r = 52 + p * 150;
    ctx.strokeStyle = `rgba(235,235,235,${(1 - p) * 0.85})`;
    ctx.lineWidth = 2 + 7 * (1 - p);
    ctx.beginPath();
    ctx.arc(240, 145, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const r = 44 + 5 * Math.sin(2.4 * t);
  glow(ctx, 240, 145, 90, "rgba(255,255,255,1)", 0.55);
  const g = ctx.createRadialGradient(228, 132, 4, 240, 145, r);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(1, "#8d8d8d");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(240, 145, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1a1a1a";
  for (let i = 0; i < 4; i++) {
    const h = 8 + 22 * Math.abs(Math.sin(6 * t + i * 1.3));
    ctx.fillRect(222 + i * 11, 145 - h / 2, 6, h);
  }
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

/* ElevenLabs: a row of white bars speaking, reflected in the floor. */
const elevenlabs = scene((ctx, t) => {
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

/* Cartesia: layered waves flowing across the card. */
const cartesia = scene((ctx, t) => {
  band(ctx, [[0, "#03040c"], [1, "#0a0c22"]], -60, 460);
  glow(ctx, 240, 150, 240, "rgba(90,110,255,1)", 0.22);
  const colors = ["#8a9bff", "#5b6cff", "#b28dff", "#4fc3ff"];
  for (let k = 0; k < 4; k++) {
    ctx.strokeStyle = colors[k];
    ctx.lineWidth = 6 - k;
    ctx.beginPath();
    for (let x = 30; x <= 450; x += 4) {
      const env = Math.sin((Math.PI * (x - 30)) / 420);
      const y = 145 + Math.sin(x * 0.022 * (1 + 0.3 * k) - t * (2.1 + 0.5 * k) + k) * (34 + 12 * k) * env;
      if (x === 30) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 18; i++) {
    const x = 30 + ((hash(i) * 420 + t * (40 + 30 * hash(i + 7))) % 420);
    const env = Math.sin((Math.PI * (x - 30)) / 420);
    const y = 145 + Math.sin(x * 0.022 - t * 2.1) * 34 * env + (hash(i + 3) - 0.5) * 30;
    ctx.fillStyle = "#e6e9ff";
    ctx.fillRect(x - 3, y - 3, 6, 6);
  }
});

/* AssemblyAI: a waveform feeding a transcript that types itself out. */
const assemblyai = scene((ctx, t) => {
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

/* Google Cloud: four dots bouncing as the speaker talks. */
const google = scene((ctx, t) => {
  band(ctx, [[0, "#050506"], [1, "#111114"]], -60, 460);
  const colors = ["#4285f4", "#ea4335", "#fbbc05", "#34a853"];
  const glows = ["rgba(66,133,244,1)", "rgba(234,67,53,1)", "rgba(251,188,5,1)", "rgba(52,168,83,1)"];
  ctx.fillStyle = "#1c1c20";
  ctx.fillRect(-60, 214, 600, 2);
  colors.forEach((c, i) => {
    const x = 168 + i * 48;
    const lift = Math.max(0, Math.sin(4 * t - 0.8 * i));
    const y = 170 - lift * 52;
    glow(ctx, x, y, 70, glows[i], 0.45);
    ctx.fillStyle = c;
    ctx.fillRect(x - 15, y - 15, 30, 30);
    ctx.globalAlpha = 0.2;
    ctx.fillRect(x - 15, 222 + lift * 10, 30, 10);
    ctx.globalAlpha = 1;
  });
});

/* Azure: a ripple travelling across a perspective grid. */
const azure = scene((ctx, t) => {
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

/* AWS: a microphone with sound arcs going out to the right. */
const aws = scene((ctx, t) => {
  band(ctx, [[0, "#070401"], [1, "#1a0e03"]], -60, 460);
  glow(ctx, 196, 130, 210, "rgba(255,153,0,1)", 0.25);
  for (let k = 0; k < 4; k++) {
    const p = (0.55 * t + k / 4) % 1;
    const r = 56 + p * 150;
    ctx.strokeStyle = `rgba(255,176,64,${(1 - p) * 0.9})`;
    ctx.lineWidth = 3 + 6 * (1 - p);
    ctx.beginPath();
    ctx.arc(196, 118, r, -0.62, 0.62);
    ctx.stroke();
  }
  ctx.fillStyle = "#ff9900";
  roundRect(ctx, 168, 56, 56, 110, 28);
  ctx.fill();
  ctx.fillStyle = "#a65f00";
  for (let i = 0; i < 5; i++) ctx.fillRect(180, 78 + i * 14, 32, 4);
  ctx.strokeStyle = "#ffb54d";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(196, 128, 46, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.fillStyle = "#ffb54d";
  ctx.fillRect(193, 172, 6, 34);
  ctx.fillRect(166, 204, 60, 6);
});

/* Gladia: a ring of bars pulsing around a core. */
const gladia = scene((ctx, t) => {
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

/* Speechmatics: a conversation, bubbles rising on alternating sides. */
const speechmatics = scene((ctx, t) => {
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

/* Rime: an incoming call, the phone ringing with a waveform on screen. */
const rime = scene((ctx, t) => {
  band(ctx, [[0, "#050701"], [1, "#121a04"]], -60, 460);
  glow(ctx, 240, 140, 230, "rgba(180,240,60,1)", 0.2);
  for (let k = 0; k < 3; k++) {
    const p = (0.5 * t + k / 3) % 1;
    ctx.strokeStyle = `rgba(190,245,80,${(1 - p) * 0.8})`;
    ctx.lineWidth = 3 + 5 * (1 - p);
    roundRect(ctx, 196 - p * 60, 58 - p * 60, 88 + p * 120, 168 + p * 120, 18 + p * 20);
    ctx.stroke();
  }
  const ring = t % 2.4 < 0.8 ? Math.sin(t * 40) * 0.06 : 0;
  ctx.save();
  ctx.translate(240, 142);
  ctx.rotate(ring);
  ctx.fillStyle = "#b8f34a";
  roundRect(ctx, -44, -84, 88, 168, 16);
  ctx.fill();
  ctx.fillStyle = "#0d1404";
  roundRect(ctx, -36, -70, 72, 136, 8);
  ctx.fill();
  for (let i = 0; i < 7; i++) {
    const h = 6 + 34 * Math.abs(Math.sin(4.2 * t + i * 0.9));
    ctx.fillStyle = "#d4ff7a";
    ctx.fillRect(-29 + i * 9, -2 - h / 2, 5, h);
  }
  ctx.fillStyle = "#b8f34a";
  ctx.fillRect(-12, 44, 24, 8);
  ctx.restore();
});

export type ProviderSlide = {
  id: string;
  name: string;
  line: string;
  href: string;
  paint: Paint;
};

export const PROVIDER_SLIDES: ProviderSlide[] = [
  { id: "local", name: "Local", line: "Whisper and Piper on your own machine. No account, no key.", href: "/docs/providers/local", paint: local },
  { id: "openai", name: "OpenAI Realtime", line: "Speech-to-speech sessions with one model listening and talking.", href: "/docs/providers/openai", paint: openai },
  { id: "deepgram", name: "Deepgram", line: "Streaming speech-to-text with partial results as the caller talks.", href: "/docs/providers/deepgram", paint: deepgram },
  { id: "elevenlabs", name: "ElevenLabs", line: "Expressive text-to-speech, streamed in any voice in your library.", href: "/docs/providers/elevenlabs", paint: elevenlabs },
  { id: "cartesia", name: "Cartesia", line: "Streaming voices that start talking before the sentence ends.", href: "/docs/providers/cartesia", paint: cartesia },
  { id: "assemblyai", name: "AssemblyAI", line: "Real-time transcripts with word timings and speaker labels.", href: "/docs/providers/assemblyai", paint: assemblyai },
  { id: "google", name: "Google Cloud", line: "Speech-to-text and text-to-speech across many languages.", href: "/docs/providers/google", paint: google },
  { id: "azure", name: "Azure Speech", line: "Neural voices and recognition in the region you choose.", href: "/docs/providers/azure", paint: azure },
  { id: "aws", name: "AWS", line: "Transcribe and Polly behind the same session API.", href: "/docs/providers/aws", paint: aws },
  { id: "gladia", name: "Gladia", line: "Multilingual transcription that follows the caller's language.", href: "/docs/providers/gladia", paint: gladia },
  { id: "speechmatics", name: "Speechmatics", line: "Real-time recognition tuned for accents and dialects.", href: "/docs/providers/speechmatics", paint: speechmatics },
  { id: "rime", name: "Rime", line: "Conversational voices made for phone calls.", href: "/docs/providers/rime", paint: rime },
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
