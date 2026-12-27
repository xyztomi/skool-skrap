# Repository Guidelines

## Project Structure

For v2, read [ADR-0007](docs/adr/0007-terminal-url-workflow.md) and [ADR-0005](docs/adr/0005-firefox-companion.md). The Firefox companion in `firefox/` handles classroom detection. The Playwright session CLI in `v2/` is experimental.

When replacing a workflow, trace the original behavior first. For automatic media discovery, follow lesson navigation in `src/scrapeCourse.js`, playback in `src/playback.js` and response collection in `src/streams.js`.

For classroom detection and sharing, see `firefox/popup.js`, `v2/companion.test.ts` and [ADR-0006](docs/adr/0006-local-pairing.md). Firefox serializes the injected inspection function, so keep it self-contained.

For the v2 menu, start at `v2/tui.ts` and `v2/menu.ts`. For hidden URL input and validation, see `v2/promptTarget.ts` and `v2/target.ts`. Drive the compiled command through `v2/tui.test.ts` and `v2/testTuiPty.py`. Reuse `v2/terminalPty.py` for interactive checks.

For download selection, the sharing prototype and SQLite persistence, see `v2/draft.ts`, `v2/share.ts`, `v2/library.ts` and `v2/share.test.ts`.

For standalone video downloads and playback verification, see `v2/media.ts`, `v2/media.test.ts` and [ADR-0004](docs/adr/0004-video-download-engine.md).

`main.js` starts the CLI. `src/index.js` coordinates browser setup, authentication, lesson discovery, stream collection, and JSON output. Keep browser configuration in `src/puppeteer.js` and URL and path settings in `src/config.js`.

When Skool changes its layout, check `src/menu.js` for section expansion and `src/scrapeCourse.js` for lesson selectors. Shared helpers live in `src/utils/`. The root contains `skool.png` and the separate Bash downloader.

## Development Commands

Run commands from the repository root with Node.js 18 or newer. The original scraper runs directly. Use Node.js 24+ for the TypeScript proof of concept in `v2/`.

- `npm ci` installs dependencies from `package-lock.json`.
- `npm start` and `npm run scrape` both run `node main.js` in headless mode and replace `stream-links.json` on success.
- `bash download-streams.sh` reads that JSON and saves media under `downloads/<course-name>/`. Install `jq` and `yt-dlp` first.

## Coding Style

Use CommonJS (`require` and `module.exports`), two-space indentation, single quotes, and no trailing semicolons. Follow existing camelCase names such as `scrapeCourse.js` and `collectStreamUrls`. Use uppercase snake case for configuration constants such as `TARGET_URL`. Run `npm run lint:changed` before review. See [changed-file checks](README.md#changed-file-checks) for setup.

## Testing Guidelines

Run `npm run test:media` for focused media checks. When filtering test output in Bash or Zsh, enable `set -o pipefail` first so a failed test fails the pipeline. For long output, capture the log and check the test exit status before displaying excerpts.

Run `npx playwright install chromium firefox` once. Run `npm test` locally with loopback and isolated Chromium and Firefox access. See `package.json` for the current checks. The original scraper still requires manual checks.

Check edited scripts with `node --check src/streams.js` or `bash -n download-streams.sh`, substituting the relevant filename. For a manual scrape, verify `TARGET_URL`, supply a valid root-level `cookie.json`, and run `npm start` against an authorized course. Compare lesson counts and titles with the course menu. Confirm a known video lesson has a nonempty `streams` array.

## Commits and Pull Requests

Follow the history’s imperative commit subjects, such as “Set Puppeteer to run in headless mode for automated scraping.” In pull requests, describe the change, link relevant issues, and summarize manual checks and results. Keep `cookie.json`, `stream-links.json`, and `downloads/` out of commits. Redact session data and private URLs from logs and screenshots.

## Agent skills

### Issue tracker

Before starting a ticket, reviewing a change, opening a PR or merging, follow [GitHub Flow](docs/agents/issue-tracker.md). If manual verification needs the user, notify them and wait before opening the PR.

### Triage labels

Use the five default triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

The scraper and downloader share one glossary and one set of architecture decisions. See `docs/agents/domain.md`.
