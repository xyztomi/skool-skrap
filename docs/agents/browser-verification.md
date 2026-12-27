# Browser verification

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

Run the affected files with `npm run test:focus --`. Browser checks live in
`.build/session.test.js`, `.build/loading.test.js`, `.build/cards.test.js`
and `.build/inspectCli.test.js`. The selection journey in `.build/tui.test.js`
uses 32-byte terminal reads to expose partial menu redraws. Wait for a
control unique to the new menu before sending input.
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
