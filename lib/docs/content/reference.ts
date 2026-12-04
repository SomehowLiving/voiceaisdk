import { type DocPage, code, h2, h3, note, p, sh, table, tabs, tip, ts, ul, warn } from "../blocks";

const sessionPage: DocPage = {
  slug: "reference/session",
  title: "Session API",
  description: "Every export of the core package and every member of a session, grouped by what it does.",
  blocks: [
    p(
      "The core package exports four functions and the `VoiceError` class. Provider factories live on their own subpaths, such as `voiceai-sdk/deepgram`, and transports live on `voiceai-sdk/twilio`, `voiceai-sdk/livekit` and `voiceai-sdk/ws`.",
    ),
    ts(`
      import { createSession, getSession, listSessions, listVoices, VoiceError } from "voiceai-sdk";
    `),
    p(
      "When the provider or the session fails, methods throw a `VoiceError` with a `code`. Expected outcomes, such as audio with no speech, come back as results instead. See [Errors](/docs/reference/errors).",
    ),
    h2("`createSession`"),
    p(
      "`createSession(provider, options?)` opens a connection to the provider and resolves with a `Session`. A session is an `AsyncDisposable`, so `await using` closes it when the scope ends, even if your code throws.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession(
        { stt: deepgram(), tts: elevenlabs() },
        { language: "en-US", sampleRate: 16000, encoding: "pcm16", vad: { silenceMs: 600 } },
      );
    `),
    p("`provider` takes one of three shapes:"),
    ul(
      "A speech-to-speech provider: `openai()`.",
      "A provider that does both directions: `google()`, `azure()`, `aws()`, `deepgram()`, `local()` or `mock()`.",
      "A pipeline that mixes providers: `{ stt: deepgram(), tts: elevenlabs() }`.",
    ),
    h3("Options"),
    table(
      ["Option", "Type", "What it does"],
      [
        [
          "`key`",
          "`string`",
          "Your name for the session, such as `\"caller:+15551234567\"`. If a live session has this key, you get that session back.",
        ],
        ["`language`", "`string`", "The language to recognize and speak, such as `\"en-US\"`."],
        ["`voice`", "`string`", "The voice id to speak with. Get ids from `listVoices`."],
        ["`sampleRate`", "`8000`, `16000`, `24000` or `48000`", "Sample rate of audio in and out, in Hz."],
        ["`encoding`", "`\"pcm16\"`, `\"mulaw\"` or `\"opus\"`", "Encoding of audio in and out."],
        [
          "`vad`",
          "`{ silenceMs?: number }` or `false`",
          "Voice activity detection. `silenceMs` is how long a pause ends a turn. `false` turns it off.",
        ],
        ["`timeoutMs`", "`number`", "Close the session after this long in total, whatever is happening."],
        ["`idleTimeoutMs`", "`number`", "Close the session after this long with no audio in or out."],
        ["`metadata`", "`Record<string, string>`", "Your own labels, such as a tenant or call id. Not for secrets."],
      ],
    ),
    p(
      "If the provider can't honour an option, `createSession` throws a `VoiceError` with code `unsupported`. The SDK never ignores an option silently. See [Capabilities](/docs/reference/capabilities).",
    ),
    h3("`getSession` and `listSessions`"),
    p(
      "Pass a `key` and `createSession` returns the live session with that key if there is one, so a caller who reconnects resumes the same session. Without a match, it opens a new one.",
    ),
    p(
      "`getSession(provider, id)` reconnects to a live session by its id. `listSessions(provider)` returns `{ id, key, startedAt, state }[]` for the provider's live sessions.",
    ),
    ts(`
      import { getSession, listSessions } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      const provider = openai();
      const sessions = await listSessions(provider);
      for (const s of sessions) console.log(s.id, s.key, s.startedAt, s.state);

      await using session = await getSession(provider, sessions[0].id);
    `),
    p("See [Sessions and keys](/docs/concepts/sessions-and-keys) for how keys work across servers."),
    h2("Identity"),
    table(
      ["Member", "Value"],
      [
        ["`session.id`", "The session's id. Pass it to `getSession` to reconnect."],
        ["`session.key`", "The `key` you passed to `createSession`, if any."],
        ["`session.provider`", "The provider's name, such as `\"deepgram\"`."],
        [
          "`session.capabilities`",
          "Booleans: `streamingStt`, `streamingTts`, `speechToSpeech`, `wordTimings`, `diarization`, `interruptions` and `voices`.",
        ],
      ],
    ),
    p(
      "[Capabilities](/docs/reference/capabilities) explains each flag and how a pipeline combines them. The examples below assume a `session` opened as above.",
    ),
    h2("Speech-to-text"),
    h3("`session.transcribe(audio, opts?)`"),
    p(
      "Batch recognition. `audio` is a `Uint8Array`, `ArrayBuffer`, `Blob` or `ReadableStream`. It resolves with `{ ok, text, words, language, durationMs, reason? }`. Each entry in `words` is `{ text, startMs, endMs, confidence }`.",
    ),
    ts(`
      const result = await session.transcribe(await Bun.file("call.wav").bytes());

      if (result.ok) {
        for (const w of result.words) console.log(w.startMs, w.endMs, w.text, w.confidence);
      } else {
        console.log("no transcript:", result.reason);
      }
    `),
    p(
      "When there is no transcript, `ok` is `false` and `reason` is `\"no_speech\"`, `\"timeout\"` or `\"unsupported_audio\"`. These are results, not exceptions.",
    ),
    h3("`session.listen(stream)`"),
    p(
      "Streaming recognition. `stream` is an `AsyncIterable<Uint8Array>` or a `ReadableStream`. It returns an async iterable of `{ type, text, startMs, endMs, speaker? }`, where `type` is `\"partial\"` or `\"final\"`.",
    ),
    ts(`
      for await (const t of session.listen(Bun.file("call.pcm").stream())) {
        if (t.type === "final") console.log(t.speaker ?? "?", t.text);
      }
    `),
    p(
      "A partial can change as more audio arrives. A final is settled. `speaker` is set only when the session supports diarization.",
    ),
    h2("Text-to-speech"),
    h3("`session.speak(text, opts?)`"),
    p(
      "`text` is a string, or an `AsyncIterable<string>` such as streaming LLM output. `opts` takes `voice`, `speed` and `format`. Which values they accept depends on the provider.",
    ),
    p(
      "It returns a `Speech`. Await it for `{ ok, audio, durationMs, characters }`, or iterate it to get `{ data, ms }` chunks as they are made.",
    ),
    ts(`
      import { createSession, listVoices } from "voiceai-sdk";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      const voices = await listVoices(elevenlabs());
      await using session = await createSession(elevenlabs(), { voice: voices[0].id });

      // Await it for the whole clip.
      const result = await session.speak("Your order has shipped.");
      console.log(result.ok, result.durationMs, result.characters);

      // Or iterate it to use chunks as they arrive.
      for await (const chunk of session.speak("It should arrive on Friday.")) {
        process.stdout.write(chunk.data);
      }
    `),
    p("Pass an async iterable to start speaking before the whole reply exists:"),
    ts(`
      async function* reply() {
        yield "Let me check that. ";
        yield "Your order shipped this morning.";
      }

      await session.speak(reply());
    `),
    h3("`listVoices(provider)`"),
    p(
      "Lists the voices a provider offers as `{ id, name, language, gender? }[]`. Pass an `id` as the `voice` option, or as `voice` in `speak` options for a single call.",
    ),
    h2("Conversation"),
    h3("`session.connect(transport)`"),
    p("Attaches audio in and out. Once connected, the session hears the transport's audio and speaks into it."),
    table(
      ["Transport", "Import from"],
      [
        ["`twilioMediaStream(ws)`", "`voiceai-sdk/twilio`"],
        ["`livekitRoom(room, { identity })`", "`voiceai-sdk/livekit`"],
        ["`webSocketAudio(ws)`", "`voiceai-sdk/ws`"],
      ],
    ),
    h3("`session.converse(handler)`"),
    p(
      "Runs the turn loop. For each final transcript it calls `handler(text, ctx)` and speaks the string or `AsyncIterable<string>` the handler returns. It handles barge-in, and resolves when the session closes.",
    ),
    p(
      "`ctx` is `{ signal, history, session }`. `signal` aborts when the reply is no longer wanted, such as when the caller talks over it, so pass it to your model call. `history` holds the conversation so far.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";
      import { twilioMediaStream } from "voiceai-sdk/twilio";
      import { answer } from "./answer.js"; // your model call

      export async function handleCall(ws: WebSocket) {
        await using session = await createSession({ stt: deepgram(), tts: elevenlabs() });
        session.connect(twilioMediaStream(ws));

        await session.say\`Thanks for calling. How can I help?\`;
        await session.converse((text, { signal, history }) => answer(text, history, signal));
      }
    `),
    h3("`session.say`"),
    p(
      "A tagged template that speaks into the connected transport. With no transport connected, it resolves with a `SpeakResult` instead. Interpolated values are spoken as plain text, never as SSML, so user input can't inject markup.",
    ),
    ts(`
      const name = "Ana <break time='3s'/>";
      await session.say\`Thanks, \${name}. One moment.\`; // the tag is not treated as SSML
    `),
    h3("`session.interrupt()`"),
    p("Stops the current speech now. `converse` does this for you on barge-in. Call it yourself to cut a reply short."),
    h3("`session.pause()` and `session.resume()`"),
    p(
      "Pause and resume the session. Support depends on the provider. Where it isn't available, both throw `VoiceError` with code `unsupported`, and there is no capability flag for it.",
    ),
    ts(`
      try {
        await session.pause();
      } catch (err) {
        if (!(err instanceof VoiceError && err.code === "unsupported")) throw err;
      }
    `),
    h2("Events"),
    p("`session.on(event, fn)` registers a listener for one of six events."),
    table(
      ["Event", "Fires when"],
      [
        ["`transcript`", "A partial or final transcript arrives."],
        ["`interrupt`", "Speech stops early, because the caller talked over it or you called `session.interrupt()`."],
        ["`speech.start`", "The session starts playing speech."],
        ["`speech.end`", "The speech finishes or is cut off."],
        ["`error`", "A failure happens that isn't tied to a call you are awaiting. The listener gets a `VoiceError`."],
        ["`close`", "The session closes, whether you, the transport or the provider closed it."],
      ],
    ),
    ts(`
      session.on("transcript", (t) => console.log(t.type, t.text));
      session.on("error", (err) => console.error(err.code, err.provider));
      session.on("close", () => console.log("session closed"));
    `),
    h2("Lifecycle"),
    h3("`session.close()`"),
    p(
      "Closes the session and releases the provider connection. It is idempotent, so calling it twice is safe. `await using` calls it for you at the end of the scope. Calls on a closed session throw `VoiceError` with code `closed`.",
    ),
    p(
      "Set `idleTimeoutMs` to close sessions that stop receiving audio. See [Lifecycle and cleanup](/docs/concepts/lifecycle-and-cleanup).",
    ),
    h3("`session.usage()`"),
    p(
      "Returns what the session has used so far: `{ audioInMs, audioOutMs, characters }`. `audioInMs` is audio heard, `audioOutMs` is audio spoken, and `characters` counts text sent to speech.",
    ),
    ts(`
      const { audioInMs, audioOutMs, characters } = session.usage();
      console.log({ session: session.id, audioInMs, audioOutMs, characters });
    `),
    h2("Escape hatches"),
    p(
      "`session.native` is the provider's own client or socket. `session.ext.<provider>` holds helpers specific to that provider. Use them only for what the session API doesn't cover: code that uses them works with that provider alone. See [Native API](/docs/reference/native).",
    ),
  ],
};

