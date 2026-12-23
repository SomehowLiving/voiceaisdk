# VoiceAI SDK: landscape research and build plan

Research date: 4 December 2026. Sources are listed at the end. Numbers such as GitHub stars,
prices and acquisition news come from the sources as written and were not independently checked.

## Bottom line

- **Building another server-side STT → LLM → TTS orchestrator in TypeScript is not a USP any more.**
  Micdrop (MIT) already does that on Node and Cloudflare Workers, with Twilio/Vonage/Telnyx/Plivo,
  Silero VAD, Smart Turn, MCP, OpenTelemetry, local models and AI SDK / Mastra / OpenAI Agents
  adapters. LiveKit Agents (Node), Patter (TS + Python) and Syrinx cover the same ground.
- **Each single axis is taken.** Cross-platform testing: voicetest (Apache 2.0) and about a dozen hosted
  eval products. Serving a custom pipeline over the OpenAI Realtime protocol: Hugging Face
  `speech-to-speech` (Python) and `cascade-realtime-gateway` (Go). On-device in the browser: a few
  small projects with 2–3 stars.
- **The open combination is a hybrid on-device and cloud voice agent.** One API where each stage
  (VAD, turn detection, STT, LLM, TTS) runs on the user's device, on your server or edge, or at a
  provider. You choose per stage, and it falls back automatically. DaVoice sells the on-device half
  under a commercial licence with its own models. No open TypeScript SDK found in this research does both halves
  behind one API.
- **The name needs to change before anything is published.** `voiceai-sdk` on npm belongs to another
  company. Voice.ai ships a "Voice.ai Web SDK", and voice-ai.dev markets a "Voice AI SDK"
  (`@keyman500/voice-ai-sdk`).
- **The existing docs spec (`lib/docs/SPEC.md`) is a good base.** Its `capabilities` flags, its rule
  that an unsupported option throws instead of being ignored, `mock()` and the conformance suite are
  exactly what per-stage placement needs. It needs additions, listed below, not a rewrite.

## The references you linked

