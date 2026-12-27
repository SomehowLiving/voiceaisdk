/**
 * Runs one speech model in its own process (Node, Bun, Deno). ONNX Runtime computes synchronously in these
 * runtimes, so in the main process a single sentence of speech would stop the session from hearing the caller.
 *
 * A process rather than a thread: onnxruntime-node 1.21, which kokoro-js pins, crashes the whole program once
 * more than one thread has loaded it.
 */
import { createRequire } from "node:module";
import type { VoiceIsolatorStream } from "../types.ts";
import type { KokoroEngine, KokoroModule } from "./kokoro.ts";
import type { OnnxRun } from "./onnx.ts";
import type { OrtModule } from "./silero.ts";
import type { AsrPipeline, TransformersModule } from "./transformers.ts";
import type { WorkerReply, WorkerRequest, WorkerSpec } from "./worker-host.ts";

const reply = (message: WorkerReply) => process.send!(message);

let asr: AsrPipeline | undefined;
let tts: KokoroEngine | undefined;
let onnx: OnnxRun | undefined;
let isolator: VoiceIsolatorStream | undefined;

/** kokoro-js reads the cache folder from its own copy of Transformers.js, which must be the one configured here. */
function sharesTransformers(): boolean {
  const here = createRequire(import.meta.url);
  const kokoro = createRequire(here.resolve("kokoro-js"));
  return here.resolve("@huggingface/transformers") === kokoro.resolve("@huggingface/transformers");
}

async function load(spec: WorkerSpec): Promise<unknown> {
  if (spec.kind === "onnx" || spec.kind === "isolator") {
    let ort: OrtModule;
    try {
      const module = (await import(spec.modules?.onnx ?? "onnxruntime-node")) as OrtModule & { default?: OrtModule };
      ort = module.InferenceSession ? module : module.default!;
    } catch (cause) {
      throw Object.assign(cause as Error, { missing: true });
    }
    if (spec.files) {
      const { IsolatorStream, loadIsolator } = await import("./isolator.ts");
      isolator = new IsolatorStream(await loadIsolator(ort, spec.files, spec.device.split(",")));
      return undefined;
    }
    const { createRun } = await import("./onnx.ts");
    onnx = await createRun(ort, spec.bytes!, spec.device.split(","));
    return undefined;
  }
  let transformers: TransformersModule | undefined;
  let kokoro: KokoroModule | undefined;
  try {
    if (spec.kind === "asr" || spec.cacheDir) transformers = (await import(spec.modules?.transformers ?? "@huggingface/transformers")) as TransformersModule;
    if (spec.kind === "tts") kokoro = (await import(spec.modules?.kokoro ?? "kokoro-js")) as KokoroModule;
  } catch (cause) {
    throw Object.assign(cause as Error, { missing: true });
  }
  if (spec.cacheDir) {
    if (kokoro && !spec.modules && !sharesTransformers()) {
      throw new Error("cacheDir has no effect because kokoro-js has its own copy of @huggingface/transformers. Install the version kokoro-js asks for");
    }
    if (transformers?.env) transformers.env.cacheDir = spec.cacheDir;
  }
  const progress = spec.progress ? { progress_callback: (value: unknown) => reply({ progress: value }) } : {};
  if (kokoro) {
    tts = await kokoro.KokoroTTS.from_pretrained(spec.model, { dtype: spec.dtype as string, device: spec.device, ...progress });
    return tts.voices ? structuredClone({ ...tts.voices }) : undefined;
  }
  asr = await transformers!.pipeline("automatic-speech-recognition", spec.model, {
    device: spec.device,
    ...(spec.dtype !== undefined ? { dtype: spec.dtype } : {}),
    ...progress,
  });
  return undefined;
}

// Never outlive the program that started us.
process.on("disconnect", () => process.exit(0));

process.on("message", async (request: WorkerRequest) => {
  const { id } = request;
  try {
    if (request.op === "load") reply({ id, ok: true, value: await load(request.spec) });
    else if (request.op === "asr") {
      const result = await asr!(request.audio, request.options);
      reply({ id, ok: true, value: { text: (Array.isArray(result) ? result[0] : result)?.text ?? "" } });
    } else if (request.op === "isolate") {
      reply({ id, ok: true, value: await isolator!.process(request.pcm) });
    } else if (request.op === "enroll") {
      reply({ id, ok: true, value: await isolator!.enroll(request.sample) });
    } else if (request.op === "onnx") {
      reply({ id, ok: true, value: await onnx!(request.data, request.dims) });
    } else {
      const { audio, sampling_rate } = await tts!.generate(request.text, request.options);
      reply({ id, ok: true, value: { audio, sampling_rate } });
    }
  } catch (error) {
    reply({ id, ok: false, message: error instanceof Error ? error.message : String(error), missing: !!(error as { missing?: boolean })?.missing });
  }
});
