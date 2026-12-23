# Docs rules

The docs describe `packages/sdk` as it is. The code is the spec: if the two disagree, the docs are wrong.

- Run `npm run check:docs` after every change. It compiles each TypeScript sample against the SDK, and
  checks that every internal link leads to a page that exists.
- Don't document something before it works. Gaps go on `/docs/reference/roadmap`.
- Numbers come from `packages/sdk/README.md`, with how they were measured. Say when a sample is small.
- Say so when something is built but has not been used for real.

## Style

- Plain, short sentences in the second person. No marketing words, no exclamation marks.
- Say what happens and why it matters to the reader.
- Samples have their imports and run as they are.
- Link to other pages with root-relative links, like `[Session API](/docs/reference/session)`.
