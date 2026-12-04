import { code, h2, p, sh, table, ts, ul } from "@/lib/docs/blocks";
import type { Post } from "./types";

const addVoiceToYourAiAgent: Post = {
  slug: "add-voice-to-your-ai-agent",
  title: "How to add voice to your AI agent in TypeScript",
  description:
    "Put speech-to-text in front of your agent and text-to-speech behind it, or use one speech-to-speech model. This post shows both setups in TypeScript, plus hanging up and prompts written for the ear.",
  date: "2026-12-01",
  blocks: [
    p(
      "To add voice to an AI agent, put speech-to-text in front of it and text-to-speech behind it, or replace both with one speech-to-speech model. In TypeScript, VoiceAI SDK runs either setup as a session: `session.converse` hands your agent each finished sentence the user says and speaks whatever the agent returns. Your agent stays a function that takes text and returns text.",
    ),
    p(
      "VoiceAI SDK is a developer preview. The examples are written against its planned 1.0 API, use the AI SDK's `streamText` for the model, and have not been run against live provider accounts. Where behavior depends on the provider, the post says so instead of giving numbers.",
    ),
    h2("Two ways to add voice at a glance"),
    table(
      ["", "Pipeline", "Speech-to-speech"],
      [
        ["Provider argument", "`{ stt: deepgram(), tts: elevenlabs({ voice }) }`", "`openai()`"],
        ["Who writes the reply", "Your agent, with any model and tools", "The provider's model from `instructions`, or your handler"],
        ["Provider connections", "One per half, plus your model", "One"],
        ["Voice", "Any voice the text-to-speech provider offers", "The provider's built-in voices"],
        ["Capabilities", "Each flag from the provider that does that half", "All from one provider"],
        ["Keys", "One per provider, plus your model's", "`OPENAI_API_KEY`"],
      ],
    ),
    p(
      "Both setups expose the same session methods, so the rest of this post works with either. Start with the one that fits, and switch later by changing the first argument to `createSession`.",
    ),
    h2("Install and check your setup"),
    sh(`
      npm install voiceai-sdk ai
      npx voiceai-sdk doctor
    `),
    p(
      "`doctor` checks your Node version and which provider keys it can see, such as `DEEPGRAM_API_KEY` and `ELEVENLABS_API_KEY`. Keys are read on the server only. The package is ESM only and needs Node 22 or later, or Bun. The examples use `await using`, which runs natively on Node 24 and Bun, and through `npx tsx` on Node 22.",
    ),
    h2("Hand each sentence to your agent"),
    p(
      "`session.converse(handler)` is the turn loop. Each time the user stops talking, the session produces a final transcript and calls your handler with it and a `ctx` object. Whatever the handler returns, a string or an `AsyncIterable<string>`, is spoken.",
    ),
    ts(`
      import { streamText } from "ai";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";
      import { webSocketAudio } from "voiceai-sdk/ws";

      const system = "You are the support line for a bike shop. Answer in one or two short spoken sentences.";

      Bun.serve({
        port: 3000,
        fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 })),
        websocket: {
          async open(ws) {
            await using session = await createSession({
              stt: deepgram(),
              tts: elevenlabs({ voice: process.env.VOICE_ID }),
            });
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
      "The handler returns `result.textStream` without waiting for the model to finish. `converse` passes the stream to `speak`, so speech starts once the first words arrive instead of after the whole reply. How soon that is depends on the provider; [Streaming text-to-speech](/blog/streaming-text-to-speech) covers it in detail.",
    ),
    p(
      "`ctx.history` holds the earlier turns as user and assistant messages, so the model sees the whole conversation without storage of your own. `ctx.signal` aborts when the user talks over the reply, which stops the model too. When the socket closes, `converse` resolves and `await using` closes the session.",
    ),
    h2("Or use one speech-to-speech model"),
    p(
      "`openai()` connects to the OpenAI Realtime API, which hears audio and answers with audio in one connection. Call `converse()` without a handler and the model answers on its own, following `instructions`.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";
      import { webSocketAudio } from "voiceai-sdk/ws";

      // In the same open(ws) handler as above
      await using session = await createSession(openai({ instructions: system }), {
        sampleRate: 24000,
        encoding: "pcm16",
      });
      session.connect(webSocketAudio(ws));
      await session.converse();
    `),
    p(
      "The [OpenAI Realtime](/docs/providers/openai) provider page lists `sampleRate: 24000` for `pcm16`, so the client streams at that rate. Pass a handler to `converse` instead, and the SDK speaks your handler's text: you keep your own agent, tools and model while one connection does the listening and speaking. [OpenAI Realtime API in TypeScript](/blog/openai-realtime-api-typescript) walks through both modes.",
    ),
    h2("Let the agent hang up"),
    p(
      "A voice agent needs a way to end the call. `voiceTools(session)` from `voiceai-sdk/ai` returns four tools bound to the session: `speak`, `listen`, `transcribe` and `end_call`. Inside `converse` the reply is already spoken, so most agents only need `end_call`.",
    ),
    ts(`
      import { streamText } from "ai";
      import { voiceTools } from "voiceai-sdk/ai";

      // Inside open(ws), after session.connect(...)
      const { end_call } = voiceTools(session);

      await session.converse((text, ctx) => {
        const result = streamText({
          model: "openai/gpt-5",
          system: system + " When the user has what they need, say goodbye and call end_call.",
          messages: [...ctx.history, { role: "user", content: text }],
          tools: { end_call },
          abortSignal: ctx.signal,
        });
        return result.textStream;
      });
    `),
    p(
      "When the model calls `end_call`, the session closes and `converse` resolves. If your agent is built on another framework, `voiceai-sdk/mastra`, `voiceai-sdk/openai-agents` and `voiceai-sdk/mcp` export the same `voiceTools` in that framework's tool format.",
    ),
    h2("Write the prompt for the ear"),
    p("A voice prompt differs from a chat prompt. The user can't scroll back, skim, or click a link."),
    ul(
      "**Ask for short answers.** Long replies are hard to follow by ear, and users talk over them.",
      "**Ask for plain sentences.** Markdown, bullet points and URLs don't make sense read aloud.",
      "**Say when to hang up.** Tell the model to call `end_call` once the user is done, or the session stays open until a timeout.",
      "**Test the handler as a function.** It takes text and returns text, so you can test it with `mock()` and no microphone. See [Testing voice agents without a microphone](/blog/testing-voice-agents).",
    ),
    h2("Common questions"),
    p(
      "**Do I need a speech-to-speech model to build a voice agent?** No. A pipeline of a streaming speech-to-text provider, your model and a streaming text-to-speech provider runs the same `converse` loop. A speech-to-speech provider has fewer moving parts. A pipeline lets you choose the model, the tools and the voice separately.",
    ),
    p(
      "**Can the agent run in the browser?** The session can't. Provider adapters read API keys, and keys must stay on the server. The browser streams microphone audio to your server over a WebSocket, and `webSocketAudio(ws)` from `voiceai-sdk/ws` attaches it to the session.",
    ),
    p(
      "**What happens when the user talks over the agent?** If the session supports interruptions, it stops speaking, emits `interrupt`, and aborts `ctx.signal`. The next turn starts from what the user just said. See [Barge-in: letting callers interrupt a voice agent](/blog/barge-in-voice-agents).",
    ),
    p(
      "**How fast will the agent answer?** That depends on the provider, the model, the region and the network, and the SDK publishes no figures during the preview. Measure the time from the final transcript to the `speech.start` event in your own setup.",
    ),
    h2("Next steps"),
    ul(
      "[Give your agent a voice](/docs/guides/give-your-agent-a-voice): the full guide, from the first turn to hanging up.",
      "[Choose a provider](/docs/getting-started/choose-a-provider): which provider or pipeline fits your agent.",
      "[Agent tools](/docs/reference/agent-tools): the inputs and outputs of `speak`, `listen`, `transcribe` and `end_call`.",
    ),
  ],
};

