import json
import select
import struct
import subprocess
import sys
from contextlib import contextmanager
from pathlib import Path

from terminalPty import terminal

node = sys.argv[1]
tui = [node, '.build/tui.js']
down = b'\x1b[B'
quit_menu = b'\x1b[A\r'
root = (
    'Library/Application Support/Mozilla/NativeMessagingHosts'
    if sys.platform == 'darwin'
    else '.mozilla/native-messaging-hosts'
)
manifest = Path.home() / root / 'skool_skrap.json'


def send(peer, **message):
    data = json.dumps(message).encode()
    peer.stdin.write(struct.pack('=I', len(data)) + data)
    peer.stdin.flush()


def receive(peer):
    assert select.select([peer.stdout], [], [], 4)[0], 'Firefox did not receive the expected command'
    (length,) = struct.unpack('=I', peer.stdout.read(4))
    return json.loads(peer.stdout.read(length))


@contextmanager
def firefox(identity):
    config = json.loads(manifest.read_text())
    with subprocess.Popen(
        [config['path'], manifest, 'classroom@skool-skrap.local'], stdin=subprocess.PIPE, stdout=subprocess.PIPE
    ) as peer:
        try:
            send(peer, installation=identity * 64)
            assert receive(peer) == {'type': 'listening'}
            yield peer
        finally:
            peer.kill()


def setup(app):
    app.step(b'', b'Exit')
    app.step(down * 3 + b'\r', b'Set up Firefox')
    app.step(down + b'\r', b'Refresh')


with terminal(tui) as app:
    setup(app)
    assert manifest.exists()
    assert b'Install' in app.output
    with firefox('a') as peer:
        app.step(b'\r', b'aaaaaaaaaaaa')
        app.step(down + b'\r', b'Firefox connected')
        app.exit(quit_menu)
        with terminal(tui) as again:
            again.step(b'', b'Firefox connected')
            again.step(b'\r', b'Paste')
            url = 'https://www.skool.com/demo/classroom/abc?md=privateLesson'
            again.paste(url.encode(), b'Checking Firefox', closes_prompt=True)
            task = receive(peer)
            assert task['url'] == url and task['profile'] == 'personal'
            fields = {'request': task['request'], 'profile': 'personal', 'tab': 7}
            send(peer, **fields, type='opened')
            send(peer, **fields, type='ready')
            again.step(b'', b'Lesson ready')
            again.step(b'\r', b'Exit')
            again.exit(quit_menu)
            assert b'privateLesson' not in again.output

with firefox('b') as other, terminal(tui) as app:
    app.step(b'', b'Firefox disconnected')
    app.step(b'\r', b'Paste')
    app.paste(url.encode(), b'Open the authorized', closes_prompt=True)
    with firefox('a') as interrupted:
        interrupted_task = receive(interrupted)
        assert interrupted_task['url'] == url
        assert not select.select([other.stdout], [], [], 0)[0]
    with firefox('a') as restarted:
        request = receive(restarted)
        assert request['url'] == url and request['request'] != interrupted_task['request']
        current = {'request': request['request'], 'profile': 'personal', 'tab': 23}
        send(restarted, **current, type='ready')
        send(restarted, **current, type='opened')
        send(restarted, **fields, type='ready')
        send(restarted, **(current | {'tab': 24}), type='ready')
        send(restarted, **(current | {'profile': 'work'}), type='ready')
        send(restarted, **current, type='signin')
        app.step(b'', b'needs sign-in')
        assert b'Lesson ready' not in app.output
        app.step(b'\x1b', b'Discard URL')
        app.step(b'\r', b'Exit')
        assert receive(restarted) == {'type': 'cancel', 'request': request['request']}
        app.step(b'\r', b'Checking Firefox')
        retry = receive(restarted)
        assert retry['url'] == url and retry['request'] != request['request']
        send(restarted, **current, type='ready')
        send(restarted, request=retry['request'], profile='personal', type='permission')
        app.step(b'', b'Allow the companion')
        send(restarted, request=retry['request'], profile='personal', tab=12, type='opened')
        send(restarted, request=retry['request'], profile='personal', tab=12, type='ready')
        app.step(b'', b'Lesson ready')
        app.step(b'\r', b'Exit')
        app.step(down * 3 + b'\r', b'Disconnect Firefox')
        app.step(down + b'\r', b'Firefox disconnected')
        app.step(b'\r', b'Set up Firefox in Profiles')
        app.step(b'\r', b'Exit')
        app.exit(quit_menu)
