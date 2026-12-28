const assert = require('node:assert/strict')
const test = require('node:test')
const { execFileSync } = require('node:child_process')
const { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { dirname, join } = require('node:path')
const { missReason, chromiumMetadata, directoryKey } = require('./test-delivery')
const { deliveryProblems, isProjectOrigin } = require('./verify-delivery')

function temporaryDirectory(t) {
  const root = mkdtempSync(join(tmpdir(), 'delivery-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

const delivered = {
  pr: { state: 'MERGED', baseRefName: 'main', headRefName: 'feat/menu', isCrossRepository: false },
  issues: [{ number: 28, state: 'CLOSED' }],
  branch: 'main',
  local: ['main', 'unrelated'],
  remote: ['main', 'unrelated'],
  main: 'abc',
  tracking: 'abc',
  live: 'abc',
  containsMerge: true,
  dirty: false
}

test('delivery verifies only the completed branch and its issues', () => {
  assert.deepEqual(deliveryProblems(delivered), [])
  assert.deepEqual(deliveryProblems({ ...delivered, issues: [] }), [])
  for (const difference of [
    { pr: { ...delivered.pr, state: 'OPEN' } },
    { pr: { ...delivered.pr, baseRefName: 'other' } },
    { pr: { ...delivered.pr, isCrossRepository: true } },
    { issues: [{ number: 28, state: 'OPEN' }] },
    { local: ['main', 'feat/menu'] },
    { remote: ['main', 'feat/menu'] },
    { branch: 'other' },
    { main: 'def' },
    { tracking: 'def' },
    { live: 'def' },
    { containsMerge: false },
    { dirty: true }
  ]) {
    assert.ok(deliveryProblems({ ...delivered, ...difference }).length, JSON.stringify(difference))
  }
})

test('only a recent successful matching local suite may be reused', () => {
  const now = Date.now()
  const receipt = { passedAt: now, inputs: { tree: 'matching' }, build: directoryKey(__dirname) }
  assert.equal(missReason(receipt, { tree: 'matching' }, now, __dirname), undefined)
  assert.ok(missReason(receipt, { tree: 'changed' }, now, __dirname))
  assert.ok(missReason(receipt, { tree: 'matching' }, now + 31 * 60 * 1000, __dirname))
  assert.ok(missReason(receipt, { tree: 'matching' }, now - 1, __dirname))
  assert.ok(missReason(null, receipt.inputs, now))
  assert.ok(missReason({}, undefined, now))
})

test('verification rejects forks even when their main branch matches', () => {
  assert.ok(isProjectOrigin('https://github.com/xyztomi/skool-skrap.git'))
  assert.ok(isProjectOrigin('git@github.com:xyztomi/skool-skrap.git'))
  assert.ok(!isProjectOrigin('https://github.com/fork/skool-skrap.git'))
  assert.ok(!isProjectOrigin('https://other.example/xyztomi/skool-skrap.git'))
})

test('changing or removing the Chromium headless shell invalidates tool metadata', {
  skip: process.platform === 'win32'
}, t => {
  const root = temporaryDirectory(t)
  const chrome = join(root, 'chromium-1260', 'chrome')
  const shell = join(root, 'chromium_headless_shell-1260', 'chrome-linux', 'chrome-headless-shell')
  mkdirSync(dirname(chrome), { recursive: true })
  mkdirSync(dirname(shell), { recursive: true })
  writeFileSync(chrome, 'chrome')
  writeFileSync(shell, 'shell')
  const initial = chromiumMetadata(chrome)
  writeFileSync(shell, 'new shell')
  assert.notDeepEqual(chromiumMetadata(chrome), initial)
  rmSync(shell)
  assert.throws(() => chromiumMetadata(chrome))
})

test('losing the launcher or native compiler invalidates the dependency key', t => {
  const root = temporaryDirectory(t)
  const launcher = join(root, '.bin', 'tsc')
  const binary = join(root, '@typescript', 'platform', 'tsc')
  for (const file of [launcher, binary]) {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, 'tool')
  }
  for (const file of [launcher, binary]) {
    const before = directoryKey(root)
    rmSync(file)
    assert.notEqual(directoryKey(root), before)
    writeFileSync(file, 'tool')
  }
})

test('compiled tests left by another branch prevent reuse', t => {
  const root = temporaryDirectory(t)
  writeFileSync(join(root, 'current.test.js'), 'test()')
  const now = Date.now()
  const receipt = { passedAt: now, inputs: { tree: 'same-tree' }, build: directoryKey(root) }
  assert.equal(missReason(receipt, { tree: 'same-tree' }, now, root), undefined)
  writeFileSync(join(root, 'other-branch.test.js'), 'test()')
  assert.ok(missReason(receipt, { tree: 'same-tree' }, now, root))
})

test('an unusable receipt path still runs the suite without deleting the directory', t => {
  const cwd = temporaryDirectory(t)
  const env = { PATH: process.env.PATH, CI: 'true', npm_execpath: join(cwd, 'npm.js') }
  execFileSync('git', ['init', '-q'], { cwd, env })
  const receipt = join(cwd, '.git', 'delivery-test.json')
  mkdirSync(receipt)
  writeFileSync(env.npm_execpath, 'console.log(process.argv[2])')
  const output = execFileSync(process.execPath, [require.resolve('./test-delivery')], {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  })
  assert.equal(output.trim(), 'test')
  writeFileSync(join(receipt, 'still-present'), 'ok')
})

test('the build removes obsolete JavaScript while preserving current output and unrelated files', t => {
  const root = temporaryDirectory(t)
  const output = join(root, '.build')
  mkdirSync(output)
  mkdirSync(join(root, 'tests'))
  mkdirSync(join(output, 'tests'))
  writeFileSync(join(root, 'tests', 'current.test.ts'), '')
  for (const name of ['tests/current.test.js', 'tests/old.test.js', 'old.js', 'notes.txt'])
    writeFileSync(join(output, name), '')
  execFileSync(process.execPath, [require.resolve('./clean-build')], { cwd: root })
  assert.deepEqual(readdirSync(output).sort(), ['notes.txt', 'tests'])
  assert.deepEqual(readdirSync(join(output, 'tests')), ['current.test.js'])
})

test('cache misses identify changed inputs without printing environment values', t => {
  const root = temporaryDirectory(t)
  const now = Date.now()
  const receipt = { passedAt: now, build: directoryKey(root), inputs: { environment: 'secret-before', tree: 'one' } }
  assert.equal(missReason(receipt, receipt.inputs, now, root), undefined)
  assert.equal(
    missReason(receipt, { environment: 'secret-after', tree: 'two' }, now, root),
    'changed inputs: environment, tree'
  )
  assert.match(missReason(receipt, receipt.inputs, now + 31 * 60000, root), /expired/)
  writeFileSync(join(root, 'changed.js'), 'x')
  assert.match(missReason(receipt, receipt.inputs, now, root), /compiled output/)
})

test('pre-push runs changed-file lint without duplicating the CI suite', { skip: process.platform === 'win32' }, t => {
  const cwd = temporaryDirectory(t)
  writeFileSync(join(cwd, 'npm'), '#!/bin/sh\necho "$@"\n', { mode: 0o700 })
  const result = execFileSync('sh', [join(__dirname, '..', '.githooks', 'pre-push')], {
    cwd,
    env: { ...process.env, PATH: cwd + ':' + process.env.PATH },
    input: 'refs/heads/work abc refs/heads/work def\n',
    encoding: 'utf8'
  })
  assert.equal(result.trim(), 'run lint:changed -- def')
})
