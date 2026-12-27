import sys

from terminalPty import terminal

with terminal([sys.argv[1], '.build/testBrowser.js'], columns=48, timeout=20) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(b'https://www.skool.com/demo/classroom/long', b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    app.step(b'\r', b'0 selected')
    app.step(b'\x1b[B\r', b'4 selected')
    review = app.step(b'\r', b'Discard URL', heading=b'Long title')
    assert b'Next lessons' in review
    assert review.rindex(b'Long title') < review.rindex(b'4 selected') < review.index(b'  Quality')
    app.step(b'\r', b'Exit')
    app.exit(b'\x1b[A\r')
