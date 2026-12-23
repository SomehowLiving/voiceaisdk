// The parts of Bun this example uses.
declare module "*.html" {
  const page: unknown;
  export default page;
}

interface BunSocket<Data> {
  readonly data: Data;
  readonly readyState: number;
  send(data: string | ArrayBufferLike | ArrayBufferView): number;
  close(code?: number, reason?: string): void;
}

declare const Bun: {
  serve<Data>(options: {
    hostname: string;
    port: number;
    development?: boolean;
    routes: Record<string, unknown>;
    fetch(request: Request, server: { upgrade(request: Request, options: { data: Data }): boolean }): Response | undefined;
    websocket: {
      open(socket: BunSocket<Data>): void | Promise<void>;
      message(socket: BunSocket<Data>, message: string | Uint8Array): void;
      close(socket: BunSocket<Data>): void;
    };
  }): { url: URL };
};
