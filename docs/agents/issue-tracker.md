# GitHub Issues

Use `gh` from the repository root. Before filing the first issue in a session, run
`gh repo view --json nameWithOwner` and verify the target is `xyztomi/skool-skrap`.

- Publish issues and specs with `gh issue create --title "..." --body "..."`.
- Find open work with `gh issue list --state open`. Filter with `--label` as needed.
- Fetch a ticket with `gh issue view <n> --json number,title,body,labels,comments`.
- Change labels with `gh issue edit <n> --add-label <label>` or `--remove-label <label>`.
- Link child issues with `gh issue edit <parent> --add-sub-issue <child>`.
- Record blockers with `gh issue edit <child> --add-blocked-by <blocker>`.
  Start work once all blockers are closed.
- Explain the resolution with `gh issue comment <n> --body "..."` before running
  `gh issue close <n>`.

**PRs as a request surface: no.**
