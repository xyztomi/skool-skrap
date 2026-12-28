const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync, spawnSync, spawn } = require('node:child_process')
const { copyFileSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'install-check-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, 'source')
  const scratch = join(root, 'scratch')
  mkdirSync(cwd)
  mkdirSync(scratch)
  const env = { HOME: root, TMPDIR: scratch, PATH: root + ':' + process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' }
  const git = (...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe' })
  git('init', '-q')
  writeFileSync(join(cwd, 'tracked'), 'committed')
  git('add', '.')
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-qm', 'Base')
  const check = result => {
    assert.deepEqual(
      readdirSync(scratch).filter(name => name.startsWith('skool-install-')),
      []
    )
    assert.doesNotMatch(result.stdout + result.stderr, /private-marker|install-check-/)
    return result
  }
  const args = [require.resolve('./verify-install')]
  const run = () => check(spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8' }))
  return { cwd, root, git, run, check, start: () => spawn(process.execPath, args, { cwd, env }) }
}

test('a failed clean install reports the stage, hides subprocess output and removes its workspace', t => {
  const { run, root } = fixture(t)
  writeFileSync(
    join(root, 'npm'),
    `#!/bin/sh
echo private-marker >&2
exit 1
`,
    { mode: 0o700 }
  )
  const result = run()
  assert.equal(result.status, 1)
  assert.match(result.stdout, /npm ci.*failed/)
})

test('clean checkout runs the real suite command in isolation and only reports counts and versions', t => {
  const { cwd, run, root, git } = fixture(t)
  mkdirSync(join(cwd, '.github'))
  for (const file of ['run-suite.js', 'install-reporter.js']) {
    copyFileSync(join(__dirname, file), join(cwd, '.github', file))
  }
  writeFileSync(
    join(cwd, '.github', 'example.test.js'),
    `
    const test = require('node:test')
    test('private-marker', () => console.log('private-marker'))
  `
  )
  git('add', '.')
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-qm', 'Example')
  writeFileSync(join(cwd, 'tracked'), 'dirty')
  writeFileSync(
    join(root, 'npm'),
    `#!/bin/sh
set -eu
case "$1" in
  --version) echo 11.0.0 ;;
  ci)
    test "$(cat tracked)" = committed
    test "$HOME" != "$(dirname "$0")"
    test ! -e "$PLAYWRIGHT_BROWSERS_PATH"
    mkdir -p node_modules/.bin node_modules/patchright
    echo '{"version":"1.2.3"}' > node_modules/patchright/package.json
    printf '#!/bin/sh\\nmkdir "$PLAYWRIGHT_BROWSERS_PATH"\\n' > node_modules/.bin/patchright
    chmod +x node_modules/.bin/patchright
    echo 'exports.chromium = { executablePath: () => "chrome" }' > node_modules/patchright/index.js ;;
  test)
    test -d "$PLAYWRIGHT_BROWSERS_PATH"
    shift 2
    exec node .github/run-suite.js "$@" ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o700 }
  )
  for (const tool of ['chrome', 'python3', 'yt-dlp', 'ffmpeg', 'ffprobe']) {
    writeFileSync(join(root, tool), '#!/bin/sh\necho "version 1.2.3 private-marker"\n', { mode: 0o700 })
  }
  const result = run()
  assert.equal(result.status, 0, result.stdout)
  assert.match(result.stdout, /Chromium 1\.2\.3/)
  assert.match(result.stdout, /passed · 1 completed · 0 failed/)
})

test('a failing test produces numeric progress and a nonzero status without exposing diagnostics', t => {
  const dir = mkdtempSync(join(tmpdir(), 'install-progress-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, '.build'))
  writeFileSync(
    join(dir, '.build', 'example.test.js'),
    `
    const test = require('node:test')
    test('private-marker', () => { throw new Error('private-marker') })
    test.skip('optional', () => {})
  `
  )
  const result = spawnSync(
    process.execPath,
    [require.resolve('./run-suite'), '--test-reporter=' + require.resolve('./install-reporter')],
    {
      cwd: dir,
      env: { PATH: process.env.PATH },
      encoding: 'utf8'
    }
  )
  assert.equal(result.status, 1)
  assert.doesNotMatch(result.stdout + result.stderr, /private-marker/)
  assert.match(result.stdout, /progress 1 1/)
  assert.match(result.stdout, /total 2 1 1/)
})

test('Ctrl+C cancels the install and removes its temporary checkout', { timeout: 30000 }, async t => {
  const { root, start, check } = fixture(t)
  writeFileSync(join(root, 'npm'), '#!/bin/sh\nexec sleep 10\n', { mode: 0o700 })
  const child = start()
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', chunk => {
    stdout += chunk
    if (chunk.toString().includes('npm ci started')) child.kill('SIGINT')
  })
  child.stderr.on('data', chunk => {
    stderr += chunk
  })
  const status = await new Promise(resolve => child.once('close', resolve))
  check({ status, stdout, stderr })
  assert.equal(status, 1)
  assert.match(stdout, /npm ci cancelled/)
})
