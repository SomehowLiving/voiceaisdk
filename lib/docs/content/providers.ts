import { type DocPage, h2, note, p, sh, table, ts, ul, warn } from "../blocks";
import { PROVIDER_HEAD, PROVIDER_ROWS } from "../provider-table";

const section = "Providers";

const compare: DocPage = {
  slug: "providers",
  title: "Compare providers",
  description: "The providers that ship with the SDK, what each stage they cover, and what each one can do.",
  section,
  blocks: [
    p("A provider does the work of one or more stages: detecting speech, transcribing it, or speaking. Every provider here is tested with the same [conformance suite](/docs/providers/custom)."),
    h2("What ships today"),
    table(PROVIDER_HEAD, PROVIDER_ROWS),
    p("This table is generated from the adapters. \"Live text\" means partial transcripts while the caller talks, and \"Voices\" that you can choose one. \"At pauses\" means that the provider only takes finished clips, so the session cuts the audio when the caller pauses and you get final transcripts without partial ones."),
    p("[Silero](/docs/providers/silero) detects speech, and [`mock()`](/docs/providers/mock) stands in for all of them in tests."),
    h2("Swap one for another"),
    p("Only the import and the name change. Every cloud provider reads its key from its own environment variable:"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { cartesia } from "voiceai-sdk/cartesia";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      // Tried in order. If ElevenLabs fails in the middle of a stream, Cartesia hears what was not transcribed yet.
      await using session = await createSession({
        stt: [elevenlabs(), cartesia()],
        tts: [cartesia(), elevenlabs()],
      });
    `),
    h2("Languages"),
    table(
      ["", "Understands", "Speaks"],
      [
        ["Deepgram", "Depends on the model", "English, Spanish, German, French, Italian, Dutch, Japanese"],
        ["ElevenLabs", "More than 90 languages", "More than 90 languages"],
        ["Cartesia", "44 languages, 11 of them spoken in India", "44 languages, 11 of them spoken in India"],
        ["AssemblyAI", "32 languages, including Hindi, Marathi and Urdu", "25 languages, including Hindi and Urdu"],
        ["OpenAI", "Many", "–"],
        ["Groq", "Many (Whisper)", "English, Arabic"],
        ["Sarvam", "22 Indian languages, English", "10 Indian languages, English"],
        ["Moonshine", "English", "–"],
        ["Whisper", "Many. Set `language`", "–"],
        ["Kokoro", "–", "English"],
      ],
    ),
    p("The counts for cloud services are what they publish. We tried English and Hindi with ElevenLabs, Cartesia, AssemblyAI and Groq; [Benchmarks](/docs/reference/benchmarks) says how."),
    h2("Differences to know"),
    table(
      ["", "Speed of speech", "Speaker labels", "Works from a browser"],
      [
        ["Deepgram", "Fixed", "With `diarize: true`", "With `accessToken`"],
        ["ElevenLabs", "0.7 to 1.2", "No", "No"],
        ["Cartesia", "0.6 to 1.5", "No", "No"],
        ["AssemblyAI", "Fixed", "No", "No"],
        ["OpenAI", "–", "No", "No"],
        ["Groq", "Fixed", "No", "No"],
        ["Sarvam", "0.5 to 2", "No", "No"],
        ["Kokoro", "Adjustable", "–", "Yes"],
      ],
    ),
    p("Where it says no, run the session on your server and connect the page [over a WebSocket](/docs/integrations/websocket). Your key stays on the server that way."),
    p("Read the flags for the providers in use from `session.capabilities`. They can change after a fallback."),
    h2("Not available yet"),
    p("There is no adapter for Google Cloud, Azure, AWS or OpenRouter. [What is not built yet](/docs/reference/roadmap) tracks this. To use one now, [write a provider](/docs/providers/custom); it is a few functions."),
  ],
};

const deepgram: DocPage = {
  slug: "providers/deepgram",
  title: "Deepgram",
  description: "Cloud speech-to-text and text-to-speech over Deepgram's own HTTP and WebSocket APIs.",
  section,
  blocks: [
    p("`deepgram()` covers both directions with one key. Transcripts stream in while the caller talks, and speech streams out while it is generated."),
    h2("Set it up"),
    p("Set `DEEPGRAM_API_KEY` on your server. There is nothing else to install."),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { language: "en" });

      const result = await session.transcribe(await readFile("call.wav"));
      for (const word of result.words) console.log(word.startMs, word.text, word.confidence);
    `),
    h2("Options"),
    table(
      ["Option", "Default", "What it does"],
      [
        ["`apiKey`", "`DEEPGRAM_API_KEY`", "Your key. Server only."],
        ["`accessToken`", "–", "A function that returns a short-lived token, for browsers."],
        ["`model`", "`nova-3`", "Speech-to-text model."],
        ["`voice`", "Follows `language`", "Voice when neither the session nor `speak` sets one."],
        ["`endpointingMs`", "`300`", "Silence after which `listen` ends an utterance."],
        ["`diarize`", "`false`", "Label speakers."],
        ["`timeoutMs`", "`10000`", "How long Deepgram may go without answering before the call fails with `timeout`. `transcribe` gets the length of its audio on top."],
        ["`baseUrl`", "`https://api.deepgram.com`", "For a regional or self-hosted endpoint."],
      ],
    ),
    h2("Stream a transcript"),
    ts(`
      import { createReadStream } from "node:fs";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram({ diarize: true }), { sampleRate: 16000 });

      for await (const t of session.listen(createReadStream("meeting.pcm"))) {
        if (t.type === "final") console.log(t.speaker, t.text);
      }
    `),
    h2("Pick a voice"),
    p("Without `voice`, the session's `language` picks one, and `en` is used when no language is set. Deepgram speaks English, Spanish, German, French, Italian, Dutch and Japanese. For any other language, `speak` fails with `unsupported`, even when `transcribe` works."),
    ts(`
      import { createSession, listVoices } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      const voices = await listVoices(deepgram());
      const british = voices.find((v) => v.language === "en-GB");

      await using session = await createSession(deepgram(), { voice: british?.id });
      await session.speak("Good afternoon.");
    `),
    h2("Use it from a browser"),
    p("Never send your key to a browser. Create a short-lived token on your server and hand that over:"),
    ts(`
      import { deepgramToken } from "voiceai-sdk/deepgram";

      export async function GET() {
        const { accessToken } = await deepgramToken({ ttlSeconds: 60 });
        return Response.json({ accessToken });
      }
    `),
    ts(`
      import { deepgram } from "voiceai-sdk/deepgram";

      const provider = deepgram({
        accessToken: async () => (await (await fetch("/api/voice-token")).json()).accessToken,
      });
    `),
    note(undefined, "Deepgram only lets keys with enough permission create tokens. Others get an `auth` error with status 403. We have not been able to test this path end to end."),
    h2("Good to know"),
    ul(
      "`speed` is refused with `unsupported`. The adapter does not offer it.",
      "Without a key, or when the browser is offline, the provider reports itself unavailable and a fallback list moves on.",
      "On a stalled connection, a fallback list moves on after `timeoutMs`. For live calls, 4000 or so keeps the silence short.",
      "A request dropped by the network is retried once. A rejected key is reported as `auth`, also on streams.",
    ),
  ],
};

