// A page to talk to the SDK. Run it from the repository root with `npm run talk`.
import { existsSync } from "node:fs";
import { createSession, type HistoryItem, type Pipeline } from "voiceai-sdk";
import { deepgram } from "voiceai-sdk/deepgram";
import { device } from "voiceai-sdk/device";
import { webSocketAudio, type WebSocketTransport } from "voiceai-sdk/ws";
import { ask, model } from "./answers.ts";
import page from "./index.html";
import type { ServerMessage, Setup } from "./messages.ts";

const port = Number(process.env.PORT ?? 4010);
const silenceMs = 700;

/* ---------- What can run here ---------- */

const cacheDir = process.env.VOICE_MODELS_DIR ?? new URL("models", import.meta.url).pathname;
const missing = ["@huggingface/transformers", "kokoro-js", "onnxruntime-node"].filter((name) => {
  try {
    import.meta.resolve(name);
    return false;
  } catch {
    return true;
  }
});

const cloud = deepgram();
const sileroFile = `${cacheDir}/silero/silero_vad_v5.onnx`;
const vad = device.silero(existsSync(sileroFile) ? { model: sileroFile } : {});
const moonshine = device.moonshine({ cacheDir, dtype: "q8" });
const kokoro = device.kokoro({ cacheDir });

const setup: Setup = {
  cloud: (await cloud.available?.()) ?? true,
  local: missing.length ? `Install ${missing.join(", ")} in examples/talk` : true,
  model,
};

/* ---------- One call ---------- */

interface Call {
  where: "cloud" | "local";
  answers: "model" | "repeat";
  audio?: WebSocketTransport;
}

async function talk(socket: BunSocket<Call>) {
  const { where, answers } = socket.data;
  const audio = (socket.data.audio = webSocketAudio(socket));
  const tell = (message: ServerMessage) => {
    if (socket.readyState === 1) socket.send(JSON.stringify(message));
  };

  try {
    let pipeline: Pipeline = { stt: cloud, tts: cloud, ...(setup.local === true ? { vad } : {}) };
    if (where === "local") {
      pipeline = { vad, stt: moonshine, tts: kokoro };
      tell({ type: "status", text: "Loading the models" });
      await Promise.all([moonshine.ext.preload(), kokoro.ext.preload()]);
    }

    await using session = await createSession(pipeline, {
      language: "en",
      vad: { silenceMs },
      idleTimeoutMs: 2 * 60_000,
      timeoutMs: 15 * 60_000,
    });
    session.on("transcript", (e) => tell({ type: "said", text: e.text, final: e.type === "final" }));
    session.on("speech.start", () => tell({ type: "speaking" }));
    session.on("speech.end", ({ heard, text, interrupted }) => tell({ type: "spoken", heard, text, interrupted }));
    session.on("metrics", (metrics) => tell({ type: "timing", metrics }));
    session.on("error", (error) => tell({ type: "problem", text: error.cause instanceof Error ? error.cause.message : error.message }));
    session.connect(audio);

    const reply = async function* (text: string, history: readonly HistoryItem[], signal: AbortSignal) {
      const source = answers === "model" ? ask(text, history, signal) : [`You said: ${text}`];
      let first = true;
      for await (const piece of source) {
        tell({ type: "reply", text: piece, first });
        first = false;
        yield piece;
      }
    };

    // Listen from the start, so the greeting can be interrupted like any other reply.
    const conversation = session.converse((text, { history, signal }) => reply(text, history, signal));
    tell({ type: "ready", stages: session.placement, silenceMs });
    const greeting = answers === "model" ? "Hi, I'm listening. Ask me anything." : "Hi, I'm listening. I'll repeat what you say.";
    tell({ type: "reply", text: greeting, first: true });
    await session.say`${greeting}`;
    await conversation;
  } catch (error) {
    // The first call to a missing key or package fails here.
    if (socket.readyState === 1) tell({ type: "problem", text: error instanceof Error ? error.message : String(error) });
  } finally {
    socket.close(1000);
  }
}

/* ---------- The server ---------- */

const ours = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);

Bun.serve<Call>({
  hostname: "127.0.0.1",
  port,
  development: false,
  routes: { "/": page, "/setup": () => Response.json(setup) },
  fetch(request, server) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname !== "/voice") return new Response("Not found", { status: 404 });
    // Any website can try to open a socket to this computer. Only this page may spend the API credit.
    if (!ours.has(request.headers.get("origin") ?? "")) return new Response("Forbidden", { status: 403 });
    const where = searchParams.get("where") === "local" ? "local" : "cloud";
    const answers = searchParams.get("answers") === "model" && model ? "model" : "repeat";
    return server.upgrade(request, { data: { where, answers } }) ? undefined : new Response("Expected a WebSocket", { status: 426 });
  },
  websocket: {
    open: (socket) => talk(socket),
    message: (socket, message) => socket.data.audio?.receive(message),
    close: (socket) => socket.data.audio?.disconnect(),
  },
});

console.log(`Talk to it at http://localhost:${port}`);
console.log(`  Cloud (Deepgram): ${setup.cloud === true ? "ready" : setup.cloud}`);
console.log(`  This computer:    ${setup.local === true ? `ready, models in ${cacheDir}` : setup.local}`);
console.log(`  Answers:          ${model ?? "repeats what you say (set GROQ_API_KEY for a language model)"}`);
