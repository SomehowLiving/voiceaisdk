# VoiceAI SDK: API spec and docs style guide

This prototype documents a planned TypeScript SDK. Every docs page must describe the
same API, defined here. Do not invent other functions, options or packages.

## Package

- npm package `voiceai-sdk`, ESM only, Node 22+ or Bun. Examples use top-level `await`
  and `await using` (Node 24+, Bun, or `npx tsx`).
- One subpath per provider, each exporting a factory: `voiceai-sdk/openai` → `openai()`,
  `voiceai-sdk/deepgram` → `deepgram()`, `elevenlabs`, `cartesia`, `assemblyai`, `google`,
  `azure`, `aws`, `gladia`, `speechmatics`, `rime`, `local`, `mock`.
- Integrations: `voiceai-sdk/ai` (AI SDK), `voiceai-sdk/mastra`, `voiceai-sdk/openai-agents`,
  `voiceai-sdk/mcp`; transports `voiceai-sdk/twilio`, `voiceai-sdk/livekit`, `voiceai-sdk/ws`.

## Core

```ts
import { createSession, getSession, listSessions, listVoices, VoiceError } from "voiceai-sdk";
```

`createSession(provider, options?)` returns a `Session` (an `AsyncDisposable`):

- `provider` is one of:
  - a speech-to-speech provider: `openai()`
  - a provider that does both directions: `google()`, `azure()`, `aws()`, `deepgram()`, `local()`, `mock()`
  - a pipeline that mixes providers: `{ stt: deepgram(), tts: elevenlabs() }`
- `options`: `{ key?: string; language?: string; voice?: string; sampleRate?: 8000 | 16000 | 24000 | 48000;
  encoding?: "pcm16" | "mulaw" | "opus"; vad?: { silenceMs?: number } | false; timeoutMs?: number;
  idleTimeoutMs?: number; metadata?: Record<string, string> }`
- Prefer `await using session = await createSession(...)`; the session closes when the scope ends.
- An option the provider cannot honour makes `createSession` throw `VoiceError` with code `unsupported`.
  The SDK never silently ignores an option.

### Session

| Member | What it does |
|---|---|
| `session.id`, `session.key`, `session.provider` | Identity. `provider` is a name like `"deepgram"`. |
| `session.capabilities` | Booleans: `streamingStt`, `streamingTts`, `speechToSpeech`, `wordTimings`, `diarization`, `interruptions`, `voices`. |
| `session.transcribe(audio, opts?)` | Batch STT. `audio`: `Uint8Array`, `ArrayBuffer`, `Blob` or `ReadableStream`. Resolves `{ ok, text, words, language, durationMs, reason? }`. `ok: false` with `reason: "no_speech" \| "timeout" \| "unsupported_audio"` instead of throwing. `words`: `{ text, startMs, endMs, confidence }[]`. |
| `session.listen(stream)` | Streaming STT. `stream` is an `AsyncIterable<Uint8Array>` or `ReadableStream`. Returns an async iterable of `{ type: "partial" \| "final", text, startMs, endMs, speaker? }`. |
| `session.speak(text, opts?)` | TTS. `text` is a string or `AsyncIterable<string>` (for streaming LLM output). `opts`: `{ voice?, speed?, format? }`. Returns a `Speech`: iterate it for `{ data: Uint8Array, ms }` chunks, or await it for `{ ok, audio, durationMs, characters }`. |
| ``session.say`text` `` | Tagged template. Speaks into the connected transport (or resolves a `SpeakResult` when none is connected). Interpolated values are spoken as plain text, never as SSML. |
| `session.connect(transport)` | Attach audio in/out: `twilioMediaStream(ws)` from `voiceai-sdk/twilio`, `livekitRoom(room, { identity })` from `voiceai-sdk/livekit`, `webSocketAudio(ws)` from `voiceai-sdk/ws`. |
| `session.converse(handler)` | Turn loop. For each final transcript calls `handler(text, ctx)`; the returned string or `AsyncIterable<string>` is spoken. Handles barge-in. `ctx`: `{ signal, history, session }`. Resolves when the session closes. |
| `session.on(event, fn)` | Events: `"transcript"`, `"interrupt"`, `"speech.start"`, `"speech.end"`, `"error"`, `"close"`. |
| `session.interrupt()` | Stop the current speech now. |
| `session.pause()`, `session.resume()` | Provider-dependent; throws `unsupported` where not available. |
| `session.usage()` | `{ audioInMs, audioOutMs, characters }`. |
| `session.close()` | Close and release the provider connection. Idempotent. |
| `session.native` | The provider's own client or socket (escape hatch). `session.ext.<provider>` holds provider-specific helpers. |

