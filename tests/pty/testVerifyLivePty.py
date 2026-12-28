import sys
import tempfile
from pathlib import Path

from terminalPty import terminal
from verifyLive import Blocked, verify

home = Path.home()
command = [sys.argv[1], '.build/tests/support/testBrowser.js']
base = b'https://www.skool.com/demo/classroom/batch?md='
links = [base + b'first', base + b'broken']
with terminal(command, timeout=20) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(links[0], b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    app.step(b'\r', b'Discard URL')
    app.step(b'\r', b'Exit')
    app.exit(b'\x1b[A\r')

store = home / '.skool-skrap'
library = store / 'library.sqlite'
grant = store / 'chromium-personal'
before = library.read_bytes(), grant.read_bytes()
tempfile.tempdir = str(home)
expired = home / 'expire-batch'
expired.touch()
try:
    verify(links, [*command, '--verify'])
except Blocked:
    assert not list(home.glob('skool-check-*'))
    assert (library.read_bytes(), grant.read_bytes()) == before
else:
    raise AssertionError('Verification accepted an expired session')
expired.unlink()
finished = home / 'finished-only'
finished.touch()
try:
    verify(links, [*command, '--verify'])
except Blocked:
    assert (home / 'attempts').read_text().splitlines() == ['first', 'broken']
    assert not list(home.glob('skool-check-*'))
else:
    raise AssertionError('A finished-only progress update passed as an interrupted transfer')
finished.unlink()
(home / 'attempts').unlink()
(home / 'stubborn').touch()
verify(links, [*command, '--verify'])
assert (library.read_bytes(), grant.read_bytes()) == before
assert not (home / 'Downloads').exists()
assert (home / 'attempts').read_text().splitlines() == ['first', 'broken', 'broken']
assert not list(home.glob('skool-check-*'))
assert not (home / 'survived').exists()
