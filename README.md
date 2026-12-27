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
course. Estimated cards have no confirmed link. In a course, use the arrows
and Enter to toggle the visible course, a section or one lesson. Choose
**Review selection** to check the count and order. Missing IDs and collapsed
or loading sections can leave gaps. Choose **Refresh** to check again.

**My Library** reopens saved items through Chromium. Course choices are saved
per profile as you edit them. A pasted lesson leaves that course draft intact.
Keep the library and terminal output private. This preview stops before
[video downloads](https://github.com/xyztomi/skool-skrap/issues/8).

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
command arguments and shell history. No Firefox pairing or Skool session is needed.

The check requests the best available video and audio, copies compatible streams
into MP4 and falls back to encoding if necessary. It decodes the result before
saving `video.mp4`. Use a writable local folder that supports hard links and
has room for both the download and the processed file. Existing files are never
replaced.

## Historical Firefox companion preview

In Firefox 142 or newer, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `firefox/manifest.json` from this repository or the ZIP built by `npm run package:firefox`. Firefox removes the temporary add-on on restart.

Open a classroom in your signed-in Firefox profile. From the extensions menu, choose **Skool Classroom Companion**. The popup checks the active page on demand and counts distinct visible course links for that community. The popup uses classroom navigation and visible covers to estimate additional cards without recognizable links. Open a course to check its title. Use **Check again** after loading finishes.

The count may include locked courses or omit content that has not loaded yet. Detection confirms page structure only. It cannot establish sign-in or download permission.

### Share a diagnostic sample

If a course outline looks wrong, open the companion on the course and choose **Copy diagnostic sample**.
If clipboard access fails, copy the selected text in the popup. Inspect the sample before sharing it.
Keep raw page HTML, pairing codes and terminal output private.

The button builds a local HTML sample from the sidebar. It keeps the order, grouping and supported accessibility states.
It replaces text and identifiers with synthetic values and rewrites lesson links to relative paths such as `?md=lesson-1`.
Scripts, media, styles and original URLs are omitted. The sample can reveal the structure and size of the course.
Copying requires no pairing and sends nothing to the terminal.

### Test the companion locally

Use Node.js 24 or newer. Run `npm ci` and `npx playwright install chromium firefox` once.
Run `npm run test:companion` for popup checks, `npm run test:share` for the
sharing terminal or `npm test` for the full suite. The terminal tests need
loopback access. On macOS and Linux, install Python 3 for the pseudo-terminal
checks for menu navigation and scrollback clearing. Windows skips both checks.
Each popup test runs in Chromium and Firefox with separate popup and classroom documents. Popup tests
that send outlines to the terminal also need loopback access.

For a focused run, pass a test name pattern followed by one or more compiled
test files. This command builds once before running both files. Allow isolated
Chromium, Firefox and loopback access for these fixtures. No Skool account is needed.

```sh
npm run test:focus -- --test-name-pattern="mixed classrooms" .build/companion.test.js .build/share.test.js
```

The reduced `v2/fixtures/firefox-flat.html` follows a Firefox classroom menu.
Other fixtures simulate edge cases. Keep only the necessary menu structure
when adding samples. Replace titles, IDs and paths consistently. Omit media,
inline styles with URLs, scripts and private data.

To enable the pre-push hook in a clone without custom hooks, run
`git config --local core.hooksPath .githooks`. It runs [local delivery checks](#local-delivery-checks) for
branch pushes touching application code, fixtures, dependencies or automation.
It tests the current checkout. Push the checked-out branch from a clean tree.

### Compare the outline with an authorized classroom

1. Open a course you can access in Firefox. Select a lesson and open the companion. Compare the visible lessons and section headings with the sidebar in order. For a flat course, expect a single list.
2. Compare the highlighted lesson ID with the address bar’s `md` value. If titles repeat, check that distinct IDs remain separate. Rows without a reliable ID should say **Unresolved**.
3. Collapse a section and reopen the popup. Check for a collapsed or empty section warning. Expand it in the classroom, wait for loading to finish, then reopen the popup or choose **Check again**. Verify the newly visible lessons and check for duplicates.

The companion includes the displayed outline when you send a course. A selected lesson, classroom card count or visible list cannot confirm that every lesson has loaded. Record discrepancies without private URLs, titles or IDs.

### Share a page with the terminal

Use Node.js 24 or newer and run `npm ci` once. To check pairing manually with an authorized lesson, follow these steps.

1. Run `npm run share -- personal` and copy the entire code beginning with `personal:`. Use your own lowercase profile name as needed. This name identifies the receiving terminal. Firefox still manages sign-in, so check that you opened the intended Firefox profile.
2. Open a lesson in Firefox and open the companion. Paste the code. Verify the community, course, lesson, source identifiers and **Send to personal** button. Choose **Cancel** and check that nothing appeared in the terminal.
3. Paste the code again and choose **Send to personal**. Compare the terminal summary with the active lesson. Titles inferred from page layout are estimates. Missing titles remain unconfirmed. A classroom alone has no selected course or lesson.
4. Type `r` and press Enter for a fresh code. The previous code should fail. Type `q` and press Enter to cancel and disconnect. If the popup is missing, reload the temporary add-on as described above. If delivery fails, check the terminal, restart it if necessary and paste a fresh code.

The receiver listens on a random IPv4 loopback port. The code contains the profile, port and a random one-use key. Keep it private and only paste codes from your own terminal. The popup sends a JSON POST to `127.0.0.1` only after Send and a fresh page check. The receiver checks the Firefox extension origin format, key, profile and Skool page fields. The key authorizes the exchange. An extension origin alone cannot identify this add-on.

Only the profile, Skool origin, community slug, course and lesson IDs, detected titles, estimate flag, course outline (IDs, titles, selected lesson, collapsed sections and loading state) and classroom discovery (visible course IDs and any estimated card count) go in the body. The popup omits credentials and never forwards the full URL, cookies, passwords or Skool session tokens. The terminal stores these page records, download selections, profile names and the last selected profile in `~/.skool-skrap/library.sqlite`. Keep this file and terminal output private. Firefox manages sign-in. Pairing codes stay out of SQLite. Automated tests use local fixtures and simulated Firefox APIs.

Run `npm run share` to reopen the last selected profile (initially `personal`). Supplying a name selects or creates that profile. The terminal shows its saved pages on startup and after switching. Enter one command per line.

- `browse` lists the selected profile’s library. Use `browse demo` for one community and `browse demo abc` for course ID `abc`. Sharing again refreshes the classroom list or the course’s latest outline. Separately shared courses remain available when a classroom only shows visual cards.
- Paste `https://www.skool.com/demo/classroom`, append `/abc` for a course or `/abc?md=xyz` for a lesson. Remove other query parameters and fragments. Lookup stays local and does not save the pasted URL. A confirmed link identifies a course. Access remains unverified. For missing details, open or refresh the target in Firefox and share it using a fresh code.
- `create work` creates and selects a profile. Use up to 40 lowercase letters, digits, underscores or hyphens, starting with a letter or digit.
- `list` marks the selected profile with `*`. Use `switch personal` to return to it. Creating or switching cancels the previous code.
- `d` disconnects without deleting records or videos. Use `r` to reconnect and paste the new code into the companion in the intended Firefox profile. Switching in the terminal leaves Firefox unchanged.
- `q` cancels the code and exits.


### Review and save a download selection

Share a course or open a saved one with `browse demo abc`. Enter `review` to see its outline in classroom order. A checkmark (`[x]`) means you selected the lesson for download. Opening a lesson in Firefox does not select it for download.

- `select lesson xyz` adds the lesson with ID `xyz`. Use the ID in brackets to distinguish repeated titles.
- `select section 1` adds the visible lessons under the first numbered section, including nested sections. Check section numbers again after refreshing.
- `select course` adds all visible lessons with IDs, including lessons outside sections. Overlapping choices count once.
- Replace `select` with `deselect` to remove those lessons. `deselect course` clears the entire draft, including missing lessons.

Edits save immediately for this profile and course. No media transfer starts. After restarting, open the course with `browse demo abc` and enter `review` again.

Firefox cannot confirm completeness. For gaps, expand sections, wait for loading to finish, enter `r` and send the course again. Missing choices stay marked until they reappear or you remove them. Review the refreshed outline and select newly visible lessons explicitly.

## V2 session proof of concept

The TypeScript CLI under `v2/` runs separately from the original scraper. Use Node.js 24 or newer for development. From the repository root, run `npm ci`, `npx patchright install chromium` and `npx playwright install chromium firefox` once. Run `npm test` to compile and exercise isolated profiles against simulated responses.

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

Run `npm run test:delivery` from the reviewed branch. The pre-push hook uses
the same command. A clean local checkout can reuse a successful run for 30
minutes when the Git tree, tool metadata, installed dependencies, compiled
output metadata and test environment match. The result lives under Git's private directory.
Reinstalling tools, changing options or editing files can trigger a fresh run.
The wrapper reports why it ran the suite again, including changed input
categories, without printing environment values. A successful build prunes
obsolete top-level JavaScript in `.build/` before test discovery. Keep that
directory reserved for compiler output.
Use `npm test` for an unconditional run. GitHub CI always runs it.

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

1. Authenticated in your browser, export the relevant Skool cookies (Chrome, Firefox, etc.).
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
