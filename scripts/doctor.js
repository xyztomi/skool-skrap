const { spawnSync } = require('node:child_process')
const { once } = require('node:events')
const { accessSync, constants, statSync } = require('node:fs')
const { createServer } = require('node:http')
const { chromiumMetadata } = require('./test-delivery')

function installedChromium(executable = require('patchright').chromium.executablePath()) {
  return chromiumMetadata(executable).every(([file]) => {
    accessSync(file, constants.X_OK)
    return statSync(file).isFile()
  })
}

async function bindLoopback() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  server.close()
  await once(server, 'close')
  return true
}

async function doctor({
  spawn = spawnSync,
  chromium = installedChromium,
  loopback = bindLoopback,
  report = console.log,
  node = process.versions.node
} = {}) {
  let status = 0
  async function check(name, probe, remedy) {
    let passed
    try {
      passed = await probe()
    } catch {
      // Exceptions and tool output can contain private paths and configuration.
      passed = false
    }
    if (!passed) status = 1
    report(passed ? `OK   ${name}` : `FAIL ${name} — ${remedy}`)
  }

  function run(command, args, pattern) {
    const result = spawn(command, args, { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] })
    return result.status === 0 && (!pattern || pattern.test(result.stdout))
  }

  await check('Node.js 24+', () => Number(node.split('.')[0]) >= 24, 'Install Node.js 24 or newer.')
  await check('Git', () => run('git', ['--version']), 'Install Git on PATH.')
  await check('Python 3', () => run('python3', ['--version']), 'Install Python 3 on PATH.')
  await check(
    'POSIX PTY',
    () => run('python3', ['-B', '-c', 'import os, pty\nm, s = pty.openpty()\nos.close(m)\nos.close(s)']),
    'Use Python 3 on macOS or Linux with permission to allocate a pseudo-terminal.'
  )
  await check('yt-dlp', () => run('yt-dlp', ['--ignore-config', '--version']), 'Install yt-dlp on PATH.')
  await check(
    'FFmpeg with libx264',
    () => run('ffmpeg', ['-hide_banner', '-encoders'], /\slibx264\s/),
    'Install FFmpeg with the libx264 encoder on PATH.'
  )
  await check('FFprobe', () => run('ffprobe', ['-version']), 'Install FFprobe from FFmpeg on PATH.')
  await check('Patchright Chromium and headless shell', chromium, 'Run npm ci and npx patchright install chromium.')
  await check('Loopback', loopback, 'Allow Node.js to listen on an ephemeral port on 127.0.0.1.')
  return status
}

if (require.main === module) {
  doctor().then(status => {
    process.exitCode = status
  })
}

module.exports = { doctor, installedChromium }
