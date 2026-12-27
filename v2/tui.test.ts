import test from 'node:test'
import { runPty } from './testTerminal'

test('paste a lesson in an empty library and return to it without starting a download', {
  skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
}, t => {
  runPty(t, 'v2/testTuiPty.py')
})

test('authorize Firefox once and reach the running profile after restarting the terminal', {
  skip: !['darwin', 'linux'].includes(process.platform)
}, t => {
  runPty(t, 'v2/testConnectionPty.py')
})
