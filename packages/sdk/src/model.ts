import type { AgentModel, AgentTool, ModelRequest } from "./agent.ts";
import { errorFromStatus, VoiceError } from "./errors.ts";

export interface ChatModelOptions {
  /** Defaults to the environment variable of the service, such as `GROQ_API_KEY`. */
  apiKey?: string;
  /** Any service with an OpenAI-style chat API, such as `http://localhost:11434/v1`. The model's name is then sent as it is. */
  baseUrl?: string;
  /** Sent with every request, such as `{ temperature: 0.3 }`. */
  params?: Record<string, unknown>;
  /** For tests and custom runtimes. */
  fetch?: typeof fetch;
}

const SERVICES: Record<string, { baseUrl: string; env: string }> = {
  groq: { baseUrl: "https://api.groq.com/openai/v1", env: "GROQ_API_KEY" },
  openai: { baseUrl: "https://api.openai.com/v1", env: "OPENAI_API_KEY" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", env: "OPENROUTER_API_KEY" },
};
/** How often a model may use tools before it has to answer. */
const MAX_ROUNDS = 5;

/** A language model behind an OpenAI-style chat API, for `agent({ model })`. */
export function chatModel(name: string, options: ChatModelOptions = {}): AgentModel {
  const [prefix, ...rest] = name.split("/");
  const service = options.baseUrl ? undefined : SERVICES[prefix];
  if (!name || (!options.baseUrl && (!service || !rest.length))) {
    throw new VoiceError("unsupported", { message: `Write the model as ${Object.keys(SERVICES).map((s) => `"${s}/<model>"`).join(", ")}, or pass a baseUrl to chatModel()` });
  }
  const model = service ? rest.join("/") : name;
  const url = `${(options.baseUrl ?? service!.baseUrl).replace(/\/$/, "")}/chat/completions`;
  const label = service ? prefix : new URL(url).host;
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  async function* answer({ instructions, messages, tools, signal, session }: ModelRequest): AsyncGenerator<string> {
    const apiKey = options.apiKey ?? (service && readEnv(service.env));
    if (service && !apiKey) throw new VoiceError("auth", { provider: label, message: `Set ${service.env} to use ${name}` });
    const names = Object.keys(tools);
    const conversation: object[] = [{ role: "system", content: instructions }, ...messages];

    for (let round = 0; ; round++) {
      const response = await doFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
        body: JSON.stringify({
          model,
          messages: conversation,
          stream: true,
          // These models think before they speak, and a caller is waiting.
          ...(model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
          ...(names.length
            ? {
                tools: names.map((tool) => ({
                  type: "function",
                  function: { name: tool, description: tools[tool].description, parameters: tools[tool].parameters ?? { type: "object", properties: {} } },
                })),
                ...(round >= MAX_ROUNDS ? { tool_choice: "none" } : {}),
              }
            : {}),
          ...options.params,
        }),
        signal,
      });
      if (!response.ok || !response.body) throw errorFromStatus(response.status, label, await response.text().catch(() => ""));

      let said = "";
      const calls: ToolCall[] = [];
      for await (const { content, tool_calls } of deltas(response.body)) {
        if (content) {
          said += content;
          yield content;
        }
        for (const part of tool_calls ?? []) {
          const call = (calls[part.index ?? 0] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
          if (part.id) call.id = part.id;
          call.function.name += part.function?.name ?? "";
          call.function.arguments += part.function?.arguments ?? "";
        }
      }
      const wanted = calls.filter(Boolean);
      if (!wanted.length || round >= MAX_ROUNDS) return;
      // Keeps "One moment." and the answer after it apart.
      if (said && !/\s$/.test(said)) yield " ";
      conversation.push({ role: "assistant", content: said || null, tool_calls: wanted });
      const results = await Promise.all(wanted.map(({ function: { name: tool, arguments: args } }) => runTool(tools, tool, args, { signal, session })));
      wanted.forEach(({ id }, i) => conversation.push({ role: "tool", tool_call_id: id, content: results[i] }));
    }
  }
  return Object.assign(answer, { runsTools: true });
}

/** The model hears about mistakes, so that it can correct itself or tell the caller. */
async function runTool(tools: Record<string, AgentTool>, name: string, args: string, ctx: Parameters<AgentTool["run"]>[1]): Promise<string> {
  try {
    if (!Object.hasOwn(tools, name)) throw new Error(`There is no tool named ${name}`);
    const result = await tools[name].run(args.trim() ? JSON.parse(args) : {}, ctx);
    return typeof result === "string" ? result : (JSON.stringify(result) ?? "Done");
  } catch (error) {
    ctx.signal.throwIfAborted();
    return JSON.stringify({ error: error instanceof Error ? error.message : String(error) });
  }
}

async function* deltas(body: ReadableStream<Uint8Array>): AsyncGenerator<Delta> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        const data = line.startsWith("data:") ? line.slice(5).trim() : "";
        if (!data || data === "[DONE]") continue;
        const event = JSON.parse(data) as { choices?: { delta?: Delta }[]; error?: { message?: string } };
        if (event.error) throw new VoiceError("provider_error", { message: event.error.message ?? "The language model failed" });
        if (event.choices?.[0]?.delta) yield event.choices[0].delta;
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function readEnv(name: string): string | undefined {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return env?.[name] || undefined;
}

interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

interface Delta {
  content?: string | null;
  tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
}
