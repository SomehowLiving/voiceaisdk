import { type DocPage, h2, note, p, sh, table, ts, ul, warn } from "../blocks";

const section = "Reference";

const session: DocPage = {
  slug: "reference/session",
  title: "Session API",
  description: "Every option, method and event of a session.",
  section,
  blocks: [
    h2("createSession"),
    p("`createSession(input, options?)` resolves with a `Session`. `input` is one provider for everything, or `{ vad?, stt?, tts? }`, where each value is a provider or a list to fall back through, or [`auto()`](/docs/concepts/auto)."),
    table(
      ["Option", "Type", "Default"],
      [
        ["`key`", "`string`", "None. Returns the open session with this key, if there is one"],
        ["`language`", "`string`, or a list such as `[\"hi\", \"en\"]`", "Up to the provider. With a list, it [follows the caller](/docs/guides/languages)"],
        ["`voice`", "`string`", "The provider's default"],
        ["`sampleRate`", "`8000 | 16000 | 24000 | 48000`", "`16000`"],
        ["`encoding`", "`\"pcm16\" | \"mulaw\"`", "`\"pcm16\"`"],
        ["`vad`", "`{ silenceMs?, minSpeechMs?, threshold?, unfinishedMs? }` or `false`", "`700`, `200`, `0.5`, `1500`"],
        ["`interruptions`", "`true`, `false` or `\"immediate\"`", "`true`"],
        ["`mainSpeaker`", "`{ model, isolator?, strictness?, sample?, threshold?, acceptAfterMs? }`", "Off. [Listens to one person](/docs/guides/main-speaker) only"],
        ["`endOfTurn`", "A model, such as `device.smartTurn()`", "Off. [Hears whether the caller has finished](/docs/guides/main-speaker)"],
        ["`timeoutMs`, `idleTimeoutMs`", "`number`", "No limit"],
        ["`metadata`", "`Record<string, string>`", "`{}`"],
      ],
    ),
    p("Unknown options, and options a provider can't honour, throw `unsupported`."),
    h2("Methods"),
    table(
      ["Method", "Returns"],
      [
        ["`transcribe(audio, { language?, timeoutMs?, signal? })`", "`{ ok, text, words, language, durationMs, provider?, reason? }`"],
        ["`listen(stream)`", "An async iterable of `{ type, text, startMs, endMs, speaker?, words?, language? }`"],
        ["`speak(text, { voice?, speed?, format?, signal? })`", "A `Speech`: await it, or iterate `{ data, ms }`"],
        ["``say`...` ``", "The spoken result, once heard"],
        ["`connect(transport)`", "Nothing. Throws if one is already connected"],
        ["`converse(handler)`", "A promise that resolves when the call ends"],
        ["`interrupt()`", "Nothing. Stops the current reply"],
        ["`usage()`", "`{ audioInMs, audioOutMs, characters }`"],
        ["`on(event, fn)`, `off(event, fn)`", "`on` returns a function that removes the listener"],
        ["`close()`", "A promise that resolves when everything is released"],
      ],
    ),
    p("`pause()` and `resume()` exist but always throw `unsupported`. No provider supports them yet."),
    h2("The handler"),
    ts(`
      import type { TurnHandler } from "voiceai-sdk";

      export const handler: TurnHandler = async (text, { history, signal, session }) => {
        if (signal.aborted) return null; // say nothing
        return \`Turn \${history.length / 2 + 1} on \${session.id}: \${text}\`;
      };
    `),
    p("Return a string, an async iterable of strings, or nothing to stay silent."),
    h2("Properties"),
    p("`id`, `key`, `provider`, `state`, `closed`, `startedAt`, `metadata`, `history`, `language`, `languages`, `placement`, `capabilities`, and `ext`, which holds helpers specific to a provider."),
    h2("Events"),
    table(
      ["Event", "Payload", "When"],
      [
        ["`transcript`", "`{ type, text, startMs, endMs, language? }`", "The caller said something, or is saying it"],
        ["`speech.start`", "`{ id, text }`", "A reply starts to play"],
        ["`speech.end`", "`{ id, interrupted, heard, text, durationMs }`", "It finished or was cut off"],
        ["`interrupt`", "`{ heard, text }`", "The caller talked over it"],
        ["`ignored`", "`{ text, reason }`", "Heard and not answered: an `acknowledgement` or an `echo` during a reply, or another `speaker`"],
        ["`language`", "`{ language, from }`", "The conversation went over to another of the session's languages"],
        ["`placement`", "`{ stage, provider, placement, reason, from?, error? }`", "A stage chose or changed provider"],
        ["`metrics`", "`{ turn, transcribeMs, replyMs, totalMs, stt, tts }`", "A turn is complete"],
        ["`error`", "`VoiceError`", "Something failed, and the session went on"],
        ["`close`", "`{ reason }`", "The session closed: `closed`, `idle` or `timeout`"],
      ],
    ),
    h2("Other functions"),
    table(
      ["Function", "What it does"],
      [
        ["`getSession(provider, id)`", "An open session in this process, or throws `closed`"],
        ["`listSessions(provider)`", "`{ id, key, startedAt, state }[]`"],
        ["`listVoices(provider)`", "`{ id, name, language, gender? }[]`"],
        ["`memoryTransport(options?)`", "`{ transport, caller }`, for tests"],
      ],
    ),
  ],
};

