import { VoiceError } from "./errors.ts";
import { chatModel } from "./model.ts";
import type { Session, TurnContext } from "./session.ts";
import { raceAbort, within } from "./util/async.ts";

/** Something the agent can do besides talking. */
export interface AgentTool {
  /** Tells the model when to use it. */
  description: string;
  /** JSON Schema of the arguments. Leave out for a tool without any. */
  parameters?: Record<string, unknown>;
  /** Does the work. What it returns goes back to the model as JSON. `signal` aborts when the caller interrupts. */
  run(args: Record<string, unknown>, ctx: { signal: AbortSignal; session: Session }): unknown;
}

export interface AgentMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ModelRequest {
  /** Your instructions, plus what any model needs to know to talk instead of write. */
  instructions: string;
  /** The conversation, ending with what the caller just said. A reply that was cut off holds what the caller heard. */
  messages: AgentMessage[];
  tools: Record<string, AgentTool>;
  /** Aborts when the caller interrupts. */
  signal: AbortSignal;
  session: Session;
}

/** Turns a conversation into the next reply. Text is spoken while it is still being written. */
export interface AgentModel {
  (request: ModelRequest): AsyncIterable<string> | string | Promise<AsyncIterable<string> | string>;
  /** Set when the model runs `tools` itself. Otherwise `agent({ tools })` is refused, because nothing would call them. */
  readonly runsTools?: boolean;
}

export interface AgentOptions {
  /**
   * `"groq/<model>"`, `"openai/<model>"` or `"openrouter/<model>"`, which read the key of that service from the
   * environment; a `chatModel(...)`; or your own function, for any agent framework.
   */
  model: string | AgentModel;
  /** Who the agent is and what it should do. */
  instructions?: string;
  /** Said when the conversation starts. */
  greeting?: string;
  tools?: Record<string, AgentTool>;
  /** How long the model may go without writing anything, in ms. Default 15000, tools included. */
  timeoutMs?: number;
  /** Said when the model fails, so the caller is not left in silence. The session also emits `error`. */
  apology?: string;
}

/** A turn handler for `session.converse`. */
export interface Agent {
  (text: string, ctx: TurnContext): AsyncIterable<string>;
  readonly greeting?: string;
}

const SPOKEN = `Your replies are read aloud to a person you are talking with. Answer in one to three short, plain sentences, unless they ask for more. Do not use lists, markdown, emoji or web addresses. When one of your earlier replies ends with "[interrupted]", they only heard the part before it; do not repeat it, but answer what they said.`;
const APOLOGY: Record<string, string> = {
  en: "Sorry, I can't answer right now. Please try again in a moment.",
  hi: "माफ़ कीजिए, अभी जवाब नहीं मिल पा रहा है। कृपया थोड़ी देर में फिर कोशिश कीजिए।",
};

/**
 * A whole voice agent in one place: who it is, what it says first and which language model answers.
 *
 * ```ts
 * await session.converse(agent({
 *   model: "groq/openai/gpt-oss-20b",
 *   instructions: "You take pizza orders.",
 *   greeting: "Hi, what can I get you?",
 * }));
 * ```
 */
export function agent(options: AgentOptions): Agent {
  const { instructions = "", greeting, tools = {}, timeoutMs = 15_000 } = options;
  const model: AgentModel = typeof options.model === "string" ? chatModel(options.model) : options.model;
  if (typeof model !== "function") throw new VoiceError("unsupported", { message: 'agent() needs a model, such as "groq/openai/gpt-oss-20b"' });
  if (Object.keys(tools).length && !model.runsTools) {
    throw new VoiceError("unsupported", { message: "agent({ tools }) works with a model name or chatModel(). Give your own function's model its tools directly" });
  }

  async function* reply(text: string, { signal, history, session }: TurnContext): AsyncGenerator<string> {
    const stop = new AbortController();
    const language = session.language;
    const late = () => new VoiceError("timeout", { message: `The language model did not answer within ${timeoutMs / 1000} s` });
    let wrote = false;
    try {
      const request: ModelRequest = {
        instructions: [instructions, SPOKEN, language && spokenIn(languageName(language))].filter(Boolean).join("\n\n"),
        messages: [
          ...history.map(({ role, text: said, interrupted }) => ({ role, content: interrupted ? `${said} [interrupted]`.trim() : said })),
          { role: "user" as const, content: text },
        ],
        tools,
        signal: AbortSignal.any([signal, stop.signal]),
        session,
      };
      const wait = <T>(work: Promise<T>) => raceAbort(within(work, timeoutMs, late), signal);
      const output = await wait(Promise.resolve(model(request)));
      if (typeof output === "string") {
        if (output) yield output;
        return;
      }
      const pieces = output[Symbol.asyncIterator]();
      for (;;) {
        const { done, value } = await wait(pieces.next());
        if (done) return;
        if (!value) continue;
        wrote = true;
        yield value;
      }
    } catch (error) {
      if (signal.aborted) throw error;
      session._report(error instanceof VoiceError ? error : new VoiceError("provider_error", { message: `The language model failed: ${error instanceof Error ? error.message : String(error)}`, cause: error }));
      const apology = options.apology ?? APOLOGY[(language ?? "en").toLowerCase().split("-")[0]];
      if (apology) yield wrote ? ` ${apology}` : apology;
    } finally {
      stop.abort();
    }
  }

  return Object.assign(reply, greeting ? { greeting } : {});
}

/** The voice belongs to one language, and reads others with a heavy accent. */
function spokenIn(language: string): string {
  return `Speak ${language}, written in its usual script. Your voice cannot speak other languages: if they ask for one, say so in ${language}, and do not write phrases in it.`;
}

function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}
