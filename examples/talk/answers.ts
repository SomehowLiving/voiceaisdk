import type { HistoryItem } from "voiceai-sdk";
import type { Language } from "./messages.ts";

// Any service with an OpenAI-style chat API works. Groq is the default because its answers start quickly.
const url = process.env.TALK_API_URL ?? "https://api.groq.com/openai/v1";
const key = process.env.TALK_API_KEY ?? process.env.GROQ_API_KEY;

export const model = key ? (process.env.TALK_MODEL ?? "openai/gpt-oss-20b") : undefined;

const system = `You are a friendly voice assistant in a demo of a voice SDK. Your words are read aloud.
Answer in one to three short, plain sentences. No lists, no markdown, no emoji, no web addresses.
If your last answer was cut off, don't repeat it; answer what the person just said.`;
// The voice is a woman's, and it only reads Hindi well in its own script.
const hindi = `
Answer in everyday spoken Hindi, written in Devanagari. Keep common English words in English. Speak of yourself in the feminine.`;

/** Streams a language model's answer as it is written. Fails when the service sends nothing for `timeoutMs`. */
export async function* ask(text: string, history: readonly HistoryItem[], language: Language, signal: AbortSignal, timeoutMs: number): AsyncGenerator<string> {
  const stalled = new AbortController();
  const late = () => stalled.abort(new Error(`The language model did not answer within ${timeoutMs / 1000} s`));
  let timer = setTimeout(late, timeoutMs);
  try {
    for await (const piece of stream(text, history, language, AbortSignal.any([signal, stalled.signal]))) {
      clearTimeout(timer);
      yield piece;
      timer = setTimeout(late, timeoutMs);
    }
  } catch (error) {
    throw stalled.signal.aborted ? stalled.signal.reason : error;
  } finally {
    clearTimeout(timer);
  }
}

async function* stream(text: string, history: readonly HistoryItem[], language: Language, signal: AbortSignal): AsyncGenerator<string> {
  const response = await fetch(`${url}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      stream: true,
      ...(model?.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
      messages: [
        { role: "system", content: language === "hi" ? system + hindi : system },
        ...history.map((turn) => ({
          role: turn.role,
          content: turn.interrupted ? `${turn.text}... [cut off here by the person]` : turn.text,
        })),
        { role: "user", content: text },
      ],
    }),
    signal,
  });
  if (!response.ok || !response.body) throw new Error(`The language model answered with HTTP ${response.status}`);

  let buffer = "";
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream()) as unknown as AsyncIterable<string>) {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith("data: ") || line.includes("[DONE]")) continue;
      const piece = JSON.parse(line.slice(6)).choices?.[0]?.delta?.content;
      if (piece) yield piece;
    }
  }
}
