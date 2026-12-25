import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { GeistPixelSquare } from "geist/font/pixel";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Each page points at its own address on SITE_URL, because www serves the same pages.
  alternates: { canonical: "./" },
  title: "VoiceAI SDK: voice agents in TypeScript, local or cloud",
  description:
    "Give your agent a voice. Run speech-to-text and text-to-speech on the device, on your server, or in the cloud, from one TypeScript SDK.",
  applicationName: "VoiceAI SDK",
  keywords: [
    "TypeScript voice SDK",
    "voice agent",
    "speech-to-text",
    "text-to-speech",
    "real-time audio",
    "Deepgram",
    "ElevenLabs",
    "Cartesia",
    "AssemblyAI",
    "Sarvam",
    "Hindi voice agent",
    "Whisper",
    "Moonshine",
    "Kokoro",
  ],
  category: "developer tools",
  icons: { icon: "/icon.svg" },
  openGraph: {
    title: "VoiceAI SDK",
    description: "Give your agent a voice, local or cloud.",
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
