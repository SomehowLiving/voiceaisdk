import { type DocPage, h2, h3, note, p, sh, table, tip, ts, ul, warn } from "../blocks";

const section = "Guides";

const agentVoice: DocPage = {
  slug: "guides/give-your-agent-a-voice",
  title: "Give your agent a voice",
  description: "Put a language model inside a spoken conversation, with replies that start before the model has finished writing.",
  section,
  blocks: [
    h2("The short way"),
    p("[`agent()`](/docs/reference/agent) holds the whole agent in one place, and [`auto()`](/docs/concepts/auto) picks the speech providers from the keys you have:"),
    ts(`
      import { WebSocketServer } from "ws";
      import { agent, auto, createSession } from "voiceai-sdk";
      import { webSocketAudio } from "voiceai-sdk/ws";

      const shop = agent({
        model: "groq/openai/gpt-oss-20b",
        instructions: "You help callers of a bike shop.",
        greeting: "Hello, what can I do for you?",
      });

      new WebSocketServer({ port: 8080 }).on("connection", async (socket) => {
        await using session = await createSession(auto(), { language: "en" });
        session.connect(webSocketAudio(socket));
        await session.converse(shop);
      });
    `),
    p("The rest of this page does the same by hand, for when you already have an agent."),
    h2("Bring your own agent"),
    p("`session.converse` calls your function with what the caller said and speaks what you return. If your agent already takes text and returns text, that is all the wiring there is."),
    h2("Stream the model's reply"),
    p("Return an async iterable of text instead of a string. The session speaks each sentence as soon as it is complete, so the caller doesn't wait for the whole answer. This example uses the AI SDK, but any stream of strings works."),
    ts(`
      import { streamText } from "ai";
      import { WebSocketServer } from "ws";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { webSocketAudio } from "voiceai-sdk/ws";

      const system = "You help callers of a bike shop. Answer in one or two short spoken sentences.";

      new WebSocketServer({ port: 8080 }).on("connection", async (socket) => {
        await using session = await createSession(deepgram(), { language: "en" });
        session.connect(webSocketAudio(socket));

        await session.converse((text, { history, signal }) => {
          const { textStream } = streamText({
            model: process.env.MODEL!,
            system,
            messages: [
              ...history.map((turn) => ({ role: turn.role, content: turn.text })),
              { role: "user" as const, content: text },
            ],
            abortSignal: signal,
          });
          return textStream;
        });
      });
    `),
    ul(
      "**`history`** holds the earlier turns as `{ role, text, interrupted? }`. You don't need to store the conversation yourself.",
      "**`signal`** aborts when the caller interrupts or hangs up. Pass it to the model, so it stops writing a reply nobody will hear.",
    ),
    h2("Say something first"),
    p("Speak before you start listening for turns. `say` resolves once the caller has heard it."),
    ts(`
      import type { Session } from "voiceai-sdk";

      export async function run(session: Session, name: string) {
        await session.say\`Hi \${name}, this is the bike shop. What can I do for you?\`;
        await session.converse(() => "One moment.");
      }
    `),
    h2("Let the agent hang up"),
    p("Close the session from the handler. Return the goodbye first, and close once it has been spoken:"),
    ts(`
      import type { Session } from "voiceai-sdk";

      export async function run(session: Session) {
        let finished = false;
        session.on("speech.end", ({ interrupted }) => {
          if (finished && !interrupted) void session.close();
        });

        await session.converse((text) => {
          finished = /\\b(bye|that's all)\\b/i.test(text);
          return finished ? "Thanks for calling. Goodbye." : "Anything else?";
        });
      }
    `),
    p("With a model, give it a tool that sets the same flag."),
    h2("Write for the ear"),
    ul(
      "**Ask for short answers.** People can't skim speech, and they talk over long replies.",
      "**Ask for plain sentences.** Lists, Markdown and web addresses sound wrong read aloud.",
      "**Put the answer first.** If the caller cuts in after one sentence, they already have it.",
    ),
    h2("Next steps"),
    ul(
      "[Interruptions and barge-in](/docs/guides/interruptions): what happens when the caller talks over the agent.",
      "[Latency and audio formats](/docs/guides/latency-and-audio): where the waiting time goes.",
      "[Test with mock()](/docs/guides/testing-with-mock): check the whole loop without a microphone.",
    ),
  ],
};

