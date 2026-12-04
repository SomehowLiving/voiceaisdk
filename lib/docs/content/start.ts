import { type DocPage, cards, h2, install, note, p, providerTabs, sh, table, tip, ts, ul, warn } from "../blocks";

const overview: DocPage = {
  slug: "",
  title: "Overview",
  description:
    "One TypeScript API for voice agents on OpenAI Realtime, Deepgram, ElevenLabs, Cartesia, and 8 more providers.",
  metaTitle: "VoiceAI SDK",
  blocks: [
    note(
      "Developer preview",
      "These docs describe the planned 1.0 API. Adapters, capabilities and examples are placeholders while the SDK is in preview. [Upgrade from 0.2](/docs/upgrade-from-0-2) lists what changes.",
    ),
    p(
      "VoiceAI SDK gives your code a voice session: a connection that turns speech into text, text into speech, and keeps a conversation going in real time. You use the same TypeScript API whether the audio is processed by Whisper on your laptop or by a cloud provider.",
    ),
    p(
      "This is the MIT-licensed `voiceai-sdk` package on npm. It ships 11 cloud provider adapters plus Local (Whisper and Piper) and Mock. [Install](/docs/getting-started/installation) lists which providers need an extra package.",
    ),
    p(
      "It is for two kinds of app. One gives an AI agent a voice: the model listens to a caller, answers, and can be interrupted. The other processes audio your users record, such as meeting notes or voice messages. Both need speech-to-text and text-to-speech you can swap without rewriting.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { local } from "voiceai-sdk/local";

      await using session = await createSession(local());

      const result = await session.transcribe(await Bun.file("hello.wav").bytes());
      console.log(result.text);
    `),
    p(
      "That opens a session, transcribes one file, prints the text, and closes the session when the block ends. Swap `local()` for `openai()`, `deepgram()`, or `azure()` and nothing else changes.",
    ),
    h2("Start here"),
    cards(2, [
      {
        title: "Install",
        text: "Add the package, and a provider's SDK for the few providers that need one.",
        href: "/docs/getting-started/installation",
        icon: "package",
      },
      {
        title: "Quickstart",
        text: "Run your first session in memory with no account, then on your machine.",
        href: "/docs/getting-started/quickstart",
        icon: "rocket",
      },
      {
        title: "Choose a provider",
        text: "Pick where speech is processed, based on what your app needs.",
        href: "/docs/getting-started/choose-a-provider",
        icon: "route",
      },
      {
        title: "Compare providers",
        text: "See which features each provider supports, side by side.",
        href: "/docs/providers",
        icon: "table",
      },
    ]),
    h2("What you can build"),
    cards(2, [
      {
        title: "Give your agent a voice",
        text: "Connect a model to a voice session so it can listen, answer and be interrupted.",
        href: "/docs/guides/give-your-agent-a-voice",
        icon: "bot",
      },
      {
        title: "Build a phone agent",
        text: "Answer a phone call over Twilio and hold a conversation on it.",
        href: "/docs/guides/build-a-phone-agent",
        icon: "phone",
      },
      {
        title: "One session per caller",
        text: "Give each caller a session that is still there when they reconnect.",
        href: "/docs/guides/per-caller-sessions",
        icon: "users",
      },
      {
        title: "Interruptions and barge-in",
        text: "Stop speaking when the caller talks, and pick up where it makes sense.",
        href: "/docs/guides/interruptions",
        icon: "audio-lines",
      },
    ]),
    h2("Providers"),
    cards(3, [
      { title: "Local", text: "Whisper and Piper on your machine. No account.", href: "/docs/providers/local", mark: "local" },
      {
        title: "OpenAI Realtime",
        text: "Speech in, speech out, in one model.",
        href: "/docs/providers/openai",
        mark: "openai",
      },
      {
        title: "Deepgram",
        text: "Streaming transcripts with word timings and speakers.",
        href: "/docs/providers/deepgram",
        mark: "deepgram",
      },
      {
        title: "ElevenLabs",
        text: "Text-to-speech in a large library of voices.",
        href: "/docs/providers/elevenlabs",
        mark: "elevenlabs",
      },
      { title: "Mock", text: "An in-process fake for unit tests.", href: "/docs/providers/mock", icon: "memory-stick" },
      {
        title: "Write a provider",
        text: "Adapt any other speech service to the same API.",
        href: "/docs/providers/custom",
        icon: "plug",
      },
    ]),
    h2("Works with your stack"),
    cards(2, [
      { title: "AI SDK", text: "Voice tools for generateText and streamText.", href: "/docs/integrations/ai-sdk", mark: "ai-sdk" },
      { title: "Mastra", text: "A tool map for a Mastra agent.", href: "/docs/integrations/mastra", mark: "mastra" },
      {
        title: "OpenAI Agents",
        text: "A tool array for the OpenAI Agents SDK.",
        href: "/docs/integrations/openai-agents",
        mark: "openai-agents",
      },
      { title: "MCP", text: "An MCP server and the voiceai-sdk mcp CLI.", href: "/docs/integrations/mcp", icon: "plug" },
      { title: "Twilio", text: "Phone calls over Twilio Media Streams.", href: "/docs/integrations/twilio", mark: "twilio" },
      { title: "LiveKit", text: "Join a LiveKit room as a participant.", href: "/docs/integrations/livekit", mark: "livekit" },
      {
        title: "CLI",
        text: "Check setup with doctor, transcribe files, and list voices.",
        href: "/docs/reference/cli",
        icon: "terminal",
      },
      { title: "All integrations", text: "Everything in one place.", href: "/docs/integrations", icon: "layout-grid" },
    ]),
    h2("How it differs"),
    ul(
      "**Your keys, no middleman.** The SDK calls each provider's API or SDK with your credentials. No audio passes through a VoiceAI server.",
      "**It never quietly ignores an option.** If you ask a provider for diarization or a sample rate it can't deliver, `createSession` fails with `unsupported` instead of returning something different from what you asked for.",
      "**Silence is a result.** A recognition that hears no speech comes back as `ok: false` with a reason. The SDK throws only when the session or the provider fails.",
      "**Sessions come back.** Give a session a key and a caller who reconnects, on any server, gets the same one with its history.",
    ),
    p(
      "The SDK does not store audio or transcripts. The provider you choose decides what is retained and for how long. See [Security](/docs/reference/security).",
    ),
  ],
};

const installation: DocPage = {
  slug: "getting-started/installation",
  title: "Install",
  description: "Add VoiceAI SDK to a Node or Bun project, and the vendor SDK for the three providers that need one.",
  blocks: [
    p(
      "VoiceAI SDK is one package. Every provider adapter ships inside it under its own subpath, so `voiceai-sdk/deepgram` and `voiceai-sdk/elevenlabs` need nothing else installed.",
    ),
    h2("Install the package"),
    install("voiceai-sdk"),
    p(
      "The package is ESM only and needs Node 22 or later, or Bun. The examples in these docs use `await using`, which Node runs natively from Node 24. On Node 22, run them with `npx tsx`.",
    ),
    h2("Provider packages"),
    p(
      "Most adapters call the provider's HTTP or WebSocket API directly. Three wrap the vendor's own SDK, which you install next to `voiceai-sdk`:",
    ),
    table(
      ["Provider", "Extra package", "Credentials"],
      [
        ["[Google Cloud](/docs/providers/google)", "`@google-cloud/speech`, `@google-cloud/text-to-speech`", "`GOOGLE_APPLICATION_CREDENTIALS`"],
        ["[Azure Speech](/docs/providers/azure)", "`microsoft-cognitiveservices-speech-sdk`", "`AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`"],
        ["[AWS](/docs/providers/aws)", "`@aws-sdk/client-transcribe-streaming`, `@aws-sdk/client-polly`", "AWS credentials, `AWS_REGION`"],
        ["[Local](/docs/providers/local)", "None. Needs `whisper-cli` and `piper` on `PATH`", "None"],
        ["Every other provider", "None", "One API key, such as `DEEPGRAM_API_KEY`"],
      ],
    ),
    p("For example, to use Azure Speech:"),
    install("voiceai-sdk", "microsoft-cognitiveservices-speech-sdk"),
    h2("Set your keys"),
    p(
      "Each adapter reads its key from the environment, or from the options you pass to its factory. Keep keys on the server. A browser bundle that imports a provider adapter would ship the key to every visitor.",
    ),
    sh(`
      # .env
      DEEPGRAM_API_KEY=dg_...
      ELEVENLABS_API_KEY=sk_...
    `),
    warn(undefined, "Never import `voiceai-sdk/<provider>` from a client component. Stream audio to your server and open the session there."),
    h2("Check your setup"),
    p("`doctor` checks your Node version, which provider keys it can see, and whether the local binaries are installed."),
    sh(`
      npx voiceai-sdk doctor
    `),
    p("It prints one line per provider and exits non-zero if a provider you configured can't connect."),
    h2("Next steps"),
    ul(
      "[Quickstart](/docs/getting-started/quickstart): run a session in memory, then on your machine.",
      "[Choose a provider](/docs/getting-started/choose-a-provider): which one fits your app.",
    ),
  ],
};

const quickstart: DocPage = {
  slug: "getting-started/quickstart",
  title: "Quickstart",
  description:
    "Run your first voice session in memory with no account and no microphone, then on your machine with Whisper, then on a cloud provider.",
  blocks: [
    p(
      "By the end of this page you have run the same code three ways: in memory with nothing installed, with Whisper and Piper on your machine, and on a cloud provider. Only the provider line changes.",
    ),
    p("Haven't installed the package yet? See [Install](/docs/getting-started/installation)."),
    p(
      'The package is ESM only, and these examples use top-level `await`, so your project has to run them as ES modules. Add `"type": "module"` to package.json, for example with `npm pkg set type=module`, or name the file `hello.mts` and run it with `npx tsx`.',
    ),
    p(
      "The examples also use `await using`, which Node runs natively only from Node 24. If Node 22 runs the file itself, it stops with `SyntaxError: Unexpected identifier 'session'`. On Node 22, run the examples with `npx tsx`.",
    ),
    h2("1. Run a session in memory"),
    p(
      "The `mock()` provider runs inside your own process. It has no network, no microphone, and needs no account, so it is the quickest way to see the API.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using session = await createSession(mock());

      const heard = await session.transcribe(mock.audio("hello from the session"));
      const spoken = await session.speak("Hi there. How can I help?");

      console.log(heard.ok, heard.text, spoken.durationMs);
    `),
    p(
      "Run it with `npx tsx hello.ts` or `bun hello.ts`. You see `true`, the text, and how long the spoken reply would play.",
    ),
    p("Three things to notice:"),
    ul(
      "`await using` closes the session when the block ends, even if your code throws.",
      "`session.transcribe` resolves with a result. Audio with no speech sets `ok: false` and a `reason`. It does not throw.",
      "`session.speak` returns audio you can await all at once or iterate chunk by chunk.",
    ),
    p(
      "Mock only understands audio made with `mock.audio`, which is why this example doesn't load a file. For real speech, use a real engine.",
    ),
    h2("2. Run it on your machine"),
    p(
      "`local()` runs whisper.cpp for speech-to-text and Piper for text-to-speech: real models, still no account. Install both and check them with `npx voiceai-sdk doctor`.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { local } from "voiceai-sdk/local";

      await using session = await createSession(local({ model: "base.en", voice: "en_US-amy-medium" }));

      const result = await session.transcribe(await Bun.file("hello.wav").bytes());
      console.log(result.ok, result.text);
    `),
    p(
      "The only change is the provider import. The first run downloads the `base.en` model, so it takes a minute. After that you see `true` and what was said in `hello.wav`.",
    ),
    h2("3. Hold a conversation"),
    p(
      "A session can also listen and answer in a loop. `session.converse` calls your handler for each finished sentence and speaks what it returns.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { local } from "voiceai-sdk/local";
      import { webSocketAudio } from "voiceai-sdk/ws";

      Bun.serve({
        port: 3000,
        fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 })),
        websocket: {
          async open(ws) {
            await using session = await createSession(local());
            session.connect(webSocketAudio(ws));

            await session.say\`Hi, I'm listening.\`;
            await session.converse(async (text) => \`You said: \${text}\`);
          },
        },
      });
    `),
    p(
      "Point any client that streams 16 kHz PCM over a WebSocket at `ws://localhost:3000`. Each time you stop talking, the session repeats what it heard. When the socket closes, `converse` resolves and the session closes with it.",
    ),
    h2("4. Move to a cloud provider"),
    p("Swap the import and the factory. Everything after `createSession` stays the same."),
    providerTabs(
      {
        id: "openai",
        label: "OpenAI Realtime",
        lang: "ts",
        code: `
          import { createSession } from "voiceai-sdk";
          import { openai } from "voiceai-sdk/openai";

          await using session = await createSession(openai());

          const result = await session.transcribe(await Bun.file("hello.wav").bytes());
          console.log(result.ok, result.text);
        `,
        note: "No extra package. Set `OPENAI_API_KEY` on your server. See [OpenAI Realtime](/docs/providers/openai).",
      },
      {
        id: "deepgram",
        label: "Deepgram",
        lang: "ts",
        code: `
          import { createSession } from "voiceai-sdk";
          import { deepgram } from "voiceai-sdk/deepgram";

          await using session = await createSession(deepgram());

          const result = await session.transcribe(await Bun.file("hello.wav").bytes());
          console.log(result.ok, result.text);
        `,
        note: "No extra package. Set `DEEPGRAM_API_KEY` on your server. See [Deepgram](/docs/providers/deepgram).",
      },
      {
        id: "azure",
        label: "Azure Speech",
        lang: "ts",
        code: `
          import { createSession } from "voiceai-sdk";
          import { azure } from "voiceai-sdk/azure";

          await using session = await createSession(azure());

          const result = await session.transcribe(await Bun.file("hello.wav").bytes());
          console.log(result.ok, result.text);
        `,
        note: "Install `microsoft-cognitiveservices-speech-sdk`. Set `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` on your server. See [Azure Speech](/docs/providers/azure).",
      },
    ),
    p("Keys stay on the server. Never import a provider in code that ships to the browser."),
    h2("Next steps"),
    ul(
      "[Choose a provider](/docs/getting-started/choose-a-provider): which one fits your app.",
      "[Give your agent a voice](/docs/guides/give-your-agent-a-voice): hand a model `speak`, `listen`, and `end_call` tools.",
      "[One session per caller](/docs/guides/per-caller-sessions): keep a session between reconnects with a key.",
    ),
  ],
};

