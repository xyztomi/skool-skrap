import signal
import sys
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/testBrowser.js', '--diagnostic']
outcome = sys.argv[2]
lesson = b'https://www.skool.com/demo/classroom/abc?md=privateVideo'

with terminal(command, timeout=35, read_size=32) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(lesson, b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    preview = app.step(b'\r', b'Discard URL')
    assert b'Lesson ready' in preview and b'1 selected' in preview and b'6. Lesson 6' in preview
    assert b'Best available' in preview and b'~/Downloads' in preview and b'Test download' in preview
    if outcome == 'saved':
        app.step(b'\r', b'Exit')
        assert not (Path.home() / 'transfer').exists()
        assert b'Media discovery' not in app.output
        app.step(b'\r', b'Discard URL')
        app.step(b'\x1b[B\r', b'Media discovery')
        app.child.send_signal(signal.SIGINT)
        cancelled = app.step(b'', b'Exit')
        assert b'Download outcome' in cancelled and b'cancelled' in cancelled
        assert not (Path.home() / 'transfer').exists()
        assert not list((Path.home() / 'Downloads').iterdir())
        app.step(b'\r', b'Discard URL')
    result = app.step(b'\x1b[B\r', b'Exit')
    stages = [b'Media discovery', b'Media transfer']
    if outcome == 'saved':
        stages.extend([b'Video verification', b'Video saved'])
    else:
        assert b'HTTP 403' in result and b'Video saved' not in result
    stages.append(('Diagnostic · Download outcome · ' + outcome).encode())
    for stage in stages:
        assert stage in result, 'Missing stage: ' + stage.decode()
        result = result.partition(stage)[2]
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
