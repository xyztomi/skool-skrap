# Browser verification

## Patchright Chromium

Use Node.js 24+ from the repository root. Install dependencies with `npm ci`,
then run `npx patchright install chromium`. Run `npm test`
with isolated browser and loopback access. Use `npm run test:media` for media.

Before changing site-facing behavior, load the real target in headless
Patchright Chromium using the TUI's authorized dedicated profile. Follow
the [profile and access checks](../adr/0008-patchright-chromium.md).
Walk through the affected interaction and inspect the rendered HTML and
visible elements in memory at each relevant step. Record only sanitized
structural observations and counts. Never save or print raw private HTML.

After the change, repeat the same live steps headlessly and verify the
expected behavior. If access is unavailable or denied, report the blocked
check. Ask for the **Diagnostic** lines from `npm run tui -- --diagnostic`
if useful. Keep live verification pending until completed or explicitly
deferred.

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

Run `npm run test:focus -- .build/session.test.js .build/loading.test.js .build/cards.test.js .build/tui.test.js`.
Exercise changed layouts in isolated Patchright Chromium using synthetic
fixtures in CI.
Keep private links, account data, raw HTML and transcripts out of reports.
A count is evidence of rendered rows only. Verify discovery order and
completeness separately.

## Legacy Puppeteer

Node.js 18+ runs the original scraper. Check edited scripts with
`node --check` or `bash -n`. For an authorized manual scrape, verify
`TARGET_URL` and a root-level `cookie.json`. Running `npm start` or
`npm run scrape` replaces `stream-links.json` on success. Compare counts
and titles with the menu and confirm a known video has nonempty streams.
The separate `bash download-streams.sh` requires jq and yt-dlp and writes
under `downloads/`.
