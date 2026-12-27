# GitHub Issues

Use `gh` from the repository root. Before filing the first issue in a session, run
`gh repo view --json nameWithOwner` and verify the target is `xyztomi/skool-skrap`.

- Publish issues and specs with `gh issue create --title "..." --body "..."`.
- List open work with `gh issue list --state open --json number,title`. Add `parent,blockedBy` for dependency planning.
- Fetch the selected ticket with `gh issue view <n> --json number,title,body,parent,blockedBy`. Read the linked parent spec with `gh issue view <parent> --json body`. Request comments when needed for decisions or verification.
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
2. Commit the change on that branch and run `npm run review`. It fetches
   `origin/main`, checks the worktree, ancestry and patch, then prints the
   commits, file summary, full diff command and exact range. If main advanced,
   integrate it and rerun the command. Review the log and run the printed
   `git diff` command against the ticket. Resolve unrelated changes
   before publishing. When using parallel reviewers, wait for both the standards
   and spec reviews of the same range before pushing. Resolve findings and
   repeat both reviews if either commit changes.
3. Run the full suite once on the final revision. When pushing the reviewed
   HEAD from a clean checkout, count the pre-push hook if its output confirms
   `npm test` passed for that revision. If the hook is disabled, skips the
   suite or tests another checkout, run `npm test` on the reviewed revision
   before opening the PR. Record results and any manual checks in the PR.
   GitHub checks the review range, Firefox package and full account-free suite.
   For #8, run `REQUIRE_LESSON_JOURNEY=1 npm test`. The test in
   `v2/journey.test.ts` must drive the real menu with a simulated Firefox
   connection. Only the browser fixture receives the media URL. CI requires
   this test when the PR body includes `Closes #8`.
4. Verify independently before asking the learner for help.
   - Run the relevant automated checks. For layout bugs, reproduce the
     reported structure with a sanitized fixture in both browser engines.
     If the structure is missing, request only the companion’s **Copy
     diagnostic sample** output. Never request raw HTML or a transcript.
   - Exercise affected sharing and selection steps through the terminal
     with a simulated companion and temporary storage. Use
     `v2/companion.test.ts` and `v2/share.test.ts` as examples.
   - Record fixture results separately from live observations. If a required
     check still needs the learner’s signed-in account or judgment, pause
     before opening any PR. Send the revision, results and one short
     [checklist](#manual-check-template) covering only those remaining checks.
     Wait for a result or explicit deferral. Receiving a sample or silence
     does not defer a live check.
   - Fix failures and repeat affected checks. Record any live results or
     explicit deferrals in the PR. Proceed when no learner check remains.
5. Open the PR against `main`. Include `Closes #<issue>` for a resolved ticket.
   Add exactly one plain line to the PR body, replacing both placeholders
   with the full commit IDs recorded during review.

   ```text
   Reviewed range: <base>...<head>
   ```

6. Before merging, run `npm run review -- <number>` from the reviewed
   branch. It also compares the live PR and its marker with the local range.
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

Ask for one observable outcome per step. Include any setup and the expected
result. For example, when only the signed-in sidebar comparison remains:

> Revision `<head>` passed <checks>. Reload the companion and open the
> affected course in Firefox.
>
> - [ ] Open the popup. Do the section headings and lesson counts match the
>   expanded sidebar in order?
>
> Reply **pass**, **defer** or describe the difference without private details.
