import subprocess
import sys
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/tests/support/testBrowser.js']
down = b'\x1b[B'
exit_menu = b'\x1b[A\r'
lesson = b'https://www.skool.com/demo/classroom/batch?md=broken'
home = Path.home()
folder = home / 'Downloads'
video = Path('demo/Sample course/01 - Basics/02 - Broken.mp4')
personal = folder / video
work = folder / 'Profile - work' / video
slow = home / 'slow'
expired = home / 'expire-batch'
profiles = down * 3 + b'\r'
settings = down * 4 + b'\r'


def resume(app):
    queue = app.step(down * 2 + b'\r', b'Back', heading=b'Unfinished downloads')
    assert b'Broken' in queue and b'Remaining 1' in queue
    review = app.step(b'\r', b'Back', heading=b'Sample course')
    assert b'720p max' in review and b'Resume selection' in review
    app.step(b'\r', b'Sign in with Chromium')


slow.touch()
with terminal(command, columns=180, controlling=True, timeout=65) as app:
    app.step(b'', b'Exit')
    app.step(settings, b'Save defaults')
    app.open_quality()
    app.step(down * 2 + b'\r', b'Save defaults')
    app.step(down * 2 + b'\r', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(lesson, b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    app.step(b'\r', b'Discard URL')
    app.step(down + b'\r', b'Part 1')
    stopped = app.step(b'\x03', b'Exit')
    assert b'Download cancelled' in stopped and b'Remaining 1' in stopped
    slow.unlink()
    expired.touch()
    resume(app)
    with terminal(command, columns=180) as peer:
        peer.step(b'', b'Exit')
        peer.step(profiles, b'Create profile')
        peer.step(down * 2 + b'\r', b'Profile name')
        peer.step(b'work\r', b'Exit', heading=b'Skool Skrap')
        peer.exit(exit_menu)
    switched = app.step(down + b'\r', b'Exit')
    assert b'work' in switched and b'Remaining 1' not in switched
    expired.unlink()
    app.step(down + b'\r', b'Library is empty')
    app.step(b'\r', b'Exit')
    app.step(down * 2 + b'\r', b'No downloads to resume')
    app.step(b'\r', b'Exit')

    # Connect from Profiles, then use the retained link in Download from URL.
    app.step(profiles, b'Connect Chromium')
    app.step(down + b'\r', b'Paste')
    app.paste(lesson, b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    app.step(b'\r', b'Exit', heading=b'Chromium connected')
    review = app.step(b'\r', b'Discard URL')
    assert b'work' in review and b'Best available' in review and bytes(folder) in review
    assert b'Completed 1' in app.step(down + b'\r', b'Exit')
    assert work.is_file() and not personal.exists()

    # Returning to work must not revive a check from the previous visit.
    with terminal(command, columns=180, timeout=20) as peer:
        peer.step(b'', b'Exit')
        peer.step(b'\r', b'Paste')
        peer.paste(b'https://www.skool.com/demo/classroom/abc?md=held', b'Fixture waiting', closes_prompt=True)
        app.step(profiles, b'Switch to personal')
        app.step(down * 3 + b'\r', b'Exit', heading=b'Chromium disconnected')
        app.step(profiles, b'Switch to work')
        app.step(down * 3 + b'\r', b'Exit', heading=b'Chromium connected')
        (home / 'release').touch()
        peer.step(b'', b'Exit', heading=b'Check cancelled')
        assert b'Lesson ready' not in peer.output
        peer.exit(exit_menu)

    app.step(profiles, b'Switch to personal')
    app.step(down * 3 + b'\r', b'Exit', heading=b'Chromium disconnected')
    expired.touch()
    resume(app)
    app.step(b'\r', b'Sign in with Chromium', heading=b'Chromium needs sign-in')
    app.step(b'\r', b'Continue')
    assert b'Completed 1' in app.step(b'\r', b'Exit')
    assert personal.is_file()
    app.exit(exit_menu)

with terminal(command, columns=180) as app:
    assert b'personal' in app.step(b'', b'Exit')
    app.step(profiles, b'Disconnect Chromium')
    app.step(down + b'\r', b'Exit', heading=b'Chromium disconnected')
    for profile, quality in [(b'personal', b'720p max'), (b'work', b'Best available')]:
        if profile == b'work':
            app.step(profiles, b'Switch to work')
            app.step(down * 3 + b'\r', b'Exit', heading=b'Chromium connected')
        library = app.step(down + b'\r', b'Back', heading=b'Latest download')
        assert profile in library and b'Sample course' in library
        assert b'Completed 1' in library and b'Remaining 0' in library
        app.step(b'\x1b', b'Exit')
        assert quality in app.step(settings, b'Save defaults')
        app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)

assert set(folder.rglob('*.mp4')) == {personal, work}
for file, height in [(personal, b'720'), (work, b'1080')]:
    probe = subprocess.check_output(
        ['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=height', '-of', 'csv=p=0', file]
    )
    assert probe.strip() == height