const speechToTextNodejs: Post = {
  slug: "speech-to-text-nodejs",
  title: "Speech-to-text in Node.js: Whisper, a cloud API, or the browser",
  description:
    "Compare three places to run speech-to-text for a Node.js app: Whisper on your own machine, a cloud API, and the browser's Web Speech API, with the trade-offs and code for each.",
  date: "2026-11-24",
  blocks: [
    p(
      "A Node.js app can run speech-to-text in three places: a local Whisper model on your own server, a cloud speech-to-text API, or the browser's Web Speech API on the user's device. Whisper keeps audio on your machine and needs no account, a cloud API needs a key and sends audio to the provider, and the browser API runs in front-end code with support that varies by browser. With VoiceAI SDK, the first two use the same `transcribe` and `listen` calls, so switching between them is a one-line change.",
    ),
    p(
      "The Node.js samples are written against the planned 1.0 API of VoiceAI SDK, a developer preview, and were not run against live provider accounts. Nothing here was benchmarked. Speed and accuracy depend on the model, the provider, the language and your audio, so the comparison below describes trade-offs, not results.",
    ),
    h2("The three options at a glance"),
    table(
      ["", "Local Whisper", "Cloud API", "Browser Web Speech API"],
      [
        ["Where you call it", "Your server, with `local()`", "Your server, for example with `deepgram()`", "Browser code only"],
        ["Account and key", "None", "An API key on your server", "None"],
        ["Where audio goes", "Stays on your machine once the model is downloaded", "To the provider", "Depends on the browser"],
        ["Live partial transcripts", "Yes, from a sliding window", "Depends on the provider", "Depends on the browser"],
        ["Speed", "Depends on your hardware and model size", "Depends on the provider and the network", "Depends on the browser and device"],
      ],
    ),
    p(
      "The first two run in your Node process and share one API. The third never touches your server unless you send the text there yourself. That makes it a different kind of choice: it suits captions and form input in a web page, not a phone line or a server-side agent.",
    ),
    h2("Transcribe a file with Whisper on your machine"),
    p(
      "`local()` from `voiceai-sdk/local` runs whisper.cpp as a child process and pipes audio to it. Install `whisper-cli`, put it on `PATH`, and check it with `doctor`. The CLI can transcribe a file before you write any code:",
    ),
    sh(`
      npm install voiceai-sdk
      npx voiceai-sdk doctor
      npx voiceai-sdk transcribe call.wav --provider local
    `),
    p("The same thing from TypeScript:"),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { local } from "voiceai-sdk/local";

      await using session = await createSession(local({ model: "base.en" }));

      const result = await session.transcribe(await readFile("call.wav"));
      console.log(result.ok ? result.text : \`no transcript: \${result.reason}\`);
    `),
    p(
      "The first run downloads the model to `~/.cache/voiceai-sdk`. Larger Whisper models are more accurate and slower, and which one fits depends on your machine. [Run Whisper and Piper locally from TypeScript](/blog/whisper-and-piper-locally) covers models, voices and CI.",
    ),
    h2("Use a cloud speech-to-text API"),
    p(
      "To move to a cloud provider, change the import and set the provider's key on the server, here `DEEPGRAM_API_KEY`. The result has the same shape: `{ ok, text, words, language, durationMs, reason? }`.",
    ),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { language: "en" });

      const result = await session.transcribe(await readFile("call.wav"));
      for (const word of result.words) {
        console.log(word.startMs, word.endMs, word.text, word.confidence);
      }
    `),
    p(
      "`words` holds each word's start and end in milliseconds and a confidence score, when the provider reports word timings. Other speech-to-text providers in the SDK include AssemblyAI, Gladia, Speechmatics, Google Cloud, Azure and AWS. [How to choose a speech-to-text API](/blog/choose-a-speech-to-text-api) lists what to check before you pick one.",
    ),
    h2("Stream live audio with listen"),
    p(
      "For a microphone or a call, use `listen`. It takes an `AsyncIterable<Uint8Array>` or a `ReadableStream` of raw audio and yields `partial` transcripts while the speaker talks and a `final` one when they stop. Tell the session the format with `sampleRate` and `encoding`.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { sampleRate: 16000, encoding: "pcm16" });

      // Raw 16 kHz pcm16 audio arrives on stdin.
      for await (const t of session.listen(process.stdin)) {
        if (t.type === "partial") process.stdout.write(\`\\r\${t.text}\`);
        else console.log(\`\\r[\${t.startMs}-\${t.endMs} ms] \${t.text}\`);
      }
    `),
    p(
      "Swap `deepgram()` for `local()` and the loop stays the same. With `local()`, partials come from re-running the model on a sliding window, so they arrive less often than from cloud providers. Check `session.capabilities.streamingStt` before you build on partials.",
    ),
    h2("Recognize speech in the browser"),
    p(
      "The Web Speech API is a browser API, not a Node.js one. Your front-end code starts recognition and gets text back, with no server of yours involved. Support varies by browser, and so do where the audio is processed and which languages are available, so plan a fallback for users whose browser doesn't support it.",
    ),
    p(
      "If you need the same behavior for every user, or the transcript has to reach a server-side agent, stream the microphone to your server instead. `webSocketAudio(ws)` from `voiceai-sdk/ws` attaches a WebSocket of raw audio to a session, and the provider key never leaves the server. See [Audio streaming](/docs/concepts/audio-streaming).",
    ),
    h2("Handle silence without try/catch"),
    p("Audio with no speech is a result, not an error. `transcribe` resolves with `ok: false` and a `reason`:"),
    ul(
      "`no_speech`: silence, hold music, or noise with no words in it.",
      "`timeout`: recognition didn't finish in time. Retry, or split long audio.",
      "`unsupported_audio`: the provider can't read the audio. Convert it first.",
    ),
    p(
      "The SDK throws a `VoiceError` only when the provider or the session fails, with a `code` such as `auth`, `rate_limited` or `network`. That keeps the common case, a file with nothing in it, out of your error handling.",
    ),
    h2("Common questions"),
    p(
      "**Can I run Whisper from Node.js without a cloud account?** Yes. `local()` drives the `whisper-cli` binary from whisper.cpp as a child process. Your Node code needs the binary on `PATH`, or its location passed as `whisperPath`, and a model, which is downloaded on first use.",
    ),
    p(
      "**Is the Web Speech API available in Node.js?** No. It is part of the browser. On a server, use a local model or a cloud API.",
    ),
    p(
      "**Which option is the most accurate?** It depends on the model, the provider, the language and the audio. VoiceAI SDK will publish benchmark results with 1.0. Until then, run a few of your own recordings through each option with `npx voiceai-sdk transcribe` and compare the text.",
    ),
    p(
      "**What audio format should I send?** Match your source. The docs suggest 16 kHz `pcm16` for microphones and browsers, and 8 kHz `mulaw` for phone calls. If a provider can't accept the format, `createSession` throws `VoiceError` with code `unsupported` instead of guessing.",
    ),
    h2("Next steps"),
    ul(
      "[Speech-to-text](/docs/concepts/speech-to-text): `transcribe`, `listen`, word timings and speaker labels.",
      "[Local (Whisper)](/docs/providers/local): install whisper.cpp and configure `local()`.",
      "[Compare providers](/docs/providers): which providers stream transcripts, return word timings and label speakers.",
    ),
  ],
};

