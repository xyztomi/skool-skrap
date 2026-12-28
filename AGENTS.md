# Repository guidelines

## Current TUI

Read [ADR-0008](docs/adr/0008-patchright-chromium.md) for Patchright Chromium. Follow the menu from `src/cli/tui.ts` through `src/terminal/menu.ts`. Input masking and URL validation live in `src/terminal/promptTarget.ts` and `src/domain/target.ts`. Profile authorization and page checks live in `src/browser/connection.ts` and `src/browser/session.ts`.

Trace Chromium discovery through `src/browser/discovery.ts` and the self-contained serialized inspector in `src/browser/inspect.ts`. For selection and SQLite, see `src/terminal/selection.ts`, `src/domain/draft.ts`, `src/library/library.ts` and `tests/tui.test.ts`.

For downloads, trace `src/terminal/selection.ts` → `src/terminal/download.ts` → `src/browser/connection.ts` → `src/browser/lessonMedia.ts` → `src/media/media.ts` and [ADR-0004](docs/adr/0004-video-download-engine.md). For transfer failures or legacy script comparisons, see [download troubleshooting](docs/agents/browser-verification.md#download-troubleshooting) and `tests/lessonMedia.test.ts`.

For terminal layout and progress, see `src/terminal/terminal.ts` and the screen checks in `tests/pty/terminalPty.py`. For saved files and checksums see `src/media/recovery.ts`. For HTTP retries see `src/domain/network.ts` and `src/terminal/download.ts`.

For cancellation, trace `src/terminal/menu.ts` or `src/terminal/download.ts` → `src/browser/connection.ts` → `src/browser/session.ts`. Follow the [cancellation checklist](docs/agents/browser-verification.md#cancellation-checklist). For interruption, restart, batch and destination tests see `tests/journey.test.ts`, `tests/pty/testInterruptPty.py`, `tests/pty/testResumePty.py`, `tests/pty/testBatchPty.py` and `tests/pty/testContainmentPty.py`.

For profile switches and stale replies, trace `library.activation()` in `src/library/library.ts` through `src/cli/tui.ts`. See the [two-terminal matrix](docs/agents/browser-verification.md#two-terminal-profile-switches), `tests/pty/testSwitchPty.py` and `tests/pty/testProfilesPty.py`. For live interruption and resume, use [verify:live](README.md#verify-two-permitted-lessons).

For site-facing changes, follow [browser verification](docs/agents/browser-verification.md). Always inspect the live page and its rendered HTML headlessly before editing and verify the same workflow again after the change. Trace the existing workflow before replacing it.

## Development and delivery

For work that needs extensive context, delegate focused tasks to subagents with fresh context. Assign disjoint files and use [isolated tests](README.md#parallel-tests) for concurrent builds.

Use Node.js 24+ for development. Follow the surrounding module style, CommonJS for plain JS, two spaces, single quotes, camelCase names, uppercase snake case for configuration constants and no trailing semicolons.

Run `npm run lint:changed` before review. See [setup](README.md#changed-file-checks). Enable `set -o pipefail` before filtering tests in Bash or Zsh. For long runs capture a log and check the exit status before excerpts.

Follow [GitHub Flow](docs/agents/issue-tracker.md) for tickets, review, PRs and merges. Wait for required live results or explicit deferral before opening a PR. Use imperative commit subjects. Keep cookies, private links, stream output and downloads out of commits and reports.

Use [triage labels](docs/agents/triage-labels.md) for issue states and [domain docs](docs/agents/domain.md) for terminology and decisions.