const agentPage: DocPage = {
  slug: "reference/agent",
  title: "Agent",
  description: "Every option of agent(), the language models it works with, and tools.",
  section,
  blocks: [
    p("`agent()` makes a handler for `session.converse`. It keeps the conversation, tells the model how to talk instead of write, and speaks up when the model fails."),
    ts(`
      import { agent, auto, createSession, type Transport } from "voiceai-sdk";

      export async function run(transport: Transport) {
        await using session = await createSession(auto(), { language: "en" });
        session.connect(transport);
        await session.converse(
          agent({
            model: "groq/openai/gpt-oss-20b",
            instructions: "You take orders for a pizza place called Roma.",
            greeting: "Hi, this is Roma. What can I get you?",
            tools: {
              price: {
                description: "The price of a pizza, in rupees",
                parameters: { type: "object", properties: { size: { enum: ["small", "large"] } }, required: ["size"] },
                run: ({ size }) => ({ rupees: size === "large" ? 450 : 250 }),
              },
            },
          }),
        );
      }
    `),
    h2("Options"),
    table(
      ["Option", "What it does", "Default"],
      [
        ["`model`", "The language model: a name, a `chatModel()` or your own function", "Required"],
        ["`instructions`", "Who the agent is and what it should do", "None"],
        ["`greeting`", "Said when the conversation starts. The caller can talk over it", "None"],
        ["`tools`", "What the agent can do besides talking", "None"],
        ["`timeoutMs`", "How long the model may go without writing anything, tools included", "`15000`"],
        ["`apology`", 'Said when the model fails. `""` says nothing', "A sentence in English or Hindi, nothing in other languages"],
      ],
    ),
    p("Your instructions are followed by a few of ours: keep it short, no lists or markdown, and speak the session's language, or the one the caller is using if there are several."),
    h2("Models"),
    p("A name starts with the service, whose key is read from the environment:"),
    table(
      ["Name", "Key"],
      [
        ["`groq/<model>`", "`GROQ_API_KEY`"],
        ["`openai/<model>`", "`OPENAI_API_KEY`"],
        ["`openrouter/<model>`", "`OPENROUTER_API_KEY`"],
      ],
    ),
    note(undefined, "We have only run this against Groq. The other two use the same API, but are untested."),
    p("For any other service with an OpenAI-style chat API, such as Ollama on your own machine, use `chatModel`:"),
    ts(`
      import { agent, chatModel } from "voiceai-sdk";

      const local = agent({ model: chatModel("llama3.2", { baseUrl: "http://localhost:11434/v1" }) });
    `),
    h2("Your own model or framework"),
    p("Pass a function. It gets `{ instructions, messages, signal, session }` and returns text, or a stream of it. This one uses the AI SDK:"),
    ts(`
      import { streamText } from "ai";
      import { agent } from "voiceai-sdk";

      const mine = agent({
        instructions: "You help callers of a bike shop.",
        model: ({ instructions, messages, signal }) =>
          streamText({ model: process.env.MODEL!, system: instructions, messages, abortSignal: signal }).textStream,
      });
    `),
    p("Give such a model its tools directly. `agent({ tools })` is refused with a function, because nothing would call them."),
    h2("Tools"),
    ul(
      "`run` gets the arguments the model wrote. They are not checked against `parameters`, so check what matters.",
      "What it returns goes back to the model as JSON. If it throws, the model gets the message and can tell the caller.",
      "`signal` aborts when the caller interrupts. A tool that has already changed something is not undone.",
      "After five rounds of tools in one turn, the model has to answer.",
    ),
    h2("When the model fails"),
    p("The caller hears the apology, the session emits `error`, and the conversation goes on with the next turn."),
  ],
};

