"""Capture interactive output without exposing the one-use pairing code."""

import os
import pty
import select
import subprocess
import sys
import time


master, slave = pty.openpty()
with subprocess.Popen([sys.argv[1], '.build/share.js', 'personal'],
                      stdin=slave, stdout=slave) as terminal:
    try:
        deadline = time.monotonic() + 6
        def read_until(marker):
            output = bytearray()
            while marker not in output:
                remaining = deadline - time.monotonic()
                if remaining <= 0 or not select.select([master], [], [], remaining)[0]:
                    raise TimeoutError('No terminal response. Check loopback access.')
                output.extend(os.read(master, 4096))
            return output

        read_until(b'q to quit')
        for command, name in [(b'create work', b'work'), (b'switch personal', b'personal')]:
            os.write(master, command + b'\r')
            output = read_until(b'q to quit')
            marker = b'Selected ' + name
            if b'\x1b[2J\x1b[3J\x1b[H' + marker not in output:
                raise AssertionError('Missing screen or scrollback clear before profile selection')
        os.write(master, b'q\r')
        # Drain readline output while the terminal exits on macOS.
        while terminal.poll() is None and time.monotonic() < deadline:
            if select.select([master], [], [], 0.05)[0]:
                os.read(master, 4096)
        if terminal.wait(timeout=2) != 0:
            raise AssertionError('Terminal exited unsuccessfully')
    finally:
        if terminal.poll() is None:
            terminal.kill()
        os.close(slave)
        os.close(master)