const phoneAgent: DocPage = {
  slug: "guides/build-a-phone-agent",
  title: "Build a phone agent",
  description: "Answer calls on a Twilio number, detect turns well on a noisy line, and end the call cleanly.",
  section,
  blocks: [
    p("This guide builds a small server that answers a phone number. [Twilio](/docs/integrations/twilio) covers the transport itself."),
    h2("The server"),
    ts(`
      import { createServer } from "node:http";
      import { WebSocketServer } from "ws";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { device } from "voiceai-sdk/device";
      import { twilioMediaStream } from "voiceai-sdk/twilio";

      async function answer(text: string): Promise<string> {
        return \`I heard: \${text}. Is that right?\`; // your agent goes here
      }

      const server = createServer((request, response) => {
        response.setHeader("content-type", "text/xml");
        response.end(\`<Response><Connect><Stream url="wss://\${request.headers.host}/media" /></Connect></Response>\`);
      });

      new WebSocketServer({ server, path: "/media" }).on("connection", async (socket) => {
        await using session = await createSession(
          { vad: device.silero(), stt: deepgram(), tts: deepgram() },
          { language: "en", idleTimeoutMs: 60_000, timeoutMs: 15 * 60_000 },
        );
        session.connect(twilioMediaStream(socket));
        session.on("error", (error) => console.error(error.code, error.message));

        await session.say\`Thanks for calling. How can I help?\`;
        await session.converse((text) => answer(text));
      });

      server.listen(3000);
    `),
    h2("Why these choices"),
    ul(
      "**Silero for turns.** Phone lines are noisy. In our test with added noise, Silero kept 65 of 73 recordings as one turn and the built-in detector 52.",
      "**Two timeouts.** `idleTimeoutMs` ends a call that went quiet. `timeoutMs` caps every call, so a stuck one can't run up a bill.",
      "**An error listener.** One failed transcription doesn't end the call. The session emits `error` and keeps listening.",
    ),
    h2("Keep going when the cloud fails"),
    p("Add local models as fallbacks. The call continues on them if Deepgram can't be reached."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { device } from "voiceai-sdk/device";

      const moonshine = device.moonshine({ dtype: "q8" });
      const kokoro = device.kokoro();
      await Promise.all([moonshine.ext.preload(), kokoro.ext.preload()]); // at startup

      export const openSession = () =>
        createSession({
          vad: device.silero(),
          stt: [deepgram(), moonshine],
          tts: [deepgram(), kokoro],
        });
    `),
    p("Preload the models when the server starts. Loading them took about three seconds each on our laptop, which is too long in the middle of a call."),
    h2("Next steps"),
    ul(
      "[One session per caller](/docs/guides/per-caller-sessions): pick up where a dropped call left off.",
      "[Security](/docs/reference/security): check that requests come from Twilio.",
    ),
  ],
};

const offline: DocPage = {
  slug: "guides/run-offline",
  title: "Run without the cloud",
  description: "Hold a whole spoken conversation on your own server, with no key and no network.",
  section,
  blocks: [
    p("Four open models cover every stage: Silero notices speech, Moonshine or Whisper transcribes it, and Kokoro speaks. We ran a full conversation this way with the network switched off."),
    h2("Install the models' packages"),
    sh(`
      npm install @huggingface/transformers@3 kokoro-js onnxruntime-node@1.21.0
    `),
    p("[Install](/docs/getting-started/installation) explains why these versions go together."),
    h2("Load everything at startup"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { device } from "voiceai-sdk/device";

      const cacheDir = "/var/models";
      const vad = device.silero({ model: \`\${cacheDir}/silero_vad_v5.onnx\` });
      const stt = device.moonshine({ cacheDir, dtype: "q8" });
      const tts = device.kokoro({ cacheDir });

      await Promise.all([stt.ext.preload(), tts.ext.preload()]);

      export const openSession = () => createSession({ vad, stt, tts });
    `),
    p("The first run needs a network to download the models, about 160 MB in all. Later runs read them from `cacheDir`. Silero takes a file path, so you download that one yourself; without `model` it fetches its 2 MB from a CDN each time the process starts."),
    h2("Share the models"),
    p("Create the providers once and use them for every session, as above. Each `device.moonshine()` you create loads its own copy into memory."),
    h2("What to expect"),
    table(
      ["On our laptop CPU", "Measured"],
      [
        ["End of speech to start of reply", "4.1 to 5.1 s"],
        ["Caller interrupts to reply stops", "0.6 s"],
        ["Kokoro, per second of speech", "About 1.2 s of work"],
        ["Moonshine word errors", "7.7%"],
      ],
    ),
    p("With a browser running on the same laptop, replies took 6 to 11 seconds."),
    p("Kokoro is the slow part. Keep replies to a sentence or two, or let the cloud speak and keep the listening local."),
    warn(undefined, "One conversation keeps a laptop CPU busy. Test how many calls your server can hold before you rely on this."),
    h2("Next steps"),
    ul(
      "[Whisper and Moonshine](/docs/providers/whisper) and [Kokoro](/docs/providers/kokoro): every option.",
      "[Benchmarks](/docs/reference/benchmarks): how these numbers were measured.",
    ),
  ],
};

