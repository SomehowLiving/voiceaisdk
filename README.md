# VoiceAI SDK

A TypeScript SDK for voice agents, and its documentation site. Each stage of a spoken conversation (noticing
speech, speech-to-text, text-to-speech) can run on the user's device, on your server or in the cloud, with
fallbacks between them.

This is a developer preview. The package is not on npm, and `voiceai-sdk` is a working name.

| Path | What it is |
| --- | --- |
| [packages/sdk](packages/sdk) | The SDK. Its [README](packages/sdk/README.md) covers usage, test results and limits |
| [examples/talk](examples/talk) | A page for talking to the SDK in your browser |
| `app`, `components`, `lib` | The site: homepage, docs and blog, built with Next.js |
| [research](research) | The survey of existing voice SDKs behind the design |

## Work on it

```bash
npm install
npm run dev           # the site, on http://localhost:3000
npm run talk          # talk to the SDK, on http://localhost:4010 (needs Node 22+)
npm run talk -- doctor --live   # try every key on the real services
npm run test:sdk      # the SDK's tests
npm run check:docs    # compile every docs sample against the SDK, and check links
npm run lint
npm run build         # the site, as static files in out/
npm run deploy        # build the site and publish it to Cloudflare (needs the cf CLI, signed in)
```

The site is static files on [Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/), set up in
[cloudflare.config.ts](cloudflare.config.ts), so no server code runs on a visit.

GitHub runs the tests, lint, docs check and site build on every pull request and every push to `main`
([checks.yml](.github/workflows/checks.yml)). When they pass on `main`, it publishes the site to Cloudflare. That needs
two repository secrets: `CLOUDFLARE_API_TOKEN`, made from Cloudflare's "Edit Cloudflare Workers" template, and
`CLOUDFLARE_ACCOUNT_ID`.

## License

[MIT](LICENSE)
