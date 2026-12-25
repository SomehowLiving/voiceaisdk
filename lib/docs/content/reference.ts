import { type DocPage, h2, note, p, sh, table, ts, ul, warn } from "../blocks";

const section = "Reference";

const session: DocPage = {
  slug: "reference/session",
  title: "Session API",
  description: "Every option, method and event of a session.",
  section,
  blocks: [
    h2("createSession"),
    p("`createSession(input, options?)` resolves with a `Session`. `input` is one provider for everything, or `{ vad?, stt?, tts? }`, where each value is a provider or a list to fall back through."),
    table(
      ["Option", "Type", "Default"],
      [
        ["`key`", "`string`", "None. Returns the open session with this key, if there is one"],
        ["`language`", "`string`, such as `\"en\"`", "Up to the provider"],
        ["`voice`", "`string`", "The provider's default"],
        ["`sampleRate`", "`8000 | 16000 | 24000 | 48000`", "`16000`"],
        ["`encoding`", "`\"pcm16\" | \"mulaw\"`", "`\"pcm16\"`"],
        ["`vad`", "`{ silenceMs?, minSpeechMs?, threshold? }` or `false`", "`700`, `200`, `0.5`"],
        ["`interruptions`", "`boolean`", "`true`"],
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
        ["`listen(stream)`", "An async iterable of `{ type, text, startMs, endMs, speaker?, words? }`"],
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
    p("`id`, `key`, `provider`, `state`, `closed`, `startedAt`, `metadata`, `history`, `placement`, `capabilities`, and `ext`, which holds helpers specific to a provider."),
    h2("Events"),
    table(
      ["Event", "Payload", "When"],
      [
        ["`transcript`", "`{ type, text, startMs, endMs }`", "The caller said something, or is saying it"],
        ["`speech.start`", "`{ id, text }`", "A reply starts to play"],
        ["`speech.end`", "`{ id, interrupted, heard, text, durationMs }`", "It finished or was cut off"],
        ["`interrupt`", "`{ heard, text }`", "The caller talked over it"],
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
      "**More cloud providers.** There are two: Deepgram, and Sarvam for Indian languages. There is no adapter for OpenAI, ElevenLabs, Cartesia, AssemblyAI, Google Cloud, Azure or AWS.",
      "**On-device speech in languages other than English.** Whisper understands many, but Kokoro only speaks English here.",
      "**Speech-to-speech models**, where one model hears and answers directly.",
      "**Smarter turn detection.** Turns end after a fixed silence. Nothing looks at whether the sentence sounds finished.",
      "**LiveKit, WebRTC and React Native.**",
      "**Agent framework packages.** Use `converse` with any framework that returns text.",
      "**A command-line tool**, and export to tracing systems.",
      "**Sessions shared between servers.**",
      "**An npm release.** [Install](/docs/getting-started/installation) shows how to build it.",
    ),
    h2("Built, but not proven"),
    p("These have automated tests, but have not been used for real yet:"),
    ul(
      "A live phone call through Twilio.",
      "A person at a real microphone. We tested the browser connection with recordings in its place.",
      "On-device models inside a browser.",
      "Deepgram access tokens for browsers.",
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
    p("No. `mock()` needs nothing, and the on-device models need only a download. Deepgram and Sarvam need a key."),
    h2("Which language model does it use?"),
    p("None. Your handler gets text and returns text, so you can use any model, or no model at all."),
    h2("Can callers interrupt?"),
    p("Yes, by default. See [Interruptions and barge-in](/docs/guides/interruptions)."),
    h2("Does it work without a network?"),
    p("Yes, with on-device models that are already downloaded. We tested a full conversation that way. See [Run without the cloud](/docs/guides/run-offline)."),
    h2("Which languages does it support?"),
    p("That depends on the provider. For a whole conversation, Deepgram covers English, Spanish, German, French, Italian, Dutch and Japanese, and [Sarvam](/docs/providers/sarvam) covers Hindi, nine more Indian languages and English. Offline, only English works in both directions. More languages can be transcribed than spoken; [Compare providers](/docs/providers) has the list."),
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

export const referencePages: DocPage[] = [session, errors, capabilities, benchmarks, security, faq, roadmap];