const elevenlabs: DocPage = {
  slug: "providers/elevenlabs",
  title: "ElevenLabs",
  description: "Cloud speech-to-text and text-to-speech in more than 90 languages.",
  section,
  blocks: [
    p("`elevenlabs()` covers both directions with one key. Transcripts stream in while the caller talks, and speech streams out while it is generated."),
    h2("Set it up"),
    p("Set `ELEVENLABS_API_KEY` on your server. There is nothing else to install."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession(elevenlabs(), { language: "en" });

      const { audio } = await session.speak("Your table is booked for seven.", { format: "wav" });
      console.log((await session.transcribe(audio)).text);
    `),
    h2("Options"),
    table(
      ["Option", "Default", "What it does"],
      [
        ["`apiKey`", "`ELEVENLABS_API_KEY`", "Your key. Server only."],
        ["`model`", "`scribe_v3`", "Speech-to-text model for finished clips."],
        ["`liveModel`", "`scribe_v3_live`", "Speech-to-text model for `listen` and conversations."],
        ["`voiceModel`", "`eleven_v4_turbo`", "Text-to-speech model."],
        ["`voice`", "Talia", "Voice id when neither the session nor `speak` sets one."],
        ["`keyterms`", "–", "Up to 100 names or terms to listen for. ElevenLabs charges 20% more for these transcripts."],
        ["`endpointingMs`", "`300`", "Silence after which `listen` ends an utterance, from 192 to 3000."],
        ["`baseUrl`", "`https://api.elevenlabs.io`", "For a regional endpoint or a proxy."],
        ["`timeoutMs`", "`10000`", "How long ElevenLabs may go without answering before the call fails with `timeout`. `transcribe` gets the length of its audio on top."],
      ],
    ),
    h2("Good to know"),
    ul(
      "**The default voice needs a paid ElevenLabs plan.** On a free plan, `speak` fails with status 402 until you set a `voice` that your account may use.",
      "**Check older voice ids.** ElevenLabs removes its \"default\" voices, such as Sarah and George, on 31 December 2026. It publishes a replacement for each.",
      "`speed` works from 0.7 to 1.2. Other values are refused with `unsupported`.",
      "`listVoices` needs a key with the `voices_read` permission.",
      "**Keep it on your server.** The adapter only takes your real key, so a page should connect to your server [over a WebSocket](/docs/integrations/websocket).",
    ),
  ],
};