const cliPage: DocPage = {
  slug: "reference/cli",
  title: "CLI",
  description:
    "Check your setup, transcribe a file, synthesize speech, list voices and sessions, and run an MCP server from the command line.",
  blocks: [
    p(
      "The `voiceai-sdk` package ships a CLI. Run it with `npx`. It uses the same adapters and the same environment variables as your code, so it is a quick way to check a key or try a provider before you write any code.",
    ),
    sh(`
      npx voiceai-sdk doctor
    `),
    p(
      "Install `voiceai-sdk` in your project first. `npx` then runs the version your code uses, instead of downloading another one.",
    ),
    h2("Commands"),
    h3("`doctor`"),
    p(
      "Checks your Node version, which provider keys it can see, and whether `whisper-cli` and `piper` are on `PATH`. It prints one line per provider and exits with `1` if a provider you configured can't connect.",
    ),
    h3("`transcribe`"),
    p(
      "Transcribes an audio file with one provider and prints the text. With `--json` it prints the whole result, including `words`, `language` and `durationMs`.",
    ),
    sh(`
      npx voiceai-sdk transcribe call.wav --provider deepgram
      npx voiceai-sdk transcribe call.wav --provider deepgram --json > call.json

      # No account needed: whisper.cpp on your machine
      npx voiceai-sdk transcribe call.wav --provider local
    `),
    p("If the provider hears no speech, the result has `ok: false`. The command prints the `reason` and exits with `1`."),
    h3("`say`"),
    p(
      "Speaks text with one provider and writes the audio to the file you name with `--out`. This example picks the first voice from `voices`, then speaks with it:",
    ),
    sh(`
      VOICE_ID=$(npx voiceai-sdk voices --provider elevenlabs --json | jq -r '.[0].id')
      npx voiceai-sdk say "Hello" --provider elevenlabs --voice "$VOICE_ID" --out hello.wav
    `),
    h3("`voices`"),
    p(
      "Lists the voices a provider offers: id, name, language, and gender where the provider reports it. It is `listVoices` from the command line.",
    ),
    sh(`
      npx voiceai-sdk voices --provider cartesia
    `),
    h3("`sessions list`"),
    p(
      "Lists a provider's live sessions with their id, key, start time and state. It is `listSessions` from the command line.",
    ),
    sh(`
      npx voiceai-sdk sessions list --provider openai
    `),
    h2("Flags"),
    table(
      ["Flag", "Used by", "What it does"],
      [
        [
          "`--provider <name>`",
          "`transcribe`, `say`, `voices`, `sessions list`, `mcp`",
          "The provider, by its subpath name: `openai`, `deepgram`, `elevenlabs`, `cartesia`, `assemblyai`, `google`, `azure`, `aws`, `gladia`, `speechmatics`, `rime`, `local` or `mock`. Required.",
        ],
        ["`--voice <id>`", "`say`", "The voice to speak with. Leave it out to use the provider's default voice."],
        ["`--out <file>`", "`say`", "Where to write the audio. Required."],
        ["`--json`", "`doctor`, `transcribe`, `voices`, `sessions list`", "Print JSON instead of text, for scripts."],
      ],
    ),
    p(
      "Errors print to stderr, so stdout holds only the command's output. That keeps `--json` output safe to pipe into another tool.",
    ),
    h2("Credentials"),
    p(
      "The CLI reads keys from the environment, the same variables the adapters read. No flag takes a key, so keys don't end up in your shell history.",
    ),
    table(
      ["Provider", "Variables"],
      [
        ["`openai`", "`OPENAI_API_KEY`"],
        ["`deepgram`", "`DEEPGRAM_API_KEY`"],
        ["`elevenlabs`", "`ELEVENLABS_API_KEY`"],
        ["`cartesia`", "`CARTESIA_API_KEY`"],
        ["`assemblyai`", "`ASSEMBLYAI_API_KEY`"],
        ["`google`", "`GOOGLE_APPLICATION_CREDENTIALS`"],
        ["`azure`", "`AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`"],
        ["`aws`", "AWS credentials, `AWS_REGION`"],
        ["`gladia`", "`GLADIA_API_KEY`"],
        ["`speechmatics`", "`SPEECHMATICS_API_KEY`"],
        ["`rime`", "`RIME_API_KEY`"],
        ["`local`, `mock`", "None"],
      ],
    ),
    p(
      "`google`, `azure` and `aws` also need the vendor SDKs installed next to `voiceai-sdk`. See [Install](/docs/getting-started/installation).",
    ),
    h2("Exit codes"),
    table(
      ["Code", "Meaning"],
      [
        ["`0`", "The command succeeded."],
        [
          "`1`",
          "The command ran and failed: a provider or network error, a missing or rejected key, or a transcription with `ok: false`.",
        ],
        ["`2`", "Usage error: an unknown command, an unknown flag, or a missing required flag."],
      ],
    ),
    p("Use the exit code to stop a script or a CI job early:"),
    sh(`
      npx voiceai-sdk doctor || exit 1
      npx voiceai-sdk transcribe fixtures/hello.wav --provider deepgram --json > out.json
    `),
    h2("MCP server"),
    p(
      "`npx voiceai-sdk mcp` runs an MCP server over stdio. It exposes the same tools as `voiceTools`: `speak`, `listen`, `transcribe` and `end_call`. Your MCP client starts the command and talks to it over stdin and stdout, so you don't run it by hand.",
    ),
    sh(`
      npx voiceai-sdk mcp --provider deepgram
    `),
    p(
      "The server reads keys from its own environment, so set them in your MCP client's server config. See [MCP](/docs/integrations/mcp) for client setup and [Agent tools](/docs/reference/agent-tools) for each tool's inputs and outputs.",
    ),
  ],
};

