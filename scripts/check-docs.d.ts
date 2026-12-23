// Packages the docs samples use that this repo does not install.
declare module "ws" {
  export class WebSocket {
    readonly readyState: number;
    send(data: string | ArrayBufferLike | ArrayBufferView): void;
    close(code?: number, reason?: string): void;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    on(event: string, listener: (...args: any[]) => void): this;
    addEventListener(type: string, listener: (event: never) => void): void;
    removeEventListener(type: string, listener: (event: never) => void): void;
  }
  export class WebSocketServer {
    constructor(options: { port?: number; server?: unknown; path?: string; noServer?: boolean });
    on(event: "connection", listener: (socket: WebSocket, request: import("node:http").IncomingMessage) => void): this;
  }
}
declare module "ai" {
  export function streamText(options: {
    model: string;
    system?: string;
    messages: { role: "user" | "assistant"; content: string }[];
    abortSignal?: AbortSignal;
  }): { textStream: AsyncIterable<string> & ReadableStream<string> };
}
// Loaded by the bundler in browser samples.
declare module "onnxruntime-web" {
  const ort: import("voiceai-sdk/device").OrtModule;
  export = ort;
}
declare module "@huggingface/transformers" {
  export const pipeline: import("voiceai-sdk/device").TransformersModule["pipeline"];
}
declare module "kokoro-js" {
  export const KokoroTTS: import("voiceai-sdk/device").KokoroModule["KokoroTTS"];
}
declare const Bun: {
  serve(options: {
    port: number;
    fetch(request: Request, server: { upgrade(request: Request): boolean }): Response | undefined;
    websocket: {
      open(socket: BunSocket): void | Promise<void>;
      message(socket: BunSocket, data: string | Uint8Array): void;
      close(socket: BunSocket): void;
    };
  }): void;
};
interface BunSocket {
  send(data: string | ArrayBufferLike | ArrayBufferView): number;
  close(code?: number, reason?: string): void;
}
