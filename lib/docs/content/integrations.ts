import { type DocPage, cards, code, h2, install, note, ol, p, sh, table, tip, ts, ul, warn } from "../blocks";

const index: DocPage = {
  slug: "integrations",
  title: "Integrations",
  description:
    "Use VoiceAI SDK with agent frameworks (AI SDK, Mastra, OpenAI Agents SDK, MCP) and audio transports (Twilio, LiveKit). Each page shows the wiring and where keys stay.",
  blocks: [
    p(
      "VoiceAI SDK is a server-side library with no framework dependency. A session is an object you create, use and close, so it runs in any Node or Bun process: a route handler, a WebSocket server, or an agent worker. An integration is the few lines that connect a session to something you already use.",
    ),
    p(
      "Every integration follows the same rules. Provider keys stay on the server, and the browser or phone only sends and receives audio. A session that should outlive a connection gets a key, so a caller who reconnects finds it again. A session you're done with is closed, with `await using` or `session.close()`. [Sessions and keys](/docs/concepts/sessions-and-keys) explains both.",
    ),
    h2("Agent frameworks"),
    p(
      "Each framework gets `voiceTools(session)` from its own subpath. The tools are identical across frameworks: `speak`, `listen`, `transcribe` and `end_call`, in the format that framework expects. The model decides when to talk, when to wait for the caller, and when to hang up.",
    ),
    cards(2, [
      { title: "AI SDK", text: "Voice tools for generateText and streamText.", href: "/docs/integrations/ai-sdk", mark: "ai-sdk" },
      { title: "Mastra", text: "A tool map for a Mastra agent.", href: "/docs/integrations/mastra", mark: "mastra" },
      {
        title: "OpenAI Agents",
        text: "A tool array for the OpenAI Agents SDK.",
        href: "/docs/integrations/openai-agents",
        mark: "openai-agents",
      },
      { title: "MCP", text: "The voice tools over MCP, from the CLI or your own server.", href: "/docs/integrations/mcp", icon: "plug" },
    ]),
    p(
      "Using another framework? Anything that can call a function can drive a session. [Agent tools](/docs/reference/agent-tools) lists each tool's input and output, so you can wrap them in that framework's tool format.",
    ),
    h2("Transports"),
    p(
      "A transport carries audio between the caller and the session. You attach one with `session.connect`, and the session listens to it and speaks into it.",
    ),
    cards(2, [
      { title: "Twilio", text: "Answer phone calls over Twilio Media Streams.", href: "/docs/integrations/twilio", mark: "twilio" },
      { title: "LiveKit", text: "Join a LiveKit room as a participant.", href: "/docs/integrations/livekit", mark: "livekit" },
    ]),
    p(
      "For anything else that streams audio over a WebSocket, such as your own browser client, use `webSocketAudio(ws)` from `voiceai-sdk/ws`. The [Quickstart](/docs/getting-started/quickstart) uses it to hold a conversation.",
    ),
    h2("Providers"),
    p(
      "The provider is a separate choice from the framework. Every integration works with every provider, so you can pick each one on its own and change either later by changing an import. When a transport needs an audio format the provider can't take, `createSession` fails with `unsupported`; see [Capabilities](/docs/reference/capabilities).",
    ),
    cards(3, [
      { title: "Local", text: "Whisper and Piper on your machine. No account.", href: "/docs/providers/local", mark: "local" },
      { title: "OpenAI Realtime", text: "Speech in, speech out, in one model.", href: "/docs/providers/openai", mark: "openai" },
      {
        title: "Deepgram",
        text: "Streaming transcripts with word timings and speakers.",
        href: "/docs/providers/deepgram",
        mark: "deepgram",
      },
      {
        title: "ElevenLabs",
        text: "Text-to-speech in a large library of voices.",
        href: "/docs/providers/elevenlabs",
        mark: "elevenlabs",
      },
      { title: "Mock", text: "An in-process fake for tests. No network, no key.", href: "/docs/providers/mock", icon: "memory-stick" },
    ]),
  ],
};

