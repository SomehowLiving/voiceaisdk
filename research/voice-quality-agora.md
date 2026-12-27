# What to take from Agora, and from the voice market

December 27, 2026. Sources are linked. Company numbers are their own claims. The "Ours" column shows the SDK before this research; steps 1 and 2 of the order below have since been built.

## What Agora offers

From its [product page](https://www.agora.io/en/products/conversational-ai-engine/), [release notes](https://docs.agora.io/en/conversational-ai/overview/release-notes), [API reference](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/join) and [interruption guide](https://docs.agora.io/en/conversational-ai/develop/interrupt-agent).

| Feature | How Agora does it | Ours |
|---|---|---|
| Focus on the main speaker | [Speaker Lock](https://recipes.agora.io/recipes/speaker-lock): locks onto the first clear voice, or matches a voice sample | Missing |
| Echo | Cancels it in its client SDKs | Browser echo cancellation, plus ignoring the agent's own words |
| Noise | Built-in suppression | Browser suppression only, nothing for phone calls |
| "Uh-huh" does not interrupt | Keyword mode: only listed phrases interrupt | Done, by meaning rather than a fixed list |
| Knowing when the caller has finished | Semantic mode, English and Chinese only | Word lists for unfinished sentences |
| "Hold on" | Waits instead of answering | Missing |
| Filling a slow answer | Filler words after 1.5 s, fixed or generated | Missing |
| Caller goes quiet | Speaks a prompt after a set time | Missing |
| Lines that must be heard | Interruptions off per reply | Only for the whole session |
| Push to talk | Manual start and end of speech | Missing |
| Timing per turn | Latency per stage | Done |

## Main speaker: what we measured

Two generated voices, mixed, through `session.listen`. One run each, so this shows what can go wrong, not how often.

| Mix | Deepgram, speaker labels | AssemblyAI, near-field at 0.9 |
|---|---|---|
| Second voice 10 dB quieter | Separated correctly | Left out |
| Second voice 5 dB quieter | Labelled as the caller | Two stray words |
| Voices swapped, 10 dB quieter | Labelled as the caller, words garbled | Left out |
| Only the second voice | Heard as the caller | Heard as the caller |

Without either feature, both providers wrote down the second person as if the caller had said it. AssemblyAI at its default strength still let some of it through.

## The market

- [Krisp's benchmark](https://krisp.ai/blog/introducing-voice-isolation-api) (its own product, its own test): background voices took word errors from 5.8% to 23.1%. On phone calls without background voices, isolation did not help. RNNoise, the free option, made phone calls much worse (3.2% to 25.6%).
- [LiveKit](https://livekit.com/blog/noise-cancellation) resells Krisp and ai-coustics. Voice isolation is billed separately.
- Good isolation models are commercial. Recognizing a voice can be done with open ones.

## Open models we could use

| Model | Size | License | Note |
|---|---|---|---|
| WeSpeaker ResNet34-LM, voice recognition | 26 MB | CC BY 4.0 | Needs attribution. Not affected by the [length bug in CAM++](https://github.com/k2-fsa/sherpa-onnx/issues/4201) |
| [Smart Turn v3.2](https://github.com/pipecat-ai/smart-turn), end of turn from the sound | 8.7 MB | BSD-2-Clause | 23 languages, Hindi included |
| [TEN VAD](https://github.com/TEN-framework/ten-vad), Agora-backed | 0.3 MB | Apache 2.0 with extra conditions | Skip: the conditions do not fit an MIT package |

## Order

1. Speaker lock that works with every provider, from the voice recognition model.
2. Smart Turn, so pauses are judged by sound and not only by word lists.
3. "Hold on", a prompt when the caller goes quiet, a filler when the answer is slow, and lines that cannot be interrupted. No models needed.
4. Echo and noise removal for phone calls.
