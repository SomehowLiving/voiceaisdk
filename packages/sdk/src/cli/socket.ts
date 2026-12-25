import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { SocketLike } from "../util/socket.ts";

// Node has a WebSocket client but no server. The talk page is one browser on the same computer, which needs little
// of the protocol (RFC 6455): no extensions, no compression. Do not use this for anything that faces the internet.

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE = 1 << 20;
const [CONTINUATION, TEXT, BINARY, CLOSE, PING, PONG] = [0, 1, 2, 8, 9, 10];

/** Answers a WebSocket upgrade. Returns undefined, with the connection closed, when the request is not one. */
export function acceptWebSocket(request: IncomingMessage, stream: Duplex, head: Buffer): SocketLike | undefined {
  const key = request.headers["sec-websocket-key"];
  if (request.headers.upgrade?.toLowerCase() !== "websocket" || request.headers["sec-websocket-version"] !== "13" || !key) {
    stream.end("HTTP/1.1 426 Upgrade Required\r\nSec-WebSocket-Version: 13\r\nConnection: close\r\n\r\n");
    return undefined;
  }
  const accept = createHash("sha1").update(key + GUID).digest("base64");
  stream.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);

  const listeners: Record<string, Set<(...args: never[]) => void>> = { message: new Set(), close: new Set() };
  const emit = (event: string, ...args: unknown[]) => listeners[event].forEach((listener) => (listener as (...args: unknown[]) => void)(...args));
  let state = 1;
  let received = head;
  let parts: Buffer[] = [];
  let kind = 0;

  const write = (opcode: number, payload: Uint8Array) => {
    const size = payload.byteLength;
    const header = Buffer.alloc(size < 126 ? 2 : size < 65536 ? 4 : 10);
    header[0] = 0x80 | opcode;
    if (size < 126) header[1] = size;
    else if (size < 65536) {
      header[1] = 126;
      header.writeUInt16BE(size, 2);
    } else {
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(size), 2);
    }
    stream.write(Buffer.concat([header, payload]));
  };
  const gone = () => {
    if (state === 3) return;
    state = 3;
    stream.destroy();
    emit("close");
  };
  const close = (code = 1000) => {
    if (state !== 1) return;
    state = 2;
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code);
    write(CLOSE, payload);
    stream.end();
    // The browser normally closes its side. Do not wait for one that does not.
    setTimeout(gone, 1000).unref();
  };

  /** Takes one frame off the front of what was received. Returns false when it is not complete yet. */
  const readFrame = (): boolean => {
    if (received.length < 2) return false;
    const opcode = received[0] & 0x0f;
    const final = (received[0] & 0x80) !== 0;
    let size = received[1] & 0x7f;
    let at = 2;
    if (size === 126) {
      if (received.length < 4) return false;
      size = received.readUInt16BE(2);
      at = 4;
    } else if (size === 127) {
      if (received.length < 10) return false;
      size = Number(received.readBigUInt64BE(2));
      at = 10;
    }
    // Browsers always mask what they send, and never set the reserved bits without an extension.
    if (!(received[1] & 0x80) || received[0] & 0x70) return close(1002), false;
    if (size + parts.reduce((sum, part) => sum + part.length, 0) > MAX_MESSAGE) return close(1009), false;
    if (received.length < at + 4 + size) return false;
    const mask = received.subarray(at, at + 4);
    const payload = Buffer.from(received.subarray(at + 4, at + 4 + size));
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    received = received.subarray(at + 4 + size);

    if (opcode === CLOSE) close(1000);
    else if (opcode === PING) write(PONG, payload);
    else if (opcode === TEXT || opcode === BINARY || opcode === CONTINUATION) {
      if (opcode !== CONTINUATION) kind = opcode;
      parts.push(payload);
      if (final) {
        const message = Buffer.concat(parts);
        parts = [];
        emit("message", kind === TEXT ? message.toString("utf8") : new Uint8Array(message), kind === BINARY);
      }
    }
    return true;
  };
  const read = () => {
    while (state === 1 && readFrame());
  };

  (stream as Duplex & { setNoDelay?(on: boolean): void }).setNoDelay?.(true);
  stream.on("data", (data: Buffer) => {
    received = received.length ? Buffer.concat([received, data]) : data;
    read();
  });
  stream.on("error", gone);
  stream.on("end", gone);
  stream.on("close", gone);
  // Lets the caller add its listeners before the first message.
  queueMicrotask(read);

  return {
    get readyState() {
      return state;
    },
    send(data) {
      if (state !== 1) return;
      if (typeof data === "string") write(TEXT, Buffer.from(data));
      else write(BINARY, ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data as ArrayBuffer));
    },
    close,
    on: (event, listener) => listeners[event]?.add(listener),
    off: (event, listener) => listeners[event]?.delete(listener),
  };
}