const nativePage: DocPage = {
  slug: "reference/native",
  title: "Native API",
  description:
    "Reach the provider's own client or socket, and provider-specific helpers, when the session API doesn't cover what you need.",
  blocks: [
    p(
      "The session API is the same for every provider. Sometimes you need something only one provider has. `session.native` and `session.ext` let you reach it without giving up the session.",
    ),
    h2("What they are"),
    table(
      ["Member", "Holds"],
      [
        ["`session.native`", "The provider's own client or socket: what the adapter uses to talk to the provider."],
        [
          "`session.ext.<provider>`",
          "Helpers specific to one provider, such as `session.ext.deepgram`. Present only when that provider is part of the session.",
        ],
      ],
    ),
    p(
      "What `session.native` holds depends on the adapter. `google()`, `azure()` and `aws()` wrap the vendor's SDK, so it is that SDK's client. The other adapters call the provider's HTTP or WebSocket API directly, so it is the socket or HTTP client the adapter uses.",
    ),
    h2("When to use them"),
    ul(
      "**A provider feature the session API doesn't cover**, such as a provider-specific setting or control message.",
      "**A workaround while you wait for the SDK.** If you reach for `native` for something common, it may belong in the session API. Open an issue so it can be added.",
    ),
    p(
      "Don't use them for anything the session API already does. A transcript you read from the native socket skips the SDK's result handling, so you lose `ok: false` results and `VoiceError` codes.",
    ),
    h2("`session.native`"),
    p(
      "For Deepgram, `session.native` is the WebSocket the adapter streams audio over. This example sends Deepgram's keepalive message while the caller is on hold, so the connection stays open while no audio flows.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram());

      const socket = session.native;
      const keepalive = setInterval(() => socket.send(JSON.stringify({ type: "KeepAlive" })), 5000);

      try {
        await new Promise((resolve) => setTimeout(resolve, 30_000)); // caller on hold, no audio sent
      } finally {
        clearInterval(keepalive);
      }
    `),
    p(
      "The message format is Deepgram's, not the SDK's. Check the provider's own API reference for what it accepts.",
    ),
    p("Don't close or replace `session.native`. The session owns it and closes it in `session.close()`."),
    h2("`session.ext`"),
    p(
      "`session.ext` holds one entry per provider that offers helpers. In a pipeline of Deepgram and ElevenLabs, the speech-to-text side's helpers are under `session.ext.deepgram` and the text-to-speech side's under `session.ext.elevenlabs`.",
    ),
    p("Helpers differ per provider. Check that the entry exists before you use it, because it is missing on other providers:"),
    ts(`
      const helpers = session.ext.deepgram;

      if (helpers) {
        // Deepgram-only code goes here.
      }
    `),
    h2("Keep native code in one place"),
    p(
      "Put provider-specific code in one module and check `session.provider` before you use it. When you switch providers, that module is the only thing to change. The rest of your app keeps running on the session API.",
    ),
    code(
      "ts",
      `
      import type { Session } from "voiceai-sdk";

      // Everything that depends on ElevenLabs lives in this file.
      export async function tuneElevenLabs(session: Session) {
        if (session.provider !== "elevenlabs") return;

        const client = session.native;
        // Call ElevenLabs' own API through client here,
        // following ElevenLabs' API reference.
      }
    `,
      "elevenlabs-extras.ts",
    ),
    code(
      "ts",
      `
      import { createSession } from "voiceai-sdk";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";
      import { tuneElevenLabs } from "./elevenlabs-extras.js";

      await using session = await createSession(elevenlabs());
      await tuneElevenLabs(session);

      await session.speak("Your appointment is confirmed.");
    `,
      "app.ts",
    ),
    p("If you later move to another provider, `tuneElevenLabs` returns early and the rest of `app.ts` still runs."),
    h2("Portability"),
    warn(
      "Not portable",
      "Code that uses `session.native` or `session.ext` works with one provider only. The conformance suite checks every adapter against the session API, not against native objects, so native calls can break when the provider changes its API.",
    ),
    p(
      "Before you rely on a native call, check whether a session option or a capability flag already covers it. See [Capabilities](/docs/reference/capabilities).",
    ),
  ],
};

const agentToolsPage: DocPage = {
  slug: "reference/agent-tools",
  title: "Agent tools",
  description:
    "Give a model speak, listen, transcribe and end_call tools that act on a voice session, in the format your agent framework expects.",
  blocks: [
    p(
      "`voiceTools(session)` turns a session into tools a model can call. The model decides when to listen, what to say and when to hang up. The tools do the audio work on the session you pass in.",
    ),
    h2("Import"),
    p(
      "Each framework has its own subpath. Every subpath exports `voiceTools`, which returns the same four tools in that framework's tool format.",
    ),
    table(
      ["Subpath", "Framework", "Returns"],
      [
        ["`voiceai-sdk/ai`", "[AI SDK](/docs/integrations/ai-sdk)", "A tool set for `generateText` or `streamText`"],
        ["`voiceai-sdk/mastra`", "[Mastra](/docs/integrations/mastra)", "A tool map for a Mastra `Agent`"],
        ["`voiceai-sdk/openai-agents`", "[OpenAI Agents](/docs/integrations/openai-agents)", "A tool array for an OpenAI Agents `Agent`"],
        ["`voiceai-sdk/mcp`", "[MCP](/docs/integrations/mcp)", "Tools to register on an MCP server"],
      ],
    ),
    h2("The tools"),
    table(
      ["Tool", "Input", "Output", "What it does"],
      [
        ["`speak`", "`text`", "`ok`, `durationMs`", "Speaks the text into the connected transport, like `session.say`."],
        ["`listen`", "None", "`text`, and `speaker` when available", "Waits for the caller's next final transcript."],
        [
          "`transcribe`",
          "`audio`, base64-encoded",
          "`ok`, `text`, `language`, `durationMs`, and `reason` when `ok` is false",
          "Transcribes a recording with `session.transcribe`.",
        ],
        ["`end_call`", "None", "`ok`", "Closes the session. `converse` resolves and the `close` event fires."],
      ],
    ),
    h2("Use them with a framework"),
    p(
      "`speak` and `listen` act on the session's transport, so connect one first. This server opens a session for each WebSocket connection and hands it to `runAgent`:",
    ),
    code(
      "ts",
      `
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";
      import { webSocketAudio } from "voiceai-sdk/ws";
      import { runAgent } from "./agent.js";

      Bun.serve({
        port: 3000,
        fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 })),
        websocket: {
          async open(ws) {
            await using session = await createSession({ stt: deepgram(), tts: elevenlabs() });
            session.connect(webSocketAudio(ws));
            await runAgent(session);
          },
        },
      });
    `,
      "server.ts",
    ),
    p("`agent.ts` is the only file that changes between frameworks:"),
    tabs(
      {
        label: "AI SDK",
        lang: "ts",
        code: `
          import { openai } from "@ai-sdk/openai";
          import { generateText, stepCountIs } from "ai";
          import type { Session } from "voiceai-sdk";
          import { voiceTools } from "voiceai-sdk/ai";

          export async function runAgent(session: Session) {
            await generateText({
              model: openai("gpt-4.1"),
              system: "You answer the phone for a bike shop. Use listen to hear the caller and speak to reply. Call end_call when they are done.",
              prompt: "A caller is on the line.",
              tools: voiceTools(session),
              stopWhen: stepCountIs(50),
            });
          }
        `,
      },
      {
        label: "Mastra",
        lang: "ts",
        code: `
          import { openai } from "@ai-sdk/openai";
          import { Agent } from "@mastra/core/agent";
          import type { Session } from "voiceai-sdk";
          import { voiceTools } from "voiceai-sdk/mastra";

          export async function runAgent(session: Session) {
            const agent = new Agent({
              name: "receptionist",
              instructions: "You answer the phone for a bike shop. Use listen to hear the caller and speak to reply. Call end_call when they are done.",
              model: openai("gpt-4.1"),
              tools: voiceTools(session),
            });

            await agent.generate("A caller is on the line.", { maxSteps: 50 });
          }
        `,
      },
      {
        label: "OpenAI Agents",
        lang: "ts",
        code: `
          import { Agent, run } from "@openai/agents";
          import type { Session } from "voiceai-sdk";
          import { voiceTools } from "voiceai-sdk/openai-agents";

          export async function runAgent(session: Session) {
            const agent = new Agent({
              name: "Receptionist",
              instructions: "You answer the phone for a bike shop. Use listen to hear the caller and speak to reply. Call end_call when they are done.",
              model: "gpt-4.1",
              tools: voiceTools(session),
            });

            await run(agent, "A caller is on the line.", { maxTurns: 50 });
          }
        `,
      },
    ),
    p(
      "The instructions tell the model what each tool is for. The step or turn limit caps how many tool calls one run can make, so set it high enough for a whole call.",
    ),
    tip(
      "Tools or converse",
      "If your app only needs to answer each sentence, `session.converse` with a handler is simpler. Use tools when the model should decide when to listen, speak and end the call. See [Give your agent a voice](/docs/guides/give-your-agent-a-voice).",
    ),
    h2("How the tools use the session"),
    ul(
      "**They call the session.** A tool call does what the matching method does, so the session's options, capabilities and `usage()` apply as usual.",
      "**`speak` and `listen` need a transport.** They use the audio attached with `session.connect`. Connect it before the model runs.",
      "**`transcribe` is for recordings.** It takes base64 audio your app passes in, such as a voicemail, and doesn't use the transport.",
      "**`end_call` closes the session.** Any tool call after it fails with `closed`.",
    ),
    h2("Results and errors"),
    p(
      "`transcribe` passes `ok: false` and the `reason` back to the model instead of throwing, so the model can ask the caller to try again. A `VoiceError`, such as `rate_limited` or `closed`, fails the tool call. Each framework then reports the failure to the model or ends the run, in its own way.",
    ),
    p("See [Errors](/docs/reference/errors) for every code and whether retrying helps."),
  ],
};

const errorsPage: DocPage = {
  slug: "reference/errors",
  title: "Errors",
  description: "What VoiceError carries, what each error code means, and which outcomes come back as results instead of exceptions.",
  blocks: [
    p(
      "The SDK throws only when the provider or the session fails. A recognition that finds no speech is not a failure: it resolves with `ok: false` and a reason. That keeps expected outcomes out of your `catch` blocks.",
    ),
    h2("`VoiceError`"),
    p("Errors from the provider or the session are `VoiceError` instances. `VoiceError` extends `Error`. These are the fields to read:"),
    table(
      ["Field", "What it holds"],
      [
        ["`code`", "One of the codes below. Branch on this, not on `message`."],
        ["`provider`", "The provider that failed, such as `\"deepgram\"`. In a pipeline, it tells you which side failed."],
        ["`cause`", "The underlying error from the provider, its SDK or the network, when there is one."],
        ["`message`", "A description for people. It can change between versions, so don't match on it."],
      ],
    ),
    h2("Error codes"),
    table(
      ["Code", "When it happens", "Retry?"],
      [
        [
          "`unsupported`",
          "You asked for something the provider can't do: an option at `createSession`, or a method such as `pause()`.",
          "No. Remove the option or switch providers.",
        ],
        ["`auth`", "The provider rejected the credentials, or the adapter found none.", "No. Fix the key."],
        ["`rate_limited`", "The provider refused the request because of a rate or concurrency limit.", "Yes, after a backoff."],
        ["`timeout`", "The provider did not respond in time, for example while connecting.", "Yes."],
        ["`network`", "The connection to the provider failed or dropped.", "Yes. Open a new session if the old one closed."],
        [
          "`provider_error`",
          "The provider returned an error the SDK has no specific code for. Details are in `cause`.",
          "Sometimes. Check `cause` first.",
        ],
        ["`closed`", "You called a method on a session that is already closed.", "No. Open a new session."],
        ["`invalid_audio`", "The audio is empty or can't be decoded.", "No. Fix the audio."],
      ],
    ),
    h2("Results, not exceptions"),
    p(
      "`session.transcribe` resolves with `ok: false` when the problem is the audio, not the session. Check `ok` before you read `text`.",
    ),
    table(
      ["`reason`", "Meaning", "What to do"],
      [
        ["`no_speech`", "The audio had no speech in it, such as silence or background noise.", "Treat it as an empty turn, or ask the caller to repeat."],
        ["`timeout`", "The recognition did not finish in time. The session is still open.", "Try again, or send shorter audio."],
        [
          "`unsupported_audio`",
          "The audio decodes, but the provider does not accept its format.",
          "Convert it, for example to the session's `encoding` and `sampleRate`.",
        ],
      ],
    ),
    p(
      "A `timeout` reason and a thrown `timeout` are different. The reason means this one recognition ran out of time. The thrown error means the provider stopped responding, and the session may not be usable.",
    ),
    h2("Handle errors"),
    p("Use `instanceof` to tell a `VoiceError` from a bug in your own code, then branch on `code`:"),
    ts(`
      import { createSession, VoiceError } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      try {
        await using session = await createSession(deepgram());
        const result = await session.transcribe(await Bun.file("voicemail.wav").bytes());
        console.log(result.ok ? result.text : \`no transcript: \${result.reason}\`);
      } catch (err) {
        if (!(err instanceof VoiceError)) throw err;

        switch (err.code) {
          case "auth":
            console.error(\`Check the API key for \${err.provider}.\`);
            break;
          case "unsupported":
            console.error("This provider can't run with these options:", err.message);
            break;
          default:
            console.error(err.code, err.provider, err.cause);
        }
      }
    `),
    p("`createSession` opens the connection, so `auth` and `unsupported` usually surface there, before any audio is sent."),
    h2("Retry what can succeed"),
    p(
      "Retry `rate_limited`, `timeout` and `network` with a growing delay between attempts. Retrying the other codes repeats the same failure. A `provider_error` can be worth one retry once you have checked `cause`.",
    ),
    ts(`
      import { VoiceError } from "voiceai-sdk";

      const retryable = new Set(["rate_limited", "timeout", "network"]);

      export async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
        for (let i = 1; ; i++) {
          try {
            return await fn();
          } catch (err) {
            const retry = err instanceof VoiceError && retryable.has(err.code) && i < attempts;
            if (!retry) throw err;
            await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** i));
          }
        }
      }
    `),
    p("Wrap a call with it: `await withRetry(() => session.transcribe(audio))`."),
    h2("Errors outside a call"),
    p(
      "Some failures aren't tied to a call you are awaiting, such as a connection that drops while a transport is connected. The session emits those as an `error` event. Listen for `close` too, so you know when the session has ended.",
    ),
    ts(`
      session.on("error", (err) => console.error(err.code, err.provider));
      session.on("close", () => console.log("session closed"));
    `),
  ],
};

