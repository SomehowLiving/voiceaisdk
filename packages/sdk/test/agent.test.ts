import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { agent, type AgentModel, chatModel, createSession, type ModelRequest, type VoiceError } from "../src/index.ts";
import { mock } from "../src/providers/mock.ts";

type Body = { model: string; messages: { role: string; content: string | null; tool_call_id?: string }[]; tools?: unknown[]; tool_choice?: string };

/** A chat API that answers each request with the next list of deltas. */
function chatApi(...replies: (object[] | Response)[]) {
  const requests: { url: string; headers: Record<string, string>; body: Body }[] = [];
  const fetch = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
    requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const reply = replies[Math.min(requests.length, replies.length) - 1];
    if (reply instanceof Response) return reply;
    const text = reply.map((delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`).join("") + "data: [DONE]\n\n";
    // Split in awkward places, as networks do.
    const bytes = new TextEncoder().encode(text);
    return new Response(new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
        controller.close();
      },
    }));
  }) as unknown as typeof globalThis.fetch;
  return { fetch, requests };
}

async function talk(handler: ReturnType<typeof agent>, turns: string[], language?: string) {
  const spoken: string[] = [];
  const errors: VoiceError[] = [];
  await using session = await createSession(mock({ transcripts: turns }), { language });
  session.on("speech.end", ({ text }) => spoken.push(text));
  session.on("error", (error) => errors.push(error));
  await session.converse(handler);
  return { spoken, errors, history: session.history };
}

describe("agent", () => {
  test("greets, answers with the model and remembers the conversation", async () => {
    const api = chatApi([{ content: "Sure, " }, { content: "नमस्ते." }], [{ content: "Done." }]);
    const handler = agent({ model: chatModel("groq/some/model", { apiKey: "k", fetch: api.fetch }), instructions: "You take orders.", greeting: "Hi there." });
    const { spoken, errors } = await talk(handler, ["one pizza", "thanks"], "en");
    assert.deepEqual(errors, []);
    assert.deepEqual(spoken, ["Hi there.", "Sure, नमस्ते.", "Done."]);
    assert.equal(api.requests[0].url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(api.requests[0].headers.Authorization, "Bearer k");
    const { model, messages } = api.requests[1].body;
    assert.equal(model, "some/model");
    assert.match(messages[0].content!, /^You take orders\.[\s\S]*read aloud[\s\S]*Speak English/);
    assert.deepEqual(messages.slice(1).map(({ role, content }) => `${role}: ${content}`), [
      "assistant: Hi there.",
      "user: one pizza",
      "assistant: Sure, नमस्ते.",
      "user: thanks",
    ]);
  });

  test("runs tools, tells the model about mistakes, and speaks the answer", async () => {
    const call = (index: number, id: string, name: string, args: string[]) => [
      { tool_calls: [{ index, id, function: { name, arguments: "" } }] },
      ...args.map((part) => ({ tool_calls: [{ index, function: { arguments: part } }] })),
    ];
    const api = chatApi([{ content: "One moment." }, ...call(0, "a", "price", ['{"si', 'ze":"L"}']), ...call(1, "b", "missing", ["{}"])], [{ content: "It is 12 euros." }]);
    const asked: unknown[] = [];
    const handler = agent({
      model: chatModel("m", { baseUrl: "http://localhost:1/v1/", fetch: api.fetch }),
      tools: { price: { description: "Looks up a price", run: (args) => (asked.push(args), { euros: 12 }) } },
    });
    const { spoken } = await talk(handler, ["how much is a large"]);
    assert.deepEqual(asked, [{ size: "L" }]);
    assert.deepEqual(spoken, ["One moment. It is 12 euros."]);
    assert.equal(api.requests[0].url, "http://localhost:1/v1/chat/completions");
    assert.equal(api.requests[0].headers.Authorization, undefined);
    const results = api.requests[1].body.messages.filter(({ role }) => role === "tool");
    assert.deepEqual(results.map(({ tool_call_id, content }) => [tool_call_id, JSON.parse(content!)]), [
      ["a", { euros: 12 }],
      ["b", { error: "There is no tool named missing" }],
    ]);
  });

  test("a model that keeps asking for tools has to answer in the end", async () => {
    const api = chatApi([{ tool_calls: [{ index: 0, id: "a", function: { name: "again", arguments: "" } }] }]);
    await talk(agent({ model: chatModel("m", { baseUrl: "http://x/v1", fetch: api.fetch }), tools: { again: { description: "", run: () => "" } } }), ["go"]);
    assert.equal(api.requests.length, 6);
    assert.equal(api.requests[5].body.tool_choice, "none");
  });

  test("apologizes in the caller's language when the model fails, stalls or has no key", async () => {
    const refused = chatApi(new Response("no", { status: 401 }));
    const failed = await talk(agent({ model: chatModel("groq/m", { apiKey: "bad", fetch: refused.fetch }) }), ["hello"], "hi");
    assert.equal(failed.errors[0].code, "auth");
    assert.match(failed.spoken[0], /माफ़/);

    const stalled = await talk(agent({ model: () => new Promise<string>(() => {}), timeoutMs: 20 }), ["hello"]);
    assert.equal(stalled.errors[0].code, "timeout");
    assert.match(stalled.spoken[0], /^Sorry/);

    const quiet = await talk(agent({ model: () => { throw new Error("boom"); }, apology: "" }), ["hello"]);
    assert.match(quiet.errors[0].message, /boom/);
    assert.deepEqual(quiet.spoken, []);
  });

  test("takes any function as the model", async () => {
    let seen: ModelRequest | undefined;
    const model: AgentModel = async function* (request) {
      seen = request;
      yield "Fine, ";
      yield "thanks.";
    };
    assert.deepEqual((await talk(agent({ model }), ["how are you"])).spoken, ["Fine, thanks."]);
    assert.deepEqual(seen!.messages, [{ role: "user", content: "how are you" }]);
    assert.ok(seen!.signal.aborted, "a finished reply releases the model");
    assert.deepEqual((await talk(agent({ model: () => "Short." }), ["hi"])).spoken, ["Short."]);
  });

  test("refuses what could not work", () => {
    assert.throws(() => agent({ model: "gpt" }), /Write the model as "groq\/<model>"/);
    assert.throws(() => agent({ model: undefined as never }), /needs a model/);
    assert.throws(() => agent({ model: () => "", tools: { a: { description: "", run: () => "" } } }), /Give your own function's model its tools/);
  });
});