const aiSdk: DocPage = {
  slug: "integrations/ai-sdk",
  title: "AI SDK",
  description:
    "Answer each turn with streamText, or give a model speak, listen and end_call tools with voiceTools from voiceai-sdk/ai.",
  blocks: [
    p(
      "The AI SDK writes the words; the session hears the caller and speaks. There are two ways to connect them. `session.converse` runs the turn loop and calls `streamText` once per turn. `voiceTools(session)` from `voiceai-sdk/ai` hands the model tools instead, so it decides when to speak, listen and hang up.",
    ),
    h2("Install"),
    install("voiceai-sdk", "ai"),
    p(
      'The `voiceai-sdk/ai` subpath ships inside `voiceai-sdk`; `ai` is the AI SDK itself. The examples use the model string `"openai/gpt-5"`, which the AI SDK resolves with its own credentials. Set those up as the AI SDK describes.',
    ),
    h2("Quickstart"),
    p(
      "This server accepts audio over a WebSocket. Deepgram transcribes each turn, `streamText` writes the reply, and Deepgram speaks it.",
    ),
    ts(`
      import { streamText } from "ai";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { webSocketAudio } from "voiceai-sdk/ws";

      Bun.serve({
        port: 3000,
        fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 })),
        websocket: {
          async open(ws) {
            await using session = await createSession(deepgram());
            session.connect(webSocketAudio(ws));

            await session.say\`Hi, how can I help?\`;
            await session.converse((text, { signal }) => {
              const result = streamText({
                model: "openai/gpt-5",
                system: "You are a voice assistant. Answer in one or two short sentences.",
                prompt: text,
                abortSignal: signal,
              });
              return result.textStream;
            });
          },
        },
      });
    `),
    p(
      "`converse` calls the handler with each final transcript. The handler returns `textStream`, and the session passes it to `speak` as the text arrives, so speech starts before the model has finished the reply.",
    ),
    ul(
      "`signal` aborts when the caller talks over the reply. Passing it as `abortSignal` stops the model as well as the speech.",
      "`history` in the same context holds the earlier turns. This handler sends only the latest one.",
      "When the socket closes, `converse` resolves and `await using` closes the session.",
    ),
    h2("Let the model drive with voice tools"),
    p(
      "`voiceTools(session)` returns a tool set in the AI SDK's format. Pass it to `generateText` or `streamText`, and the model calls the session itself. Inside the same `open` handler, replace `converse` with:",
    ),
    ts(`
      import { generateText, stepCountIs } from "ai";
      import { voiceTools } from "voiceai-sdk/ai";

      // After session.connect(webSocketAudio(ws))
      await generateText({
        model: "openai/gpt-5",
        system: "You take table bookings by phone. Use speak to talk and listen to hear the caller. Call end_call once the booking is confirmed.",
        prompt: "A caller just connected.",
        tools: voiceTools(session),
        stopWhen: stepCountIs(50),
      });
    `),
    p(
      "`generateText` stops after one step by default, so the model would greet the caller and return. `stopWhen: stepCountIs(50)` lets it keep calling tools until it calls `end_call` or reaches 50 steps.",
    ),
    table(
      ["Tool", "What the model gets"],
      [
        ["`speak`", "Says text to the caller through the connected transport."],
        ["`listen`", "Waits for the caller's next final transcript and returns its text."],
        ["`transcribe`", "Turns a piece of audio into text."],
        ["`end_call`", "Ends the conversation and closes the session."],
      ],
    ),
    p(
      "Use `converse` when every turn gets an answer and your code owns the loop. Use the tools when the model should decide what happens next, such as filling in a form or ending the call. [Agent tools](/docs/reference/agent-tools) lists each tool's input and output.",
    ),
    h2("Where keys stay"),
    p("Everything on this page runs on your server. Two sets of credentials are involved, and neither reaches the browser:"),
    ul(
      "**The voice provider's key** is read by the adapter, here `DEEPGRAM_API_KEY` for `deepgram()`.",
      '**The model\'s credentials** are read by the AI SDK when it resolves `"openai/gpt-5"`. The session never sees them.',
      "**The browser** streams audio over the WebSocket and plays what comes back. It holds no key.",
    ),
    warn(
      undefined,
      "Never import `voiceai-sdk/ai` or a provider adapter from a client component. Call `streamText` and `createSession` on the server, and send only audio to the browser.",
    ),
    h2("Next steps"),
    ul(
      "[Give your agent a voice](/docs/guides/give-your-agent-a-voice): the full walkthrough, from the first turn to hanging up.",
      "[Interruptions and barge-in](/docs/guides/interruptions): what happens when the caller talks over the model.",
      "[Agent tools](/docs/reference/agent-tools): each tool's input and output.",
    ),
  ],
};

