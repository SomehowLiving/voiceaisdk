import { decodeMulaw, encodeMulaw } from "../audio/mulaw.ts";
import { PlaybackClock, type Transport } from "../transport.ts";
import { AsyncQueue } from "../util/async.ts";
import { Emitter } from "../util/emitter.ts";
import { attachSocket, decodeBase64, encodeBase64, socketOpen, type SocketLike, type SocketMessage } from "../util/socket.ts";

export interface TwilioCall {
  streamSid: string;
  callSid: string;
  accountSid: string;
  /** `<Parameter>` values from your TwiML `<Stream>`. */
  customParameters: Record<string, string>;
}

export interface TwilioTransport extends Transport {
  /** Resolves when Twilio sends the `start` message for the stream. */
  readonly call: Promise<TwilioCall>;
  /** Fires when the caller presses a key. */
  onDtmf(listener: (digit: string) => void): () => void;
  /** Feed a message yourself, for sockets without an event API (Bun's `websocket.message` handler). */
  receive(message: SocketMessage | ArrayBuffer): void;
  disconnect(): void;
}

const RATE = 8000;
const MAX_PAYLOAD = 8000; // one second of μ-law per media message

/**
 * Turns a Twilio Media Streams WebSocket into a transport. Audio arrives as 8 kHz μ-law; the session
 * converts it. Playback position comes from Twilio `mark` events, and barge-in sends `clear`.
 */
export function twilioMediaStream(socket: SocketLike): TwilioTransport {
  const input = new AsyncQueue<Int16Array>();
  const clock = new PlaybackClock(RATE);
  const events = new Emitter<{ dtmf: string }>();
  let streamSid: string | undefined;
  let epoch = 0;
  let closed = false;
  let resolveCall!: (call: TwilioCall) => void;
  const call = new Promise<TwilioCall>((resolve) => (resolveCall = resolve));
  // Audio queued before `start` arrives cannot be sent yet (there is no streamSid).
  let early: Int16Array[] = [];

  const send = (message: object) => {
    if (closed || !socketOpen(socket)) return;
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // Socket already gone.
    }
  };

  const sendAudio = (pcm: Int16Array) => {
    const mulaw = encodeMulaw(pcm);
    for (let offset = 0; offset < mulaw.length; offset += MAX_PAYLOAD) {
      send({ event: "media", streamSid, media: { payload: encodeBase64(mulaw.subarray(offset, offset + MAX_PAYLOAD)) } });
    }
    send({ event: "mark", streamSid, mark: { name: `${epoch}:${clock.written()}` } });
  };

  const receive = (raw: SocketMessage | ArrayBuffer) => {
    if (closed) return;
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw);
    let message: TwilioMessage;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    switch (message.event) {
      case "start": {
        streamSid = message.start?.streamSid ?? message.streamSid;
        resolveCall({
          streamSid: streamSid ?? "",
          callSid: message.start?.callSid ?? "",
          accountSid: message.start?.accountSid ?? "",
          customParameters: message.start?.customParameters ?? {},
        });
        const pending = early;
        early = [];
        for (const pcm of pending) sendAudio(pcm);
        break;
      }
      case "media":
        if (message.media?.payload && (!message.media.track || message.media.track === "inbound")) {
          input.push(decodeMulaw(decodeBase64(message.media.payload)));
        }
        break;
      case "mark": {
        const [markEpoch, position] = (message.mark?.name ?? "").split(":").map(Number);
        if (markEpoch === epoch && Number.isFinite(position)) clock.ack(position);
        break;
      }
      case "dtmf":
        if (message.dtmf?.digit) events.emit("dtmf", message.dtmf.digit);
        break;
      case "stop":
        disconnect();
        break;
    }
  };

  const disconnect = () => {
    if (closed) return;
    closed = true;
    clock.close();
    input.end();
  };

  const attachment = attachSocket(socket, { message: receive, close: disconnect });

  return {
    name: "twilio",
    inputSampleRate: RATE,
    outputSampleRate: RATE,
    input,
    call,
    play(pcm) {
      if (closed || !pcm.length) return;
      clock.write(pcm.length);
      if (streamSid) sendAudio(pcm);
      else early.push(pcm);
    },
    clear() {
      epoch++;
      clock.clear();
      early = [];
      if (streamSid) send({ event: "clear", streamSid });
    },
    written: () => clock.written(),
    played: () => clock.played(),
    waitForPlayback: (position, signal) => clock.waitFor(position, signal),
    onDtmf: (listener) => events.on("dtmf", listener),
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

interface TwilioMessage {
  event?: string;
  streamSid?: string;
  start?: { streamSid?: string; callSid?: string; accountSid?: string; customParameters?: Record<string, string> };
  media?: { track?: string; payload?: string };
  mark?: { name?: string };
  dtmf?: { digit?: string };
}