Other exports:

- `getSession(provider, id)` reconnects to a live session by id.
- `createSession(provider, { key: "caller:+15551234567" })` returns the live session with that key
  if there is one, so a reconnecting caller resumes the same session.
- `listSessions(provider)` → `{ id, key, startedAt, state }[]`.
- `listVoices(provider)` → `{ id, name, language, gender? }[]`.
- `VoiceError` with `code`: `"unsupported" | "auth" | "rate_limited" | "timeout" | "network" |
  "provider_error" | "closed" | "invalid_audio"`, plus `provider` and `cause`. The SDK throws only when
  the provider or the session fails; a recognition that finds no speech resolves with `ok: false`.

### Mock and local

- `mock(opts?)` from `voiceai-sdk/mock` runs in-process. `mock({ transcripts: ["hello"] })` scripts what
  `listen`/`transcribe` return; `mock.audio("hello")` creates fake audio bytes that transcribe to
  "hello". `speak` returns silent PCM of a plausible length. No network, no key.
- `local(opts?)` from `voiceai-sdk/local` runs whisper.cpp for STT and Piper for TTS on your machine:
  `local({ model: "base.en", voice: "en_US-amy-medium" })`. Needs the binaries on `PATH`.

### Agent tools

`voiceTools(session)` from each framework subpath returns tools named `speak`, `listen`,
`transcribe` and `end_call`, in that framework's tool format.

### CLI

`npx voiceai-sdk doctor`, `npx voiceai-sdk transcribe call.wav --provider deepgram`,
`npx voiceai-sdk say "Hello" --provider elevenlabs --voice <id> --out hello.wav`,
`npx voiceai-sdk voices --provider cartesia`, `npx voiceai-sdk sessions list --provider openai`.

### Credentials (read on the server only)

`OPENAI_API_KEY`, `DEEPGRAM_API_KEY`, `ELEVENLABS_API_KEY`, `CARTESIA_API_KEY`,
`ASSEMBLYAI_API_KEY`, `GOOGLE_APPLICATION_CREDENTIALS`, `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION`,
AWS credentials + `AWS_REGION`, `GLADIA_API_KEY`, `SPEECHMATICS_API_KEY`, `RIME_API_KEY`.
`google()`, `azure()` and `aws()` need the vendor SDKs as peer packages; the rest call the provider's
HTTP or WebSocket API directly.

## Docs style

- Plain, short, declarative sentences. Second person. No marketing words ("seamless", "powerful",
  "blazing"). No exclamation marks. Explain what happens and why in concrete terms.
- Each page: 4 to 7 `h2` sections, a code sample in most sections, at least one table or list where
  it helps. Roughly 600 to 1100 words.
- Code samples are complete enough to run: imports at the top, `await using`.
- Link to other docs pages with root-relative links like `[Sessions and keys](/docs/concepts/sessions-and-keys)`.
- Never promise latency numbers, prices or provider features beyond the spec. This is a developer
  preview; where a fact depends on the provider, say "depends on the provider" and link to
  [Capabilities](/docs/reference/capabilities).

## Provider authoring (used by "Write a provider")

- `defineProvider((options) => ({ name, capabilities, transcribe?, listen?, speak?, listVoices?, close? }))`
  from `voiceai-sdk/provider`. Each method receives a `ctx` with `{ signal, sampleRate, encoding, language }`.
- `new VoiceError(code, { provider, cause? })` constructs an error.
- `conformance(factoryResult, { audio: "./fixtures" })` from `voiceai-sdk/provider/testing` runs the shared test suite.
- Provider factories take their own options, e.g. `deepgram({ apiKey, model })`, `elevenlabs({ voice })`,
  `openai({ instructions })`. Per-provider option tables live on each provider page.

## Settled semantics (keep pages consistent)

- `speech.start` / `speech.end`: the session's own reply starts / finishes (or is cut off). Caller turns end
  with a `final` transcript once the caller is quiet for `vad.silenceMs`.
- `timeoutMs`: hard limit on how long a session stays open. `idleTimeoutMs`: closes after no audio in or out
  (a keyed session with no connected transport counts as idle).
- `converse` resolves when the transport disconnects or the session closes. Keyed sessions a caller should
  return to are not opened with `await using`.
- Agent tools: `speak({ text })` → `{ ok, durationMs }`; `listen()` → `{ text, speaker? }`;
  `transcribe({ audio: base64 })` → transcript result; `end_call()` closes the session.
