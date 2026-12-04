import { type DocPage, code, h2, install, note, ol, p, table, tabs, tip, ts, ul, warn } from "../blocks";

const giveYourAgentAVoice: DocPage = {
  slug: "guides/give-your-agent-a-voice",
  title: "Give your agent a voice",
  description: "Connect a language model to a voice session so it hears the caller, answers out loud, and can end the call.",
  blocks: [
    p(
      "A voice session turns the caller's speech into text and your text into speech. Put a model between the two and you have a voice agent. This guide uses the AI SDK's `streamText` for the model, `session.converse` for the turn loop, and `voiceTools` so the model can act on the call.",
    ),
    h2("Install"),
    install("voiceai-sdk", "ai"),
    p(
      '`streamText` comes from the `ai` package, not from VoiceAI SDK. Set up its model the way the AI SDK documents. The examples use the model string `"openai/gpt-5"`, but any model that streams text works.',
    ),
    h2("How a turn works"),
    ol(
      "The session listens until the caller stops talking, then produces a final transcript.",
      "`session.converse` calls your handler with that text and a `ctx` object.",
      "Your handler starts the model and returns its text stream, an `AsyncIterable<string>`.",
      "The session passes the stream to `speak`, so it starts talking as soon as the first words arrive.",
      "If the caller talks over the reply, the session stops speaking and aborts `ctx.signal`.",
    ),
    p(
      "`ctx` holds three things: `signal`, which aborts when the turn is interrupted, `history`, the turns so far, and `session`, the session itself.",
    ),
    h2("Stream the reply into speech"),
    p(
      "This server takes audio over a WebSocket, transcribes it with Deepgram, and speaks with ElevenLabs. The model sits in the handler.",
    ),
    ts(`
      import { streamText } from "ai";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";
      import { webSocketAudio } from "voiceai-sdk/ws";

      const system = "You are a helpful voice assistant. Answer in one or two short sentences.";

      Bun.serve({
        port: 3000,
        fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 })),
        websocket: {
          async open(ws) {
            await using session = await createSession({ stt: deepgram(), tts: elevenlabs() });
            session.connect(webSocketAudio(ws));

            await session.converse((text, ctx) => {
              const result = streamText({
                model: "openai/gpt-5",
                system,
                messages: [...ctx.history, { role: "user", content: text }],
                abortSignal: ctx.signal,
              });
              return result.textStream;
            });
          },
        },
      });
    `),
    p(
      "The handler returns `result.textStream` without waiting for it to finish. `converse` hands the stream to `speak`, which sends text on to the TTS provider as it arrives. The caller can hear the first sentence while the model is still writing the rest. How soon audio starts depends on the provider; see [Latency and audio formats](/docs/guides/latency-and-audio).",
    ),
    p(
      "`ctx.history` holds the earlier turns as user and assistant messages, so the model sees the whole conversation. Passing `ctx.signal` as `abortSignal` stops the model when the caller interrupts.",
    ),
    h2("Give the model voice tools"),
    p(
      "`voiceTools(session)` from `voiceai-sdk/ai` returns four tools bound to the session, in the AI SDK's tool format:",
    ),
    table(
      ["Tool", "What the model can do with it"],
      [
        ["`speak`", "Say something outside the normal reply, such as \"One moment\" before a slow lookup"],
        ["`listen`", "Wait for the caller's next words and get them as text"],
        ["`transcribe`", "Turn a piece of audio into text"],
        ["`end_call`", "Hang up. The session closes and `converse` resolves"],
      ],
    ),
    p(
      "`converse` already speaks whatever the model writes, so most agents only need `end_call`. Pass all four with `tools: voiceTools(session)`, or pick the ones you need:",
    ),
    ts(`
      import { streamText } from "ai";
      import { voiceTools } from "voiceai-sdk/ai";

      // Inside open(ws), after session.connect(...)
      const { end_call } = voiceTools(session);

      await session.converse((text, ctx) => {
        const result = streamText({
          model: "openai/gpt-5",
          system: "You take table bookings for Luigi's. When the caller has what they need, say goodbye and call end_call.",
          messages: [...ctx.history, { role: "user", content: text }],
          tools: { end_call },
          abortSignal: ctx.signal,
        });
        return result.textStream;
      });
    `),
    p(
      "When the model calls `end_call`, the session closes and `converse` resolves. With `await using`, the scope then ends and nothing is left open. See [Agent tools](/docs/reference/agent-tools) for each tool's input and output.",
    ),
    h2("Write for the ear"),
    p("A voice agent's prompt differs from a chat prompt. The caller can't scroll back or skim."),
    ul(
      "**Ask for short answers.** Long replies are hard to follow by ear, and callers talk over them.",
      "**Ask for plain sentences.** Markdown, bullet points and URLs don't make sense when they are read aloud.",
      "**Say when to hang up.** Tell the model to call `end_call` once the caller is done, or the call stays open until a timeout.",
      "**Keep the system prompt fixed.** The conversation itself belongs in `ctx.history`, which the session keeps for you.",
    ),
    tip(
      "Test without audio",
      "Your handler is a plain function. Call it from a unit test with a [Mock](/docs/providers/mock) session; see [Test with mock()](/docs/guides/testing-with-mock).",
    ),
    h2("Next steps"),
    ul(
      "[Build a phone agent](/docs/guides/build-a-phone-agent): put this agent on a Twilio number.",
      "[Interruptions and barge-in](/docs/guides/interruptions): what happens when the caller talks over a reply.",
      "[AI SDK](/docs/integrations/ai-sdk): the AI SDK integration in detail.",
    ),
  ],
};

