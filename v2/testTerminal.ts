import type { TestContext } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export function temporaryHome(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'terminal-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return home
}

export async function runPty(
  t: TestContext,
  script: string,
  options: { env?: NodeJS.ProcessEnv; timeout?: number } = {}
) {
  await promisify(execFile)('python3', ['-B', script, process.execPath], {
    env: { ...process.env, ...options.env, HOME: temporaryHome(t), NO_COLOR: '1', TERM: 'xterm' },
    timeout: options.timeout ?? 15000
  })
}
