import { type DocPage, code, h2, note, ol, p, table, ts, ul, warn } from "../blocks";

const section = "Concepts";

const howItWorks: DocPage = {
  slug: "concepts/how-it-works",
  title: "How it works",
  description: "What sits between your code and the caller: a session, three stages, and a transport.",
  section,
  blocks: [
    p("VoiceAI SDK is a library, not a service. It runs in your process, uses your keys, and sends audio only to the providers you choose."),
    h2("The parts"),
    code("text", `
      caller ⇄ transport ⇄ session ⇄ your handler
                              │
              ┌───────────────┼───────────────┐
             vad             stt             tts
        is anyone       what did they     say the reply
        speaking?       say?
    `),
    ul(
      "**Session.** The object you hold. It has the same methods whatever is behind it.",
      "**Stages.** `vad` notices speech, `stt` turns it into text, and `tts` turns text into speech.",
      "**Providers.** The code that does a stage's work, such as `deepgram()` or `device.kokoro()`. Each stage has one, or a list to fall back through.",
      "**Transport.** Carries audio to and from the caller, over the phone, a WebSocket or the browser.",
    ),
    h2("One turn, step by step"),
    ol(
      "The transport hands caller audio to the session, which converts it to the rate each stage needs.",
      "The `vad` stage hears speech start. If a reply is playing, it stops once the words show that the caller [wants the floor](/docs/guides/interruptions).",
      "The `stt` stage transcribes, during the turn if it can stream, or after it if it can't.",
      "The caller is quiet for `silenceMs`. The turn is over and your handler gets the text.",
      "Your handler returns the reply. The session cuts it into sentences and hands each to the `tts` stage.",
      "Audio goes out through the transport, and the session tracks how much has been heard.",
    ),
    h2("You can use the pieces alone"),
    p("A session doesn't need a transport. `transcribe` and `speak` work on their own, and a session with only an `stt` provider is a plain transcriber."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using transcriber = await createSession({ stt: mock() });
      console.log((await transcriber.transcribe(mock.audio("just this"))).text);
    `),
    h2("Next steps"),
    ul(
      "[Placement and fallback](/docs/concepts/placement-and-fallback): where stages run and what happens when one fails.",
      "[Lifecycle and cleanup](/docs/concepts/lifecycle-and-cleanup): how a session opens and closes.",
    ),
  ],
};

const placement: DocPage = {
  slug: "concepts/placement-and-fallback",
  title: "Placement and fallback",
  description: "How a session picks a provider for each stage, moves on when one fails, and tells you where the work happened.",
  section,
  blocks: [
    p("Each stage takes a provider or an ordered list. The session uses the first one that can run, and moves down the list when one fails."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { device } from "voiceai-sdk/device";

      const session = await createSession({
        stt: [deepgram(), device.moonshine()],
        tts: [deepgram(), device.kokoro()],
      });

      session.on("placement", (e) => {
        console.log(\`\${e.stage} now runs on \${e.provider} (\${e.placement}): \${e.reason}\`);
      });
      console.log(session.placement.stt);
    `),
    h2("Picking the first one"),
    p("When the session opens, each provider is asked whether it can run here. `deepgram()` says no without a key, or in a browser that is offline. The reason is kept, so you can see why something was skipped:"),
    code("json", `
      {
        "provider": "moonshine",
        "placement": "server",
        "candidates": ["deepgram", "moonshine"],
        "skipped": [{ "provider": "deepgram", "reason": "no DEEPGRAM_API_KEY" }]
      }
    `),
    p("If nothing in a list can run, `createSession` throws `unsupported` and names every reason."),
    p("To build these lists from the keys you have, use [`auto()`](/docs/concepts/auto)."),
    h2("Moving on after a failure"),
    ul(
      "**Transcription** is repeated on the next provider with the same audio, so the caller's words are not lost.",
      "**Speech** moves on per sentence. If part of a sentence had already played, the session continues with the next one instead of repeating it.",
      "**It doesn't go back.** The session stays on the provider that worked. A new session starts at the top of the list again.",
      "**When every provider has failed**, you get the first error, because that is usually the one to fix.",
    ),
    p("Every error moves the session on except `closed`, which means the session itself ended, and `invalid_audio`, which would fail anywhere."),
    h2("Where a stage can run"),
    table(
      ["`placement`", "Meaning"],
      [
        ["`device`", "On the user's device, in the page"],
        ["`server`", "In your own process, or one the SDK started on the same machine"],
        ["`cloud`", "At a provider, over the network"],
      ],
    ),
    note(undefined, "The same `device.moonshine()` reports `server` in Node and `device` in a browser."),
  ],
};

