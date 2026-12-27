# Start downloads from a Skool URL in the terminal

The [v2 spec](https://github.com/xyztomi/skool-skrap/issues/1) makes the terminal the entry point for discovery, selection and download. This supersedes the per-send interaction and discovery-only message limit in [ADR-0006](0006-local-pairing.md). Preserve the profile and sign-in boundary in [ADR-0005](0005-firefox-companion.md).

## Normal use

After one-time authorization, launch the TUI, choose **Download from URL** and paste a Skool link. A lesson goes directly to review. A course opens an ordered selection. A classroom offers confirmed courses. Show the profile, scope, destination and quality together before one confirmation. Remember defaults. Let the learner return to My Library, Resume Downloads, Profiles or Settings from the same menu.

Use [Clack](https://github.com/bombshell-dev/clack/tree/main/packages/prompts) for keyboard prompts, grouped selection and progress on Node.js 24+. Keep the terminal UI separate from browser messages, SQLite and media processing. Existing sharing and media commands remain development checks during migration.

## Browser and media

Reconnect to the authorized Firefox profile automatically. Bind requests to a profile, task, tab and target. Reject unrelated, stale or ambiguous results. Handle sign-in in Firefox. The learner should never have to send each page, inspect network traffic, edit a mapping file or provide a media URL.

Discover permitted media for the requested lesson automatically. Keep transient source references private and out of persistent storage, logs and command arguments. Keep Skool credentials inside Firefox. If no supported source can be linked to the lesson, leave it unresolved. Only explicit evidence can establish that a lesson has no video.

## Verification

Start with a fresh library and a pasted URL. Use simulated Firefox and local HLS to verify that the saved video plays with the source offline. Check interruption, restart and a second run without duplicate transfers. Record live Firefox and permitted playback evidence separately. The pairing trial and standalone media checks each prove only part of the workflow.