const cartesia: DocPage = {
  slug: "providers/cartesia",
  title: "Cartesia",
  description: "Cloud speech-to-text and text-to-speech in 44 languages, with a voice picked for each.",
  section,
  blocks: [
    p("`cartesia()` covers both directions with one key. Transcripts stream in while the caller talks, and speech streams out while it is generated."),
    h2("Set it up"),
    p("Set `CARTESIA_API_KEY` on your server. There is nothing else to install."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { cartesia } from "voiceai-sdk/cartesia";

      await using session = await createSession(cartesia(), { language: "hi" });

      const { audio } = await session.speak("आपकी टेबल सात बजे के लिए बुक है।", { format: "wav" });
      console.log((await session.transcribe(audio)).text);
    `),
    h2("Options"),
    table(
      ["Option", "Default", "What it does"],
      [
        ["`apiKey`", "`CARTESIA_API_KEY`", "Your key. Server only."],
        ["`model`", "`ink-whisper`", "Speech-to-text model for finished clips. With several languages, `liveModel` hears them by default, because `ink-whisper` can write Hindi as English. That takes a few seconds longer."],
        ["`liveModel`", "Follows `language`", "Speech-to-text model for `listen` and conversations. See below."],
        ["`voiceModel`", "`sonic-3.6`", "Text-to-speech model."],
        ["`voice`", "Follows `language`", "Voice id for every language."],
        ["`keyterms`", "–", "Names or terms to listen for in `listen`."],
        ["`baseUrl`", "`https://api.cartesia.ai`", "For a proxy."],
        ["`timeoutMs`", "`10000`", "How long Cartesia may go without answering before the call fails with `timeout`. `transcribe` gets the length of its audio on top."],
      ],
    ),
    h2("Good to know"),
    ul(
      "**Live transcripts use one of two models.** `ink-2` hears English, French, Hindi, Japanese and Spanish, and is used when no language is set. Other languages use `ink-preview`, which Cartesia may change without notice.",
      "`ink-2` gives no word times. The times of its transcripts are when they arrived.",
      "It speaks Croatian but cannot transcribe it live, and hears Cantonese but cannot speak it.",
      "In Bulgarian, Norwegian, Kannada, Malayalam and Marathi, the default voice is an English one, because Cartesia has none made for them.",
      "`speed` works from 0.6 to 1.5. Other values are refused with `unsupported`.",
      "Cartesia decides when an utterance ends, so there is no `endpointingMs`.",
      "**Keep it on your server.** The adapter only takes your real key, so a page should connect to your server [over a WebSocket](/docs/integrations/websocket).",
    ),
  ],
};