const mastra: DocPage = {
  slug: "integrations/mastra",
  title: "Mastra",
  description: "Give a Mastra agent speak, listen, transcribe and end_call tools with voiceTools from voiceai-sdk/mastra.",
  blocks: [
    p(
      "A Mastra agent takes a map of tools. `voiceTools(session)` from `voiceai-sdk/mastra` returns that map for one session, so the agent talks to a caller with the same tool calls it uses for everything else.",
    ),
    h2("Install"),
    install("voiceai-sdk", "@mastra/core"),
    p(
      "The `voiceai-sdk/mastra` subpath ships inside `voiceai-sdk`. `@mastra/core` provides the `Agent` class. The examples use the model string `\"openai/gpt-5\"`, which Mastra resolves with its own credentials.",
    ),
    h2("Quickstart"),
    p(
      "This server opens a session for each WebSocket connection, builds an agent with that session's tools, and lets the agent run the call.",
    ),
    ts(`
      import { Agent } from "@mastra/core/agent";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { voiceTools } from "voiceai-sdk/mastra";
      import { webSocketAudio } from "voiceai-sdk/ws";

      Bun.serve({
        port: 3000,
        fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 })),
        websocket: {
          async open(ws) {
            await using session = await createSession(deepgram());
            session.connect(webSocketAudio(ws));

            const agent = new Agent({
              name: "front-desk",
              instructions:
                "You answer calls for a dental clinic. Use speak to talk and listen to hear the caller. Call end_call when they are done.",
              model: "openai/gpt-5",
              tools: voiceTools(session),
            });

            await agent.generate("A caller just connected. Greet them.", { maxSteps: 50 });
          },
        },
      });
    `),
    p(
      "The agent calls `speak` to talk and `listen` to wait for the caller, one step after another, until it calls `end_call` or runs out of steps. When `generate` returns, the block ends and `await using` closes the session.",
    ),
    note(
      "Steps, not turns",
      "`maxSteps` counts tool calls, not exchanges with the caller. A short call already takes several: speak, listen, speak, listen, end_call. Set it well above the length of the conversations you expect.",
    ),
    h2("One agent per session"),
    p(
      "The tools are bound to the session you pass in. A `speak` call always goes to that session, so an agent built with one caller's tools must never answer another caller. Build the agent inside the connection handler, as above, not at module scope.",
    ),
    ul(
      "**Share the parts that don't change.** Keep the instructions string and the model at module scope and reuse them for every agent.",
      "**Add your own tools next to the voice tools.** The map is a plain object, so spread it: `tools: { ...voiceTools(session), ...bookingTools }`.",
      "**Keep the tool names.** The instructions refer to `speak`, `listen` and `end_call` by name. Renaming them means rewriting the instructions too.",
    ),
    h2("Where keys stay"),
    table(
      ["Credential", "Read by", "Where it lives"],
      [
        ["`DEEPGRAM_API_KEY`", "`deepgram()`", "Your server's environment"],
        ["The model's credentials", "Mastra, for `\"openai/gpt-5\"`", "Your server's environment"],
        ["None", "The browser", "It streams audio over the WebSocket and plays what comes back"],
      ],
    ),
    p(
      "The agent, the session and both sets of credentials run in the same server process. If you serve the agent from Mastra's own server instead, the same rule applies: create the session there, never in code that ships to the browser.",
    ),
    h2("Next steps"),
    ul(
      "[Give your agent a voice](/docs/guides/give-your-agent-a-voice): the full walkthrough, from the first turn to hanging up.",
      "[Build a phone agent](/docs/guides/build-a-phone-agent): put this agent on a phone number.",
      "[Agent tools](/docs/reference/agent-tools): each tool's input and output.",
    ),
  ],
};

