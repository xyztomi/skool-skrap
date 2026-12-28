import sys
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/tests/support/testBrowser.js']
down = b'\x1b[B'
exit_menu = b'\x1b[A\r'
totals = 'Completed 2 · Failed 1 · Unresolved 1 · No video 1 · Remaining 0'.encode()

with terminal(command, columns=180, timeout=55, read_size=32) as app:
    app.step(b'', b'Exit')
    app.step(b'\r', b'Paste')
    app.paste(b'https://www.skool.com/demo/classroom/batch', b'Sign in with Chromium', closes_prompt=True)
    app.step(b'\r', b'Continue')
    outline = app.step(b'\r', b'Discard URL')
    assert b'Incomplete' in outline and b'Unresolved ID' in outline
    # Select out of order, then expand to overlapping scopes.
    app.step(down * 4 + b'\r', b'1 selected')
    # Consume the entire outline before checking which lessons appear on page one.
    app.step(down * 2 + b'\r', b'Discard URL', heading=b'5 selected')
    review = app.step(b'\r', b'Edit selection')
    assert b'personal' in review and b'demo / Sample course' in review
    assert b'5 selected' in review and b'Incomplete' in review
    assert b'Best available' in review and bytes(Path.home() / 'Downloads') in review
    assert b'Download selection' in review
    assert b'  Course    demo / Sample course' in review
    assert b'  Lessons   1. Intro/One' in review
    assert b'  Quality   Best available' in review and b'  Save to   ' in review
    assert b'5. Intro:One' not in review
    last = app.step(down * 4 + b'\r', b'Discard URL', heading=b'5. Intro:One')
    assert b'5 selected' in last and b'personal' in last and b'Best available' in last
    result = app.step(down + b'\r', b'Exit')
    assert b'100%' in result
    # Live redraws must not leave a separate scrollback line for every update.
    first = result.split(b'Lesson 1/5')[1].split(b'Video saved')[0]
    assert b'Part 1' in first and b'\r\x1b[2K' in first
    assert sum(b'%' in line for line in first.split(b'\n')) == 1
    for position, title in enumerate(['Intro/One', 'Broken', 'Unknown', 'Reading', 'Intro:One'], 1):
        marker = f'Lesson {position}/5 · {title}'.encode()
        assert marker in result, f'Missing lesson {position}'
        result = result.partition(marker)[2]
    assert totals in result
    app.exit(exit_menu)
    for secret in [b'skool.com', b'.m3u8', b'fixture.invalid', b'signedSecret', b'fixture=yes', b'127.0.0.1']:
        assert secret not in app.output

with terminal(command, columns=180) as app:
    app.step(b'', b'Exit')
    library = app.step(down + b'\r', b'Open and refresh')
    assert totals in library
    app.step(b'\x1b', b'Exit')
    app.exit(exit_menu)

full = Path.home() / 'full'
full.write_text('first')
with terminal(command, columns=180, timeout=40) as app:
    app.step(b'', b'Exit')
    app.step(down + b'\r', b'Open and refresh')
    app.step(b'\r', b'Discard URL')
    app.step(b'\r', b'Edit selection')
    app.step(down * 2 + b'\r', b'Apply once')
    app.open_quality()
    app.step(down * 2 + b'\r', b'Apply once')
    app.step(down * 2 + b'\r', b'Edit selection')
    start = len(app.output)
    retry = app.step(down + b'\r', b'Edit selection', heading=b'Check available space')
    assert b'Lesson 1/5' in app.output[start:] and b'Lesson 2/5' not in app.output[start:]
    assert b'5 selected' in retry and b'720p max' in retry

    # Retry with a fresh destination and run out of space on the second lesson.
    full.write_text('broken')
    destination = Path.home() / 'My videos'
    section = destination / 'demo' / 'Sample course' / '01 - Basics'
    first_video = section / '01 - Intro_One.mp4'
    app.step(down * 2 + b'\r', b'Apply once')
    app.open_quality()
    app.step(down * 2 + b'\r', b'Apply once')
    app.step(down + b'\r', b'Destination folder')
    app.step(b'~/My videos\r', b'Apply once')
    changed = app.step(down * 2 + b'\r', b'Edit selection')
    assert b'Best available' in changed and bytes(destination) in changed
    start = len(app.output)
    app.step(down + b'\r', b'Video saved')
    saved = first_video.read_bytes()
    end = app.wait_for_prompt(b'Check available space', start)
    app.wait_for_prompt(b'Edit selection', end)
    assert b'Lesson 2/5' in app.output[start:end] and b'Lesson 3/5' not in app.output[start:]
    review = app.output[end:]
    assert b'4 selected' in review and b'1. Intro/One' not in review
    assert b'Best available' in review and bytes(destination) in review
    for lesson in [b'2. Broken', b'3. Unknown', b'4. Reading', b'5. Intro:One']:
        assert lesson in review
        review = review.partition(lesson)[2]
    assert list(section.iterdir()) == [first_video] and first_video.read_bytes() == saved
    app.step(b'\r', b'Exit')
    app.exit(exit_menu)

# Retry only the failed lesson. A transfer error must keep the one-run folder editable.
with terminal(command, columns=180, timeout=20) as app:
    app.step(b'', b'Exit')
    app.step(down * 2 + b'\r', b'Back', heading=b'Unfinished downloads')
    app.step(b'\r', b'Back', heading=b'Resume selection')
    review = app.step(down + b'\r', b'Change for this download', heading=b'Check available space')
    assert bytes(destination) in review and b'Broken' in review and b'Unknown' not in review
    app.step(b'\r', b'Exit')
    app.exit(exit_menu)
