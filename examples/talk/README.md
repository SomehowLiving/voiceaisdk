# Talk to the SDK

A small project with the SDK and the packages for on-device models. `npm run talk` in the root of the repository builds
the SDK, installs it here and runs its `talk` command, which opens a page you can talk to. It runs only on your computer.

```bash
npm install
npm run talk                      # then open http://localhost:4010
npm run talk -- doctor --live     # or try every key on the real services
```

You need Node 22 or later. The first run installs about 160 MB of packages, and the first call downloads about 160 MB of
models in the background.

## Settings

Put them in `packages/sdk/.env.local`, which git ignores.

| Setting | What it turns on |
| --- | --- |
| `DEEPGRAM_API_KEY`, `CARTESIA_API_KEY`, `ELEVENLABS_API_KEY`, `ASSEMBLYAI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, `SARVAM_API_KEY` | That provider, for the languages it knows |
| `GROQ_API_KEY` | Also answers from a language model. Without one, the page repeats what you say |
| `TALK_MODEL` | Another language model, such as `openrouter/<model>` |
| `VOICE_MODELS_DIR` | Where on-device models are kept |

## When something fails

If a cloud service sends nothing for 4 seconds, or refuses, the next one takes over until the call ends. With "Automatic"
that is the next provider with a key, then this computer. If you picked a provider, it goes straight to this computer. The
page says so, and the terminal shows the reason. Hindi can be heard on this computer, but not spoken.

## What to try

- Interrupt a reply halfway. The page crosses out what you didn't hear, and the agent only remembers the rest.
- Pause in the middle of a sentence, and see whether it waits for you.
- Compare the timing under each reply between providers.
