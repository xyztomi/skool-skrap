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

## GitHub Flow

Use issues for work requests and PRs for delivery. The v2 rewrite continues on
`main` through small, short-lived branches.

1. Start with a clean worktree. Fetch and fast-forward `main` to `origin/main`.
   Confirm the tips match. Create one branch per issue before editing, for
   example `git switch -c feat/3-course-outline`. Use `chore/<topic>` for maintenance.
2. Commit the change on that branch. Fetch `origin/main` again. If it advanced,
   integrate the new base before reviewing. Capture the full commit IDs with
   `git rev-parse origin/main HEAD`. Review both `git log <base>..<head> --oneline`
   and `git diff <base>...<head>` against the ticket. Resolve unrelated changes
   before publishing. When using parallel reviewers, wait for both the standards
   and spec reviews of the same range before pushing. Resolve findings and
   repeat both reviews if either commit changes.
3. Run the full suite once on the final revision. When pushing the reviewed
   HEAD from a clean checkout, count the pre-push hook if its output confirms
   `npm test` passed for that revision. If the hook is disabled, skips the
   suite or tests another checkout, run `npm test` on the reviewed revision
   before opening the PR. Record results and any manual checks in the PR.
   GitHub checks the review range, Firefox package, companion fixtures,
   TypeScript and sharing terminal.
4. Before opening a PR, identify any remaining checks that need the user's
   access or judgment, such as comparing new selectors with a signed-in
   Firefox classroom. Run checks you can perform independently first.
   If the user is needed, notify them in chat and pause before creating
   the PR, including a draft. Give the revision and what passed. Send one
   checklist covering all remaining checks in order. Pair each action with
   its expected result, including any setup needed between checks. Adapt
   the [manual check template](#manual-check-template) to the change.
   Silence leaves the check pending.
   Fix failures and repeat affected checks after changes. Record the result
   or explicit deferral in the PR. When no user check is needed, proceed.
5. Open the PR against `main`. Include `Closes #<issue>` for a resolved ticket.
   Add exactly one plain line to the PR body, replacing both placeholders
   with the full commit IDs recorded during review.

   ```text
   Reviewed range: <base>...<head>
   ```

6. Before merging, verify the live PR with
   `gh api repos/xyztomi/skool-skrap/pulls/<number> | node .github/check-review.js`.
   The line records the reviewer's scope. It cannot prove that review happened.
   If either commit changed, review and test the updated branch, then replace
   the line. Explain the resolution on the issue and check the PR's closing
   references. For an authorized merge use
   `gh pr merge <number> --auto --merge --match-head-commit <head>`.
7. Verify the merge and automatic issue closure. GitHub deletes the merged
   remote branch. Switch to `main`, fast-forward, fetch with `--prune` and
   delete only the completed local branch with `git branch -d <branch>` after
   confirming its tip is an ancestor of `main`. Preserve any unmerged work.

## Manual check template

Include only checks that need the user's access or judgment. For example,
when verifying classroom discovery and pasted links, use this checklist.

> Run `npm run share` and reload the Firefox companion. Use a fresh pairing
> code for each send by entering `r` in the terminal.
>
> - [ ] Share the classroom and enter `browse`. Compare confirmed links and
>   estimated cards with the visible classroom.
> - [ ] Paste a lesson URL from a course you haven't shared. Check that both
>   IDs match and the terminal asks you to share the page in Firefox.
> - [ ] Share that lesson and paste the URL again. Check that the course and
>   lesson titles match Firefox and both IDs stay the same.
> - [ ] Quit with `q` and restart `npm run share`. Check that the saved
>   classroom and course reappear in the same profile.
>
> Reply **pass**, **defer** or give the failed step and a redacted description
> of what happened. Keep pairing codes, private URLs, titles, IDs, terminal
> transcripts and screenshots out of chat.