const commands: DocPage = {
  slug: "reference/commands",
  title: "Commands",
  description: "Check your setup and talk to the SDK in your browser, without writing code.",
  section,
  blocks: [
    p("Both commands come with the package. They read `.env.local` and `.env` in the current folder, and need Node 22 or later."),
    h2("doctor"),
    sh(`
      npx voiceai-sdk doctor
    `),
    p("Lists which cloud providers have a key, which on-device models are installed, and what [`auto()`](/docs/concepts/auto) would use for English and Hindi. It exits with an error when nothing can hold a conversation."),
    p("`doctor --live` also sends each provider that has a key one second of silence and a word to say. That finds keys that are wrong, out of credit or not allowed to do something. It uses a tiny amount of your credit."),
    h2("talk"),
    sh(`
      npx voiceai-sdk talk
    `),
    p("Opens a page on http://localhost:4010 where you can talk to the SDK. Choose English, Hindi or both, who listens, who speaks, who answers and which microphone to use. If no sound arrives, the page tells you, and the terminal logs it. Under each reply it shows what you heard before you interrupted, and where the time went. `--port` changes the port."),
    table(
      ["Variable", "What it does"],
      [
        ["`GROQ_API_KEY`", "A language model answers. Without one, the page repeats what you say"],
        ["`TALK_MODEL`", "Another [model](/docs/reference/agent#models), such as `openrouter/<model>`"],
        ["`VOICE_MODELS_DIR`", "Where on-device models are kept"],
      ],
    ),
    warn("For your own computer", "The page only accepts connections from this computer, and its keys stay in the command. It is for trying things out, not for putting online."),
  ],
};

const errors: DocPage = {
  slug: "reference/errors",
  title: "Errors",
  description: "The one error type the SDK throws, its codes, and what to do about each.",
  section,
  blocks: [
    p("Failures of a provider or a session are `VoiceError`s. Audio with no speech is not a failure: `transcribe` resolves with `ok: false`."),
    ts(`
      import { createSession, VoiceError } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      try {
        await using session = await createSession(deepgram({ apiKey: "wrong" }));
        await session.speak("Hello.");
      } catch (error) {
        if (!VoiceError.is(error)) throw error;
        console.log(error.code, error.provider, error.status); // "auth" "deepgram" 401
      }
    `),
    h2("Codes"),
    table(
      ["Code", "Meaning", "What to do"],
      [
        ["`unsupported`", "An option or feature this provider doesn't have, or a missing package", "Read the message. It names the option or package."],
        ["`auth`", "The provider refused the key", "Check the key and its permissions"],
        ["`rate_limited`", "Too many requests", "Wait, or fall back"],
        ["`timeout`", "The provider took too long", "Retry, or fall back"],
        ["`network`", "It could not be reached. The message includes the cause, such as `ETIMEDOUT`", "Retry, or fall back"],
        ["`provider_error`", "It answered with an error, or a model process stopped", "Look at `status` and `cause`"],
        ["`invalid_audio`", "The audio can't be decoded", "Convert it to WAV or raw PCM"],
        ["`closed`", "The session is closed", "Open a new one"],
      ],
    ),
    h2("Fields"),
    ul(
      "**`code`** is one of the above. Branch on this, not on the message.",
      "**`provider`** is the name of the provider that failed.",
      "**`status`** is the HTTP status, when there was one.",
      "**`cause`** is the original error.",
    ),
    h2("During a conversation"),
    p("`converse` doesn't throw for a single failed turn. It emits `error` and keeps listening:"),
    ts(`
      import type { Session } from "voiceai-sdk";

      export function watch(session: Session) {
        session.on("error", (error) => {
          console.error(error.code, error.message);
          if (error.code === "auth") void session.close(); // it won't fix itself
        });
      }
    `),
    h2("Cancelling"),
    p("If you abort a call with your own `signal`, it rejects with the signal's reason, an `AbortError` by default. That is not a `VoiceError`."),
  ],
};

