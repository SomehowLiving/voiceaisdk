import { h2, p, sh, table, ts, ul } from "@/lib/docs/blocks";
import type { Post } from "./types";

const addVoice: Post = {
  slug: "add-voice-to-your-ai-agent",
  title: "How to add voice to your AI agent in TypeScript",
  description:
    "Your agent takes text and returns text. This post puts speech on both sides of it, starts talking before the model has finished, and handles the caller who interrupts.",
  date: "2026-12-23",
  blocks: [
    p("To add voice to an AI agent, put speech-to-text in front of it and text-to-speech behind it. The agent itself doesn't change: it still takes text and returns text. What takes work is everything around it, such as knowing when the caller has finished, and stopping when they talk over the reply."),
    p("VoiceAI SDK does that part. It is a developer preview that you build from source, and [What is not built yet](/docs/reference/roadmap) is honest about the gaps."),
    h2("The whole server"),
    ts(`
      import { streamText } from "ai";
      import { WebSocketServer } from "ws";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { webSocketAudio } from "voiceai-sdk/ws";

      const system = "You are the support line for a bike shop. Answer in one or two short spoken sentences.";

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
    p("In the page, `connectAudioSocket(\"ws://localhost:8080\")` from `voiceai-sdk/browser` opens the microphone and plays the replies."),
    h2("Return the stream, not the answer"),
    p("The handler returns `textStream` without waiting for the model. The session speaks each sentence as soon as it is complete, so the caller hears the start of the answer while the model is still writing the end."),
    p("That makes the first sentence matter most. A short one starts the voice sooner."),
    h2("Pass the signal on"),
    p("`signal` aborts when the caller interrupts or hangs up. Give it to the model and to any request your handler makes. Otherwise the model keeps writing, and you keep paying, for a reply nobody will hear."),
    h2("Write the prompt for the ear"),
    ul(
      "**Ask for short answers.** People can't skim speech, and they talk over long replies.",
      "**Ask for plain sentences.** Bullet points, Markdown and web addresses sound wrong read aloud.",
      "**Put the answer first.** If the caller cuts in after one sentence, they already have it.",
    ),
    h2("How long is the wait?"),
    p("On a slow home connection we measured 2.6 to 3.6 seconds from the end of the caller's sentence to the start of the reply, with no language model involved. Of that, 0.7 seconds is the silence that tells the session the caller is done. A server close to the provider should do better. `session.on(\"metrics\", ...)` reports the timing of every turn, so you can see where yours goes."),
    h2("Next steps"),
    ul(
      "[Give your agent a voice](/docs/guides/give-your-agent-a-voice): greetings, hanging up, and more.",
      "[Build a phone agent](/docs/guides/build-a-phone-agent): the same loop on a phone number.",
    ),
  ],
};

const bargeIn: Post = {
  slug: "barge-in-voice-agents",
  title: "Barge-in: what it took to let callers interrupt",
  description:
    "Stopping when a caller talks over the reply sounds simple. Running it with real models turned up an eight-second delay, a crash, and an agent that thought callers had heard things they hadn't.",
  date: "2026-12-23",
  blocks: [
    p("Barge-in means a caller can talk over a voice agent and be heard. The agent has to notice, stop the audio, stop the model, and remember how far it got. Our tests for this passed from the start. Then we ran it with real models and real recordings, and three things were wrong."),
    h2("The interruption that took eight seconds"),
    p("With speech generated on our own machine, the agent ignored the caller for 8.1 seconds."),
    p("The runtime that computes the speech doesn't share. While it works on a sentence, nothing else in the program runs, including the code that listens for the caller. The agent wasn't slow to react. It was deaf until the sentence was finished."),
    p("The usual fix is to move the work to another thread. That crashed: the version of the runtime we need brings down the whole program when two threads use it. So each model now runs in its own process. The interruption takes 0.6 seconds, and a crash in a model no longer takes the call with it."),
    h2("The words nobody heard"),
    p("When a reply is cut off, the agent should remember only the part that played. Otherwise it will say \"as I mentioned\" about something the caller never heard."),
    p("We worked that out from how much audio had played compared to how much there was. But when speech streams in, how much there is keeps growing. We were dividing by the audio that had arrived so far, which made it look as if the caller had heard nearly all of it. Across eight real sentences the estimate was off by almost four words on average, and by eleven at worst."),
    p("Now, while a sentence is still arriving, the session estimates its full length from the text. The error is about one word."),
    h2("The noise that wasn't a caller"),
    p("If any sound can interrupt, a passing truck will. The session waits for 0.2 seconds of speech before it stops, and what counts as speech depends on the detector:"),
    table(
      ["Detector", "Recordings kept as one turn", "With noise"],
      [
        ["Built-in, compares loudness", "64 of 73", "52 of 73"],
        ["Silero, a small trained model", "67 of 73", "65 of 73"],
      ],
    ),
    h2("What you write"),
    p("Nothing, for the basic case. `converse` handles interruptions by default. Two things help:"),
    ts(`
      import type { Session } from "voiceai-sdk";

      export async function run(session: Session, ask: (prompt: string, signal: AbortSignal) => Promise<string>) {
        session.on("interrupt", ({ heard }) => console.log("they heard:", heard));

        await session.converse((text, { history, signal }) => {
          const cutOff = history.at(-1)?.interrupted;
          const hint = cutOff ? "They interrupted your last answer. Don't repeat it. " : "";
          return ask(hint + text, signal); // signal stops the model on the next interruption
        });
      }
    `),
    h2("What we took from it"),
    p("None of these showed up with fake models, because fakes answer at once and never hold up the program. If you build a voice agent, test the interruption with the real thing, and listen to what comes out."),
    h2("Next steps"),
    ul(
      "[Interruptions and barge-in](/docs/guides/interruptions): every control.",
      "[Benchmarks](/docs/reference/benchmarks): how we measured.",
    ),
  ],
};

const offline: Post = {
  slug: "run-a-voice-agent-offline",
  title: "Run a voice agent without the cloud",
  description:
    "Four open models can hold a spoken conversation on a laptop with the network off. Here is the setup, what it costs in speed and accuracy, and the traps we hit.",
  date: "2026-12-23",
  blocks: [
    p("You can run a whole voice agent on your own machine: Silero notices speech, Moonshine or Whisper transcribes it, and Kokoro answers. We held a conversation this way on a laptop with its network access cut off. It works, and it is slower and less accurate than a cloud service."),
    h2("Set it up"),
    sh(`
      npm install @huggingface/transformers@3 kokoro-js onnxruntime-node@1.21.0
    `),
    ts(`
      import { createSession, type Transport } from "voiceai-sdk";
      import { device } from "voiceai-sdk/device";

      const vad = device.silero();
      const stt = device.moonshine({ dtype: "q8" });
      const tts = device.kokoro();
      await Promise.all([stt.ext.preload(), tts.ext.preload()]);

      export async function talk(transport: Transport) {
        await using session = await createSession({ vad, stt, tts });
        session.connect(transport);
        await session.converse((text) => \`You said: \${text}\`);
      }
    `),
    h2("What you give up"),
    table(
      ["", "Deepgram", "On the laptop"],
      [
        ["Word errors", "4.6%", "7.7% (Moonshine), 11.7% (Whisper)"],
        ["End of speech to start of reply", "2.6 to 3.6 s", "4.1 to 5.1 s"],
        ["Caller interrupts to reply stops", "0.5 s", "0.6 s"],
      ],
    ),
    p("The recordings are one person reading aloud, and the timings come from a couple of short conversations with nothing else running. With a browser open on the same laptop, offline replies took 6 to 11 seconds. Take all of it as a rough guide. [Benchmarks](/docs/reference/benchmarks) has the details."),
    p("Kokoro is the bottleneck. It needed about 1.2 seconds of work for each second of speech, so anything longer than a sentence had gaps."),
    h2("Traps"),
    ul(
      "**Whisper stops at 30 seconds.** It reads only that much at a time and drops the rest without an error. From a 55-second recording we got about half the words. The SDK now splits long audio at pauses.",
      "**Whisper hears words in silence.** Given nothing, it answered \"you\". The SDK no longer asks it about silent audio.",
      "**Whisper assumes English** in Transformers.js unless you set the language.",
      "**Silero drifts.** Tested on one recording at a time, it was fine. In a long stream with pauses, it noticed some speakers late and missed two of 27. Clearing its memory after a second of silence fixed that.",
      "**Package versions clash.** The latest version of each package installs three copies of a runtime of about 100 MB. The versions above share one.",
    ),
    h2("Use both"),
    p("You don't have to choose. Put the cloud first and the local models behind it, and a call survives a lost connection:"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { device } from "voiceai-sdk/device";

      const session = await createSession({
        vad: device.silero(),
        stt: [deepgram(), device.moonshine()],
        tts: [deepgram(), device.kokoro()],
      });
      session.on("placement", (e) => console.log(\`\${e.stage} moved to \${e.provider}\`));
    `),
    h2("Next steps"),
    ul(
      "[Run without the cloud](/docs/guides/run-offline): the full guide.",
      "[Placement and fallback](/docs/concepts/placement-and-fallback): how the session switches.",
    ),
  ],
};

const testingPost: Post = {
  slug: "testing-voice-agents",
  title: "Testing voice agents without a microphone",
  description:
    "Script the caller, interrupt the reply and take the provider down, all in an ordinary test runner. Then learn what those tests can't catch.",
  date: "2026-12-23",
  blocks: [
    p("You can test most of a voice agent without sound. Replace the provider with a fake that hears what you script, and the conversation becomes ordinary code with ordinary assertions."),
    h2("Script the caller"),
    ts(`
      import assert from "node:assert/strict";
      import { test } from "node:test";
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      test("answers each question", async () => {
        await using session = await createSession(mock({ transcripts: ["are you open today?", "until when?"] }));
        await session.converse((text) => (text.includes("until") ? "Until six." : "Yes, we are."));

        assert.deepEqual(
          session.history.map((turn) => turn.text),
          ["are you open today?", "Yes, we are.", "until when?", "Until six."],
        );
      });
    `),
    h2("Take the provider down"),
    ts(`
      import assert from "node:assert/strict";
      import { test } from "node:test";
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      test("keeps talking when the cloud voice fails", async () => {
        await using session = await createSession({
          tts: [mock({ name: "cloud", failAlways: "rate_limited" }), mock({ name: "local" })],
        });
        const result = await session.speak("Still here.");
        assert.equal(result.ok, true);
        assert.equal(session.placement.tts?.provider, "local");
      });
    `),
    p("To test an interruption, connect a memory transport and play the caller yourself. [Test with mock()](/docs/guides/testing-with-mock) has a complete example."),
    h2("What fakes can't catch"),
    p("Our own suite had 89 passing tests when we first ran the SDK on real models. In one day of real runs we found that:"),
    ul(
      "interruptions took eight seconds, because real models hold up the program and fakes don't",
      "recordings over 30 seconds came back half empty",
      "a wrong key on a live stream was reported as a network problem",
      "one dropped connection lost the caller's sentence",
    ),
    p("Each of those now has a fast test of its own, written after the fact with a fake that misbehaves the same way. That is the useful order: real runs find the problem, fakes keep it from coming back."),
    h2("Check a real provider"),
    p("`conformance` runs the same checks against any provider, and compares transcripts with recordings you supply:"),
    ts(`
      import { conformance } from "voiceai-sdk/provider/testing";
      import { deepgram } from "voiceai-sdk/deepgram";

      // ./recordings holds pairs such as hello.wav and hello.txt
      await conformance(deepgram(), { audio: "./recordings" });
    `),
    h2("Next steps"),
    ul(
      "[Test with mock()](/docs/guides/testing-with-mock): the guide.",
      "[Write a provider](/docs/providers/custom): use the suite on your own adapter.",
    ),
  ],
};

export const POSTS: Post[] = [bargeIn, offline, addVoice, testingPost];
