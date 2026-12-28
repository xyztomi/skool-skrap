import sys
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/tests/support/testBrowser.js']
down = b'\x1b[B'
exit_menu = b'\x1b[A\r'
course = b'https://www.skool.com/demo/classroom/batch'
home = Path.home()
section = home / 'Downloads' / 'demo' / 'Sample course' / '01 - Basics'
first = section / '01 - Intro_One.mp4'
second = section / '02 - Broken.mp4'
last = section / '05 - Intro_One.mp4'
attempts = home / 'attempts'


def resume(app, action, status, marker=b'Exit'):
    listing = app.step(down * 2 + b'\r', b'Back')
    assert b'Unfinished downloads' in listing and b'Sample course' in listing
    assert status in listing
    options = app.step(b'\r', b'Back', heading=b'Resume selection')
    assert action in options.removeprefix(b'Resume selection')
    return app.step(b'\r', marker)


slow = home / 'slow'
slow.touch()
with terminal(command, columns=180, controlling=True, timeout=35) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(course, b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    app.step(b'\r', b'Discard URL')
    for count, index in enumerate([3, 4, 7], 1):
        app.step(down * index + b'\r', b'Discard URL', heading=f'{count} selected'.encode())
    app.step(b'\r', b'Edit selection')
    app.step(down + b'\r', b'Part 1', heading=b'Lesson 2/3')
    stopped = app.step(b'\x03', b'Exit')
    assert b'Download cancelled' in stopped and b'Remaining 2' in stopped
    assert list(section.iterdir()) == [first]
    saved = first.read_bytes()
    app.exit(exit_menu)

slow.unlink()
finished = ['first', 'broken', 'broken', 'last']
with terminal(command, columns=180, timeout=45) as app:
    app.step(b'', b'Exit')
    # An expired grant should retry the interrupted lesson in this same run.
    (home / 'expire-batch').touch()
    resume(app, b'Resume', b'Remaining 2', b'Sign in with Chromium')
    app.step(b'\r', b'Continue')
    (home / 'expire-last').touch()
    app.step(b'\r', b'Sign in with Chromium', heading=b'Lesson 3/3')
    app.step(b'\r', b'Continue')
    (home / 'expire-last').unlink()
    result = app.step(b'\r', b'Exit')
    (home / 'expire-batch').unlink()
    assert b'Completed 3' in result and b'Remaining 0' in result
    assert first.read_bytes() == saved
    assert set(section.iterdir()) == {first, second, last}
    assert attempts.read_text().splitlines() == finished

    app.step(b'\r', b'Paste')
    app.paste(course, b'Discard URL', closes_prompt=True)
    assert b'3 selected' in app.step(b'\r', b'Edit selection')
    repeat = app.step(down + b'\r', b'Exit')
    assert b'Completed 3' in repeat and b'Remaining 0' in repeat
    assert set(section.iterdir()) == {first, second, last}
    assert attempts.read_text().splitlines() == finished
    app.exit(exit_menu)

# A same-size substitution must be detected, and the user's replacement must survive.
damaged = bytes(second.stat().st_size)
second.write_bytes(damaged)
unavailable = home / 'unavailable'
unavailable.touch()
with terminal([*command, '--diagnostic'], columns=180, controlling=True, timeout=25) as app:
    app.step(b'', b'Exit')
    resume(app, b'Resume', b'Remaining 1', b'Attempt 2/3')
    stopped = app.step(b'\x03', b'Exit')
    assert b'Cancellation requested' in stopped and b'Terminal control restored' in stopped
    assert b'Remaining 1' in stopped and b'Attempt 3/3' not in stopped
    finished.append('broken')
    assert attempts.read_text().splitlines() == finished
    app.exit(exit_menu)

with terminal(command, columns=180, timeout=35) as app:
    app.step(b'', b'Exit')
    resume(app, b'Resume', b'Remaining 1', b'Attempt 2/3')
    (home / '.skool-skrap' / 'chromium-personal').write_text('replacement')
    cancelled = app.step(b'', b'Exit')
    assert b'Download cancelled' in cancelled and b'Remaining 1' in cancelled
    finished.append('broken')
    assert attempts.read_text().splitlines() == finished
    app.exit(exit_menu)

with terminal(command, columns=180, timeout=35) as app:
    app.step(b'', b'Exit')
    failed = resume(app, b'Resume', b'Remaining 1')
    assert b'Attempt 2/3' in failed and b'Attempt 3/3' in failed and b'Failed 1' in failed
    assert attempts.read_text().splitlines() == finished + ['broken'] * 3
    app.exit(exit_menu)

unavailable.unlink()
with terminal(command, columns=180, timeout=20) as app:
    app.step(b'', b'Exit')
    retried = resume(app, b'Retry Failed', b'Failed 1')
    assert b'Video saved' in retried and b'Failed 0' in retried
    assert second.read_bytes() == damaged and first.read_bytes() == saved
    restored = section / '02 - Broken (2).mp4'
    assert restored.read_bytes() != damaged
    assert set(section.iterdir()) == {first, second, restored, last}
    assert attempts.read_text().splitlines() == finished + ['broken'] * 4
    app.exit(exit_menu)

with terminal(command, columns=180, timeout=25) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(course + b'?md=unknown', b'Discard URL', closes_prompt=True)
    assert b'Unresolved 1' in app.step(down + b'\r', b'Exit')
    (home / 'release').touch()
    refreshed = resume(app, b'Refresh', b'Unresolved 1')
    assert b'Video saved' in refreshed and b'Unresolved 0' in refreshed
    assert (section / '03 - Unknown.mp4').is_file()
    assert attempts.read_text().splitlines() == finished + ['broken'] * 4 + ['unknown']
    app.exit(exit_menu)

last.unlink()
with terminal(command, columns=180, timeout=25) as app:
    app.step(b'', b'Exit')
    repaired = resume(app, b'Resume', b'Remaining 1')
    assert b'Completed 3' in repaired and last.is_file()
    assert first.read_bytes() == saved
    assert attempts.read_text().splitlines() == finished + ['broken'] * 4 + ['unknown', 'last']
    app.exit(exit_menu)

# Reconnect through the course even though the first missing lesson now denies access.
restored.unlink()
last.unlink()
(home / 'deny-broken').touch()
with terminal(command, columns=180, timeout=25) as app:
    app.step(b'', b'Exit')
    app.step(down * 3 + b'\r', b'Disconnect Chromium')
    app.step(down + b'\r', b'Exit', heading=b'Chromium disconnected')
    app.step(down * 2 + b'\r', b'Back', heading=b'Unfinished downloads')
    app.step(b'\r', b'Back', heading=b'Resume selection')
    app.step(b'\r', b'Check saved profile')
    result = app.step(b'\r', b'Exit')
    assert b'Check your course access' in result and b'Unresolved 1' in result
    assert b'Completed 2' in result and first.read_bytes() == saved and last.is_file()
    assert attempts.read_text().splitlines() == finished + ['broken'] * 4 + ['unknown', 'last', 'last']
    app.exit(exit_menu)