const capabilities: DocPage = {
  slug: "reference/capabilities",
  title: "Capabilities",
  description: "What each flag in session.capabilities means.",
  section,
  blocks: [
    p("`session.capabilities` describes the providers the session is using now. After a fallback the flags can change, so read them when you need them instead of once at the start."),
    table(
      ["Flag", "`true` when"],
      [
        ["`streamingStt`", "Partial transcripts arrive while someone speaks"],
        ["`streamingTts`", "Audio arrives while speech is being generated"],
        ["`wordTimings`", "Transcripts include `words` with start and end times"],
        ["`diarization`", "Transcripts say which speaker talked"],
        ["`voices`", "You can choose a voice"],
        ["`interruptions`", "The session speaks, so a caller can interrupt it"],
        ["`speechToSpeech`", "One model hears and answers directly. No provider does this yet"],
      ],
    ),
    h2("Use them"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using session = await createSession(mock());
      if (!session.capabilities.wordTimings) console.warn("No word timings from this provider");
    `),
    p("You don't need a flag to protect yourself from a bad option. An option that can't be honoured throws `unsupported`. Flags are for deciding what to show or offer."),
    p("[Compare providers](/docs/providers) lists the flags for each provider."),
  ],
};

const benchmarks: DocPage = {
  slug: "reference/benchmarks",
  title: "Benchmarks",
  description: "What we measured when we ran the SDK on real services and models, and how far you can trust it.",
  section,
  blocks: [
    p("We ran these on December 23, 2026, on one laptop with a slow home internet connection. They show that the SDK works and roughly what to expect. They are not a ranking of providers."),
    h2("Transcription"),
    table(
      ["Provider", "Word errors", "Where it ran"],
      [
        ["Deepgram `nova-3`", "4.6%", "Cloud"],
        ["Moonshine base, `q8`", "7.7%", "Laptop CPU"],
        ["Whisper base, `q8`", "11.7%", "Laptop CPU"],
      ],
    ),
    p("73 recordings from LibriSpeech, 1,150 words. Capitals and punctuation are ignored. **All of them are the same person reading aloud**, so expect different results with other voices, accents and phone lines. `q8` is the compressed version of each model; the full versions are larger and may do better."),
    h2("Conversation"),
    table(
      ["", "Deepgram", "Moonshine and Kokoro, offline"],
      [
        ["End of speech to start of reply", "2.6 to 3.6 s", "4.1 to 5.1 s"],
        ["Caller interrupts to reply stops", "0.5 s", "0.6 s"],
      ],
    ),
    p("One or two short conversations each, played to the SDK from recordings. The first row includes the 0.7 seconds of silence that ends a turn. No language model was involved, so yours will add to it."),
    p("We also tried the `npm run talk` page in Chrome on the same laptop, with a language model answering. Deepgram replies started after 2.5 to 3.1 seconds. Offline replies took 6 to 11, because the browser and the models share one processor."),
    p("On December 25 we tried the newer cloud providers with one generated Hindi caller each, and a fixed reply instead of a language model. Counted from the end of the 0.7 seconds of silence, replies started after 0.6 seconds with Cartesia, 0.9 with ElevenLabs, 1.0 with Groq listening and Cartesia speaking, and 2.0 with AssemblyAI. An interruption took up to 0.6 seconds. That is one turn each, so it shows that they work, not which is faster."),
    h2("Speed on the CPU"),
    table(
      ["Model", "Work per second of audio"],
      [
        ["Moonshine base, `q8`", "0.11 s"],
        ["Whisper base, `q8`", "0.28 s"],
        ["Kokoro, `q8`", "1.2 to 1.3 s"],
      ],
    ),
    p("Below 1 keeps up with live audio. Kokoro did not on this machine."),
    h2("Turn detection"),
    table(
      ["Detector", "Kept as one turn", "With noise at 10 dB below the voice"],
      [
        ["Silero", "67 of 73", "65 of 73"],
        ["Built-in", "64 of 73", "52 of 73"],
      ],
    ),
    p("Neither missed a recording entirely. These recordings were scored one at a time."),
    p("A call is one long stream, and there Silero used to drift: across 27 recordings with pauses in between, it missed 2 and noticed others up to 0.7 seconds late. The SDK now clears the model's memory after a second of silence. In the same test it then missed none, and was at most 0.15 seconds late."),
    h2("The machine"),
    p("AMD Ryzen 7 250, 8 virtual cores and 17 GB of memory under WSL2, Node 24."),
    h2("Measure your own"),
    p("The numbers that matter are yours. `session.on(\"metrics\", ...)` reports the timing of every turn. [Latency and audio formats](/docs/guides/latency-and-audio) explains each part."),
  ],
};

const security: DocPage = {
  slug: "reference/security",
  title: "Security",
  description: "Where keys belong, where audio goes, and what to protect when strangers can start a call.",
  section,
  blocks: [
    h2("Where audio goes"),
    p("Audio goes to the providers you list and nowhere else. The SDK has no service of its own, collects no usage data, and writes no audio or transcripts to disk. History lives in memory until the session closes."),
    ul(
      "**Cloud providers** receive the caller's audio, or the text of the reply. What they keep is up to their terms.",
      "**On-device models** process everything locally. They use the network only to download models.",
    ),
    h2("Keep keys on the server"),
    p("Anything in a browser bundle is public. Run the session on your server and connect the page with [a WebSocket](/docs/integrations/websocket), or give the page a token that expires, as shown for [Deepgram](/docs/providers/deepgram)."),
    h2("Protect the way in"),
    p("Each connection can spend your provider's credit. Check who it is before you open a session:"),
    ts(`
      import { WebSocketServer } from "ws";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { webSocketAudio } from "voiceai-sdk/ws";

      const allowed = (cookie = "") => cookie.includes("session="); // use your real login check

      new WebSocketServer({ port: 8080 }).on("connection", async (socket, request) => {
        if (!allowed(request.headers.cookie)) return socket.close(1008, "Sign in first");

        await using session = await createSession(deepgram(), { timeoutMs: 10 * 60_000, idleTimeoutMs: 60_000 });
        session.connect(webSocketAudio(socket));
        await session.converse((text) => \`You said: \${text}\`);
      });
    `),
    p("For phone calls, validate Twilio's signature on the webhook. Set both timeouts on anything a stranger can start."),
    h2("Treat speech as input"),
    warn(undefined, "A caller can say anything, including instructions to your model. Give the model only the tools a caller should be able to use, and check permissions in your own code."),
    h2("Report a problem"),
    p("Open an issue at [github.com/SomehowLiving/voiceaisdk](https://github.com/SomehowLiving/voiceaisdk/issues). There is no private channel for security reports yet, so leave out details that would help an attacker."),
  ],
};

const roadmap: DocPage = {
  slug: "reference/roadmap",
  title: "What is not built yet",
  description: "The gaps in the developer preview, so you can decide whether it fits before you start.",
  section,
  blocks: [
    note(undefined, "Nothing here has a date. If a feature isn't described elsewhere in these docs, it doesn't exist."),
    h2("Not built"),
    ul(
      "**Google Cloud, Azure, AWS and OpenRouter.** There are seven cloud providers, and these are not among them yet.",
      "**On-device speech in languages other than English.** Whisper understands many, but Kokoro only speaks English here.",
      "**Speech-to-speech models**, where one model hears and answers directly.",
      "**LiveKit, WebRTC and React Native.**",
      "**Agent framework packages** for the AI SDK, Mastra and OpenAI Agents. For now, pass [a function](/docs/reference/agent#your-own-model-or-framework) that returns text.",
      "**Export to tracing systems.**",
      "**Sessions shared between servers.**",
      "**An npm release.** [Install](/docs/getting-started/installation) shows how to build it.",
    ),
    h2("Built, but not proven"),
    p("These have automated tests, but have not been used for real yet:"),
    ul(
      "A live phone call through Twilio.",
      "More than a first try with a real microphone. One person has talked to it, in English through Deepgram, for under two minutes. All other tests used recorded or generated voices.",
      "[Listening to one person](/docs/guides/main-speaker) and hearing when they have finished. Both were measured with generated voices only. One person has tried the first with others in the room.",
      "[Following a caller between languages](/docs/guides/languages). Tested live in Hindi and English, with generated voices only.",
      "On-device models inside a browser.",
      "Deepgram access tokens for browsers.",
      "OpenAI transcripts and Groq speech. Both services refused our account, for lack of credits and unaccepted terms.",
      "The default ElevenLabs voice, which needs a paid plan. We tested with another one.",
      "`agent()` with OpenAI and OpenRouter models. We ran it with Groq.",
      "Cloudflare Workers and Deno.",
    ),
    h2("Need something sooner?"),
    p("[Write a provider](/docs/providers/custom) for a service, or [a transport](/docs/integrations) for a connection. Both are small, and the rest of the SDK works with them unchanged."),
  ],
};

const faq: DocPage = {
  slug: "reference/faq",
  title: "FAQ",
  description: "Short answers to common questions.",
  section,
  blocks: [
    h2("Can I use it in production?"),
    p("Not yet. It is a developer preview, and it has not carried a real phone call. [What is not built yet](/docs/reference/roadmap) lists the gaps."),
    h2("Do I need an account?"),
    p("No. `mock()` needs nothing, and the on-device models need only a download. Cloud providers need a key from the service you choose."),
    h2("Which language model does it use?"),
    p("None. Your handler gets text and returns text, so you can use any model, or no model at all."),
    h2("Can callers interrupt?"),
    p("Yes, by default. See [Interruptions and barge-in](/docs/guides/interruptions)."),
    h2("Does it work without a network?"),
    p("Yes, with on-device models that are already downloaded. We tested a full conversation that way. See [Run without the cloud](/docs/guides/run-offline)."),
    h2("Which languages does it support?"),
    p("That depends on the provider. For a whole conversation, ElevenLabs, Cartesia and AssemblyAI cover 25 languages or more each, and [Sarvam](/docs/providers/sarvam) covers Hindi, nine more Indian languages and English. Offline, only English works in both directions. More languages can be transcribed than spoken; [Compare providers](/docs/providers) has the list. A call can also [move between languages](/docs/guides/languages)."),
    h2("How do I install it?"),
    p("From source, because it isn't on npm yet:"),
    sh(`
      git clone https://github.com/SomehowLiving/voiceaisdk
    `),
    p("[Install](/docs/getting-started/installation) has the rest."),
    h2("Can one caller keep a session across calls?"),
    p("Yes, within one server process. See [One session per caller](/docs/guides/per-caller-sessions)."),
  ],
};

export const referencePages: DocPage[] = [session, agentPage, commands, errors, capabilities, benchmarks, security, faq, roadmap];
