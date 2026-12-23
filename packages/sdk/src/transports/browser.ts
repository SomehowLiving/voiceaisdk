import { floatToPcm, pcmFromBytes, pcmToBytes, pcmToFloat } from "../audio/pcm.ts";
import { Resampler } from "../audio/resample.ts";
import type { Transport } from "../transport.ts";
import { AsyncQueue, abortError } from "../util/async.ts";

// Two small AudioWorklet processors: one forwards microphone frames, one plays queued audio and
// reports how many samples have actually reached the speaker.
const WORKLET = `
class VoiceCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel && channel.length) this.port.postMessage(channel.slice(0));
    return true;
  }
}
class VoicePlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.offset = 0;
    this.played = 0;
    this.reported = 0;
    this.port.onmessage = (event) => {
      const message = event.data;
      if (message.type === "play") this.queue.push(message.samples);
      else if (message.type === "clear") {
        this.queue = [];
        this.offset = 0;
        this.port.postMessage({ type: "played", played: this.played, cleared: true });
      }
    };
  }
  process(inputs, outputs) {
    const output = outputs[0];
    const first = output[0];
    let i = 0;
    while (i < first.length && this.queue.length) {
      const head = this.queue[0];
      const n = Math.min(first.length - i, head.length - this.offset);
      first.set(head.subarray(this.offset, this.offset + n), i);
      i += n;
      this.offset += n;
      this.played += n;
      if (this.offset >= head.length) {
        this.queue.shift();
        this.offset = 0;
      }
    }
    for (let c = 1; c < output.length; c++) output[c].set(first);
    if (this.played !== this.reported) {
      this.reported = this.played;
      this.port.postMessage({ type: "played", played: this.played });
    }
    return true;
  }
}
registerProcessor("voiceai-capture", VoiceCapture);
registerProcessor("voiceai-player", VoicePlayer);
`;

export interface BrowserAudioOptions {
  /** Use this stream instead of asking for the microphone. */
  stream?: MediaStream;
  /** Extra getUserMedia audio constraints. Echo cancellation, noise suppression and gain control are on by default. */
  constraints?: MediaTrackConstraints;
  /** Reuse an AudioContext. By default one is created (and closed with the transport). */
  context?: AudioContext;
}

export interface BrowserAudio extends Transport {
  readonly context: AudioContext;
  readonly stream: MediaStream;
  /** Mutes or unmutes the microphone without closing the transport. */
  setMuted(muted: boolean): void;
}

interface Engine {
  context: AudioContext;
  stream: MediaStream;
  capture: AudioWorkletNode;
  player: AudioWorkletNode;
  ownsContext: boolean;
  ownsStream: boolean;
}

