import sys

from terminalPty import terminal

# One byte per read keeps the stale summary, heading and last option in separate reads.
fixture = """
input()
print('480p max · Downloads')
print('Maximum quality')
print('Best available 1080p 720p 480p')
input()
"""
with terminal([sys.executable, '-c', fixture], read_size=1) as app:
    choices = app.open_quality()
    assert choices.startswith(b'Maximum quality')
    assert choices.endswith(b'720p 480p')
    app.exit(b'\r')
