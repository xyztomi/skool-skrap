import os
import sys
import time
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/tests/support/testBrowser.js']
down = b'\x1b[B'
exit_menu = b'\x1b[A\r'
os.environ.pop('NO_COLOR', None)
os.environ['FORCE_COLOR'] = '1'

with terminal(command, columns=120, timeout=25, controlling=True) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(b'https://www.skool.com/demo/classroom/abc?md=privateVideo', b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    app.step(b'\r', b'Discard URL')
    screen = app.screen()
    assert b'\x1b[36mLesson ready' in app.output
    for label in [
        'Lesson ready',
        'personal',
        '1 selected',
        'Course',
        'Lesson 6',
        'Quality',
        'Save to',
        'Download lesson',
    ]:
        assert any(label in line for line in screen), f'Missing visible field: {label}'

    app.step(down * 2 + b'\r', b'Apply once')
    app.open_quality()
    app.step(down * 2 + b'\r', b'Apply once')
    app.step(down + b'\r', b'Destination folder')
    app.step(b'~/One run\r', b'Apply once')
    app.step(down * 2 + b'\r', b'Discard URL')
    app.step(down + b'\r', b'Part 1')
    progress_row = None
    for _ in range(3):
        app.step(b'', b'%', heading=b'Part 1')
        screen = app.screen()
        rows = [index for index, line in enumerate(screen) if 'Part 1' in line]
        assert len(rows) == 1 and '%' in screen[rows[0]]
        assert progress_row is None or rows[0] == progress_row
        progress_row = rows[0]
        assert 'Lesson 1/1' in screen[progress_row - 1]

    stopped = app.step(b'\x03', b'Exit')
    assert b'Download cancelled' in stopped and b'Remaining 1' in stopped
    assert b'Video saved' not in stopped
    assert not any('Part 1' in line for line in app.screen())
    assert not list((Path.home() / 'One run').iterdir())
    app.exit(exit_menu)

with terminal(command, columns=120) as app:
    app.step(b'', b'Exit')
    library = app.step(down + b'\r', b'Open and refresh')
    assert b'Completed 0' in library and b'Failed 0' in library and b'Remaining 1' in library
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)

# Stop the resumed selection again during transfer, then switch profiles.
with terminal([*command, '--diagnostic'], columns=120, controlling=True, timeout=20) as app:
    app.step(b'', b'Exit')
    app.step(down * 2 + b'\r', b'Back', heading=b'Unfinished downloads')
    review = app.step(b'\r', b'Back')
    assert b'Resume selection' in review and b'720p max' in review and bytes(Path.home() / 'One run') in review
    diagnostic = 'Diagnostic · Progress · Part 1 · fragments'
    app.step(b'\r', 'Part 1 · 0%'.encode(), heading=diagnostic.encode())
    stopped = app.step(b'\x03', b'Exit')
    assert b'Download cancelled' in stopped and b'Remaining 1' in stopped
    screen = app.screen()
    assert any(line.startswith('Diagnostic · Cancellation requested') for line in screen)
    assert any(line.startswith(diagnostic) for line in screen)
    assert not any('Part 1' in line and not line.startswith(diagnostic) for line in screen)
    app.exit(exit_menu)

with terminal(command, columns=120, controlling=True, timeout=20) as app:
    app.step(b'', b'Exit')
    app.step(down * 2 + b'\r', b'Back', heading=b'Unfinished downloads')
    app.step(b'\r', b'Back', heading=b'Resume selection')
    stall = Path.home() / 'stall'
    stall.touch()
    app.step(b'\r', b'Fixture closing')
    app.deadline = time.monotonic() + 4
    stopped = app.step(b'\x03', b'Exit')
    assert b'Download cancelled' in stopped and b'Remaining 1' in stopped
    app.exit(exit_menu)
    stall.unlink()

# Switching from a second terminal pauses an in-flight transfer. Its old
# progress must never be published into the selected profile.
with terminal(command, columns=120, controlling=True, timeout=20) as app:
    app.step(b'', b'Exit')
    app.step(down * 2 + b'\r', b'Back', heading=b'Unfinished downloads')
    app.step(b'\r', b'Back', heading=b'Resume selection')
    app.step(b'\r', b'Part 1')
    with terminal(command, columns=120) as peer:
        peer.step(b'', b'Exit')
        busy = peer.step(down * 2 + b'\r', b'Exit', heading=b'Another terminal')
        assert b'Unfinished downloads' not in busy
        peer.step(down * 3 + b'\r', b'Create profile')
        peer.step(down * 2 + b'\r', b'Profile name')
        peer.step(b'work\r', b'Exit', heading=b'Chromium disconnected')
        peer.exit(exit_menu)
    app.deadline = time.monotonic() + 5
    switched = app.step(b'', b'Exit', heading=b'Skool Skrap')
    assert b'work' in switched and b'Part 1' not in switched
    assert not list((Path.home() / 'One run').rglob('*.mp4'))
    empty = app.step(down * 2 + b'\r', b'Back')
    assert b'No downloads to resume' in empty and b'Lesson 6' not in empty
    app.step(b'\r', b'Exit')
    app.step(down * 3 + b'\r', b'Switch to personal')
    app.step(down * 3 + b'\r', b'Exit')
    queue = app.step(down * 2 + b'\r', b'Back', heading=b'Unfinished downloads')
    assert b'Remaining 1' in queue and b'Completed 0' in queue
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)
