import sys

from terminalPty import terminal

command = [sys.argv[1], '.build/tests/support/testBrowser.js']
classroom = b'https://www.skool.com/tiles/classroom'
exit_menu = b'\x1b[A\r'

with terminal(command, timeout=25) as app:
    app.step(b'', b'Chromium disconnected')
    app.step(b'\r', b'Paste')
    app.paste(classroom, b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    choices = app.step(b'\r', b'Discard URL')
    assert b'1 confirmed' in choices and b'Synthetic basics' in choices
    outline = app.step(b'\r', b'Discard URL')
    assert b'Check saved profile' not in outline
    assert b'0 selected' in outline
    assert outline.index(b'1. Introduction') < outline.index(b'2. Conclusion')
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)

with terminal(command, timeout=25) as app:
    app.step(b'', b'Chromium connected')
    app.step(b'\r', b'Paste')
    app.paste(classroom, b'Discard URL', closes_prompt=True)
    assert b'1 confirmed' in app.output and b'Synthetic basics' in app.output
    assert b'Continue' not in app.output
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)
