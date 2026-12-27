# Skool Skrap

## Terminal menu preview

Use Node.js 24+ and run the following from the repository root.

```sh
npm ci
npx patchright install chromium
npm run tui
```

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

**Chromium connected** indicates permission to reuse a profile. If sign-in
expires, the terminal keeps the link and offers sign-in again. **Profiles →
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
Keep the library and terminal output private. This preview stops before
[video downloads](https://github.com/xyztomi/skool-skrap/issues/8).

To check a saved target headlessly, run `npm run inspect -- classroom`,
`npm run inspect -- course` or `npm run inspect -- lesson`. See
[browser verification](docs/agents/browser-verification.md) for choosing
a saved item by index and interpreting the counts.

For a live check, paste an authorized private course link and compare the
section order and lesson rows with the visible outline in Skool. Restart
`npm run tui` and reopen the course from **My Library** to check profile
reuse. Report only the outcome.

### Diagnose a page check

Run `npm run tui -- --diagnostic` and repeat the check. Share only the
lines beginning with **Diagnostic**. They report launch, target match,
visible heading and sidebar, distinct visible lesson links in the menu and the check outcome.
These lines omit URLs, account and lesson identifiers, titles and cookies.
A visible row count does not establish the full course size. The normal
menu still shows your local profile name.

## Original scraper

Automates collecting hidden lesson stream URLs from a Skool classroom page and downloads the associated HLS media.

```
├── main.js              # CLI entry point (invokes src/index.js)
├── src/
│   ├── config.js        # Central configuration for URLs and paths
│   ├── cookies.js       # Cookie normalization helpers
│   ├── menu.js          # Logic to expand hidden course menu sections
│   ├── playback.js      # Utilities to trigger video playback
│   ├── puppeteer.js     # Puppeteer instance with plugins applied
│   ├── scrapeCourse.js  # Collects course structure metadata
│   ├── streams.js       # Captures HLS stream URLs for each lesson
│   └── utils/
│       └── delay.js     # Shared delay helper
├── download-streams.sh  # Downloads HLS streams via yt-dlp
└── stream-links.json    # Generated output (ignored if absent)
```

## Check one permitted video locally

Use Node.js 24 or newer and run `npm ci`. Install yt-dlp and FFmpeg (including
libx264 for conversion) on PATH. The full `npm test` suite also uses these tools
with generated video and a loopback server.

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

The check requests the best available video and audio, copies compatible streams
into MP4 and falls back to encoding if necessary. It decodes the result before
saving `video.mp4`. Use a writable local folder that supports hard links and
has room for both the download and the processed file. Existing files are never
replaced.

## V2 session proof of concept

The TypeScript CLI under `v2/` runs separately from the original scraper. Use Node.js 24 or newer for development. From the repository root, run `npm ci` and `npx patchright install chromium` once. Run `npm test` to compile and exercise isolated profiles against simulated responses.

Choose a private classroom or course you can access. Classroom links end in `/classroom`. Replace the example URL with its classroom link.

```sh
COURSE='https://www.skool.com/example/classroom/abc123'
npm run session -- login personal "$COURSE"
npm run session -- list
npm run session -- check personal "$COURSE"
```

Sign in through the dedicated Chromium window, open the course, leave the window open and press Enter in your terminal. The tool closes Chromium and reopens the profile headlessly. Repeat `check` from another terminal session to verify persistence. Use another name for a second profile. Names start with a lowercase letter or digit and may contain lowercase letters, digits, hyphens and underscores (40 characters maximum).

- `classroom-visible` means the classroom showed a link to a course. Empty classrooms may return `unverified`.
- `course-visible` means the requested page showed a course title. A public course cannot establish that a login persisted.
- `login-required` means the site indicated a sign-in was needed. Run `login` again for the same profile.
- `access-denied` means the server returned HTTP 403. Check course access.
- `unverified` means the expected course could not be confirmed. The page layout or redirect may have changed.

Only `course-visible` or `classroom-visible` exits successfully for login and check. The proof of concept uses the existing course title selector. It does not enumerate communities or download videos.

Treat `~/.skool-skrap/profiles/` as sensitive. Each directory holds browser data that may grant account access. Use it only for this workflow and never share it. Listing profiles shows directories, including incomplete sign-ins. The CLI leaves the original `cookie.json` untouched.

## Changed-file checks

Run `npm ci` to install Biome. For Python changes, install Ruff on PATH
with `pipx install ruff==0.17.8`. Before review, run `npm run lint:changed`.
It checks JavaScript, TypeScript and Python files changed since the common
ancestor with `origin/main`, including local edits and untracked source files.
Use `npm run lint:changed -- <base>` to compare against another branch or commit.
Both the repository pre-push hook and pull request workflow run these checks.

To format specific files, use `npx biome format --write <file>` for JavaScript
or TypeScript and `ruff format <file>` for Python. Rerun the checks after editing.

## Local delivery checks

Enable the repository pre-push hook with `git config --local core.hooksPath .githooks`.

The hook runs changed-file lint. During development, use focused tests such
as `npm run test:focus -- .build/loading.test.js`. GitHub runs the full suite
after the PR review range matches. Wait for both jobs before merging.

For an optional local full run, use `npm run test:delivery`.
A clean local checkout can reuse a successful run for 30
minutes when the Git tree, tool metadata, installed dependencies, compiled
output metadata and test environment match. The result lives under Git's private directory.
Reinstalling tools, changing options or editing files can trigger a fresh run.
The wrapper reports why it ran the suite again, including changed input
categories, without printing environment values. A successful build prunes
obsolete top-level JavaScript in `.build/` before test discovery. Keep that
directory reserved for compiler output.
Use `npm test` for an unconditional run.

After merge and cleanup, run `npm run verify:delivery -- 33 28` with the
PR and expected issue numbers. For maintenance use just the PR number.
This read-only check needs GitHub CLI access. It checks the merge, all closing
issues, removal of the task branch locally and on origin, and a clean
`main` synchronized with the remote. Unrelated branches may remain.

## Original scraper prerequisites

- Node.js 18 or newer
- npm (bundled with Node.js)
- A valid Skool session cookie exported to `cookie.json`
- `jq` and `yt-dlp` available on the `PATH` for the download step

## Installation

```bash
npm install
```

## Prepare Cookies

1. Authenticated in Chrome, export the relevant Skool cookies.
2. Convert or clean the export as needed and save the result to `cookie.json` in this directory.
3. Do **not** commit or share the cookie file; it grants access to your Skool account.

## Collect Stream Links

The scraper opens each section, reveals hidden lesson links, and captures stream URLs.

```bash
node main.js
```

Outputs:

- `stream-links.json` – list of lesson titles, page URLs, and discovered stream URLs

## Download Videos

Once `stream-links.json` exists, download the video streams with:

```bash
./download-streams.sh
```

Downloads are saved under `downloads/<course-name>/` with sanitized filenames.

## Tips

- Remove `downloads/` or individual files to force a fresh download.
- If Skool updates the DOM, adjust selectors under `src/menu.js` or `src/scrapeCourse.js`.
- Protect `cookie.json` and `stream-links.json`; both can reveal private course details.

## Troubleshooting

- **No items found**: confirm the cookie is still valid and the course page is accessible.
- **Puppeteer launch issues**: install a system Chrome/Chromium or allow the bundled browser to download.
- **yt-dlp errors**: update to the latest `yt-dlp` release.

## License

Released under the [MIT License](LICENSE).
