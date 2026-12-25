// Writes the feature table on the "Compare providers" page from the adapters themselves, so it cannot promise
// more than the code does. Run with `npm run docs:providers`; `npm run check:docs` fails when it is out of date.
import { readFileSync, writeFileSync } from "node:fs";

const sdk = new URL("../packages/sdk/src/", import.meta.url);
const file = new URL("../lib/docs/provider-table.ts", import.meta.url);
const from = async (path, name) => (await import(new URL(path, sdk).href))[name];
const device = await from("device/index.ts", "device");

const PROVIDERS = [
  ...(await Promise.all(
    [
      ["deepgram", "Deepgram"],
      ["elevenlabs", "ElevenLabs"],
      ["cartesia", "Cartesia"],
      ["assemblyai", "AssemblyAI"],
      ["openai", "OpenAI"],
      ["groq", "Groq"],
      ["sarvam", "Sarvam"],
    ].map(async ([id, title]) => ({ id, title, page: id, make: await from(`providers/${id}.ts`, id) })),
  )),
  { id: "moonshine", title: "Moonshine", page: "whisper", make: device.moonshine },
  { id: "whisper", title: "Whisper", page: "whisper", make: device.whisper },
  { id: "kokoro", title: "Kokoro", page: "kokoro", make: device.kokoro },
];

const yes = (value) => (value ? "Yes" : "–");
const rows = PROVIDERS.map(({ id, title, page, make }) => {
  const provider = make();
  const { capabilities: can } = provider;
  const hears = provider.transcribe || provider.listen;
  return [
    `@[${id}] [${title}](/docs/providers/${page})`,
    provider.placement === "cloud" ? "Cloud" : "Your hardware",
    yes(hears),
    hears ? (can.streamingStt ? "Yes" : "At pauses") : "–",
    hears ? yes(can.wordTimings) : "–",
    yes(provider.speak),
    provider.speak ? yes(can.voices) : "–",
  ];
});
const HEAD = ["Provider", "Runs", "Listens", "Live text", "Word times", "Speaks", "Voices"];

const source = `// Generated from the adapters by scripts/provider-table.mjs. Do not edit: run \`npm run docs:providers\`.
export const PROVIDER_HEAD = ${JSON.stringify(HEAD)};
export const PROVIDER_ROWS = [
${rows.map((row) => `  ${JSON.stringify(row)},`).join("\n")}
];
`;

/** Whether the table in the docs still matches the code. */
export const upToDate = () => readFileSync(file, "utf8") === source;

if (process.argv[1] === new URL(import.meta.url).pathname) writeFileSync(file, source);
