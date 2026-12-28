# Repository guidelines

- Start with the [project layout](README.md#project-layout). For the TUI, follow `src/cli/tui.ts` into `src/terminal/menu.ts`. See the [workflow map](docs/agents/browser-verification.md#workflow-map) for cancellation, recovery, profile switches and their tests.
- For site-facing changes, follow [browser verification](docs/agents/browser-verification.md) and [ADR-0008](docs/adr/0008-patchright-chromium.md). Inspect the live page and rendered HTML headlessly before editing and repeat the same workflow afterward. Trace the existing workflow before replacing it.
- Keep cookies, private links, stream output and downloads out of commits and reports.
- For extensive work, delegate disjoint files to fresh subagents and use [isolated tests](README.md#parallel-tests) for concurrent builds.
- Run [focused checks](README.md#local-delivery-checks) and `npm run lint:changed` before review. Set `set -o pipefail` before filtering tests in Bash or Zsh. Capture long runs in a log and check the exit status before reading excerpts.
- Follow [GitHub Flow](docs/agents/issue-tracker.md#github-flow) for commits, reviews and delivery. Wait for required live results or explicit deferral before opening a PR. See [triage labels](docs/agents/triage-labels.md) and [domain terminology](docs/agents/domain.md).
