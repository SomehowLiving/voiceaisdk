import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { fileURLToPath } from "node:url";
import { agent } from "../agent.ts";
import type { Strictness } from "../speaker.ts";
import type { ModelProvider } from "../device/index.ts";
import { createSession, type Pipeline, type TurnContext } from "../session.ts";
import { webSocketAudio } from "../transports/ws.ts";
import type { Provider } from "../types.ts";
import { languageName } from "../util/languages.ts";
import type { SocketLike } from "../util/socket.ts";
import type { Language, ServerMessage } from "./messages.ts";
import { page, style } from "./page.ts";
import { answerModel, describe, mainSpeaker, PATIENCE_MS, providers, ready, SPOKEN, titleOf } from "./setup.ts";
import { acceptWebSocket } from "./socket.ts";

const SILENCE_MS = 700;
/** Below this the microphone sends nothing, as virtual ones do without their app. Out of 32768. */
const SILENT_PEAK = 30;
const SILENT_AFTER_S = 6;

/** What the page itself says. */
const LINES: Record<"en" | "hi", { ask: string; learn: string; repeat: string; unreachable: string; said: string }> = {
  en: {
    ask: "Hi, I'm listening. Ask me anything.",
    learn: "Hi. To learn your voice, I need a sentence or two. What did you do today?",
    repeat: "Hi, I'm listening. I'll repeat what you say.",
    unreachable: "I can't reach the language model, so I'll repeat what you say. ",
    said: "You said: ",
  },
  hi: {
    ask: "नमस्ते, मैं सुन रही हूँ। आप कुछ भी पूछ सकते हैं।",
    learn: "नमस्ते। आपकी आवाज़ पहचानने के लिए मुझे एक-दो वाक्य चाहिए। आज आपने क्या-क्या किया?",
    repeat: "नमस्ते, मैं सुन रही हूँ। आप जो कहेंगे, मैं वही दोहराऊँगी।",
    unreachable: "मैं भाषा मॉडल तक नहीं पहुँच पा रही हूँ, इसलिए आपकी बात दोहराऊँगी। ",
    said: "आपने कहा: ",
  },
};
const ASK_BOTH = "नमस्ते! आप मुझसे हिन्दी या English, दोनों में बात कर सकते हैं।";
const HINDI = `Use everyday spoken Hindi. Keep common English words in English, written in Latin letters, like "table book हो गई है". Speak of yourself in the feminine, but never of the caller, whose gender you do not know: "आप देख सकते हैं".`;
const INSTRUCTIONS: Record<Language, string> = {
  both: `You are a friendly voice assistant in a demo of a voice SDK. When you speak Hindi: ${HINDI}`,
  en: "You are a friendly voice assistant in a demo of a voice SDK. If they want Hindi, tell them to hang up and choose it at the top of the page.",
  // The default voices are women's.
  hi: `You are a friendly voice assistant in a demo of a voice SDK. ${HINDI}`,
};

interface Wishes {
  language: Language;
  /** Provider names, or `"auto"`. */
  listen: string;
  speak: string;
  answers: "model" | "repeat";
  /** How strictly to ignore everybody but the caller, or undefined to hear everybody. */
  onlyMe: Strictness | undefined;
}

function reason(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause instanceof Error && !error.message.includes(error.cause.message) ? `${error.message} (${error.cause.message})` : error.message;
}

