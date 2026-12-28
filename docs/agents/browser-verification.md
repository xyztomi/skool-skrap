# Browser verification

## Workflow map

Read [ADR-0008](../adr/0008-patchright-chromium.md) for Patchright Chromium. Follow the menu from `src/cli/tui.ts` through `src/terminal/menu.ts`. Input masking and URL validation live in `src/terminal/promptTarget.ts` and `src/domain/target.ts`. Profile authorization and page checks live in `src/browser/connection.ts` and `src/browser/session.ts`.

Trace Chromium discovery through `src/browser/discovery.ts` and the self-contained serialized inspector in `src/browser/inspect.ts`. For selection and SQLite, see `src/terminal/selection.ts`, `src/domain/draft.ts`, `src/library/library.ts` and `tests/tui.test.ts`.

For downloads, trace `src/terminal/selection.ts` → `src/terminal/download.ts` → `src/browser/connection.ts` → `src/browser/lessonMedia.ts` → `src/media/media.ts` and [ADR-0004](../adr/0004-video-download-engine.md). For transfer failures or legacy script comparisons, see [download troubleshooting](#download-troubleshooting) and `tests/lessonMedia.test.ts`.

For terminal layout and progress, see `src/terminal/terminal.ts` and the screen checks in `tests/pty/terminalPty.py`. For saved files and checksums see `src/media/recovery.ts`. For HTTP retries see `src/domain/network.ts` and `src/terminal/download.ts`.

For cancellation, trace `src/terminal/menu.ts` or `src/terminal/download.ts` → `src/browser/connection.ts` → `src/browser/session.ts`. Follow the [cancellation checklist](#cancellation-checklist). For interruption, restart, batch and destination tests see `tests/journey.test.ts`, `tests/pty/testInterruptPty.py`, `tests/pty/testResumePty.py`, `tests/pty/testBatchPty.py` and `tests/pty/testContainmentPty.py`.

For profile switches and stale replies, trace `library.activation()` in `src/library/library.ts` through `src/cli/tui.ts`. See the [two-terminal matrix](#two-terminal-profile-switches), `tests/pty/testSwitchPty.py` and `tests/pty/testProfilesPty.py`. For live interruption and resume, use [verify:live](../../README.md#verify-two-permitted-lessons).

## Patchright Chromium

Use Node.js 24+ from the repository root. Install dependencies with `npm ci`,
then run `npx patchright install chromium`. Use the focused tests below with
isolated browser and loopback access. Use `npm run test:media` for media.

Before changing site-facing behavior, load the real target in headless
Patchright Chromium using the TUI's authorized dedicated profile. Follow
the [profile and access checks](../adr/0008-patchright-chromium.md).
Walk through the affected interaction and inspect the rendered HTML and
visible elements in memory at each relevant step. Record only sanitized
structural observations and counts. Never save or print raw private HTML.

For a saved target, run `npm run inspect -- classroom`,
`npm run inspect -- course 2` or `npm run inspect -- lesson`. The optional
one-based index defaults to 1 within the selected profile and target type.
Targets sort by community, course and lesson IDs. The inspector uses an
existing grant, reads the library without saving and prints only aggregate
JSON. Use `npm run --silent inspect -- course` for machine-readable output.

Check `visibleOrder` for the order of rendered IDs within discovery.
`exact` compares the two nonempty ID sequences. More discovered rows can
be legitimate when a course includes authorized lessons in collapsed
sections. `collapsed` also counts empty sections. Check `gaps` and
`estimatedCards` independently. For lessons verify `requestedVisible`.
Exit success means the inspection ran. Investigate mismatches and unknown
results before declaring the workflow verified.

After the change, repeat the same live steps headlessly and verify the
expected behavior. If access is unavailable or denied, report the blocked
check. Ask for the **Diagnostic** lines from `npm run tui -- --diagnostic`
if useful. Keep live verification pending until completed or explicitly
deferred.

Drive the compiled TUI through `tests/tui.test.ts`, `tests/pty/terminalPty.py` and
`tests/pty/testPatchrightPty.py`. Keep synthetic sign-in and routes in
`tests/support/testBrowser.ts`. Keep the actual URL workflow in production code.

For every live layout failure, reproduce the failure with a sanitized
regression fixture before changing selectors. Reuse a matching fixture or
add a minimal HTML file to `tests/fixtures/`. Replace all content and IDs with
synthetic values. Keep only necessary structure and visibility attributes.
The shared loader in `tests/support/browserFixtures.ts` enumerates these layouts.
Use course `/demo/classroom/abc` and lesson `example` for positive cases.
List the expected lesson IDs in classroom order and any rejected IDs in
`tests/session.test.ts`. The shared test checks discovery, profile readiness
and rendered inspection together for each layout, including absent IDs. Add narrow denial,
redirect and timing cases in `tests/session.test.ts`. Keep a terminal regression
for failures spanning sign-in and page checks.

Select the affected cases using [focused local checks](../../README.md#local-delivery-checks). Browser checks live in
`.build/tests/session.test.js`, `.build/tests/loading.test.js`, `.build/tests/cards.test.js`
and `.build/tests/inspectCli.test.js`. The selection journey in `.build/tests/tui.test.js`
uses 32-byte terminal reads to expose partial menu redraws. Wait for a
control unique to the new menu before sending input.
Exercise changed layouts in isolated Patchright Chromium using synthetic
fixtures in CI.
Keep private links, account data, raw HTML and transcripts out of reports.
A count is evidence of rendered rows only. Verify discovery order and
completeness separately.

## Download troubleshooting

### Cancellation checklist

For changes to browser checks, downloads, retries or shutdown, exercise
each affected entry point in the compiled terminal with a temporary home,
synthetic routes and local media. Include the retained URL after a skip,
sign-in Back and Resume Downloads. Use a controlling PTY for Ctrl+C during
downloads so the foreground process group receives SIGINT.

- **Browser checks.** Stall launch, navigation and cleanup separately.
  Cancel while each is blocked. Verify the terminal accepts the next key
  and a late result cannot start a transfer or restore a revoked grant.
  Leave an unattended check stalled to verify its timeout. Interactive
  sign-in waits for the learner.
- **Download.** Press Ctrl+C during media discovery, active transfer and
  retry backoff. Verify no further attempt starts, the transfer stops
  before staging cleanup and the unfinished lesson remains pending.
- **Exit.** Keep the browser stall in place through Exit. Bound the wait
  for the menu and process exit. Verify the PTY restores terminal settings
  before releasing the fixture.
- **Restart.** Reopen the same profile. Check totals, order, quality and
  destination. Resume, stop again and finish. Compare the completed video
  bytes and count transfers to detect redundant work.

Start with `tests/pty/testPatchrightPty.py` for sign-in and navigation,
`tests/pty/testJourneyPty.py` for a repeat skip, `tests/pty/testInterruptPty.py` for
Ctrl+C during transfer and Resume, and `tests/pty/testResumePty.py` for recovery.
The startup test uses a temporary executable that delays the browser
handshake. `tests/support/testBrowser.ts` supplies the held route and delayed cleanup.
`tests/pty/testResumePty.py` also cancels a retry during backoff.

#### Two-terminal profile switches

Run two compiled terminals sharing one temporary home. Pause A at the
indicated step. In B, switch profiles and wait for the new menu. For a
delayed reply, **switch back in B before answering in A**. Returning to
the same profile must not revive the old prompt. For automatic cancellation,
leave B on the other profile until A returns to its menu. Reopen each
profile to check what persisted. The fixture scripts below live in `tests/pty/`.

| Pause in A | Action in A | Expected result | PTY examples |
| --- | --- | --- | --- |
| Sign-in from Profiles or Download from URL | Leave Continue unanswered. For a held browser check, release it after switching away and back. | The check cancels without granting access or showing the old lesson. | `testSwitchPty.py`, `testProfilesPty.py` |
| Lesson review | Confirm the download late. | No output folder or unfinished run appears. | `testSwitchPty.py` |
| Course draft | Select lessons late, then reopen the course. | The original selection count remains. | `testSwitchPty.py` |
| Settings | Choose Quality late. | No quality prompt opens and defaults stay unchanged. | `testSwitchPty.py` |
| Active transfer | Wait for cancellation, then inspect both queues. | No video is published. Only the original profile has a pending lesson. | `testInterruptPty.py` |
| Resume after a destination error | Open Change for this download → Quality and choose a limit late. | The menu returns without another review or transfer. The queue keeps its quality and pending count. | `testContainmentPty.py` |
| Retained course URL | Try Discard URL and Replace URL late. Also switch while the replacement prompt is open, then paste a lesson. | No stale choice opens a prompt or changes the link. Download from URL still offers the original course. | `testSwitchPty.py` |

#### Two terminals on the same profile

Use `npm run test:unit` for the lock and delayed Resume checks. Exercise the
terminal prompts in a temporary home shared by both terminals.

| Pause in A | Change in B | Expected result in A | Fixture |
| --- | --- | --- | --- |
| Unfinished downloads | Mark the run failed | Open the run. The lesson rows, failed count and Retry Failed option agree. | `testContainmentPty.py` |
| Resume confirmation | Fail a pending lesson | Resume skips that lesson. Only Retry Failed may retry it. | `tests/recovery.test.ts` |
| Main menu | Start a transfer | Resume reports the busy profile and leaves the active transfer alone. | `testInterruptPty.py` |
| Disconnect confirmation or retry delay | Replace the authorization | The delayed reply leaves the new grant intact. The retry stops. | `testSwitchPty.py`, `testResumePty.py` |

### Destination failure checklist

For changes to download storage or recovery, use a temporary destination
and synthetic media. Exercise each point where access can change.

- **Creation.** Put a regular file at the requested folder path. Confirm the
  learner can change folders before any transfer starts.
- **Transfer.** Let the write probe succeed, then simulate a full disk in
  the downloader. Confirm review keeps the lesson and one-run choices.
- **Publication.** Revoke write access to the parent during transfer or
  create a competing output before publication. Check that no partial
  video is published and any existing file stays intact.
- **Cleanup.** Deny staging removal after a failure or a successful save.
  Check the warning and the original outcome. Restore permissions in test
  teardown even when an assertion fails.

Use `.build/tests/journey.test.js` for keyboard recovery and
`.build/tests/media.test.js` for filesystem outcomes. Run permission checks as a
non-root user on POSIX so the permission change takes effect.

### Live interruption and resume

For permitted lesson downloads, use [verify:live](../../README.md#verify-two-permitted-lessons)
with the existing dedicated grant and two authorized links. Check the exit
status and final offline decode result before recording a pass. Report a
blocked stage separately from the synthetic two-profile and expiry cases.
If a live check still needs the learner, request only the missing input or
judgment. Keep the signed-in workflow out of CI.

### Live diagnostics

Run [the single-lesson check](../../README.md#test-one-lesson-download).
Record the revision, the last **Diagnostic** stage and the outcome. Keep
private links, signed tokens, request headers, file paths and transcripts
out of reports. Use only the fixed stage names, elapsed times and numeric
progress summaries from `--diagnostic`. A start line alone does not establish success.

For an early jump in the progress bar, compare **calculated** with **downloader**
on the first measurable update of each part. When segment sizes are missing,
the downloader can estimate 100% before the first fragment finishes.

Launch, verification and cleanup times are cumulative milliseconds since
the current Chromium check began, including any time spent signing in.
**Cancellation requested** measures time since the terminal operation
began. **Chromium cleanup pending** and **Terminal control restored** measure
time since cancellation. The latter confirms the terminal released its
input handlers. Chromium may still be closing in the background.

| Last observation | What to check |
| --- | --- |
| Chromium launch started | If completion never appears, check the browser installation and whether the profile is already open. |
| Lesson, course or classroom verification started | Check the navigation and layout observations that follow. |
| Chromium cleanup started | Check whether the browser closed or the terminal returned after cancellation. |
| Chromium cleanup pending | The cancelled check exceeded its grace period. Confirm the next prompt accepts input and Exit works. |
| Profile check fails | Resolve sign-in, browser availability or lesson access before testing media. |
| Media discovery | Check the exact lesson, visible player and matching request in `src/browser/lessonMedia.ts`. Missing requests leave the lesson unresolved. |
| Media transfer | Compare the selected request with the yt-dlp input in `src/browser/connection.ts` and `src/media/media.ts`. A browser success and a downloader refusal can coexist. |
| Video verification | Check FFmpeg availability, disk space, local processing and decoding. |
| Download outcome · saved | The file passed decoding and was published. Verify the intended lesson and audio offline before claiming live playback. |

For a 401 or 403, identify the client that received it. The `player-`
outcomes refer to the browser media request. The `download-` outcomes
refer to yt-dlp. Neither establishes that the profile expired. Compare request
method, redirect status, expiry and whether the verified request used only
the public Skool origin. Keep comparisons in memory. A policy claim alone
does not identify the cause of a refusal. Do not infer a missing Bearer
token, forward credentials, invent a referrer or retry a denial. Explicit
expiry allows one fresh lookup with the same lesson and grant.

For legacy script comparisons, inspect `git show 7214b06^:download-streams.sh` along
with `src/playback.js` and `src/streams.js` at the same revision. The shell
script supplied the public referrer. The app preserves it only when the matched
request sent that exact origin and keeps the signed source on stdin.

Focus on the failing stage in `.build/tests/lessonMedia.test.js` for attribution,
`.build/tests/media.test.js` for transfer and decoding, or `.build/tests/journey.test.js`
for the terminal workflow. Only the browser fixture supplies player requests.
Keep media URLs out of terminal input.
The normal and diagnostic journeys drive the real menu and route the expected synthetic
Mux playlist to local HLS. The server checks each request. Offline audio and video decoding
runs after server shutdown. Record this separately from live results.
If the learner cancels, report cancellation and any observed cleanup.
Network activity alone does not establish a completed download.
