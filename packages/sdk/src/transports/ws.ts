import { pcmFromBytes, pcmToBytes } from "../audio/pcm.ts";
import { PlaybackClock, type Transport } from "../transport.ts";
import { AsyncQueue } from "../util/async.ts";
import { attachSocket, socketOpen, type SocketLike, type SocketMessage } from "../util/socket.ts";

export interface WebSocketAudioOptions {
  /** Sample rate of the PCM16 audio in both directions. Default 16000. */
  sampleRate?: number;
}

/** A transport over a WebSocket you already accepted. Bun's ServerWebSocket needs `receive` and `disconnect`. */
export interface WebSocketTransport extends Transport {
  /** Feed a message yourself, for sockets without an event API (Bun's `websocket.message` handler). */
  receive(message: SocketMessage | ArrayBuffer): void;
  /** Tell the transport the socket closed, for sockets without an event API. */
  disconnect(): void;
}

/**
 * Raw audio over a WebSocket.
 *
 * Wire protocol:
 * - Binary messages, both directions: PCM16 little-endian mono at `sampleRate`.
 * - Server → client text: `{"type":"clear"}` drop queued audio (the caller interrupted);
 *   `{"type":"mark","id":"<id>"}` sent after each piece of audio.
 * - Client → server text: `{"type":"mark","id":"<id>"}` echoed once the audio before that mark has
 *   played. Optional: without marks the server assumes real-time playback. `{"type":"hangup"}` ends input.
 *
 * `connectAudioSocket` from `voiceai-sdk/browser` is a ready-made client.
 */
export function webSocketAudio(socket: SocketLike, options: WebSocketAudioOptions = {}): WebSocketTransport {
  const rate = options.sampleRate ?? 16000;
  const input = new AsyncQueue<Int16Array>();
  const clock = new PlaybackClock(rate);
  let epoch = 0;
  let closed = false;
  let carry: Uint8Array | undefined;

  const send = (data: string | Uint8Array) => {
    if (closed || !socketOpen(socket)) return;
    try {
      socket.send(data);
    } catch {
      // The socket closed between the check and the send.
    }
  };

  const receive = (message: SocketMessage | ArrayBuffer) => {
    if (closed) return;
    if (message instanceof ArrayBuffer) message = new Uint8Array(message);
    if (typeof message === "string") {
      let control: { type?: string; id?: unknown };
      try {
        control = JSON.parse(message);
      } catch {
        return;
      }
      if (control.type === "mark" && typeof control.id === "string") {
        const [markEpoch, position] = control.id.split(":").map(Number);
        if (markEpoch === epoch && Number.isFinite(position)) clock.ack(position);
      } else if (control.type === "hangup") {
        disconnect();
      }
      return;
    }
    let bytes = message;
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
    if (bytes.length) input.push(pcmFromBytes(bytes));
  };

  const disconnect = () => {
    if (closed) return;
    closed = true;
    clock.close();
    input.end();
  };

  const attachment = attachSocket(socket, { message: receive, close: disconnect });

  return {
    name: "websocket",
    inputSampleRate: rate,
    outputSampleRate: rate,
    input,
    play(pcm) {
      if (closed || !pcm.length) return;
      clock.write(pcm.length);
      send(pcmToBytes(pcm));
      send(JSON.stringify({ type: "mark", id: `${epoch}:${clock.written()}` }));
    },
    clear() {
      epoch++;
      clock.clear();
      send(JSON.stringify({ type: "clear" }));
    },
    written: () => clock.written(),
    played: () => clock.played(),
    waitForPlayback: (position, signal) => clock.waitFor(position, signal),
    receive,
    disconnect,
    close() {
      attachment.detach();
      disconnect();
      try {
        socket.close(1000);
      } catch {
        // Already closed.
      }
    },
  };
}
