import { type DocPage, cards, code, h2, note, p, table, ts, ul, warn } from "../blocks";

const section = "Connect audio";

const overview: DocPage = {
  slug: "integrations",
  title: "Connect audio",
  description: "A transport carries live audio between a session and a phone call, a browser, or your own code.",
  section,
  blocks: [
    p("Pass a transport to `session.connect`. From then on the session hears the caller through it and speaks through it. A session holds one transport at a time."),
    cards(3, [
      { title: "Twilio", text: "Phone calls over Media Streams.", href: "/docs/integrations/twilio", mark: "twilio" },
      { title: "WebSocket", text: "Raw audio between your server and any client.", href: "/docs/integrations/websocket", icon: "network" },
      { title: "Browser", text: "The microphone and speakers of the page.", href: "/docs/integrations/browser", icon: "mic" },
    ]),
    h2("Which one"),
    table(
      ["The caller is", "The session runs", "Use"],
      [
        ["On the phone", "On your server", "`twilioMediaStream(socket)`"],
        ["In a browser", "On your server", "`webSocketAudio(socket)` on the server, `connectAudioSocket(url)` in the page"],
        ["In a browser", "In the page", "`browserAudio()`"],
        ["A test", "In the test", "`memoryTransport()`"],
      ],
    ),
    h2("In memory"),
    p("`memoryTransport()` returns both ends of a connection, so code can play the caller. It is how the SDK tests itself."),
    ts(`
      import { createSession, memoryTransport } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using session = await createSession(mock());
      const { transport, caller } = memoryTransport();
      session.connect(transport);

      const done = session.converse((text) => \`You said \${text}.\`);
      caller.send(mock.samples("hello"));
      caller.silence(1000);
      caller.hangup();
      await done;
    `),
    h2("Write your own"),
    p("Implement `Transport` to connect anything else. The one thing it must get right is `played()`: how many samples the caller has heard. The session uses it to know what was said when someone interrupts. `PlaybackClock` keeps that count for you if your connection can't report it exactly."),
    note(undefined, "There is no LiveKit or WebRTC transport yet. See [What is not built yet](/docs/reference/roadmap)."),
  ],
};

const twilio: DocPage = {
  slug: "integrations/twilio",
  title: "Twilio",
  description: "Answer phone calls with Twilio Media Streams.",
  section,
  blocks: [
    p("Twilio calls your web server when the phone rings. You answer with a short XML document that tells it to open a WebSocket, and the call's audio flows over that."),
    h2("Answer a call"),
    ts(`
      import { createServer } from "node:http";
      import { WebSocketServer } from "ws";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { twilioMediaStream } from "voiceai-sdk/twilio";

      const server = createServer((request, response) => {
        response.setHeader("content-type", "text/xml");
        response.end(\`<Response><Connect><Stream url="wss://\${request.headers.host}/media" /></Connect></Response>\`);
      });

      new WebSocketServer({ server, path: "/media" }).on("connection", async (socket) => {
        const phone = twilioMediaStream(socket);
        await using session = await createSession(deepgram(), { language: "en" });
        session.connect(phone);

        await session.say\`Thanks for calling. How can I help?\`;
        await session.converse((text) => \`You said: \${text}\`); // resolves when the caller hangs up
      });

      server.listen(3000);
    `),
    p("Point your Twilio number's voice webhook at this server. For local work, expose port 3000 with a tunnel, because Twilio has to reach it."),
    h2("What the transport does"),
    ul(
      "Converts between the phone network's 8 kHz μ-law audio and what your providers use. You don't set `sampleRate`.",
      "Clears audio Twilio has queued when the caller interrupts.",
      "Uses Twilio's marks to know how much of a reply has played.",
    ),
    h2("Call details and keypad"),
    ts(`
      import type { WebSocket } from "ws";
      import { twilioMediaStream } from "voiceai-sdk/twilio";

      export async function describe(socket: WebSocket) {
        const phone = twilioMediaStream(socket);
        phone.onDtmf((digit) => console.log("pressed", digit));

        const { callSid, customParameters } = await phone.call;
        console.log(callSid, customParameters.caller);
      }
    `),
    p("`customParameters` holds values you put in the XML. That is how you pass the caller's number along:"),
    code("text", `
      <Stream url="wss://example.com/media">
        <Parameter name="caller" value="+15550100" />
      </Stream>
    `),
    warn(
      "Check who is calling your server",
      "Anyone who finds the webhook can send requests to it. Validate Twilio's `X-Twilio-Signature` header before you answer.",
    ),
    note(undefined, "The transport is tested against simulated Media Streams messages, not a live call yet."),
  ],
};

