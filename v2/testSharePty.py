"""Capture interactive output without exposing the one-use pairing code."""

import sys

from terminalPty import terminal

with terminal([sys.argv[1], '.build/share.js', 'personal'], timeout=6) as app:
    app.step(b'', b'q to quit')
    for command, name in [(b'create work', b'work'), (b'switch personal', b'personal')]:
        output = app.step(command + b'\r', b'q to quit')
        if b'\x1b[2J\x1b[3J\x1b[HSelected ' + name not in output:
            raise AssertionError('Missing screen or scrollback clear before profile selection')
    app.exit(b'q\r')
