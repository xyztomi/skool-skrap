import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

export const extensionOrigin = 'moz-extension://12345678-abcd-1234-abcd-123456789abc'

export async function startTerminal(t: TestContext) {
  const terminal = spawn(process.execPath, ['.build/share.js', 'personal'])
  t.after(() => { terminal.kill() })
  let errors = ''
  terminal.stderr.on('data', chunk => { errors += chunk })
  const lines = createInterface({ input: terminal.stdout })
  const outputLines = lines[Symbol.asyncIterator]()
  async function nextLine() {
    const result = await outputLines.next()
    assert.ok(!result.done, errors.trim() || 'Terminal closed unexpectedly while waiting for output')
    return result.value
  }
  const startup = setTimeout(() => {
    errors = 'Terminal did not start within 3 seconds. Check loopback access.'
    terminal.kill()
  }, 3000)
  const code = await nextLine().finally(() => clearTimeout(startup))
  const [profile, port, key] = code.split(':')
  return { terminal, nextLine, code, profile, port, key }
}
