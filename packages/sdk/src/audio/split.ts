/**
 * Cuts audio into pieces of at most `maxMs`, each at the quietest moment in the second half of its window, so
 * words stay whole. For models that only read a limited stretch of audio at once.
 */
export function splitAtPauses(samples: Float32Array, sampleRate: number, maxMs: number): Float32Array[] {
  const max = Math.floor((maxMs / 1000) * sampleRate);
  const window = Math.floor(sampleRate * 0.2);
  const step = Math.floor(window / 4);
  const pieces: Float32Array[] = [];
  let start = 0;
  while (samples.length - start > max) {
    let quietest = Infinity;
    let cut = start + max;
    for (let at = start + (max >> 1); at + window <= start + max; at += step) {
      let energy = 0;
      for (let i = at; i < at + window; i++) energy += samples[i] * samples[i];
      if (energy < quietest) {
        quietest = energy;
        cut = at + (window >> 1);
      }
    }
    pieces.push(samples.subarray(start, cut));
    start = cut;
  }
  pieces.push(samples.subarray(start));
  return pieces;
}
