import { device } from "./device/index.ts";
import { VoiceError } from "./errors.ts";
import { implementsStage } from "./placement.ts";
import { CLOUD } from "./providers/all.ts";
import { baseLanguage } from "./providers/cloud.ts";
import type { Provider, StageName } from "./types.ts";

export interface AutoOptions {
  /**
   * `"cloud"` (default) uses the cloud providers you have keys for, with models on this machine as backups when
   * their packages are installed. `"private"` only uses models on this machine, so no audio leaves it.
   */
  prefer?: "cloud" | "private";
  /**
   * Providers to try before the built-in ones, in this order: your own, or built-in ones with other options.
   * One with the name of a built-in provider replaces it.
   */
  providers?: readonly Provider[];
  /** How long a cloud provider may go without answering before the next one takes over. Default 5000. */
  timeoutMs?: number;
  /** Folder for downloaded models in Node, Bun and Deno. */
  cacheDir?: string;
}

/** Picks providers once the session's language or languages are known. Pass it to `createSession`. */
export interface AutoInput {
  readonly name: "auto";
  /** The providers it would try, in order. The session uses the first one that is available. */
  pipeline(options?: { language?: string | readonly string[] }): { vad: Provider[]; stt: Provider[]; tts: Provider[] };
}

/**
 * Chooses the providers for you, from the API keys and packages it finds and the session's language.
 * `session.placement` shows what it picked and why it skipped others.
 *
 * ```ts
 * await using session = await createSession(auto(), { language: "hi" });
 * ```
 */
export function auto(options: AutoOptions = {}): AutoInput {
  const { prefer = "cloud", providers: own = [], timeoutMs = 5000, cacheDir } = options;
  if (prefer !== "cloud" && prefer !== "private") throw new VoiceError("unsupported", { message: `auto() cannot prefer "${String(prefer)}". Use "cloud" or "private"` });

  let all: Provider[] | undefined;
  const everything = () => {
    if (all) return all;
    const models = { dtype: "q8", ...(cacheDir ? { cacheDir } : {}) } as const;
    const builtIn = [
      ...(prefer === "private" ? [] : CLOUD.map(({ make }) => make({ timeoutMs }))),
      device.silero(),
      device.moonshine(models),
      device.whisper(models),
      device.kokoro(cacheDir ? { cacheDir } : {}),
    ];
    const mine = prefer === "private" ? own.filter((provider) => provider.placement !== "cloud") : own;
    return (all = [...mine, ...builtIn.filter((provider) => !own.some(({ name }) => name === provider.name))]);
  };

  return {
    name: "auto",
    pipeline({ language = "en" } = {}) {
      // One provider has to know all of them, because the caller may switch at any moment.
      const languages = typeof language === "string" ? [language] : language;
      const candidates = everything();
      const pick = (stage: StageName) => candidates.filter((provider) => implementsStage(provider, stage) && languages.every((one) => knows(provider, stage, one)));
      const spoken = languages.map(baseLanguage);
      const hindi = spoken.includes("hi") && spoken.every((one) => one === "hi" || one === "en");
      const rank = (provider: Provider, stage: StageName) => {
        if (own.includes(provider)) return 0;
        if (provider.placement !== "cloud") return 5;
        // Its Hindi voice changes less from one sentence to the next than Sarvam's.
        if (hindi && stage === "tts" && provider.name === "cartesia") return 1;
        // Sarvam is made for Indian languages, and only comes first for those.
        if (provider.name === "sarvam") return spoken.every((one) => one === "en") ? 4 : 2;
        // One provider that hears and speaks the language is better than half of one.
        return implementsStage(provider, "stt") && implementsStage(provider, "tts") && languages.every((one) => knows(provider, "tts", one)) ? 3 : 4;
      };
      const ordered = (stage: StageName) => pick(stage).sort((a, b) => rank(a, stage) - rank(b, stage));
      const [stt, tts] = [ordered("stt"), ordered("tts")];
      for (const [list, job] of [[stt, "understands"], [tts, "speaks"]] as const) {
        if (!list.length) throw new VoiceError("unsupported", { message: `auto() knows no ${prefer === "private" ? "model for this machine" : "provider"} that ${job} ${languages.map((one) => `"${one}"`).join(" and ")}` });
      }
      return { vad: [...pick("vad"), device.energy()], stt, tts };
    },
  };
}

/** Whether a provider says that it can do this stage in this language. */
function knows(provider: Provider, stage: StageName, language: string): boolean {
  const known = stage === "tts" ? (provider.speaks ?? provider.languages) : stage === "stt" ? provider.languages : undefined;
  return !known || known.some((code) => code === "*" || baseLanguage(code) === baseLanguage(language));
}