const chooseProvider: DocPage = {
  slug: "getting-started/choose-a-provider",
  title: "Choose a provider",
  description: "Pick where speech is processed, based on whether you need speech-to-speech, streaming transcripts, or a specific voice.",
  blocks: [
    p(
      "Every provider runs the same session API, so the choice is about what happens to the audio: where it is processed, how fast the first words come back, and which voices and languages you get. You can change your mind later by changing one import.",
    ),
    h2("Start with the shape of your app"),
    table(
      ["If you are building", "Start with", "Why"],
      [
        ["A phone or voice agent that talks back", "[OpenAI Realtime](/docs/providers/openai)", "Speech in and speech out in one model, with barge-in"],
        ["An agent with your own LLM in the middle", "[Deepgram](/docs/providers/deepgram) + [ElevenLabs](/docs/providers/elevenlabs)", "Streaming transcripts in, streaming speech out, any model between"],
        ["Transcripts of recordings or meetings", "[AssemblyAI](/docs/providers/assemblyai) or [Speechmatics](/docs/providers/speechmatics)", "Word timings and speaker labels"],
        ["An app already on a cloud vendor", "[Google Cloud](/docs/providers/google), [Azure](/docs/providers/azure) or [AWS](/docs/providers/aws)", "Billing, regions and credentials you already have"],
        ["Offline or on-device work", "[Local](/docs/providers/local)", "Whisper and Piper on your machine, no account"],
        ["Unit tests and CI", "[Mock](/docs/providers/mock)", "In-process, scripted, no network"],
      ],
    ),
    h2("One provider or a pipeline"),
    p(
      "A speech-to-speech provider such as `openai()` hears and answers in one connection. Any provider that does only one direction can be combined with another in a pipeline:",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession({ stt: deepgram(), tts: elevenlabs() });
    `),
    p(
      "A pipeline gives you a model of your choice between the two halves and the voice you want. A single speech-to-speech provider has fewer moving parts. Both expose the same methods; `session.capabilities` tells you what the combination supports.",
    ),
    h2("Questions to ask"),
    ul(
      "**Does it need to talk back?** OpenAI Realtime, Deepgram, ElevenLabs, Cartesia, Rime, Local and the three cloud vendors speak. AssemblyAI, Gladia and Speechmatics only transcribe.",
      "**Do you need partial transcripts while someone speaks?** Check `streamingStt` in [Compare providers](/docs/providers).",
      "**Do you need to know who said what?** Check diarization. It depends on the provider and sometimes on the language.",
      "**Where can the audio go?** Some teams can't send audio to a third party. [Local](/docs/providers/local) keeps it on your machine.",
    ),
    tip(
      "Try two",
      "Because only the import changes, run the same test audio through two providers with [Mock](/docs/providers/mock) fixtures and compare the transcripts before you commit.",
    ),
    h2("Next steps"),
    ul(
      "[Compare providers](/docs/providers): every capability side by side.",
      "[Capabilities](/docs/reference/capabilities): what each capability flag means.",
    ),
  ],
};

const upgrade: DocPage = {
  slug: "upgrade-from-0-2",
  title: "Upgrade from 0.2",
  description: "What changed between 0.2 and 1.0, and how to move each call to the new API.",
  blocks: [
    p(
      "1.0 replaces the separate transcriber and synthesizer clients with one session, moves every provider to its own subpath, and turns failed recognitions into results instead of exceptions. Most apps upgrade by changing imports and a few call sites.",
    ),
    h2("Install 1.0"),
    install("voiceai-sdk@1"),
    p("The package is now ESM only and needs Node 22 or later."),
    h2("One session instead of two clients"),
    p("0.2 had `createTranscriber` and `createSynthesizer`. 1.0 has `createSession`, which does both."),
    table(
      ["0.2", "1.0"],
      [
        ["`createTranscriber({ provider: \"deepgram\" })`", "`createSession(deepgram())`"],
        ["`createSynthesizer({ provider: \"elevenlabs\" })`", "`createSession(elevenlabs())`"],
        ["Both, wired by hand", "`createSession({ stt: deepgram(), tts: elevenlabs() })`"],
        ["`transcriber.recognize(buffer)`", "`session.transcribe(buffer)`"],
        ["`transcriber.stream(source)` events", "`for await (const t of session.listen(source))`"],
        ["`synthesizer.synthesize(text)`", "`session.speak(text)`"],
        ["`client.destroy()`", "`await using`, or `session.close()`"],
      ],
    ),
    h2("Provider imports"),
    p("Providers are no longer chosen by a string. Import the factory from its subpath:"),
    ts(`
      // 0.2
      import { createTranscriber } from "voiceai-sdk";
      const transcriber = createTranscriber({ provider: "deepgram", apiKey: process.env.DEEPGRAM_API_KEY });

      // 1.0
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      await using session = await createSession(deepgram());
    `),
    h2("Errors"),
    p(
      "In 0.2, audio with no speech threw `NoSpeechError`. In 1.0 it resolves with `ok: false` and `reason: \"no_speech\"`. Errors that are still thrown are `VoiceError` instances with a `code`; see [Errors](/docs/reference/errors).",
    ),
    ts(`
      const result = await session.transcribe(audio);
      if (!result.ok) console.log("nothing heard:", result.reason);
    `),
    h2("Options that fail loudly"),
    p(
      "0.2 dropped options a provider didn't support. 1.0 throws `unsupported` from `createSession` instead. If an upgrade starts failing there, check the option against [Capabilities](/docs/reference/capabilities) and remove it or switch providers.",
    ),
  ],
};

export const startPages: DocPage[] = [overview, installation, quickstart, chooseProvider, upgrade];