const assemblyai: DocPage = {
  slug: "providers/assemblyai",
  title: "AssemblyAI",
  description: "Cloud speech-to-text in 32 languages and text-to-speech in 25.",
  section,
  blocks: [
    p("`assemblyai()` covers both directions with one key. Transcripts stream in while the caller talks, and speech streams out while it is generated."),
    h2("Set it up"),
    p("Set `ASSEMBLYAI_API_KEY` on your server. There is nothing else to install."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { assemblyai } from "voiceai-sdk/assemblyai";

      await using session = await createSession(assemblyai(), { language: "en" });

      const { audio } = await session.speak("Your table is booked for seven.", { format: "wav" });
      console.log((await session.transcribe(audio)).text);
    `),
    h2("Options"),
    table(
      ["Option", "Default", "What it does"],
      [
        ["`apiKey`", "`ASSEMBLYAI_API_KEY`", "Your key. Server only."],
        ["`model`", "`universal-3-6-pro`", "Speech-to-text model for finished clips."],
        ["`liveModel`", "`assemblyai-stt-3-7-realtime-agent`", "Speech-to-text model for `listen` and conversations."],
        ["`voice`", "Follows `language`", "Voice id when neither the session nor `speak` sets one."],
        ["`keyterms`", "–", "Up to 100 names or terms to listen for."],
        ["`endpointingMs`", "AssemblyAI's own", "Silence after which `listen` always ends an utterance. It ends finished sentences sooner."],
        ["`voiceFocus`", "Off", "Follow the main speaker in `listen` and conversations, and leave out other voices and noise. `near-field` suits headsets and phones, `far-field` laptops and rooms."],
        ["`voiceFocusThreshold`", "`0.5`", "How hard `voiceFocus` suppresses everything else, from 0 to 1."],
        ["`region`", "–", "`us` or `eu`, to choose where audio is processed."],
        ["`timeoutMs`", "`10000`", "How long AssemblyAI may go without answering before the call fails with `timeout`. `transcribe` gets the length of its audio on top."],
      ],
    ),
    h2("Good to know"),
    ul(
      "Clips must be between 80 ms and 20 minutes long.",
      "**`voiceFocus` helps with a second voice, but does not remove it reliably.** In a small test with generated voices, `near-field` at `0.9` left out someone 10 dB quieter than the caller in one mix, and let two stray words through when they were 5 dB quieter. It does not remember who the caller is, so someone else who talks while the caller is silent is still heard.",
      "Estonian, Galician, Marathi, Norwegian Nynorsk, Persian, Xhosa and Zulu can be transcribed but not spoken.",
      "`speed` is refused with `unsupported`, and `listVoices` is not available.",
      "**Keep it on your server.** The adapter only takes your real key, so a page should connect to your server [over a WebSocket](/docs/integrations/websocket).",
    ),
  ],
};

const openai: DocPage = {
  slug: "providers/openai",
  title: "OpenAI",
  description: "Cloud speech-to-text for finished clips and live audio.",
  section,
  blocks: [
    p("`openai()` listens. Pair it with another provider that speaks."),
    h2("Set it up"),
    p("Set `OPENAI_API_KEY` on your server. There is nothing else to install."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { cartesia } from "voiceai-sdk/cartesia";
      import { openai } from "voiceai-sdk/openai";

      await using session = await createSession({ stt: openai(), tts: cartesia() }, { language: "en" });
    `),
    h2("Options"),
    table(
      ["Option", "Default", "What it does"],
      [
        ["`apiKey`", "`OPENAI_API_KEY`", "Your key. Server only."],
        ["`model`", "`gpt-transcribe`", "Model for finished clips."],
        ["`liveModel`", "`gpt-live-transcribe`", "Model for `listen` and conversations."],
        ["`keyterms`", "–", "Names or terms to listen for."],
        ["`endpointingMs`", "`500`", "Silence after which `listen` ends an utterance."],
        ["`baseUrl`", "`https://api.openai.com`", "For a proxy."],
        ["`timeoutMs`", "`10000`", "How long OpenAI may go without answering before the call fails with `timeout`. `transcribe` gets the length of its audio on top."],
      ],
    ),
    h2("Good to know"),
    ul(
      "**Not proven yet.** Its tests run against a fake service. We reached the real one, but our account had no credits, so no real transcript has come back.",
      "**It does not speak, on purpose.** OpenAI shuts down its text-to-speech models on 6 January 2027. The replacement is a conversational model, which may not say exactly what it is given.",
      "There are no word times.",
      "**Keep it on your server.** The adapter only takes your real key, so a page should connect to your server [over a WebSocket](/docs/integrations/websocket).",
    ),
  ],
};

const groq: DocPage = {
  slug: "providers/groq",
  title: "Groq",
  description: "Cloud speech-to-text with Whisper, and text-to-speech in English and Arabic.",
  section,
  blocks: [
    p("`groq()` runs Whisper in the cloud. It takes finished clips, so in a conversation each turn is transcribed when the caller pauses, without partial transcripts."),
    h2("Set it up"),
    p("Set `GROQ_API_KEY` on your server. There is nothing else to install."),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { groq } from "voiceai-sdk/groq";

      await using session = await createSession({ stt: groq() }, { language: "en" });
      console.log((await session.transcribe(await readFile("call.wav"))).text);
    `),
    h2("Options"),
    table(
      ["Option", "Default", "What it does"],
      [
        ["`apiKey`", "`GROQ_API_KEY`", "Your key. Server only."],
        ["`model`", "`whisper-large-v3-turbo`", "Speech-to-text model."],
        ["`voiceModel`", "Follows `language`", "Text-to-speech model: Orpheus for English or Arabic."],
        ["`voice`", "`hannah` or `noura`", "Voice when neither the session nor `speak` sets one."],
        ["`prompt`", "–", "Words that help with names and unusual spellings."],
        ["`baseUrl`", "`https://api.groq.com`", "For a proxy."],
        ["`timeoutMs`", "`10000`", "How long Groq may go without answering before the call fails with `timeout`. `transcribe` gets the length of its audio on top."],
      ],
    ),
    h2("Good to know"),
    ul(
      "**Accept the terms before it can speak.** Groq refuses its voices with status 400 until an admin of your account accepts the terms of the model in its console. We have not done that, so speech is only tested against a fake service.",
      "Groq speaks at most 200 characters per request, so longer sentences are sent in parts.",
      "`speed` is refused with `unsupported`, and `listVoices` is not available.",
      "**Keep it on your server.** The adapter only takes your real key, so a page should connect to your server [over a WebSocket](/docs/integrations/websocket).",
    ),
  ],
};

