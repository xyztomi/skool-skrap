import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { temporaryHome } from './testTerminal'

test('paste a lesson in an empty library and return to it without starting a download', {
  skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
}, t => {
  execFileSync('python3', ['-B', 'v2/testTuiPty.py', process.execPath], {
    env: { ...process.env, HOME: temporaryHome(t), NO_COLOR: '1', TERM: 'xterm' },
    timeout: 15000
  })
})
