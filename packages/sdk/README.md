# voiceai-sdk

> Pre-release. `voiceai-sdk` is a working name and the package is marked `private` so it cannot be published by accident.

One TypeScript API for voice agents in which each stage (voice activity detection, speech-to-text, text-to-speech) can run **on the device**, **on your server** or **in the cloud**, with ordered fallbacks between them. Your code is the same wherever a stage runs; the session reports where each stage actually ran.

- Pure ESM on web-standard APIs. Runs in Node 22+, Bun and browsers. No runtime dependencies.
- On-device models (Silero, Whisper, Moonshine, Kokoro) are optional peer packages, loaded only if you use them.
- Barge-in that listens to the words: "stop" stops the reply, while "okay" and the agent's own voice from a loudspeaker do not. The history keeps only what the caller actually heard.
- Waits a little longer when a caller pauses mid-sentence, as in "My order number is".
- Transports for phone calls (Twilio Media Streams), raw WebSocket audio and the browser microphone.
- A conformance suite for writing your own providers.

## Quick start

Inside this repo the package is an npm workspace, so `import "voiceai-sdk"` resolves to `packages/sdk`. Its entry points point at `dist/`, so build it once with `npm run build -w voiceai-sdk`.

```ts
import { createSession } from "voiceai-sdk";
import { mock } from "voiceai-sdk/mock";

await using session = await createSession(mock({ transcripts: ["book a table for two"] }));

const { text } = await session.transcribe(audioBytes); // WAV is detected; raw audio is PCM16 at 16 kHz
const speech = await session.speak("Done. See you at eight.");
console.log(text, speech.durationMs);
```

`mock()` needs no keys or models, so it is a good way to build the rest of an app first.

## Plug and play

Put a key in `.env.local`, then check it and talk:

```bash
npx voiceai-sdk doctor   # which keys and models are ready; --live tries each one
npx voiceai-sdk talk     # a page to talk to, on http://localhost:4010
```

In code, `auto()` picks the providers from the keys you have and the session's language, and `agent()` holds the whole agent:

```ts
import { agent, auto, createSession } from "voiceai-sdk";

await using session = await createSession(auto(), { language: "hi" });
session.connect(transport);
await session.converse(agent({
  model: "groq/openai/gpt-oss-20b",
  instructions: "You take orders for a pizza place called Roma.",
  greeting: "नमस्ते, रोमा पिज़्ज़ा।",
}));
console.log(session.placement); // what it picked, and why it skipped the rest
```

`auto({ prefer: "private" })` only uses models on this machine. The order is fixed, not a ranking by speed or price. `agent({ model })` also takes your own function, so any framework that streams text works.

## Choosing where each stage runs

Pass one provider for everything, or a pipeline with a provider or fallback list per stage. The first available candidate is used; if it fails during a call, the session moves to the next one.

```ts
import { createSession } from "voiceai-sdk";
import { deepgram } from "voiceai-sdk/deepgram";
import { device } from "voiceai-sdk/device";

const session = await createSession({
  vad: device.silero(),                       // always local
  stt: [deepgram(), device.whisper()],        // cloud first, on-device when offline or failing
  tts: [deepgram(), device.kokoro()],
});

session.on("placement", (e) => console.log(`${e.stage} → ${e.provider} (${e.placement}, ${e.reason})`));
console.log(session.placement.stt); // { provider: "deepgram", placement: "cloud", candidates: [...] }
```

A provider reports itself unavailable instead of failing later: `deepgram()` without `DEEPGRAM_API_KEY`, `apiKey` or `accessToken` (or when the browser is offline) is skipped, and the reason is kept in `session.placement`. When Deepgram stops answering, the call fails after `timeoutMs` (default 10 seconds) and the next provider takes over.

## Conversations

Connect a transport and hand `converse` a function from what the caller said to what to say back. Return a string, or an async iterable of text (for example an LLM stream): replies are spoken sentence by sentence as the text arrives.

