import signal
import sys
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/testBrowser.js']
diagnostic = sys.argv[3] == 'diagnostic'
if diagnostic:
    command.append('--diagnostic')
outcome = sys.argv[2]
lesson = b'https://www.skool.com/demo/classroom/abc?md=privateVideo'

with terminal(command, timeout=35, read_size=32) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(lesson, b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    preview = app.step(b'\r', b'Discard URL')
    assert b'Lesson ready' in preview and b'1 selected' in preview and b'6. Lesson 6' in preview
    assert b'Best available' in preview and b'~/Downloads' in preview
    assert b'Download lesson' in preview
    assert b'personal' in preview and b'demo / Sample course' in preview
    if outcome == 'saved':
        app.step(b'\r', b'Exit')
        assert not (Path.home() / 'transfer').exists()
        assert b'Media discovery' not in app.output
        app.step(b'\r', b'Discard URL')
    if diagnostic and outcome == 'saved':
        app.step(b'\x1b[B\r', b'Media discovery')
        app.child.send_signal(signal.SIGINT)
        cancelled = app.step(b'', b'Exit')
        assert b'Download outcome' in cancelled and b'cancelled' in cancelled
        assert not (Path.home() / 'transfer').exists()
        assert not list((Path.home() / 'Downloads').iterdir())
        app.step(b'\r', b'Discard URL')
    (Path.home() / 'confirmed').touch()
    result = app.step(b'\x1b[B\r', b'Exit')
    stages = [b'Media discovery', b'Media transfer'] if diagnostic else []
    if outcome == 'saved':
        if diagnostic:
            stages.append(b'Video verification')
        stages.append(b'Video saved')
    else:
        messages = {
            'download-denied': b'HTTP 403',
            'transfer-failed': b'Transfer failed',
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
