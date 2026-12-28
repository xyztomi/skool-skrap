const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const test = require('node:test')

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'markdown-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = { HOME: cwd, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' }
  const git = (...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe' })
  const write = (file, text) => writeFileSync(join(cwd, file), text)
  git('init', '-b', 'main')
  mkdirSync(join(cwd, 'docs'))
  write('README.md', '[guide](docs/guide.md#run-tests-1)\n[license](LICENSE)')
  write('docs/guide.md', '# Run `tests`!\n## Run tests\n[back](../README.md)')
  write('LICENSE', 'Example')
  git('add', '.')
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-m', 'Initial')
  const lint = () =>
    spawnSync(process.execPath, [join(__dirname, 'check-changed.js'), 'HEAD'], { cwd, env, encoding: 'utf8' })
  return { git, write, lint }
}

test('reports broken relative links and local anchors with file and line', t => {
  const { write, lint } = fixture(t)
  write('docs/new.md', '# Intro\n[ok](#intro) [bad](#gone)\n[missing]: ../lost.md')
  const result = lint()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /docs\/new.md:2: .*#gone/)
  assert.match(result.stderr, /docs\/new.md:3: .*\.\.\/lost.md/)
  assert.doesNotMatch(result.stderr, /#intro/)
})

test('checks inbound links from unchanged documents after renames and heading edits', t => {
  const { git, write, lint } = fixture(t)
  git('mv', 'LICENSE', 'COPYING')
  write('docs/guide.md', '# Run tests\n```md\n# Run tests\n```')
  const result = lint()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /README.md:1: .*guide.md#run-tests-1/)
  assert.match(result.stderr, /README.md:2: .*LICENSE/)
})

test('accepts valid links and ignores external destinations and code examples', t => {
  const { write, lint } = fixture(t)
  write(
    'docs/new file.md',
    [
      '# Overview ##',
      '[guide](guide.md#run-tests "Guide") [self](new%20file.md#overview)',
      '<!-- [example](missing) -->',
      '[site](https://example.org#other) [mail](mailto:a@example.org) [cdn](//example.org)',
      '`[example](missing)`',
      '~~~md',
      '[example](missing)',
      '~~~',
      '    [example](missing)'
    ].join('\n')
  )
  const result = lint()
  assert.equal(result.status, 0, result.stderr)
})

test('checks nested list continuations and parenthesized paths while skipping list code', t => {
  const { write, lint } = fixture(t)
  write('docs/guide(v2).md', '# Heading')
  write(
    'docs/steps.md',
    [
      '1. Verify',
      '   - Open [guide](guide(v2).md#heading)',
      '     and [checklist](#missing).',
      '',
      '         [code](missing.md)'
    ].join('\n')
  )
  const result = lint()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /steps.md:3: .*#missing/)
  assert.doesNotMatch(result.stderr, /missing target/)
})
