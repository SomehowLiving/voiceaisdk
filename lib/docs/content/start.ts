import { type DocPage, cards, code, h2, note, p, sh, table, tip, ts, ul, warn } from "../blocks";

const overview: DocPage = {
  slug: "",
  title: "Overview",
  description:
    "One TypeScript API for voice agents. Each stage of the conversation can run on the user's device, on your server, or in the cloud.",
  metaTitle: "VoiceAI SDK",
  blocks: [
    note(
      "Developer preview",
      "The SDK works and is tested, but it is not on npm yet and the API can still change. `voiceai-sdk` is a working name. [What is not built yet](/docs/reference/roadmap) lists the gaps.",
    ),
    p(
      "VoiceAI SDK gives your code a voice session. A session turns speech into text, turns text into speech, and runs the back-and-forth of a spoken conversation, including the caller talking over the reply.",
    ),
    p(
      "A conversation has three stages: noticing that someone is speaking, turning speech into text, and turning the answer into speech. You choose where each one runs, and you can list fallbacks. If the cloud is unreachable, the session moves to the next choice and tells you.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { device } from "voiceai-sdk/device";

      await using session = await createSession({
        vad: device.silero(), // always local
        stt: [deepgram(), device.moonshine()], // cloud first, then local
        tts: [deepgram(), device.kokoro()],
      });

      const { audio } = await session.speak("Your table is booked for eight.");
      console.log(audio.length, session.placement.tts?.provider);
    `),
    h2("Start here"),
    cards(2, [
      { title: "Install", text: "Build the package from source and add it to your project.", href: "/docs/getting-started/installation", icon: "package" },
      { title: "Quickstart", text: "Run a session in memory with no account, then with real speech.", href: "/docs/getting-started/quickstart", icon: "rocket" },
      { title: "Choose where speech runs", text: "Device, server or cloud, and what each one costs you.", href: "/docs/getting-started/choose-a-provider", icon: "route" },
      { title: "Compare providers", text: "What each provider can do, side by side.", href: "/docs/providers", icon: "table" },
    ]),
    h2("What you can build"),
    cards(2, [
      { title: "Give your agent a voice", text: "Connect a language model to a session so it can listen, answer and be interrupted.", href: "/docs/guides/give-your-agent-a-voice", icon: "bot" },
      { title: "Build a phone agent", text: "Answer a phone call over Twilio and hold a conversation on it.", href: "/docs/guides/build-a-phone-agent", icon: "phone" },
      { title: "Run without the cloud", text: "Whisper, Moonshine, Kokoro and Silero on your own server, with the network off.", href: "/docs/guides/run-offline", icon: "hard-drive" },
      { title: "Interruptions and barge-in", text: "Stop speaking when the caller talks, and remember what they heard.", href: "/docs/guides/interruptions", icon: "audio-lines" },
    ]),
    h2("Providers"),
    cards(3, [
      { title: "Deepgram", text: "Cloud speech-to-text and text-to-speech, both streaming.", href: "/docs/providers/deepgram", mark: "deepgram" },
      { title: "ElevenLabs", text: "Cloud speech in both directions, in more than 90 languages.", href: "/docs/providers/elevenlabs", mark: "elevenlabs" },
      { title: "Cartesia", text: "Cloud speech in both directions, in 44 languages.", href: "/docs/providers/cartesia", mark: "cartesia" },
      { title: "AssemblyAI", text: "Cloud speech in both directions, in the US or the EU.", href: "/docs/providers/assemblyai", mark: "assemblyai" },
      { title: "OpenAI", text: "Cloud speech-to-text, live or for recordings.", href: "/docs/providers/openai", mark: "openai" },
      { title: "Groq", text: "Whisper in the cloud, one turn at a time.", href: "/docs/providers/groq", mark: "groq" },
      { title: "Sarvam", text: "Cloud speech in both directions for Hindi and other Indian languages.", href: "/docs/providers/sarvam", mark: "sarvam" },
      { title: "Whisper and Moonshine", text: "Speech-to-text that runs on your own hardware.", href: "/docs/providers/whisper", mark: "whisper" },
      { title: "Kokoro", text: "Text-to-speech that runs on your own hardware.", href: "/docs/providers/kokoro", mark: "kokoro" },
      { title: "Silero", text: "Tells speech from noise, so turns start and end in the right place.", href: "/docs/providers/silero", mark: "silero" },
      { title: "Mock", text: "An in-process fake for unit tests.", href: "/docs/providers/mock", icon: "memory-stick" },
      { title: "Write a provider", text: "Adapt any other speech service to the same API.", href: "/docs/providers/custom", icon: "plug" },
    ]),
    h2("How it behaves"),
    ul(
      "**Your keys, no middleman.** The SDK calls the provider with your credentials. No audio passes through a VoiceAI server.",
      "**It never quietly ignores an option.** A voice, language or format a provider can't deliver fails with `unsupported`.",
      "**Silence is a result.** Audio without speech resolves with `ok: false` and a reason. The SDK throws only when a provider or the session fails.",
      "**It remembers what was heard, not what was sent.** When a caller interrupts, the history keeps only the part of the reply that played.",
    ),
  ],
};

const installation: DocPage = {
  slug: "getting-started/installation",
  title: "Install",
  description: "Build the package from source, add it to a Node or Bun project, and install the extra packages that on-device models need.",
  blocks: [
    p(
      "The SDK is one package with no dependencies of its own. It is ESM only and needs Node 22 or later, or Bun. It also runs in browsers.",
    ),
    h2("Build the package"),
    p("It is not on npm yet, so build a tarball from the repository and install that:"),
    sh(`
      git clone https://github.com/SomehowLiving/voiceaisdk
      cd voiceaisdk
      npm install
      npm run build -w voiceai-sdk
      npm pack -w voiceai-sdk --pack-destination ../your-app
    `),
    sh(`
      cd ../your-app
      npm install ./voiceai-sdk-0.1.0-dev.0.tgz
    `),
    warn(
      "Don't install it by name",
      "`npm install voiceai-sdk` will not give you this package. Until it is published, anything on npm under that name is someone else's.",
    ),
    h2("Packages for on-device models"),
    p("Cloud providers and the mock need nothing else. Models that run on your own hardware use optional packages, which the SDK loads only when you use them:"),
    table(
      ["You use", "Install on a server", "Install in a browser app"],
      [
        ["`device.silero()`", "`onnxruntime-node`", "`onnxruntime-web`"],
        ["`device.whisper()`, `device.moonshine()`", "`@huggingface/transformers`", "`@huggingface/transformers`"],
        ["`device.kokoro()`", "`kokoro-js`", "`kokoro-js`"],
      ],
    ),
    p("To use all of them together on a server, install versions that share one copy of ONNX Runtime:"),
    sh(`
      npm install @huggingface/transformers@3 kokoro-js onnxruntime-node@1.21.0
    `),
    note(
      "Why these versions",
      "`kokoro-js` 1.2 needs Transformers.js 3, which uses `onnxruntime-node` 1.21.0. Installing the latest of each gives you three copies of a runtime of about 100 MB.",
    ),
    h2("Set your keys"),
    p("`deepgram()` reads `DEEPGRAM_API_KEY` from the environment, or takes `apiKey`. The other cloud providers do the same with a variable named after them, such as `ELEVENLABS_API_KEY`. On-device models and the mock need no key."),
    code("bash", `
      # .env
      DEEPGRAM_API_KEY=...
    `),
    warn(undefined, "Keep keys on the server. A browser bundle that contains a key gives it to every visitor. See [Security](/docs/reference/security)."),
    p("Then check what is ready:"),
    sh(`
      npx voiceai-sdk doctor
    `),
    h2("Run the examples"),
    p(
      'These docs use top-level `await` and `await using`. Set `"type": "module"` in package.json. Node runs `await using` natively from version 24; on Node 22, use `npx tsx`.',
    ),
    h2("Next steps"),
    ul(
      "[Quickstart](/docs/getting-started/quickstart): a session in memory, then with real speech.",
      "[Choose where speech runs](/docs/getting-started/choose-a-provider): device, server or cloud.",
    ),
  ],
};

const quickstart: DocPage = {
  slug: "getting-started/quickstart",
  title: "Quickstart",
  description: "Run a session in memory with no account, transcribe and speak with a real provider, then hold a conversation.",
  blocks: [
    p("This page runs the same API three ways: in memory, with a real provider, and as a live conversation. [Install](/docs/getting-started/installation) the package first."),
    h2("1. Run a session in memory"),
    p("The `mock()` provider runs inside your process. It has no network and needs no account, so it is the quickest way to see the API."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using session = await createSession(mock());

      const heard = await session.transcribe(mock.audio("hello from the session"));
      const spoken = await session.speak("Hi there. How can I help?");

      console.log(heard.ok, heard.text, spoken.durationMs);
    `),
    p("You see `true`, the text, and how long the reply would play. Three things to notice:"),
    ul(
      "`await using` closes the session when the block ends, even if your code throws.",
      "`transcribe` resolves with a result. Audio with no speech sets `ok: false` and a `reason`; it does not throw.",
      "`speak` returns audio you can await in one piece or iterate chunk by chunk.",
    ),
    p("The mock only understands audio made with `mock.audio()`. For real speech, use a real provider."),
    h2("2. Use real speech"),
    p("Set `DEEPGRAM_API_KEY`, then change the provider. Everything after `createSession` stays the same."),
    ts(`
      import { readFile, writeFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { language: "en" });

      const heard = await session.transcribe(await readFile("hello.wav"));
      console.log(heard.text);

      const reply = await session.speak(\`You said: \${heard.text}\`, { format: "wav" });
      await writeFile("reply.wav", reply.audio);
    `),
    p("No account? Use `device.moonshine()` and `device.kokoro()` instead. They download their models the first time. See [Run without the cloud](/docs/guides/run-offline)."),
    h2("3. Hold a conversation"),
    p("Connect audio to the session and pass `converse` a function from what the caller said to what to say back. This server talks to a browser over a WebSocket:"),
    ts(`
      import { WebSocketServer } from "ws";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { webSocketAudio } from "voiceai-sdk/ws";

      new WebSocketServer({ port: 8080 }).on("connection", async (socket) => {
        await using session = await createSession(deepgram(), { language: "en" });
        session.connect(webSocketAudio(socket));

        await session.say\`Hi, I'm listening.\`;
        await session.converse((text) => \`You said: \${text}\`);
      });
    `),
    p("In the page, one call opens the microphone and plays the replies:"),
    ts(`
      import { connectAudioSocket } from "voiceai-sdk/browser";

      const call = await connectAudioSocket("ws://localhost:8080");
      // Later: await call.close();
    `),
    p("Each time you stop talking, the session answers. When the page closes the socket, `converse` resolves and the session closes."),
    h2("Or talk to it right now"),
    p("Put a key in `.env.local`, then run one command and open http://localhost:4010. No code needed. See [Commands](/docs/reference/commands)."),
    sh(`
      npx voiceai-sdk talk
    `),
    h2("Next steps"),
    ul(
      "[Give your agent a voice](/docs/guides/give-your-agent-a-voice): put a language model in the middle, and let the SDK pick the providers.",
      "[Placement and fallback](/docs/concepts/placement-and-fallback): what happens when a provider fails.",
      "[Test with mock()](/docs/guides/testing-with-mock): run conversations in CI.",
    ),
  ],
};