const buildAPhoneAgent: DocPage = {
  slug: "guides/build-a-phone-agent",
  title: "Build a phone agent",
  description: "Answer a phone call over Twilio Media Streams and hold a conversation on it with a voice session.",
  blocks: [
    p(
      "Twilio can connect a phone call to your server over a WebSocket, called a Media Stream. It sends the caller's audio over the socket and plays back the audio you send. `twilioMediaStream(ws)` from `voiceai-sdk/twilio` turns that socket into a transport for a session, so the agent from [Give your agent a voice](/docs/guides/give-your-agent-a-voice) can answer the phone.",
    ),
    h2("How a call reaches your code"),
    ol(
      "A caller dials your Twilio number, and Twilio sends a request to your voice webhook.",
      "Your webhook returns TwiML that tells Twilio to stream the call to your WebSocket URL.",
      "Twilio opens the WebSocket and streams the caller's audio as 8 kHz mu-law.",
      "Your server opens a session, connects it to the socket, and talks.",
      "When the socket closes, from either side, the call ends.",
    ),
    p(
      "You need a Twilio number, provider keys on your server, such as `DEEPGRAM_API_KEY` and `ELEVENLABS_API_KEY`, and a public HTTPS address. Twilio only connects to `wss://` URLs, so in development, run a tunnel to your machine.",
    ),
    h2("Return TwiML from the webhook"),
    p("The webhook answers with this TwiML:"),
    code(
      "text",
      `
      <?xml version="1.0" encoding="UTF-8"?>
      <Response>
        <Connect>
          <Stream url="wss://voice.example.com/media" />
        </Connect>
      </Response>
    `,
      "TwiML",
    ),
    p(
      "`<Connect>` keeps the call on the stream until the WebSocket closes. Nothing follows it, so Twilio ends the call when the stream ends. In the Twilio console, set your number's voice webhook to the URL that returns this TwiML, here `https://voice.example.com/voice`.",
    ),
    h2("Connect the stream to a session"),
    p("One server handles both the webhook and the stream:"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";
      import { twilioMediaStream } from "voiceai-sdk/twilio";

      const twiml = \`<?xml version="1.0" encoding="UTF-8"?>
      <Response>
        <Connect>
          <Stream url="wss://voice.example.com/media" />
        </Connect>
      </Response>\`;

      Bun.serve({
        port: 3000,
        fetch(req, server) {
          const { pathname } = new URL(req.url);
          if (pathname === "/voice") return new Response(twiml, { headers: { "content-type": "text/xml" } });
          if (pathname === "/media" && server.upgrade(req)) return;
          return new Response("not found", { status: 404 });
        },
        websocket: {
          async open(ws) {
            await using session = await createSession(
              { stt: deepgram(), tts: elevenlabs() },
              { encoding: "mulaw", sampleRate: 8000 },
            );
            session.connect(twilioMediaStream(ws));

            await session.say\`Thanks for calling Luigi's. How can I help?\`;
            await session.converse(async (text) => \`You said: \${text}\`);
          },
        },
      });
    `),
    ul(
      '`encoding: "mulaw"` and `sampleRate: 8000` match the audio Twilio sends and expects back. If a provider can\'t work in that format, `createSession` throws `VoiceError` with code `unsupported`. Which providers accept it depends on the provider; see [Capabilities](/docs/reference/capabilities).',
      "`session.say` speaks into the call. Interpolated values are spoken as plain text, never as SSML, so you can greet a caller by a name from your database.",
      "When the caller hangs up, Twilio closes the socket, `converse` resolves, and `await using` closes the session.",
    ),
    h2("Put a model on the line"),
    p(
      "Replace the echo handler with a model. Phone callers can't see anything, so ask for short spoken answers, and give the model `end_call` so it can hang up.",
    ),
    ts(`
      import { streamText } from "ai";
      import { voiceTools } from "voiceai-sdk/ai";

      // Inside open(ws), after session.connect(...)
      const { end_call } = voiceTools(session);

      await session.say\`Thanks for calling Luigi's. How can I help?\`;

      await session.converse((text, ctx) => {
        const result = streamText({
          model: "openai/gpt-5",
          system: "You answer the phone for Luigi's. Keep answers to one or two sentences. Call end_call when the caller is done.",
          messages: [...ctx.history, { role: "user", content: text }],
          tools: { end_call },
          abortSignal: ctx.signal,
        });
        return result.textStream;
      });
    `),
    p(
      "The reply streams into the call as the model writes it. If the caller talks over it, the session stops speaking and `ctx.signal` stops the model. See [Interruptions and barge-in](/docs/guides/interruptions).",
    ),
    h2("Hang up"),
    p("The call ends when the session closes. Any of these closes it:"),
    table(
      ["Who decides", "How"],
      [
        ["The model", "It calls the `end_call` tool. The session closes and `converse` resolves."],
        ["Your code", "You call `session.close()`. It is idempotent, so calling it after the model has hung up is safe."],
        ["The caller", "They hang up. Twilio closes the socket and `converse` resolves."],
      ],
    ),
    p(
      "To hang up from your own code after a goodbye, wait for the goodbye to finish playing. Closing while a reply is still playing cuts it off.",
    ),
    ts(`
      import { answer } from "./agent";

      let done = false;
      session.on("speech.end", () => {
        if (done) session.close();
      });

      await session.converse((text, ctx) => {
        if (text.toLowerCase().includes("goodbye")) {
          done = true;
          return "Thanks for calling. Goodbye.";
        }
        return answer(text, ctx);
      });
    `),
    warn(
      "Check who is calling your server",
      "Anyone who finds your webhook and stream URLs can open a session on your provider keys. Check that requests come from Twilio before you go live; see [Twilio](/docs/integrations/twilio).",
    ),
    h2("Next steps"),
    ul(
      "[One session per caller](/docs/guides/per-caller-sessions): let a caller whose line drops resume the same conversation.",
      "[Latency and audio formats](/docs/guides/latency-and-audio): what `sampleRate` and `encoding` change.",
      "[Twilio](/docs/integrations/twilio): the Twilio transport in detail.",
    ),
  ],
};