const automatic: DocPage = {
  slug: "concepts/auto",
  title: "Automatic providers",
  description: "Let the SDK choose who listens and who speaks, from the keys you have and the language of the session.",
  section,
  blocks: [
    p("Pass `auto()` where a provider goes. It lists every built-in provider that knows the session's language, and the session uses the first one that is ready:"),
    ts(`
      import { auto, createSession } from "voiceai-sdk";

      await using session = await createSession(auto(), { language: "hi" });

      console.log(session.placement.stt); // who listens, who comes next, and who was skipped and why
    `),
    p("If that one fails during a call, the next one takes over, like with [any list](/docs/concepts/placement-and-fallback). `npx voiceai-sdk doctor` prints the same choice without starting a session."),
    h2("The order"),
    ul(
      "**Sarvam first for Indian languages**, because that is what it is made for. That includes a list with one of them. In English it comes after the others. For speaking Hindi, or Hindi and English, Cartesia comes before it, because its voice changes less from one sentence to the next.",
      "**Then providers that can both listen and speak** the language: Deepgram, Cartesia, ElevenLabs, AssemblyAI.",
      "**Then the rest** in the cloud.",
      "**Models on this machine last**, when their packages are installed. Silero detects speech if it is there, and a simple level detector otherwise.",
    ),
    note("Not a ranking", "The order is fixed. It is not based on speed, price or accuracy, because we have no numbers good enough for that. Name a provider yourself when it matters."),
    p("A key that is set but refused is only noticed when it is used. Then the session moves on. Run `npx voiceai-sdk doctor --live` to find out before a caller does."),
    h2("Keep audio on this machine"),
    p('`prefer: "private"` leaves out every cloud provider, including your own ones. If nothing on this machine knows the language, `createSession` throws instead of using the cloud.'),
    ts(`
      import { auto, createSession } from "voiceai-sdk";

      await using session = await createSession(auto({ prefer: "private", cacheDir: "/var/models" }));
    `),
    h2("Put your own choice first"),
    p("`providers` go before the built-in ones. One with the same name replaces the built-in one, which is how you change its options:"),
    ts(`
      import { auto, createSession } from "voiceai-sdk";
      import { cartesia } from "voiceai-sdk/cartesia";

      await using session = await createSession(auto({ providers: [cartesia({ timeoutMs: 2000 })] }));
    `),
    p("`timeoutMs` sets how long a built-in cloud provider may stay silent before the next one takes over. The default here is 5000. The session's `voice` option is refused with `auto()`, because every provider has its own voices."),
  ],
};

const sessionsAndKeys: DocPage = {
  slug: "concepts/sessions-and-keys",
  title: "Sessions and keys",
  description: "What a session holds, and how to find it again while it is open.",
  section,
  blocks: [
    p("Everything happens on a session. It lives in the memory of the process that opened it, from `createSession` until it closes."),
    h2("What it holds"),
    table(
      ["Member", "What it is"],
      [
        ["`session.id`, `session.key`", "An id the SDK makes, and a key you may give it"],
        ["`session.provider`", "Provider names, such as `deepgram`, or `deepgram+kokoro` for a pipeline"],
        ["`session.placement`", "Which provider each stage is using, and where it runs"],
        ["`session.capabilities`", "What those providers can do"],
        ["`session.history`", "The turns so far"],
        ["`session.usage()`", "Audio in and out in milliseconds, and characters spoken"],
      ],
    ),
    h2("Ids and keys"),
    ts(`
      import { createSession, getSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      const first = await createSession(mock(), { key: "caller:+15550100" });

      const byKey = await createSession(mock(), { key: "caller:+15550100" });
      const byId = await getSession(mock(), first.id);
      console.log(byKey === first, byId === first); // true true

      await first.close();
    `),
    ul(
      "**`createSession` with a `key`** returns the open session that has it, or opens a new one.",
      "**`getSession(provider, id)`** returns an open session, or throws `closed`.",
      "**`listSessions(provider)`** returns `{ id, key, startedAt, state }` for each one.",
    ),
    p("Keys are only matched between sessions that share a provider. Options you pass alongside the key of an open session are not applied to it."),
    warn(undefined, "None of this crosses processes. A second server, or a restart, knows nothing about earlier sessions. [One session per caller](/docs/guides/per-caller-sessions) shows what to do about it."),
    h2("Metadata"),
    p("`metadata` attaches your own strings to a session, such as a tenant or ticket number. The SDK keeps them on `session.metadata` and sends them nowhere."),
  ],
};

