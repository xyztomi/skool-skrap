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
  writeFileSync(path, 'src/../outside.ts\n')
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
  mkdirSync(join(cwd, 'src'))
  const write = (file, text) => writeFileSync(join(cwd, file), text)
  write('src/other.ts', 'export const value = 1')
  write('src/old.ts', 'old')
  write('src/mine.ts', 'before')
  write('.gitignore', 'src/ignored.ts\n')
  git('add', '.')
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-qm', 'Base')
  const dir = join(cwd, 'snapshot')
  mkdirSync(dir)
  const read = name => readFileSync(join(dir, name), 'utf8')
  return { cwd, dir, git, write, read }
}

test('an isolated build receives only the chosen edits, additions and removals', t => {
  const { cwd, dir, git, write, read } = checkout(t)
  write('src/other.ts', 'broken = ')
  git('add', 'src/other.ts')
  write('src/mine.ts', 'after')
  write('src/new.ts', 'new')
  rmSync(join(cwd, 'src/old.ts'))
  const manifest = join(cwd, 'files.txt')
  writeFileSync(manifest, 'src/new.ts\r\n\r\nsrc/old.ts\r\n')
  snapshot(cwd, dir, overlayFiles(['src/mine.ts', '--manifest', manifest, 'src/old.ts']))
  assert.equal(read('src/mine.ts'), 'after')
  assert.equal(read('src/new.ts'), 'new')
  assert.equal(read('src/other.ts'), 'export const value = 1')
  assert.throws(() => read('src/old.ts'), { code: 'ENOENT' })
  assert.throws(() => snapshot(cwd, dir, ['../outside.ts']), /Invalid/)
})

test('--changed overlays staged and unstaged sources, renames, deletions and new fixtures', t => {
  const { cwd, dir, git, write, read } = checkout(t)
  git('mv', 'src/old.ts', 'src/renamed.ts')
  write('src/mine.ts', 'staged')
  write('package.json', '{}')
  git('add', 'src/mine.ts', 'package.json')
  write('src/mine.ts', 'latest')
  rmSync(join(cwd, 'src/other.ts'))
  mkdirSync(join(cwd, 'tests/fixtures/fragments'), { recursive: true })
  write('tests/fixtures/fragments/card.html', 'card')
  write('src/new.ts', 'new')
  write('src/ignored.ts', 'ignored')
  write('src/cookie.json', '{}')
  write('README.md', 'docs')
  mkdirSync(join(cwd, 'scripts'))
  write('scripts/check.test.js', 'test')
  const files = overlayFiles(['--changed'], cwd)
  assert.deepEqual(
    files,
    new Set([
      'src/old.ts',
      'src/renamed.ts',
      'src/mine.ts',
      'src/other.ts',
      'package.json',
      'tests/fixtures/fragments/card.html',
      'src/new.ts',
      'scripts/check.test.js'
    ])
  )
  snapshot(cwd, dir, files)
  assert.equal(read('src/mine.ts'), 'latest')
  assert.equal(read('src/renamed.ts'), 'old')
  assert.equal(read('tests/fixtures/fragments/card.html'), 'card')
  assert.throws(() => read('src/old.ts'), { code: 'ENOENT' })
  assert.throws(() => read('src/other.ts'), { code: 'ENOENT' })
})

test('--changed applies the same path and symlink checks as explicit overlays', t => {
  const { cwd, dir, write } = checkout(t)
  write('src/unsafe name.ts', 'invalid')
  assert.throws(() => snapshot(cwd, dir, overlayFiles(['--changed'], cwd)), /Invalid overlay path/)
  rmSync(join(cwd, 'src/unsafe name.ts'))
  symlinkSync('mine.ts', join(cwd, 'src/link.ts'))
  assert.throws(() => snapshot(cwd, dir, overlayFiles(['--changed'], cwd)), /Expected a regular path/)
})

test('name patterns leave overlay paths and test file validation intact', () => {
  const file = '.build/tests/journey.test.js'
  const pattern = '--test-name-pattern=two profiles'
  const overlays = ['--changed', '--manifest', 'list', 'src/edit.ts']
  assert.deepEqual(parseArgs([...overlays, pattern, '--', file]).overlays, overlays)
  assert.deepEqual(parseArgs(['--', file]).testArgs, ['--test', file])
  assert.throws(() => parseArgs(['--manifest', pattern, '--', file]), /Expected a path/)
  assert.throws(() => parseArgs(['--test-name-pattern=', '--', file]), /nonempty/)
  assert.throws(() => parseArgs(['--', pattern, file]), /Usage/)
  assert.throws(() => parseArgs([pattern, '--', '.build/tests/../bad.test.js']), /Usage/)
})

test('name filtering preserves output and failures and rejects file-only passes', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'filtered-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  mkdirSync(join(cwd, '.build/tests'), { recursive: true })
  const files = ['.build/tests/first.test.js', '.build/tests/second.test.js']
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

test('focused CLI rejects empty matches with either filter syntax', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'focus-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  writeFileSync(join(cwd, 'sample.test.js'), "require('node:test')('selected', () => {})")
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const run = (...flags) =>
    spawnSync(process.execPath, [require.resolve('./focus-tests'), ...flags, 'sample.test.js'], {
      cwd,
      env,
      encoding: 'utf8'
    })
  for (const result of [run('--test-name-pattern=missing'), run('--test-name-pattern', 'missing')]) {
    assert.equal(result.status, 1)
    assert.match(result.stderr, /No tests matched/)
  }
  assert.equal(run('--test-name-pattern=selected').status, 0)
  const custom = run('--test-reporter=tap', '--test-name-pattern=selected')
  assert.equal(custom.status, 0, custom.stderr)
  assert.match(custom.stdout, /TAP version/)
  assert.equal(run().status, 0)
})