| Reference | What it is | What to take from it |
|---|---|---|
| [voice.ai](https://voice.ai/) and [docs](https://voice.ai/docs/introduction) | Hosted platform: TTS, voice cloning, phone agents, knowledge bases, analytics. Python and TypeScript SDKs. | Agent config as data (prompt, greeting, `{{variables}}`), signed webhooks, server-side token exchange so keys never reach the browser, "Auto Evals" (alpha) that simulate calls and suggest prompt fixes. |
| [Voice.ai Web SDK](https://voice.ai/guides/voice-agents/web) | `@voice-ai-labs/web-sdk`, MIT. A client for their hosted agents over their own WebRTC rooms (`connectRoom` with a participant token). | Small event API (`onTranscription`, `onAgentStateChange`, `onAudioLevel`, each returning an unsubscribe function), `endToken` to free a concurrency slot on disconnect, typed REST errors. Fully locked to Voice.ai. |
| [Patter](https://github.com/PatterAI/Patter) | MIT, Python and TypeScript at parity. "Give your agent a phone number". Realtime, pipeline and hybrid modes, 27+ providers, Twilio/Telnyx/Plivo. | Hybrid mode, LLM fallback chain mid-call, built-in Cloudflare tunnel for local phone testing, OpenTelemetry trace per call, terminal call simulation. Phone only, no browser audio. Sends opt-out telemetry. |
| [DaVoice](https://davoice.io/voice-agent-sdk) | Commercial on-device SDK: wake word, speaker isolation, STT with bias lists, its own 0.6B LLM with tool calling, TTS. iOS, Android, React Native, Flutter, Web. | Proof that teams pay for on-device voice (Volkswagen, Verbali are named customers). Tools with confirmation for sensitive actions, per-speaker memory, STT bias lists, MCP. Proprietary models and licence. |
| [voice-ai.dev](https://www.voice-ai.dev/) | Self-hostable "Voice API" (agents, calls, numbers, webhooks, dashboard) on Next.js/Vercel, plus [`@keyman500/voice-ai-sdk`](https://www.voice-ai.dev/sdk): one interface over Vapi and Retell. | Portability at the control-plane level (create agent, place call) with `defineProvider` and a provider registry. Covers hosted platforms only, not the audio loop. Same name as this project. |

## The wider landscape

| Project | Language | Runs on | Transports | Owns | Notes |
|---|---|---|---|---|---|
| Pipecat | Python | Server | WebRTC (Daily, LiveKit, SmallWebRTC), WebSocket, 6 phone serializers | Pipeline, Smart Turn v3, evals | Largest provider list. Python only on the server. |
| LiveKit Agents | Python, Node | Server + LiveKit SFU | WebRTC rooms, SIP | Session, turn detector, adaptive interruptions, tests and simulations | Turn detector weights are licensed for LiveKit Agents only. Some features Python only. |
| Micdrop | TypeScript | Node, Cloudflare Workers; clients for web and React Native | WebSocket, WebRTC, Twilio, Vonage, Telnyx, Plivo | Server orchestration, Silero, Smart Turn, RNNoise WASM, OTel, devtools | Closest competitor. One maintainer, ~105 stars. Inference runs on the server (the client does VAD). |
| Patter | TS + Python | Server | Phone carriers | Realtime, pipeline, hybrid | Phone first. |
| Syrinx | TypeScript | Node, Cloudflare Workers | WebSocket, Twilio, Telnyx | Pipeline, resumable audio protocol | Early (2 stars). Carrier adapters unit-tested only. |
| llmrtc | TypeScript | Node + browser | WebRTC (native `wrtc`), needs FFmpeg | Pipeline, playbooks | No telephony. Native dependencies. |
| OpenAI Agents SDK (realtime) | TypeScript | Browser, Node, Workers | WebRTC, WebSocket, SIP, Twilio | Realtime session | Targets the OpenAI Realtime protocol, which other vendors now also speak. |
| Vercel AI SDK 7.1 | TypeScript | Anywhere | WebSocket, browser WebRTC | `generateSpeech`, `transcribe`, `streamTranscription`, `experimental_streamSpeech`, realtime sessions, `useRealtime` | Building blocks with many providers. No phone, no turn-taking for cascaded pipelines. |
| Hosted: Vapi, Retell, Bland, ElevenAgents, Deepgram Voice Agent, Voice.ai, Inworld | Any (REST + SDKs) | Vendor | Vendor | Most or all of the stack | Per-minute pricing, vendor lock-in to varying degrees. |
| Browser on-device: local-voice-agent, BrowserAI | TypeScript | Browser (WebGPU/WASM) | Mic and speaker | VAD, Whisper/Moonshine, WebLLM, Kokoro | 2–3 stars each. Browser only, no cloud or phone path. |
| voicetest | Python | CLI, CI | Platform APIs | Cross-platform tests, format conversion between Retell, Vapi, LiveKit, Bland, Telnyx | Apache 2.0. Testing, not runtime. |

Two developments matter for the design:

1. **The OpenAI Realtime wire protocol is a de facto standard.** ElevenLabs Realtime (which is itself a
   cascaded pipeline), Inworld, Boson and several gateways accept OpenAI's client events unchanged. One
   adapter that speaks this protocol reaches many vendors, and a server that speaks it can be used by
   existing clients such as `useRealtime` and the OpenAI Agents SDK.
2. **Browser inference is now practical for speech.** Silero VAD and Smart Turn v3 ship as ONNX
   models. Whisper, Moonshine and Parakeet run through Transformers.js on WebGPU with a WASM fallback.
   Kokoro 82M streams TTS in the browser. Small LLMs run in WebLLM. Quality and speed depend heavily on
   the device.

## The layers of a voice agent

| Layer | 2026 practice | What the SDK should do |
|---|---|---|
| Transport | WebRTC for browsers and apps (built-in echo cancellation), WebSocket server to server, carrier media streams or SIP for phones. Mint short-lived tokens server side. | Transport interface with in-process, WebSocket, Twilio first. WebRTC and SIP later. A token helper so keys stay on the server. |
| Audio format | Twilio sends mu-law 8 kHz. OpenAI Realtime uses PCM16 24 kHz. Most STT wants 16 kHz. Transcode once at the edge. | One internal format (PCM16 mono), resampling and mu-law in plain TypeScript, Opus through WASM. |
| Echo and noise | Without echo cancellation the agent hears itself. Browsers do it for WebRTC; phones need it on the server. | Use the browser's echo cancellation. Optional RNNoise WASM filter on the server. |
| VAD | Silero (fast, much better than energy thresholds). | Silero on ONNX Runtime (WASM in browser and edge, native in Node). |
| End of turn | Audio turn models (LiveKit v1.1, Pipecat Smart Turn v3) or STT endpointing (Deepgram Flux, AssemblyAI). Silence-only waits feel slow or cut people off. | Pluggable `turn` strategy: silence, provider endpointing, Smart Turn v3 (BSD-2, runs in JS through ONNX). |
| STT | Streaming partials and finals. 16 kHz input. Optional eager end-of-turn to start the LLM early. | Streaming `listen()` as in the spec, plus device providers. |
| LLM and tools | Bring your own. Tool calls are the main latency cliff; use fixed filler phrases and prefetching. | Keep the spec's `converse(handler)`: the handler can use AI SDK, Mastra, OpenAI Agents or plain code. Add filler and tool-latency helpers. |
| TTS | Stream sentence by sentence while the LLM is still writing. | `speak()` accepting `AsyncIterable<string>`, as in the spec. |
| Barge-in | Cancel the LLM and TTS, drop queued audio, send Twilio a `clear`, and cut history to what the caller actually heard. Ignore backchannels like "mm-hm". | Track playback position per transport so `ctx.history` holds only heard text. Backchannel filter. |
| Speech-to-speech vs cascaded | Cascaded gives inspectable text and better tool accuracy. Speech-to-speech is faster and keeps tone. Hybrids switch mid-call. | Both behind one `Session`, as the spec already allows. Realtime-protocol adapter for speech-to-speech. |
| Latency | Callers notice lag around 800 ms and start talking over the agent around 1.2 s. Endpointing and LLM first token are the largest items. | Per-stage timings on every turn, exported as OpenTelemetry spans. |
| Telephony extras | DTMF, transfer, voicemail detection, signed webhooks. | Twilio first with signature checks, `clear`, marks and DTMF. Transfer and voicemail later. |
| Testing | Simulated callers, LLM judges, deterministic fakes, CI. | `mock()`, a fake transport, a virtual clock, simulated callers and the provider conformance suite. |
| Observability | OpenTelemetry with GenAI conventions, per-tool-call logs. | Spans per stage and per tool call. |

## USP options

### A. Hybrid on-device and cloud (recommended)

Each stage gets a placement, and the SDK falls back when a placement is unavailable:

```ts
import { createSession } from "voiceai-sdk";
import { device } from "voiceai-sdk/device";
import { deepgram } from "voiceai-sdk/deepgram";

await using session = await createSession({
  vad: device.silero(),
  turn: device.smartTurn(),
  stt: [device.moonshine(), deepgram()], // on the device if it can, otherwise Deepgram
  tts: [device.kokoro(), deepgram()],
});
```

- **Why it is open ground:** DaVoice proves demand but is proprietary and on-device only. Micdrop, LiveKit and
  Patter run inference on servers. The browser projects have no cloud or phone path.
- **Why it matters to developers:** audio can stay on the device (privacy), no per-minute STT or TTS cost when the
  device handles it, no network round trip for VAD and turn detection, and the app keeps working offline.
- **Why it fits "agnostic to stack":** the same session code runs in a browser, on Node, Bun or Workers, and on a phone
  call, and each stage can be swapped or moved.
- **Risks:**
  - Device variance: WebGPU support, model downloads from 100 MB to over 1 GB, and iOS Safari limits.
  - Small models have lower quality.

  Fallback is the mitigation. A capability probe chooses placement at start-up, and each stage
  can move to the cloud mid-session.

### B. Realtime protocol in and out

The SDK speaks the OpenAI Realtime protocol as a client (one adapter for OpenAI, ElevenLabs Realtime, Inworld and
others) and as a server, so `useRealtime` or the OpenAI Agents SDK can talk to your own pipeline. Useful and
cheap to add, but Python and Go projects already do the server half. Best as a feature of A, not the headline.

### C. Cross-target testing

Run one scenario suite against your self-hosted agent and against hosted platforms. Voicetest already does this
in Python, and hosted eval products are crowded. Make testing excellent inside the SDK (it is needed for A anyway),
but do not lead with it.

## Proposed architecture

```
App code ─ converse(handler) ─ your LLM framework (AI SDK, Mastra, OpenAI Agents, plain fetch)
   │
Conversation engine ─ turn state machine, barge-in with heard-text history, fillers, tool timing
   │
Placement router ─ per-stage choice: device | server | provider, capability probe, fallback chain
   │
Stages ─ VAD · turn · STT · TTS · speech-to-speech
   ├─ device:   Silero, Smart Turn v3, Moonshine/Whisper (Transformers.js), Kokoro
   ├─ server:   whisper.cpp + Piper (`local()`), same ONNX models in Node
   └─ provider: Deepgram, ElevenLabs, Cartesia, Realtime-protocol adapter, AI SDK speech models
   │
Audio core ─ PCM16 mono bus, resampler, mu-law, Opus (WASM), playback position tracking
   │
Transports ─ in-process · browser mic/speaker · WebSocket bridge · Twilio · (later) WebRTC, SIP, Realtime server
Cross-cutting ─ mock + fake transport + virtual clock + conformance · OpenTelemetry spans · VoiceError codes
```

The core uses only web-standard APIs (`fetch`, `WebSocket`, streams, `crypto.subtle`, WASM), so it runs in
browsers, Node 22+, Bun, Deno and Cloudflare Workers. Anything runtime-specific (native ONNX in Node,
`child_process` for whisper.cpp) lives in its own subpath.

## MVP (v0.1)

| Area | Scope |
|---|---|
| Core | Audio core, `createSession`, `transcribe`, `listen`, `speak`, `say`, `converse`, `on`, `interrupt`, `usage`, `close`, `VoiceError`, per the spec. |
| Placement | Per-stage arrays with fallback, a capability probe, a `placement` event so apps can show where each stage runs. |
| Device stages | Silero VAD, Moonshine or Whisper tiny STT, Kokoro TTS, in the browser through ONNX Runtime Web and Transformers.js. |
| Cloud stages | Deepgram (STT and TTS), ElevenLabs (TTS), a Realtime-protocol adapter (OpenAI and compatible vendors), an `aiSdk()` adapter for AI SDK transcription and speech models. |
| Transports | Browser mic and speaker, a WebSocket bridge between browser and server, Twilio Media Streams. |
| Testing | `mock()`, fake transport, virtual clock, provider conformance suite, CI on Node, Bun, Workers (workerd) and headless Chromium. |
| Docs | Update this site to the shipped API, starting with the quickstart and the placement concept page. |

Later: Smart Turn v3 by default, OpenTelemetry export, Realtime-protocol server, WebRTC, Telnyx and Plivo, React
Native, transfers and voicemail detection, simulated callers with LLM judges, more providers.

What I can and cannot verify while building: the mock path, audio code and the conformance suite can be tested
fully. Cloud providers need your API keys to test for real. Device models need a browser; headless Chromium can
run the WASM path, but WebGPU speed has to be checked on real hardware.

## Changes to the current spec

- `createSession` accepts a stage map `{ vad, turn, stt, tts }` where each value is a provider or a fallback array.
  The existing forms (`openai()`, `{ stt, tts }`) keep working.
- New subpath `voiceai-sdk/device` (browser and React Native inference) and an `aiSdk()` provider.
- `options.turn`: `"silence" | "provider" | smartTurn()`, alongside `vad.silenceMs`.
- New events: `placement` (which provider each stage is using, and why it changed) and `metrics` (per-stage timings).
- Clarify that `ctx.history` holds only what the caller heard before a barge-in.
- `session.capabilities` becomes per stage, so a fallback can change what is available mid-session.
- The CLI's `doctor` also reports device capabilities when run in a browser playground.

## Decisions needed before building

1. **Name.** Rename before publishing. Free on npm today: `vocalkit`, `voicewire`, `voiceloop`, `speakwire`,
   `talkloop`, `vocalis`, `voxkit`, or a scope such as `@<your-org>/voice`. Check trademarks for whichever you pick.
2. **Direction.** Option A (hybrid on-device and cloud) as the headline, with B and C as features.
3. **Repo layout.** Recommended: turn this repo into a workspace with `apps/site` (this Next.js site) and
   `packages/sdk`, so docs examples are type-checked against the real package.

## Sources

Read in full for this research:

- Voice.ai: [home](https://voice.ai/), [docs introduction](https://voice.ai/docs/introduction), [Web SDK guide](https://voice.ai/guides/voice-agents/web), [agents quickstart](https://voice.ai/docs/guides/voice-agents/quickstart), [Auto Evals](https://voice.ai/docs/guides/voice-agents/auto-evals), [llms.txt](https://voice.ai/llms.txt)
- [PatterAI/Patter](https://github.com/PatterAI/Patter)
- [DaVoice voice agent SDK](https://davoice.io/voice-agent-sdk)
- [voice-ai.dev](https://www.voice-ai.dev/) and [its SDK page](https://www.voice-ai.dev/sdk)
- [Micdrop site](https://micdrop.dev/) and [repository](https://github.com/Godefroy/micdrop)
- [kuralle/syrinx](https://github.com/kuralle/syrinx)
- [Voice agent framework comparison (AI Voice Base, Nov 2026)](https://www.aivoicebase.com/blog/open-source-voice-agent-frameworks)
- [Voice agents in 2026: LiveKit, Pipecat, Vapi compared (CallMissed)](https://www.callmissed.com/blog/voice-agent-architecture-2026)
- [AI SDK 7.1 release notes](https://github.com/vercel/ai/releases/tag/ai%407.1.0) and [realtime voice on AI Gateway](https://vercel.com/blog/realtime-voice-agents-on-ai-gateway)
- [ElevenLabs: OpenAI Realtime API compatibility](https://elevenlabs.io/docs/eleven-agents/guides/openai-realtime-compatibility)
- [samsgates/local-voice-agent](https://github.com/samsgates/local-voice-agent), [MissionSquad/BrowserAI](https://github.com/MissionSquad/BrowserAI), [voicetest docs](https://voicetest.dev/docs/)

Skimmed: [llmrtc](https://github.com/llmrtc/llmrtc) (overview, packages, requirements) and the
[LiveKit tutorial by Flavio Copes](https://flaviocopes.com/livekit/) (turn detection, testing and simulation sections).

From search results only: [Hugging Face speech-to-speech](https://github.com/huggingface/speech-to-speech),
[cascade-realtime-gateway](https://github.com/rasonyang/cascade-realtime-gateway),
[Smart Turn v3 model card](https://huggingface.co/pipecat-ai/smart-turn-v3), npm registry lookups for package names.

Deep-research report (73 cited sources, read in full): [TinyFish report](https://agent.tinyfish.ai/research/01a242c8-56a2-77cb-96c0-a76e7f821757).
Two of its claims were corrected here. It says no TypeScript SDK has a microphone-free test harness, but it
also lists Micdrop's testing package, and LiveKit's Node SDK has simulations. It calls Smart Turn v3 text-based,
but the model card says it analyses raw audio.
