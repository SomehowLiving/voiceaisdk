import type { Provider } from "../types.ts";
import { assemblyai } from "./assemblyai.ts";
import { cartesia } from "./cartesia.ts";
import { deepgram } from "./deepgram.ts";
import { elevenlabs } from "./elevenlabs.ts";
import { groq } from "./groq.ts";
import { openai } from "./openai.ts";
import { sarvam } from "./sarvam.ts";

/** Every built-in cloud provider, in the order `auto()` tries them. The language of a session can change it. */
export const CLOUD: readonly { title: string; make(options: { timeoutMs?: number }): Provider }[] = [
  { title: "Deepgram", make: deepgram },
  { title: "Cartesia", make: cartesia },
  { title: "ElevenLabs", make: elevenlabs },
  { title: "AssemblyAI", make: assemblyai },
  { title: "OpenAI", make: openai },
  { title: "Groq", make: groq },
  { title: "Sarvam", make: sarvam },
];
