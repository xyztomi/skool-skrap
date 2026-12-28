const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const test = require('node:test')
const { doctor, installedChromium } = require('./doctor')

test('checks local tools without printing their output', async () => {
  const lines = []
  const commands = []
  const status = await doctor({
    node: '24.0.0',
    spawn(command, args) {
      commands.push([command, ...args])
      return { status: 0, stdout: 'private output libx264 ' }
    },
    chromium: () => true,
    loopback: async () => true,
    report: line => lines.push(line)
  })
  assert.equal(status, 0)
  assert.ok(lines.every(line => line.startsWith('OK') && !line.includes('private')))
  assert.deepEqual(
    commands.find(([command]) => command === 'yt-dlp'),
    ['yt-dlp', '--ignore-config', '--version']
  )
  assert.ok(commands.some(args => args.join(' ').includes('pty.openpty()')))
})

test('reports every failure with a remedy and suppresses private diagnostics', async () => {
  const lines = []
  const status = await doctor({
    node: '23.9.0',
    spawn: command => ({ status: command === 'ffmpeg' ? 0 : 1, stdout: 'private libx264rgb ' }),
    chromium() {
      throw new Error('private path')
    },
    async loopback() {
      throw new Error('private address')
    },
    report: line => lines.push(line)
  })
  assert.equal(status, 1)
  assert.equal(lines.length, 9)
  assert.ok(lines.every(line => line.startsWith('FAIL') && !line.includes('private')))
  const output = lines.join('\n')
  for (const hint of [
    'Install yt-dlp',
    'libx264 encoder',
    'pseudo-terminal',
    'patchright install chromium',
    '127.0.0.1'
  ])
    assert.ok(output.includes(hint))
})

test('checks both executable files without starting Chromium', t => {
  const root = mkdtempSync(join(tmpdir(), 'doctor-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const browser = join(root, 'chromium-123', 'chrome')
  const directory = join(root, 'chromium_headless_shell-123', 'chrome-linux')
  mkdirSync(join(root, 'chromium-123'))
  mkdirSync(directory, { recursive: true })
  writeFileSync(browser, '', { mode: 0o700 })
  assert.throws(() => installedChromium(browser))
  writeFileSync(join(directory, 'chrome-headless-shell'), '', { mode: 0o700 })
  assert.ok(installedChromium(browser))
})