const sarvam: DocPage = {
  slug: "providers/sarvam",
  title: "Sarvam",
  description: "Cloud speech-to-text and text-to-speech for Hindi, other Indian languages and Indian English.",
  section,
  blocks: [
    p("`sarvam()` covers both directions with one key. Transcripts stream in while the caller talks, and speech streams out while it is generated."),
    h2("Set it up"),
    p("Set `SARVAM_API_KEY` on your server. There is nothing else to install."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { sarvam } from "voiceai-sdk/sarvam";

      await using session = await createSession(sarvam(), { language: "hi" });

      const { audio } = await session.speak("नमस्ते, मैं आपकी कैसे मदद कर सकती हूँ?", { format: "wav" });
      console.log((await session.transcribe(audio)).text);
    `),
    h2("Languages"),
    p("Set `language` on the session, as `hi` or `hi-IN`. Each language it speaks has its own default voice:"),
    table(
      ["Language", "Code", "Default voice"],
      [
        ["Hindi", "`hi`", "`ishita_enhi_companion`"],
        ["English", "`en` or `en-IN`", "`aparna_en_companion`"],
        ["Bengali", "`bn`", "`roopa_bn_conversational`"],
        ["Gujarati", "`gu`", "`pooja_gu_conversational`"],
        ["Kannada", "`kn`", "`spoorthi_kn_customer`"],
        ["Malayalam", "`ml`", "`nimisha_ml_companion`"],
        ["Marathi", "`mr`", "`ishita_mr_conversational`"],
        ["Odia", "`od` or `or`", "`ipsita_or_customer`"],
        ["Punjabi", "`pa`", "`anand_pa_conversation`"],
        ["Tamil", "`ta`", "`nila_ta_customer`"],
        ["Telugu", "`te`", "`kavitha_te_conversation`"],
      ],
    ),
    p("It also understands Assamese, Bodo, Dogri, Kashmiri, Konkani, Maithili, Manipuri, Nepali, Sanskrit, Santali, Sindhi and Urdu, but this adapter does not speak them. There `speak` fails with `unsupported`."),
    p("Without `language`, Sarvam detects what the caller speaks, and the script of the reply decides how it is read. Set it when you know it: a live stream sometimes wrote detected Hindi and Tamil in Latin letters in our tests, and Marathi shares its script with Hindi."),
    h2("Options"),
    table(
      ["Option", "Default", "What it does"],
      [
        ["`apiKey`", "`SARVAM_API_KEY`", "Your key. Server only."],
        ["`model`", "`saaras:v4`", "Speech-to-text model."],
        ["`voiceModel`", "`bulbul:v4-flash`", "Text-to-speech model. Another model uses its own default voice, unless you set one."],
        ["`voice`", "Follows `language`", "Voice when neither the session nor `speak` sets one."],
        ["`keyterms`", "–", "Up to 50 names or terms to listen for."],
        ["`endpointingMs`", "`300`", "Silence after which `listen` ends an utterance."],
        ["`timeoutMs`", "`10000`", "How long Sarvam may go without answering before the call fails with `timeout`. `transcribe` gets the length of its audio on top."],
        ["`baseUrl`", "`https://api.sarvam.ai`", "For a proxy."],
      ],
    ),
    h2("Good to know"),
    ul(
      "**Keep it on your server.** The adapter only takes your real key, so a page should connect to your server [over a WebSocket](/docs/integrations/websocket).",
      "**No on-device voice speaks these languages yet.** For Hindi, `device.whisper()` can back up the listening, but nothing here can back up the speaking.",
      "`speed` works from 0.5 to 2. Other values are refused with `unsupported`.",
      "`listVoices` is not available for Sarvam. Use the voice ids from its own documentation.",
      "Audio over 30 seconds is split at pauses, because Sarvam takes no more in one request.",
      "Words have times but no `confidence`.",
    ),
  ],
};

