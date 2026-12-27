import os
import subprocess
import sys

from terminalPty import terminal

node = sys.argv[1]
command = [node, '.build/tui.js']
down = b'\x1b[B'
settings = down * 4 + b'\r'
exit_menu = b'\x1b[A\r'
home = os.fsencode(os.environ['HOME'])


def select_profile(name):
    subprocess.run(
        [
            node,
            '-e',
            """
        const library = require('./.build/library').openLibrary()
        library.select(process.argv[1])
        library.close()
    """,
            name,
        ],
        check=True,
    )


with terminal(command, columns=180) as app:
    app.step(b'', b'Exit')
    first = app.step(settings, b'Save defaults')
    assert b'Best available' in first and home + b'/Downloads' in first
    choices = app.step(b'\r', b'480p')
    assert b'1080p' in choices and b'720p' in choices
    app.step(down * 2 + b'\r', b'Save defaults')
    app.step(down + b'\r', b'Destination folder')
    changed = app.step(b'~/My videos\r', b'Save defaults')
    assert b'720p max' in changed and home + b'/My videos' in changed
    app.step(down * 2 + b'\r', b'Exit')
    app.exit(exit_menu)

select_profile('work')
with terminal(command, columns=180) as app:
    assert b'work' in app.step(b'', b'Exit')
    other = app.step(settings, b'Save defaults')
    assert b'Best available' in other and home + b'/Downloads' in other
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)

select_profile('personal')
with terminal(command, columns=180) as app:
    app.step(b'', b'Exit')
    saved = app.step(settings, b'Save defaults')
    assert b'720p max' in saved and home + b'/My videos' in saved
    app.step(b'\r', b'480p')
    assert b'480p max' in app.step(down + b'\r', b'Save defaults')
    app.step(b'\x1b', b'Exit')
    restored = app.step(settings, b'Save defaults')
    assert b'720p max' in restored and home + b'/My videos' in restored
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)
