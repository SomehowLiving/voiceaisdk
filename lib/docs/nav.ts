import type { IconName } from "./blocks";

export type NavLink = { kind: "link"; title: string; href: string; icon?: IconName; mark?: string };
export type NavGroup = {
  kind: "group";
  title: string;
  icon?: IconName;
  // A group whose label is itself a page.
  href?: string;
  defaultOpen?: boolean;
  items: NavItem[];
};
export type NavItem = NavLink | NavGroup;

const link = (title: string, href: string, icon?: IconName, mark?: string): NavLink => ({
  kind: "link",
  title,
  href,
  icon,
  mark,
});

export const NAV: NavItem[] = [
  link("Overview", "/docs", "home"),
  link("Install", "/docs/getting-started/installation", "package"),
  link("Quickstart", "/docs/getting-started/quickstart", "rocket"),
  link("Choose a provider", "/docs/getting-started/choose-a-provider", "route"),
  {
    kind: "group",
    title: "Providers",
    icon: "server",
    defaultOpen: true,
    items: [
      link("Compare providers", "/docs/providers", "table"),
      link("Local (Whisper)", "/docs/providers/local", undefined, "local"),
      link("OpenAI Realtime", "/docs/providers/openai", undefined, "openai"),
      link("Deepgram", "/docs/providers/deepgram", undefined, "deepgram"),
      link("ElevenLabs", "/docs/providers/elevenlabs", undefined, "elevenlabs"),
      link("Cartesia", "/docs/providers/cartesia", undefined, "cartesia"),
      link("AssemblyAI", "/docs/providers/assemblyai", undefined, "assemblyai"),
      link("Google Cloud", "/docs/providers/google", undefined, "google"),
      link("Azure Speech", "/docs/providers/azure", undefined, "azure"),
      link("AWS", "/docs/providers/aws", undefined, "aws"),
      link("Gladia", "/docs/providers/gladia", undefined, "gladia"),
      link("Speechmatics", "/docs/providers/speechmatics", undefined, "speechmatics"),
      link("Rime", "/docs/providers/rime", undefined, "rime"),
      link("Mock", "/docs/providers/mock", "memory-stick"),
      link("Community providers", "/docs/providers/community", "users"),
      link("Write a provider", "/docs/providers/custom", "plug"),
    ],
  },
  {
    kind: "group",
    title: "Integrations",
    icon: "blocks",
    href: "/docs/integrations",
    items: [
      link("All integrations", "/docs/integrations", "layout-grid"),
      {
        kind: "group",
        title: "Agent frameworks",
        icon: "bot",
        defaultOpen: true,
        items: [
          link("AI SDK", "/docs/integrations/ai-sdk", undefined, "ai-sdk"),
          link("Mastra", "/docs/integrations/mastra", undefined, "mastra"),
          link("OpenAI Agents", "/docs/integrations/openai-agents", undefined, "openai-agents"),
          link("MCP", "/docs/integrations/mcp", "plug"),
        ],
      },
      {
        kind: "group",
        title: "Transports",
        icon: "radio",
        defaultOpen: true,
        items: [
          link("Twilio", "/docs/integrations/twilio", undefined, "twilio"),
          link("LiveKit", "/docs/integrations/livekit", undefined, "livekit"),
        ],
      },
    ],
  },
  {
    kind: "group",
    title: "Guides",
    icon: "book-open",
    items: [
      link("Give your agent a voice", "/docs/guides/give-your-agent-a-voice"),
      link("Build a phone agent", "/docs/guides/build-a-phone-agent"),
      link("One session per caller", "/docs/guides/per-caller-sessions"),
      link("Interruptions and barge-in", "/docs/guides/interruptions"),
      link("Test with mock()", "/docs/guides/testing-with-mock"),
      link("Latency and audio formats", "/docs/guides/latency-and-audio"),
      link("Clean up sessions", "/docs/guides/cleanup"),
    ],
  },
  {
    kind: "group",
    title: "Concepts",
    icon: "shapes",
    items: [
      link("How it works", "/docs/concepts/how-it-works"),
      link("Sessions and keys", "/docs/concepts/sessions-and-keys"),
      link("Speech-to-text", "/docs/concepts/speech-to-text"),
      link("Text-to-speech", "/docs/concepts/text-to-speech"),
      link("Audio streaming", "/docs/concepts/audio-streaming"),
      link("Lifecycle and cleanup", "/docs/concepts/lifecycle-and-cleanup"),
    ],
  },
  {
    kind: "group",
    title: "Reference",
    icon: "library",
    items: [
      link("Session API", "/docs/reference/session"),
      link("CLI", "/docs/reference/cli"),
      link("Native API", "/docs/reference/native"),
      link("Agent tools", "/docs/reference/agent-tools"),
      link("Errors", "/docs/reference/errors"),
      link("Capabilities", "/docs/reference/capabilities"),
      link("Benchmarks", "/docs/reference/benchmarks"),
      link("Security", "/docs/reference/security"),
      link("FAQ", "/docs/reference/faq"),
    ],
  },
  link("Upgrade from 0.2", "/docs/upgrade-from-0-2", "arrow-up-circle"),
];

// Every page in sidebar order, for previous/next links. Duplicate hrefs keep their first position.
export function flatLinks(items: NavItem[] = NAV): NavLink[] {
  const out: NavLink[] = [];
  const seen = new Set<string>();
  const walk = (list: NavItem[]) => {
    for (const item of list) {
      if (item.kind === "link") {
        if (!seen.has(item.href)) {
          seen.add(item.href);
          out.push(item);
        }
      } else {
        if (item.href && !seen.has(item.href)) {
          seen.add(item.href);
          out.push({ kind: "link", title: item.title, href: item.href, icon: item.icon });
        }
        walk(item.items);
      }
    }
  };
  walk(items);
  return out;
}

// The top-level group a page belongs to, used for search filters.
export function sectionOf(href: string): string {
  if (href.startsWith("/docs/providers")) return "Providers";
  if (href.startsWith("/docs/integrations")) return "Integrations";
  if (href.startsWith("/docs/guides")) return "Guides";
  if (href.startsWith("/docs/concepts")) return "Concepts";
  if (href.startsWith("/docs/reference")) return "Reference";
  return "Docs";
}
