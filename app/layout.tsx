import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { GeistPixelSquare } from "geist/font/pixel";
import "./globals.css";

export const metadata: Metadata = {
  title: "VoiceAI SDK: TypeScript API for OpenAI, Deepgram, ElevenLabs",
  description:
    "Voice for your agents and your users. Transcribe speech, speak replies, and stream audio on OpenAI, Deepgram, ElevenLabs, Cartesia, and more from one TypeScript SDK.",
  applicationName: "VoiceAI SDK",
  keywords: [
    "TypeScript voice SDK",
    "voice agent",
    "speech-to-text",
    "text-to-speech",
    "real-time audio",
    "OpenAI Realtime",
    "Deepgram",
    "ElevenLabs",
    "Cartesia",
  ],
  category: "developer tools",
  icons: { icon: "/icon.svg" },
  openGraph: {
    title: "VoiceAI SDK",
    description: "Voice for your agents and your users. Any provider, one line.",
    siteName: "VoiceAI SDK",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b0b0c",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable} ${GeistPixelSquare.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