const whisper: DocPage = {
  slug: "providers/whisper",
  title: "Whisper and Moonshine",
  description: "Speech-to-text that runs on your own hardware through Transformers.js, with no key and no network once the model is downloaded.",
  section,
  blocks: [
    p("Both turn a finished stretch of speech into text. In a conversation the session cuts the audio at pauses and hands each turn over, so you get final transcripts but no partial ones."),
    h2("Which one"),
    table(
      ["", "`device.moonshine()`", "`device.whisper()`"],
      [
        ["Languages", "English", "Many"],
        ["Word errors in our test (q8)", "7.7%", "11.7%"],
        ["Work per second of audio (laptop CPU, q8)", "0.11 s", "0.28 s"],
        ["Download at `q8`", "67 MB", "80 MB"],
        ["Default model", "`onnx-community/moonshine-base-ONNX`", "`onnx-community/whisper-base`"],
      ],
    ),
    p("For English, start with Moonshine. [Benchmarks](/docs/reference/benchmarks) explains the numbers."),
    h2("Set it up"),
    sh(`
      npm install @huggingface/transformers@3
    `),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { device } from "voiceai-sdk/device";

      const stt = device.moonshine({ dtype: "q8", cacheDir: "/var/models" });
      await stt.ext.preload(); // download and load now, not on the first caller

      await using session = await createSession(stt);
      console.log((await session.transcribe(await readFile("memo.wav"))).text);
    `),
    h2("Options"),
    table(
      ["Option", "Default", "What it does"],
      [
        ["`model`", "See above", "Any Hugging Face speech model with ONNX weights."],
        ["`dtype`", "Chosen by Transformers.js", "Weight precision. `\"q8\"` is the smallest that we tested."],
        ["`device`", "`auto`", "`cpu` on a server. In a browser, `webgpu` when available, else `wasm`."],
        ["`cacheDir`", "Inside `node_modules`", "Where a server keeps downloaded models."],
        ["`worker`", "`true` on a server", "Run the model in its own process. See below."],
        ["`load`", "–", "Import the package yourself, for browser bundlers."],
        ["`onProgress`", "–", "Called while the model downloads."],
      ],
    ),
    h2("It runs in its own process"),
    p("On a server, ONNX Runtime computes without letting anything else run. In the same process that would stop the session from hearing the caller, so the SDK starts a separate process for each model. An idle model does not keep your program running."),
    warn(undefined, "If a bundler packs your server code, keep `voiceai-sdk` external so the process can start. `worker: false` runs the model in your process instead, at the cost of slow interruptions."),
    h2("Good to know"),
    ul(
      "**Set `language` with Whisper.** Without it, Transformers.js assumes English.",
      "**Long recordings work.** The models read about 30 seconds at a time, so the SDK splits longer audio at pauses.",
      "**Silence is skipped.** Whisper invents words such as \"you\" for silent audio, so the SDK doesn't ask it.",
    ),
  ],
};