const openaiAgents: DocPage = {
  slug: "integrations/openai-agents",
  title: "OpenAI Agents",
  description:
    "Give an agent from the OpenAI Agents SDK speak, listen, transcribe and end_call tools with voiceTools from voiceai-sdk/openai-agents.",
  blocks: [
    p(
      "The OpenAI Agents SDK takes an array of tools on each `Agent`. `voiceTools(session)` from `voiceai-sdk/openai-agents` returns that array for one session. `run()` then loops through model calls and tool calls until the agent is done.",
    ),
    h2("Install"),
    install("voiceai-sdk", "@openai/agents", "zod"),
    p(
      "The `voiceai-sdk/openai-agents` subpath ships inside `voiceai-sdk`. `@openai/agents` provides `Agent` and `run`, and `zod` defines the parameters of any tools you add yourself.",
    ),
    h2("Quickstart"),
    p(
      "This server uses a pipeline, Deepgram to hear and ElevenLabs to speak, and lets the agent run the call.",
    ),
    ts(`
      import { Agent, run } from "@openai/agents";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";
      import { voiceTools } from "voiceai-sdk/openai-agents";
      import { webSocketAudio } from "voiceai-sdk/ws";

      Bun.serve({
        port: 3000,
        fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 })),
        websocket: {
          async open(ws) {
            await using session = await createSession({ stt: deepgram(), tts: elevenlabs() });
            session.connect(webSocketAudio(ws));

            const agent = new Agent({
              name: "Support",
              instructions:
                "You answer support calls. Use speak to talk and listen to hear the caller. Call end_call when they are done.",
              tools: voiceTools(session),
            });

            await run(agent, "A caller just connected. Greet them.", { maxTurns: 50 });
          },
        },
      });
    `),
    p(
      "`maxTurns` caps how many times one run calls the model. Every exchange with the caller takes at least one, so raise it above the default for a conversation.",
    ),
    h2("How a run goes"),
    ol(
      "The agent calls `speak` with a greeting. The session says it into the transport.",
      "The agent calls `listen`. The tool returns the caller's next final transcript.",
      "The agent answers with `speak` and calls `listen` again, as many times as the conversation needs.",
      "When the caller is done, the agent calls `end_call`. The session closes, the agent gives its final output, and `run()` resolves.",
    ),
    p(
      "If the caller disconnects first, the session closes, and a voice tool called after that fails with code `closed`. `await using` still closes the session when the handler ends, so nothing is left open either way.",
    ),
    h2("Add your own tools"),
    p("`voiceTools(session)` returns a plain array. Put your own tools next to it:"),
    ts(`
      import { Agent, tool } from "@openai/agents";
      import { z } from "zod";
      import { voiceTools } from "voiceai-sdk/openai-agents";

      const orderStatus = tool({
        name: "order_status",
        description: "Look up the status of an order by its number.",
        parameters: z.object({ orderId: z.string() }),
        execute: async ({ orderId }) => \`Order \${orderId} shipped yesterday.\`,
      });

      // Inside the open handler, after session.connect(...)
      const agent = new Agent({
        name: "Support",
        instructions: "You answer support calls. Use order_status when the caller asks about an order.",
        tools: [...voiceTools(session), orderStatus],
      });
    `),
    p(
      "The agent is built per session because its voice tools belong to one caller. Build it inside the connection handler, not at module scope.",
    ),
    h2("Where keys stay"),
    table(
      ["Variable", "Read by"],
      [
        ["`OPENAI_API_KEY`", "`@openai/agents`, for the model. Also `openai()` if you use OpenAI Realtime for voice."],
        ["`DEEPGRAM_API_KEY`", "`deepgram()`, for speech-to-text"],
        ["`ELEVENLABS_API_KEY`", "`elevenlabs()`, for text-to-speech"],
      ],
    ),
    p(
      "All three are read on the server. The browser only streams audio over the WebSocket. If you switch the session to `openai()`, one `OPENAI_API_KEY` covers both the agent and the voice.",
    ),
    h2("Next steps"),
    ul(
      "[Give your agent a voice](/docs/guides/give-your-agent-a-voice): the full walkthrough, from the first turn to hanging up.",
      "[Interruptions and barge-in](/docs/guides/interruptions): what happens when the caller talks over the agent.",
      "[Agent tools](/docs/reference/agent-tools): each tool's input and output.",
    ),
  ],
};

