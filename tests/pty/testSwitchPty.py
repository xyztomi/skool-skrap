import sys
from pathlib import Path

from terminalPty import terminal

command = [sys.argv[1], '.build/tests/support/testBrowser.js']
down = b'\x1b[B'
up = b'\x1b[A'
profiles = down * 3 + b'\r'
exit_menu = b'\x1b[A\r'
course = b'https://www.skool.com/demo/classroom/abc'


def switch(peer, name):
    peer.step(profiles, b'Switch to ' + name)
    peer.step(down * 3 + b'\r', b'Exit', heading=b'Skool Skrap')


with terminal(command, timeout=35) as app:
    app.step(b'', b'Exit')
    with terminal(command, timeout=35) as peer:
        peer.step(b'', b'Exit')
        app.step(b'\r', b'Paste')
        app.paste(course + b'?md=privateLesson', b'Sign in with Chromium', closes_prompt=True)
        app.step(b'\r', b'Continue')
        app.step(b'\r', b'Discard URL')
        peer.step(profiles, b'Create profile')
        peer.step(down * 2 + b'\r', b'Profile name')
        peer.step(b'work\r', b'Exit')
        switch(peer, b'personal')
        app.step(down + b'\r', b'Exit')
        assert not (Path.home() / 'Downloads').exists()
        app.step(down * 2 + b'\r', b'No downloads to resume')
        app.step(b'\r', b'Exit')
        app.step(b'\r', b'Discard URL')
        app.step(b'\x1b[A\r', b'Exit')
        app.step(b'\r', b'Paste')
        app.paste(course, b'Discard URL', closes_prompt=True)
        switch(peer, b'work')
        switch(peer, b'personal')
        app.step(down + b'\r', b'Exit')
        assert b'0 selected' in app.step(b'\r', b'Discard URL')
        app.step(b'\x1b', b'Exit')
        app.step(profiles, b'Disconnect Chromium')
        grant = Path.home() / '.skool-skrap' / 'chromium-personal'
        grant.write_text('replacement')
        app.step(down + b'\r', b'Exit', heading=b'Chromium connected')
        assert grant.read_text() == 'replacement'
        settings = down * 4 + b'\r'
        app.step(settings, b'Save defaults')
        switch(peer, b'work')
        switch(peer, b'personal')
        assert b'Maximum quality' not in app.step(b'\r', b'Exit')
        assert b'Best available' in app.step(settings, b'Save defaults')
        app.step(b'\x1b', b'Exit')
        app.exit(exit_menu)
        switch(peer, b'work')
        with terminal(command, timeout=12) as login:
            login.step(b'', b'Exit')
            login.step(profiles, b'Connect Chromium')
            login.step(down + b'\r', b'Paste')
            login.paste(course, b'Sign in with Chromium', closes_prompt=True)
            login.step(b'\r', b'Continue')
            switch(peer, b'personal')
            login.step(b'', b'Exit', heading=b'Chromium connected')
            login.exit(exit_menu)
        switch(peer, b'work')
        with terminal(command, timeout=12) as url:
            url.step(b'', b'Exit')
            url.step(b'\r', b'Paste')
            url.paste(course, b'Discard URL', closes_prompt=True)
            # Neither recovery choice can change the retained course after a round trip.
            for reply in (up + b'\r', up * 2 + b'\r'):
                switch(peer, b'personal')
                switch(peer, b'work')
                url.step(reply, b'Exit', heading=b'Skool Skrap')
                assert b'Course link kept' in url.step(b'\r', b'Discard URL')

            url.step(up * 2 + b'\r', b'Paste')
            switch(peer, b'personal')
            switch(peer, b'work')
            url.paste(course + b'?md=second', b'Exit', closes_prompt=True)
            assert b'Course link kept' in url.step(b'\r', b'Discard URL')
            url.step(down + b'\r', b'Continue')
            switch(peer, b'personal')
            cancelled = url.step(b'', b'Exit')
            assert b'link kept' not in cancelled and b'personal' in cancelled
            url.exit(exit_menu)
        switch(peer, b'work')
        peer.step(profiles, b'Connect Chromium')
        peer.step(b'\r', b'Exit')
        peer.exit(exit_menu)
