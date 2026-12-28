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

## Reviewing a snapshot

For a whole-codebase request run `npm run review -- --all` on a clean
branch. This works offline, including on main and in a single-commit
repository. It writes a private brief for the current commit containing
every tracked path, including unchanged original files.

Generate the brief once per revision and scope. Give both reviewers the same
private path, commit or range, and printed file count. The brief stores
`fileCount` alongside `files`. Repeating the command reuses that inventory
until the base or head changes. A snapshot counts all tracked paths and a
range counts only changed paths.

The code-review skill gives that snapshot and brief to separate standards
and spec reviewers. Running the shell command alone prepares the inventory.
Record findings and verification in the brief. Rerun it after fixes and
use its incremental range only when the previous revision was reviewed
and the requirements still apply. Snapshot briefs are separate from PR
review ranges. Follow GitHub Flow for delivery.

## Recording review evidence

After generating a private brief, append one sanitized line per command
from the clean reviewed revision. Use the same issue number as `--brief`,
omit it for maintenance or use `--all` for a snapshot.

```sh
printf '%s\n' 'Initial spec review found a missing retry path' | npm run review -- --record finding 9
printf '%s\n' 'Three retry tests passed' | npm run review -- --record verification 9
printf '%s\n' 'Learner confirmed offline playback with sound' | npm run review -- --record live 9
```

The command associates each note with the current commit. Include the
review stage and scope in review results. Record live evidence only when
observed or reported, and identify deferrals explicitly. Keep links,
credentials, paths to private files and transcripts out of notes.

Keep repeatable checklists and recovery steps in the repository. When a
learner reports a result for the reviewed head, use `--record live` above.
An evidence-only update leaves the commit and completed reviews intact.
On authorized delivery, include the tested revision and sanitized outcome
or explicit deferral in the PR and the issue resolution comment.

Commit an update when the published instructions or status would otherwise
be wrong, or when the ticket requires a committed report. Review the new
head and keep earlier evidence attributed to the revision actually tested.

## GitHub Flow

Use imperative commit subjects. For a repository-wide refactor, separate
file moves and import updates, architectural changes, behavioral fixes with
regression tests, and documentation or verification updates into reviewable
commits. Keep each commit buildable. Follow the surrounding CommonJS and
TypeScript style, camelCase identifiers and uppercase snake case constants.

Use issues for work requests and PRs for delivery. Development continues on
`main` through small, short-lived branches.

In this project, approval of a completed implementation covers push, PR,
CI, merge and cleanup unless the user limits the scope. Keep manual acceptance
and GitHub review requirements in place.

1. Check open PRs for dependencies. Finish approved prerequisite deliveries
   through step 8 before branching for dependent work. Preserve unrelated work.
   Start with a clean worktree. Fetch and fast-forward `main` to `origin/main`.
   Confirm the tips match. Create one branch per issue before editing, for
   example `git switch -c feat/3-course-outline`. Use `chore/<topic>` for maintenance.
2. Commit the change and run `npm run review -- --brief <issue>`. For
   maintenance omit the issue number. The command checks the clean branch
   against current `origin/main` and prints a private JSON path and review
   range. Use the same issue argument on each run. The brief includes
   commits, files and, when supplied, the issue and parent. Keep sanitized
   notes using [the evidence command](#recording-review-evidence). On a new revision the
   command moves those notes into `history`. Keep the file local.

   Inspect the full range with `git diff <base>...<head>` for initial and final
   review. One full review covers both when the range stays unchanged.
   Between them, use `git diff <incrementalRange>` for fixes and inspect
   affected dependencies and earlier findings. Confirm the starting revision
   was reviewed. Use full review when the base or requirements change or
   prior evidence is missing. Wait for standards and spec reviews on the
   final range before pushing. Plain `npm run review` prints the log and stat.
3. Run changed-file lint and the [focused local checks](../../README.md#local-delivery-checks)
   for the behavior that changed. Leave the full suite to PR CI, including
   the unconditional single-lesson journey. After a review fix, rerun only
   affected checks. Record local and live results separately in the PR.
   Confirm both GitHub jobs passed on the reviewed head before merge.
4. Verify independently before asking the learner for help.
   - Run the relevant checks in [browser verification](browser-verification.md).
     Follow the section for the affected runtime.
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

6. Watch GitHub checks through completion. Resolve failures and repeat
   review and tests for changed revisions. Require passing checks before merge.
   Before merging, run `npm run review -- <number>` from the reviewed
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

8. From clean, synchronized `main`, run `npm run verify:delivery -- <pr> <issue>`.
   For maintenance without an issue omit the last argument. Resolve any
   reported mismatch before reporting delivery. The verifier never changes
   branches, PRs or issues.

## Manual check template

Ask for one observable outcome per step. Include any setup and the expected
result. This example checks Patchright after a restart.

> Revision `<head>` passed <checks>. Restart `npm run tui` and choose
> **Download from URL**.
>
> - [ ] Paste the same authorized lesson. Does it reach **Lesson ready for
>   discovery** without another sign-in?
>
> Reply **pass**, **defer** or describe the difference without private details.