const mcp: DocPage = {
  slug: "integrations/mcp",
  title: "MCP",
  description:
    "Serve speak, listen, transcribe and end_call to any MCP client, from the voiceai-sdk mcp command or from your own server with voiceTools.",
  blocks: [
    p(
      "MCP lets a client, such as a desktop assistant or a coding agent, call tools that run in another process. VoiceAI SDK serves its voice tools over MCP in two ways: the `voiceai-sdk mcp` command, which needs no code, and `voiceTools(session)` from `voiceai-sdk/mcp`, which you register on your own MCP server.",
    ),
    h2("Install"),
    install("voiceai-sdk", "@modelcontextprotocol/sdk"),
    p(
      "You need `@modelcontextprotocol/sdk` only to write your own server. The `mcp` command runs with `voiceai-sdk` alone.",
    ),
    h2("Quickstart"),
    p("Run the server from a terminal first, to check that it starts and finds your key:"),
    sh(`
      npx voiceai-sdk mcp --provider deepgram
    `),
    p(
      "It opens one session with the provider you name and serves the four tools over stdio. It reads the provider's key from the environment, like every adapter. The session closes when the process stops.",
    ),
    p("To use it, add it to your MCP client. Most clients read an `mcpServers` object from a JSON config file:"),
    code(
      "json",
      `
      {
        "mcpServers": {
          "voice": {
            "command": "npx",
            "args": ["-y", "voiceai-sdk", "mcp", "--provider", "deepgram"],
            "env": { "DEEPGRAM_API_KEY": "dg_..." }
          }
        }
      }
    `,
    ),
    table(
      ["Field", "What it does"],
      [
        ["`command`", "The program the client starts. `npx` runs `voiceai-sdk` from your project, or downloads it."],
        ["`args`", "`mcp` starts the MCP server. `--provider` takes the same provider names as the other [CLI](/docs/reference/cli) commands."],
        ["`env`", "Variables for that process only. Put the provider's key here."],
      ],
    ),
    p("The client starts the process when it needs the tools and stops it when it exits."),
    h2("Run it in your own server"),
    p(
      "Write your own server when you want a pipeline, per-user settings, or your own tools next to the voice tools. `voiceTools(session)` returns MCP tool definitions, each with the `name`, `config` and `handler` that `registerTool` takes.",
    ),
    ts(`
      import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
      import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";
      import { elevenlabs } from "voiceai-sdk/elevenlabs";
      import { voiceTools } from "voiceai-sdk/mcp";

      const session = await createSession({ stt: deepgram(), tts: elevenlabs() });

      const server = new McpServer({ name: "voice", version: "1.0.0" });
      for (const tool of voiceTools(session)) {
        server.registerTool(tool.name, tool.config, tool.handler);
      }
      await server.connect(new StdioServerTransport());

      // The client stops the server by closing stdin or sending SIGTERM.
      const shutdown = async () => {
        await session.close();
        process.exit(0);
      };
      process.stdin.on("close", shutdown);
      process.on("SIGTERM", shutdown);
    `),
    p(
      "This example doesn't use `await using`. A stdio server lives as long as its process, and `await using` at the top level would close the session as soon as the module finished loading. Close it when the client stops the server instead.",
    ),
    tip(
      "Log to stderr",
      "Over stdio, stdout carries the MCP messages. A `console.log` in your server corrupts them. Use `console.error` for logs.",
    ),
    h2("Where keys stay"),
    ul(
      "**With the command**, the provider's key sits in the client's config file, under `env`. That file is on your machine. Keep it out of version control.",
      "**With your own server**, the key is read from the server's environment, like any adapter.",
      "**The model never sees a key.** Tool calls and their results carry no credentials. The client only sees the four tools.",
      "**One process, one session.** Every tool call goes to the same session, so give each user their own server process rather than sharing one.",
    ),
    h2("Next steps"),
    ul(
      "[Agent tools](/docs/reference/agent-tools): each tool's input and output.",
      "[CLI](/docs/reference/cli): the other commands, such as `doctor` and `voices`.",
      "[Security](/docs/reference/security): what the SDK stores and what it sends.",
    ),
  ],
};

