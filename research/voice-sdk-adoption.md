# Which voice AI SDKs people actually use

Checked on 25 December 2026. Stars, licenses and activity come from the GitHub API. Downloads are the last
month from npm and pypistats. Customer and call numbers are the companies' own claims unless noted.

## Build it yourself: frameworks

| SDK | Languages | Stars | Downloads a month | License | Evidence of real use |
|---|---|---|---|---|---|
| [LiveKit Agents](https://github.com/livekit/agents) | Python, Node | 16,030 + 997 (Node) | PyPI 4.7M, npm 6.3M | Apache-2.0 | ChatGPT voice mode, xAI, Salesforce, Tesla ([TechCrunch](https://techcrunch.com/2026/01/22/voice-ai-engine-and-openai-partner-livekit-hits-1b-valuation)) |
| [Pipecat](https://github.com/pipecat-ai/pipecat) | Python; clients in TypeScript | 18,164 | PyPI 2.4M | BSD-2-Clause | NVIDIA and AWS, per its maker. [Deepgram announced it is acquiring that company](https://deepgram.com/blog/daily-pipecat-deepgram) on 29 October 2026 |
| [OpenAI Agents SDK](https://github.com/openai/openai-agents-js) | TypeScript, Python | 4,160 (JS) | npm 9.6M | MIT | Made by OpenAI. Most downloads are probably for text agents, because the voice package installs with the main one |
| [TEN Framework](https://github.com/TEN-framework/ten-framework) | Python and others | 11,285 | not checked | Apache-2.0 with added limits | Backed by Agora |
| [Micdrop](https://github.com/Godefroy/micdrop) | TypeScript | 110 | npm 4.0K | MIT | One maintainer. Closest to ours in shape |
| [Patter](https://github.com/PatterAI/Patter) | TypeScript, Python | 1,104 | npm 14.7K | MIT | Phone calls only |
| [Vocode](https://github.com/vocodedev/vocode-core) | Python | 3,817 | PyPI 1.3K | MIT | Last code push November 2024. Avoid |

## Rent it: hosted platforms

| Platform | Main package, downloads a month | Usage it reports |
|---|---|---|
| ElevenLabs Agents | `@elevenlabs/client`, 9.0M | [15M+ conversations a week](https://cxfoundation.com/news/elevenlabs-22b-valuation); Stripe, Deutsche Telekom |
| Vapi | `@vapi-ai/web`, 1.6M | [1B+ calls in total](https://www.globenewswire.com/news-release/2026/05/12/3292882/0/en/vapi-raises-50m-series-b-as-it-reaches-1-billion-calls-powering-the-next-generation-of-enterprise-voice-ai.html); Amazon Ring runs all inbound calls on it |
| Retell | `retell-sdk`, 1.4M npm and 1.6M PyPI | [4,000+ customers, 100M+ calls a month](https://www.retellai.com/blog/retell-100m-revenue-run-rate) |

## On the device

| SDK | Stars | Downloads a month | Notes |
|---|---|---|---|
| [RunAnywhere](https://github.com/RunanywhereAI/runanywhere-sdks) | 10,356 | `@runanywhere/web` 949 | Phones, browsers and desktops. Routes transcription between device and cloud. Custom license, free only for individuals, nonprofits, schools and organizations under $1M in funding and revenue |
| [Moonshine Voice](https://github.com/moonshine-ai/moonshine) | 11,774 | `@moonshine-ai/moonshine-js` 40.8K | MIT. Its README lists transcription in 10 languages and speech in many more, Hindi included |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | 16,873 | not checked | Apache-2.0. Speech engine, not a full conversation SDK |

## How ours compares

| | Ours | LiveKit Agents | Micdrop | RunAnywhere |
|---|---|---|---|---|
| Backup provider if one fails | Yes | Yes, Python and Node | not checked | Transcription only |
| Goes back to the first provider when it recovers | No | Yes | not checked | not checked |
| Speech on the user's device, cloud as backup | Transcription and speech | Not found; agents run on a server | Not found; models run on the server | Transcription only |
| Needs a media server | No | Yes (or their cloud) | No | No |
| Users | None yet | Very many | Few | Few by npm downloads |

## Corrections to our earlier research (4 December)

- **Automatic fallback is not unique.** LiveKit [ships it](https://docs.livekit.io/agents/logic/fallback-strategies/)
  for transcription, language models and speech, in both Python and Node.
- **Mixing device and cloud is not unique either.** RunAnywhere does it for transcription. Doing it for speech
  as well, in an MIT-licensed TypeScript SDK, is what we did not find elsewhere.

## India

- ElevenLabs says India is its second-largest market outside the US, that its agents handled over 80 million minutes there
  this year, and that Indian languages are 47% of those conversations.
  Sarvam reports over 2 million interactions a day ([Forbes](https://www.forbes.com/sites/janakirammsv/2026/12/15/elevenlabs-takes-the-voice-ai-battle-to-sarvams-home-turf/)).
- LiveKit, Pipecat and RunAnywhere already support Sarvam. Adding it would let us catch up, not stand out.

## Reading these numbers

- Downloads count automated builds, so they overstate people. `@livekit/agents` went from 0.9M in June to 5.6M in
  November 2026 with under 1,000 stars.
- Some packages install others: `@elevenlabs/client` and `ultravox-client` both pull in `livekit-client`
  (39.9M a month), so that figure is not a count of LiveKit's own users.
- LiveKit's and Micdrop's comparison articles rank their own products, so they were used only for leads.
- None of these SDKs was installed or tested for this research.