const perCaller: DocPage = {
  slug: "guides/per-caller-sessions",
  title: "One session per caller",
  description: "Use a key so a caller who reconnects gets the same session, with its history.",
  section,
  blocks: [
    p("Calls drop. Give each session a key, and a caller who comes back within a few minutes continues the same conversation."),
    h2("Open by key"),
    ts(`
      import { createSession, type Transport } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      export async function handleCall(caller: string, transport: Transport) {
        const session = await createSession(deepgram(), {
          key: \`caller:\${caller}\`,
          idleTimeoutMs: 10 * 60_000,
        });
        session.connect(transport);

        const returning = session.history.length > 0;
        if (returning) await session.say\`Welcome back. Where were we?\`;
        else await session.say\`Hello. How can I help?\`;

        await session.converse((text) => \`You said: \${text}\`);
      }
    `),
    p("If a live session has that key, `createSession` returns it. Otherwise it opens a new one."),
    ul(
      "**Don't use `await using` here.** It would close the session when the first call ends, and there would be nothing to come back to.",
      "**Set `idleTimeoutMs`.** With no one connected, it is what eventually closes the session.",
    ),
    h2("One server only"),
    warn(
      undefined,
      "Live sessions are kept in the memory of one process. A caller who reaches a different server, or the same one after a restart, starts fresh.",
    ),
    p("If you run more than one server, route each caller to the same one, or save `session.history` in your own database when a call ends and pass it to your model on the next."),
    h2("Find sessions"),
    ts(`
      import { getSession, listSessions } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      for (const { id, key, startedAt, state } of await listSessions(deepgram())) {
        console.log(id, key, startedAt, state);
      }

      export async function hangUp(id: string) {
        const session = await getSession(deepgram(), id);
        await session.close();
      }
    `),
  ],
};

