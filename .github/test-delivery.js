// Only this local wrapper reuses results. CI and plain npm test always run.
const { execFileSync, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { globSync, readdirSync, readFileSync, writeFileSync, rmSync, statSync, realpathSync } = require('node:fs')
const { release } = require('node:os')

function missReason(receipt, inputs, now, directory = '.build') {
  if (!inputs) return 'verification inputs unavailable'
  if (!receipt?.inputs || !Number.isFinite(receipt.passedAt)) return 'no compatible receipt'
  const age = now - receipt.passedAt
  if (age < 0 || age >= 30 * 60 * 1000) return 'receipt expired or timestamp in future'
  // Only labels from our own fingerprint may appear in output.
  const changed = Object.keys(inputs).filter(label => inputs[label] !== receipt.inputs[label])
  if (changed.length) return 'changed inputs: ' + changed.join(', ')
  try {
    if (receipt.build !== directoryKey(directory)) return 'compiled output changed'
  } catch {
    return 'compiled output unavailable'
  }
}

function run(command, ...args) {
  return execFileSync(command, args, { encoding: 'utf8' }).trim()
}

function metadata(file) {
  const path = realpathSync(file)
  const { size, mtimeMs, mode } = statSync(path)
  return [path, size, mtimeMs, mode]
}

function directoryKey(directory) {
  const hash = createHash('sha256')
  for (const entry of readdirSync(directory, { recursive: true }).sort()) {
    hash.update(JSON.stringify([entry, ...metadata(`${directory}/${entry}`)]))
  }
  return hash.digest('hex')
}

// Playwright uses a separate executable for default headless launches.
// Only reuse with an unambiguous matching revision in its POSIX cache.
function chromiumMetadata(executable) {
  const match = executable.match(/^(.*)\/chromium-(\d+)\//)
  if (!match) throw new Error('Unknown Chromium layout')
  const cwd = `${match[1]}/chromium_headless_shell-${match[2]}`
  const shells = globSync('*/chrome-headless-shell', { cwd })
  if (shells.length !== 1) throw new Error('Unknown headless shell layout')
  return [metadata(executable), metadata(`${cwd}/${shells[0]}`)]
}

function fingerprint() {
  if (process.env.CI) return { reason: 'CI always runs the suite' }
  if (process.platform === 'win32') return { reason: 'unsupported platform' }
  if (run('git', 'status', '--porcelain', '--untracked-files=all')) return { reason: 'working tree has changes' }
  let stage = 'browser and tool metadata'
  try {
    const { chromium, firefox } = require('playwright')
    const files = [
      process.execPath,
      process.env.npm_execpath,
      'node_modules/.package-lock.json',
      firefox.executablePath(),
      require('patchright').chromium.executablePath(),
      ...['python3', 'ffmpeg', 'ffprobe', 'yt-dlp'].map(tool => run('which', tool))
    ]
    const tools = [...files.map(metadata), ...chromiumMetadata(chromium.executablePath())]
    // Git exports hook bookkeeping that is absent during a direct invocation.
    const env = Object.keys(process.env)
      .sort()
      .filter(name => !/^(GIT_(PREFIX|DIR|EXEC_PATH|REFLOG_ACTION)|SHLVL|_|OLDPWD)$/.test(name))
      .map(name => [name, process.env[name]])
    const inputs = {}
    const record = (label, read) => {
      stage = label
      inputs[label] = createHash('sha256').update(JSON.stringify(read())).digest('hex')
    }
    record('tree', () => run('git', 'rev-parse', 'HEAD^{tree}'))
    record('runtime', () => [process.version, process.arch, release()])
    record('dependencies', () => directoryKey('node_modules'))
    record('yt-dlp', () => run('yt-dlp', '--ignore-config', '--version'))
    record('ffmpeg', () => run('ffmpeg', '-version'))
    record('ffprobe', () => run('ffprobe', '-version'))
    record('python3', () => run('python3', '--version'))
    record('tool files', () => tools)
    record('environment', () => env)
    return { inputs }
  } catch {
    return { reason: stage + ' unavailable' }
  }
}

function testDelivery() {
  if (process.argv.length > 2) throw new Error('Use npm test for custom test arguments')
  const file = run('git', 'rev-parse', '--git-path', 'delivery-test.json')
  let { inputs, reason } = fingerprint()
  let receipt
  try {
    receipt = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    reason ??= 'receipt missing or unreadable'
  }
  reason ??= missReason(receipt, inputs, Date.now())
  if (!reason) {
    console.log(`Reusing passed npm test from ${receipt.commit} for the same tree and environment.`)
    return
  }
  try {
    console.warn('Running npm test because ' + reason + '.')
    rmSync(file, { force: true })
  } catch {
    console.warn('Cannot clear the previous result. Running without caching.')
    inputs = undefined
  }
  const result = spawnSync(process.execPath, [process.env.npm_execpath, 'test'], { stdio: 'inherit' })
  if (result.status !== 0) {
    process.exitCode = result.status || 1
    return
  }
  if (inputs) {
    const after = fingerprint()
    if (after.reason || JSON.stringify(inputs) !== JSON.stringify(after.inputs)) {
      console.warn('No reusable result: ' + (after.reason ?? 'verification inputs changed during the run'))
      return
    }
    try {
      const commit = run('git', 'rev-parse', 'HEAD')
      writeFileSync(file, JSON.stringify({ inputs, commit, build: directoryKey('.build'), passedAt: Date.now() }), {
        mode: 0o600
      })
    } catch {
      console.warn('Suite passed. Could not record a reusable result.')
    }
  }
}

if (require.main === module) testDelivery()

module.exports = { missReason, chromiumMetadata, directoryKey }
