# Skool Skrap

Automates collecting hidden lesson stream URLs from a Skool classroom page and downloads the associated HLS media.

## Prerequisites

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
- If Skool updates the DOM, adjust selectors near `expandAllCourseSets` in `main.js`.
- Protect `cookie.json` and `stream-links.json`; both can reveal private course details.

## Troubleshooting

- **No items found**: confirm the cookie is still valid and the course page is accessible.
- **Puppeteer launch issues**: install a system Chrome/Chromium or allow the bundled browser to download.
- **yt-dlp errors**: update to the latest `yt-dlp` release.
