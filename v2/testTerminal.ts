import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

export const extensionOrigin = 'moz-extension://12345678-abcd-1234-abcd-123456789abc'

export function temporaryHome(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'share-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return home
}

export function runPty(t: TestContext, script: string, options: { env?: NodeJS.ProcessEnv; timeout?: number } = {}) {
  execFileSync('python3', ['-B', script, process.execPath], {
    env: { ...process.env, ...options.env, HOME: temporaryHome(t), NO_COLOR: '1', TERM: 'xterm' },
    timeout: options.timeout ?? 15000
  })
}

export async function startTerminal(t: TestContext, home = temporaryHome(t), args = ['personal']) {
  const terminal = spawn(process.execPath, ['.build/share.js', ...args], { env: { ...process.env, HOME: home } })
  const closed = new Promise<void>(resolve => terminal.once('close', () => resolve()))
  function stop() {
    if (terminal.exitCode === null && terminal.signalCode === null) terminal.kill('SIGKILL')
    return closed
  }
  t.after(stop)
  let errors = ''
  terminal.stderr.on('data', chunk => {
    errors += chunk
  })
  const lines = createInterface({ input: terminal.stdout })
  const outputLines = lines[Symbol.asyncIterator]()
  async function nextLine() {
    const result = await outputLines.next()
    assert.ok(!result.done, errors.trim() || 'Terminal closed unexpectedly while waiting for output')
    return result.value
  }
  const startup = setTimeout(() => {
    errors = 'Terminal did not start within 3 seconds. Check loopback access.'
    stop()
  }, 3000)
  const code = await nextLine().finally(() => clearTimeout(startup))
  const [profile, port, key] = code.split(':')
  return { diagnostics: () => errors, terminal, nextLine, code, profile, port, key }
}
