/** Stands in for kokoro-js inside a model process: 50 ms of blocking work, then a short clip. */
export const KokoroTTS = {
  async from_pretrained(_model: string, options: { dtype?: string; progress_callback?: (p: unknown) => void }) {
    options.progress_callback?.({ status: "ready" });
    return {
      voices: { af_heart: { name: "Heart" } },
      async generate(text: string, { voice }: { voice?: string } = {}) {
        const until = performance.now() + 50;
        while (performance.now() < until);
        if (text === "bad") throw new Error(`cannot say it with ${voice}`);
        return { audio: new Float32Array(text.length).fill(0.5), sampling_rate: 24000 };
      },
    };
  },
};
