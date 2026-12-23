/** Stands in for Transformers.js inside a model process. Like ONNX Runtime in Node, it computes without yielding. */
export const env = { cacheDir: "default" };

export async function pipeline(_task: string, model: string) {
  if (model === "missing-model") throw new Error("404 Not Found");
  return async (audio: Float32Array, options?: { language?: string }) => {
    if (model === "crashes") process.kill(process.pid, "SIGKILL");
    const until = performance.now() + 300;
    while (performance.now() < until);
    return { text: `${audio.length} samples, ${options?.language}, ${env.cacheDir}` };
  };
}
