import os
import sys

from terminalPty import terminal

node = sys.argv[1]
command = [node, '.build/src/cli/tui.js']
down = b'\x1b[B'
settings = down * 4 + b'\r'
exit_menu = b'\x1b[A\r'
home = os.fsencode(os.environ['HOME'])


with terminal(command, columns=180) as app:
    app.step(b'', b'Exit')
    first = app.step(settings, b'Save defaults')
    assert b'Best available' in first and home + b'/Downloads' in first
    choices = app.open_quality()
    assert b'1080p' in choices and b'720p' in choices
    app.step(down * 2 + b'\r', b'Save defaults')
    app.step(down + b'\r', b'Destination folder')
    changed = app.step(b'~/My videos\r', b'Save defaults')
    assert b'720p max' in changed and home + b'/My videos' in changed
    app.step(down * 2 + b'\r', b'Exit')
    app.step(down * 3 + b'\r', b'Create profile')
    app.step(down * 2 + b'\r', b'Profile name')
    app.step(b'../bad\r', b'lowercase')
    app.step(b'\x7f' * 6 + b'personal\r', b'already exists')
    assert b'work' in app.step(b'\x7f' * 8 + b'work\r', b'Exit')
    app.exit(exit_menu)

with terminal(command, columns=180) as app:
    assert b'work' in app.step(b'', b'Exit')
    other = app.step(settings, b'Save defaults')
    assert b'Best available' in other and home + b'/Downloads' in other
    app.step(b'\x1b', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(b'https://www.skool.com/demo/classroom/abc', b'Course link kept', closes_prompt=True)
    app.step(b'\x1b', b'Exit')
    app.step(down * 3 + b'\r', b'Switch to personal')
    assert b'personal' in app.step(down * 3 + b'\r', b'Exit')
    app.step(b'\r', b'Paste')
    app.submit_or_cancel(b'\x1b', b'Exit')
    for name in (b'work', b'personal'):
        app.step(down * 3 + b'\r', b'Switch to ' + name)
        app.step(down * 3 + b'\r', b'Exit')
        if name == b'work':
            app.step(b'\r', b'Course link kept')
            app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)

with terminal(command, columns=180) as app:
    app.step(b'', b'Exit')
    saved = app.step(settings, b'Save defaults')
    assert b'720p max' in saved and home + b'/My videos' in saved
    app.open_quality()
    assert b'480p max' in app.step(down + b'\r', b'Save defaults')
    app.step(b'\x1b', b'Exit')
    restored = app.step(settings, b'Save defaults')
    assert b'720p max' in restored and home + b'/My videos' in restored
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)
