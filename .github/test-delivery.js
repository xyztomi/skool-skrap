// Only this local wrapper reuses results. CI and plain npm test always run.
const { execFileSync, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { globSync, readdirSync, readFileSync, writeFileSync, rmSync, statSync, realpathSync } = require('node:fs')
const { release } = require('node:os')

function reusable(receipt, key, now, directory = '.build') {
  const age = now - receipt?.passedAt
  if (!key || receipt?.key !== key || !(age >= 0 && age < 30 * 60 * 1000)) return false
  try {
    return receipt.build === directoryKey(directory)
  } catch {
    return false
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
  if (process.env.CI || process.platform === 'win32' || run('git', 'status', '--porcelain', '--untracked-files=all'))
    return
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
    const inputs = [
      run('git', 'rev-parse', 'HEAD^{tree}'),
      process.version,
      process.arch,
      release(),
      directoryKey('node_modules'),
      run('yt-dlp', '--ignore-config', '--version'),
      run('ffmpeg', '-version'),
      run('ffprobe', '-version'),
      run('python3', '--version'),
      tools,
      env
    ]
    return createHash('sha256').update(JSON.stringify(inputs)).digest('hex')
  } catch {
    // Missing tool metadata cannot establish a match. Run the suite normally.
    return undefined
  }
}

function testDelivery() {
  if (process.argv.length > 2) throw new Error('Use npm test for custom test arguments')
  const file = run('git', 'rev-parse', '--git-path', 'delivery-test.json')
  let key = fingerprint()
  let receipt
  try {
    receipt = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    // First run or incomplete result.
  }
  if (reusable(receipt, key, Date.now())) {
    console.log(`Reusing passed npm test from ${receipt.commit} for the same tree and environment.`)
    return
  }
  try {
    rmSync(file, { force: true })
  } catch {
    console.warn('Cannot clear the previous result. Running without caching.')
    key = undefined
  }
  const result = spawnSync(process.execPath, [process.env.npm_execpath, 'test'], { stdio: 'inherit' })
  if (result.status !== 0) {
    process.exitCode = result.status || 1
    return
  }
  if (key && key === fingerprint()) {
    try {
      const commit = run('git', 'rev-parse', 'HEAD')
      writeFileSync(file, JSON.stringify({ key, commit, build: directoryKey('.build'), passedAt: Date.now() }), {
        mode: 0o600
      })
    } catch {
      console.warn('Suite passed. Could not record a reusable result.')
    }
  }
}

if (require.main === module) testDelivery()

module.exports = { reusable, chromiumMetadata, directoryKey }
