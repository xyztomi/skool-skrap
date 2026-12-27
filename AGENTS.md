# Repository guidelines

## Current TUI

Read [ADR-0008](docs/adr/0008-patchright-chromium.md) for Patchright Chromium. Follow the menu from `v2/tui.ts` through `v2/menu.ts`. Input masking and URL validation live in `v2/promptTarget.ts` and `v2/target.ts`. Profile authorization and page checks live in `v2/connection.ts` and `v2/session.ts`.

For selection and SQLite, see `v2/draft.ts`, `v2/library.ts` and `v2/share.test.ts`. For downloads, see `v2/media.ts`, `v2/media.test.ts` and [ADR-0004](docs/adr/0004-video-download-engine.md).

For layout regressions, diagnostics and terminal tests, follow [browser verification](docs/agents/browser-verification.md). Trace the existing workflow before replacing it.

## Historical tools

- **Firefox companion** — `firefox/popup.js`, `v2/share.ts` and [ADR-0006](docs/adr/0006-local-pairing.md). Keep the serialized inspector self-contained.
- **Puppeteer scraper** — `main.js` starts `src/index.js`. Keep browser configuration in `src/puppeteer.js` and paths in `src/config.js`. Trace expansion, navigation, playback and responses in `src/menu.js`, `src/scrapeCourse.js`, `src/playback.js` and `src/streams.js`. See [manual checks](docs/agents/browser-verification.md#legacy-puppeteer).

## Development and delivery

Use Node.js 24+ for v2. Follow the surrounding module style, CommonJS for plain JS, two spaces, single quotes, camelCase names, uppercase snake case for configuration constants and no trailing semicolons.

Run `npm run lint:changed` before review. See [setup](README.md#changed-file-checks). Enable `set -o pipefail` before filtering tests in Bash or Zsh. For long runs capture a log and check the exit status before excerpts.

Follow [GitHub Flow](docs/agents/issue-tracker.md) for tickets, review, PRs and merges. Wait for required live results or explicit deferral before opening a PR. Use imperative commit subjects. Keep cookies, private links, stream output and downloads out of commits and reports.

Use [triage labels](docs/agents/triage-labels.md) for issue states and [domain docs](docs/agents/domain.md) for terminology and decisions.
