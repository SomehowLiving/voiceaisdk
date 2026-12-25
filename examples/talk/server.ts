// A page to talk to the SDK. Run it from the repository root with `npm run talk`.
import { existsSync } from "node:fs";
import { createSession, type HistoryItem, type Pipeline } from "voiceai-sdk";
import { deepgram } from "voiceai-sdk/deepgram";
import { device } from "voiceai-sdk/device";
import { sarvam } from "voiceai-sdk/sarvam";
import { webSocketAudio, type WebSocketTransport } from "voiceai-sdk/ws";
import { ask, model } from "./answers.ts";
import page from "./index.html";
import type { Language, ServerMessage, Setup } from "./messages.ts";

const port = Number(process.env.PORT ?? 4010);
const silenceMs = 700;
/** How long a cloud service may stay silent before something else takes over. */
const patienceMs = 4000;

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

const cloud = deepgram({ timeoutMs: patienceMs });
const cloudHindi = sarvam({ timeoutMs: patienceMs });
const sileroFile = `${cacheDir}/silero/silero_vad_v5.onnx`;
const vad = device.silero(existsSync(sileroFile) ? { model: sileroFile } : {});
const moonshine = device.moonshine({ cacheDir, dtype: "q8" });
const kokoro = device.kokoro({ cacheDir });

const setup: Setup = {
  cloud: (await cloud.available?.()) ?? true,
  cloudHindi: (await cloudHindi.available?.()) ?? true,
  local: missing.length ? `Install ${missing.join(", ")} in examples/talk` : true,
  model,
};

/** What the page itself says. */
const lines = {
  en: {
    ask: "Hi, I'm listening. Ask me anything.",
    repeat: "Hi, I'm listening. I'll repeat what you say.",
    unreachable: "I can't reach the language model, so I'll repeat what you say. ",
    said: "You said: ",
  },
  hi: {
    ask: "नमस्ते, मैं सुन रही हूँ। आप कुछ भी पूछ सकते हैं।",
    repeat: "नमस्ते, मैं सुन रही हूँ। आप जो कहेंगे, मैं वही दोहराऊँगी।",
    unreachable: "मैं भाषा मॉडल तक नहीं पहुँच पा रही हूँ, इसलिए आपकी बात दोहराऊँगी। ",
    said: "आपने कहा: ",
  },
} satisfies Record<Language, object>;

/* ---------- One call ---------- */

interface Call {
  id: number;
  language: Language;
  where: "cloud" | "local";
  answers: "model" | "repeat";
  audio?: WebSocketTransport;
}

let calls = 0;

function reason(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause instanceof Error && !error.message.includes(error.cause.message) ? `${error.message} (${error.cause.message})` : error.message;
}

