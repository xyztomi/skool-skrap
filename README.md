# Skool Skrap v1

Save Skool videos you have permission to keep for offline viewing. After
sign-in you need only a Skool link and the terminal menu. See the
[installation and playback results](docs/release-check.md) for tested versions
and limitations.

## Install once

Use an interactive terminal on macOS or desktop Linux (Ubuntu is the CI
target). You'll need a graphical desktop for the first sign-in, internet
access and a writable local destination that supports hard links. Allow
room for both the download and the processed MP4. Native Windows is unverified.

Install Git, [Node.js 24 or newer](https://nodejs.org/) with npm, yt-dlp and
FFmpeg with libx264 and AAC encoding. For example, on macOS with Homebrew
run `brew install git node yt-dlp ffmpeg`. On Ubuntu with Node 24+ already
installed, run `sudo apt install git ffmpeg pipx`, then `pipx install yt-dlp`
and `pipx ensurepath`. Reopen the terminal so it picks up PATH.

Check the tools in that terminal, then get the app. If you already have
the checkout, start the installation in its root at `npm ci`. Keep development
dependencies installed because the menu compiles TypeScript at startup.

```sh
node --version
npm --version
yt-dlp --version
ffmpeg -version
git clone https://github.com/xyztomi/skool-skrap.git
cd skool-skrap
npm ci
npx patchright install chromium
npm run tui
```

On subsequent visits run just `npm run tui` from the same directory.
`npm start` opens the same menu. After updating the checkout, repeat
`npm ci` and the Chromium install to match the locked versions.

## Terminal menu

Press Enter on **Download from URL**, paste one HTTPS classroom, course or
lesson link from www.skool.com and press Enter. The input is masked.
Use the arrow keys to navigate and Esc to go back. Paste one line at a time.
Terminals without bracketed paste can treat a newline as pressing Enter.

The menu checks the link and keeps it in memory until you discard it or exit.
If **Check saved profile** appears, choose it to verify your existing session
and authorize automatic reuse. Otherwise choose **Sign in with Chromium**. Sign in to Skool in the
dedicated window, leave it open and choose **Continue** in the terminal.
Patchright closes the window and checks the same link headlessly. After a
successful check, subsequent runs reuse this profile automatically. No
extension setup is required. Press any key during a check to cancel it.
Return to **Download from URL** to retry, replace or discard the link.

Open **Profiles** to see the active profile and switch to another one.
**Create profile** selects the new profile immediately. Use up to 40 lowercase
letters, digits, hyphens or underscores, starting with a letter or digit.
**Connect Chromium** uses the retained link for that profile or asks for one.
Sign in to the intended Skool account in its dedicated window. The name in
the menu identifies the local profile. Verification checks access to the
target in that profile.

Press Ctrl+C to pause a transfer and return to the menu before switching.
Each profile keeps its own library, queue, settings and pending link. Only
the link is cleared on exit. In a shared destination, **personal** keeps
the original folder layout. Other profiles save under **Profile - name**.

**Chromium connected** indicates permission to reuse a profile. If sign-in
expires, the terminal keeps the link and offers sign-in again. During a
download, choose **Continue** after signing in to verify the lesson and
retry it automatically, or **Back** to leave it in **Resume Downloads**. **Profiles →
Disconnect Chromium** revokes automatic reuse. It preserves the library and
the Chromium session on disk. Keep `~/.skool-skrap/chromium/` private.
The development session CLI uses a separate directory.

A lesson opens directly in review. For a classroom, choose a confirmed
course. Chromium checks links and matches tiles by title and cover against
accessible courses in the same classroom. Unconfirmed cards stay estimates.
When the page includes authorized lessons for a matching collapsed section,
the preview includes them without opening the section. Use the arrows and
Enter to toggle the whole course, a section or one lesson. Choose
**Review selection** to check the count and order. Missing IDs and collapsed
or loading sections can leave gaps. Choose **Refresh** to check again.

**My Library** reopens saved items through Chromium. Course choices are saved
per profile as you edit them. A pasted lesson leaves that course draft intact.
Keep the library and terminal output private.

### Test one lesson download

Run `npm run tui`. Choose **Download from URL**, paste one Skool lesson link and
check the profile, community, course and lesson. **Back** is the default.
Choose **Download lesson** only for a video you have permission to save.
The first download uses the best available quality and saves under
`~/Downloads`. Review shows the full destination path.

Use **Settings** to save a destination and quality for the active profile.
Choose **Best available** or a maximum height of **1080p**, **720p** or
**480p**. To override those choices for one run, choose **Change for
this download** in review, then **Apply once**. Confirm with **Download
lesson**. The app chooses the highest available height within the limit.
If no height can be verified within the limit or the folder is unusable,
you can edit the choices in the same review or go back.

Chromium rechecks access and finds the source automatically. Press Ctrl+C
to cancel. After FFmpeg verifies decoding, the terminal shows the path to
the numbered MP4 under your destination. Open it offline to check
the content and sound. Confirming again checks the saved file and skips
the transfer if the video is intact and the settings match.

### Download a selection

Check the profile, selected lessons, quality and destination together, then
choose **Download selection** for a course or **Download lesson** for a
pasted lesson. Only confirm videos you have permission to
save. The app records the selection and settings before checking the folder
and tools. It downloads the listed lessons once each in classroom order.
Missing IDs and saved lessons absent from the current outline are excluded.

The terminal updates one line in place with the current transfer part,
progress, speed and ETA when available. Separate video and audio tracks
each have their own percentage. Narrow terminals omit the bar first.
Set `NO_COLOR=1` to keep the labels without color. A failed transfer or an unresolved player
doesn't block later lessons. Only explicit evidence counts as **No video**.
Press Ctrl+C to stop and return to the menu. **My Library** shows the latest
run totals for this profile after restart. Remaining includes active and
pending lessons.

Only one terminal can check or download videos for a profile at a time.
If another terminal is busy, wait for it to finish or cancel it there.

Choose **Resume Downloads** to check saved files and see unfinished
selections for the current profile. Pick a selection to review its original
order, quality and folder. **Resume** handles pending lessons, **Retry Failed**
runs only failed downloads and **Refresh** checks unresolved lessons again.
You can stop again with Ctrl+C, including during retry delays. Transient
network errors get up to three attempts, with one- and two-second waits.

Pasting a link again also skips intact videos for the same profile, lesson,
quality and destination. The app checks saved bytes against a SHA-256
checksum. Older videos get an offline FFmpeg check before their first
checksum. Missing or changed videos become pending. Confirmed **No video**
lessons stay skipped. Each new attempt looks up a fresh source in Chromium.

Files follow the outline, for example
`Community/Course/01 - Introduction/01 - Welcome.mp4`. Flat courses omit
the section folder. Lesson numbers reflect the full discovered outline.
A filename collision adds a suffix such as ` (2)` to preserve existing files.

### Troubleshooting

| Symptom | What to do |
| --- | --- |
| Startup cannot find `tsc` | Run `npm ci --include=dev` from the checkout and check `node --version` is at least 24. |
| Chromium is missing or won't open | Close other tasks using this dedicated profile. Repeat `npx patchright install chromium` as the same user. On Ubuntu, use `npx patchright install --with-deps chromium` for missing system libraries. This can require administrator access. If sandbox startup is denied, ask your administrator to allow sandboxed Chromium. |
| Link rejected | Copy the full `https://www.skool.com/` classroom or course address. Keep the lesson's `?md=` value for a single lesson. Remove tracking parameters and fragments. |
| Access check fails | Check the active profile and your access in Skool. Use **Profiles → Connect Chromium** to reconnect. Stop if access is denied. |
| A section looks incomplete | Compare with the visible Skool outline and use **Refresh** before confirming. An estimate can omit lessons. |
| Transfer or processing fails | Repeat the tool checks above in the same terminal. Check free space and folder permissions. Try a local folder and **Best available**, then retry the failed lesson. |

For more detail see [page diagnostics](#diagnose-a-page-check) and
[download troubleshooting](docs/agents/browser-verification.md#download-troubleshooting).
Keep terminal output, browser data and links private.

### Disconnect or remove local data

To stop automatic reuse, choose **Profiles → Disconnect Chromium** for
the active profile. To also remove its local sign-in, exit all app
instances, wait for Chromium to close and remove only that profile's
folder under `~/.skool-skrap/chromium/`. The library and queue remain.

To uninstall, first move any videos you want to keep outside the checkout
and app data directory. Remove the checkout when you no longer need it.
Removing `~/.skool-skrap/` permanently clears **all** profiles, local
sessions, settings, drafts and download records. Keep it for a reinstall
if you want to resume. Videos saved elsewhere remain. Chromium binaries
can be shared with other projects.

## Development and verification only

Normal use requires none of the commands below. The
[legacy Puppeteer workflow](https://github.com/xyztomi/skool-skrap/blob/9d68bf5b7a65e1da174a009e98f02c309ab64d77/README.md#original-scraper)
is archived at its last revision before [removal in PR #40](https://github.com/xyztomi/skool-skrap/pull/40).
Use a separate checkout for historical comparisons. Keep the current TUI
profile private and separate from legacy data.

To check a saved target headlessly, run `npm run inspect -- classroom`,
`npm run inspect -- course` or `npm run inspect -- lesson`. See
[browser verification](docs/agents/browser-verification.md) for choosing
a saved item by index and interpreting the counts.

For a live check, paste an authorized private course link and compare the
section order and lesson rows with the visible outline in Skool. Restart
`npm run tui` and reopen the course from **My Library** to check profile
reuse. Report only the outcome.

### Verify two permitted lessons

With the desired profile connected in the TUI, run `npm run verify:live`
on macOS or Linux with Python 3, yt-dlp and FFmpeg available. Enter two
different short lesson links at the hidden prompts. Choose videos you have
permission to download with audio and a rendition at or below 480p.
For automation, provide one link per line on standard input. Keep links
out of command arguments and logs.

The command runs the compiled menu in a private terminal. It saves the
first video, restarts, interrupts the second transfer, switches to a new
disconnected profile and checks its library, queue and settings. It then
switches back, restarts, resumes and verifies the first file's checksum.
FFmpeg decodes both videos and audio offline. The command reports only
the stage and outcome and removes the temporary library and videos.

Only one account is needed. The verifier reuses the selected dedicated
Chromium session headlessly, reads the original library and grant without
changing them, and never opens a sign-in window. Chromium can update its
own browser data. If access expires, reconnect in `npm run tui` and rerun.
A pass covers the supplied lessons. The two signed-in profiles and
forced expiry scenarios run separately with synthetic fixtures in CI.

### Diagnose a page check

Run `npm run tui -- --diagnostic` and repeat the check. Share only the
lines beginning with **Diagnostic**. They report launch, target match,
visible heading and sidebar, distinct visible lesson links in the menu and the check outcome.
These lines omit URLs, account and lesson identifiers, titles and cookies.
A visible row count does not establish the full course size. The normal
menu still shows your local profile name.

### Diagnose a transfer

For troubleshooting, repeat with `npm run tui -- --diagnostic`.
If the saved file passes verification, choose a fresh destination for
one run to see transfer diagnostics.
The first measurable update for each part compares the percentage shown
by the app with the downloader's estimate. For segmented videos it also
shows completed and total fragments.
Share only **Diagnostic** lines.
See [download troubleshooting](docs/agents/browser-verification.md#download-troubleshooting)
if the check stops.

### Check one permitted video locally

Use Node.js 24 or newer and run `npm ci`. Install yt-dlp and FFmpeg (including
libx264 for conversion) on PATH. The full `npm test` suite also uses FFprobe
from the FFmpeg distribution to check output height with generated video
and a loopback server.

For a local sample, run `npm run demo:media` and leave that terminal open.
It generates a short moving test pattern and prints a loopback URL.
In a second terminal, run `mkdir -p downloads` and then `npm run media -- ./downloads`.
Paste the URL at the hidden prompt. Choose another folder if `video.mp4` already
exists. Stop the demo with Ctrl+C. Run `npm run test:media`
for the automated media checks.

Run `npm run media -- "/path/to/existing folder"`. At the hidden prompt, paste
one on-demand HTTP or HTTPS video URL you have permission to save and press Enter.
For noninteractive use, pipe one URL line to standard input. Keep URLs out of
command arguments and shell history. No Skool session is needed.

The check omits source metadata and chapters, requests the best available video and audio, copies compatible streams
into MP4 and falls back to encoding if necessary. It decodes the result before
saving `video.mp4`. Use a writable local folder that supports hard links and
has room for both the download and the processed file. Existing files are never
replaced.

### Project layout

The release version lives in `package.json`. Run npm commands from the repository root.

| Directory | Responsibility |
| --- | --- |
| `src/cli/` | Terminal, session and inspection entry points |
| `src/terminal/` | Prompts, selection, progress and download coordination |
| `src/domain/` | Classroom outlines, download types, identifiers and validation |
| `src/browser/` | Chromium sessions, discovery and lesson media attribution |
| `src/library/` | SQLite persistence and per-profile download locks |
| `src/media/` | Transfer, verification and recovery |
| `tests/` | TypeScript suites, synthetic fixtures, helpers and terminal scenarios |
| `scripts/` | Build, review, verification and developer commands |

TypeScript mirrors these directories under `.build/`. For example, run
`npm run test:focus -- .build/tests/tui.test.js` to exercise the menu.

### Session CLI

The session CLI uses a separate Chromium profile directory from the TUI. Use Node.js 24 or newer for development. From the repository root, run `npm ci` and `npx patchright install chromium` once. Run `npm run test:focus -- .build/tests/session.test.js` to exercise isolated profiles against simulated responses.

Choose a private classroom or course you can access. Classroom links end in `/classroom`. Replace the example URL with its classroom link.

```sh
COURSE='https://www.skool.com/example/classroom/abc123'
npm run session -- login personal "$COURSE"
npm run session -- list
npm run session -- check personal "$COURSE"
```

Sign in through the dedicated Chromium window, open the course, leave the window open and press Enter in your terminal. The tool closes Chromium and reopens the profile headlessly. Repeat `check` from another terminal session to verify persistence. Use another name for a second profile. Names start with a lowercase letter or digit and may contain lowercase letters, digits, hyphens and underscores (40 characters maximum).

- `classroom-visible` means the classroom showed a link to a course. Empty classrooms may return `unverified`.
- `course-visible` means the requested page showed a course title. A matching lesson link in the course menu also qualifies. A public course cannot establish that a login persisted.
- `login-required` means the site indicated a sign-in was needed. Run `login` again for the same profile.
- `access-denied` means the server returned HTTP 403. Check course access.
- `unverified` means the expected course could not be confirmed. The page layout or redirect may have changed.

Only `course-visible` or `classroom-visible` exits successfully for login and check. It does not enumerate communities or download videos.

Treat `~/.skool-skrap/profiles/` as sensitive. Each directory holds browser data that may grant account access. Use it only for this workflow and never share it. Listing profiles shows directories, including incomplete sign-ins.

### Development preflight

After setup, run `npm run doctor` before browser or media tests. It checks Node,
Git, Python, pseudo-terminal allocation, yt-dlp, FFmpeg with libx264, FFprobe,
the installed Chromium and headless shell executables, and a temporary loopback
port. A failed check prints a remedy and sets a nonzero exit status. This check
does not launch Chromium, contact Skool or verify a sign-in.

### Changed-file checks

Run `npm ci` to install Biome. For Python changes, install Ruff on PATH
with `pipx install ruff==0.17.8`. Before review, run `npm run lint:changed`.
It checks JavaScript, TypeScript and Python files changed since the common
ancestor with `origin/main`, including local edits and untracked source files.
Use `npm run lint:changed -- <base>` to compare against another branch or commit.
It also checks relative links in tracked and nonignored new Markdown files,
including links from unchanged documents to moved files and renamed headings.
Use single-line inline links or reference definitions and `#`-style headings.
External URLs and code examples are skipped. Both the repository pre-push
hook and pull request workflow run these checks.

The same command checks literal imports across all source files, including
type imports, re-exports, dynamic imports and CommonJS requires. Domain modules
may import only other domain modules. Browser, library and media modules cannot
import the terminal or CLI. Application code cannot import tests or scripts.
Review computed paths manually. Every build also rejects unused TypeScript
locals and parameters.

To format specific files, use `npx biome format --write <file>` for JavaScript
or TypeScript and `ruff format <file>` for Python. Rerun the checks after editing.

### Parallel tests

Use `--changed` to test the combined working tree in a temporary build.

```sh
npm run test:isolated -- --changed -- .build/tests/journey.test.js
```

This includes staged and unstaged edits, renames, deletions and nonignored
new files. It uses the working copy of project TypeScript, Python, tsconfig and
HTML fixtures, scripts and GitHub workflows, the pre-push hook and package
metadata. You can add other inputs explicitly or through a manifest.

To select tests by name, place a Node test pattern before the separator.
The command fails if the pattern matches no tests across the listed files.

```sh
npm run test:isolated -- --changed --test-name-pattern='two profiles' -- .build/tests/journey.test.js
```

Before splitting work, agree on shared types and error outcomes. Assign
each file one owner and make shared dependencies available before running
tests that import them.

To exclude other agents’ edits, omit `--changed`. List each agent’s new,
changed and deleted files before the second `--`, then the test files to run.

```sh
npm run test:isolated -- src/browser/session.ts tests/session.test.ts -- .build/tests/session.test.js
```

For dependencies shared by several agents, use a temporary manifest with
one repository-relative path per line. Each agent adds its own paths on
the command line. For example, share the value of `$manifest` with agents
working in the same checkout.

```sh
manifest=$(mktemp)
printf '%s\n' src/terminal/settings.ts src/library/library.ts > "$manifest"
npm run test:isolated -- --manifest "$manifest" src/terminal/menu.ts tests/tui.test.ts -- .build/tests/tui.test.js
```

The runner extracts the committed snapshot with Git and tar, overlays the
listed working files and creates a temporary build and home directory.
When listing files manually, include any uncommitted dependencies. Unlisted
changes, even staged ones, stay out of that build. Runs share installed packages and
browser binaries. Avoid installing dependencies during parallel tests.
Run the [focused local checks](#local-delivery-checks) on the combined worktree before review.

### Local audit

Run `npm run audit:local` for maintenance. It checks tracked working files
for unused TypeScript locals and parameters, JavaScript, TypeScript and
Python lint and formatting, package entry points, script references and
possibly unused direct dependencies. Stage new files before auditing.
Check dependency suggestions manually because computed imports and
complex shell commands can escape static analysis.

The command also checks the lockfile with npm audit. It reports a skip if
the registry is unreachable. Use `npm run audit:local -- --offline` to
avoid network access. No audit runs automatically on push.

For a whole-codebase review, see
[reviewing a snapshot](docs/agents/issue-tracker.md#reviewing-a-snapshot).

### Local delivery checks

Enable the repository pre-push hook with `git config --local core.hooksPath .githooks`.

Run `npm run test:unit` for fast domain, SQLite, recovery and two-terminal
checks. They use temporary homes without launching a browser or media server.
Before integration tests, run the [development preflight](#development-preflight).
For a specific workflow, select a test by name. This example checks a missing source.

```sh
npm run test:focus -- --test-name-pattern='report missing-source' .build/tests/journey.test.js
```

This command builds and typechecks before running the selected test.
Pass a test file without a name filter when the whole file is affected.
A name filter that matches no tests fails the command.
Use `npm run build` to compile without running tests. Keep required [live checks](docs/agents/browser-verification.md)
separate from fixture tests.

PR CI runs the full suite once the review range matches. Wait for both
jobs before merging. `npm test` runs at most two test files at a time.
Within a file, the terminal menu and lesson download suites each run
up to two cases concurrently with separate homes and browser profiles.
The Chromium cache is populated on main and restored by browser revision.
A cache miss falls back to installing the browser.

For a clean-install release check on macOS or Linux, commit the changes
to test and run `npm run verify:install` as a regular user. It checks local
`HEAD`, ignoring uncommitted changes. Have Git, Node.js 24+, npm, Python 3,
yt-dlp, FFmpeg and FFprobe on PATH. Allow internet access for npm and
Chromium downloads, system libraries for sandboxed Chromium, and loopback
access for the synthetic tests. No Skool account is needed.

The verifier clones into temporary storage with a separate home and browser
cache, runs `npm ci` with development dependencies, installs the locked
Chromium and runs `npm test`. It reports the revision, tool versions,
current stage, elapsed seconds and test counts every 15 seconds during
long steps. It removes the workspace on completion or Ctrl+C. A failed
stage, empty suite, skipped or unfinished tests prevent a pass. Repeat
the failing step locally for details. Keep raw output private. This
optional command runs separately from PR CI and live acceptance.

Use `npm run test:delivery` only when a local full run is specifically needed.
A clean local checkout can reuse a successful run for 30
minutes when the Git tree, tool metadata, installed dependencies, compiled
output metadata and test environment match. The result lives under Git's private directory.
Reinstalling tools, changing options or editing files can trigger a fresh run.
The wrapper reports why it ran the suite again, including changed input
categories, without printing environment values. A successful build prunes
obsolete JavaScript in `.build/` before test discovery. Keep that
directory reserved for compiler output.
Use `npm test` for an unconditional run.

After merge and cleanup, run `npm run verify:delivery -- 33 28` with the
PR and expected issue numbers. For maintenance use just the PR number.
This read-only check needs GitHub CLI access. It checks the merge, all closing
issues, removal of the task branch locally and on origin, and a clean
`main` synchronized with the remote. Unrelated branches may remain.

## License

Released under the [MIT License](LICENSE).
