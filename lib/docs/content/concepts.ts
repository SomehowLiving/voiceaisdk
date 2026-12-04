import { type DocPage, code, h2, note, ol, p, sh, table, tip, ts, ul, warn } from "../blocks";

const howItWorks: DocPage = {
  slug: "concepts/how-it-works",
  title: "How it works",
  description:
    "What happens between your code and the provider: a session, an adapter, and the provider's own API, all running on your server.",
  blocks: [
    p(
      "VoiceAI SDK is a library, not a service. When you open a session, it uses the adapter for the provider you chose, and the adapter talks to that provider's API with your key. This page follows a call through those layers.",
    ),
    h2("Three layers"),
    code(
      "text",
      `
      your server ─────────────────────────────────────────────
        your code       createSession(), listen(), speak()
            │
            ▼
        Session         same methods and results on every provider
            │
            ▼
        adapter         voiceai-sdk/deepgram
      ─────────────────────────────────────────────────────────
            │           HTTP or WebSocket, with your key
            ▼
        provider API    Deepgram
    `,
    ),
    ul(
      "**Session.** The object you hold. It has the same methods on every provider: `transcribe`, `listen`, `speak`, `say`, `converse`, `connect` and `close`.",
      "**Adapter.** The code behind a provider subpath such as `voiceai-sdk/deepgram`. It translates between the session API and one provider.",
      "**Provider API.** The provider's own HTTP or WebSocket API, or the vendor SDK for Google Cloud, Azure and AWS.",
    ),
    p(
      "Each provider factory, such as `deepgram()` or `elevenlabs()`, returns an adapter. You pass it to `createSession`, and the session uses it for every call.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { language: "en" });

      console.log(session.provider, session.capabilities);
    `),
    h2("It runs on your server"),
    p(
      "Every layer runs in your own server process. Most adapters call the provider's HTTP or WebSocket API directly. `google()`, `azure()` and `aws()` call the vendor's SDK, which you install next to `voiceai-sdk`. `local()` runs whisper.cpp and Piper on the same machine, and `mock()` never leaves your process.",
    ),
    p(
      "Adapters read provider keys from environment variables such as `DEEPGRAM_API_KEY`. That is why sessions belong on the server: a browser has no safe place for a key. Audio from a browser or a phone reaches your server through a [transport](/docs/concepts/audio-streaming), and the session takes it from there.",
    ),
    sh(`
      # .env on your server
      DEEPGRAM_API_KEY=dg_...
    `),
    warn(
      undefined,
      "Never import a provider subpath such as `voiceai-sdk/deepgram` in code that ships to the browser. The adapter would need your key there.",
    ),
    h2("What an adapter does"),
    p("An adapter is a thin translation layer. It does four jobs:"),
    table(
      ["Job", "What it means for you"],
      [
        [
          "Maps options",
          "`language`, `voice`, `sampleRate`, `encoding` and `vad` become the provider's own request parameters. You never write provider-specific option names.",
        ],
        [
          "Normalizes results",
          "Transcripts come back as `{ type, text, startMs, endMs, speaker? }` and audio as `{ data, ms }` chunks, whatever shape the provider sent.",
        ],
        [
          "Declares capabilities",
          "`session.capabilities` says what this provider can do, such as `streamingStt`, `wordTimings` or `diarization`.",
        ],
        [
          "Fails `unsupported`",
          "If the provider can't honour an option, `createSession` throws `VoiceError` with code `unsupported`. The option is never dropped silently.",
        ],
      ],
    ),
    p(
      "AssemblyAI only transcribes, so asking it for a voice fails before any audio is sent:",
    ),
    ts(`
      import { createSession, VoiceError } from "voiceai-sdk";
      import { assemblyai } from "voiceai-sdk/assemblyai";

      try {
        await using session = await createSession(assemblyai(), { voice: "aria" });
      } catch (err) {
        if (err instanceof VoiceError) console.log(err.code, err.provider); // "unsupported" "assemblyai"
      }
    `),
    h2("Pipelines"),
    p(
      "A pipeline is an object with an `stt` provider and a `tts` provider. The session sends speech-to-text work to the first and text-to-speech work to the second, each through its own adapter.",
    ),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession({ stt: deepgram(), tts: elevenlabs() });

      const heard = await session.transcribe(await readFile("question.wav")); // Deepgram
      const reply = await session.speak(\`You asked: \${heard.text}\`); // ElevenLabs
    `),
    p(
      "`transcribe` and `listen` go to Deepgram. `speak`, `say` and the spoken half of `converse` go to ElevenLabs. `session.capabilities` describes what the pair supports together.",
    ),
    p(
      "A speech-to-speech provider such as `openai()` does both halves in one connection, so there is one adapter and one provider API. [Choose a provider](/docs/getting-started/choose-a-provider) compares the two setups.",
    ),
    h2("Nothing in between"),
    p(
      "There is no VoiceAI service in the path. The adapter opens its own connection to the provider with your credentials, so audio and transcripts travel only between your server and the provider you chose. The SDK doesn't store either. What the provider keeps, and for how long, depends on the provider. See [Security](/docs/reference/security).",
    ),
    p(
      "Because the connection is yours, you can reach it. `session.native` is the provider's own client or socket, and `session.ext.<provider>` holds helpers specific to that provider. Use them for anything the session API doesn't cover.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram());

      const client = session.native; // Deepgram's own client or socket
    `),
    h2("Next steps"),
    ul(
      "[Sessions and keys](/docs/concepts/sessions-and-keys): what a session holds and how to find it again.",
      "[Capabilities](/docs/reference/capabilities): what each capability flag means.",
      "[Write a provider](/docs/providers/custom): build an adapter for another speech service.",
    ),
  ],
};

const sessionsAndKeys: DocPage = {
  slug: "concepts/sessions-and-keys",
  title: "Sessions and keys",
  description: "What a session holds, how an id or a key identifies it, and how a reconnecting caller gets the same session back.",
  blocks: [
    p(
      "Everything in VoiceAI SDK happens on a session. This page covers what a session holds, the two ways to identify one, and how to find a live session again.",
    ),
    h2("What a session is"),
    p(
      "A session is one open connection to a provider, or to two providers in a pipeline, plus the state the SDK keeps for it. `createSession` opens it, and it lives until it closes.",
    ),
    ul(
      "**Identity:** `session.id`, `session.key`, and `session.provider`, a name like `\"deepgram\"`.",
      "**Options:** the language, voice, audio format and timeouts you passed to `createSession`.",
      "**Capabilities:** `session.capabilities`, what this provider can do.",
      "**History:** the turns of the conversation, which `converse` passes to your handler as `ctx.history`.",
      "**Usage:** `session.usage()`, with audio in and out in milliseconds and characters spoken.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { language: "en" });

      console.log(session.id, session.provider, session.capabilities);
      console.log(session.usage()); // { audioInMs, audioOutMs, characters }
    `),
    h2("Ids and keys"),
    p("Every session has an `id`. A session has a `key` only if you give it one."),
    table(
      ["", "`id`", "`key`"],
      [
        ["Set by", "The SDK, when the session is created", "You, in the `createSession` options"],
        ["Looks like", "An opaque string", "Anything you choose, such as `caller:+15551234567`"],
        ["Find a session with", "`getSession(provider, id)`", "`createSession(provider, { key })`"],
        ["Use it for", "Reaching a session you already know about", "Resuming the same conversation for the same caller"],
      ],
    ),
    p(
      "Build keys from something stable about the conversation, such as the caller's phone number or your own user id. A prefix like `caller:` keeps keys from different parts of your app apart.",
    ),
    h2("Resume a session with a key"),
    p(
      "Pass `key` to `createSession`. If a live session already has that key, you get that session back, with its history. If not, a new session starts with the key.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      const caller = "+15551234567";

      await using session = await createSession(openai(), { key: \`caller:\${caller}\` });

      console.log(session.key); // "caller:+15551234567"
    `),
    p(
      "This is how a caller who reconnects resumes the same session, even when the new connection reaches a different server. [One session per caller](/docs/guides/per-caller-sessions) walks through a full phone setup.",
    ),
    h2("Reach a live session by id"),
    p(
      "`getSession(provider, id)` connects to a session that is already open, for example from an admin endpoint that needs to stop a reply. Pass the same kind of provider the session was created with.",
    ),
    ts(`
      import { getSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      export async function stopSpeaking(id: string) {
        const session = await getSession(openai(), id);
        session.interrupt();
      }
    `),
    p(
      "This example uses `const`, not `await using`. `await using` would close the session when the function returns, which ends the conversation for the code that owns it. Only the owner of a session should close it.",
    ),
    h2("List sessions"),
    p("`listSessions(provider)` returns each session for a provider as `{ id, key, startedAt, state }`."),
    ts(`
      import { listSessions } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      for (const s of await listSessions(openai())) {
        console.log(s.id, s.key, s.startedAt, s.state);
      }
    `),
    table(
      ["`state`", "Meaning"],
      [
        ["`connecting`", "`createSession` is opening the provider connection."],
        ["`open`", "The session is live. You can reach it by id or by key."],
        ["`closing`", "The session was asked to close and is releasing its provider connection."],
        ["`closed`", "The session has ended. It can't be resumed."],
      ],
    ),
    p("The CLI prints the same list:"),
    sh(`
      npx voiceai-sdk sessions list --provider openai
    `),
    h2("Attach metadata"),
    p(
      "`metadata` attaches your own values to a session, such as the tenant it belongs to or the id of the call in your system. Keys and values are both strings.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), {
        key: "caller:+15551234567",
        metadata: { tenant: "acme", ticket: "4821" },
      });
    `),
    p(
      "Keep metadata to identifiers. Where it is visible beyond your own code depends on the provider, so don't put credentials or personal data in it.",
    ),
    h2("Next steps"),
    ul(
      "[Lifecycle and cleanup](/docs/concepts/lifecycle-and-cleanup): the states a session moves through and how it closes.",
      "[One session per caller](/docs/guides/per-caller-sessions): keys in a real phone app.",
      "[Session API](/docs/reference/session): every member of a session.",
    ),
  ],
};

const speechToText: DocPage = {
  slug: "concepts/speech-to-text",
  title: "Speech-to-text",
  description:
    "Turn audio into text with one call for a recording, or as a stream of partial and final transcripts while someone speaks.",
  blocks: [
    p(
      "A session gives you two ways to recognize speech. `transcribe` takes a finished piece of audio and resolves with one result. `listen` takes a live stream and yields transcripts while the speaker talks.",
    ),
    h2("Two ways to recognize speech"),
    table(
      ["", "`transcribe(audio)`", "`listen(stream)`"],
      [
        ["Input", "`Uint8Array`, `ArrayBuffer`, `Blob` or `ReadableStream`", "`AsyncIterable<Uint8Array>` or `ReadableStream`"],
        ["Output", "One result", "An async iterable of transcripts"],
        ["Use it for", "Recordings, voice messages, uploaded files", "Live calls and microphones"],
      ],
    ),
    p(
      "`transcribe` accepts a `ReadableStream` too, but it resolves only once, with the whole transcript. Use `listen` when you need text before the audio ends.",
    ),
    h2("Transcribe a recording"),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram());

      const result = await session.transcribe(await readFile("voicemail.wav"));

      if (result.ok) console.log(result.text);
      else console.log("no transcript:", result.reason);
    `),
    p("The result has the same shape on every provider:"),
    table(
      ["Field", "What it holds"],
      [
        ["`ok`", "`true` when speech was recognized."],
        ["`text`", "The full transcript."],
        ["`words`", "Each word as `{ text, startMs, endMs, confidence }`."],
        ["`language`", "The language of the transcript."],
        ["`durationMs`", "The length of the audio, in milliseconds."],
        ["`reason`", "Why `ok` is `false`: `no_speech`, `timeout` or `unsupported_audio`. Only set when `ok` is `false`."],
      ],
    ),
    h2("When nothing is recognized"),
    p(
      "Audio without speech is not an error. `transcribe` resolves with `ok: false` and a `reason`, so you handle it next to the success case, without a `try`.",
    ),
    table(
      ["`reason`", "What happened", "What to do"],
      [
        ["`no_speech`", "The audio has no speech in it, such as silence or hold music.", "Ask the speaker to try again, or skip the file."],
        ["`timeout`", "Recognition didn't finish in time.", "Retry, or split long audio into shorter parts."],
        [
          "`unsupported_audio`",
          "The provider can't read this audio.",
          "Convert it to a format the provider accepts. See [Audio streaming](/docs/concepts/audio-streaming).",
        ],
      ],
    ),
    p(
      "The SDK throws only when the provider or the session fails, for example on a bad key or a dropped connection. Those errors are `VoiceError` instances with a `code`; see [Errors](/docs/reference/errors).",
    ),
    h2("Stream with listen"),
    p(
      "`listen` takes raw audio as it arrives and yields transcripts. Tell the session the audio format with `sampleRate` and `encoding`.",
    ),
    ts(`
      import { createReadStream } from "node:fs";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { sampleRate: 16000, encoding: "pcm16" });

      for await (const t of session.listen(createReadStream("call.pcm"))) {
        console.log(t.type, t.startMs, t.text);
      }
    `),
    p("Each transcript is `{ type, text, startMs, endMs, speaker? }`, where `type` is one of two values:"),
    ul(
      "**`partial`** is the provider's current guess for speech still in progress. A later partial or final replaces it. Use partials for live captions.",
      "**`final`** is settled text for a finished stretch of speech. It won't change. Store finals, or pass them to a model.",
    ),
    p(
      "`converse` calls your handler once per final, and ignores partials. Whether you get partials at all depends on the provider: check `streamingStt` in [Capabilities](/docs/reference/capabilities).",
    ),
    h2("Word timings and speakers"),
    p(
      "`words` gives each word's position in the audio, in milliseconds from the start, with a confidence score. Use it to highlight words during playback or to cut a clip. Speaker labels come on `listen` transcripts, in the optional `speaker` field.",
    ),
    ts(`
      import { createReadStream } from "node:fs";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { sampleRate: 16000, encoding: "pcm16" });
      const { diarization } = session.capabilities;

      for await (const t of session.listen(createReadStream("meeting.pcm"))) {
        if (t.type === "final") console.log(diarization ? \`\${t.speaker}: \${t.text}\` : t.text);
      }
    `),
    p(
      "Both depend on the provider. Check `session.capabilities.wordTimings` and `session.capabilities.diarization` before you rely on them.",
    ),
    h2("Language"),
    p(
      "Set `language` on the session to tell the provider what to expect. `result.language` reports the language of the transcript.",
    ),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { language: "es" });

      const result = await session.transcribe(await readFile("mensaje.wav"));
      console.log(result.language, result.text);
    `),
    p(
      "Without `language`, what the provider assumes depends on the provider. If it can't recognize the language you ask for, `createSession` throws `VoiceError` with code `unsupported`.",
    ),
    h2("Next steps"),
    ul(
      "[Audio streaming](/docs/concepts/audio-streaming): get live audio into a session from a call or a browser.",
      "[Text-to-speech](/docs/concepts/text-to-speech): the other direction.",
      "[Errors](/docs/reference/errors): what still throws, and each `VoiceError` code.",
    ),
  ],
};

const textToSpeech: DocPage = {
  slug: "concepts/text-to-speech",
  title: "Text-to-speech",
  description:
    "Turn text into audio, speak a model's reply while it is still being written, and pick the voice that says it.",
  blocks: [
    p(
      "`session.speak` turns text into audio. It takes a whole string or a stream of strings, and returns a `Speech` you can play chunk by chunk or wait for in one piece. `session.say` is a shorter form for speaking into a call.",
    ),
    h2("Speak a string"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession(elevenlabs());

      const result = await session.speak("Your order has shipped.");
      console.log(result.ok, result.durationMs, result.characters);
    `),
    p("Awaiting a `Speech` gives you the whole clip:"),
    table(
      ["Field", "What it holds"],
      [
        ["`ok`", "`true` when audio was produced."],
        ["`audio`", "The complete audio."],
        ["`durationMs`", "How long the audio plays, in milliseconds."],
        ["`characters`", "How many characters of text were spoken."],
      ],
    ),
    h2("Iterate or await"),
    p(
      "You can await a `Speech` or iterate it. Await it when you need the whole clip, for example to save a file. Iterate it when you want to start playing before the rest is ready.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { cartesia } from "voiceai-sdk/cartesia";

      await using session = await createSession(cartesia());

      for await (const chunk of session.speak("Thanks for calling. One moment.")) {
        process.stdout.write(chunk.data);
      }
    `),
    p(
      "Each chunk is `{ data, ms }`: the audio bytes, and how long they play. Whether the first chunk arrives before the whole clip is synthesized depends on the provider. Check `streamingTts` in [Capabilities](/docs/reference/capabilities).",
    ),
    h2("Stream text in"),
    p(
      "Pass an `AsyncIterable<string>` instead of a string to speak text that is still being written, such as a model's streamed reply. The session sends each piece to the provider as it arrives, so speech can start before the reply is finished.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession(elevenlabs());

      async function* reply() {
        yield "Your order shipped on Monday. ";
        yield "It should arrive by Friday.";
      }

      const result = await session.speak(reply());
      console.log(result.durationMs);
    `),
    p(
      "With the [AI SDK](/docs/integrations/ai-sdk), you can pass the `textStream` of a `streamText` call straight to `speak`.",
    ),
    h2("Speak values safely with say"),
    p(
      "`session.say` is a tagged template. It speaks into the connected transport. When no transport is connected, it resolves with the same result as an awaited `speak`.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession(elevenlabs());

      const name = "<emphasis>Dana</emphasis>";
      const result = await session.say\`Hello \${name}, your table is ready.\`;
    `),
    p(
      "Interpolated values are always spoken as plain text, never read as SSML. A value from a caller, a database or a model can't add pauses, change the voice or inject markup. In the example, the tags around the name are treated as text.",
    ),
    tip(undefined, "Use `say` whenever the text contains a value you didn't write yourself."),
    h2("Voices"),
    p(
      "`listVoices(provider)` returns the voices a provider offers, as `{ id, name, language, gender? }`. Set a default with the session's `voice` option, and override it for one call with the `voice` option of `speak`.",
    ),
    ts(`
      import { createSession, listVoices } from "voiceai-sdk";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      const voices = await listVoices(elevenlabs());
      const [first, second] = voices.filter((v) => v.language.startsWith("en"));

      await using session = await createSession(elevenlabs(), { voice: first.id });

      await session.speak("This is the session's voice.");
      await session.speak("This is another voice.", { voice: second.id });
    `),
    p("The CLI lists the same voices:"),
    sh(`
      npx voiceai-sdk voices --provider elevenlabs
    `),
    p("`session.capabilities.voices` tells you whether the provider lets you choose a voice."),
    h2("Speed and format"),
    p("`speak` takes two more options that apply to a single call:"),
    ul(
      "`speed` makes the voice faster or slower than its normal pace.",
      "`format` sets the encoding of the audio for this call, such as `\"opus\"`, instead of the session's `encoding`.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { cartesia } from "voiceai-sdk/cartesia";

      await using session = await createSession(cartesia(), { encoding: "pcm16" });

      const clip = await session.speak("Press one for sales.", { speed: 0.9, format: "opus" });
    `),
    p(
      "Which speeds and formats work depends on the provider. As with session options, one the provider can't honour fails with `unsupported` instead of being ignored. See [Capabilities](/docs/reference/capabilities).",
    ),
    h2("Next steps"),
    ul(
      "[Audio streaming](/docs/concepts/audio-streaming): send speech into a call with a transport.",
      "[Interruptions and barge-in](/docs/guides/interruptions): stop speaking when the caller talks.",
      "[Speech-to-text](/docs/concepts/speech-to-text): the other direction.",
    ),
  ],
};

const audioStreaming: DocPage = {
  slug: "concepts/audio-streaming",
  title: "Audio streaming",
  description:
    "Connect a session to a phone call, a LiveKit room or your own WebSocket, so live audio flows in and speech flows back out.",
  blocks: [
    p(
      "A transport carries live audio between a session and the outside world. Once you connect one, incoming audio goes to the provider for recognition, and anything the session says goes back out the same way.",
    ),
    h2("Transports"),
    table(
      ["Transport", "Import from", "Carries audio for"],
      [
        ["`twilioMediaStream(ws)`", "`voiceai-sdk/twilio`", "A phone call, over Twilio Media Streams"],
        ["`livekitRoom(room, { identity })`", "`voiceai-sdk/livekit`", "A LiveKit room, which the session joins as a participant named `identity`"],
        ["`webSocketAudio(ws)`", "`voiceai-sdk/ws`", "Your own client, streaming raw audio over a WebSocket"],
      ],
    ),
    p(
      "A transport only moves audio. The provider you pass to `createSession` still does the recognition and the speech. See [Twilio](/docs/integrations/twilio) and [LiveKit](/docs/integrations/livekit) for setup on each side.",
    ),
    h2("Connect a session"),
    p(
      "Create the session, then pass a transport to `session.connect`. From then on the session reads audio from the transport and writes speech to it.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { twilioMediaStream } from "voiceai-sdk/twilio";

      Bun.serve({
        port: 3000,
        fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 })),
        websocket: {
          async open(ws) {
            await using session = await createSession(deepgram(), { sampleRate: 8000, encoding: "mulaw" });
            session.connect(twilioMediaStream(ws));

            await session.say\`Thanks for calling. How can I help?\`;
            await session.converse(async (text) => \`You said: \${text}\`);
          },
        },
      });
    `),
    p(
      "Twilio opens one WebSocket per call. Phone audio is 8 kHz μ-law, so the session is set to match. When the caller hangs up, the socket closes, `converse` resolves, and `await using` closes the session.",
    ),
    h2("How audio flows"),
    code(
      "text",
      `
      caller ──audio──▶ transport ──▶ session ──▶ provider (speech-to-text)
      caller ◀──audio── transport ◀── session ◀── provider (text-to-speech)
    `,
    ),
    ol(
      "The transport receives audio from the caller and hands it to the session.",
      "The session streams it to the provider and receives partial and final transcripts.",
      "Voice activity detection marks where the caller starts and stops talking.",
      "Each final transcript goes to your `converse` handler.",
      "What the handler returns, and anything you pass to `say`, is synthesized and sent back through the transport.",
    ),
    p("In a pipeline, the top row goes to the `stt` provider and the bottom row to the `tts` provider."),
    h2("Encodings and sample rates"),
    p(
      "`encoding` and `sampleRate` tell the session what format its audio is in. Set them to match your source, so the provider receives audio it can read.",
    ),
    table(
      ["`encoding`", "What it is", "Typical source"],
      [
        ["`pcm16`", "Uncompressed 16-bit samples", "Your own app or browser client, raw files"],
        ["`mulaw`", "8-bit compressed telephone audio", "Phone calls"],
        ["`opus`", "Compressed audio made for the network", "WebRTC clients, stored speech"],
      ],
    ),
    p(
      "`sampleRate` is `8000`, `16000`, `24000` or `48000`. Use the rate your source records at. If the provider can't accept the rate or encoding you ask for, `createSession` throws `VoiceError` with code `unsupported`. [Latency and audio formats](/docs/guides/latency-and-audio) covers the trade-offs.",
    ),
    h2("Without a transport"),
    p(
      "You don't need a transport to stream. `listen` takes any `AsyncIterable<Uint8Array>` or `ReadableStream`, and iterating `speak` gives you audio chunks to send wherever you like. This example reads raw audio from stdin and writes the reply to stdout:",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { sampleRate: 16000, encoding: "pcm16" });

      for await (const t of session.listen(process.stdin)) {
        if (t.type !== "final") continue;
        for await (const chunk of session.speak(\`You said: \${t.text}\`)) process.stdout.write(chunk.data);
      }
    `),
    p("Use a transport when one exists for your source. It handles the framing for you."),
    h2("Voice activity detection"),
    p(
      "Voice activity detection (VAD) decides when the caller is talking. It is on unless you pass `vad: false`. `silenceMs` sets how long a pause must last before the session treats the turn as over.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { vad: { silenceMs: 800 } });

      session.on("transcript", (t) => t.type === "final" && console.log("turn ended:", t.text));
      session.on("speech.start", () => console.log("reply started playing"));
    `),
    p(
      "A turn ends, and a `final` transcript arrives, once the caller has been quiet for `silenceMs`. `speech.start` and `speech.end` mark the session's own replies starting and finishing. A shorter pause answers sooner but can cut off a caller who stops to think. A longer one waits more patiently.",
    ),
    p(
      "During `converse`, a caller who talks over the session stops its speech and fires `interrupt`. See [Interruptions and barge-in](/docs/guides/interruptions). Whether a provider accepts a custom `silenceMs` depends on the provider; see [Capabilities](/docs/reference/capabilities).",
    ),
    h2("Next steps"),
    ul(
      "[Build a phone agent](/docs/guides/build-a-phone-agent): answer a Twilio call and hold a conversation.",
      "[Latency and audio formats](/docs/guides/latency-and-audio): choose an encoding and sample rate.",
      "[Lifecycle and cleanup](/docs/concepts/lifecycle-and-cleanup): what happens when the call ends.",
    ),
  ],
};

const lifecycle: DocPage = {
  slug: "concepts/lifecycle-and-cleanup",
  title: "Lifecycle and cleanup",
  description: "How a session opens, stays open and closes, and how to make sure it always releases its provider connection.",
  blocks: [
    p(
      "A session holds an open connection to a provider, and often a transport. Closing it releases both. This page covers the states a session moves through, the ways it closes, and what happens to work still in progress.",
    ),
    h2("States"),
    code(
      "text",
      `
      connecting ──▶ open ──▶ closing ──▶ closed
    `,
    ),
    table(
      ["State", "What is happening"],
      [
        ["`connecting`", "`createSession` is opening the provider connection and checking your options."],
        ["`open`", "The session is live. It can listen and speak, and can be found by id or key."],
        ["`closing`", "Something asked the session to close. Current speech stops and the provider connection is released."],
        ["`closed`", "The session is finished. Calls on it throw `VoiceError` with code `closed`."],
      ],
    ),
    p(
      "`createSession` resolves once the session is `open`, so code that holds a session rarely sees `connecting`. `listSessions` reports all four states; see [Sessions and keys](/docs/concepts/sessions-and-keys).",
    ),
    h2("Close with await using"),
    p(
      "`await using` closes the session when the enclosing block ends, whether the block returns or throws. Use it whenever a session's lifetime fits one block, such as one request or one call.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      export async function transcribeUpload(audio: Uint8Array) {
        await using session = await createSession(deepgram());
        const result = await session.transcribe(audio);
        return result.text;
      } // the session closes here, even if transcribe throws
    `),
    p("Without it, an error can skip your cleanup and leave the provider connection open."),
    h2("Close by hand"),
    p(
      "When a session outlives one block, for example when you keep it in a map between requests, call `session.close()`. It is idempotent: calling it twice, or after a timeout already closed the session, does nothing.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      const calls = new Map();

      const session = await createSession(openai(), { key: "caller:+15551234567" });
      calls.set(session.key, session);

      // later, when the call ends
      await session.close();
      calls.delete(session.key);
    `),
    note(
      "Node 22",
      "`await using` needs Node 24, Bun, or `npx tsx`. On Node 22 without tsx, call `session.close()` in a `finally` block instead.",
    ),
    h2("Timeouts"),
    p("Two options close a session for you, so a session you forgot doesn't stay open:"),
    table(
      ["Option", "Closes the session"],
      [
        ["`timeoutMs`", "After this long in total, whatever is happening."],
        ["`idleTimeoutMs`", "After this long with no audio in or out."],
      ],
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      await using session = await createSession(openai(), {
        timeoutMs: 30 * 60_000, // never longer than 30 minutes
        idleTimeoutMs: 2 * 60_000, // or after 2 minutes without audio
      });
    `),
    p(
      "`timeoutMs` is a hard limit, for a call left on hold or a loop that never ends. `idleTimeoutMs` ends a session whose caller has gone quiet. Set both on long-lived sessions.",
    ),
    h2("The close event"),
    p(
      "`close` fires once, whichever way the session closed: `await using`, `close()`, a timeout, or the transport hanging up.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { idleTimeoutMs: 60_000 });

      session.on("close", () => {
        console.log(\`session \${session.id} closed\`, session.usage());
      });
    `),
    p(
      "Use it to record usage, update your own call records, or remove the session from a map. Failures are reported separately, on the `error` event.",
    ),
    h2("In-flight speech and the closed error"),
    p("Closing a session stops it right away. It doesn't wait for speech to finish."),
    ul(
      "Speech that is still playing stops, as if you called `session.interrupt()`.",
      "A `Speech` you are awaiting or iterating rejects with `VoiceError` code `closed`.",
      "`listen` loops end, and `converse` resolves.",
      "Any later call, such as `speak` or `transcribe`, throws `VoiceError` with code `closed`.",
    ),
    p(
      "To make sure the caller hears a last sentence, await it before the session closes. Treat `closed` as the normal end of a call, not a failure:",
    ),
    ts(`
      import { createSession, VoiceError } from "voiceai-sdk";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession(elevenlabs());

      try {
        await session.say\`Thanks for calling. Goodbye.\`;
      } catch (err) {
        if (!(err instanceof VoiceError && err.code === "closed")) throw err;
      }
    `),
    h2("Next steps"),
    ul(
      "[Clean up sessions](/docs/guides/cleanup): patterns for servers that hold many sessions.",
      "[Errors](/docs/reference/errors): every `VoiceError` code.",
      "[Sessions and keys](/docs/concepts/sessions-and-keys): find a live session again by id or key.",
    ),
  ],
};

export const conceptPages: DocPage[] = [howItWorks, sessionsAndKeys, speechToText, textToSpeech, audioStreaming, lifecycle];