const capabilitiesPage: DocPage = {
  slug: "reference/capabilities",
  title: "Capabilities",
  description: "What each capability flag means, how a pipeline combines them, and what happens when one is false.",
  blocks: [
    p(
      "Providers differ in what they can do. `session.capabilities` tells you which features the session you opened supports. Each flag is a boolean, and it describes this session: its provider or providers, and the options you opened it with.",
    ),
    h2("The flags"),
    table(
      ["Flag", "Meaning", "When it is false"],
      [
        [
          "`streamingStt`",
          "`listen` returns partial transcripts while the caller is still talking.",
          "`listen` returns only final transcripts, after each utterance ends.",
        ],
        [
          "`streamingTts`",
          "`speak` returns audio chunks while the rest is still being made.",
          "`speak` still works, but the audio arrives as one chunk after the whole text is synthesized.",
        ],
        [
          "`speechToSpeech`",
          "One provider connection hears and answers, as with `openai()`.",
          "Speech is recognized and synthesized in separate steps. The API is the same.",
        ],
        ["`wordTimings`", "Results include `words` with `startMs`, `endMs` and `confidence`.", "`words` is empty."],
        ["`diarization`", "Transcripts carry a `speaker` label.", "`speaker` is not set."],
        [
          "`interruptions`",
          "The session stops speaking when the caller talks over it, and fires `interrupt`.",
          "Replies play to the end. `session.interrupt()` still stops speech when you call it.",
        ],
        [
          "`voices`",
          "The provider has a voice catalog: `listVoices` works and you can pick a `voice`.",
          "`listVoices` and the `voice` option fail with `unsupported`.",
        ],
      ],
    ),
    h2("Check flags at runtime"),
    p("Read the flags after `createSession` and pick a code path. One code base then works across providers."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession({ stt: deepgram(), tts: elevenlabs() });
      const caps = session.capabilities;

      if (!caps.interruptions) {
        console.warn("Replies will play to the end, even if the caller talks.");
      }

      for await (const t of session.listen(Bun.file("meeting.pcm").stream())) {
        if (t.type !== "final") continue;
        const who = caps.diarization ? t.speaker : "speaker";
        console.log(\`\${who}: \${t.text}\`);
      }
    `),
    h2("Pipelines"),
    p("A pipeline takes each flag from the provider that does that half of the work:"),
    table(
      ["Flag", "Comes from"],
      [
        ["`streamingStt`, `wordTimings`, `diarization`", "The `stt` provider"],
        ["`streamingTts`, `voices`", "The `tts` provider"],
        ["`interruptions`", "Both. It is true only when `streamingStt` and `streamingTts` are both true."],
        ["`speechToSpeech`", "Always false in a pipeline"],
      ],
    ),
    p(
      "Barge-in needs both directions to stream. The session has to hear the caller while it is still speaking, and stop audio that is already on its way. If either half can't stream, `interruptions` is false.",
    ),
    p(
      "So `{ stt: deepgram(), tts: elevenlabs() }` takes `diarization` from Deepgram and `voices` from ElevenLabs, whatever the other provider supports.",
    ),
    h2("`unsupported` errors"),
    p(
      "The SDK never quietly ignores what you ask for. When a session can't do something, you get a `VoiceError` with code `unsupported` at the point where you asked:",
    ),
    ul(
      "**At `createSession`**, for an option the provider can't honour, such as a `sampleRate`, `encoding` or `voice` it doesn't offer.",
      "**At the call**, for `listVoices` on a provider without voices, and for `session.pause()` and `session.resume()` where the provider can't pause.",
    ),
    p(
      "`pause()` and `resume()` have no flag. If your app runs on more than one provider, call them in a `try` block.",
    ),
    ts(`
      import { createSession, VoiceError } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      try {
        // Throws if this provider can't use opus at 48 kHz.
        await using session = await createSession(deepgram(), { encoding: "opus", sampleRate: 48000 });
      } catch (err) {
        if (!(err instanceof VoiceError && err.code === "unsupported")) throw err;
        console.error(err.provider, err.message);
      }
    `),
    h2("Per-provider values"),
    p(
      "This page explains what the flags mean, not which providers set them. For that, see [Compare providers](/docs/providers). Some values also depend on the language: a provider may label speakers in one language and not in another, so check the flags on the session rather than assuming them.",
    ),
  ],
};

const benchmarksPage: DocPage = {
  slug: "reference/benchmarks",
  title: "Benchmarks",
  description: "What will be measured for each provider and how. Results will be published with the 1.0 release.",
  blocks: [
    note(
      "Preview",
      "There are no results yet. This page describes what will be measured and how. Numbers will be published with the 1.0 release.",
    ),
    p(
      "Speed and accuracy depend on the provider, the model, the language, the audio and where your server runs. Benchmarks give you a common baseline: every provider measured the same way, under the same conditions. They don't predict what your app will see.",
    ),
    h2("What will be measured"),
    table(
      ["Metric", "What it measures"],
      [
        ["Time to first partial transcript", "From the first audio byte sent to the first `partial` transcript from `listen`."],
        ["Time to final transcript", "From the end of an utterance to its `final` transcript."],
        ["Time to first audio byte", "From calling `speak` to the first chunk of audio."],
        [
          "Word error rate (WER)",
          "Words substituted, deleted or inserted, divided by the number of words in the reference transcript, on a public test set.",
        ],
        ["Real-time factor", "Processing time divided by the length of the audio. Below 1 is faster than real time."],
      ],
    ),
    p(
      "Each metric is measured only for what a provider does. A provider that only transcribes has no time to first audio byte, and that cell will say so.",
    ),
    h2("Methodology"),
    ul(
      "**Same audio.** Every provider gets the same recordings, in an encoding and sample rate it accepts.",
      "**Same region.** Every run starts from the same cloud region.",
      "**Warm connections.** Sessions are open before the clock starts, so connection setup isn't counted.",
      "**Real-time pacing.** Streaming audio is sent at the speed it would be spoken, not as fast as the network allows.",
      "**Repeated runs.** Each measurement runs N times. Results report the median and the 95th percentile (p95), along with N.",
      "**Through the SDK.** Every run uses the session API, so the numbers include the SDK's own overhead.",
    ),
    p("The public test set used for WER will be named with the results."),
    h2("Results"),
    table(
      ["Provider", "First partial", "First audio", "WER"],
      [
        ["[OpenAI Realtime](/docs/providers/openai)", "Pending", "Pending", "Pending"],
        ["[Deepgram](/docs/providers/deepgram)", "Pending", "Pending", "Pending"],
        ["[ElevenLabs](/docs/providers/elevenlabs)", "Pending", "Pending", "Pending"],
        ["[Cartesia](/docs/providers/cartesia)", "Pending", "Pending", "Pending"],
        ["[AssemblyAI](/docs/providers/assemblyai)", "Pending", "Pending", "Pending"],
        ["[Google Cloud](/docs/providers/google)", "Pending", "Pending", "Pending"],
        ["[Azure Speech](/docs/providers/azure)", "Pending", "Pending", "Pending"],
        ["[AWS](/docs/providers/aws)", "Pending", "Pending", "Pending"],
        ["[Gladia](/docs/providers/gladia)", "Pending", "Pending", "Pending"],
        ["[Speechmatics](/docs/providers/speechmatics)", "Pending", "Pending", "Pending"],
        ["[Rime](/docs/providers/rime)", "Pending", "Pending", "Pending"],
        ["[Local (Whisper)](/docs/providers/local)", "Pending", "Pending", "Pending"],
      ],
    ),
    p("Results will be published here with the 1.0 release. Until then, measure with your own audio."),
    h2("Measure in your own app"),
    p(
      "Your network, region and audio decide what you will see. Time the same events in your app with `performance.now()`. This example streams 16 kHz `pcm16` audio at real-time pace, then times the first partial transcript and the first audio chunk:",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession(
        { stt: deepgram(), tts: elevenlabs() },
        { sampleRate: 16000, encoding: "pcm16" },
      );

      // 20 ms of 16 kHz mono pcm16 is 640 bytes.
      async function* realTime(bytes: Uint8Array) {
        for (let i = 0; i < bytes.length; i += 640) {
          yield bytes.subarray(i, i + 640);
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      }

      let start = performance.now();
      for await (const t of session.listen(realTime(await Bun.file("sample.pcm").bytes()))) {
        if (t.type === "partial") {
          console.log("first partial:", Math.round(performance.now() - start), "ms");
          break;
        }
      }

      start = performance.now();
      for await (const chunk of session.speak("Thanks for calling. How can I help?")) {
        console.log("first audio:", Math.round(performance.now() - start), "ms", chunk.data.byteLength, "bytes");
        break;
      }
    `),
    p(
      "Run it many times and compare the median and p95, not a single run. For what affects these numbers, see [Latency and audio formats](/docs/guides/latency-and-audio).",
    ),
  ],
};

const securityPage: DocPage = {
  slug: "reference/security",
  title: "Security",
  description: "Where your keys, audio and transcripts go when you use VoiceAI SDK, and how to report a vulnerability.",
  blocks: [
    p(
      "VoiceAI SDK is a library that runs in your process. It calls each provider directly with your credentials, and it does not store audio or transcripts. This page explains where data goes and what is up to you.",
    ),
    h2("Keys stay on the server"),
    p(
      "Adapters read credentials from environment variables, such as `DEEPGRAM_API_KEY`, or from the options you pass to the factory. Open sessions on your server only. A browser bundle that imports a provider adapter ships the key to every visitor.",
    ),
    sh(`
      # .env on the server. Keep it out of version control and out of client bundles.
      DEEPGRAM_API_KEY=dg_...
      ELEVENLABS_API_KEY=sk_...
    `),
    p(
      "To use a microphone in the browser, stream the audio to your server over a WebSocket and attach it with `webSocketAudio(ws)` from `voiceai-sdk/ws`. The browser sends audio. It never sees a key.",
    ),
    warn(
      undefined,
      "Don't put provider keys in any variable your bundler exposes to the client, such as those prefixed `NEXT_PUBLIC_` or `VITE_`.",
    ),
    h2("Check callers before you open a session"),
    p(
      "Every session uses your provider account. Check who is connecting before you open one, and set `idleTimeoutMs` so sessions that stop receiving audio close.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { webSocketAudio } from "voiceai-sdk/ws";
      import { isSignedIn } from "./auth.js"; // your own check, such as a session cookie

      Bun.serve({
        port: 3000,
        async fetch(req, server) {
          if (!(await isSignedIn(req))) return new Response("unauthorized", { status: 401 });
          return server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 });
        },
        websocket: {
          async open(ws) {
            await using session = await createSession(deepgram(), { idleTimeoutMs: 30_000 });
            session.connect(webSocketAudio(ws));
            await session.converse(async (text) => \`You said: \${text}\`);
          },
        },
      });
    `),
    h2("No relay in between"),
    p(
      "There is no VoiceAI-hosted server. Audio goes from your server straight to the provider's API, or through the vendor's SDK for Google Cloud, Azure and AWS. Nothing passes through a VoiceAI service on the way.",
    ),
    table(
      ["Provider", "Where audio goes"],
      [
        ["Cloud providers", "Your server, then the provider you chose"],
        ["`local()`", "Nowhere else. whisper.cpp and Piper run on your machine"],
        ["`mock()`", "Nowhere. It runs in your process with no network"],
      ],
    ),
    p(
      "So the parties that handle your audio are your own servers, the transport you connect, such as Twilio or LiveKit, and the speech provider.",
    ),
    h2("What is stored"),
    p(
      "The SDK does not store audio or transcripts. It does not write them to disk, and it sends them nowhere except the provider and the transport you connected.",
    ),
    p(
      "Retention is decided by the provider. Whether a provider keeps audio or transcripts, and for how long, is set by that provider's terms and your account settings with it. Check both before you send real calls.",
    ),
    h2("Logging"),
    p(
      "The SDK does not log audio or transcript text. A `VoiceError` carries a `code`, the `provider` name, a `message` and the underlying `cause`. Log `code` and `provider` freely. `cause` comes from the provider and can include request details, so review it before you send it to a log service.",
    ),
    ts(`
      session.on("error", (err) => {
        console.error(JSON.stringify({ session: session.id, code: err.code, provider: err.provider }));
      });
    `),
    p(
      "Transcripts you log yourself, from `listen`, `converse` or the `transcript` event, are your users' words. Treat those logs as user data.",
    ),
    h2("Session keys and metadata"),
    p(
      "A session `key` and `metadata` are identifiers, not secrets. Session keys show up in `listSessions` and in `npx voiceai-sdk sessions list`. Put labels in `metadata`, such as a tenant or a call id. Never put API keys, tokens or passwords in either.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      const callId = crypto.randomUUID();

      await using session = await createSession(deepgram(), {
        key: \`call:\${callId}\`,
        metadata: { tenant: "acme", callId },
        // Never: metadata: { apiKey: process.env.DEEPGRAM_API_KEY }
      });
    `),
    p(
      "A key built from a phone number, such as `caller:+15551234567`, is personal data. Anyone who can list your sessions can read it.",
    ),
    h2("Report a vulnerability"),
    p(
      "Report security issues privately, as described in the security policy on GitHub. Don't open a public issue for a vulnerability. Include the SDK version, the provider, and the steps to reproduce it.",
    ),
  ],
};

const faqPage: DocPage = {
  slug: "reference/faq",
  title: "FAQ",
  description: "Short answers to common questions about VoiceAI SDK, its providers, audio, and running it in production.",
  blocks: [
    h2("General"),
    h3("Is the API stable?"),
    p(
      "Not yet. VoiceAI SDK is a developer preview, and these docs describe the planned 1.0 API. Expect changes before 1.0. [Upgrade from 0.2](/docs/upgrade-from-0-2) lists what changed since 0.2.",
    ),
    h3("Does my audio go through a VoiceAI server?"),
    p(
      "No. The SDK runs in your process and calls the provider directly with your keys. There is no VoiceAI-hosted relay. See [Security](/docs/reference/security).",
    ),
    h3("Can I use it in the browser?"),
    p(
      "Not directly. Provider adapters need your API keys, and those must stay on the server. Stream audio from the browser to your server over a WebSocket and attach it with `webSocketAudio(ws)`.",
    ),
    h2("Providers"),
    h3("Can I use one provider for speech-to-text and another for text-to-speech?"),
    p(
      "Yes. Pass a pipeline, such as `createSession({ stt: deepgram(), tts: elevenlabs() })`. The session API is the same. See [Choose a provider](/docs/getting-started/choose-a-provider).",
    ),
    h3("What happens if a provider can't do what I ask?"),
    p(
      "`createSession` throws a `VoiceError` with code `unsupported`. The SDK never ignores an option silently. See [Capabilities](/docs/reference/capabilities) and [Compare providers](/docs/providers).",
    ),
    h3("Can I try it without an account?"),
    p(
      "Yes. `mock()` runs in memory with no network, and `local()` runs whisper.cpp and Piper on your machine. The [Quickstart](/docs/getting-started/quickstart) uses both.",
    ),
    h2("Audio"),
    h3("Which audio formats can I use?"),
    p(
      "Set `sampleRate` to 8000, 16000, 24000 or 48000, and `encoding` to `pcm16`, `mulaw` or `opus`. Which combinations a provider accepts depends on the provider. One it can't use fails at `createSession`. See [Latency and audio formats](/docs/guides/latency-and-audio).",
    ),
    h3("What happens when nobody speaks?"),
    p(
      "`transcribe` resolves with `ok: false` and `reason: \"no_speech\"`. It doesn't throw. `converse` calls your handler only for final transcripts, so silence doesn't reach it.",
    ),
    ts(`
      const result = await session.transcribe(audio);

      if (!result.ok && result.reason === "no_speech") {
        await session.say\`Sorry, I didn't catch that.\`;
      }
    `),
    h2("Production"),
    h3("How do I keep a session when a caller reconnects?"),
    p(
      "Give the session a `key`, such as `caller:+15551234567`. When the caller reconnects, `createSession` with the same key returns the live session instead of opening a new one. See [One session per caller](/docs/guides/per-caller-sessions).",
    ),
    h3("How do I make sure sessions are closed?"),
    p(
      "Open them with `await using`, which closes the session when the scope ends, even on an error. `session.close()` is safe to call more than once, and `idleTimeoutMs` closes sessions that stop receiving audio. See [Clean up sessions](/docs/guides/cleanup).",
    ),
  ],
};

export const referencePages: DocPage[] = [
  sessionPage,
  cliPage,
  nativePage,
  agentToolsPage,
  errorsPage,
  capabilitiesPage,
  benchmarksPage,
  securityPage,
  faqPage,
];