```ts
session.connect(transport);
await session.converse(async (text, { signal, history }) => {
  return llm.stream({ messages: [...history, { role: "user", text }], signal });
});
```

When the caller talks over a reply, playback stops, the transport's queue is cleared, `signal` aborts, and the history records only what the caller heard, estimated from the playback position and usually right to within a few words (`{ role: "assistant", text: "Once upon a time. There was", interrupted: true }`). If the caller keeps talking just after their turn ends, the two turns are merged instead of answered separately.

An acknowledgement ("okay", "haan, theek hai") or the agent's own echo does not stop the reply. It is reported as `ignored` instead of `transcript`. `interruptions: "immediate"` stops at any speech instead, which reacts sooner. When the words sound unfinished, the session waits up to `vad.unfinishedMs` (1500) longer. Both work from word lists: English, Hindi and other major Indian languages, Spanish, French, German, Italian, Portuguese and Dutch. A few Chinese and Japanese acknowledgements are covered too.

By default every voice counts as the caller's. Two optional models, run through ONNX Runtime next to your code, change that:

```ts
import { device } from "voiceai-sdk/device";

const session = await createSession(deepgram(), {
  mainSpeaker: {
    model: device.voiceprint({ cacheDir: "./models" }), // ignore other people in the room
    isolator: device.isolator({ cacheDir: "./models" }), // and remove their voices from the sound
  },
  endOfTurn: device.smartTurn({ cacheDir: "./models" }), // hear whether a pause ends the turn
});
```