const kokoro: DocPage = {
  slug: "providers/kokoro",
  title: "Kokoro",
  description: "Text-to-speech that runs on your own hardware, with 28 English voices and no key.",
  section,
  blocks: [
    p("Kokoro is a small open model. The SDK runs it through `kokoro-js` and generates one sentence at a time, so a long reply starts playing before all of it exists."),
    h2("Set it up"),
    sh(`
      npm install kokoro-js
    `),
    ts(`
      import { writeFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { device } from "voiceai-sdk/device";

      const tts = device.kokoro({ voice: "bf_emma" });
      await tts.ext.preload();

      await using session = await createSession(tts);
      const { audio } = await session.speak("Good morning.", { format: "wav", speed: 0.9 });
      await writeFile("morning.wav", audio);
    `),
    h2("Options"),
    table(
      ["Option", "Default", "What it does"],
      [
        ["`voice`", "`af_heart`", "Default voice. The first letter is the accent (`a` American, `b` British), the second `f` or `m`."],
        ["`dtype`", "`q8`, or `fp32` on WebGPU", "Weight precision: `fp32`, `fp16`, `q8`, `q4` or `q4f16`."],
        ["`device`", "`auto`", "`cpu` on a server. In a browser, `webgpu` when available, else `wasm`."],
        ["`cacheDir`", "Inside `node_modules`", "Where a server keeps the model. Needs `kokoro-js` and the SDK to share one Transformers.js."],
        ["`worker`", "`true` on a server", "Run the model in its own process, so it never delays an interruption."],
      ],
    ),
    h2("Check the speed first"),
    p("On our test laptop, `q8` took about 1.2 seconds to generate each second of speech. That is slower than it plays, so replies longer than a sentence had gaps. Measure on the machine you will use:"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { device } from "voiceai-sdk/device";

      await using session = await createSession(device.kokoro());
      await session.speak("Warm up.");

      const started = performance.now();
      const { durationMs } = await session.speak("We have space at six and at eight, and the terrace is open.");
      console.log("seconds of work per second of speech:", (performance.now() - started) / durationMs);
    `),
    p("Below 1 keeps up with playback. Above 1, use shorter replies, faster hardware, or `[deepgram(), device.kokoro()]`."),
  ],
};

const silero: DocPage = {
  slug: "providers/silero",
  title: "Silero",
  description: "A small model that tells speech from other sounds, so turns start and end in the right place.",
  section,
  blocks: [
    p("Every conversation needs to know when the caller starts and stops talking. The SDK has a simple built-in detector that compares loudness to the background. Silero is a trained model of about 2 MB that recognizes speech itself."),
    h2("Set it up"),
    sh(`
      npm install onnxruntime-node
    `),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { device } from "voiceai-sdk/device";

      await using session = await createSession(
        { vad: device.silero(), stt: deepgram(), tts: deepgram() },
        { vad: { silenceMs: 600, minSpeechMs: 200, threshold: 0.5 } },
      );
    `),
    h2("How much it helps"),
    p("We cut 73 recordings of single sentences and short passages into turns. The ideal result is one turn each."),
    table(
      ["", "Kept as one turn", "With added noise", "False starts on 20 s of steady noise"],
      [
        ["Silero", "67 of 73", "65 of 73", "0"],
        ["Built-in detector", "64 of 73", "52 of 73", "1"],
      ],
    ),
    p("In a quiet room the built-in detector is fine. On phone calls and in public places, use Silero."),
    h2("Tune turns"),
    table(
      ["Session option", "Default", "What it does"],
      [
        ["`vad.silenceMs`", "`700`", "Silence that ends a turn. Shorter answers sooner, but cuts people off mid-thought."],
        ["`vad.minSpeechMs`", "`200`", "Speech must last this long to count, or to interrupt a reply."],
        ["`vad.unfinishedMs`", "`1500`", "Extra wait when the caller stops mid-sentence, as in \"My order number is\"."],
        ["`vad.threshold`", "`0.5`", "How sure the detector must be, from 0 to 1."],
      ],
    ),
    h2("Good to know"),
    ul(
      "The model's memory is cleared after a second of silence. Without that it drifts in long calls, and starts to notice speech late or not at all.",
      "The model downloads from a pinned address on the jsDelivr CDN. Pass `model` with a path, URL or bytes to host it yourself.",
      "Set `vad: false` in the session options to let a streaming provider such as Deepgram decide where turns end.",
      "`device.energy()` is the built-in detector as a provider, for the end of a fallback list.",
    ),
  ],
};

const mock: DocPage = {
  slug: "providers/mock",
  title: "Mock",
  description: "An in-process provider for tests and for building an app before you choose a real one.",
  section,
  blocks: [
    p("`mock()` implements every method without a network, a key or a model. It hears what you script and speaks silent audio of a plausible length."),
    h2("Script what it hears"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using session = await createSession(mock({ transcripts: ["hi", "what are your hours?"] }));

      // Without a transport, converse plays the scripted turns and then resolves.
      await session.converse((text) => (text === "hi" ? "Hello." : "We open at nine."));
      console.log(session.history);
    `),
    h2("Make audio it understands"),
    p("`mock.audio(text)` returns bytes that transcribe back to `text`. `mock.samples(text)` returns the same as 16-bit samples, for a [memory transport](/docs/integrations)."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using session = await createSession(mock());
      const result = await session.transcribe(mock.audio("book a table for two"));
      console.log(result.text); // "book a table for two"
    `),
    h2("Options"),
    table(
      ["Option", "Default", "What it does"],
      [
        ["`transcripts`", "–", "What to hear, in order."],
        ["`fail`", "–", "Fail the next call with this error code, once."],
        ["`failAlways`", "–", "Fail every call with this error code."],
        ["`available`", "`true`", "Return a reason string to act unavailable."],
        ["`latencyMs`", "`0`", "Wait before answering."],
        ["`msPerCharacter`", "`60`", "How long spoken audio lasts."],
        ["`name`, `placement`", "`mock`, `device`", "Stand in for another provider in fallback tests."],
      ],
    ),
    p("[Test with mock()](/docs/guides/testing-with-mock) shows interruptions and fallbacks in a test runner."),
  ],
};

