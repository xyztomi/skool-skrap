import sqlite3
import sys
from pathlib import Path

from terminalPty import terminal

home = Path.home()
outside = home / 'outside'
outside.mkdir()
(home / 'Downloads').mkdir()
(home / 'Downloads' / 'demo').symlink_to(outside, target_is_directory=True)
command = [sys.argv[1], '.build/tests/support/testBrowser.js', '--diagnostic']
down = b'\x1b[B'

with terminal(command, timeout=20) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(b'https://www.skool.com/demo/classroom/abc', b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    app.step(b'\r', b'Discard URL')
    app.step(down + b'\r', b'2 selected')
    review = app.step(b'\r', b'Edit selection')
    assert b'Download selection' in review
    retry = app.step(down + b'\r', b'Edit selection', heading=b'Check available space')
    assert b'2 selected' in retry and b'Media discovery' not in app.output
    assert not list(outside.iterdir())
    app.step(b'\r', b'Exit')
    app.exit(b'\x1b[A\r')

(home / 'Downloads' / 'demo').unlink()
# Simulate a filesystem that accepts directories but cannot publish hard links.
shim = home / 'no-links.cjs'
shim.write_text("require('node:fs').linkSync = () => { throw new Error('Unsupported filesystem') }")
with terminal([sys.argv[1], '--require', str(shim), *command[1:]], timeout=15) as app:
    app.step(b'', b'Exit')
    library = app.step(down + b'\r', b'Open and refresh')
    assert b'Remaining 2' in library
    app.step(b'\r', b'Discard URL')
    app.step(b'\r', b'Edit selection')
    blocked = app.step(down + b'\r', b'Edit selection', heading=b'Check available space')
    assert b'Remaining 2' in blocked and b'Media discovery' not in app.output
    app.step(b'\r', b'Exit')
    app.exit(b'\x1b[A\r')

with terminal(command, timeout=15, controlling=True) as app:
    app.step(b'', b'Exit')
    app.step(down + b'\r', b'Open and refresh')
    app.step(b'\r', b'Discard URL')
    app.step(b'\r', b'Edit selection')
    app.step(down + b'\r', b'Media discovery')
    stopped = app.step(b'\x03', b'Exit')
    assert b'Cancellation requested' in stopped and b'Terminal control restored' in stopped
    assert b'Download cancelled' in stopped and b'Remaining 2' in stopped
    assert b'Lesson 2/2' not in stopped and not list((home / 'Downloads').iterdir())
    app.exit(b'\x1b[A\r')

# A peer finishes an attempt while the list of unfinished downloads is open.
with terminal(command) as app:
    app.step(b'', b'Exit')
    app.step(down * 2 + b'\r', b'Back', heading=b'Unfinished downloads')
    db = sqlite3.connect(home / '.skool-skrap' / 'library.sqlite')
    run = db.execute('SELECT run FROM downloadProgress ORDER BY download DESC LIMIT 1').fetchone()
    with db:
        db.execute("UPDATE downloadProgress SET status = 'failed' WHERE run = ?", run)
    detail = app.step(b'\r', b'Back', heading=b'2 selected')
    assert detail.count('· failed'.encode()) == 2 and b'Failed 2' in detail and b'Remaining 0' in detail
    assert b'Retry Failed' in detail
    with db:
        db.execute("UPDATE downloadProgress SET status = 'pending' WHERE run = ?", run)
    db.close()
    app.step(down + b'\r', b'Exit')
    app.exit(b'\x1b[A\r')

(home / 'Downloads').rmdir()
(home / 'Downloads').touch()
with terminal(command, timeout=12) as app:
    app.step(b'', b'Exit')
    app.step(down * 2 + b'\r', b'Back', heading=b'Unfinished downloads')
    app.step(b'\r', b'Back', heading=b'Resume selection')
    review = app.step(b'\r', b'Change for this download', heading=b'Check available space')
    assert b'2 selected' in review and b'Media discovery' not in app.output
    app.step(down * 2 + b'\r', b'Apply once')
    app.open_quality()
    with terminal(command) as peer:
        peer.step(b'', b'Exit')
        peer.step(down * 3 + b'\r', b'Create profile')
        peer.step(down * 2 + b'\r', b'Profile name')
        peer.step(b'work\r', b'Exit')
        peer.step(down * 3 + b'\r', b'Switch to personal')
        peer.step(down * 3 + b'\r', b'Exit', heading=b'Skool Skrap')
        peer.exit(b'\x1b[A\r')
    switched = app.step(down + b'\r', b'Exit')
    assert b'personal' in switched and b'Review remaining lessons' not in switched and b'Apply once' not in switched
    app.step(down * 2 + b'\r', b'Back', heading=b'Unfinished downloads')
    pending = app.step(b'\r', b'Back', heading=b'2 selected')
    assert b'Best available' in pending and b'Remaining 2' in pending and b'Media discovery' not in app.output
    app.step(b'\r', b'Change for this download', heading=b'Check available space')
    app.step(down * 2 + b'\r', b'Apply once')
    with terminal(command) as peer:
        peer.step(b'', b'Exit')
        peer.step(down * 3 + b'\r', b'Switch to work')
        peer.step(down * 3 + b'\r', b'Exit', heading=b'Skool Skrap')
        peer.exit(b'\x1b[A\r')
    switched = app.step(b'\x1b', b'Exit')
    assert b'work' in switched and b'Review remaining lessons' not in switched
    app.exit(b'\x1b[A\r')
