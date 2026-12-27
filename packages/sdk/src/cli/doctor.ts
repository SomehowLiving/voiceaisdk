import { VoiceError } from "../errors.ts";
import type { Provider } from "../types.ts";
import { answerModel, providers, ready, titleOf } from "./setup.ts";

const RATE = 16000;

/** Prints what can run here. `live` also sends each ready cloud provider a second of silence and a word to say. */
export async function doctor({ live = false, log = console.log as (line: string) => void } = {}): Promise<boolean> {
  const input = providers();
  const english = input.pipeline({ language: "en" });
  const hindi = input.pipeline({ language: "hi" });
  const either = input.pipeline({ language: ["hi", "en"] });
  const all = [...new Map([...english.stt, ...english.tts, ...hindi.stt, ...hindi.tts].map((provider) => [provider.name, provider])).values()];
  const row = (name: string, state: string, more = "") => log(`  ${name.padEnd(12)}${state}${more ? `  ${more}` : ""}`);
  const jobs = (provider: Provider) => [provider.transcribe || provider.listen ? "listens" : "", provider.speak ? "speaks" : ""].filter(Boolean).join(" and ");

  const states = new Map(await Promise.all([...all, ...english.vad].map(async (provider) => [provider.name, await ready(provider)] as const)));
  const cloud = all.filter(({ placement }) => placement === "cloud");
  const local = [...english.vad, ...all.filter(({ placement }) => placement !== "cloud")].filter(({ name }) => name !== "energy");
  const results = new Map(live ? await Promise.all(cloud.filter(({ name }) => states.get(name) === true).map(async (provider) => [provider.name, await tryOut(provider)] as const)) : []);

  log("\nCloud");
  for (const provider of cloud) {
    const state = states.get(provider.name)!;
    row(titleOf(provider.name), state === true ? (results.get(provider.name) ?? `key found, ${jobs(provider)}`) : state);
  }
  log("\nOn this computer");
  for (const provider of local) {
    const state = states.get(provider.name)!;
    row(titleOf(provider.name), state === true ? `installed, ${provider.vad ? "detects speech" : jobs(provider)}` : state);
  }
  log("\nLanguage model for the talk page");
  log(`  ${answerModel() ?? "none: set GROQ_API_KEY, or TALK_MODEL to a model such as openrouter/<model>"}`);

  log("\nauto() would use");
  let works = false;
  for (const [title, { stt, tts }] of [["English", english], ["Hindi", hindi], ["Both", either]] as const) {
    const usable = (list: Provider[]) => list.filter(({ name }) => states.get(name) === true).map(({ name }) => titleOf(name));
    const [ears, mouths] = [usable(stt), usable(tts)];
    works ||= ears.length > 0 && mouths.length > 0;
    row(title, `listening: ${ears.join(", then ") || "nothing"}`);
    row("", `speaking:  ${mouths.join(", then ") || "nothing"}`);
  }
  log(works ? (live ? "" : "\nRun it with --live to try every key on the real service.") : "\nNothing can hold a conversation yet. Set a key, such as DEEPGRAM_API_KEY, in .env.local.");
  return works;
}

async function tryOut(provider: Provider): Promise<string> {
  const outcome = async (job: string, work: () => Promise<unknown>) => {
    try {
      await work();
      return `${job} works`;
    } catch (error) {
      const detail = error instanceof VoiceError ? `${error.code}${error.status ? ` ${error.status}` : ""}: ${error.message}` : String(error);
      return `${job} FAILED (${detail.replace(/\s+/g, " ").slice(0, 160)})`;
    }
  };
  const ctx = () => ({ signal: AbortSignal.timeout(20_000), sampleRate: RATE, encoding: "pcm16" as const, language: provider.name === "sarvam" ? "hi" : "en" });
  // One after the other: some plans allow very few requests at once.
  const results: string[] = [];
  if (provider.transcribe) results.push(await outcome("listening", () => provider.transcribe!(new Int16Array(RATE), ctx())));
  if (provider.speak) {
    results.push(
      await outcome("speaking", async () => {
        const rate = provider.sampleRates?.output?.includes(RATE) ? RATE : (provider.sampleRates?.output?.[0] ?? RATE);
        let samples = 0;
        for await (const pcm of provider.speak!("Hi.", { ...ctx(), sampleRate: rate }) as AsyncIterable<Int16Array>) samples += pcm.length;
        if (!samples) throw new Error("no audio came back");
      }),
    );
  }
  return results.join(", ");
}
