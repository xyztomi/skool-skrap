import sqlite3
import sys
import time
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/tests/support/testBrowser.js']
diagnostic = sys.argv[3] == 'diagnostic'
if diagnostic:
    command.append('--diagnostic')
outcome = sys.argv[2]
down = b'\x1b[B'
defaults = bytes(Path.home() / 'Downloads')
lesson = b'https://www.skool.com/demo/classroom/abc?md=privateVideo'


def open_quality(app):
    app.step(down * 2 + b'\r', b'Apply once')
    app.open_quality()


with terminal(command, timeout=35, read_size=32, controlling=diagnostic and outcome == 'saved') as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(lesson, b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    preview = app.step(b'\r', b'Discard URL')
    assert b'Lesson ready' in preview and b'1 selected' in preview and b'6. Lesson 6' in preview
    if outcome == 'saved':
        screen = app.screen()
        assert not any(b'\x1b[' + color + b'mLesson ready' in preview for color in (b'36', b'1;36'))
        title = next(i for i, line in enumerate(screen) if 'Lesson ready' in line)
        assert title > 0 and not screen[title - 1]
        assert 'personal' in screen[title] and '1 selected' in screen[title]
        for index, label in enumerate(['Course', 'Lesson', 'Quality', 'Save to'], start=1):
            assert screen[title + index].strip().startswith(label)
        assert any('Download lesson' in line for line in screen)
    assert preview.index(b'Lesson ready') < preview.index(b'  Course') < preview.index(b'  Lesson    6. Lesson 6')
    assert b'Best available' in preview and defaults in preview
    assert b'Download lesson' in preview
    assert b'personal' in preview and b'demo / Sample course' in preview
    if outcome == 'saved':
        app.step(b'\r', b'Exit')
        assert not (Path.home() / 'transfer').exists()
        assert b'Media discovery' not in app.output
        app.step(b'\r', b'Discard URL')
    if diagnostic and outcome == 'saved':
        # Cancel inside discovery, after launch has installed the abort handler.
        # Cancelling during startup can leave the profile busy on immediate reuse.
        discovery = app.step(down + b'\r', b'Lesson verification started', heading=b'Media discovery')
        assert b'Chromium launch completed' in discovery
        cancelled = app.step(b'\x03', b'Exit')
        assert b'Cancellation requested' in cancelled and b'Terminal control restored' in cancelled
        assert b'Download outcome' in cancelled and b'cancelled' in cancelled
        assert not (Path.home() / 'transfer').exists()
        assert not list((Path.home() / 'Downloads').iterdir())
        reopened = app.step(b'\r', b'Discard URL')
        assert b'Download lesson' in reopened
    (Path.home() / 'confirmed').touch()
    if outcome == 'override':
        # Block directory creation even when tests run with elevated permissions.
        (Path.home() / 'Downloads').touch()
        app.step(down + b'\r', b'Check available space and write access')
        retry = app.step(b'', b'Discard URL')
        assert b'Change for this download' in retry and b'6. Lesson 6' in retry
        assert not (Path.home() / 'transfer').exists()
        open_quality(app)
        app.step(down * 2 + b'\r', b'Apply once')
        app.step(down + b'\r', b'Destination folder')
        app.step(b'~/My videos\r', b'Apply once')
        changed = app.step(down * 2 + b'\r', b'Discard URL')
        assert b'720p max' in changed and bytes(Path.home() / 'My videos') in changed
        assert b'6. Lesson 6' in changed and b'1 selected' in changed
    if outcome in ('no-format', 'destination-error'):
        open_quality(app)
        app.step(down * 3 + b'\r', b'Apply once')
        assert b'480p max' in app.step(down * 2 + b'\r', b'Discard URL')
        message = b'No format fits' if outcome == 'no-format' else b'Check available space and write access'
        result = app.step(down + b'\r', message)
        retry = app.step(b'', b'Discard URL')
        assert b'480p max' in retry and b'6. Lesson 6' in retry and b'1 selected' in retry
        open_quality(app)
        app.step(down + b'\r', b'Apply once')
        assert b'480p max' in app.step(b'\x1b', b'Discard URL')
        app.step(b'\r', b'Exit')
    elif diagnostic and outcome == 'saved':
        # The lifecycle timings can scroll the heading off a 24-row terminal.
        start = len(app.output)
        app.step(down + b'\r', b'Media discovery')
        lesson_screen = app.screen()
        app.wait_for_prompt(b'Exit', start)
        result = app.output[start:]
    else:
        result = app.step(down + b'\r', b'Exit')
    if outcome in ('lookup-failed', 'lookup-reset'):
        assert b'Attempt 2/3' in result and b'Attempt 3/3' in result
    else:
        assert b'Attempt 2/3' not in result
    stages = [b'Media discovery', b'Media transfer'] if diagnostic else []
    if outcome in ('saved', 'override'):
        if diagnostic:
            stages.append(b'Video verification')
        screen = app.screen()
        if not diagnostic:
            lesson_screen = screen
        for heading, rows in [('Lesson 1/1', lesson_screen), ('Skool Skrap', screen)]:
            line = max(i for i, text in enumerate(rows) if heading in text)
            assert line > 0 and not rows[line - 1]
        assert any('Remaining 0' in line for line in screen)
        stages.append(b'Video saved')
    else:
        messages = {
            'destination-error': b'Check available space and write access',
            'no-format': b'No format fits',
            'download-denied': b'HTTP 403',
            'transfer-failed': b'Transfer failed',
            'lookup-reset': b'Media lookup failed',
            'lookup-missing': b'Media lookup failed',
            'lookup-failed': b'Media lookup failed',
            'missing-source': b'No matching media request',
            'wrong-id': b'different page',
            'access-denied': b'Check your course access',
            'no-video': b'This lesson has no video',
            'unsupported': b'unsupported format',
        }
        assert messages[outcome] in result and b'Video saved' not in result
        if outcome != 'no-video':
            assert b'has no video' not in result
    if diagnostic:
        stages.append(('Diagnostic · Download outcome · ' + outcome).encode())
    else:
        assert b'Diagnostic' not in app.output
    for stage in stages:
        assert stage in result, 'Missing stage: ' + stage.decode()
        result = result.partition(stage)[2]
    if outcome == 'override':
        review = app.step(b'\r', b'Discard URL')
        assert b'Best available' in review and defaults in review
        app.step(b'\r', b'Exit')
    app.exit(b'\x1b[A\r')
    for value in [
        b'privateVideo',
        b'skool.com',
        b'fixture=yes',
        b'127.0.0.1',
        b'.m3u8',
        b'fixture.invalid',
        b'privatePlayback',
        b'signedSecret',
        b'lesson.json',
    ]:
        assert value not in app.output

if outcome == 'saved' and not diagnostic:
    # Simulate upgrading the previous release's progress table.
    db = sqlite3.connect(Path.home() / '.skool-skrap' / 'library.sqlite')
    db.execute('ALTER TABLE downloadProgress DROP COLUMN digest')
    db.execute('ALTER TABLE downloadProgress DROP COLUMN snapshot')
    db.close()

if outcome in ('no-video', 'saved'):
    with terminal(command, timeout=20) as app:
        app.step(b'', b'Exit')
        app.step(b'\r', b'Paste')
        app.paste(lesson, b'Discard URL', closes_prompt=True)
        repeat = app.step(down + b'\r', b'Exit')
        total = b'No video 1' if outcome == 'no-video' else b'Completed 1'
        assert total in repeat and b'Lesson 1/1' not in repeat
        if outcome == 'saved' and not diagnostic:
            stall = Path.home() / 'stall'
            stall.touch()
            app.step(b'\r', b'Fixture closing', heading=b'Checking Chromium')
            try:
                app.deadline = time.monotonic() + 3
                app.step(b'\x03', b'Check cancelled')
                app.step(b'\r', b'Exit')
                app.exit(b'\x1b[A\r')
            finally:
                stall.unlink()
        else:
            app.exit(b'\x1b[A\r')

if outcome == 'saved' and not diagnostic:
    # Still decodable, but no longer byte-identical to the migrated file.
    video = next((Path.home() / 'Downloads').rglob('*.mp4'))
    with video.open('ab') as output:
        output.write(b'\x00\x00\x00\x08free')
    with terminal(command, timeout=10) as app:
        app.step(b'', b'Exit')
        listing = app.step(down * 2 + b'\r', b'Back')
        assert b'Remaining 1' in listing
        app.step(b'\x1b', b'Exit')
        app.exit(b'\x1b[A\r')
