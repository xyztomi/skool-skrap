const { spawn } = require('node:child_process')
const { mkdirSync, mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, delimiter } = require('node:path')
const { createInterface } = require('node:readline')

async function verify(root, signal) {
  const home = join(root, 'home')
  mkdirSync(home)
  // npm run prepends the source checkout's tools. A missing dependency
  // must fail in the clone even if the calling checkout has it installed.
  const env = {
    PATH: process.env.PATH.split(delimiter)
      .filter(path => path && !path.endsWith('/node_modules/.bin'))
      .join(delimiter),
    HOME: home,
    USERPROFILE: home,
    PLAYWRIGHT_BROWSERS_PATH: join(root, 'browsers'),
    TMPDIR: root,
    GIT_CONFIG_NOSYSTEM: '1'
  }
  const source = process.cwd()
  const clone = join(root, 'repo')
  let cwd = source

  async function run(command, args, onLine) {
    signal.throwIfAborted()
    const child = spawn(command, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'ignore'] })
    let deadline
    const terminate = action => {
      if (child.pid) {
        try {
          process.kill(-child.pid, action)
        } catch (error) {
          if (error.code !== 'ESRCH') throw error
        }
      }
    }
    const stop = () => {
      terminate('SIGTERM')
      deadline = setTimeout(() => terminate('SIGKILL'), 1500)
    }
    signal.addEventListener('abort', stop, { once: true })
    const lines = createInterface({ input: child.stdout })
    let first
    lines.on('line', line => {
      first ??= line
      onLine?.(line)
    })
    try {
      const status = await new Promise((resolve, reject) => {
        child.once('error', reject)
        child.once('close', resolve)
      })
      if (status !== 0 || signal.aborted) throw new Error()
      return first
    } finally {
      clearTimeout(deadline)
      signal.removeEventListener('abort', stop)
    }
  }

  let stage
  let completed = 0
  let failures = 0
  const start = Date.now()
  const report = outcome => {
    const seconds = Math.floor((Date.now() - start) / 1000)
    console.log(`[${seconds}s] ${stage} ${outcome} · ${completed} completed · ${failures} failed`)
  }
  const timer = setInterval(() => report('running'), 15000)
  try {
    stage = 'Checkout'
    report('started')
    if (process.argv.length !== 2 || process.platform === 'win32') throw new Error()
    const head = await run('git', ['rev-parse', '--verify', 'HEAD'])
    if (!/^[0-9a-f]{40,64}$/.test(head)) throw new Error()
    await run('git', ['clone', '--quiet', '--no-local', '--no-checkout', source, clone])
    cwd = clone
    await run('git', ['checkout', '--quiet', '--detach', head])
    report(head.slice(0, 12))
    stage = 'npm ci'
    report('started')
    await run('npm', ['ci', '--include=dev'])
    stage = 'Chromium install'
    report('started')
    await run('./node_modules/.bin/patchright', ['install', 'chromium'])

    console.log(`Node ${process.versions.node} · ${process.platform} ${process.arch}`)
    for (const [name, command, ...args] of [
      ['npm', 'npm', '--version'],
      ['Patchright', process.execPath, '-p', "require('patchright/package.json').version"],
      ['Chromium', await run(process.execPath, ['-p', "require('patchright').chromium.executablePath()"]), '--version'],
      ['Python', 'python3', '--version'],
      ['yt-dlp', 'yt-dlp', '--ignore-config', '--version'],
      ['FFmpeg', 'ffmpeg', '-version'],
      ['FFprobe', 'ffprobe', '-version']
    ]) {
      stage = name
      const output = await run(command, args)
      const version = output?.match(/\d+(?:\.\d+){1,3}/)?.[0]
      if (!version) throw new Error()
      console.log(name + ' ' + version)
    }

    stage = 'Build and tests'
    report('started')
    let skipped
    await run('npm', ['test', '--', '--test-reporter=./.github/install-reporter.js'], line => {
      const match = /^(progress|total) (\d+) (\d+)(?: (\d+))?$/.exec(line)
      if (!match) return
      completed = Number(match[2])
      failures = Number(match[3])
      if (match[1] === 'total') skipped = Number(match[4])
    })
    if (!completed || failures || skipped !== 0) throw new Error()
    report('passed')
  } catch {
    report(signal.aborted ? 'cancelled' : 'failed')
    process.exitCode = 1
  } finally {
    clearInterval(timer)
  }
}

async function main() {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  process.on('SIGINT', cancel)
  process.on('SIGTERM', cancel)
  const root = mkdtempSync(join(tmpdir(), 'skool-install-'))
  try {
    await verify(root, controller.signal)
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}

main().catch(() => {
  console.error('Installation workspace unavailable or cleanup failed.')
  process.exitCode = 1
})