const websocket: DocPage = {
  slug: "integrations/websocket",
  title: "WebSocket",
  description: "Stream raw audio between your server and a browser, an app or a device you control.",
  section,
  blocks: [
    p("`webSocketAudio(socket)` turns a WebSocket you accepted into a transport. The session and your keys stay on the server; the client only handles sound."),
    h2("On the server"),
    ts(`
      import { WebSocketServer } from "ws";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { webSocketAudio } from "voiceai-sdk/ws";

      new WebSocketServer({ port: 8080 }).on("connection", async (socket) => {
        await using session = await createSession(deepgram(), { language: "en" });
        session.connect(webSocketAudio(socket));
        await session.converse((text) => \`You said: \${text}\`);
      });
    `),
    p("It accepts the standard `WebSocket` and sockets from the `ws` package. In Bun, forward the messages yourself:"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { webSocketAudio, type WebSocketTransport } from "voiceai-sdk/ws";

      const calls = new Map<unknown, WebSocketTransport>();

      Bun.serve({
        port: 8080,
        fetch: (request, server) => (server.upgrade(request) ? undefined : new Response("Expected a WebSocket", { status: 426 })),
        websocket: {
          async open(socket) {
            const audio = webSocketAudio(socket);
            calls.set(socket, audio);
            await using session = await createSession(deepgram());
            session.connect(audio);
            await session.converse((text) => \`You said: \${text}\`);
          },
          message: (socket, data) => calls.get(socket)?.receive(data),
          close(socket) {
            calls.get(socket)?.disconnect();
            calls.delete(socket);
          },
        },
      });
    `),
    h2("In the page"),
    p("`connectAudioSocket` is the matching client. See [Browser](/docs/integrations/browser)."),
    h2("The protocol"),
    p("To write a client in another language, send and receive these messages:"),
    table(
      ["Direction", "Message", "Meaning"],
      [
        ["Both", "Binary", "16-bit little-endian mono samples at `sampleRate` (default 16000)"],
        ["Server to client", '`{"type":"clear"}`', "Drop audio you have not played yet. The caller interrupted."],
        ["Server to client", '`{"type":"mark","id":"..."}`', "Sent after each piece of audio"],
        ["Client to server", '`{"type":"mark","id":"..."}`', "Echo it once the audio before it has played"],
        ["Client to server", '`{"type":"hangup"}`', "The caller is done"],
      ],
    ),
    p("Echoing marks is optional. Without them the server assumes audio plays in real time, which makes the record of what the caller heard less exact."),
    warn(undefined, "Check who is connecting before you open a session. Every connection can spend your provider's credit."),
  ],
};

const browser: DocPage = {
  slug: "integrations/browser",
  title: "Browser",
  description: "Use the page's microphone and speakers, with the session on your server or in the page itself.",
  section,
  blocks: [
    p("Both functions here ask for the microphone, so call them from a click. Browsers only allow it on `https` pages and on `localhost`."),
    h2("Session on your server"),
    p("This is the usual setup. The page streams sound to [your server](/docs/integrations/websocket), which holds the keys."),
    ts(`
      import { connectAudioSocket } from "voiceai-sdk/browser";

      const button = document.querySelector("button")!;
      button.onclick = async () => {
        const call = await connectAudioSocket("wss://example.com/voice");
        button.textContent = "Hang up";
        button.onclick = () => call.close();
      };
    `),
    p("`call.setMuted(true)` mutes the microphone. `call.closed` resolves when the connection ends."),
    h2("Session in the page"),
    p("With on-device models, nothing has to leave the browser. `browserAudio()` is the transport:"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { browserAudio } from "voiceai-sdk/browser";
      import { device } from "voiceai-sdk/device";

      const session = await createSession({
        vad: device.silero({ load: () => import("onnxruntime-web") }),
        stt: device.moonshine({ load: () => import("@huggingface/transformers") }),
        tts: device.kokoro({ load: () => import("kokoro-js") }),
      });
      session.connect(await browserAudio());
      await session.converse((text) => \`You said \${text}.\`);
    `),
    p("The `load` functions let your bundler find the packages and split them out of the main bundle."),
    h2("See what the device can run"),
    ts(`
      import { device } from "voiceai-sdk/device";

      const { webgpu, threads, memoryGb } = await device.probe();
      const local = webgpu && (memoryGb ?? 0) >= 4;
      console.log(local ? "run the models here" : "use the server", threads);
    `),
    h2("Options"),
    table(
      ["Option", "What it does"],
      [
        ["`constraints`", "Extra microphone settings. Echo cancellation, noise suppression and gain control are on by default."],
        ["`stream`", "Use this `MediaStream` instead of asking for the microphone."],
        ["`context`", "Reuse an `AudioContext`."],
        ["`sampleRate`, `protocols`", "`connectAudioSocket` only: the server's sample rate, and WebSocket subprotocols."],
      ],
    ),
    note(undefined, "The connection to a server is tested in Chrome, with recordings in place of a microphone. Running the models inside a page is not tested. Without WebGPU, expect them to hold up interruptions, because they share the page's main thread."),
  ],
};

export const integrationPages: DocPage[] = [overview, twilio, websocket, browser];
