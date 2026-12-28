import os
import sys
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/testBrowser.js']
url = b'https://www.skool.com/demo/classroom/abc?md=privateLesson'
down = b'\x1b[B'
exit_menu = b'\x1b[A\r'

# The normal entry point must recover when Chromium is not installed.
os.environ['PLAYWRIGHT_BROWSERS_PATH'] = str(Path.home() / 'empty-cache')
with terminal([sys.argv[1], '.build/tui.js', '--diagnostic']) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    grant = Path.home() / '.skool-skrap' / 'chromium-personal'
    grant.mkdir()
    app.paste(url, b'authorization file', closes_prompt=True)
    assert b'Profile state' in app.output and b'grant-error' in app.output
    grant.rmdir()
    app.step(b'\r', b'Exit')
    app.step(b'\r', b'Sign in with Chromium')
    parent = Path.home() / '.skool-skrap' / 'chromium'
    parent.touch()
    app.step(b'\r', b'Restore owner-only')
    assert b'Interactive profile check' in app.output and b'permissions' in app.output
    parent.unlink()
    app.step(b'\r', b'Exit')
    app.step(b'\r', b'Sign in with Chromium')
    assert b'missing' in app.step(b'\r', b'npx patchright install chromium')
    app.step(b'\r', b'Exit')
    app.step(b'\r', b'Sign in with Chromium')
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)

with terminal(command, timeout=25) as app:
    app.step(b'', b'Chromium disconnected')
    app.step(b'\r', b'Paste')
    app.paste(url.replace(b'privateLesson', b'moved'), b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    result = app.step(b'\r', b'Discard URL')
    assert b'different page' in result and b'Check saved profile' in result
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)

with terminal([*command, '--diagnostic'], timeout=25) as app:
    app.step(b'', b'Chromium disconnected')
    app.step(b'\r', b'Paste')
    app.paste(url, b'Check saved profile', closes_prompt=True)
    assert b'Lesson ready' in app.step(b'\r', b'Discard URL')
    assert b'Continue' not in app.output
    assert 'Saved profile check · ready'.encode() in app.output
    assert b'Browser launched' in app.output and b'Target matched' in app.output
    assert b'Course heading absent' in app.output and b'Lesson rows 8' in app.output
    for value in [b'privateLesson', b'www.skool.com', b'fixture=yes']:
        assert value not in app.output
    app.step(b'\r', b'Exit')
    app.step(down * 4 + b'\r', b'Save defaults')
    app.open_quality()
    app.step(down + b'\r', b'Save defaults')
    app.step(down * 2 + b'\r', b'Exit')
    app.exit(exit_menu)
    assert b'privateLesson' not in app.output

with terminal(command, timeout=25) as app:
    app.step(b'', b'Chromium connected')
    app.step(b'\r', b'Paste')
    app.paste(url, b'Discard URL', closes_prompt=True)
    assert b'1 selected' in app.output and b'6. Lesson 6' in app.output
    assert b'Continue' not in app.output and b'privateLesson' not in app.output
    assert b'Lesson rows' not in app.output
    assert b'Download lesson' in app.output
    assert b'1080p max' in app.output
    app.step(b'\r', b'Exit')
    app.step(b'\r', b'Checking Chromium')
    app.step(b'\x1b', b'Check cancelled')
    app.step(down + b'\r', b'Paste')
    app.paste(url.replace(b'privateLesson', b'expired'), b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    assert b'Lesson ready' in app.step(b'\r', b'Discard URL')
    app.step(b'\r', b'Exit')
    with terminal([*command, '--diagnostic']) as peer:
        peer.step(b'', b'Chromium connected')
        peer.step(b'\r', b'Paste')
        peer.paste(url.replace(b'privateLesson', b'held'), b'Fixture waiting', closes_prompt=True)
        app.step(down * 3 + b'\r', b'Disconnect Chromium')
        app.step(down + b'\r', b'Chromium disconnected')
        (Path.home() / 'release').touch()
        peer.step(b'', b'Check cancelled')
        assert 'Automatic profile check · cancelled'.encode() in peer.output
        assert b'Lesson ready' not in peer.output and b'course-visible' not in peer.output
        peer.step(b'\r', b'Exit')
        peer.exit(exit_menu)
    app.step(b'\r', b'Sign in with Chromium')
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)

# A stalled sign-in window must not trap Back or prevent Exit.
with terminal(command, timeout=12) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(url, b'Sign in with Chromium', closes_prompt=True)
    app.step(down + b'\r', b'Continue')
    (Path.home() / 'stall').touch()
    app.step(down + b'\r', b'Check cancelled', heading=b'Fixture closing')
    app.step(b'\r', b'Exit')
    app.exit(exit_menu)
