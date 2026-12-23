import { VoiceError } from "../errors.ts";
import { decodeMulaw } from "./mulaw.ts";

export interface WavFormat {
  /** 1 = PCM integer, 3 = IEEE float, 7 = μ-law. */
  formatTag: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
}

export interface WavHeader extends WavFormat {
  /** Byte offset of the first audio byte. */
  dataOffset: number;
  /** Length of the data chunk in bytes, or undefined when the header leaves it open (streaming WAV). */
  dataLength: number | undefined;
}

const text = (bytes: Uint8Array, offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));

export function isWav(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && text(bytes, 0) === "RIFF" && text(bytes, 8) === "WAVE";
}

/**
 * Parses a WAV header. Returns `undefined` when more bytes are needed to reach the data chunk,
 * and throws `invalid_audio` when the bytes are not a WAV file the SDK can read.
 */
export function parseWavHeader(bytes: Uint8Array): WavHeader | undefined {
  if (bytes.length < 12) return undefined;
  if (!isWav(bytes)) throw new VoiceError("invalid_audio", { message: "Not a RIFF/WAVE file" });
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let format: WavFormat | undefined;
  while (offset + 8 <= bytes.length) {
    const id = text(bytes, offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt ") {
      if (body + 16 > bytes.length) return undefined;
      let formatTag = view.getUint16(body, true);
      const channels = view.getUint16(body + 2, true);
      const sampleRate = view.getUint32(body + 4, true);
      const bitsPerSample = view.getUint16(body + 14, true);
      if (formatTag === 0xfffe) {
        // WAVE_FORMAT_EXTENSIBLE: the real format is the first two bytes of the sub-format GUID.
        if (body + 26 > bytes.length) return undefined;
        formatTag = view.getUint16(body + 24, true);
      }
      format = { formatTag, channels, sampleRate, bitsPerSample };
    } else if (id === "data") {
      if (!format) throw new VoiceError("invalid_audio", { message: "WAV data chunk before fmt chunk" });
      checkSupported(format);
      const open = size === 0 || size === 0xffffffff;
      return { ...format, dataOffset: body, dataLength: open ? undefined : size };
    }
    offset = body + size + (size % 2);
  }
  return undefined;
}

function checkSupported(format: WavFormat): void {
  const { formatTag, bitsPerSample, channels, sampleRate } = format;
  const ok =
    channels >= 1 &&
    sampleRate > 0 &&
    ((formatTag === 1 && [8, 16, 24, 32].includes(bitsPerSample)) ||
      (formatTag === 3 && bitsPerSample === 32) ||
      (formatTag === 7 && bitsPerSample === 8));
  if (!ok) {
    throw new VoiceError("invalid_audio", {
      message: `Unsupported WAV format (tag ${formatTag}, ${bitsPerSample}-bit, ${channels} channels)`,
    });
  }
}

/** Decodes interleaved WAV sample bytes to PCM16 mono, mixing channels down. */
export function decodeWavSamples(bytes: Uint8Array, format: WavFormat): Int16Array {
  const { formatTag, bitsPerSample, channels } = format;
  const bytesPerSample = bitsPerSample / 8;
  const frames = Math.floor(bytes.length / (bytesPerSample * channels));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const mulaw = formatTag === 7 ? decodeMulaw(bytes.subarray(0, frames * channels)) : undefined;
  const out = new Int16Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const index = f * channels + c;
      const at = index * bytesPerSample;
      let s: number;
      if (mulaw) s = mulaw[index];
      else if (formatTag === 3) s = view.getFloat32(at, true) * 32768;
      else if (bitsPerSample === 8) s = (bytes[at] - 128) << 8;
      else if (bitsPerSample === 16) s = view.getInt16(at, true);
      else if (bitsPerSample === 24) s = ((bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) << 8) >> 16;
      else s = view.getInt32(at, true) >> 16;
      sum += s;
    }
    out[f] = Math.max(-32768, Math.min(32767, Math.round(sum / channels)));
  }
  return out;
}

export function decodeWav(bytes: Uint8Array): { pcm: Int16Array; sampleRate: number } {
  const header = parseWavHeader(bytes);
  if (!header) throw new VoiceError("invalid_audio", { message: "Truncated WAV header" });
  const end = header.dataLength === undefined ? bytes.length : Math.min(bytes.length, header.dataOffset + header.dataLength);
  return { pcm: decodeWavSamples(bytes.subarray(header.dataOffset, end), header), sampleRate: header.sampleRate };
}

/** Builds a 44-byte PCM16 mono WAV header. Pass `dataBytes` 0xffffffff for a stream of unknown length. */
export function wavHeader(sampleRate: number, dataBytes: number): Uint8Array {
  const header = new Uint8Array(44);
  const view = new DataView(header.buffer);
  const write = (offset: number, value: string) => {
    for (let i = 0; i < 4; i++) header[offset + i] = value.charCodeAt(i);
  };
  const open = dataBytes >= 0xffffffff - 36;
  write(0, "RIFF");
  view.setUint32(4, open ? 0xffffffff : 36 + dataBytes, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, open ? 0xffffffff : dataBytes, true);
  return header;
}

export function encodeWav(pcm: Int16Array, sampleRate: number): Uint8Array {
  const out = new Uint8Array(44 + pcm.length * 2);
  out.set(wavHeader(sampleRate, pcm.length * 2));
  const view = new DataView(out.buffer);
  for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, pcm[i], true);
  return out;
}