const speechToText: DocPage = {
  slug: "concepts/speech-to-text",
  title: "Speech-to-text",
  description: "Turn a recording into text in one call, or follow live audio with partial and final transcripts.",
  section,
  blocks: [
    p("`transcribe` takes finished audio and resolves once. `listen` takes audio as it arrives and yields transcripts while the speaker talks."),
    h2("A recording"),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { language: "en" });
      const result = await session.transcribe(await readFile("voicemail.wav"), { timeoutMs: 30_000 });

      if (result.ok) console.log(result.text);
      else console.log("no transcript:", result.reason);
    `),
    table(
      ["Field", "What it holds"],
      [
        ["`ok`", "`true` when speech was recognized"],
        ["`text`", "The transcript"],
        ["`words`", "`{ text, startMs, endMs, confidence?, speaker? }` for each word, or an empty list if the provider has no timings"],
        ["`language`", "The language, if known"],
        ["`durationMs`", "The length of the audio"],
        ["`provider`", "Which provider answered"],
        ["`reason`", "When `ok` is `false`: `no_speech`, `timeout` or `unsupported_audio`"],
      ],
    ),
    h2("Live audio"),
    ts(`
      import { createReadStream } from "node:fs";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { sampleRate: 16000 });

      for await (const t of session.listen(createReadStream("call.pcm"))) {
        console.log(t.type, t.startMs, t.text);
      }
    `),
    ul(
      "**`partial`** is a guess that a later transcript replaces. Use it for live captions.",
      "**`final`** is settled. Store it, or act on it.",
    ),
    p("Providers that can't stream, such as Whisper, still work with `listen`: the session cuts the audio at pauses and yields a `final` for each stretch. Check `session.capabilities.streamingStt` if you need partials."),
    h2("Language"),
    p("Set `language` on the session, or per call. Moonshine only knows English and refuses anything else. Whisper assumes English unless you say otherwise. What Deepgram does without it depends on the model. The other cloud providers detect the language themselves."),
    p("With a list, such as `[\"hi\", \"en\"]`, a conversation follows the caller from one language to another. See [Speak several languages](/docs/guides/languages)."),
    h2("What goes in"),
    p("`transcribe` accepts a `Uint8Array`, `ArrayBuffer`, `Blob`, 16-bit samples, or a stream. WAV is recognized by its header. Anything else is read as raw audio in the session's `encoding` and `sampleRate`. See [Latency and audio formats](/docs/guides/latency-and-audio)."),
  ],
};

const textToSpeech: DocPage = {
  slug: "concepts/text-to-speech",
  title: "Text-to-speech",
  description: "Turn text into audio, including text that is still being written.",
  section,
  blocks: [
    p("`speak` takes a string or a stream of strings and returns a `Speech`, which you can await or iterate."),
    h2("Await it or iterate it"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram());

      const clip = await session.speak("Your order has shipped.");
      console.log(clip.durationMs, clip.audio.length);

      for await (const chunk of session.speak("Thanks for calling. One moment.")) {
        process.stdout.write(chunk.data); // play it as it arrives
      }
    `),
    p("Awaited, it resolves with `{ ok, audio, durationMs, characters, sampleRate, format, text }`. `ok` is `false` only if you cancelled it."),
    h2("Speak while the text is being written"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram());

      async function* reply() {
        yield "Your order shipped on Monday. ";
        yield "It should arrive by Friday.";
      }
      for await (const chunk of session.speak(reply())) console.log(chunk.ms);
    `),
    p("The session collects text until it has a sentence, then sends that to the provider. This is what `converse` does with a stream from your handler."),
    h2("Language"),
    p("With a cloud provider, the session's `language` picks a voice that speaks it. If the provider has none, `speak` fails with `unsupported`. ElevenLabs uses one voice for all of its languages. Kokoro only speaks English."),
    h2("Options"),
    table(
      ["Option", "What it does"],
      [
        ["`voice`", "A voice id from `listVoices(provider)`. Overrides the session's `voice`."],
        ["`speed`", "`1` is normal. Kokoro, Sarvam, ElevenLabs and Cartesia support it; Deepgram, AssemblyAI and Groq refuse it."],
        ["`format`", "`pcm16` (default), `wav` or `mulaw`."],
        ["`signal`", "Cancel it."],
      ],
    ),
    h2("Speak into a call"),
    p("With a transport connected, `say` speaks to the caller and resolves when they have heard it. Without one, it resolves with the audio."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using session = await createSession(mock());
      const name = "Dana";
      const { text } = await session.say\`Hello \${name}, your table is ready.\`;
      console.log(text);
    `),
    p("Values you put in are spoken as plain text. The adapters here send text, never SSML, so a caller's input can't change the voice or add markup."),
  ],
};