const interruptions: DocPage = {
  slug: "guides/interruptions",
  title: "Interruptions and barge-in",
  description: "What the session does when a caller talks over the reply, and what you can control.",
  section,
  blocks: [
    p("People interrupt. When the caller asks for the floor during a reply, `converse` stops speaking and listens. An \"okay\" doesn't stop it. You don't have to write anything for this to work."),
    h2("What happens"),
    table(
      ["Step", "What the session does"],
      [
        ["The caller talks for `minSpeechMs`", "Decides it is speech, not a cough"],
        ["As their words arrive", "Checks whether they want the floor. The reply goes on until that is clear"],
        ["If they do", "Stops the reply and drops audio already queued on the phone or in the browser"],
        ["At the same time", "Aborts `signal`, so your model stops writing"],
        ["Then", "Records only the words the caller heard, and emits `interrupt`"],
        ["When the caller stops", "Calls your handler with what they said"],
      ],
    ),
    p("In our live tests the reply stopped 0.6 to 2.1 seconds after the caller started, mostly depending on how soon the provider sends the first words."),
    h2("What doesn't stop the reply"),
    table(
      ["Heard during a reply", "What the session does"],
      [
        ["\"Okay\", \"mm-hmm\", \"haan, theek hai\"", "Keeps talking, and doesn't answer it"],
        ["The agent's own voice, from a loudspeaker", "Ignores it, and keeps any words the caller added"],
        ["\"Yes\", right after the agent asked something", "Treats it as an answer"],
        ["\"Stop\", \"wait\", \"no\", or anything else", "Stops and listens"],
      ],
    ),
    p("What it skips is reported as an `ignored` event, not as a `transcript`. The word lists cover English, Hindi and other major Indian languages, Spanish, French, German, Italian, Portuguese and Dutch, with a few words of Chinese and Japanese. In other languages, every word stops the reply. We tested this live in English and Hindi only."),
    p("Echo is recognized by its words, so it can go wrong when the agent is loud and the caller talks over it: some providers write down only one of the two voices. Keep echo cancellation on, or use headphones."),
    h2("The model knows it was cut off"),
    p("An interrupted reply is marked in the history, and its text ends where the caller stopped it. Tell the model what that means:"),
    ts(`
      import type { HistoryItem } from "voiceai-sdk";

      export const toMessages = (history: readonly HistoryItem[]) =>
        history.map((turn) => ({
          role: turn.role,
          content: turn.interrupted ? \`\${turn.text}... [the caller interrupted here]\` : turn.text,
        }));
    `),
    p("The cut-off point is an estimate from how much audio had played. In our tests it was usually right to within a few words."),
    h2("The caller who wasn't finished"),
    p("Sometimes a caller pauses and carries on just as the agent is about to answer. If the reply has not started, the session waits and hands your handler both parts as one turn."),
    p("It also waits up to 1.5 seconds longer when the words sound unfinished, as in \"My order number is\" or \"I want to\". This works in the languages above except Chinese and Japanese. Change the wait with `vad.unfinishedMs`, or set it to `0` to turn it off."),
    h2("Control it"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), {
        vad: { silenceMs: 600, minSpeechMs: 250 },
        interruptions: true, // false plays every reply to the end, "immediate" stops at any speech
      });

      session.on("interrupt", ({ heard, text }) => {
        console.log(\`The caller heard \${heard.length} of \${text.length} characters\`);
      });
    `),
    ul(
      "**`minSpeechMs`** higher ignores more coughs and background voices, but reacts later.",
      "**`silenceMs`** lower answers sooner, but cuts in when people pause to think.",
      "**`interruptions: \"immediate\"`** stops at any speech without waiting for words. It reacts sooner, but \"okay\" and echo stop the reply too.",
      "**`session.interrupt()`** stops the current reply from your own code.",
    ),
    p("To ignore other people in the room, see [Listen to one person](/docs/guides/main-speaker)."),
    tip(undefined, "Too many false interruptions usually means background noise. Try [Silero](/docs/providers/silero) before you raise `minSpeechMs`."),
  ],
};

const languages: DocPage = {
  slug: "guides/languages",
  title: "Speak several languages",
  description: "Follow callers who move between languages, such as Hindi and English, in the middle of a call.",
  section,
  blocks: [
    p("List the languages your agent speaks. The call starts in the first one, and follows the caller when they switch:"),
    ts(`
      import { agent, auto, createSession } from "voiceai-sdk";

      await using session = await createSession(auto(), { language: ["hi", "en"] });

      session.on("language", ({ from, language }) => console.log(\`\${from} to \${language}\`));

      export const run = () =>
        session.converse(agent({ model: "groq/openai/gpt-oss-20b", instructions: "You take pizza orders." }));
    `),
    p("`agent()` tells the model which languages it can use and which one the caller is speaking. In your own handler, read `session.language`, and answer in that language's usual script, because the script decides how a reply is read aloud."),
    h2("When it switches"),
    ul(
      "**The caller says something in another language.** From the second turn on, it takes at least three words in a language with Latin letters, or two in any other.",
      "**The agent answers in another language**, for example after \"Can you speak Hindi?\".",
      "**Not for words that people use in every language**, such as \"okay\", \"hello\", \"thank you\" or a number.",
      "**Not for a few borrowed words.** \"मेरा order cancel कर दो\" stays Hindi.",
    ),
    p("Languages with different scripts, such as Hindi and English, are told apart by the letters of the transcript. For languages that share a script, such as Spanish and English, the session relies on what the provider detected. Cartesia's and AssemblyAI's live streams do not report that, so a call cannot follow the caller between such languages with them."),
    h2("Providers"),
    table(
      ["Provider", "Listening in several languages"],
      [
        ["Sarvam", "Detects the language of each turn, once the caller has finished. No partial transcripts"],
        ["ElevenLabs, OpenAI", "Live, told which languages to expect"],
        ["AssemblyAI", "Live, told which languages to expect. Does not report which one it heard"],
        ["Cartesia", "Live. Does not report which language it heard"],
        ["Deepgram", "Live with Nova-3, in 55 languages. With others, it only hears the current one"],
        ["Groq", "Detects the language of each turn. If it is not one of yours, it transcribes again in the current one"],
        ["Whisper on the device", "Cannot detect languages. It only hears the current one"],
      ],
    ),
    p("Every provider has to know every language on the list, or `createSession` fails with `unsupported`. `auto()` leaves out the ones that don't."),
    p("**The voice stays the same person.** Sarvam and Cartesia speak English with the voice of the other language on the list, because an English voice reads Hindi with a heavy accent. ElevenLabs has one voice for everything. Other providers change the voice with the language, unless you set `voice`."),
    h2("What we tested"),
    p("We held live calls that moved between Hindi and English with Sarvam, Deepgram, Cartesia, ElevenLabs, AssemblyAI and Groq listening. All of them followed. The callers were generated voices, with one or two calls for each provider. Other pairs of languages, and OpenAI, have not been tried live."),
  ],
};

const mainSpeaker: DocPage = {
  slug: "guides/main-speaker",
  title: "Listen to one person",
  description: "Ignore other people and televisions near the caller, and hear from the sound of a pause whether they have finished.",
  section,
  blocks: [
    p("By default, the session takes every voice for the caller's. Somebody talking in the same room gets an answer, or cuts off a reply. Small models that run next to your code can help. All of them are off until you ask for them."),
    h2("Only the caller"),
    sh("npm install onnxruntime-node"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { device } from "voiceai-sdk/device";

      const model = device.voiceprint({ cacheDir: "./models" }); // share them between calls
      const isolator = device.isolator({ cacheDir: "./models" });

      await using session = await createSession(deepgram(), {
        mainSpeaker: { model, isolator },
      });

      session.on("ignored", ({ reason }) => {
        if (reason === "speaker") console.log("Somebody else was talking");
      });
    `),
    p("The first clear voice of a call is the caller. The session learns it as they talk, so it helps to open with a question that takes a full sentence to answer. It also learns the other voices it hears, to tell them apart better. This works with every speech-to-text provider and language. Voiceprints stay in memory and are gone when the session closes."),
    table(
      ["Heard", "What the session does"],
      [
        ["Somebody else, while the caller is quiet", "Ignores it, and emits `ignored` with the reason `speaker`"],
        ["Somebody else, during a reply", "Keeps talking"],
        ["Somebody else, right after the caller", "Ends the caller's turn there and answers it"],
        ["The caller, with a quieter voice behind them", "Listens to the whole turn. The words behind may still be transcribed"],
        ["Less than a second of speech, like \"yes\"", "Ignores it if it sounds little like the caller or comes from further away. When in doubt, listens"],
        ["A new voice, after 30 seconds without the caller", "Accepts it as well, in case the phone was passed on"],
      ],
    ),
    h3("Remove the other voices"),
    p("`model` recognizes voices, but it needs about a second of speech, and can't pull two voices apart. `isolator` removes other people and noise from the sound before speech detection and transcription hear it. The session teaches it the caller's voice during the call. What it removes completely is not reported as `ignored`, because the session never hears it."),
    p("It takes about a third of a CPU core per call on a laptop, and adds about 50 ms. On a server, every call gets its own process. If the computer can't keep up, the session reports an `error` and goes on without it."),
    h3("Turn off automatic volume"),
    p("Browsers raise the volume when it is quiet, which makes somebody across the room as loud as the caller. Ask for the microphone without it, and distance helps to tell people apart. In our tests nothing made a bigger difference."),
    ts(`
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      });
    `),
    h3("How strict to be"),
    p("Sometimes it isn't clear who is talking. `strictness` decides what happens then:"),
    table(
      ["`strictness`", "What it does", "Good for"],
      [
        ["`\"relaxed\"`", "Listens when in doubt. Ignores distance, and takes every short remark for the caller's", "Phone calls, where nobody else is near"],
        ["`\"balanced\"`", "Ignores people who are clearly further away, and short remarks that sound little like the caller", "Most calls. The default"],
        ["`\"strict\"`", "Ignores when in doubt, and never accepts a new voice. It also misses more of the caller's own short answers, like \"yes\"", "Noisy rooms"],
      ],
    ),
    h3("Options"),
    table(
      ["Option", "What it does", "Default"],
      [
        ["`model`", "Recognizes voices", "Required"],
        ["`strictness`", "What to do when it isn't clear who is talking", "`\"balanced\"`"],
        ["`isolator`", "Removes everybody but the caller from the sound: `device.isolator()`", "Off"],
        ["`sample`", "A few seconds of the caller, as 16 kHz mono PCM, when you know who will call", "Learned from the call"],
        ["`threshold`", "How alike a voice must be, from 0 to 1. Higher ignores more people, and at some point the caller", "`0.3`, and 0.05 lower for the first few seconds of the caller"],
        ["`acceptAfterMs`", "How long the caller must be away before a new voice is accepted", "`30000`, or never when `\"strict\"`"],
      ],
    ),
    h3("How well it works"),
    p("We made 12 live calls with generated voices in English and Hindi, and a second person further from the microphone. Each call ran once without and once with the `isolator`:"),
    table(
      ["In the call", "`model` only", "With `isolator`"],
      [
        ["Short remarks by somebody else that got an answer", "22 of 24", "9 of 24"],
        ["Whole sentences by somebody else that got an answer", "2 of 12", "1 of 12"],
        ["The caller's sentences and numbers that were heard", "9 of 12", "12 of 12"],
        ["The caller heard correctly while somebody else talked", "5 of 12", "6 of 12"],
      ],
    ),
    p("Those calls ran before `strictness` existed, and behaved like `\"relaxed\"`. We compared the settings in simulated calls between generated voices, each caller with the most similar other voice. These calls only test who is heard, not the transcription:"),
    table(
      ["In the simulated calls", "Automatic volume, `\"relaxed\"`", "No automatic volume, `\"balanced\"`", "No automatic volume, `\"strict\"`"],
      [
        ["Sentences by somebody else that were heard", "12 of 18", "2 of 27", "1 of 27"],
        ["Short remarks by somebody else that were heard", "12 of 24", "2 of 36", "2 of 36"],
        ["The caller's sentences and numbers that were heard", "23 of 30", "43 of 45", "42 of 45"],
        ["The caller's short remarks that were heard", "10 of 12", "15 of 18", "11 of 18"],
      ],
    ),
    p("Without automatic volume, the other person was 6 to 14 dB quieter than the caller. Somebody who sounds alike and is just as loud still gets through more than half of the time, with every setting."),
    p("The next tests used `model` only, with 14 generated voices. Alone, the caller was recognized in 14 of 14 sentences, and somebody else was ignored in 13 of 14. In rougher simulated calls, with room echo and noise, it kept 106 of 112 of the caller's sentences and ignored 99 of 112 of somebody else's. In five live calls through Deepgram, Groq and Sarvam, it ignored the second person, except for one scrap of a sentence, which we then fixed."),
    ul(
      "**Two people at once is the hard case.** With a second voice about half as loud as the caller, parts of the caller's sentence were sometimes ignored.",
      "**If somebody else talks first,** they are taken for the caller. Pass a `sample` if that matters.",
      "**Interruptions take longer,** because a reply only stops after about a second of the caller's voice.",
      "**It isn't a security check.** It tells voices apart, but doesn't prove who is calling.",
    ),
    warn(undefined, "In some places a voiceprint counts as biometric data, even when it is never stored. Check whether you need the caller's consent."),
    h2("Hear when they have finished"),
    p("A pause can end a sentence or interrupt it. The session [looks at the words](/docs/guides/interruptions) to tell. `endOfTurn` also listens to how the caller sounds, which helps in sentences like \"I went to the shop and\", and in languages without a word list."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { device } from "voiceai-sdk/device";

      await using session = await createSession(deepgram(), {
        endOfTurn: device.smartTurn({ cacheDir: "./models" }),
      });
    `),
    p("When the caller doesn't sound finished, the session waits up to `vad.unfinishedMs` longer. In our test with generated voices, it noticed 20 of 24 unfinished sentences, but also took 5 of 28 finished ones for unfinished. Those answers came up to 1.5 seconds later."),
    h2("The models"),
    table(
      ["Model", "Size", "License"],
      [
        ["`device.voiceprint()`: [WeSpeaker](https://github.com/wenet-e2e/wespeaker) ResNet34-LM, trained on VoxCeleb", "26 MB", "CC BY 4.0, which asks you to credit the authors"],
        ["`device.isolator()`: [voice-isolator-cpu](https://huggingface.co/Scicom-intl/voice-isolator-cpu) by Scicom", "28 MB", "Apache 2.0"],
        ["`device.smartTurn()`: [Smart Turn](https://github.com/pipecat-ai/smart-turn) v3.2 by Pipecat, for 23 languages", "9 MB", "BSD 2-Clause"],
      ],
    ),
    p("They are downloaded on first use. Without `cacheDir`, that happens every time your program starts. On a server they run in their own process, and each check took about a tenth of a second on a laptop. If one fails, the session reports an `error` once and goes on without it."),
    note(undefined, "Browsers can't download the voiceprint model from its default address. Host the file yourself and pass its URL as `model`. We haven't tested these models in a browser."),
  ],
};

const testing: DocPage = {
  slug: "guides/testing-with-mock",
  title: "Test with mock()",
  description: "Run whole conversations in a test runner, including interruptions and provider failures, with no microphone and no network.",
  section,
  blocks: [
    p("Your handler is a function from text to text, so you can test it directly. To test the conversation around it, use `mock()`."),
    h2("Script a conversation"),
    ts(`
      import assert from "node:assert/strict";
      import { test } from "node:test";
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      const answer = (text: string) => (text.includes("hours") ? "We open at nine." : "How can I help?");

      test("tells callers the opening hours", async () => {
        await using session = await createSession(mock({ transcripts: ["hello", "what are your hours?"] }));
        await session.converse(answer);
        assert.equal(session.history.at(-1)?.text, "We open at nine.");
      });
    `),
    h2("Test an interruption"),
    p("With a memory transport, your test plays the caller. `playback: \"manual\"` lets it decide how much of the reply has been heard."),
    ts(`
      import assert from "node:assert/strict";
      import { test } from "node:test";
      import { setTimeout } from "node:timers/promises";
      import { createSession, memoryTransport } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      test("remembers only what the caller heard", async () => {
        await using session = await createSession(mock());
        const { transport, caller } = memoryTransport({ playback: "manual" });
        session.connect(transport);

        const interrupted = new Promise<string>((resolve) => session.on("interrupt", (e) => resolve(e.heard)));
        const done = session.converse(() => "Once upon a time there was a fox who lived in a wood.");

        caller.send(mock.samples("tell me a story"));
        caller.silence(1000);
        while (transport.written() < 16_000) await setTimeout(5); // wait for a second of audio

        caller.listen(16_000); // the caller hears that second, and no more
        caller.send(mock.samples("stop"));
        assert.ok((await interrupted).startsWith("Once upon"));

        caller.hangup();
        await done;
      });
    `),
    h2("Test a provider failure"),
    p("Give two mocks different names, and make the first one fail:"),
    ts(`
      import assert from "node:assert/strict";
      import { test } from "node:test";
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      test("switches to the local model when the cloud is down", async () => {
        await using session = await createSession({
          stt: [mock({ name: "cloud", failAlways: "network" }), mock({ name: "local" })],
        });
        const result = await session.transcribe(mock.audio("still here"));
        assert.equal(result.text, "still here");
        assert.equal(session.placement.stt?.provider, "local");
      });
    `),
    h2("What mocks can't tell you"),
    p("The mock never blocks, never mishears and always answers at once. When we first ran the SDK on real models, we found problems that every mock test had missed. Before you ship, run a few real recordings through your real providers."),
    note(undefined, "[Write a provider](/docs/providers/custom) covers `conformance`, which checks a provider against real recordings."),
  ],
};