const openaiRealtimeApiTypescript: Post = {
  slug: "openai-realtime-api-typescript",
  title: "OpenAI Realtime API in TypeScript, with examples",
  description:
    "Use the OpenAI Realtime API from TypeScript with openai() from VoiceAI SDK: open a session, let the model answer by voice, put your own agent in the loop, and answer phone calls.",
  date: "2026-11-19",
  blocks: [
    p(
      "The OpenAI Realtime API is a speech-to-speech API: one WebSocket connection takes the caller's audio in and sends the model's spoken answer back, with no separate speech-to-text and text-to-speech steps. In TypeScript, `openai()` from VoiceAI SDK opens one Realtime connection per session and gives it the same `converse`, `speak`, `transcribe` and `connect` calls as every other provider. You don't need an OpenAI package.",
    ),
    p(
      "The examples are written against the planned 1.0 API of VoiceAI SDK, which is in developer preview, and were not run against a live OpenAI account. What the provider supports comes from the [OpenAI Realtime](/docs/providers/openai) provider page. Pricing, response times and model behavior are set by OpenAI and depend on the provider, so this post doesn't quote them.",
    ),
    h2("Realtime and a pipeline at a glance"),
    table(
      ["", "`openai()`", "A pipeline, such as `{ stt: deepgram(), tts: cartesia({ voice }) }`"],
      [
        ["Provider connections", "One Realtime WebSocket", "One per provider, plus your model"],
        ["Who writes the reply", "The Realtime model from `instructions`, or your handler", "Your handler"],
        ["Barge-in", "The API's server-side voice activity detection", "When both halves stream"],
        ["Word timings", "No", "Depends on the speech-to-text provider"],
        ["Speaker labels", "No; `diarization` fails with `unsupported`", "Depends on the speech-to-text provider"],
        ["`pause()` and `resume()`", "Fail with `unsupported`", "Depends on the provider"],
        ["Credentials", "`OPENAI_API_KEY`", "One key per provider"],
      ],
    ),
    p(
      "Pick Realtime when you want one connection and the model's own voice. Pick a pipeline when you need word timings, speaker labels, a specific voice, or a model from another vendor writing the text.",
    ),
    h2("Open a Realtime session"),
    p(
      "Set `OPENAI_API_KEY` on your server. `doctor` confirms the SDK can see it, and the CLI can transcribe a file through Realtime before you write code:",
    ),
    sh(`
      npm install voiceai-sdk
      npx voiceai-sdk doctor
      npx voiceai-sdk transcribe question.wav --provider openai
    `),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      await using session = await createSession(openai());

      const heard = await session.transcribe(await readFile("question.wav"));
      console.log(heard.ok ? heard.text : heard.reason);

      const reply = await session.speak("Thanks for calling. How can I help?");
      console.log(\`\${reply.durationMs} ms of audio\`);
    `),
    p(
      "`transcribe` returns what was said, using the input transcription model, and `speak` returns audio you can await or iterate. `await using` closes the Realtime connection when the block ends, even if the code throws. `openai()` also takes `model`, `instructions` and `transcriptionModel`; the provider page lists their defaults.",
    ),
    h2("Let the model answer on its own"),
    p(
      "Call `converse()` without a handler and the Realtime model holds the conversation itself, following `instructions`. This server takes audio from any client that streams raw PCM over a WebSocket:",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";
      import { webSocketAudio } from "voiceai-sdk/ws";

      const instructions =
        "You take table bookings for a small restaurant. Ask for the date, the time and the party size. Keep answers short.";

      Bun.serve({
        port: 3000,
        fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 })),
        websocket: {
          async open(ws) {
            await using session = await createSession(openai({ instructions }), {
              sampleRate: 24000,
              encoding: "pcm16",
            });
            session.connect(webSocketAudio(ws));
            await session.converse();
          },
        },
      });
    `),
    p(
      "The provider page lists `sampleRate: 24000` for `pcm16`, so the client streams 24 kHz audio. When the caller talks over a reply, the API's server-side voice activity detection notices, the SDK truncates the response, and the session emits `interrupt`. When the socket closes, `converse` resolves and the session closes.",
    ),
    h2("Put your own agent in the loop"),
    p(
      "Pass a handler to `converse` and the SDK turns off the model's automatic responses. It creates each response from the text your handler returns, and `instructions` is ignored. Use this when the reply needs your own tools, your own data, or a different model.",
    ),
    ts(`
      import { streamText } from "ai";

      // Inside open(ws), after session.connect(...)
      await session.converse((text, ctx) => {
        const result = streamText({
          model: "openai/gpt-5",
          system: "You take table bookings for a small restaurant. Answer in one or two short sentences.",
          messages: [...ctx.history, { role: "user", content: text }],
          abortSignal: ctx.signal,
        });
        return result.textStream;
      });
    `),
    p(
      "The Realtime connection still does the listening and the speaking. Your handler only decides the words. `ctx.signal` aborts when the caller interrupts, so the model call stops along with the audio.",
    ),
    h2("Answer phone calls"),
    p(
      "Phone audio from Twilio is 8 kHz mu-law. The provider page notes that the SDK converts telephony audio for `openai()`, so you open the session in the call's format and connect the media stream:",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";
      import { twilioMediaStream } from "voiceai-sdk/twilio";

      // Inside the open(ws) handler for Twilio's media stream
      await using session = await createSession(openai({ instructions }), {
        encoding: "mulaw",
        sampleRate: 8000,
      });
      session.connect(twilioMediaStream(ws));

      await session.say\`Thanks for calling. How can I help?\`;
      await session.converse();
    `),
    p(
      "The webhook, the TwiML and the security checks are in [Build a Twilio voice agent in TypeScript](/blog/twilio-voice-agent-typescript).",
    ),
    h2("Reach the Realtime socket directly"),
    p(
      "`session.native` is the Realtime WebSocket. You can send any client event the API accepts, for example to change the instructions partway through a session:",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";

      await using session = await createSession(openai());

      session.native.send(
        JSON.stringify({ type: "session.update", session: { instructions: "From now on, answer in French." } }),
      );
    `),
    p(
      "Native calls skip the SDK's checks and don't carry over to other providers. Keep them to what the session API doesn't cover. See [Native API](/docs/reference/native).",
    ),
    h2("Common questions"),
    p(
      "**Do I need the `openai` npm package?** No. `openai()` talks to the Realtime WebSocket directly. You need `OPENAI_API_KEY` on the server. If you build your agent with `@openai/agents`, install that separately.",
    ),
    p(
      "**Can I call the Realtime API from the browser with this SDK?** No. The session reads your key, so it runs on the server. The browser streams microphone audio to your server, and `webSocketAudio(ws)` connects it to the session.",
    ),
    p(
      "**Does Realtime give word timings or speaker labels?** Not through `openai()`. `wordTimings` is false and `diarization` fails with `unsupported`. If you need them, use a pipeline with a speech-to-text provider that has them.",
    ),
    p(
      "**How do I track usage?** `session.usage()` returns `audioInMs`, `audioOutMs` and `characters`. Read it in a `close` handler to log each session. What that usage costs depends on the provider.",
    ),
    h2("Next steps"),
    ul(
      "[OpenAI Realtime](/docs/providers/openai): options, capabilities and limitations of `openai()`.",
      "[How it works](/docs/concepts/how-it-works): how a speech-to-speech provider differs from a pipeline.",
      "[OpenAI Agents](/docs/integrations/openai-agents): give an Agents SDK agent voice tools on the same session.",
    ),
  ],
};

const twilioVoiceAgentTypescript: Post = {
  slug: "twilio-voice-agent-typescript",
  title: "Build a Twilio voice agent in TypeScript",
  description:
    "Answer a Twilio call with TwiML, connect its media stream to a voice session, and let a model hold the conversation and hang up, all from a TypeScript server you run.",
  date: "2026-11-12",
  blocks: [
    p(
      "A Twilio voice agent is a server with two routes: a voice webhook that answers each call with TwiML, and a WebSocket that receives the call's audio as a Media Stream. Connect that socket to a voice session with `twilioMediaStream(ws)` from `voiceai-sdk/twilio`, and `session.converse` runs the conversation: it hears the caller, calls your model, and speaks the reply into the call.",
    ),
    p(
      "This post uses the planned 1.0 API of VoiceAI SDK, which is in developer preview. The code was written against that API and was not run against a live Twilio account or provider keys. Twilio-specific details come from the [Twilio](/docs/integrations/twilio) integration page.",
    ),
    h2("The call flow at a glance"),
    table(
      ["Step", "What happens"],
      [
        ["1. The caller dials", "Twilio sends a request to your number's voice webhook."],
        ["2. The webhook answers", "Your server returns TwiML with `<Connect><Stream>` and a `wss://` URL."],
        ["3. The stream opens", "Twilio opens the WebSocket and streams the caller's audio as 8 kHz mu-law."],
        ["4. The session connects", "Your server opens a session in the same format and calls `session.connect(twilioMediaStream(ws))`."],
        ["5. Turns", "`converse` calls your handler for each final transcript and speaks the reply into the call."],
        ["6. Someone hangs up", "The socket closes, `converse` resolves, and the session closes."],
      ],
    ),
    h2("What you need"),
    ul(
      "A Twilio phone number.",
      "A public HTTPS address for your server. Twilio only connects to `wss://` URLs, so in development, run a tunnel to your machine.",
      "Provider keys on the server. This post uses a pipeline, so `DEEPGRAM_API_KEY` and `ELEVENLABS_API_KEY`, plus whatever your model needs.",
      "Node 22 or later, or Bun. The server below uses `Bun.serve`.",
    ),
    sh(`
      npm install voiceai-sdk twilio ai
      npx voiceai-sdk doctor
    `),
    h2("Answer the webhook with TwiML"),
    p("When a call comes in, Twilio requests your voice webhook. The webhook answers with TwiML that connects the call to your stream URL:"),
    code(
      "text",
      `
      <?xml version="1.0" encoding="UTF-8"?>
      <Response>
        <Connect>
          <Stream url="wss://voice.example.com/media/CA0123456789abcdef0123456789abcdef" />
        </Connect>
      </Response>
    `,
    ),
    p(
      "`<Connect>` keeps the call on the stream until the WebSocket closes. Nothing follows it, so Twilio ends the call when the stream ends. Use `<Connect><Stream>`, not `<Start><Stream>`: `<Start>` only sends the caller's audio to you, so the agent could hear but never answer. The stream URL can't carry a query string, so the `CallSid` goes in the path.",
    ),
    h2("Connect the stream to a session"),
    p("One server handles both routes. The `twilio` package writes the TwiML, and the WebSocket handler opens one session per call:"),
    ts(`
      import twilio from "twilio";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";
      import { twilioMediaStream } from "voiceai-sdk/twilio";

      Bun.serve({
        port: 3000,
        async fetch(req, server) {
          const url = new URL(req.url);

          // The voice webhook: answer with TwiML that opens a media stream.
          if (url.pathname === "/voice") {
            const callSid = (await req.formData()).get("CallSid");
            const twiml = new twilio.twiml.VoiceResponse();
            twiml.connect().stream({ url: \`wss://\${url.host}/media/\${callSid}\` });
            return new Response(twiml.toString(), { headers: { "content-type": "text/xml" } });
          }

          // The media stream for one call.
          if (url.pathname.startsWith("/media/")) {
            const callSid = url.pathname.slice("/media/".length);
            if (server.upgrade(req, { data: { callSid } })) return;
          }

          return new Response("not found", { status: 404 });
        },
        websocket: {
          async open(ws) {
            await using session = await createSession(
              { stt: deepgram(), tts: elevenlabs({ voice: process.env.VOICE_ID }) },
              { key: \`call:\${ws.data.callSid}\`, encoding: "mulaw", sampleRate: 8000, timeoutMs: 20 * 60_000 },
            );
            session.connect(twilioMediaStream(ws));

            await session.say\`Thanks for calling the bike shop. How can I help?\`;
            await session.converse(async (text) => \`You said: \${text}\`);
          },
        },
      });
    `),
    ul(
      "`encoding: \"mulaw\"` and `sampleRate: 8000` match the audio Twilio sends and expects back. If a provider can't work in that format, `createSession` throws `VoiceError` with code `unsupported` instead of converting quietly.",
      "The key is built from the `CallSid`, so `listSessions` shows which call each session belongs to.",
      "`session.say` speaks into the call. Interpolated values are spoken as plain text, never as SSML.",
    ),
    h2("Put a model on the line"),
    p(
      "Replace the echo handler with a model. Callers can't see anything, so ask for short spoken answers, and give the model `end_call` so it can hang up:",
    ),
    ts(`
      import { streamText } from "ai";
      import { voiceTools } from "voiceai-sdk/ai";

      // Inside open(ws), after session.connect(...) and the greeting
      const { end_call } = voiceTools(session);

      await session.converse((text, ctx) => {
        const result = streamText({
          model: "openai/gpt-5",
          system:
            "You answer the phone for a bike shop. Use one or two short sentences, with no lists or links. " +
            "When the caller is done, say goodbye and call end_call.",
          messages: [...ctx.history, { role: "user", content: text }],
          tools: { end_call },
          abortSignal: ctx.signal,
        });
        return result.textStream;
      });
    `),
    p(
      "The reply streams into the call as the model writes it. If the caller talks over it, the session stops speaking and `ctx.signal` stops the model; [Barge-in](/blog/barge-in-voice-agents) explains how. If you would rather have one speech-to-speech model run the call, pass `openai({ instructions })` and call `converse()` without a handler, as in [OpenAI Realtime API in TypeScript](/blog/openai-realtime-api-typescript).",
    ),
    h2("Hang up and clean up"),
    ul(
      "**The model hangs up.** It calls `end_call`, the session closes, and `converse` resolves.",
      "**The caller hangs up.** Twilio closes the socket, `converse` resolves, and `await using` closes the session.",
      "**Your code hangs up.** Close the socket with `ws.close()`. With nothing after `<Connect>`, Twilio ends the call.",
    ),
    p(
      "`timeoutMs` in the session options is a backstop: no call stays open longer than that, whatever happens. To hang up after a goodbye from your own code, wait for `speech.end` before you close the socket, or the goodbye is cut off.",
    ),
    h2("Lock down both routes"),
    p(
      "Both routes open sessions on your provider accounts, so anyone who finds them can spend your keys. Check the `X-Twilio-Signature` header on `/voice` with `twilio.validateRequest`, and accept a media stream only for a `CallSid` your webhook answered. Provider keys stay on your server: Twilio sends audio to you, and your server talks to the provider.",
    ),
    h2("Common questions"),
    p(
      "**Why mu-law at 8 kHz?** It is the format Twilio Media Streams carry in both directions. Opening the session in the same format means no conversion on your side. Which providers accept it depends on the provider; see [Capabilities](/docs/reference/capabilities). The `openai()` provider page notes that the SDK converts telephony audio for it.",
    ),
    p(
      "**Can a caller pick up the same conversation after a dropped call?** A new call has a new `CallSid`. To continue a conversation across calls, key the session by the caller's number, such as `caller:+15551234567`, set `idleTimeoutMs`, and don't open it with `await using`, which would close it when the socket closes. See [One session per caller](/docs/guides/per-caller-sessions).",
    ),
    p(
      "**How do I test the agent without phoning it?** The handler is a function from text to a reply. Run it against `mock()` with scripted transcripts; see [Testing voice agents without a microphone](/blog/testing-voice-agents).",
    ),
    p(
      "**Does the agent need a browser or a client app?** No. The phone talks to Twilio, and Twilio talks to your server. Nothing runs in a browser.",
    ),
    h2("Next steps"),
    ul(
      "[Build a phone agent](/docs/guides/build-a-phone-agent): the full guide, including hanging up after a goodbye.",
      "[Twilio](/docs/integrations/twilio): the transport, the audio format and the security checks.",
      "[One session per caller](/docs/guides/per-caller-sessions): keep a conversation when a caller reconnects.",
    ),
  ],
};

