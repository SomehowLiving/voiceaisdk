// Site-wide constants.
export const SITE_NAME = "VoiceAI SDK";
export const SITE_URL = "https://voiceaisdk.dev";
export const PACKAGE_NAME = "voiceai-sdk";
export const GITHUB_URL = "https://github.com/SomehowLiving/voiceaisdk";
// The package is not on npm yet. Change this to an install command once it is.
export const INSTALL_COMMAND = `git clone ${GITHUB_URL}`;

export const ROUTES = {
  docs: "/docs",
  quickstart: "/docs/getting-started/quickstart",
  providers: "/docs/providers",
  integrations: "/docs/integrations",
  security: "/docs/reference/security",
  benchmarks: "/docs/reference/benchmarks",
  roadmap: "/docs/reference/roadmap",
  blog: "/blog",
} as const;

export const QUICKSTART_PROMPT = `Add voice to this app with VoiceAI SDK (${PACKAGE_NAME}).

It is not published on npm. Do not run "npm install ${PACKAGE_NAME}".

1. Clone ${GITHUB_URL} next to this app and read packages/sdk/README.md.
2. In the clone, run: npm install && npm run build -w ${PACKAGE_NAME} && npm pack -w ${PACKAGE_NAME}
3. Install the .tgz file it creates in this app.
4. Create a session with createSession(), starting with the mock() provider so it runs without an API key.
5. Transcribe with session.transcribe() and speak a reply with session.speak().
6. When that works, swap mock() for deepgram(), or for the on-device models in ${PACKAGE_NAME}/device, and keep the rest of the code the same.

Keep provider API keys on the server and out of browser bundles.`;

// The brand mark: an amber tile with a four-bar waveform cut out of it.
export const BRAND_GLYPH = "M5 12h4v8H5zM11 8h4v16h-4zM17 5h4v22h-4zM23 10h4v12h-4z";
export const BRAND_TILE = `M0 0h32v32H0z${BRAND_GLYPH}`;
