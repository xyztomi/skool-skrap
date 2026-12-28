# Repository guidelines

## Current TUI

Read [ADR-0008](docs/adr/0008-patchright-chromium.md) for Patchright Chromium. Follow the menu from `v2/tui.ts` through `v2/menu.ts`. Input masking and URL validation live in `v2/promptTarget.ts` and `v2/target.ts`. Profile authorization and page checks live in `v2/connection.ts` and `v2/session.ts`.

Trace Chromium discovery through `v2/discovery.ts` and the self-contained serialized inspector in `v2/inspect.ts`. For selection and SQLite, see `v2/selection.ts`, `v2/draft.ts`, `v2/library.ts` and `v2/tui.test.ts`.

For downloads, trace `v2/selection.ts` → `v2/download.ts` → `v2/connection.ts` → `v2/lessonMedia.ts` → `v2/media.ts` and [ADR-0004](docs/adr/0004-video-download-engine.md). For transfer failures or v1 comparisons, see [download troubleshooting](docs/agents/browser-verification.md#download-troubleshooting) and `v2/lessonMedia.test.ts`.

For terminal layout and progress, see `v2/terminal.ts` and the screen checks in `v2/terminalPty.py`. For saved files and checksums see `v2/recovery.ts`. For HTTP retries see `v2/network.ts` and `v2/download.ts`.

For cancellation, trace `v2/menu.ts` or `v2/download.ts` → `v2/connection.ts` → `v2/session.ts`. Follow the [cancellation checklist](docs/agents/browser-verification.md#cancellation-checklist). For interruption, restart, batch and destination tests see `v2/journey.test.ts`, `v2/testInterruptPty.py`, `v2/testResumePty.py`, `v2/testBatchPty.py` and `v2/testContainmentPty.py`.

For profile switches and stale replies, trace `library.activation()` in `v2/library.ts` through `v2/tui.ts`. See the [two-terminal matrix](docs/agents/browser-verification.md#two-terminal-profile-switches), `v2/testSwitchPty.py` and `v2/testProfilesPty.py`. For live interruption and resume, use [verify:live](README.md#verify-two-permitted-lessons).

For site-facing changes, follow [browser verification](docs/agents/browser-verification.md). Always inspect the live page and its rendered HTML headlessly before editing and verify the same workflow again after the change. Trace the existing workflow before replacing it.

## Development and delivery

For work that needs extensive context, delegate focused tasks to subagents with fresh context. Assign disjoint files and use [isolated tests](README.md#parallel-tests) for concurrent builds.

Use Node.js 24+ for v2. Follow the surrounding module style, CommonJS for plain JS, two spaces, single quotes, camelCase names, uppercase snake case for configuration constants and no trailing semicolons.

Run `npm run lint:changed` before review. See [setup](README.md#changed-file-checks). Enable `set -o pipefail` before filtering tests in Bash or Zsh. For long runs capture a log and check the exit status before excerpts.

Follow [GitHub Flow](docs/agents/issue-tracker.md) for tickets, review, PRs and merges. Wait for required live results or explicit deferral before opening a PR. Use imperative commit subjects. Keep cookies, private links, stream output and downloads out of commits and reports.

Use [triage labels](docs/agents/triage-labels.md) for issue states and [domain docs](docs/agents/domain.md) for terminology and decisions.
