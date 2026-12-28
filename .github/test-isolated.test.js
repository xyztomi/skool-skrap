const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { overlayFiles, parseArgs, snapshot } = require('./test-isolated')

test('manifest entries use the same overlay path checks as explicit files', t => {
  const dir = mkdtempSync(join(tmpdir(), 'manifest-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'files.txt')
  writeFileSync(path, 'v2/../outside.ts\n')
  assert.throws(() => snapshot(dir, dir, overlayFiles(['--manifest', path])), /Invalid overlay path/)
  assert.throws(() => overlayFiles(['--manifest']), /Expected a path/)
})

function checkout(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'parallel-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' }
    })
  git('init', '-q')
  mkdirSync(join(cwd, 'v2'))
  const write = (file, text) => writeFileSync(join(cwd, file), text)
  write('v2/other.ts', 'export const value = 1')
  write('v2/old.ts', 'old')
  write('v2/mine.ts', 'before')
  write('.gitignore', 'v2/ignored.ts\n')
  git('add', '.')
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-qm', 'Base')
  const dir = join(cwd, 'snapshot')
  mkdirSync(dir)
  const read = name => readFileSync(join(dir, name), 'utf8')
  return { cwd, dir, git, write, read }
}

test('an isolated build receives only the chosen edits, additions and removals', t => {
  const { cwd, dir, git, write, read } = checkout(t)
  write('v2/other.ts', 'broken = ')
  git('add', 'v2/other.ts')
  write('v2/mine.ts', 'after')
  write('v2/new.ts', 'new')
  rmSync(join(cwd, 'v2/old.ts'))
  const manifest = join(cwd, 'files.txt')
  writeFileSync(manifest, 'v2/new.ts\r\n\r\nv2/old.ts\r\n')
  snapshot(cwd, dir, overlayFiles(['v2/mine.ts', '--manifest', manifest, 'v2/old.ts']))
  assert.equal(read('v2/mine.ts'), 'after')
  assert.equal(read('v2/new.ts'), 'new')
  assert.equal(read('v2/other.ts'), 'export const value = 1')
  assert.throws(() => read('v2/old.ts'), { code: 'ENOENT' })
  assert.throws(() => snapshot(cwd, dir, ['../outside.ts']), /Invalid/)
})

test('--changed overlays staged and unstaged sources, renames, deletions and new fixtures', t => {
  const { cwd, dir, git, write, read } = checkout(t)
  git('mv', 'v2/old.ts', 'v2/renamed.ts')
  write('v2/mine.ts', 'staged')
  write('package.json', '{}')
  git('add', 'v2/mine.ts', 'package.json')
  write('v2/mine.ts', 'latest')
  rmSync(join(cwd, 'v2/other.ts'))
  mkdirSync(join(cwd, 'v2/fixtures/fragments'), { recursive: true })
  write('v2/fixtures/fragments/card.html', 'card')
  write('v2/new.ts', 'new')
  write('v2/ignored.ts', 'ignored')
  write('v2/cookie.json', '{}')
  write('README.md', 'docs')
  mkdirSync(join(cwd, '.github'))
  write('.github/check.test.js', 'test')
  const files = overlayFiles(['--changed'], cwd)
  assert.deepEqual(
    files,
    new Set([
      'v2/old.ts',
      'v2/renamed.ts',
      'v2/mine.ts',
      'v2/other.ts',
      'package.json',
      'v2/fixtures/fragments/card.html',
      'v2/new.ts',
      '.github/check.test.js'
    ])
  )
  snapshot(cwd, dir, files)
  assert.equal(read('v2/mine.ts'), 'latest')
  assert.equal(read('v2/renamed.ts'), 'old')
  assert.equal(read('v2/fixtures/fragments/card.html'), 'card')
  assert.throws(() => read('v2/old.ts'), { code: 'ENOENT' })
  assert.throws(() => read('v2/other.ts'), { code: 'ENOENT' })
})

test('--changed applies the same path and symlink checks as explicit overlays', t => {
  const { cwd, dir, write } = checkout(t)
  write('v2/unsafe name.ts', 'invalid')
  assert.throws(() => snapshot(cwd, dir, overlayFiles(['--changed'], cwd)), /Invalid overlay path/)
  rmSync(join(cwd, 'v2/unsafe name.ts'))
  symlinkSync('mine.ts', join(cwd, 'v2/link.ts'))
  assert.throws(() => snapshot(cwd, dir, overlayFiles(['--changed'], cwd)), /Expected a regular path/)
})

test('name patterns leave overlay paths and test file validation intact', () => {
  const file = '.build/journey.test.js'
  const pattern = '--test-name-pattern=two profiles'
  const overlays = ['--changed', '--manifest', 'list', 'v2/edit.ts']
  assert.deepEqual(parseArgs([...overlays, pattern, '--', file]).overlays, overlays)
  assert.deepEqual(parseArgs(['--', file]).testArgs, ['--test', file])
  assert.throws(() => parseArgs(['--manifest', pattern, '--', file]), /Expected a path/)
  assert.throws(() => parseArgs(['--test-name-pattern=', '--', file]), /nonempty/)
  assert.throws(() => parseArgs(['--', pattern, file]), /Usage/)
  assert.throws(() => parseArgs([pattern, '--', '.build/../bad.test.js']), /Usage/)
})

test('name filtering preserves output and failures and rejects file-only passes', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'filtered-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  mkdirSync(join(cwd, '.build'))
  const files = ['.build/first.test.js', '.build/second.test.js']
  writeFileSync(join(cwd, files[0]), "require('node:test')('other', () => {})")
  writeFileSync(
    join(cwd, files[1]),
    `const test = require('node:test')
    test('two profiles', () => console.log('ran selected test'))
    test('broken', () => { throw new Error('selected failure') })`
  )
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const run = pattern => {
    const { testArgs } = parseArgs(['--changed', `--test-name-pattern=${pattern}`, '--', ...files])
    return spawnSync(process.execPath, testArgs, { cwd, env, encoding: 'utf8' })
  }
  const pass = run('two profiles')
  assert.equal(pass.status, 0, pass.stderr)
  assert.match(pass.stdout, /ran selected test/)
  const fail = run('broken')
  assert.equal(fail.status, 1)
  assert.match(fail.stdout, /selected failure/)
  const empty = run('missing')
  assert.equal(empty.status, 1)
  assert.match(empty.stderr, /No tests matched/)
})
