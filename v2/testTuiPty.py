import fcntl
import os
import pty
import select
import struct
import subprocess
import sys
import termios
import time

master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 32, 0, 0))
original = termios.tcgetattr(slave)
output = bytearray()
deadline = time.monotonic() + 10


def step(keys, marker):
    start = len(output)
    os.write(master, keys)
    while marker not in output[start:]:
        if time.monotonic() > deadline or child.poll() is not None:
            raise AssertionError((marker, output[-400:]))
        if select.select([master], [], [], 0.05)[0]:
            output.extend(os.read(master, 8192))
    return output[start:]


with subprocess.Popen([sys.argv[1], '.build/tui.js'], stdin=slave, stdout=slave) as child:
    try:
        menu = step(b'', b'Exit')
        assert b'personal' in menu and b'Firefox disconnected' in menu
        step(b'\r', b'Paste')
        base = b'https://www.skool.com/demo/classroom'
        for invalid in [
            base + b'/abc?md=one\n' + base + b'/two',
            b'\x1b[200~' + base + b'/abc?md=one\n' + base + b'/two\x1b[201~',
            b'\x1b[200~' + base + b'/abc?md=one\r\n' + base + b'/two\x1b[201~',
            b'https://private@www.skool.com/demo/classroom',
            b'https://www.skool.com.private/demo/classroom',
            b'http://www.skool.com/demo/classroom',
            base + b'?md=private', base + b'/abc?md=a&md=private',
            base + b'/abc/../private', base + b'/abc?token=private',
            base + b'/abc#private', base + b'/abc ' + base,
            base + b'/abc?md=private\xe2\x80\xae'
        ]:
            step(invalid + b'\r', b'Invalid')
        step(b'\x1b[200~https://www.skool.com/demo/classroom/abc?md=example\x1b[201~\r', b'Back')
        step(b'\r', b'Exit')
        step(b'\r', b'Lesson ready')
        step(b'\x1b[B\r', b'Paste')
        step(b'\x1b', b'Lesson ready')
        step(b'\x1b[B\r', b'Paste')
        step(base + b'/course-2/\r', b'Course ready')
        step(b'\x1b[B\r', b'Paste')
        step(base + b'/\r', b'Classroom ready')
        step(b'\r', b'Exit')
        labels = [b'Download from URL', b'My Library', b'Resume Downloads', b'Profiles', b'Settings', b'Exit']
        positions = [menu.index(label) for label in labels]
        assert positions == sorted(positions)
        for index, message in enumerate([b'Library is empty', b'No downloads', b'Active profile', b'Best available'], 1):
            step(b'\x1b[B' * index + b'\r', message)
            step(b'\r', b'Exit')
        step(b'\r', b'Discard URL')
        step(b'\x1b[A\r', b'Exit')
        step(b'\r', b'Paste')
        step(b'private\x03', b'Exit')
        step(b'\x1b[A\r', b'Goodbye')
        assert child.wait(timeout=2) == 0
        assert termios.tcgetattr(slave) == original
        assert b'example' not in output and b'private' not in output
    finally:
        if child.poll() is None:
            child.kill()
        os.close(master)
        os.close(slave)
