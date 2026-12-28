import os
import sys

from terminalPty import terminal

with terminal([sys.argv[1], '.build/src/cli/tui.js'], columns=32) as app:
    menu = app.step(b'', b'Exit')
    assert b'personal' in menu and b'Chromium disconnected' in menu
    app.step(b'\r', b'Paste')
    base = b'https://www.skool.com/demo/classroom'
    for control in [b'\t', b'\x00', b'\x1b[31m']:
        app.paste(base + b'/abc?md=pri' + control + b'vate', b'Invalid')
    for separator in [b'\n', b'\r', b'\r\n']:
        app.paste(base + b'/abc?md=one' + separator + base + b'/two', b'Invalid')
    for invalid in [
        base + b'/abc?md=one\n' + base + b'/two',
        b'https://private@www.skool.com/demo/classroom',
        b'https://www.skool.com.private/demo/classroom',
        b'http://www.skool.com/demo/classroom',
        base + b'?md=private',
        base + b'/abc?md=a&md=private',
        base + b'/abc/../private',
        base + b'/abc?token=private',
        base + b'/abc#private',
        base + b'/abc ' + base,
        base + b'/abc?md=private\xe2\x80\xae',
    ]:
        app.step(invalid + b'\r', b'Invalid')
    app.paste(base + b'/abc?md=example', b'Back', closes_prompt=True)
    app.step(b'\x1b', b'Exit')
    app.step(b'\r', b'Lesson link kept')
    app.step(b'\x1b[B' * 2 + b'\r', b'Paste')
    app.submit_or_cancel(b'\x1b', b'Lesson link kept')
    app.step(b'\x1b[B' * 2 + b'\r', b'Paste')
    app.submit_or_cancel(base + b'/course-2/\r', b'Course link kept')
    app.step(b'\x1b[B' * 2 + b'\r', b'Paste')
    app.submit_or_cancel(base + b'/\r', b'Classroom link kept')
    app.step(b'\x1b', b'Exit')
    labels = [b'Download from URL', b'My Library', b'Resume Downloads', b'Profiles', b'Settings', b'Exit']
    positions = [menu.index(label) for label in labels]
    assert positions == sorted(positions)
    for index, message in enumerate([b'Library is empty', b'No downloads', b'Active profile', b'Best available'], 1):
        app.step(b'\x1b[B' * index + b'\r', message)
        app.step(b'\x1b', b'Exit')
    app.step(b'\r', b'Discard URL')
    app.step(b'\x1b[A\r', b'Exit')
    app.step(b'\r', b'Paste')
    app.submit_or_cancel(b'private\x03', b'Exit')
    app.exit(b'\x1b[A\r')
    assert b'Goodbye' in app.output
    assert b'example' not in app.output and b'private' not in app.output

# A narrow terminal keeps the account and connection on separate rows.

os.environ.pop('NO_COLOR', None)
os.environ['FORCE_COLOR'] = '1'
with terminal([sys.argv[1], '.build/src/cli/tui.js'], columns=32) as app:
    menu = app.step(b'', b'Exit')
    assert b'\x1b[36mSkool Skrap' in menu and b'\x1b[33mChromium disconnected' in menu
    assert b'\n' in menu.split(b'personal')[1].split(b'Chromium')[0]
    app.exit(b'\x1b[A\r')