const audioStreaming: DocPage = {
  slug: "concepts/audio-streaming",
  title: "Audio streaming",
  description: "How live audio moves between a caller and a session, and how the session knows what the caller has heard.",
  section,
  blocks: [
    p("Once a [transport](/docs/integrations) is connected, audio flows both ways at once: the session listens even while it speaks. That is what makes interruptions possible."),
    h2("In"),
    p("The transport delivers the caller's audio at its own rate: 8 kHz from a phone, often 48 kHz from a browser. The session converts it to 16 kHz for speech detection and to whatever the speech-to-text provider accepts."),
    p("It also keeps the last half second of audio before speech was detected, so the first syllable isn't cut off."),
    h2("Out"),
    p("Speech is generated faster than it plays, usually, so audio queues up on the other side. That raises a question the session has to answer when someone interrupts: how much did they hear?"),
    ul(
      "**Twilio** sends back a mark when audio has played.",
      "**The browser client** reports the samples its player has played.",
      "**Any other WebSocket client** can echo marks. If it doesn't, the session assumes real-time playback.",
    ),
    p("On an interruption, the session clears the queue, works out which words had played, and keeps only those in the history."),
    h2("Connect one at a time"),
    ts(`
      import { createSession, memoryTransport } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using session = await createSession(mock());

      const first = memoryTransport();
      session.connect(first.transport);
      const call = session.converse(() => "Hello.");
      first.caller.hangup();
      await call; // the call is over, the session is still open

      session.connect(memoryTransport().transport); // so another can connect
    `),
    h2("Next steps"),
    ul(
      "[Connect audio](/docs/integrations): the transports, and how to write one.",
      "[Interruptions and barge-in](/docs/guides/interruptions): the caller's side of this.",
    ),
  ],
};

const lifecycle: DocPage = {
  slug: "concepts/lifecycle-and-cleanup",
  title: "Lifecycle and cleanup",
  description: "The states a session moves through, what ends a conversation, and what ends the session.",
  section,
  blocks: [
    p("A session opens once and closes once. A conversation on it can end while the session stays open."),
    h2("States"),
    table(
      ["`session.state`", "Meaning"],
      [
        ["`connecting`", "`createSession` is choosing providers"],
        ["`open`", "Ready to use"],
        ["`closing`", "Stopping work and disconnecting"],
        ["`closed`", "Finished. Every method now throws `closed`"],
      ],
    ),
    p("Opening a session doesn't connect to anything yet. A wrong key shows up on the first call that uses it, as `auth`."),
    h2("What ends a conversation"),
    p("`converse` resolves when the caller hangs up or the session closes. After a hang-up you can connect another transport to the same session."),
    h2("What ends a session"),
    ul(
      "Your code calls `session.close()`. Calling it twice is fine.",
      "The scope of `await using` ends.",
      "`idleTimeoutMs` passes with no audio in or out, or `timeoutMs` passes since it opened.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      const session = await createSession(mock(), { idleTimeoutMs: 60_000 });
      session.on("close", ({ reason }) => console.log(reason)); // "closed", "idle" or "timeout"
      await session.close();
      console.log(session.state); // "closed"
    `),
    h2("Errors don't end it"),
    p("If one transcription fails during `converse`, the session emits `error` and waits for the next turn. If your handler throws, the same happens. Decide in your `error` listener whether to apologize, retry or close."),
    h2("Next steps"),
    ul(
      "[Clean up sessions](/docs/guides/cleanup): timeouts and shutdown in practice.",
      "[Errors](/docs/reference/errors): every code.",
    ),
  ],
};

export const conceptPages: DocPage[] = [howItWorks, placement, automatic, sessionsAndKeys, speechToText, textToSpeech, audioStreaming, lifecycle];