const custom: DocPage = {
  slug: "providers/custom",
  title: "Write a provider",
  description: "Connect any speech service or model by implementing the stages it covers, then check it with the conformance suite.",
  section,
  blocks: [
    p("A provider is an object with a name, a place it runs, and one or more of `transcribe`, `listen`, `speak` and `vad`. The session handles everything else: resampling, turns, interruptions and fallback."),
    h2("Speech-to-text"),
    ts(`
      import { encodeWav } from "voiceai-sdk/audio";
      import { createProvider, VoiceError } from "voiceai-sdk/provider";

      export const acme = ({ apiKey = process.env.ACME_API_KEY } = {}) =>
        createProvider({
          name: "acme",
          placement: "cloud",
          available: () => (apiKey ? true : "no ACME_API_KEY"),

          async transcribe(audio, { signal, sampleRate }) {
            const response = await fetch("https://api.acme.example/transcribe", {
              method: "POST",
              headers: { authorization: \`Bearer \${apiKey}\` },
              body: encodeWav(audio, sampleRate) as BodyInit,
              signal,
            });
            if (!response.ok) throw new VoiceError("provider_error", { provider: "acme", status: response.status });
            return { text: (await response.json()).text };
          },
        });
    `),
    h2("Text-to-speech"),
    p("Yield 16-bit samples at `sampleRate` as they arrive. `pcmChunks` turns a stream of bytes into samples, even when a chunk ends in the middle of one."),
    ts(`
      import { createProvider, pcmChunks, responseBytes } from "voiceai-sdk/provider";

      export const acmeVoice = () =>
        createProvider({
          name: "acme-voice",
          capabilities: { streamingTts: true, voices: true },
          sampleRates: { output: [24000, 16000] },

          async *speak(text, { signal, sampleRate, voice = "ada" }) {
            const url = \`https://api.acme.example/speak?rate=\${sampleRate}&voice=\${voice}\`;
            const response = await fetch(url, { method: "POST", body: text, signal });
            yield* pcmChunks(responseBytes(response));
          },
        });
    `),
    h2("What each part does"),
    table(
      ["Field", "Needed", "What it does"],
      [
        ["`name`", "Yes", "Shown in `session.placement` and errors."],
        ["`placement`", "Defaults to `cloud`", "`device`, `server` or `cloud`."],
        ["`capabilities`", "Defaults to none", "Flags the session reports. An unset flag is `false`."],
        ["`available()`", "No", "Return `true`, or a reason to be skipped."],
        ["`sampleRates`", "No", "Rates the service accepts. The session resamples to the closest one."],
        ["`languages`", "No", "If set, other languages are refused with `unsupported`."],
        ["`turnMode`", "Defaults to `stream`", "`batch` if whole clips give better transcripts than `listen` in a conversation. Can be a function of `{ languages }`."],
        ["`transcribe(audio, ctx)`", "One of these", "A finished clip to text."],
        ["`listen(audio, ctx)`", "One of these", "A live stream to `partial` and `final` events."],
        ["`speak(text, ctx)`", "One of these", "Text to samples."],
        ["`vad(ctx)`", "One of these", "A model that scores frames from 0 to 1."],
      ],
    ),
    p("`ctx.language` is the current language of the session. When [a call may use several](/docs/guides/languages), `ctx.languages` lists them all: let the service detect the language, and return it as `language` with the transcript."),
    h2("Check it"),
    p("`conformance` runs the checks every built-in provider passes. Give it a few recordings, and it compares the transcripts too."),
    ts(`
      import { conformance } from "voiceai-sdk/provider/testing";
      import { mock } from "voiceai-sdk/mock";

      const report = await conformance(mock(), {
        audio: [{ audio: mock.audio("book a table"), text: "book a table" }],
      });
      for (const check of report.results) console.log(check.status, check.name);
    `),
    p("`audio` also accepts a folder of `.wav` files, each next to a `.txt` file with the same name. If a check fails, `conformance` throws a `ConformanceError` that lists every failure."),
    h2("Rules that matter"),
    ul(
      "**Pass `signal` on.** It aborts when the caller interrupts. A provider that ignores it keeps working on a reply nobody hears.",
      "**Refuse what you can't do.** Throw `unsupported` for an option you would otherwise ignore.",
      "**Use the right error code.** Fallback moves on for every code except `closed` and `invalid_audio`.",
    ),
  ],
};

export const providerPages: DocPage[] = [compare, deepgram, elevenlabs, cartesia, assemblyai, openai, groq, sarvam, whisper, kokoro, silero, mock, custom];