const twilio: DocPage = {
  slug: "integrations/twilio",
  title: "Twilio",
  description: "Answer phone calls with a voice session over Twilio Media Streams, using twilioMediaStream from voiceai-sdk/twilio.",
  blocks: [
    p(
      "Twilio connects a phone call to your server over a WebSocket and streams the call's audio as Media Streams messages. `twilioMediaStream(ws)` from `voiceai-sdk/twilio` turns that socket into a transport, so the session hears the caller and speaks back on the same call.",
    ),
    h2("Install"),
    install("voiceai-sdk", "twilio"),
    p(
      "`twilio` is Twilio's helper library. The example uses it to write TwiML. You also need a Twilio phone number and a public address for your server, such as a tunnel while you develop.",
    ),
    h2("Quickstart"),
    p(
      "The server has two routes. `/voice` is your number's voice webhook: Twilio requests it when a call comes in. `/media/<CallSid>` is the media stream that the TwiML opens.",
    ),
    ts(`
      import twilio from "twilio";
      import { createSession } from "voiceai-sdk";
      import { openai } from "voiceai-sdk/openai";
      import { twilioMediaStream } from "voiceai-sdk/twilio";

      Bun.serve({
        port: 3000,
        async fetch(req, server) {
          const url = new URL(req.url);

          // The voice webhook: answer with TwiML that opens a media stream.
          if (url.pathname === "/voice") {
            const callSid = (await req.formData()).get("CallSid");
            const twiml = new twilio.twiml.VoiceResponse();
            twiml.connect().stream({ url: \`wss://\${url.host}/media/\${callSid}\` });
            return new Response(twiml.toString(), { headers: { "content-type": "text/xml" } });
          }

          // The media stream for one call.
          if (url.pathname.startsWith("/media/")) {
            const callSid = url.pathname.slice("/media/".length);
            return server.upgrade(req, { data: { callSid } }) ? undefined : new Response("upgrade required", { status: 426 });
          }

          return new Response("not found", { status: 404 });
        },
        websocket: {
          async open(ws) {
            await using session = await createSession(openai(), {
              key: \`call:\${ws.data.callSid}\`,
              sampleRate: 8000,
              encoding: "mulaw",
            });
            session.connect(twilioMediaStream(ws));

            await session.say\`Thanks for calling. How can I help?\`;
            await session.converse(async (text) => \`You said: \${text}\`);
          },
        },
      });
    `),
    p("For a call, the webhook returns this TwiML:"),
    code(
      "text",
      `
      <?xml version="1.0" encoding="UTF-8"?>
      <Response>
        <Connect>
          <Stream url="wss://voice.example.com/media/CA0123456789abcdef0123456789abcdef" />
        </Connect>
      </Response>
    `,
    ),
    p(
      "In the Twilio console, set your number's voice webhook to an HTTP POST to `https://<your host>/voice`. The stream URL can't carry a query string, so the `CallSid` goes in the path.",
    ),
    warn(
      undefined,
      "Use `<Connect><Stream>`, not `<Start><Stream>`. `<Start>` only sends the caller's audio to you, so the session could hear but never answer.",
    ),
    h2("Audio format"),
    p("Twilio Media Streams carry phone-quality audio in both directions. The session asks for the same format:"),
    table(
      ["Twilio stream", "Session"],
      [
        ["8 kHz sample rate", "`sampleRate: 8000`"],
        ["mu-law encoding", '`encoding: "mulaw"`'],
        ["Audio as base64 inside JSON `media` messages", "Decoded and encoded by `twilioMediaStream`"],
      ],
    ),
    p(
      "Whether a provider takes 8 kHz mu-law depends on the provider; see [Capabilities](/docs/reference/capabilities). If it can't, `createSession` throws `VoiceError` with code `unsupported` instead of quietly using another format.",
    ),
    h2("One session per call"),
    p(
      "The key is built from the `CallSid`, which Twilio assigns to each call and sends with every webhook. While the call is live, any code that calls `createSession` with that key gets the same session instead of a new one, and `listSessions` shows which call each session belongs to. To keep a conversation across separate calls from the same number, see [One session per caller](/docs/guides/per-caller-sessions).",
    ),
    p("A call can end from either side:"),
    ul(
      "**The caller hangs up.** Twilio closes the socket, `converse` resolves, and `await using` closes the session.",
      "**Your code hangs up.** Close the socket. With nothing after `<Connect>` in the TwiML, Twilio ends the call when the stream closes, and the session closes as above.",
      "**An agent hangs up.** If a model drives the call with [agent tools](/docs/reference/agent-tools), it calls `end_call`.",
    ),
    p("For example, to end any call that runs past ten minutes, inside the `open` handler:"),
    ts(`
      const limit = setTimeout(async () => {
        session.interrupt();
        await session.say\`Sorry, we have to end the call here. Goodbye.\`;
        ws.close();
      }, 10 * 60_000);

      await session.converse(async (text) => \`You said: \${text}\`);
      clearTimeout(limit);
    `),
    h2("Where keys stay"),
    ul(
      "**The provider's key**, here `OPENAI_API_KEY`, is read by your server. Twilio never sees it: Twilio sends audio to you, and your server talks to the provider.",
      "**Both routes open sessions on your provider account.** Check the `X-Twilio-Signature` header on `/voice` with `twilio.validateRequest`, and accept a media stream only for a `CallSid` your webhook answered.",
      "**Nothing runs in a browser.** The phone talks to Twilio, and Twilio talks to your server.",
    ),
    h2("Next steps"),
    ul(
      "[Build a phone agent](/docs/guides/build-a-phone-agent): put a model behind this call.",
      "[Interruptions and barge-in](/docs/guides/interruptions): what happens when the caller talks over the session.",
      "[Latency and audio formats](/docs/guides/latency-and-audio): sample rates and encodings for each transport.",
    ),
  ],
};

