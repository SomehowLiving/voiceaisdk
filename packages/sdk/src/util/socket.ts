/**
 * The WebSocket shapes the SDK accepts: the standard browser/Node/Bun/Workers WebSocket
 * (`addEventListener`), the `ws` package (`on`), and sockets whose messages you forward yourself
 * (Bun's `ServerWebSocket`).
 */
export interface SocketLike {
  send(data: string | ArrayBufferLike | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
  readonly readyState?: number;
  binaryType?: string;
  addEventListener?(type: string, listener: (event: never) => void): void;
  removeEventListener?(type: string, listener: (event: never) => void): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on?(event: string, listener: (...args: any[]) => void): unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  off?(event: string, listener: (...args: any[]) => void): unknown;
}

export type SocketMessage = string | Uint8Array;

export interface SocketHandlers {
  message(data: SocketMessage): void;
  close(): void;
}

/** Normalizes whatever a socket delivers into a string or bytes. */
export function toMessage(data: unknown): SocketMessage | undefined {
  if (typeof data === "string") return data;
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (Array.isArray(data)) {
    // `ws` can deliver fragmented messages as Buffer[].
    const parts = data.map((d) => toMessage(d)).filter((d): d is Uint8Array => d instanceof Uint8Array);
    const total = parts.reduce((n, p) => n + p.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.byteLength;
    }
    return out;
  }
  return undefined;
}

/**
 * Subscribes to a socket's messages and close. Returns `false` when the socket has no event API,
 * in which case the caller must forward messages with `receive()`.
 */
export function attachSocket(socket: SocketLike, handlers: SocketHandlers): { attached: boolean; detach(): void } {
  if (typeof socket.addEventListener === "function") {
    if ("binaryType" in socket) {
      try {
        socket.binaryType = "arraybuffer";
      } catch {
        // Some implementations make binaryType read-only.
      }
    }
    const onMessage = (event: { data: unknown }) => {
      const message = toMessage(event.data);
      if (message !== undefined) handlers.message(message);
      else if (typeof Blob !== "undefined" && event.data instanceof Blob) {
        void event.data.arrayBuffer().then((buffer) => handlers.message(new Uint8Array(buffer)));
      }
    };
    const onClose = () => handlers.close();
    socket.addEventListener("message", onMessage as (event: never) => void);
    socket.addEventListener("close", onClose as (event: never) => void);
    return {
      attached: true,
      detach() {
        socket.removeEventListener?.("message", onMessage as (event: never) => void);
        socket.removeEventListener?.("close", onClose as (event: never) => void);
      },
    };
  }
  if (typeof socket.on === "function") {
    const onMessage = (data: unknown, isBinary?: boolean) => {
      const message = toMessage(data);
      if (message === undefined) return;
      // `ws` delivers text frames as Buffers too; isBinary tells them apart.
      handlers.message(isBinary === false && message instanceof Uint8Array ? new TextDecoder().decode(message) : message);
    };
    const onClose = () => handlers.close();
    socket.on("message", onMessage);
    socket.on("close", onClose);
    return {
      attached: true,
      detach() {
        socket.off?.("message", onMessage);
        socket.off?.("close", onClose);
      },
    };
  }
  return { attached: false, detach() {} };
}

const OPEN = 1;

export function socketOpen(socket: SocketLike): boolean {
  return socket.readyState === undefined || socket.readyState === OPEN;
}

export function encodeBase64(bytes: Uint8Array): string {
  const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64;
  if (typeof native === "function") return native.call(bytes);
  const NodeBuffer = (globalThis as { Buffer?: { from(b: Uint8Array): { toString(enc: string): string } } }).Buffer;
  if (NodeBuffer) return NodeBuffer.from(bytes).toString("base64");
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function decodeBase64(text: string): Uint8Array {
  const native = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }).fromBase64;
  if (typeof native === "function") return native(text);
  const NodeBuffer = (globalThis as { Buffer?: { from(s: string, enc: string): Uint8Array } }).Buffer;
  if (NodeBuffer) {
    const buffer = NodeBuffer.from(text, "base64");
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  }
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
