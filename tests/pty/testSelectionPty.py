import sys
from functools import partial
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/tests/support/testBrowser.js']
down = b'\x1b[B'
exit_menu = b'\x1b[A\r'
base = b'https://www.skool.com/demo/classroom'

# Split menus across reads so a stale prompt can arrive after the next key.
selection_terminal = partial(terminal, timeout=25, read_size=32)

with selection_terminal(command) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(base, b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    choices = app.step(b'\r', b'Discard URL')
    assert b'1 confirmed' in choices and b'1 estimated' in choices
    outline = app.step(b'\r', b'Discard URL')
    assert b'0 selected' in outline
    assert b'Basics' in outline
    assert b'Unresolved ID' in outline
    assert b'Incomplete' in outline and b'Refresh' in outline
    app.step(down * 3 + b'\r', b'1 selected')
    app.step(down * 2 + b'\r', b'0 selected')
    app.step(down + b'\r', b'2 selected')
    # Discard URL also appears in the previous menu, which may still be drawing.
    review = app.step(b'\r', b'Edit selection')
    assert b'Best available' in review and bytes(Path.home() / 'Downloads') in review
    assert review.index(b'1. Welcome') < review.index(b'2. Finale')
    app.step(b'\r', b'Exit')
    app.step(b'\r', b'Checking Chromium')
    app.step(b'\x1b', b'Check cancelled')
    app.step(down + b'\r', b'Paste')
    start = len(app.output)
    app.paste(base + b'/collapsed?md=second', b'Discard URL', closes_prompt=True)
    assert b'2. Welcome' in app.output[start:] and b'1. Welcome' not in app.output[start:]
    app.step(b'\r', b'Exit')
    app.exit(exit_menu)

(Path.home() / 'changed').touch()
with selection_terminal(command) as app:
    app.step(b'', b'Exit')
    app.step(down + b'\r', b'Open and refresh')
    app.step(down + b'\r', b'2 selected')
    review = app.step(b'\r', b'Edit selection')
    assert review.index(b'1. Updated') < review.index(b'2. Welcome')
    marker = Path.home() / 'missing'
    marker.touch()
    app.step(down * 4 + b'\r', b'Checking Chromium')
    changed = app.step(b'', b'Discard URL')
    assert b'Remove missing lesson' in changed and b'example' in changed and b'end' in changed
    app.step(down * 3 + b'\r', b'1 saved lesson missing')
    marker.unlink()
    app.step(down * 4 + b'\r', b'1 selected')
    app.step(b'\r', b'Edit selection')
    app.step(b'\r', b'Exit')
    app.exit(exit_menu)

with selection_terminal(command) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(base + b'/abc?md=moved', b'Discard URL', closes_prompt=True)
    assert b'different page' in app.output
    app.step(b'\r', b'Exit')
    app.step(down + b'\r', b'Open and refresh')
    app.step(down * 2 + b'\r', b'0 selected')
    app.step(b'\x1b', b'Exit')
    entries = app.step(down + b'\r', b'Back')
    assert b'Welcome' in entries
    lesson = app.step(down * 3 + b'\r', b'Discard URL')
    assert b'2. Welcome' in lesson and b'1 selected' in lesson
    # Discarding the library lesson should leave the unrelated pasted URL intact.
    app.step(b'\x1b[A\r', b'Exit')
    assert b'different page' in app.step(b'\r', b'Discard URL')
    app.step(b'\r', b'Exit')
    app.exit(exit_menu)

with selection_terminal(command) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(base + b'/accordion', b'Discard URL', closes_prompt=True)
    app.step(down + b'\r', b'2 selected')
    review = app.step(b'\r', b'Edit selection')
    assert review.index(b'1. First') < review.index(b'2. Last')
    app.step(b'\r', b'Exit')
    app.exit(exit_menu)

# A different selected profile starts with its own grant, library and draft.
with selection_terminal(command) as app:
    app.step(b'', b'Exit')
    app.step(down * 3 + b'\r', b'Create profile')
    app.step(down * 2 + b'\r', b'Profile name')
    menu = app.step(b'work\r', b'Exit')
    assert b'work' in menu and b'Chromium disconnected' in menu
    app.step(down + b'\r', b'Library is empty')
    app.step(b'\x1b', b'Exit')
    app.step(down * 3 + b'\r', b'Connect Chromium')
    app.step(down + b'\r', b'Paste')
    app.paste(base + b'/abc', b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    app.step(b'\r', b'Exit', heading=b'Chromium connected')
    assert b'0 selected' in app.step(b'\r', b'Discard URL')
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)