const perCallerSessions: DocPage = {
  slug: "guides/per-caller-sessions",
  title: "One session per caller",
  description: "Give each caller a keyed session that is still there, with its history, when they reconnect.",
  blocks: [
    p(
      "Connections drop. A phone line breaks up, a browser tab reloads, a laptop changes networks. Without a key, each new connection starts a new session, and the agent forgets the conversation. With a key, the caller gets the same session back.",
    ),
    h2("Give the session a key"),
    p("Pass `key` to `createSession`. It is any string that identifies the caller."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      const provider = { stt: deepgram(), tts: elevenlabs() };

      await using first = await createSession(provider, { key: "caller:+15551234567" });
      const again = await createSession(provider, { key: "caller:+15551234567" });

      console.log(first.id === again.id); // true
    `),
    p(
      "With a key, `createSession` first looks for a live session with that key. If there is one, you get it back. If there isn't, it starts a new one. A caller who reconnects, to this server or another, picks up where they left off.",
    ),
    h2("Choose and store the key"),
    p("A good key is one your server can compute again, from the same caller, on every connection:"),
    ul(
      "**Phone calls:** the caller's number, as in `caller:+15551234567`.",
      "**Signed-in users:** your user id from the authenticated request, as in `user:42`.",
      "**Anonymous clients:** a random id from `crypto.randomUUID()`, created on first connect and stored by the client, for example in a cookie, then sent again when it reconnects.",
      "**Any of them:** a prefix such as `caller:` or `user:`, so keys from different sources can't collide.",
    ),
    p(
      "If you would rather keep `session.id`, store it where your server can read it on reconnect, such as your database, and use `getSession` (below).",
    ),
    warn(
      "A key is not a password",
      "Whoever can make your server use a key resumes that session and its history. Derive keys from identity you have checked. A random id the client was given is fine; a user id the client sends unchecked is not.",
    ),
    h2("Reconnect the caller"),
    p("This server keys each session by the signed-in user. Each new socket from the same user gets the same session."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";
      import { webSocketAudio } from "voiceai-sdk/ws";
      import { answer } from "./agent";
      import { getUserId } from "./auth";

      const provider = { stt: deepgram(), tts: elevenlabs() };

      Bun.serve({
        port: 3000,
        async fetch(req, server) {
          const userId = await getUserId(req);
          if (userId && server.upgrade(req, { data: { userId } })) return;
          return new Response("unauthorized", { status: 401 });
        },
        websocket: {
          async open(ws) {
            const session = await createSession(provider, {
              key: \`user:\${ws.data.userId}\`,
              idleTimeoutMs: 120_000,
            });
            session.connect(webSocketAudio(ws));
            await session.converse(answer);
          },
        },
      });
    `),
    p(
      "When the socket closes, `converse` resolves and the session stays open. When the same user connects again, `createSession` returns that session, and `session.connect` attaches the new socket.",
    ),
    table(
      ["", "After a reconnect"],
      [
        ["`session.id` and `session.key`", "The same."],
        ["`ctx.history`", "The same turns, so a handler that passes it to the model continues the conversation."],
        ["The audio connection", "Gone. Call `session.connect` with the new socket."],
        ["Your `converse` call", "Resolved when the old socket closed. Call `converse` again."],
      ],
    ),
    p("You don't need storage of your own to remember the conversation. It comes back with the session."),
    h2("Set how long a session waits"),
    p(
      "A keyed session doesn't close when its socket does, so something else has to close it. `idleTimeoutMs` closes the session once it has been idle for that long. A session with no socket connected is idle, so this is the window a caller has to come back in.",
    ),
    p(
      "This is why the server above doesn't use `await using`. It would close the session when `open` returns, which is when the socket closes, and the caller would have nothing to come back to.",
    ),
    p(
      "When the conversation is really over, such as when the model calls `end_call`, close the session then instead of waiting for the timeout. See [Clean up sessions](/docs/guides/cleanup).",
    ),
    h2("Find sessions by id or key"),
    p(
      "`listSessions` returns `{ id, key, startedAt, state }` for each live session. `getSession` reconnects to one by id. Neither starts a new session.",
    ),
    ts(`
      import { getSession, listSessions } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      const provider = { stt: deepgram(), tts: elevenlabs() };

      const live = await listSessions(provider);
      const found = live.find((s) => s.key === "user:42");

      if (found) {
        const session = await getSession(provider, found.id);
        console.log(session.key, session.usage());
      }
    `),
    p(
      "Don't use `await using` with `getSession` for a session a caller is still in. When the scope ends, it would close their session.",
    ),
    h2("Next steps"),
    ul(
      "[Sessions and keys](/docs/concepts/sessions-and-keys): how keyed sessions work.",
      "[Clean up sessions](/docs/guides/cleanup): make sure keyed sessions close when callers don't come back.",
      "[Build a phone agent](/docs/guides/build-a-phone-agent): key sessions by the caller's phone number.",
    ),
  ],
};

