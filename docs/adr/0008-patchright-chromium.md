# Run the TUI browser through Patchright

The learner chose [Patchright](https://github.com/Kaliiiiiiiiii-Vinyzu/patchright)
for #29. Chromium is the sole browser for discovery and automated layout
verification. Each task owns a dedicated context. Interactive sign-in happens
once per profile. Keep URL validation, the private profile, the local library
and authorized media checks in place.

## Connection

Use the Node package `patchright` for all TUI browser work. Keep sign-in
inside Chromium. After the learner chooses Continue, close the visible
context and check the original target headlessly in the same private
profile. If verification failed after sign-in, let the learner
explicitly recheck the saved browser profile without repeating sign-in.
A successful check grants automatic reuse. A grant identifies an
authorization, never a cookie. Verify access again for each request.
Disconnect revokes automatic reuse and leaves local browser data and the
library intact. Keep this directory separate from the session CLI and the
learner's daily browser.

Each task owns its page and context. Reject changed lesson IDs and origins,
discard stale results and close on cancellation. Respect access denial.
Readiness requires the requested URL and a visible course title,
classroom course link or matching lesson link inside the course menu. It does not establish the identity of a selected lesson.

## Follow-up work

Use the task page for #30 discovery and #31 permitted media attribution.
Keep network observations inside the active task. Exercise #8 with isolated
Chromium and local media. For #12 isolate tasks, settings and files by local
profile. For #13 verify installation, login and headless reuse after restart
on a clean machine.

Verify #29 with synthetic browser routes, two profiles and a terminal
restart. Separately verify a private course after restarting the TUI with
a real sign-in. Never record the link or credentials.
