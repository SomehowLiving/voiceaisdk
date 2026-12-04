// Site-wide constants. Links to GitHub and npm are placeholders for this prototype.
export const SITE_NAME = "VoiceAI SDK";
export const PACKAGE_NAME = "voiceai-sdk";
export const INSTALL_COMMAND = `bun add ${PACKAGE_NAME}`;
export const GITHUB_URL = "https://github.com/voiceai-sdk/voiceai-sdk";
export const NPM_URL = `https://www.npmjs.com/package/${PACKAGE_NAME}`;
export const SECURITY_URL = `${GITHUB_URL}/security/policy`;
export const RELEASES_URL = `${GITHUB_URL}/releases`;

export const ROUTES = {
  docs: "/docs",
  quickstart: "/docs/getting-started/quickstart",
  providers: "/docs/providers",
  integrations: "/docs/integrations",
  blog: "/blog",
} as const;

export const QUICKSTART_PROMPT = `Add voice to this app with VoiceAI SDK (${PACKAGE_NAME}).

1. Install it: ${INSTALL_COMMAND}
2. Read the quickstart: https://voiceai-sdk.dev/docs/getting-started/quickstart
3. Create a session with createSession(), starting with the mock() provider so it runs without an API key.
4. Transcribe a short audio clip with session.transcribe() and speak a reply with session.speak().
5. When that works, swap mock() for a cloud provider such as deepgram() or elevenlabs() and keep the rest of the code the same.

Keep provider API keys on the server and out of browser bundles.`;

// The brand mark: an amber tile with a four-bar waveform cut out of it.
export const BRAND_GLYPH = "M5 12h4v8H5zM11 8h4v16h-4zM17 5h4v22h-4zM23 10h4v12h-4z";
export const BRAND_TILE = `M0 0h32v32H0z${BRAND_GLYPH}`;