const interruptions: DocPage = {
  slug: "guides/interruptions",
  title: "Interruptions and barge-in",
  description: "Stop speaking when the caller talks, stop the model with it, and choose when a turn ends.",
  blocks: [
    p(
      "Callers don't wait for an agent to finish. When they talk over a reply, the agent should stop, listen, and answer what they just said. This is called barge-in. `session.converse` handles it for you; this page shows what happens and which parts you control.",
    ),
    h2("What happens when the caller talks over a reply"),
    ol(
      "The session is speaking a reply your handler returned.",
      "Voice activity detection hears the caller start to speak.",
      "The session stops the speech, emits `interrupt`, and aborts `ctx.signal` for that turn.",
      "Once the caller has been silent for `vad.silenceMs`, the session calls your handler with the new text.",
    ),
    table(
      ["Control", "What it does"],
      [
        ["`ctx.signal`", "Aborts when the current turn is interrupted"],
        ["`vad.silenceMs`", "How long the caller must be silent before a turn ends"],
        ["`session.on(\"interrupt\", fn)`", "Runs `fn` each time speech is cut off"],
        ["`session.interrupt()`", "Stops the current speech from your own code"],
        ["`session.capabilities.interruptions`", "Whether the session can stop speech partway"],
      ],
    ),
    h2("Stop the model with `ctx.signal`"),
    p(
      "A reply that was cut off is no longer needed, but the model keeps writing it unless you stop it. Pass `ctx.signal` to the model call and to anything else the handler waits on.",
    ),
    ts(`
      import { streamText } from "ai";

      await session.converse(async (text, ctx) => {
        const res = await fetch("https://api.example.com/orders/latest", { signal: ctx.signal });
        const order = await res.json();

        const result = streamText({
          model: "openai/gpt-5",
          system: \`Answer questions about this order: \${JSON.stringify(order)}\`,
          messages: [...ctx.history, { role: "user", content: text }],
          abortSignal: ctx.signal,
        });
        return result.textStream;
      });
    `),
    p(
      "When the caller interrupts, the `fetch` and the model stream both stop, and the model stops producing a reply nobody will hear. The next turn starts from the caller's new words.",
    ),
    h2("Choose when a turn ends"),
    p(
      "`vad.silenceMs` is how long the caller must be silent before the session treats the turn as finished and calls your handler.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession(
        { stt: deepgram(), tts: elevenlabs() },
        { vad: { silenceMs: 800 } },
      );
    `),
    ul(
      "A shorter value answers sooner, but can cut in when the caller pauses mid-sentence.",
      "A longer value lets the caller pause to think, but every reply starts later.",
    ),
    p("Tune it on recordings of real calls. The right value depends on your callers and on what they are asked."),
    h2("Pick up after an interruption"),
    p(
      "The `interrupt` event fires each time speech is cut off. Use it to tell the model on the next turn, so it doesn't repeat the whole reply or lose the thread.",
    ),
    ts(`
      import { streamText } from "ai";

      let interrupted = false;
      session.on("interrupt", () => {
        interrupted = true;
      });

      await session.converse((text, ctx) => {
        const note = interrupted ? " The caller interrupted your last reply. Don't repeat it in full." : "";
        interrupted = false;

        const result = streamText({
          model: "openai/gpt-5",
          system: "You are a helpful voice assistant. Keep answers short." + note,
          messages: [...ctx.history, { role: "user", content: text }],
          abortSignal: ctx.signal,
        });
        return result.textStream;
      });
    `),
    h2("Stop speech from your own code"),
    p(
      "`session.interrupt()` stops the current speech right away. Use it when something outside the conversation decides, such as a supervisor pressing Stop in a dashboard.",
    ),
    ts(`
      import { getSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      const provider = { stt: deepgram(), tts: elevenlabs() };

      export async function stopSpeaking(sessionId: string) {
        const session = await getSession(provider, sessionId);
        session.interrupt();
      }
    `),
    p(
      "This example doesn't use `await using`. The session belongs to the call, and ending the scope would close it and hang up on the caller.",
    ),
    h2("Check that the provider supports it"),
    p(
      "`session.capabilities.interruptions` is `true` when the session can stop speech partway. It depends on the provider; see [Capabilities](/docs/reference/capabilities).",
    ),
    ts(`
      if (!session.capabilities.interruptions) {
        console.warn(\`\${session.provider} can't be interrupted. Keep replies short.\`);
      }
    `),
    p("Where it is `false`, ask the model for short replies, so the caller doesn't wait long for a turn to speak."),
    h2("Next steps"),
    ul(
      "[Latency and audio formats](/docs/guides/latency-and-audio): how `vad.silenceMs` adds to the wait before a reply.",
      "[Give your agent a voice](/docs/guides/give-your-agent-a-voice): the full model handler.",
    ),
  ],
};

const testingWithMock: DocPage = {
  slug: "guides/testing-with-mock",
  title: "Test with mock()",
  description: "Test voice code in memory with scripted transcripts and fake audio, with no network and no API keys.",
  blocks: [
    p(
      "`mock()` from `voiceai-sdk/mock` is a provider that runs inside your process. It has the same session API as a real provider, makes no network calls, and needs no key. Use it to test the code around speech: your handlers, your branches on `ok`, and your cleanup.",
    ),
    h2("Make the provider a parameter"),
    p(
      "Tests can only swap in `mock()` if your code lets them. Take the provider as an argument, with the real one as the default.",
    ),
    ts(`
      // agent.ts
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      type Provider = Parameters<typeof createSession>[0];

      export function openAgentSession(provider: Provider = { stt: deepgram(), tts: elevenlabs() }) {
        return createSession(provider, { vad: { silenceMs: 800 } });
      }

      export async function answer(text: string): Promise<string> {
        if (text.toLowerCase().includes("hours")) return "We're open nine to five, Monday to Friday.";
        return "I can help with opening hours. What would you like to know?";
      }
    `),
    p(
      "`answer` is a `converse` handler. In production it would call a model; keep that call behind a parameter too, so tests don't reach the network.",
    ),
    h2("Script what the session hears"),
    table(
      ["Use", "To"],
      [
        ["`mock()`", "Get a session with no network and no key"],
        ["`mock.audio(text)`", "Make fake audio bytes that transcribe to `text`"],
        ["`mock({ transcripts: [...] })`", "Fix what `transcribe` and `listen` return, in order, whatever audio you pass"],
        ["`session.speak` on a mock session", "Get silent PCM of a plausible length, so duration checks work"],
      ],
    ),
    p(
      "`mock.audio` suits tests that start from audio. `transcripts` suits tests where your code reads audio from somewhere else, such as a transport, and only the words matter.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using session = await createSession(mock({ transcripts: ["what are your hours", "thanks, bye"] }));

      const first = await session.transcribe(new Uint8Array(3200));
      const second = await session.transcribe(new Uint8Array(3200));

      console.log(first.text, second.text); // "what are your hours" "thanks, bye"
    `),
    h2("Test a converse handler"),
    p(
      "Call the handler the way `converse` would, with the text the session heard, then speak the reply. Pick your test runner:",
    ),
    tabs(
      {
        label: "bun:test",
        lang: "ts",
        code: `
          import { expect, test } from "bun:test";
          import { mock } from "voiceai-sdk/mock";
          import { answer, openAgentSession } from "./agent";

          test("answers a question about opening hours", async () => {
            await using session = await openAgentSession(mock());

            const heard = await session.transcribe(mock.audio("what are your hours"));
            const reply = await answer(heard.text);
            const spoken = await session.speak(reply);

            expect(heard.ok).toBe(true);
            expect(reply).toContain("nine to five");
            expect(spoken.ok).toBe(true);
          });
        `,
      },
      {
        label: "node:test",
        lang: "ts",
        code: `
          import assert from "node:assert/strict";
          import { test } from "node:test";
          import { mock } from "voiceai-sdk/mock";
          import { answer, openAgentSession } from "./agent.ts";

          test("answers a question about opening hours", async () => {
            await using session = await openAgentSession(mock());

            const heard = await session.transcribe(mock.audio("what are your hours"));
            const reply = await answer(heard.text);
            const spoken = await session.speak(reply);

            assert.equal(heard.ok, true);
            assert.match(reply, /nine to five/);
            assert.equal(spoken.ok, true);
          });
        `,
      },
    ),
    p(
      "If your handler reads `ctx`, pass it an object with `signal`, `history` and `session`, using the mock session and `new AbortController().signal`. Aborting that controller in a test checks how the handler behaves when the caller interrupts.",
    ),
    h2("Assert on silence"),
    p(
      "Audio with no speech is a result, not an error. `transcribe` resolves with `ok: false` and a `reason`, so test that your code checks `ok` instead of wrapping the call in `try`.",
    ),
    ts(`
      import { expect, test } from "bun:test";
      import { mock } from "voiceai-sdk/mock";
      import { openAgentSession } from "./agent";

      test("hears nothing in silence", async () => {
        await using session = await openAgentSession(mock());

        const heard = await session.transcribe(mock.audio(""));

        expect(heard.ok).toBe(false);
        expect(heard.reason).toBe("no_speech");
      });
    `),
    p(
      "Then test the branch your app takes on `ok: false`, such as asking the caller to repeat, with the same audio.",
    ),
    h2("Run it in CI"),
    p("Mock reads no keys and opens no connections, so these tests run on any CI runner without secrets."),
    tabs(
      { label: "Bun", lang: "bash", code: "bun test" },
      { label: "Node", lang: "bash", code: "npx tsx --test agent.test.ts" },
    ),
    ul(
      "Leave provider keys out of the CI environment. A test that uses a real provider by mistake then fails instead of calling the provider.",
      "`await using` closes each mock session when its test ends, so sessions don't leak between tests.",
      "Mock only understands audio made with `mock.audio`. To check real recordings, run them through a real provider outside your unit tests.",
    ),
    h2("Next steps"),
    ul(
      "[Mock](/docs/providers/mock): every option of the mock provider.",
      "[Give your agent a voice](/docs/guides/give-your-agent-a-voice): the handler these tests exercise.",
    ),
  ],
};

const latencyAndAudio: DocPage = {
  slug: "guides/latency-and-audio",
  title: "Latency and audio formats",
  description: "Choose a sample rate and encoding, stream speech in chunks, and measure where the time goes in each turn.",
  blocks: [
    p(
      "A voice agent feels slow when the caller waits in silence. Most of that wait is the time from the end of their sentence to the first sound of the reply. This page covers the settings that affect it and how to measure it in your own setup.",
    ),
    note(
      "Developer preview",
      "These docs don't give latency figures. Timing depends on the provider, the model, the region and the network, so measure it in your own setup.",
    ),
    h2("Pick a sample rate and encoding"),
    p(
      "`sampleRate` and `encoding` describe the audio the session reads and writes. Set them to match what your transport carries.",
    ),
    table(
      ["Option", "Value", "Typical use"],
      [
        ["`sampleRate`", "`8000`", "Phone calls, such as Twilio Media Streams"],
        ["`sampleRate`", "`16000`", "Speech from microphones and browsers"],
        ["`sampleRate`", "`24000`, `48000`", "Higher-fidelity output, such as audio played in an app"],
        ["`encoding`", "`\"pcm16\"`", "Uncompressed 16-bit samples, the simplest to process"],
        ["`encoding`", "`\"mulaw\"`", "Phone audio. Twilio sends and expects 8 kHz mu-law"],
        ["`encoding`", "`\"opus\"`", "Compressed audio, for links where bandwidth matters"],
      ],
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { cartesia } from "voiceai-sdk/cartesia";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(
        { stt: deepgram(), tts: cartesia() },
        { sampleRate: 16000, encoding: "pcm16" },
      );
    `),
    p(
      "If a provider can't work in the format you ask for, `createSession` throws `VoiceError` with code `unsupported`. Which formats each provider accepts depends on the provider; see [Capabilities](/docs/reference/capabilities).",
    ),
    h2("Stream speech in chunks"),
    p(
      "Awaiting `speak` waits for the whole clip. Iterating it gives you `{ data, ms }` chunks as they arrive: `data` is audio bytes in the session's format, and `ms` is how much audio the chunk holds. Start playback with the first chunk instead of the last.",
    ),
    ts(`
      const speech = session.speak("Your order shipped this morning and should arrive on Thursday.");

      for await (const chunk of speech) {
        player.send(chunk.data); // a WebSocket to whatever plays the audio
        console.log(\`sent \${chunk.ms} ms of audio\`);
      }
    `),
    p(
      "Whether chunks arrive while the provider is still synthesizing depends on the provider; check `session.capabilities.streamingTts`. When the session is connected to a transport, `say` and `converse` send the audio for you.",
    ),
    h2("Start speaking before the reply is done"),
    p(
      "`speak` also accepts an `AsyncIterable<string>`. It sends text to the TTS provider as it arrives, so the first audio can come back while the model is still writing.",
    ),
    ts(`
      import { streamText } from "ai";

      const result = streamText({ model: "openai/gpt-5", prompt: "Explain our return policy in two sentences." });

      for await (const chunk of session.speak(result.textStream)) {
        player.send(chunk.data);
      }
    `),
    p(
      "`converse` does the same when your handler returns a stream. A handler that awaits the full text and returns a string makes the caller wait for the whole reply before hearing any of it.",
    ),
    h2("Measure where the time goes"),
    p(
      "Your handler runs when the final transcript is ready, and `speech.start` fires when the reply starts playing. The time between them is your part of the wait.",
    ),
    ts(`
      import { streamText } from "ai";

      let heardAt = 0;

      session.on("speech.start", () => {
        if (heardAt) console.log(\`first audio \${Math.round(performance.now() - heardAt)} ms after the transcript\`);
      });

      await session.converse((text, ctx) => {
        heardAt = performance.now();
        const result = streamText({
          model: "openai/gpt-5",
          messages: [...ctx.history, { role: "user", content: text }],
          abortSignal: ctx.signal,
        });
        return result.textStream;
      });
    `),
    p("That interval covers:"),
    ul(
      "Your handler, including any lookups it awaits before calling the model.",
      "The model's time to its first words.",
      "The TTS provider's time to its first audio.",
    ),
    p(
      "It doesn't cover the `vad.silenceMs` wait before the transcript is final, or the network between your server and the listener. Add more `performance.now()` marks inside the handler to split it further.",
    ),
    h2("What to change first"),
    ul(
      "**Return a stream, not a string,** from your `converse` handler.",
      "**Don't await slow work before the model call** if the model can start without it.",
      "**Ask for a short first sentence.** Speech can only start once the model has written something to say.",
      "**Tune `vad.silenceMs`.** Lower it if replies start late; raise it if the agent cuts callers off. See [Interruptions and barge-in](/docs/guides/interruptions).",
      "**Compare providers on your own audio.** Response times depend on the provider and the region. See [Benchmarks](/docs/reference/benchmarks).",
    ),
    h2("Next steps"),
    ul(
      "[Audio streaming](/docs/concepts/audio-streaming): how audio moves through a session.",
      "[Capabilities](/docs/reference/capabilities): which formats and streaming modes each provider supports.",
    ),
  ],
};

const cleanup: DocPage = {
  slug: "guides/cleanup",
  title: "Clean up sessions",
  description: "Make sure every session closes, with scoped disposal, timeouts, a shutdown handler, and a sweep for sessions that leaked.",
  blocks: [
    p(
      "A session holds a connection to the provider until it closes. A session you forget stays open until a timeout or the provider ends it. This page covers each way a session closes and how to find the ones that didn't.",
    ),
    h2("Scope sessions with `await using`"),
    p(
      "A session is an `AsyncDisposable`. Open it with `await using` and it closes when the block ends, whether the code returns or throws.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      async function summarize(audio: Uint8Array) {
        await using session = await createSession(openai());
        const result = await session.transcribe(audio);
        if (!result.ok) return null;
        return result.text;
      } // the session closes here, on every path
    `),
    p(
      "Use `await using` whenever a session lives as long as one function or one connection. The exception is a keyed session a caller should be able to come back to; see [One session per caller](/docs/guides/per-caller-sessions).",
    ),
    h2("Close a session yourself"),
    p(
      "`session.close()` closes the session and releases the provider connection. It is idempotent: calling it on a session that is already closed, or closing, does nothing. You can call it from several places without tracking who got there first.",
    ),
    ts(`
      await session.close();
      await session.close(); // safe, does nothing
    `),
    p("After `close`, `converse` resolves, and calls that need the session fail with a `VoiceError` with code `closed`."),
    h2("Set timeouts as a backstop"),
    p("Timeouts close sessions that your code didn't. Set them on every session that isn't scoped with `await using`."),
    table(
      ["Option", "Closes the session when", "Use it for"],
      [
        ["`idleTimeoutMs`", "It has been idle for that long", "Keyed sessions waiting for a reconnect, and callers who leave"],
        ["`timeoutMs`", "It has been open for that long, whatever is happening", "A hard limit on any one session"],
      ],
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      const session = await createSession(openai(), {
        key: "caller:+15551234567",
        idleTimeoutMs: 2 * 60 * 1000,
        timeoutMs: 30 * 60 * 1000,
      });
    `),
    h2("Run code when a session closes"),
    p(
      "The `close` event fires however the session closed: `await using`, `close()`, a timeout, or the provider. It is the one place to record usage and remove the session from your own bookkeeping.",
    ),
    ts(`
      session.on("close", () => {
        const { audioInMs, audioOutMs, characters } = session.usage();
        console.log(\`session \${session.id} closed\`, { audioInMs, audioOutMs, characters });
      });
    `),
    h2("Close sessions on shutdown"),
    p(
      "When your server stops, close the sessions it opened. Keep them in a set, remove each one on `close`, and close what is left on `SIGTERM`.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      type Session = Awaited<ReturnType<typeof createSession>>;
      const open = new Set<Session>();

      export async function startSession() {
        const session = await createSession(openai(), { idleTimeoutMs: 60_000 });
        open.add(session);
        session.on("close", () => open.delete(session));
        return session;
      }

      process.on("SIGTERM", async () => {
        await Promise.allSettled([...open].map((session) => session.close()));
        process.exit(0);
      });
    `),
    p(
      "Close only the sessions in your own set. `listSessions` can include sessions that other servers opened, and closing those would hang up on their callers. Because `close` is idempotent, a session that closes on its own during shutdown causes no error.",
    ),
    h2("Find leaked sessions"),
    p(
      "`listSessions` returns `{ id, key, startedAt, state }` for each live session. A session that has been open far longer than any call you expect has probably leaked.",
    ),
    ts(`
      import { getSession, listSessions } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      const provider = openai();
      const cutoff = Date.now() - 2 * 60 * 60 * 1000;

      for (const info of await listSessions(provider)) {
        if (new Date(info.startedAt).getTime() < cutoff) {
          console.log("closing", info.id, info.key, info.state);
          const session = await getSession(provider, info.id);
          await session.close();
        }
      }
    `),
    p("To look without closing anything, use the CLI:"),
    code(
      "bash",
      `
      npx voiceai-sdk sessions list --provider openai
    `,
    ),
    p(
      "If you find leaks, set `timeoutMs` so no session can outlive your longest expected call, then find the code path that skipped `await using` or `close`.",
    ),
    h2("Next steps"),
    ul(
      "[Lifecycle and cleanup](/docs/concepts/lifecycle-and-cleanup): the states a session moves through.",
      "[Errors](/docs/reference/errors): what `closed` and the other error codes mean.",
    ),
  ],
};

export const guidePages: DocPage[] = [
  giveYourAgentAVoice,
  buildAPhoneAgent,
  perCallerSessions,
  interruptions,
  testingWithMock,
  latencyAndAudio,
  cleanup,
];
