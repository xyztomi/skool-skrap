# Browser verification

## Patchright Chromium

Use Node.js 24+ from the repository root. Install dependencies with `npm ci`,
then run `npx patchright install chromium`. For the historical cross-engine
tests also run `npx playwright install chromium firefox`. Run `npm test`
with isolated browser and loopback access. Use `npm run test:media` for media.

Drive the compiled TUI through `v2/tui.test.ts`, `v2/terminalPty.py` and
`v2/testPatchrightPty.py`. Keep synthetic sign-in and routes in
`v2/testBrowser.ts`. Keep the actual URL workflow in production code.

For every live layout failure, reproduce the failure with a sanitized
regression fixture before changing selectors. Reuse a matching fixture or
add a minimal HTML file to `v2/fixtures/`. Replace all content and IDs with
synthetic values. Keep only necessary structure and visibility attributes.
The shared loader in `v2/browserFixtures.ts` enumerates these layouts.
Use course `/demo/classroom/abc` and lesson `example` for positive cases.
Include a negative assertion for a missing lesson. Add narrow denial,
redirect and timing cases in `v2/session.test.ts`. Keep a terminal regression
for failures spanning sign-in and page checks.

Run `npm run test:focus -- .build/session.test.js .build/tui.test.js .build/companion.test.js`.
Exercise changed layouts in isolated Chromium and Firefox. When the existing
fixture lacks the failing structure, ask for the **Diagnostic** lines from
`npm run tui -- --diagnostic`. Ask for the observable difference if needed.
Keep private links, account data, raw HTML and transcripts out of reports.
A count is evidence of rendered rows only. Verify discovery order and
completeness separately.

## Historical Firefox companion

For popup or sharing changes use `v2/companion.test.ts` and `v2/share.test.ts`
with simulated extension APIs, temporary storage and loopback access.
For missing popup structure request only **Copy diagnostic sample** from
the companion. Use this path only for the historical prototype.

## Legacy Puppeteer

Node.js 18+ runs the original scraper. Check edited scripts with
`node --check` or `bash -n`. For an authorized manual scrape, verify
`TARGET_URL` and a root-level `cookie.json`. Running `npm start` or
`npm run scrape` replaces `stream-links.json` on success. Compare counts
and titles with the menu and confirm a known video has nonempty streams.
The separate `bash download-streams.sh` requires jq and yt-dlp and writes
under `downloads/`.