const livekit: DocPage = {
  slug: "integrations/livekit",
  title: "LiveKit",
  description: "Join a LiveKit room as a participant and hold a conversation in it, using livekitRoom from voiceai-sdk/livekit.",
  blocks: [
    p(
      "LiveKit runs WebRTC rooms that browsers and phones join. Your server joins the same room as another participant with `@livekit/rtc-node`, and `livekitRoom(room, { identity })` from `voiceai-sdk/livekit` makes that room the session's transport. The session hears one participant and speaks into the room.",
    ),
    h2("Install"),
    install("voiceai-sdk", "@livekit/rtc-node", "livekit-server-sdk"),
    p(
      "`@livekit/rtc-node` joins rooms from Node. `livekit-server-sdk` mints the access token your server joins with. You also need a LiveKit server URL, API key and API secret, from LiveKit Cloud or your own LiveKit server.",
    ),
    h2("Quickstart"),
    p("This script joins the room `support-42` as `voice-agent` and talks with the participant `caller-7`."),
    ts(`
      import { Room, RoomEvent } from "@livekit/rtc-node";
      import { AccessToken } from "livekit-server-sdk";
      import { createSession } from "voiceai-sdk";
      import { livekitRoom } from "voiceai-sdk/livekit";
      import { openai } from "voiceai-sdk/openai";

      const roomName = "support-42";
      const caller = "caller-7";

      // Mint a token for the agent. The API secret stays on this server.
      const token = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, { identity: "voice-agent" });
      token.addGrant({ room: roomName, roomJoin: true, canPublish: true, canSubscribe: true });

      const room = new Room();
      await room.connect("wss://your-project.livekit.cloud", await token.toJwt());

      await using session = await createSession(openai(), { sampleRate: 48000, encoding: "opus" });
      session.connect(livekitRoom(room, { identity: caller }));

      // Close the session when the caller leaves.
      room.on(RoomEvent.ParticipantDisconnected, (participant) => {
        if (participant.identity === caller) session.close();
      });

      await session.say\`Hi, I'm here. How can I help?\`;
      await session.converse(async (text) => \`You said: \${text}\`);

      await room.disconnect();
    `),
    p(
      "When the caller leaves, the session closes and `converse` resolves. The script then leaves the room, and `await using` releases the provider connection if it is still open.",
    ),
    h2("Choose who the session hears"),
    p(
      "A room can hold many participants. `identity` names the one the session listens to; audio from everyone else is ignored. The session speaks into the room as its own participant, under the identity in its token, so every participant subscribed to it hears the reply.",
    ),
    ul(
      "**Identities come from tokens.** Your server sets them when it mints each participant's token. Give the caller a known identity, such as your user id, and pass the same string to `livekitRoom`.",
      "**The agent needs to publish and subscribe.** Without `canPublish` the session can't speak, and without `canSubscribe` it can't hear.",
      "**Close what you're done with.** One session per conversation. When the caller leaves, close it, then disconnect from the room.",
    ),
    h2("Audio format"),
    p(
      'LiveKit carries voice as Opus at 48 kHz, so the session asks for `sampleRate: 48000` and `encoding: "opus"`. Whether a provider takes Opus depends on the provider; see [Capabilities](/docs/reference/capabilities). If it can\'t, `createSession` throws `VoiceError` with code `unsupported` instead of quietly using another format.',
    ),
    h2("Where keys stay"),
    table(
      ["Part", "Runs on", "Holds"],
      [
        ["Browser or phone app", "The user's device", "A token for its own identity, minted by your server"],
        ["LiveKit", "LiveKit Cloud or your own LiveKit server", "No provider key. It routes audio between participants."],
        ["Your agent", "Your server", "The LiveKit API secret, the provider's key, and the session"],
        ["The provider", "The provider's API", "Audio from your agent only"],
      ],
    ),
    p(
      "Here the provider's key is `OPENAI_API_KEY`, read by `openai()` on your server. Participants in the room never see it, and LiveKit never sees it either.",
    ),
    h2("Next steps"),
    ul(
      "[Give your agent a voice](/docs/guides/give-your-agent-a-voice): put a model behind the conversation.",
      "[Interruptions and barge-in](/docs/guides/interruptions): what happens when the caller talks over the session.",
      "[Latency and audio formats](/docs/guides/latency-and-audio): sample rates and encodings for each transport.",
    ),
  ],
};

export const integrationPages: DocPage[] = [index, aiSdk, mastra, openaiAgents, mcp, twilio, livekit];