const latency: DocPage = {
  slug: "guides/latency-and-audio",
  title: "Latency and audio formats",
  description: "Where the wait before a reply comes from, how to measure it, and which audio formats go in and out.",
  section,
  blocks: [
    p("The number callers feel is the gap between the end of their sentence and the start of the answer. It has four parts, and you can measure each one."),
    h2("Where the time goes"),
    table(
      ["Part", "Set by", "How to shorten it"],
      [
        ["Waiting to be sure the caller is done", "`vad.silenceMs`, 700 ms by default", "Lower it, at the risk of cutting people off"],
        ["Finishing the transcript", "The speech-to-text provider", "Use one that streams, so most of the work is done while the caller talks"],
        ["Writing the reply", "Your handler", "Return a stream, and ask for a short first sentence"],
        ["Producing the first audio", "The text-to-speech provider", "Use one that streams"],
      ],
    ),
    h2("Measure it"),
    p("The session emits `metrics` after every turn:"),
    ts(`
      import type { Session } from "voiceai-sdk";

      export function logLatency(session: Session) {
        session.on("metrics", ({ transcribeMs, replyMs, totalMs, stt, tts }) => {
          console.log(\`\${stt}: \${transcribeMs} ms, reply with \${tts}: \${replyMs} ms, total: \${totalMs} ms\`);
        });
      }
    `),
    p("`totalMs` starts when the turn is judged finished, so add `silenceMs` to get what the caller waited. `replyMs` covers your handler and the first audio together, plus the extra wait if the caller sounded unfinished."),
    p("On a slow home connection we measured 2.6 to 3.6 seconds with Deepgram, silence included and with no language model in the loop. [Benchmarks](/docs/reference/benchmarks) has the details. Run this close to your providers and expect to do better."),
    h2("Audio in"),
    p("WAV files are recognized by their header. For raw audio, tell the session what it is getting:"),
    table(
      ["Option", "Values", "Default"],
      [
        ["`encoding`", "`pcm16` (16-bit little-endian) or `mulaw`", "`pcm16`"],
        ["`sampleRate`", "`8000`, `16000`, `24000`, `48000`", "`16000`"],
      ],
    ),
    p("These describe audio you pass to `transcribe` and `listen`, and the audio `speak` returns. A connected transport knows its own format, and the session converts between them."),
    h2("Audio out"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram(), { sampleRate: 24000 });

      const raw = await session.speak("Raw samples."); // pcm16, no header
      const file = await session.speak("A playable file.", { format: "wav" });
      const phone = await session.speak("For a phone line.", { format: "mulaw" });
      console.log(raw.format, file.format, phone.format);
    `),
    p("Opus, MP3 and other compressed formats are refused with `unsupported`. Decode them before you pass them in."),
  ],
};

const cleanup: DocPage = {
  slug: "guides/cleanup",
  title: "Clean up sessions",
  description: "Make sure every session closes, so calls don't linger and cost money.",
  section,
  blocks: [
    p("An open session can hold a connection to a paid service. There are three ways it closes: you close it, its scope ends, or a timeout does it."),
    h2("Let the scope close it"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      export async function transcribeOnce(audio: Uint8Array) {
        await using session = await createSession(mock());
        return session.transcribe(audio);
      } // closed here, even if transcribe throws
    `),
    h2("Set timeouts on calls"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      const session = await createSession(deepgram(), {
        idleTimeoutMs: 60_000, // nothing heard or said for a minute
        timeoutMs: 30 * 60_000, // no call is longer than this
      });
      session.on("close", ({ reason }) => console.log("closed:", reason)); // "closed", "idle" or "timeout"
    `),
    p("There are no timeouts by default. Set both for anything a stranger can start."),
    h2("Close everything on shutdown"),
    ts(`
      import { getSession, listSessions } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      process.on("SIGTERM", async () => {
        const provider = deepgram();
        for (const { id } of await listSessions(provider)) {
          await (await getSession(provider, id)).close();
        }
        process.exit(0);
      });
    `),
    p("`listSessions` returns every open session in this process that uses the provider, on its own or in a pipeline."),
    h2("What closing does"),
    ul(
      "Stops any reply and any transcription in progress. Calls that were waiting fail with `closed`.",
      "Disconnects the transport.",
      "Leaves on-device models loaded, because other sessions use them. They don't keep your program running.",
    ),
  ],
};

export const guidePages: DocPage[] = [agentVoice, phoneAgent, offline, perCaller, interruptions, mainSpeaker, languages, testing, latency, cleanup];