async function talk(socket: BunSocket<Call>) {
  const { id, language, where, answers } = socket.data;
  const say = lines[language];
  const log = (text: string) => console.log(`${new Date().toLocaleTimeString("en-GB")}  Call ${id}: ${text}`);
  const audio = (socket.data.audio = webSocketAudio(socket));
  const tell = (message: ServerMessage) => {
    if (socket.readyState === 1) socket.send(JSON.stringify(message));
  };

  log(`started in ${language === "hi" ? "Hindi" : "English"}, speech ${where === "local" ? "on this computer" : "in the cloud"}, ${answers === "model" ? `answers from ${model}` : "repeating"}`);
  try {
    let pipeline: Pipeline = { stt: cloud, tts: cloud };
    // Nothing on this computer speaks Hindi yet, so Hindi has no backup.
    if (language === "hi") pipeline = { ...(setup.local === true ? { vad } : {}), stt: cloudHindi, tts: cloudHindi };
    else if (where === "cloud" && setup.local === true) {
      pipeline = { vad, stt: [cloud, moonshine], tts: [cloud, kokoro] };
      // Load the backups now, so that switching to them is quick.
      for (const backup of [moonshine, kokoro]) backup.ext.preload().catch((error) => log(`${backup.name} could not load: ${reason(error)}`));
    }
    else if (where === "local") {
      pipeline = { vad, stt: moonshine, tts: kokoro };
      tell({ type: "status", text: "Loading the models" });
      await Promise.all([moonshine.ext.preload(), kokoro.ext.preload()]);
    }

    await using session = await createSession(pipeline, {
      language,
      vad: { silenceMs },
      idleTimeoutMs: 2 * 60_000,
      timeoutMs: 15 * 60_000,
    });
    session.on("transcript", (e) => tell({ type: "said", text: e.text, final: e.type === "final" }));
    session.on("speech.start", () => tell({ type: "speaking" }));
    session.on("speech.end", ({ heard, text, interrupted }) => tell({ type: "spoken", heard, text, interrupted }));
    session.on("metrics", (metrics) => tell({ type: "timing", metrics }));
    session.on("error", (error) => {
      log(`problem: ${reason(error)}`);
      tell({ type: "problem", text: reason(error) });
    });
    session.on("placement", ({ stage, provider, from, error }) => {
      if (!from) return;
      const silent = error?.code === "timeout" || error?.code === "network";
      const job = stage === "stt" ? "listening" : "speaking";
      log(`${provider} took over ${job} from ${from}${error ? ` (${reason(error)})` : ""}`);
      tell({ type: "switched", stages: session.placement, text: `${from} ${silent ? "stopped answering" : "failed"}, so ${provider} on this computer took over ${job}.` });
    });
    session.connect(audio);

    let modelAnswers = answers === "model";
    const reply = async function* (text: string, history: readonly HistoryItem[], signal: AbortSignal) {
      let first = true;
      const write = (piece: string) => {
        tell({ type: "reply", text: piece, first });
        first = false;
        return piece;
      };
      if (modelAnswers) {
        try {
          for await (const piece of ask(text, history, language, signal, patienceMs)) yield write(piece);
          return;
        } catch (error) {
          if (signal.aborted) throw error;
          // Waiting again on every turn would make the call unusable, so this lasts until the next call.
          log(`the language model failed, repeating from now on: ${reason(error)}`);
          modelAnswers = false;
          if (!first) return;
          yield write(say.unreachable);
        }
      }
      yield write(`${say.said}${text}`);
    };

    // Listen from the start, so the greeting can be interrupted like any other reply.
    const conversation = session.converse((text, { history, signal }) => reply(text, history, signal));
    tell({ type: "ready", stages: session.placement, silenceMs });
    const greeting = answers === "model" ? say.ask : say.repeat;
    tell({ type: "reply", text: greeting, first: true });
    await session.say`${greeting}`;
    await conversation;
  } catch (error) {
    // The first call to a missing key or package fails here.
    if (socket.readyState === 1) {
      log(`failed: ${reason(error)}`);
      tell({ type: "problem", text: reason(error) });
    }
  } finally {
    log("ended");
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
    const language = searchParams.get("language") === "hi" ? "hi" : "en";
    const where = searchParams.get("where") === "local" && language === "en" ? "local" : "cloud";
    const answers = searchParams.get("answers") === "model" && model ? "model" : "repeat";
    return server.upgrade(request, { data: { id: ++calls, language, where, answers } }) ? undefined : new Response("Expected a WebSocket", { status: 426 });
  },
  websocket: {
    open: (socket) => talk(socket),
    message: (socket, message) => socket.data.audio?.receive(message),
    close: (socket) => socket.data.audio?.disconnect(),
  },
});

console.log(`Talk to it at http://localhost:${port}`);
console.log(`  Cloud (Deepgram): ${setup.cloud === true ? "ready" : setup.cloud}`);
console.log(`  Hindi (Sarvam):   ${setup.cloudHindi === true ? "ready" : setup.cloudHindi}`);
console.log(`  This computer:    ${setup.local === true ? `ready, models in ${cacheDir}` : setup.local}`);
console.log(`  Answers:          ${model ?? "repeats what you say (set GROQ_API_KEY for a language model)"}`);