const chooseASpeechToTextApi: Post = {
  slug: "choose-a-speech-to-text-api",
  title: "How to choose a speech-to-text API for a voice agent",
  description:
    "What to check before you pick a speech-to-text API for a voice agent: streaming, turn detection, phone audio, language, speaker labels and where audio goes, and how to compare candidates on your own recordings.",
  date: "2026-11-03",
  blocks: [
    p(
      "Choose a speech-to-text API for a voice agent by what the agent needs during a live call: streaming transcripts, a clear end to each turn, support for your audio format and language, and a destination for the audio that your team allows. Accuracy and speed matter as much, but they depend on your callers and your audio, so compare candidates on your own recordings instead of a published number.",
    ),
    p(
      "This post doesn't rank vendors, and nothing in it was measured. VoiceAI SDK is a developer preview, and its benchmark results will be published with the 1.0 release. The code uses the planned 1.0 API to show how to check each requirement on a session, and was not run against live accounts.",
    ),
    h2("What to check at a glance"),
    table(
      ["Requirement", "Why a voice agent needs it", "How to check it"],
      [
        ["Streaming transcripts", "The agent hears the caller while they talk, which barge-in depends on", "`session.capabilities.streamingStt`"],
        ["End of turn", "The agent should answer once the caller stops, not mid-sentence", "`final` transcripts after `vad.silenceMs` of quiet"],
        ["Phone audio", "Calls arrive as 8 kHz mu-law", "`createSession` with `encoding: \"mulaw\"` and `sampleRate: 8000`"],
        ["Language", "The provider has to expect the caller's language", "The `language` option"],
        ["Word timings", "Align captions or cut clips from a call", "`session.capabilities.wordTimings`"],
        ["Speaker labels", "Recordings with more than one voice", "`session.capabilities.diarization`"],
        ["Where audio goes", "Some teams can't send audio to a third party", "`local()` keeps it on your machine"],
      ],
    ),
    p(
      "An option the provider can't honour fails at `createSession` with `VoiceError` code `unsupported`. The SDK never drops it silently, so opening a session with your production options is itself a test.",
    ),
    h2("Streaming, not only batch"),
    p(
      "A recording can wait for a batch transcript. A live call can't: the agent needs transcripts while the caller speaks, so it can hear them during its own reply and stop. Some providers only transcribe finished recordings; in the SDK they support `transcribe` and fail `listen` with `unsupported`.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { assemblyai } from "voiceai-sdk/assemblyai";

      await using session = await createSession(assemblyai(), { sampleRate: 16000, encoding: "pcm16", language: "en" });

      const { streamingStt, wordTimings, diarization } = session.capabilities;
      console.log({ streamingStt, wordTimings, diarization });
    `),
    p(
      "Capabilities describe the session you opened, with its options, and some depend on the language. Read them after `createSession` rather than from a table you copied.",
    ),
    h2("Try your production options on each candidate"),
    p(
      "List the options your agent will really use, then open a session with each candidate. This loop checks Spanish phone audio on three providers:",
    ),
    ts(`
      import { createSession, VoiceError } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { gladia } from "voiceai-sdk/gladia";
      import { speechmatics } from "voiceai-sdk/speechmatics";

      const candidates = { deepgram, gladia, speechmatics };

      for (const [name, factory] of Object.entries(candidates)) {
        try {
          await using session = await createSession(factory(), { encoding: "mulaw", sampleRate: 8000, language: "es" });
          console.log(name, session.capabilities);
        } catch (err) {
          if (!(err instanceof VoiceError && err.code === "unsupported")) throw err;
          console.log(name, "unsupported:", err.message);
        }
      }
    `),
    p(
      "The loop opens real sessions, so it needs each provider's key, such as `DEEPGRAM_API_KEY`, `GLADIA_API_KEY` and `SPEECHMATICS_API_KEY`. A provider that reports `unsupported` for this combination is out for a Spanish phone line, whatever else it does well.",
    ),
    h2("Turn detection"),
    p(
      "A caller's turn ends when they have been quiet for `vad.silenceMs`, and the session produces a `final` transcript. A short value answers sooner but cuts in when callers pause to think. A long value is patient but makes every reply start later. How each provider marks the end of an utterance depends on the provider; the SDK turns it into a `final` transcript either way.",
    ),
    p(
      "Tune `silenceMs` on recordings of real calls. Whether a provider accepts a custom value also depends on the provider, and one that can't fails at `createSession`.",
    ),
    h2("Compare on your own recordings"),
    p(
      "Collect short recordings that sound like your callers: their accents, their phones, their background noise, and the words your business uses. Type a reference transcript for each. Then run them through every candidate with the CLI:",
    ),
    sh(`
      mkdir -p out
      for provider in deepgram assemblyai speechmatics local; do
        for file in recordings/*.wav; do
          npx voiceai-sdk transcribe "$file" --provider "$provider" --json > "out/$provider-$(basename "$file" .wav).json"
        done
      done
    `),
    p(
      "Compare each output with its reference. Word error rate is the usual measure: substituted, deleted and inserted words, divided by the number of words in the reference. Look hardest at the words that matter to your agent, such as names, order numbers and product names.",
    ),
    p("For speed, stream a recording at real-time pace and time the transcripts:"),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { sampleRate: 16000, encoding: "pcm16" });

      // 20 ms of 16 kHz mono pcm16 is 640 bytes. Send it at the pace a caller speaks.
      async function* realTime(bytes: Uint8Array) {
        for (let i = 0; i < bytes.length; i += 640) {
          yield bytes.subarray(i, i + 640);
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      }

      const start = performance.now();
      for await (const t of session.listen(realTime(await readFile("recordings/order-1.pcm")))) {
        console.log(t.type, Math.round(performance.now() - start), "ms", t.text);
      }
    `),
    p(
      "Run it many times, from the region your server runs in, and compare the median and the slow end rather than a single run.",
    ),
    h2("Keep the choice reversible"),
    p(
      "The provider is the first argument to `createSession`, so switching is an import change. Take the provider as a parameter in your own code, and use a pipeline such as `{ stt: speechmatics(), tts: cartesia({ voice }) }` so you can replace speech-to-text without touching the voice. If a provider changes its models or terms, you can move without rewriting the agent.",
    ),
    h2("Common questions"),
    p(
      "**Which speech-to-text API is the most accurate?** There is no general answer. Accuracy depends on the language, the accent, the audio quality, the vocabulary and the model. [Benchmarks](/docs/reference/benchmarks) describes how VoiceAI SDK will measure providers for 1.0. Until then, your own recordings are the best test.",
    ),
    p(
      "**Should speech-to-text and text-to-speech come from the same provider?** They don't have to. A pipeline combines any speech-to-text provider with any text-to-speech provider. One provider for both means one key and one account to manage.",
    ),
    p(
      "**Do I need speaker labels for a phone agent?** Usually not for a one-to-one call. They matter when you transcribe meetings or calls with several people on one line. Speaker labels depend on the provider, and sometimes on the language.",
    ),
    p(
      "**What if audio can't leave our servers?** Use `local()`, which runs Whisper on your machine. Partials arrive less often than from cloud providers, and speed depends on your hardware; see [Run Whisper and Piper locally from TypeScript](/blog/whisper-and-piper-locally).",
    ),
    h2("Next steps"),
    ul(
      "[Choose a provider](/docs/getting-started/choose-a-provider): common needs mapped to providers.",
      "[Compare providers](/docs/providers): the capability matrix for every provider.",
      "[Benchmarks](/docs/reference/benchmarks): what will be measured for 1.0, and how to measure in your own app.",
    ),
  ],
};

const whisperAndPiperLocally: Post = {
  slug: "whisper-and-piper-locally",
  title: "Run Whisper and Piper locally from TypeScript",
  description:
    "Transcribe with whisper.cpp and speak with Piper on your own machine from TypeScript, with no account and no audio leaving the host, using local() from VoiceAI SDK.",
  date: "2026-11-02",
  blocks: [
    p(
      "To run Whisper and Piper locally from TypeScript, start whisper.cpp and Piper as child processes and pipe audio through them. `local()` from VoiceAI SDK does that for you and puts both behind the same session API as a cloud provider: `transcribe` and `listen` go to Whisper, and `speak` goes to Piper. Once the models are downloaded, no audio leaves the machine.",
    ),
    p(
      "VoiceAI SDK is a developer preview, and the examples are written against its planned 1.0 API. They were not timed or benchmarked. How fast Whisper and Piper run depends on your hardware and the models you pick, so this post gives no speed figures.",
    ),
    h2("Local and cloud at a glance"),
    table(
      ["", "`local()`", "A cloud provider, such as `deepgram()`"],
      [
        ["Account and key", "None", "An API key on your server"],
        ["Where audio goes", "Over pipes to two processes on the same machine", "To the provider's API"],
        ["Setup", "`whisper-cli` and `piper` on `PATH`; models downloaded on first use", "Set the key"],
        ["Speed", "Depends on your hardware and model size", "Depends on the provider and the network"],
        ["Partial transcripts", "From re-running the model on a sliding window, less often", "Depends on the provider"],
        ["Speaker labels", "No; `diarization` fails with `unsupported`", "Depends on the provider"],
        ["Speech-to-speech", "No; always Whisper, then your handler, then Piper", "Only with `openai()`"],
      ],
    ),
    h2("Install the binaries and check them"),
    p(
      "The SDK doesn't bundle the programs. Install `whisper-cli` from whisper.cpp and `piper`, and put both on `PATH`, or pass their locations as `whisperPath` and `piperPath`. Then let `doctor` check them, and try both directions from the CLI:",
    ),
    sh(`
      npm install voiceai-sdk
      npx voiceai-sdk doctor
      npx voiceai-sdk transcribe hello.wav --provider local
      npx voiceai-sdk say "The build passed." --provider local --voice en_US-amy-medium --out passed.wav
    `),
    p(
      "Models are downloaded to `modelDir` on first use: `~/.cache/voiceai-sdk` by default, or the path in `VOICEAI_MODEL_DIR`. The first run takes longer for that reason.",
    ),
    h2("Transcribe with Whisper"),
    ts(`
      import { readFile } from "node:fs/promises";
      import { createSession } from "voiceai-sdk";
      import { local } from "voiceai-sdk/local";

      await using session = await createSession(local({ model: "base.en" }));

      const result = await session.transcribe(await readFile("standup.wav"));

      if (!result.ok) {
        console.log("nothing recognized:", result.reason);
      } else {
        for (const word of result.words) console.log(\`\${word.startMs} ms  \${word.text}\`);
      }
    `),
    p(
      "`base.en` is the model from the SDK's examples. Larger Whisper models are more accurate and slower, and which one fits depends on your machine. Incoming audio is resampled to 16 kHz mono PCM before it reaches Whisper. `threads` sets how many CPU threads the model uses; the default is half the cores.",
    ),
    h2("Speak with Piper"),
    p("`speak` sends text to Piper and returns audio. `listVoices` lists the Piper voices installed in `modelDir`, and `voice` picks one."),
    ts(`
      import { createSession, listVoices } from "voiceai-sdk";
      import { local } from "voiceai-sdk/local";

      const provider = local({ voice: "en_US-amy-medium" });
      console.log((await listVoices(provider)).map((v) => v.id));

      await using session = await createSession(provider);

      const speech = await session.speak("The nightly build finished. Two tests failed.");
      console.log(speech.ok, speech.durationMs, speech.characters);
    `),
    p(
      "Piper produces raw PCM, and the SDK wraps it in the format you ask for with `format`. Iterate the `Speech` instead of awaiting it to get chunks as Piper produces them. To write a file from the command line, use `say --out` as above.",
    ),
    h2("Hold a conversation offline"),
    p(
      "`local()` streams in both directions, so `converse` works the same as on a cloud provider. This server takes 16 kHz PCM over a WebSocket and answers each sentence:",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { local } from "voiceai-sdk/local";
      import { webSocketAudio } from "voiceai-sdk/ws";
      import { answer } from "./agent";

      Bun.serve({
        port: 3000,
        fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 })),
        websocket: {
          async open(ws) {
            await using session = await createSession(local({ model: "base.en", voice: "en_US-amy-medium" }), {
              sampleRate: 16000,
              encoding: "pcm16",
            });
            session.connect(webSocketAudio(ws));

            await session.say\`Hi, I'm listening.\`;
            await session.converse(answer);
          },
        },
      });
    `),
    p(
      "`answer` is your `converse` handler. If it calls a model over the network, the speech stays local but the text doesn't. Keep that in mind if privacy is the reason you chose `local()`.",
    ),
    h2("Run it in CI"),
    p(
      "`local()` needs no keys, which makes it a fit for end-to-end checks on real recordings in CI. Small models are the practical choice on CPU-only runners. Cache the model directory between runs so the model isn't downloaded every time:",
    ),
    sh(`
      # Point the CI cache at this directory
      export VOICEAI_MODEL_DIR="$PWD/.cache/voiceai-sdk"

      npx voiceai-sdk doctor || exit 1
      npx voiceai-sdk transcribe fixtures/hello.wav --provider local --json > hello.json
    `),
    p(
      "Keep unit tests on `mock()`, which runs in memory and needs no binaries, and use `local()` for the few checks that need real speech. See [Testing voice agents without a microphone](/blog/testing-voice-agents).",
    ),
    h2("When a model won't load"),
    p(
      "`session.native` holds the two child processes. Read `session.native.whisper.stderr` to see why whisper.cpp failed, such as a missing model file. `doctor` exits with `1` when a provider you configured can't connect, so it is a quick first check in a CI job.",
    ),
    h2("Common questions"),
    p(
      "**Does any audio leave my machine?** Not with `local()`. After the models are downloaded, audio goes over pipes to two processes on the same host. The SDK has no service of its own in the path.",
    ),
    p(
      "**Can Whisper label speakers here?** No. whisper.cpp doesn't label speakers, so `diarization` fails with `unsupported`. Use a cloud provider that supports speaker labels if you need them.",
    ),
    p(
      "**Which Whisper model should I use?** Start with `base.en` from the examples, then try larger ones on your own recordings. Larger models are more accurate and slower; whether the trade is worth it depends on your hardware and your audio.",
    ),
    p(
      "**Can I move to a cloud provider later?** Yes. Change the import and the factory. Results have the same shape, so the code after `createSession` stays the same.",
    ),
    h2("Next steps"),
    ul(
      "[Local (Whisper)](/docs/providers/local): every option of `local()`, and how it runs the binaries.",
      "[Quickstart](/docs/getting-started/quickstart): the same code in memory, on your machine, then on a cloud provider.",
      "[CLI](/docs/reference/cli): `doctor`, `transcribe` and `say` from the command line.",
    ),
  ],
};

const bargeInVoiceAgents: Post = {
  slug: "barge-in-voice-agents",
  title: "Barge-in: letting callers interrupt a voice agent",
  description:
    "How barge-in works in a voice agent: hearing the caller during a reply, stopping playback, cancelling the model, and picking up the conversation, with TypeScript examples for each step.",
  date: "2026-10-27",
  blocks: [
    p(
      "Barge-in lets a caller talk over a voice agent and be heard: the agent stops speaking, drops the rest of its reply, and answers what the caller just said. It takes three things working together: hearing the caller while the agent is speaking, stopping audio that is already playing, and cancelling the model that was writing the reply. In VoiceAI SDK, `session.converse` does all three when the session supports interruptions.",
    ),
    p(
      "The examples use the planned 1.0 API of VoiceAI SDK, a developer preview, and were not run against live provider accounts. How quickly speech stops after the caller starts talking depends on the provider and the transport, so this post gives no figures.",
    ),
    h2("Barge-in at a glance"),
    table(
      ["Step", "What the session does", "What you control"],
      [
        ["The caller starts talking during a reply", "Voice activity detection hears speech", "Whether the session supports interruptions"],
        ["The reply stops", "Stops the current speech and emits `interrupt`", "`session.on(\"interrupt\", fn)`"],
        ["The model stops", "Aborts `ctx.signal` for the turn", "Passing `ctx.signal` to the model and to any `fetch`"],
        ["The caller finishes", "Waits for `vad.silenceMs` of quiet, then produces a `final` transcript", "`vad.silenceMs`"],
        ["The next turn starts", "Calls your handler with the new text", "What the model is told about the interruption"],
      ],
    ),
    h2("Check that the session can be interrupted"),
    p(
      "Barge-in needs both directions to stream: the session has to hear the caller while it speaks, and stop audio already on its way. `session.capabilities.interruptions` tells you whether the session you opened can. In a pipeline it is true only when the speech-to-text half streams transcripts and the text-to-speech half streams audio.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { cartesia } from "voiceai-sdk/cartesia";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession({ stt: deepgram(), tts: cartesia({ voice: process.env.VOICE_ID }) });

      if (!session.capabilities.interruptions) {
        console.warn(\`\${session.provider} can't be interrupted. Keep replies short.\`);
      }
    `),
    p(
      "When it is `false`, replies play to the end, and `session.interrupt()` still stops speech when you call it. Ask the model for short replies, so the caller doesn't wait long for a turn. With `openai()`, barge-in uses the Realtime API's server-side voice activity detection.",
    ),
    h2("Stop the model with `ctx.signal`"),
    p(
      "When the caller interrupts, the session stops speaking, but a model that is still writing keeps going unless you stop it. Pass `ctx.signal` to the model call and to anything else the handler waits on:",
    ),
    ts(`
      import { streamText } from "ai";

      await session.converse(async (text, ctx) => {
        const res = await fetch("https://api.example.com/account/plan", { signal: ctx.signal });
        const plan = await res.json();

        const result = streamText({
          model: "openai/gpt-5",
          system: \`You answer billing questions. The caller's plan: \${JSON.stringify(plan)}\`,
          messages: [...ctx.history, { role: "user", content: text }],
          abortSignal: ctx.signal,
        });
        return result.textStream;
      });
    `),
    p(
      "When the signal aborts, the lookup and the model stream both stop. Words nobody will hear are not generated, and the next turn starts from what the caller said.",
    ),
    h2("Tell the model it was cut off"),
    p(
      "After an interruption, the model doesn't know the caller missed the end of its last reply, and it may repeat the whole answer. Set a flag on `interrupt` and add a note to the next turn:",
    ),
    ts(`
      import { streamText } from "ai";

      let cutOff = false;
      session.on("interrupt", () => {
        cutOff = true;
      });

      await session.converse((text, ctx) => {
        const note = cutOff ? " The caller interrupted your last reply. Answer what they just said, and don't repeat the old reply." : "";
        cutOff = false;

        const result = streamText({
          model: "openai/gpt-5",
          system: "You answer billing questions in short sentences." + note,
          messages: [...ctx.history, { role: "user", content: text }],
          abortSignal: ctx.signal,
        });
        return result.textStream;
      });
    `),
    h2("Choose when the caller's turn ends"),
    p(
      "Barge-in decides what happens when the caller starts talking. Turn detection decides when they have finished. The session waits for `vad.silenceMs` of quiet before it treats the turn as over:",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { cartesia } from "voiceai-sdk/cartesia";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(
        { stt: deepgram(), tts: cartesia({ voice: process.env.VOICE_ID }) },
        { vad: { silenceMs: 800 } },
      );
    `),
    ul(
      "A shorter value answers sooner, but cuts in when the caller pauses mid-sentence.",
      "A longer value lets the caller pause to think, but every reply starts later.",
    ),
    p(
      "Tune it on recordings of real calls. Whether a provider accepts a custom `silenceMs` depends on the provider; one that can't fails at `createSession` with `unsupported`.",
    ),
    h2("Write replies that survive interruption"),
    ul(
      "**Put the answer first.** If the caller cuts in after one sentence, they should already have what they asked for.",
      "**Keep greetings short.** Callers often start talking before a long greeting ends.",
      "**Avoid long lists.** Offer two options and ask, instead of reading out six.",
      "**Stop from your own code when you need to.** `session.interrupt()` stops the current speech, for example when a supervisor presses Stop in a dashboard.",
    ),
    h2("Common questions"),
    p(
      "**What is the difference between barge-in and turn detection?** Turn detection decides when the caller has finished, after `vad.silenceMs` of quiet. Barge-in decides what happens when the caller starts talking while the agent is still speaking. A voice agent needs both.",
    ),
    p(
      "**Does barge-in work on phone calls?** Yes, through a transport such as `twilioMediaStream(ws)`, as long as `interruptions` is true for the session. How much audio already sent to the call still plays depends on the provider and the transport.",
    ),
    p(
      "**Can background noise trigger barge-in?** It can. Voice activity detection can take noise for speech, and how well it tells them apart depends on the provider. Test with recordings from the places your callers call from, such as cars and busy rooms.",
    ),
    p(
      "**What does the model see on the next turn?** `ctx.history` holds the earlier turns, and your handler gets the caller's new words as `text`. To make the model aware that a reply was cut off, use the `interrupt` flag shown above.",
    ),
    h2("Next steps"),
    ul(
      "[Interruptions and barge-in](/docs/guides/interruptions): every control for interruptions in one place.",
      "[Capabilities](/docs/reference/capabilities): when `interruptions` is true for a provider or a pipeline.",
      "[Latency and audio formats](/docs/guides/latency-and-audio): how `vad.silenceMs` adds to the wait before each reply.",
    ),
  ],
};

const testingVoiceAgents: Post = {
  slug: "testing-voice-agents",
  title: "Testing voice agents without a microphone",
  description:
    "Test a voice agent's replies, silence handling, errors and cleanup in memory with mock(), then check real recordings with local(), with no microphone and no API keys in CI.",
  date: "2026-10-20",
  blocks: [
    p(
      "You can test most of a voice agent without a microphone, because most of it isn't audio. The handler that turns a transcript into a reply, the branches for silence and errors, and the code that closes sessions all run against `mock()`, an in-process provider with scripted transcripts and fake audio. Keep a small set of real recordings for the checks that need real speech recognition.",
    ),
    p(
      "The tests are written against the planned 1.0 API of VoiceAI SDK, a developer preview, and were not run against live providers. The `mock()` tests need no network and no key. The recording checks near the end need `whisper-cli` and `piper` for `local()`.",
    ),
    h2("Test layers at a glance"),
    table(
      ["What you test", "Use", "Needs"],
      [
        ["What the handler replies", "`mock({ transcripts })` and `converse`", "Nothing"],
        ["Silence and unreadable audio", "`mock.audio(\"\")`, which resolves with `ok: false`", "Nothing"],
        ["Provider errors", "`mock({ fail: \"rate_limited\" })`", "Nothing"],
        ["Interrupted turns", "Your handler with your own `AbortController`", "Nothing"],
        ["Real speech recognition", "`local()` on recorded fixtures", "`whisper-cli` and `piper`"],
        ["A specific cloud provider", "The CLI, in a separate scheduled job", "That provider's key"],
      ],
    ),
    h2("Make the provider a parameter"),
    p(
      "Tests can only swap in `mock()` if your code lets them. Take the provider as an argument, with the real one as the default:",
    ),
    ts(`
      // agent.ts
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      type Provider = Parameters<typeof createSession>[0];

      export function openSession(provider: Provider = { stt: deepgram(), tts: elevenlabs({ voice: process.env.VOICE_ID }) }) {
        return createSession(provider, { vad: { silenceMs: 800 } });
      }

      export async function answer(text: string): Promise<string> {
        if (/refund/i.test(text)) return "I can help with a refund. What's the order number?";
        return "I can help with orders and refunds. What do you need?";
      }
    `),
    p(
      "`answer` stands in for a model call. In a real agent, inject the model the same way as the provider, so tests never reach the network.",
    ),
    h2("Run a whole conversation in memory"),
    p(
      "`mock({ transcripts })` scripts what the session hears. Each string becomes one final transcript, in order, and `converse` resolves when the script runs out, so the test ends on its own:",
    ),
    ts(`
      // agent.test.ts
      import { expect, test } from "bun:test";
      import { mock } from "voiceai-sdk/mock";
      import { answer, openSession } from "./agent";

      test("asks for the order number on a refund request", async () => {
        await using session = await openSession(mock({ transcripts: ["hi there", "I'd like a refund"] }));
        const replies: string[] = [];

        await session.converse(async (text) => {
          const reply = await answer(text);
          replies.push(reply);
          return reply;
        });

        expect(replies).toHaveLength(2);
        expect(replies[1]).toContain("order number");
      });
    `),
    p("This runs the same `converse` loop as production, with no transport and no audio device."),
    h2("Test silence and provider errors"),
    p(
      "Audio with no speech is a result, not an error, so assert on `ok` and `reason`. Provider failures are errors, and `mock({ fail })` makes the next call throw the `VoiceError` code you name:",
    ),
    ts(`
      import { expect, test } from "bun:test";
      import { VoiceError } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";
      import { openSession } from "./agent";

      test("silence resolves with ok: false", async () => {
        await using session = await openSession(mock());
        const heard = await session.transcribe(mock.audio(""));

        expect(heard.ok).toBe(false);
        expect(heard.reason).toBe("no_speech");
      });

      test("a rate limit throws a VoiceError", async () => {
        const err = await (async () => {
          await using session = await openSession(mock({ fail: "rate_limited" }));
          await session.transcribe(mock.audio("hello"));
        })().catch((e) => e);

        expect(err).toBeInstanceOf(VoiceError);
        expect(err.code).toBe("rate_limited");
      });
    `),
    p(
      "The second test wraps the session in a function, so it passes whichever call throws. Your app's branch for each case, such as asking the caller to repeat or retrying after a rate limit, can be tested with the same setup.",
    ),
    h2("Test the interrupted path"),
    p(
      "A handler that reads `ctx` can be called directly. Pass it an object with `signal`, `history` and `session`, using a mock session and the signal of an `AbortController` you own. Abort the controller partway through and check that the handler stops its model call and its lookups instead of finishing the reply. `mock()` simulates timings, so this tells you whether your handler reacts to the signal, not how quickly a real provider stops speaking.",
    ),
    h2("Check real recordings with `local()`"),
    p(
      "Mock doesn't recognize real speech: audio not made with `mock.audio` comes back as `no_speech`. For a few end-to-end checks, run recorded fixtures through `local()`, which runs Whisper on the CI machine with no key. Assert on the words that matter rather than the whole text, since another model can differ in filler words and punctuation:",
    ),
    ts(`
      // recordings.test.ts
      import { readFile } from "node:fs/promises";
      import { expect, test } from "bun:test";
      import { local } from "voiceai-sdk/local";
      import { openSession } from "./agent";

      test("hears a refund request in a real recording", async () => {
        await using session = await openSession(local({ model: "base.en" }));
        const heard = await session.transcribe(await readFile("fixtures/refund-request.wav"));

        expect(heard.ok).toBe(true);
        expect(heard.text.toLowerCase()).toContain("refund");
      });
    `),
    h2("Run it in CI"),
    sh(`
      # Unit tests: no keys, no binaries
      bun test agent.test.ts

      # Recording checks: whisper-cli and piper on PATH
      npx voiceai-sdk doctor && bun test recordings.test.ts
    `),
    ul(
      "Leave provider keys out of the unit-test environment. A test that reaches a real provider by mistake then fails instead of calling it.",
      "`await using` closes each session when its test ends, so sessions don't leak between tests.",
      "Cache the Whisper model directory between runs, and keep recording checks in their own job so unit tests stay quick.",
    ),
    h2("Common questions"),
    p(
      "**Can I test barge-in with `mock()`?** Partly. You can test how your handler reacts when `ctx.signal` aborts, and `mock()` emits `speech.start`, `speech.end` and `transcript` in the same order as real providers. Its timings are simulated, so use a real provider to see how quickly speech stops.",
    ),
    p(
      "**Should unit tests call a real provider?** No. They would need a key and a network connection, and could fail for reasons unrelated to your code. Run provider checks in a separate job with the CLI, such as `npx voiceai-sdk transcribe fixtures/hello.wav --provider deepgram --json`.",
    ),
    p(
      "**How do I test what the agent says out loud?** Assert on the text your handler returns. On a mock session, `speak` returns silent PCM about as long as the text would take to say, so you can check `ok` and `durationMs`, but not the words.",
    ),
    p(
      "**Does this work with `node:test`?** Yes. The tests use only the session API. Swap `bun:test` for `node:test` and `node:assert`, and run them with `npx tsx --test`.",
    ),
    h2("Next steps"),
    ul(
      "[Test with mock()](/docs/guides/testing-with-mock): the guide, with `bun:test` and `node:test` versions.",
      "[Mock](/docs/providers/mock): every option and behavior of the mock provider.",
      "[Local (Whisper)](/docs/providers/local): set up whisper.cpp and Piper for recording checks.",
    ),
  ],
};

const streamingTextToSpeech: Post = {
  slug: "streaming-text-to-speech",
  title: "Streaming text-to-speech: start speaking before the reply is done",
  description:
    "Stream a model's reply into text-to-speech so the first words play while the rest is still being written, and play the audio in chunks as it arrives, with TypeScript examples.",
  date: "2026-10-14",
  blocks: [
    p(
      "Streaming text-to-speech means two kinds of streaming: sending text to the speech provider while the model is still writing it, and playing audio chunks as they come back. Do both and the listener hears the first sentence before the model has finished the last one. In VoiceAI SDK, you pass the model's `AsyncIterable<string>` to `session.speak` and iterate the result.",
    ),
    p(
      "The examples are written against the planned 1.0 API of VoiceAI SDK, a developer preview, and were not run against live accounts. How soon the first audio arrives depends on the provider, the model and the network, so this post shows how to measure it instead of quoting figures.",
    ),
    h2("Three ways to speak a reply at a glance"),
    table(
      ["", "Wait, then speak", "Stream audio out", "Stream text in and audio out"],
      [
        ["Call", "`await session.speak(text)`", "`for await (const chunk of session.speak(text))`", "`for await (const chunk of session.speak(textStream))`"],
        ["First sound after", "The reply is written and fully synthesized", "The reply is written and the first chunk is ready", "The first words are written and synthesized"],
        ["Relies on `streamingTts`", "No", "Yes, for chunks before the end", "Yes, for chunks before the end"],
        ["Good for", "Saving a file, short fixed prompts", "Fixed text in a live call", "Model replies in a live call"],
      ],
    ),
    p("Only the last column lets speech overlap with the model's writing. The rest of this post builds up to it."),
    h2("Stream audio out in chunks"),
    p(
      "Awaiting a `Speech` gives you the whole clip. Iterating it gives you `{ data, ms }` chunks as they arrive: audio bytes in the session's format, and how long they play.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { cartesia } from "voiceai-sdk/cartesia";

      await using session = await createSession(cartesia({ voice: process.env.VOICE_ID }), {
        sampleRate: 16000,
        encoding: "pcm16",
      });

      // Raw 16 kHz pcm16 on stdout. Pipe it to a player, or send each chunk over a WebSocket.
      for await (const chunk of session.speak("Your order shipped this morning. It should arrive on Thursday.")) {
        process.stdout.write(chunk.data);
      }
    `),
    p(
      "Whether chunks arrive before the whole clip is synthesized depends on the provider. Check `session.capabilities.streamingTts`. When it is `false`, `speak` still works, but the audio arrives as one chunk at the end.",
    ),
    h2("Stream text in from the model"),
    p(
      "`speak` also takes an `AsyncIterable<string>`. The session sends each piece to the provider as it arrives, so synthesis starts while the model is still writing. With the AI SDK, that is the `textStream` of a `streamText` call:",
    ),
    ts(`
      import { streamText } from "ai";
      import { createSession } from "voiceai-sdk";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";

      await using session = await createSession(elevenlabs({ voice: process.env.VOICE_ID }), {
        sampleRate: 16000,
        encoding: "pcm16",
      });

      const result = streamText({
        model: "openai/gpt-5",
        prompt: "In two short spoken sentences, explain how to return an unused item.",
      });

      for await (const chunk of session.speak(result.textStream)) {
        process.stdout.write(chunk.data);
      }
    `),
    p(
      "Adapters handle text that arrives in pieces in different ways. Per their provider pages, the ElevenLabs adapter buffers streamed text until a sentence boundary before sending it, which keeps intonation natural, and the Cartesia adapter keeps one context per utterance, so pieces are spoken as one sentence. Either way, you pass the stream and the adapter handles it.",
    ),
    h2("Clean the text without buffering it"),
    p(
      "Models write Markdown, and asterisks and pound signs don't belong in speech. Asking for plain sentences in the prompt is the first fix. To filter what slips through, transform the stream piece by piece. Collecting the full text first would undo the streaming.",
    ),
    ts(`
      import { streamText } from "ai";

      // Drop Markdown symbols from each piece as it passes through.
      async function* forSpeech(text: AsyncIterable<string>) {
        for await (const piece of text) yield piece.replace(/[*#_]/g, "");
      }

      const result = streamText({
        model: "openai/gpt-5",
        system: "Answer in plain spoken sentences, with no Markdown, lists or links.",
        prompt: "How do I return an unused item?",
      });

      for await (const chunk of session.speak(forSpeech(result.textStream))) {
        process.stdout.write(chunk.data);
      }
    `),
    h2("Return the stream from converse"),
    p(
      "In a conversation, `session.converse` does the speaking. Return the stream from your handler and the session passes it to `speak` the same way:",
    ),
    ts(`
      import { streamText } from "ai";

      await session.converse((text, ctx) => {
        const result = streamText({
          model: "openai/gpt-5",
          system: "You are a support agent. Start with one short sentence that answers the question.",
          messages: [...ctx.history, { role: "user", content: text }],
          abortSignal: ctx.signal,
        });
        return result.textStream; // not: return await result.text
      });
    `),
    p(
      "A handler that awaits `result.text` and returns a string makes the caller wait for the whole reply before hearing any of it. Returning the stream also lets the session cut it off cleanly: if the caller talks over the reply, speech stops and `ctx.signal` aborts the model. [Barge-in](/blog/barge-in-voice-agents) covers that path.",
    ),
    h2("Measure time to first audio"),
    p("Time from the moment you call the model to the first audio chunk, and to the end of the stream:"),
    ts(`
      import { streamText } from "ai";

      const start = performance.now();
      const result = streamText({ model: "openai/gpt-5", prompt: "In two short sentences, explain how returns work." });

      let first = true;
      for await (const chunk of session.speak(result.textStream)) {
        if (first) {
          console.error("first audio after", Math.round(performance.now() - start), "ms");
          first = false;
        }
        process.stdout.write(chunk.data);
      }
      console.error("last audio after", Math.round(performance.now() - start), "ms");
    `),
    p(
      "Run it many times with your provider, region and prompt, and compare medians. Ask for a short first sentence in the prompt: speech can only start once the model has written something to say.",
    ),
    h2("Common questions"),
    p(
      "**Does streaming change how the voice sounds?** It can. A provider that gets text in pieces has less context for intonation than one that gets a whole paragraph. The adapters handle this per provider, as described above, and the result depends on the provider and the voice.",
    ),
    p(
      "**Which providers stream speech?** Check `streamingTts` on the session, or in the matrix on [Compare providers](/docs/providers). In a pipeline, the flag comes from the `tts` provider.",
    ),
    p(
      "**How do I stop a streamed reply?** In `converse`, barge-in stops it for you. Outside it, call `session.interrupt()`, which stops the current speech right away.",
    ),
    p(
      "**Can I save streamed speech to a file?** Await the `Speech` instead of iterating it to get the complete `audio`, or use the CLI: `npx voiceai-sdk say \"Hello\" --provider elevenlabs --voice \"$VOICE_ID\" --out hello.wav`.",
    ),
    h2("Next steps"),
    ul(
      "[Text-to-speech](/docs/concepts/text-to-speech): `speak`, `say`, voices, speed and format.",
      "[Latency and audio formats](/docs/guides/latency-and-audio): sample rates, encodings, and where the time goes in each turn.",
      "[Capabilities](/docs/reference/capabilities): what `streamingTts` means and how a pipeline combines flags.",
    ),
  ],
};

// Newest first.
export const POSTS: Post[] = [
  addVoiceToYourAiAgent,
  speechToTextNodejs,
  openaiRealtimeApiTypescript,
  twilioVoiceAgentTypescript,
  chooseASpeechToTextApi,
  whisperAndPiperLocally,
  bargeInVoiceAgents,
  testingVoiceAgents,
  streamingTextToSpeech,
];
