// Static files only: there is no Worker script, so a visit never runs code and uses no CPU time.
// `npm run deploy` builds every page into out/ and uploads it.
const config = {
  worker: {
    name: "voiceaisdk",
    compatibilityDate: "2026-12-01",
    // Routes, not custom domains: they sit in front of the domain's existing DNS records, which must be proxied.
    triggers: [
      { type: "fetch" as const, pattern: "voiceaisdk.dev/*", zone: "voiceaisdk.dev" },
      { type: "fetch" as const, pattern: "www.voiceaisdk.dev/*", zone: "voiceaisdk.dev" },
    ],
    // Served only on the domain above, not on a workers.dev address.
    workersDev: false,
    previewUrls: false,
    assets: {
      // Unknown addresses get the built 404.html, with a 404 status.
      notFoundHandling: "404-page" as const,
      // /docs serves docs.html, and /docs/ redirects to /docs.
      htmlHandling: "drop-trailing-slash" as const,
    },
  },
};

export default config;
