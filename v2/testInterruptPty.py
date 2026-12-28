import os
import sys
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/testBrowser.js']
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
    assert not list((Path.home() / 'Downloads').iterdir())
    app.exit(exit_menu)

with terminal(command, columns=120) as app:
    app.step(b'', b'Exit')
    library = app.step(down + b'\r', b'Open and refresh')
    assert b'Completed 0' in library and b'Failed 0' in library and b'Remaining 1' in library
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)
