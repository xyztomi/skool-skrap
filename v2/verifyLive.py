"""Run the compiled menu with private input and report only fixed stage names."""

import getpass
import hashlib
import os
import re
import signal
import subprocess
import sys
import time
import warnings
from contextlib import contextmanager, suppress
from pathlib import Path
from tempfile import TemporaryDirectory

from terminalPty import terminal

down = b'\x1b[B'
exit_menu = b'\x1b[A\r'
profiles = down * 3 + b'\r'


class Blocked(Exception):
    pass


def check(condition, message):
    if not condition:
        raise Blocked(message)


def wait(app, keys, marker):
    # Consume redraws without ever printing the PTY transcript or private labels.
    start = len(app.output)
    os.write(app.master, keys)
    failures = {
        b'Chromium needs sign-in': 'Sign in again through the regular menu.',
        b'link kept': 'Chromium could not verify the requested lesson.',
        b'Check available space': 'Check the temporary destination.',
        b'Check yt-dlp': 'Check yt-dlp and FFmpeg on PATH.',
        b'No format fits': 'No video fits the 480p limit.',
        b'Skool Skrap': 'The menu returned before the expected step.',
    }
    while True:
        output = app.output[start:]
        if marker == b'Exit':
            heading = output.find(b'Skool Skrap')
            if heading >= 0:
                if marker in output[heading:]:
                    return output
                if not app.read():
                    raise Blocked('Verification terminal closed.')
                continue
        elif marker == b'Part 1':
            # A lesson title can also contain 'Part 1'. Wait for the transfer bar.
            if any((bar + '  Part 1').encode() in output for bar in ('─', '━')):
                return output
        elif marker in output:
            return output
        for text, message in failures.items():
            if text in output:
                raise Blocked(message)
        if not app.read():
            raise Blocked('Verification terminal closed.')


@contextmanager
def session(command):
    with terminal(command, columns=200, controlling=True, timeout=300) as app:
        try:
            check(b'Chromium connected' in app.step(b'', b'Exit'), 'Connect the selected profile first.')
            yield app
            app.exit(exit_menu)
        finally:
            # Give the TUI a chance to stop its detached downloader before
            # terminal() tears down the child and the temporary tree is removed.
            if app.child.poll() is None:
                with suppress(OSError, AssertionError):
                    app.deadline = time.monotonic() + 8
                    app.step(b'\x03', b'Exit')
                    app.exit(exit_menu)


def download(app, link, interrupt=False):
    app.step(b'\r', b'Paste Skool URL')
    review = wait(app, b'\x1b[200~' + link + b'\x1b[201~\r', b'Discard URL')
    check(b'Download lesson' in review and b'480p max' in review, 'Lesson review unavailable.')
    if interrupt:
        wait(app, down + b'\r', b'Part 1')
        stopped = wait(app, b'\x03', b'Exit')
        check(b'Download cancelled' in stopped and b'Remaining 1' in stopped, 'Transfer did not pause.')
    else:
        check(b'Video saved' in wait(app, down + b'\r', b'Exit'), 'First video was not saved.')


def switch(app):
    app.step(profiles, b'Create profile')
    app.step(down * 2 + b'\r', b'Profile name')
    # Pick a name distinct from the one real profile even if it uses this prefix.
    name = b'check-b' if b'Active profile: check-a' in app.output else b'check-a'
    app.step(name + b'\r', b'Exit', heading=b'Chromium disconnected')
    app.step(down + b'\r', b'Library is empty')
    app.step(b'\r', b'Exit')
    app.step(down * 2 + b'\r', b'No downloads to resume')
    app.step(b'\r', b'Exit')
    check(b'Best available' in app.step(down * 4 + b'\r', b'Save defaults'), 'Settings leaked.')
    app.step(b'\x1b', b'Exit')
    app.step(profiles, b'Switch to ')
    app.step(down * 3 + b'\r', b'Exit', heading=b'Chromium connected')


def digest(file):
    checksum = hashlib.sha256()
    with file.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            checksum.update(block)
    return checksum.digest()


def verify(links, command):
    # Only printable lesson links can enter the controlling PTY.
    pattern = rb'https://www\.skool\.com/[\w-]{1,128}/classroom/[\w-]{1,128}/?\?md=[\w-]{1,128}'
    check(len(links) == 2 and all(re.fullmatch(pattern, link) for link in links), 'Supply two HTTPS lesson links.')
    check(links[0].replace(b'/?', b'?') != links[1].replace(b'/?', b'?'), 'Choose two different lessons.')
    os.environ['NO_COLOR'] = '1'
    os.environ.pop('FORCE_COLOR', None)
    with TemporaryDirectory(prefix='skool-check-') as directory:
        videos = Path(directory) / 'videos'

        command = [*command, directory]

        print('Checking the first lesson', flush=True)
        with session(command) as app:
            download(app, links[0])
        (first,) = videos.rglob('*.mp4')
        original = digest(first)
        print('Interrupting the second lesson after restart', flush=True)
        with session(command) as app:
            download(app, links[1], interrupt=True)
            switch(app)
        print('Profile isolation passed. Resuming after restart', flush=True)
        with session(command) as app:
            queue = app.step(down * 2 + b'\r', b'Back', heading=b'Unfinished downloads')
            check(b'Remaining 1' in queue, 'Interrupted lesson missing.')
            review = app.step(b'\r', b'Back', heading=b'480p max')
            check(b'Resume selection' in review, 'Resume unavailable.')
            result = wait(app, b'\r', b'Exit')
            check(b'Video saved' in result and b'Completed 1' in result, 'Resume failed.')
        files = list(videos.rglob('*.mp4'))
        check(len(files) == 2 and digest(first) == original, 'Saved files changed unexpectedly.')
        print('Decoding both videos and audio offline', flush=True)
        for file in files:
            subprocess.run(
                [
                    'ffmpeg',
                    '-nostdin',
                    '-v',
                    'error',
                    '-xerror',
                    '-protocol_whitelist',
                    'file',
                    '-f',
                    'mov',
                    '-i',
                    file,
                    '-map',
                    '0:V:0',
                    '-map',
                    '0:a:0',
                    '-abort_on',
                    'empty_output_stream',
                    '-f',
                    'null',
                    '-',
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=True,
                timeout=300,
            )
    print('Passed. Both lessons decoded and temporary files removed.')


def main():
    check(len(sys.argv) == 1, 'Use hidden prompts or standard input for both links.')
    warnings.simplefilter('error', getpass.GetPassWarning)
    if sys.stdin.isatty():
        links = [getpass.getpass(f'Permitted lesson {i} (hidden) ').encode() for i in (1, 2)]
    else:
        links = [sys.stdin.buffer.readline(514).rstrip(b'\r\n') for _ in range(2)]
    verify(links, ['node', '.build/verifyLive.js'])


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        main()
    except Blocked as error:
        sys.exit(str(error))
    except KeyboardInterrupt:
        sys.exit('Verification cancelled.')
    except Exception:  # noqa: BLE001 - keep private terminal output and paths out of tracebacks
        sys.exit('Verification failed. Check the selected profile, access and local media tools.')
