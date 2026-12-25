# Talk to the SDK

A page for having a spoken conversation with the SDK in your browser. It runs only on your computer.

## Start it

You need [Bun](https://bun.sh). From the root of the repository:

```bash
npm install
npm run talk
```

Then open http://localhost:4010.

## Choose what runs

Put keys in `packages/sdk/.env.local`, which git ignores.

| Setting | What it turns on |
| --- | --- |
| `DEEPGRAM_API_KEY` | English speech in the cloud |
| `SARVAM_API_KEY` | Hindi, listening and speaking |
| `GROQ_API_KEY` | Answers from a language model. Without it, the page repeats what you say |
| `TALK_API_URL`, `TALK_API_KEY`, `TALK_MODEL` | Another service with an OpenAI-style chat API |
| `VOICE_MODELS_DIR` | Where the models for "This computer" are kept. Default `examples/talk/models` |

"This computer" needs about 160 MB of packages, which `npm run talk` installs the first time, and downloads about
160 MB of models on the first call. With it, your voice stays on this computer. If you also pick the language
model, the text of what you said goes to that service.

## When the internet fails

If a cloud service sends nothing for 4 seconds, something on this computer takes over until the call ends: Moonshine
listens, Kokoro speaks, and the page repeats what you say when it can't reach the language model. The page says so, and
the terminal shows the reason. This needs the models for "This computer", which start loading with your first call.

Hindi calls have no such backup, because nothing on this computer speaks Hindi yet.

## What to try

- Interrupt a reply halfway. The page crosses out what you didn't hear, and the agent only remembers the rest.
- Pause in the middle of a sentence, and see whether it waits for you.
- Compare the timing under each reply between the cloud and this computer.