/** Runs a server for the talk page on this computer. Resolves once it listens. */
export async function startTalk({ port = 4010, log = console.log as (line: string) => void } = {}): Promise<{ url: string; server: Server }> {
  const input = providers();
  const model = answerModel();
  // Shared by all calls, so the model is only loaded once. Every call learns its own caller.
  let voices: ReturnType<typeof mainSpeaker> | undefined;
  const sdk = new URL("../", import.meta.url);
  let calls = 0;

  /** The chosen provider, then what this computer can do itself. Automatic keeps the whole list. */
  function choose(language: Language, listen: string, speak: string): Pipeline {
    const { vad, stt, tts } = input.pipeline({ language: SPOKEN[language] });
    const only = (list: Provider[], name: string) => {
      if (name === "auto") return list;
      const chosen = list.find((provider) => provider.name === name);
      if (!chosen) throw new Error(`${titleOf(name)} cannot do this in this language`);
      return [chosen, ...list.filter((provider) => provider !== chosen && provider.placement !== "cloud")];
    };
    return { vad, stt: only(stt, listen), tts: only(tts, speak) };
  }

  async function talk(socket: SocketLike, { language, listen, speak, answers, onlyMe }: Wishes) {
    const id = ++calls;
    const note = (text: string) => log(`${new Date().toLocaleTimeString("en-GB")}  Call ${id}: ${text}`);
    const connection = webSocketAudio(socket);
    let turns = 0;
    let loudest = 0;
    let others = 0;
    const listening = async function* () {
      let samples = 0;
      for await (const pcm of connection.input) {
        for (const sample of pcm) loudest = Math.max(loudest, Math.abs(sample));
        const before = samples;
        samples += pcm.length;
        const mark = SILENT_AFTER_S * connection.inputSampleRate;
        if (before < mark && samples >= mark && loudest < SILENT_PEAK) note("no sound from the microphone so far. The page can switch to another one");
        yield pcm;
      }
    };
    const audio = { ...connection, input: listening() };
    const tell = (message: ServerMessage) => {
      if (socket.readyState === 1) socket.send(JSON.stringify(message));
    };
    try {
      const pipeline = choose(language, listen, speak);
      await using session = await createSession(pipeline, {
        language: SPOKEN[language],
        vad: { silenceMs: SILENCE_MS },
        ...(onlyMe ? { mainSpeaker: { ...(voices ??= mainSpeaker()), strictness: onlyMe } } : {}),
        idleTimeoutMs: 2 * 60_000,
        timeoutMs: 15 * 60_000,
      });
      const say = () => LINES[session.language === "hi" ? "hi" : "en"];
      const { stt, tts } = session.placement;
      note(`started in ${SPOKEN[language].map(languageName).join(" and ")}, ${titleOf(stt!.provider)} listens, ${titleOf(tts!.provider)} speaks, ${answers === "model" ? `${model} answers` : "repeating"}${onlyMe ? `, hearing one person only (${onlyMe})` : ""}`);

      // Load what is needed now, and the backups in the background, so that switching to them is quick.
      const loading: Promise<void>[] = [];
      for (const [stage, list] of [[stt!, pipeline.stt], [tts!, pipeline.tts]] as const) {
        for (const provider of list as Provider[]) {
          if (provider.placement === "cloud" || (await ready(provider)) !== true) continue;
          const loaded = (provider as ModelProvider).ext?.preload?.();
          if (loaded && provider.name === stage.provider) loading.push(loaded);
          else loaded?.catch((error: unknown) => note(`${titleOf(provider.name)} could not load: ${reason(error)}`));
          break;
        }
      }
      if (onlyMe) loading.push(voices!.model.preload!(), voices!.isolator!.preload!());
      if (loading.length) {
        tell({ type: "status", text: "Loading the models" });
        await Promise.all(loading);
      }

      session.on("transcript", (e) => {
        if (e.type === "final") turns++;
        tell({ type: "said", text: e.text, final: e.type === "final" });
      });
      session.on("language", (e) => {
        note(`went over to ${languageName(e.language)}`);
        tell({ type: "language", name: languageName(e.language) });
      });
      session.on("ignored", (e) => {
        if (e.reason === "speaker") others++;
        tell({ type: "ignored", ...e });
      });
      session.on("speech.start", () => tell({ type: "speaking" }));
      session.on("speech.end", ({ heard, text, interrupted }) => tell({ type: "spoken", heard, text, interrupted }));
      session.on("metrics", (metrics) => tell({ type: "timing", metrics }));
      session.on("error", (error) => {
        note(`problem: ${reason(error)}`);
        tell({ type: "problem", text: reason(error) });
      });
      session.on("placement", ({ stage, provider, from, error }) => {
        if (!from) return;
        const silent = error?.code === "timeout" || error?.code === "network";
        const job = stage === "stt" ? "listening" : "speaking";
        note(`${titleOf(provider)} took over ${job} from ${titleOf(from)}${error ? ` (${reason(error)})` : ""}`);
        tell({ type: "switched", stages: session.placement, text: `${titleOf(from)} ${silent ? "stopped answering" : "failed"}, so ${titleOf(provider)} took over ${job}.` });
      });

      // An empty apology: the page says something more useful below.
      const brain = answers === "model" && model ? agent({ model, instructions: INSTRUCTIONS[language], timeoutMs: PATIENCE_MS, apology: "" }) : undefined;
      let unreachable = false;
      async function* reply(text: string, ctx: TurnContext) {
        let first = true;
        const write = (piece: string) => {
          tell({ type: "reply", text: piece, first });
          first = false;
          return piece;
        };
        if (brain && !unreachable) {
          for await (const piece of brain(text, ctx)) yield write(piece);
          if (!first) return;
          // Waiting again on every turn would make the call unusable, so this lasts until the next call.
          note("no answer from the language model, repeating from now on");
          unreachable = true;
          yield write(say().unreachable);
        }
        yield write(`${say().said}${text}`);
      }

      // A voice learned from more than a few words is recognized more reliably.
      const greeting = onlyMe ? say().learn : language === "both" ? ASK_BOTH : brain ? say().ask : say().repeat;
      session.connect(audio);
      tell({ type: "ready", stages: session.placement, silenceMs: SILENCE_MS, onlyMe });
      tell({ type: "reply", text: greeting, first: true });
      await session.converse(Object.assign(reply, { greeting }));
    } catch (error) {
      // The first call to a missing key or package fails here.
      if (socket.readyState === 1) {
        note(`failed: ${reason(error)}`);
        tell({ type: "problem", text: reason(error) });
      }
    } finally {
      note(`ended, ${turns ? `heard you ${turns} time${turns === 1 ? "" : "s"}` : loudest < SILENT_PEAK ? "the microphone was silent" : "there was sound, but no words"}${others ? `, and ignored somebody else ${others} time${others === 1 ? "" : "s"}` : ""}`);
      socket.close(1000);
    }
  }

  const ours = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const server = createServer(async (request, response) => {
    const send = (type: string, body: string | Buffer, status = 200) => {
      response.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      response.end(body);
    };
    try {
      if (!ours.has(request.headers.host ?? "")) return send("text/plain", "Forbidden", 403);
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      if (pathname === "/") return send("text/html", page);
      if (pathname === "/style.css") return send("text/css", style);
      if (pathname === "/setup") return send("application/json", JSON.stringify(await describe(input)));
      // The page loads the SDK's own compiled files, so there is nothing to bundle. URL has already resolved any "..".
      if (/^\/sdk\/[\w/-]+\.js$/.test(pathname)) return send("text/javascript", await readFile(fileURLToPath(new URL(pathname.slice(5), sdk))));
      send("text/plain", "Not found", 404);
    } catch {
      if (!response.headersSent) send("text/plain", "Not found", 404);
    }
  });
  server.on("upgrade", (request, stream, head) => {
    const { pathname, searchParams: wish } = new URL(request.url ?? "/", "http://localhost");
    // Any website can try to open a socket to this computer. Only this page may spend the API credit.
    const origin = request.headers.origin?.replace(/^http:\/\//, "") ?? "";
    if (pathname !== "/voice" || !ours.has(origin)) return void stream.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    const socket = acceptWebSocket(request, stream, head);
    if (!socket) return;
    void talk(socket, {
      language: (["both", "hi"] as const).find((one) => one === wish.get("language")) ?? "en",
      listen: wish.get("listen") ?? "auto",
      speak: wish.get("speak") ?? "auto",
      onlyMe: wish.get("hears") === "me" ? ((["relaxed", "strict"] as const).find((one) => one === wish.get("strictness")) ?? "balanced") : undefined,
      answers: wish.get("answers") === "model" && model ? "model" : "repeat",
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return { url: `http://localhost:${port}`, server };
}
