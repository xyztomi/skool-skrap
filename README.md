# Skool Skrap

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

## Firefox companion preview

In Firefox 142 or newer, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `firefox/manifest.json` from this repository or the ZIP built by `npm run package:firefox`. Firefox removes the temporary add-on on restart.

Open a classroom in your signed-in Firefox profile. From the extensions menu, choose **Skool Classroom Companion**. The popup checks the active page on demand and counts distinct visible course links for that community. When links are absent, the popup uses classroom navigation and visible covers to estimate possible course cards. Open a course to check its title. Use **Check again** after loading finishes.

The count may include locked courses or omit content that has not loaded yet. Detection confirms page structure only. The extension does not access cookies, persist data, or communicate with the CLI. The automated popup test uses simulated Firefox APIs on local fixtures.

## V2 session proof of concept

The TypeScript CLI under `v2/` runs separately from the original scraper. Use Node.js 24 or newer for development. From the repository root, run `npm ci` and `npx playwright install chromium` once. Run `npm test` to compile and exercise isolated profiles against simulated responses.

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
