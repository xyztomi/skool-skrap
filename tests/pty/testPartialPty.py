import sys
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/tests/support/testBrowser.js']
base = b'https://www.skool.com/partial/classroom'
exit_menu = b'\x1b[A\r'

for target in (base, base + b'/empty', base + b'/empty?md=late'):
    with terminal(command, timeout=25) as app:
        app.step(b'', b'Chromium disconnected')
        app.step(b'\r', b'Paste')
        app.paste(target, b'Discard URL', closes_prompt=True)
        if target == base:
            app.step(b'\r', b'Continue')
        result = app.step(b'\r', b'Discard URL')
        if target.endswith(b'late'):
            assert b'Lesson ID missing' in result and b'Check saved profile' in result
            assert b'Refresh' not in result
            (Path.home() / 'release').touch()
            assert b'Lesson ready' in app.step(b'\r', b'Discard URL')
            app.step(b'\r', b'Chromium connected')
        else:
            assert b'Incomplete' in result
            assert b'Chromium disconnected' in app.step(b'\x1b', b'Exit')
        app.exit(exit_menu)

with terminal(command, timeout=20) as app:
    app.step(b'', b'Chromium connected')
    app.step(b'\r', b'Paste')
    app.paste(base + b'/reload', b'Discard URL', closes_prompt=True)
    assert b'Check your course access' in app.output and b'Stale' not in app.output
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)

with terminal(command, timeout=25) as app:
    app.step(b'', b'Chromium connected')
    app.step(b'\r', b'Paste')
    app.paste(base + b'/shell', b'Discard URL', closes_prompt=True)
    assert b'Sign in with Chromium' in app.output
    app.step(b'\x1b', b'Chromium disconnected')
    app.exit(exit_menu)
