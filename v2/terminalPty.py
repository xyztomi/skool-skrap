"""Drive a compiled command in an isolated terminal without logging its transcript."""

import fcntl
import os
import pty
import select
import struct
import subprocess
import termios
import time
from contextlib import contextmanager


class Terminal:
    def __init__(self, child, master, timeout, read_size):
        self.child = child
        self.master = master
        self.read_size = read_size
        self.deadline = time.monotonic() + timeout
        self.output = bytearray()

    def read(self):
        if time.monotonic() >= self.deadline:
            raise TimeoutError('Timed out waiting for the terminal')
        if select.select([self.master], [], [], 0.05)[0]:
            self.output.extend(os.read(self.master, self.read_size))

    def wait_for_prompt(self, marker, start):
        while (position := self.output.find(marker, start)) < 0:
            if self.child.poll() is not None and not select.select([self.master], [], [], 0)[0]:
                raise AssertionError('Terminal exited before the expected prompt')
            self.read()
        return position

    def step(self, keys, marker, *, heading=None):
        start = len(self.output)
        os.write(self.master, keys)
        if heading is not None:
            start = self.wait_for_prompt(heading, start)
        self.wait_for_prompt(marker, start)
        return self.output[start:]

    def open_quality(self):
        # The previous summary can still be printing the current height.
        return self.step(b'\r', b'480p', heading=b'Maximum quality')

    def submit_or_cancel(self, keys, marker):
        if self.output.rfind(b'\x1b[?2004h') <= self.output.rfind(b'\x1b[?2004l'):
            raise AssertionError('Prompt did not enable bracketed paste')
        response = self.step(keys, marker)
        if b'\x1b[?2004l' not in response.split(marker, 1)[0]:
            raise AssertionError('Prompt left bracketed paste enabled')

    def paste(self, value, marker, *, closes_prompt=False):
        send = self.submit_or_cancel if closes_prompt else self.step
        send(b'\x1b[200~' + value + b'\x1b[201~\r', marker)

    def exit(self, keys):
        os.write(self.master, keys)
        # Drain output while readline exits on macOS.
        while self.child.poll() is None:
            self.read()
        while select.select([self.master], [], [], 0)[0]:
            self.read()
        if self.child.returncode != 0:
            raise AssertionError('Terminal exited unsuccessfully')


@contextmanager
def terminal(command, *, columns=80, timeout=10, read_size=8192):
    master, slave = pty.openpty()
    try:
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 24, columns, 0, 0))
        original = termios.tcgetattr(slave)
        with subprocess.Popen(command, stdin=slave, stdout=slave, stderr=slave) as child:
            try:
                yield Terminal(child, master, timeout, read_size)
                if child.poll() is None:
                    raise AssertionError('Test must exit the terminal')
                if termios.tcgetattr(slave) != original:
                    raise AssertionError('Terminal settings were not restored')
            finally:
                if child.poll() is None:
                    child.kill()
    finally:
        os.close(master)
        os.close(slave)
