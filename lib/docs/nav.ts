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
  link("Choose where speech runs", "/docs/getting-started/choose-a-provider", "route"),
  {
    kind: "group",
    title: "Providers",
    icon: "server",
    defaultOpen: true,
    items: [
      link("Compare providers", "/docs/providers", "table"),
      link("Deepgram", "/docs/providers/deepgram", undefined, "deepgram"),
      link("ElevenLabs", "/docs/providers/elevenlabs", undefined, "elevenlabs"),
      link("Cartesia", "/docs/providers/cartesia", undefined, "cartesia"),
      link("AssemblyAI", "/docs/providers/assemblyai", undefined, "assemblyai"),
      link("OpenAI", "/docs/providers/openai", undefined, "openai"),
      link("Groq", "/docs/providers/groq", undefined, "groq"),
      link("Sarvam", "/docs/providers/sarvam", undefined, "sarvam"),
      link("Whisper and Moonshine", "/docs/providers/whisper", undefined, "whisper"),
      link("Kokoro", "/docs/providers/kokoro", undefined, "kokoro"),
      link("Silero", "/docs/providers/silero", undefined, "silero"),
      link("Mock", "/docs/providers/mock", "memory-stick"),
      link("Write a provider", "/docs/providers/custom", "plug"),
    ],
  },
  {
    kind: "group",
    title: "Connect audio",
    icon: "radio",
    defaultOpen: true,
    items: [
      link("Transports", "/docs/integrations", "layout-grid"),
      link("Twilio", "/docs/integrations/twilio", undefined, "twilio"),
      link("WebSocket", "/docs/integrations/websocket", "network"),
      link("Browser", "/docs/integrations/browser", "mic"),
    ],
  },
  {
    kind: "group",
    title: "Guides",
    icon: "book-open",
    items: [
      link("Give your agent a voice", "/docs/guides/give-your-agent-a-voice"),
      link("Build a phone agent", "/docs/guides/build-a-phone-agent"),
      link("Run without the cloud", "/docs/guides/run-offline"),
      link("One session per caller", "/docs/guides/per-caller-sessions"),
      link("Interruptions and barge-in", "/docs/guides/interruptions"),
      link("Listen to one person", "/docs/guides/main-speaker"),
      link("Speak several languages", "/docs/guides/languages"),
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
      link("Placement and fallback", "/docs/concepts/placement-and-fallback"),
      link("Automatic providers", "/docs/concepts/auto"),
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
      link("Agent", "/docs/reference/agent"),
      link("Commands", "/docs/reference/commands"),
      link("Errors", "/docs/reference/errors"),
      link("Capabilities", "/docs/reference/capabilities"),
      link("Benchmarks", "/docs/reference/benchmarks"),
      link("Security", "/docs/reference/security"),
      link("FAQ", "/docs/reference/faq"),
      link("What is not built yet", "/docs/reference/roadmap"),
    ],
  },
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
  if (href.startsWith("/docs/integrations")) return "Connect audio";
  if (href.startsWith("/docs/guides")) return "Guides";
  if (href.startsWith("/docs/concepts")) return "Concepts";
  if (href.startsWith("/docs/reference")) return "Reference";
  return "Docs";
}