async function startEngine(options: BrowserAudioOptions): Promise<Engine> {
  if (typeof AudioWorkletNode === "undefined") throw new Error("AudioWorklet is not available in this browser");
  const ownsContext = !options.context;
  const context = options.context ?? new AudioContext({ latencyHint: "interactive" });
  const ownsStream = !options.stream;
  const stream =
    options.stream ??
    (await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, ...options.constraints },
    }));
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
  try {
    await context.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const source = context.createMediaStreamSource(stream);
  const capture = new AudioWorkletNode(context, "voiceai-capture", { numberOfInputs: 1, numberOfOutputs: 0 });
  source.connect(capture);
  const player = new AudioWorkletNode(context, "voiceai-player", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
  player.connect(context.destination);
  if (context.state === "suspended") await context.resume();
  return { context, stream, capture, player, ownsContext, ownsStream };
}

async function stopEngine(engine: Engine): Promise<void> {
  engine.capture.port.onmessage = null;
  engine.player.port.onmessage = null;
  engine.capture.disconnect();
  engine.player.disconnect();
  if (engine.ownsStream) for (const track of engine.stream.getTracks()) track.stop();
  if (engine.ownsContext) await engine.context.close();
}

/** Tracks playback position from the player worklet's reports. */
class PlayerState {
  written = 0;
  played = 0;
  closed = false;
  #wakers = new Set<() => void>();

  report(played: number, cleared: boolean): void {
    this.played = played;
    if (cleared) this.written = played;
    for (const wake of [...this.#wakers]) wake();
  }

  wake(): void {
    for (const wake of [...this.#wakers]) wake();
  }

  async waitFor(position: number, signal?: AbortSignal): Promise<void> {
    while (!this.closed && this.written >= position && this.played < position) {
      if (signal?.aborted) throw abortError(signal);
      await new Promise<void>((resolve) => {
        const done = () => {
          this.#wakers.delete(done);
          signal?.removeEventListener("abort", done);
          resolve();
        };
        this.#wakers.add(done);
        signal?.addEventListener("abort", done, { once: true });
      });
    }
  }
}

/**
 * The microphone and speaker of this browser tab as a transport, so a session (with on-device stages)
 * can run entirely in the page. Call it from a user gesture so the browser allows audio to start.
 */
export async function browserAudio(options: BrowserAudioOptions = {}): Promise<BrowserAudio> {
  const engine = await startEngine(options);
  const rate = engine.context.sampleRate;
  const input = new AsyncQueue<Int16Array>();
  const state = new PlayerState();
  let muted = false;

  engine.capture.port.onmessage = (event: MessageEvent<Float32Array>) => {
    if (!muted) input.push(floatToPcm(event.data));
  };
  engine.player.port.onmessage = (event: MessageEvent<{ type: string; played: number; cleared?: boolean }>) => {
    if (event.data.type === "played") state.report(event.data.played, !!event.data.cleared);
  };
  for (const track of engine.stream.getAudioTracks()) track.addEventListener("ended", () => input.end());

  return {
    name: "browser",
    inputSampleRate: rate,
    outputSampleRate: rate,
    input,
    context: engine.context,
    stream: engine.stream,
    play(pcm) {
      if (state.closed || !pcm.length) return;
      state.written += pcm.length;
      const samples = pcmToFloat(pcm);
      engine.player.port.postMessage({ type: "play", samples }, [samples.buffer]);
    },
    clear() {
      // Until the worklet confirms, assume nothing more plays.
      state.written = state.played;
      engine.player.port.postMessage({ type: "clear" });
      state.wake();
    },
    written: () => state.written,
    played: () => state.played,
    waitForPlayback: (position, signal) => state.waitFor(position, signal),
    setMuted(value) {
      muted = value;
    },
    async close() {
      if (state.closed) return;
      state.closed = true;
      state.wake();
      input.end();
      await stopEngine(engine);
    },
  };
}

export interface AudioSocketOptions extends BrowserAudioOptions {
  /** Sample rate the server expects. Default 16000, matching `webSocketAudio`. */
  sampleRate?: number;
  /** WebSocket subprotocols, for example to carry a short-lived auth token. */
  protocols?: string | string[];
}

export interface AudioSocket {
  readonly socket: WebSocket;
  readonly context: AudioContext;
  setMuted(muted: boolean): void;
  /** Resolves when the socket closes. */
  readonly closed: Promise<void>;
  close(): Promise<void>;
}

/**
 * Browser client for `webSocketAudio` on your server: streams the microphone as PCM16, plays the replies,
 * drops queued audio when the server sends `clear`, and acknowledges marks once their audio has played.
 */
export async function connectAudioSocket(url: string | URL, options: AudioSocketOptions = {}): Promise<AudioSocket> {
  const serverRate = options.sampleRate ?? 16000;
  // Microphone first: the server starts a session as soon as the socket opens, and may speak right away.
  const engine = await startEngine(options);
  const socket = new WebSocket(url, options.protocols);
  socket.binaryType = "arraybuffer";
  const opened = new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", () => reject(new Error(`Could not connect to ${String(url)}`)), { once: true });
  });
  const rate = engine.context.sampleRate;
  const up = new Resampler(rate, serverRate);
  const down = new Resampler(serverRate, rate);
  const state = new PlayerState();
  const marks: { id: string; position: number }[] = [];
  let muted = false;
  let carry: Uint8Array | undefined;

  const flushMarks = () => {
    while (marks.length && state.played >= marks[0].position) {
      const mark = marks.shift()!;
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "mark", id: mark.id }));
    }
  };

  engine.capture.port.onmessage = (event: MessageEvent<Float32Array>) => {
    if (muted || socket.readyState !== WebSocket.OPEN) return;
    const pcm = up.process(floatToPcm(event.data));
    if (pcm.length) socket.send(pcmToBytes(pcm));
  };
  engine.player.port.onmessage = (event: MessageEvent<{ type: string; played: number; cleared?: boolean }>) => {
    if (event.data.type !== "played") return;
    state.report(event.data.played, !!event.data.cleared);
    flushMarks();
  };

  socket.addEventListener("message", (event: MessageEvent) => {
    if (typeof event.data === "string") {
      let control: { type?: string; id?: string };
      try {
        control = JSON.parse(event.data);
      } catch {
        return;
      }
      if (control.type === "clear") {
        state.written = state.played;
        marks.length = 0;
        down.reset();
        engine.player.port.postMessage({ type: "clear" });
      } else if (control.type === "mark" && control.id !== undefined) {
        marks.push({ id: control.id, position: state.written });
        flushMarks();
      }
      return;
    }
    let bytes = new Uint8Array(event.data as ArrayBuffer);
    if (carry) {
      const joined = new Uint8Array(carry.length + bytes.length);
      joined.set(carry);
      joined.set(bytes, carry.length);
      bytes = joined;
      carry = undefined;
    }
    if (bytes.length % 2) {
      carry = bytes.slice(bytes.length - 1);
      bytes = bytes.subarray(0, bytes.length - 1);
    }
    const pcm = down.process(pcmFromBytes(bytes));
    if (!pcm.length) return;
    state.written += pcm.length;
    const samples = pcmToFloat(pcm);
    engine.player.port.postMessage({ type: "play", samples }, [samples.buffer]);
  });

  const closed = new Promise<void>((resolve) => socket.addEventListener("close", () => resolve(), { once: true }));
  void closed.then(() => stopEngine(engine)).catch(() => {});
  await opened; // a failed connection also fires "close", which releases the microphone

  return {
    socket,
    context: engine.context,
    closed,
    setMuted(value) {
      muted = value;
    },
    async close() {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "hangup" }));
      socket.close(1000);
      await closed;
    },
  };
}
