# Installation and playback verification

**Live acceptance passed for the tested course and lesson.** [Issue #13](https://github.com/xyztomi/skool-skrap/issues/13)
covers the [menu workflow](../README.md#terminal-menu). The clean checkout and headless
checks used `c63c16d`. The learner verified the same application on
`6d8cba5`, which changed only documentation.

## Clean checkout without an account

A fresh Git clone on macOS 27.2.1 (arm64) used an empty home and a new
Chromium cache. The machine already had Git, Node 26.13.0, npm 11.20.0,
yt-dlp 2026.12.12, FFmpeg and FFprobe 9.1, and Python 3.15.3. The project
requires Node 24+. Ubuntu CI uses Node 24. This run did not test installing
the system packages on a blank OS or native Windows.

Follow [Install once](../README.md#install-once). For the suite, also have
Python 3 and FFprobe on PATH. Run as a regular user with local loopback,
pseudo-terminal and sandboxed Chromium access. Use a separate checkout
and set `PLAYWRIGHT_BROWSERS_PATH` to the same empty directory for install
and tests if checking a fresh browser download.

- `npm ci`, `npx patchright install chromium` and `npm run build` passed
  with Patchright 1.66.1 and Chromium 161.0.8219.4.
- Separately, `npm run tui` and `npm start` each opened a disconnected
  profile and empty library in a temporary home and exited cleanly.
- The first `npm test` run passed 126 of 129 tests. Three timed out
  (two failures and one cancellation) during normal lesson download,
  sign-in across restarts and reopening a draft. A focused rerun with
  one test file at a time passed all four matching tests, including
  those three.

To repeat the full suite with less concurrent browser work, run the
following from the clean checkout. It uses the same test files and
timeouts as `npm test`.

```sh
npm run test:focus -- --test-concurrency=2 ".build/tests/*.test.js" "scripts/*.test.js"
```

The full retry passed all 129 tests with no skips or cancellations.

The suite drives the compiled terminal with synthetic pages and locally
generated media. The checks below live in [tests](../tests/).

| Journey | Observable result | Tests |
| --- | --- | --- |
| Start empty and paste links | Empty library and queue, confirmed classroom courses, ordered course selection and restored draft | `testTuiPty.py`, `testCardsPty.py`, `testSelectionPty.py` |
| Save a lesson | One confirmation, offline audio and video decode after server shutdown, intact file skipped on repeat | `testJourneyPty.py`, `journey.test.ts` |
| Change quality and folder | Profile defaults survive restart. One-run changes leave them intact. | `testSettingsPty.py`, `testJourneyPty.py` |
| Interrupt and resume | Progress appears, Ctrl+C leaves pending work, restart completes the selection without replacing the first file | `testInterruptPty.py`, `testResumePty.py` |
| Recover | Bounded retries, cancellation during backoff, Retry Failed, missing file restored and damaged file preserved | `testResumePty.py`, `testBatchPty.py` |
| Reconnect or switch | Headless reuse after restart, expired sign-in recovery, separate queues and files, stale replies ignored | `testPatchrightPty.py`, `testProfilesPty.py`, `testSwitchPty.py` |

## Live checks with an existing grant

Separate headless inspector processes reused the authorized profile without
a prompt. No new sign-in or media transfer was attempted. These are
[rendered page comparisons](agents/browser-verification.md#patchright-chromium).

| Saved target | Observed |
| --- | --- |
| Classroom | All 23 courses matched in order, no estimated cards. |
| Three courses | All eight rows matched on one. Another had four matching visible rows and an incomplete section. On the six-section course, four visible rows matched in order among 43 discovered lessons, with five sections collapsed. |
| Lesson | The requested lesson was visible. Four rows matched in order and one section had no visible lessons. |

The inspector flagged all three course results as estimates. Matching
visible rows cannot prove completeness. Refresh and compare any incomplete
section against the expanded outline before selecting it.

Earlier live evidence includes [restart without another sign-in](https://github.com/xyztomi/skool-skrap/pull/36),
[expanded outline comparison](https://github.com/xyztomi/skool-skrap/pull/38),
[offline playback with sound and a repeat skip](https://github.com/xyztomi/skool-skrap/pull/49)
and [interruption, restart and offline decode of two lessons](https://github.com/xyztomi/skool-skrap/pull/54).
These were separate runs on earlier revisions.

## Live acceptance with a fresh profile

The learner reported that all four checks passed together on `6d8cba5`
with a fresh profile. The expanded outline matched
after one sign-in. The TUI reused the profile after restart, the intended
lesson played offline with sound and the repeat run skipped the intact
file. This result covers the tested sample. The incomplete section seen
in the separate inspector check remains a limitation.

To repeat the check, use a private course with a lesson you may save.
Report only the revision and outcomes.

1. Paste the course, sign in once and choose **Continue**. Compare the
   selection with the expanded Skool outline, including order.
2. After Chromium closes, exit and restart `npm run tui`. Paste a lesson
   from the course. Check that review opens without another sign-in.
3. Choose **Download lesson**. Open the saved MP4 offline and confirm the
   intended lesson plays with sound.
4. Reconnect to the network and confirm the same lesson with unchanged
   settings. Check that the intact file is skipped without a duplicate.

If blocked, record the failed step and follow [troubleshooting](../README.md#troubleshooting).
The optional [two-lesson verifier](../README.md#verify-two-permitted-lessons)
requires an existing grant and cannot confirm the content by sight or ear.