const choose: DocPage = {
  slug: "getting-started/choose-a-provider",
  title: "Choose where speech runs",
  description: "Pick a place for each stage: on the user's device, on your own server, or at a cloud provider.",
  blocks: [
    p(
      "Every provider runs behind the same session API, so the choice is about where the audio goes and what does the work. You can choose differently for each stage and change your mind by changing one line.",
    ),
    h2("The three places"),
    table(
      ["Place", "Good for", "Watch out for"],
      [
        ["**Cloud** ([seven services](/docs/providers))", "The best accuracy in our tests, streaming in both directions, no load on your hardware", "Needs a key and a network. Audio leaves your systems."],
        ["**Your server** ([Whisper, Moonshine](/docs/providers/whisper), [Kokoro](/docs/providers/kokoro))", "Audio stays with you. No per-minute bill. Works offline.", "Needs CPU. Speech generation was slower than real time on our test laptop."],
        ["**The user's device** (the same models, in a browser)", "Audio never leaves the page", "First visit downloads the models. Not tested in a browser yet."],
      ],
    ),
    p("[Benchmarks](/docs/reference/benchmarks) has the numbers behind this table and how we measured them."),
    h2("Start from your app"),
    table(
      ["If you are building", "Start with"],
      [
        ["A phone or voice agent", "`deepgram()` for both directions, with `device.silero()` for turn detection"],
        ["Something that must keep working offline", "`[deepgram(), device.moonshine()]`, so it falls back when the network goes"],
        ["Something that must not send audio out", "`device.moonshine()` and `device.kokoro()`"],
        ["An agent that speaks Hindi or another Indian language", "[`sarvam()`](/docs/providers/sarvam) or [`cartesia()`](/docs/providers/cartesia) with `language` set"],
        ["Transcripts in languages other than English", "`deepgram()`, or `device.whisper()` with `language` set"],
        ["Tests and CI", "`mock()`"],
      ],
    ),
    h2("Mix stages"),
    p("Pass a provider per stage instead of one for everything. A list is tried in order."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { device } from "voiceai-sdk/device";

      await using session = await createSession({
        vad: device.silero(),
        stt: device.moonshine(), // speech is transcribed here
        tts: deepgram(), // only the reply text goes to the cloud
      });
    `),
    tip(undefined, "In this setup the caller's voice never leaves your server. Only the text of the reply does."),
    h2("Next steps"),
    ul(
      "[Compare providers](/docs/providers): what each one can do.",
      "[Placement and fallback](/docs/concepts/placement-and-fallback): how the session picks and switches.",
    ),
  ],
};

export const startPages: DocPage[] = [overview, installation, quickstart, choose];
