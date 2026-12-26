# Use the Firefox companion for classroom discovery

The original Playwright plan required a separate Chromium sign-in. A user with an active Firefox session should be able to use it without signing in again or transferring credentials. Use a Firefox extension to inspect the active Skool tab on demand, keeping authentication inside Firefox.

## Prototype evidence

In the live Firefox trial, the companion recognized a classroom, the open course title, and the selected lesson. Some cards lacked recognizable course links, so the reported card count is an estimate. The automated tests in commit `ddfb8d6` use simulated page content and extension APIs.

Playwright remains useful for isolated tests. Its experimental session CLI demonstrated profile isolation and persistence with fixtures. Live Skool sign-in through Chromium remains unverified.

## Consequences

Discovery depends on the user opening a page in Firefox. The prototype reads visible page content and does not communicate with the terminal app. Complete lesson enumeration, the local connection to the terminal app, and download recovery remain unvalidated. Keep those requirements separate from the live detection result.