`mainSpeaker` learns the first clear voice of the call and ignores others, reported as `ignored` with the reason `speaker`. Speech shorter than a second is too little to be sure, so it is only ignored if it sounds little like the caller or comes from further away. `strictness` (`"relaxed"`, `"balanced"` or `"strict"`) decides what happens when in doubt. In a browser, ask for the microphone with `autoGainControl: false`, because automatic volume makes people across the room as loud as the caller. A reply only stops after about a second of the caller's voice. `isolator` removes other voices and noise before anything else hears the call, which also works for short remarks and for people who talk over the caller. It takes about a third of a CPU core per call. It is Scicom's [voice-isolator-cpu](https://huggingface.co/Scicom-intl/voice-isolator-cpu) (28 MB, Apache-2.0). `voiceprint` is the [WeSpeaker](https://github.com/wenet-e2e/wespeaker) ResNet34-LM model (26 MB, CC BY 4.0, credit its authors) and `smartTurn` is Pipecat's [Smart Turn](https://github.com/pipecat-ai/smart-turn) v3.2 (9 MB, BSD-2-Clause).

Events: `transcript`, `interrupt`, `ignored`, `speech.start`, `speech.end`, `placement`, `metrics` (per-turn transcribe and reply latency), `error`, `close`.

### Phone calls (Twilio)

```ts
import { WebSocketServer } from "ws";
import { createSession } from "voiceai-sdk";
import { deepgram } from "voiceai-sdk/deepgram";
import { twilioMediaStream } from "voiceai-sdk/twilio";

new WebSocketServer({ port: 8080 }).on("connection", async (socket) => {
  const call = twilioMediaStream(socket);
  await using session = await createSession(deepgram());
  session.connect(call);
  await session.converse((text) => answer(text)); // resolves when the call ends
});
```

### Browser to your server

On the server, `webSocketAudio(socket)` from `voiceai-sdk/ws` is the transport (binary PCM16 plus small JSON `mark` / `clear` / `hangup` messages; the protocol is documented in [src/transports/ws.ts](src/transports/ws.ts)). In the browser:

```ts
import { connectAudioSocket } from "voiceai-sdk/browser";

const call = await connectAudioSocket("wss://example.com/voice");
// call.setMuted(true), await call.close()
```

Keep API keys on the server. For direct browser-to-Deepgram streaming, mint a short-lived token server-side with `deepgramToken()` and pass `accessToken` to `deepgram()`. Deepgram only lets keys with enough permission create tokens; others get an `auth` error with status 403.

### Entirely on your server

The same three models run in Node and Bun with no network after the first download.

```bash
npm install @huggingface/transformers@3 kokoro-js onnxruntime-node@1.21.0
```

```ts
const models = { cacheDir: "/var/models" };
const session = await createSession({
  vad: device.silero(),
  stt: device.moonshine({ ...models, dtype: "q8" }),
  tts: device.kokoro(models),
});
```

- Whisper, Moonshine and Kokoro each run in **their own process**. ONNX Runtime computes without yielding in Node, so in the main process one spoken sentence blocks turn detection: an interruption took 8 seconds in our test, against 0.6 in separate processes. Pass `worker: false` to turn this off. If your server code is bundled, keep `voiceai-sdk` external so the process can be started.
- Those versions match on purpose. `kokoro-js` 1.2 needs Transformers.js 3, which pins `onnxruntime-node` 1.21.0. Installing the latest of each gives you three copies of a runtime of about 100 MB (download size).
- Whisper assumes English unless you set the session's `language`.
- Call `provider.ext.preload()` at startup so the first caller does not wait for the model to load.

### Entirely in the browser

```ts
import { createSession } from "voiceai-sdk";
import { device } from "voiceai-sdk/device";
import { browserAudio } from "voiceai-sdk/browser";

const session = await createSession({ vad: device.silero(), stt: device.moonshine(), tts: device.kokoro() });
session.connect(await browserAudio());
await session.converse((text) => `You said ${text}.`);
```

This needs the peer packages `onnxruntime-web`, `@huggingface/transformers` and `kokoro-js`. Models download on first use (Silero is about 2 MB; Whisper, Moonshine and Kokoro are 65 to 95 MB each at `q8`, and several times that at full precision). With a bundler, pass the import yourself so it can be resolved: `device.silero({ load: () => import("onnxruntime-web") })`. `device.probe()` reports WebGPU, WASM threads, memory and cores so you can decide what to run locally.

## Errors

Every failure is a `VoiceError` with a `code`: `unsupported`, `auth`, `rate_limited`, `timeout`, `network`, `provider_error`, `closed` or `invalid_audio`. Options a provider cannot honour are refused with `unsupported` rather than ignored (for example a `speed` on Deepgram, or a `language` that Moonshine does not speak).

## Languages

Set `language` on the session. It reaches the transcriber, and picks a voice that speaks it:

```ts
import { sarvam } from "voiceai-sdk/sarvam";

const session = await createSession(sarvam(), { language: "hi" });
```

| | Understands | Speaks |
| --- | --- | --- |
| Deepgram | Depends on the model | English, Spanish, German, French, Italian, Dutch, Japanese |
| ElevenLabs | More than 90 languages | More than 90 languages |
| Cartesia | 44 languages | 44 languages |
| AssemblyAI | 32 languages | 25 languages |
| OpenAI | Many | – |
| Groq | Many | English, Arabic |
| Sarvam | 22 Indian languages and English | Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu, English |
| Whisper | Many | – |
| Moonshine | English | – |
| Kokoro | – | English |

Speaking a language the provider has no voice for fails with `unsupported`.

With a list, a conversation starts in the first language and follows the caller when they switch:

```ts
const session = await createSession(sarvam(), { language: ["hi", "en"] });
session.on("language", ({ from, language }) => console.log(`${from} to ${language}`));
```

The script of the words tells Hindi and English apart. Languages that share a script need a provider that reports what it heard, which Cartesia's and AssemblyAI's live streams do not. "Okay" or "thank you" never switches the language. We tried Hindi and English live with six providers and generated voices, and no other pair.

## Writing a provider

```ts
import { createProvider } from "voiceai-sdk/provider";
import { conformance } from "voiceai-sdk/provider/testing";

export const myStt = () =>
  createProvider({
    name: "my-stt",
    placement: "cloud",
    capabilities: { streamingStt: false },
    async transcribe(pcm, { signal }) { // pcm: Int16Array at ctx.sampleRate
      return { text: await callMyApi(pcm, { signal }) };
    },
  });

await conformance(myStt(), { audio: "./fixtures" }); // throws a readable report on failure
```

## Entry points

| Import | Contents |
| --- | --- |
| `voiceai-sdk` | `createSession`, `auto`, `agent`, `chatModel`, `Session`, `VoiceError`, `memoryTransport`, `energyVad`, types |
| `voiceai-sdk/deepgram` | `deepgram()`, `deepgramToken()` |
| `voiceai-sdk/elevenlabs`, `/cartesia`, `/assemblyai` | `elevenlabs()`, `cartesia()`, `assemblyai()`: speech-to-text and text-to-speech |
| `voiceai-sdk/openai` | `openai()`: speech-to-text only |
| `voiceai-sdk/groq` | `groq()`: Whisper, and speech in English and Arabic |
| `voiceai-sdk/sarvam` | `sarvam()` for Hindi and other Indian languages |
| `voiceai-sdk/device` | `device.silero`, `whisper`, `moonshine`, `kokoro`, `energy`, `probe` |
| `voiceai-sdk/twilio` | `twilioMediaStream()` |
| `voiceai-sdk/ws` | `webSocketAudio()` |
| `voiceai-sdk/browser` | `browserAudio()`, `connectAudioSocket()` |
| `voiceai-sdk/mock` | `mock()` |
| `voiceai-sdk/audio` | WAV, μ-law, PCM and resampling helpers |
| `voiceai-sdk/provider`, `voiceai-sdk/provider/testing` | `createProvider()`, `conformance()` |

## Status

182 automated tests pass on Node. On Bun, 179 pass and 3 are skipped, because the talk page's server needs Node. On 2026-12-23 the SDK was also run against real services and models, on one laptop (Ryzen 7 250 under WSL, slow internet connection), with recordings of human speech.

| Speech-to-text, 73 LibriSpeech clips | Word errors |
| --- | --- |
| Deepgram nova-3 (cloud) | 4.6% |
| Moonshine base, q8 (on the CPU) | 7.7% |
| Whisper base, q8 (on the CPU) | 11.7% |

All 73 clips are the same speaker reading aloud, so expect different numbers on real calls.

| Spoken conversation | Deepgram | On-device, no network |
| --- | --- | --- |
| End of speech to start of reply | 2.6 to 3.6 s | 4.1 to 5.1 s |
| Caller interrupts to reply stops | 0.5 s | 0.6 s |

On 2026-12-25 we added Sarvam and ran it against the real service. In all 11 languages it speaks, a generated sentence came back word for word apart from spelling variants. In a spoken Hindi conversation with a language model answering, replies started about 1.4 s after the caller stopped, including the 0.7 s of silence, and an interruption took 0.2 s. The callers were generated voices, so this says little about accents, noise or mixed Hindi and English. Deepgram's default voices for English, Spanish, German, French, Italian, Dutch and Japanese passed the same check.

The same day we added ElevenLabs, Cartesia, AssemblyAI, OpenAI and Groq, and ran short generated clips in English and Hindi through the real services. ElevenLabs, Cartesia and AssemblyAI worked in both directions, and Groq transcribed. When a provider was made to fail in the middle of a live stream, the next one picked up without losing a word, in all three pairs we tried. Not proven: OpenAI (our account has no credits), Groq speech (its terms are not accepted) and the default ElevenLabs voice (it needs a paid plan, so we used another).

Deepgram, Sarvam, Cartesia, AssemblyAI and the on-device models pass the conformance suite against the real service or model. ElevenLabs passes all but listing voices, which our key may not do.

On 2026-12-27 we ran the turn-taking live at real speed, with Deepgram in English, Sarvam in Hindi, and Groq with Cartesia in English, again with generated callers. "Okay, yeah" and "हाँ, ठीक है" left the reply playing. "My order number is", a pause and "4572" got one answer. The agent's own voice, mixed into the microphone at about a third of its volume, no longer interrupted it. A real interruption stopped the reply 0.6 to 2.1 s after the caller started. When echo and caller overlapped, Deepgram lost some of the caller's words, and once Groq wrote down only the echo, so the caller went unheard. These are one to three calls per case.

The same day we tried `mainSpeaker` and `endOfTurn` with 14 generated voices in English and Hindi. The caller was recognized in 14 of 14 sentences and somebody else ignored in 13 of 14. With a second voice underneath, 10 dB quieter, the whole sentence was kept in 12 of 14 tries, and 5 dB quieter in 10 of 14. In rougher simulated calls, with room echo, noise and voices that vary, both kinds of mistake are more common: when the caller had said two sentences first, 106 of 112 of their later sentences were kept, and 99 of 112 of somebody else's ignored. In five live calls (two each through Deepgram and Sarvam, one through Groq) the second person was ignored and did not stop a reply, except for one scrap of a sentence, which we then fixed. On 27 December we compared live calls with and without `isolator`, with six pairs of generated voices, the second person further away: 9 instead of 22 of their 24 short remarks were answered, and 1 instead of 2 of their 12 sentences. The caller was heard in 12 instead of 9 of 12 tries, and correctly while the other talked in 6 instead of 5 of 12. In simulated calls between similar generated voices, turning off automatic volume and using `strictness: "balanced"` let 4 of 63 remarks by the other person through, against 24 of 42 before, and kept 58 of the caller's 63 turns, against 33 of 42. Smart Turn noticed 20 of 24 unfinished sentences and took 5 of 28 finished ones for unfinished.

Each column is one or two short conversations. Reply times include the 0.7 s of silence that ends a turn, and exclude any LLM. Silero kept 67 of the 73 clips as a single turn and missed none (65 with added noise); the built-in level detector managed 64, and 52 with noise.

Known limits:

- Kokoro at q8 took about 1.2 s to generate each second of speech on that CPU, so longer replies have gaps between sentences.
- In a browser without WebGPU, models run on the page's main thread. We have not measured it, but expect them to hold up interruptions there, as they did in Node before they got their own process. Use WebGPU or a cloud provider there.

`npm run talk` in the repository root opens a page for talking to it. We tested that page in Chrome with recordings in place of a microphone: Deepgram replies started after 2.5 to 3.1 s with a language model answering, and offline ones after 6 to 11 s, because the browser and the models share one processor.

The page now runs from the package itself, and offers every provider. We tested it again in Chrome with recordings: an English call with an interruption, a call where ElevenLabs refused and Kokoro took over, and a Hindi call with Sarvam listening and Cartesia speaking. `auto()` and `agent()` also held short conversations in English and Hindi with a Groq model, including tools and a refused key.

One person has tried `mainSpeaker` with other people in the room: without `isolator` it still answered them, and with it they said it worked. In a later call other voices still got through, which led to `strictness`; that has not been tried with people yet. This is one room and one microphone, not a measurement.

Not yet tested: `endOfTurn` with real people, `agent()` with OpenAI or OpenRouter models, a real microphone beyond one short English call through Deepgram, a real Twilio call, on-device models in a browser, downloading models through `cacheDir` (the test models were fetched beforehand), Deepgram browser tokens, and Cloudflare Workers.

Not built yet: packages for the AI SDK, Mastra and OpenAI Agents, an OpenAI Realtime adapter, OpenTelemetry export, Google Cloud, Azure, AWS and OpenRouter providers, LiveKit and React Native.

## Development

```bash
npm test             # node --test
npm run test:bun
npm run test:built   # tests the compiled package; use this one on Node 22
npm run typecheck
npm run build        # emits dist/
```

## License

[MIT](LICENSE)
