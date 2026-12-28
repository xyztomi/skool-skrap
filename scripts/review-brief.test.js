const assert = require('node:assert/strict')
const test = require('node:test')
const { execFileSync } = require('node:child_process')
const { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'review-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = { HOME: cwd, PATH: cwd + ':' + process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' }
  const run = (command, ...args) => execFileSync(command, args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim()
  const git = (...args) => run('git', ...args)
  const review = (...args) => run('sh', 'scripts/review.sh', ...args)
  const record = (input, ...args) =>
    execFileSync('sh', ['scripts/review.sh', '--record', ...args], { cwd, env, input, encoding: 'utf8', stdio: 'pipe' })
  const readBrief = (...args) => {
    const output = review(...args)
    assert.doesNotMatch(output, /private/)
    const file = join(cwd, output.match(/^Review brief: (.+)$/m)[1])
    const data = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(data.fileCount, data.files.length)
    assert.ok(output.split('\n').includes('Review files: ' + data.fileCount))
    if (args[0] === '--all') {
      assert.doesNotMatch(output, /Reviewed range:/)
      assert.ok(output.endsWith('Review snapshot: ' + data.head))
    } else assert.ok(output.endsWith('Reviewed range: ' + data.range))
    return { data, file }
  }
  git('init', '-b', 'main')
  git('config', 'user.name', 'Reviewer')
  git('config', 'user.email', 'review@example.org')
  git('remote', 'add', 'origin', '.')
  mkdirSync(join(cwd, 'scripts'))
  for (const file of ['review.sh', 'review-brief.js', 'check-review.js']) {
    copyFileSync(join(__dirname, file), join(cwd, 'scripts', file))
  }
  writeFileSync(
    join(cwd, 'gh'),
    `#!/bin/sh
case "$1 $3" in
  "issue 9") echo '{"number":9,"title":"Child","body":"private task","parent":{"number":2}}' ;;
  "issue 2") echo '{"number":2,"title":"Parent","body":"private spec"}' ;;
  "api ") base=$(git rev-parse main)
    head=$(git rev-parse HEAD)
    printf '{"base":{"sha":"%s","ref":"main"},"head":{"sha":"%s"},"body":"Reviewed range: %s...%s"}' \\
      "$base" "$head" "$base" "$head" ;;
  *) exit 1 ;;
esac\n`,
    { mode: 0o700 }
  )
  const commit = message => {
    writeFileSync(join(cwd, 'changed file'), message)
    git('add', '.')
    git('commit', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  const base = commit('Initial')
  git('switch', '-c', 'feat/test')
  const head = commit('First')
  const brief = (...args) => readBrief('--brief', ...args)
  const all = () => readBrief('--all')
  return { git, brief, all, review, record, commit, base, head }
}

test('all inventories the complete tracked snapshot offline on a single-commit main', t => {
  const { git, all, base, review } = fixture(t)
  git('switch', 'main')
  git('remote', 'remove', 'origin')
  const { file, data } = all()
  assert.equal(data.scope, 'all')
  assert.equal(data.fileCount, 5)
  assert.equal(data.head, base)
  assert.equal(data.base, null)
  assert.equal(data.range, null)
  assert.equal(data.issue, null)
  assert.deepEqual(data.commits, [base + ' Initial'])
  assert.deepEqual(data.files, [
    'changed file',
    'gh',
    'scripts/check-review.js',
    'scripts/review-brief.js',
    'scripts/review.sh'
  ])
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(git('status', '--porcelain'), '')
  assert.throws(() => review('--all', '9'), /Use npm/)
  assert.throws(() => review('--brief', '--all'), /Use npm/)
  git('mv', 'changed file', 'renamed')
  assert.throws(() => all(), /Commit or set aside/)
})

test('all keeps separate notes and tracks forward revisions while refreshing the inventory', t => {
  const { all, brief, git, head } = fixture(t)
  const { file, data } = all()
  data.findings.push('private finding')
  data.verification.push('private verification')
  writeFileSync(file, JSON.stringify(data))
  assert.notEqual(brief().file, file)
  assert.deepEqual(all().data, data)
  git('mv', 'changed file', 'renamed')
  git('commit', '-m', 'Rename')
  const revised = all().data
  assert.equal(revised.incrementalRange, head + '..' + git('rev-parse', 'HEAD'))
  assert.ok(revised.files.includes('renamed'))
  assert.ok(!revised.files.includes('changed file'))
  assert.deepEqual(revised.findings, [])
  assert.deepEqual(revised.verification, [])
  assert.deepEqual(revised.history, [{ base: null, head, findings: data.findings, verification: data.verification }])
  git('commit', '--amend', '-m', 'Rewrite')
  assert.equal(all().data.incrementalRange, null)
})

test('brief pins scope and keeps issue requirements private and separate from maintenance', t => {
  const { base, head, brief, review, git } = fixture(t)
  const { data, file } = brief('9')
  assert.equal(data.range, base + '...' + head)
  assert.deepEqual(data.files, ['changed file'])
  assert.equal(data.fileCount, 1)
  assert.deepEqual(data.commits, [head + ' First'])
  assert.equal(data.issue.body, 'private task')
  assert.equal(data.issue.parent.body, 'private spec')
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(brief().data.issue, null)
  assert.equal(git('status', '--porcelain'), '')
  assert.match(review(), /Inspect the full patch/)
  assert.match(review('9'), /PR #9 matches/)
  assert.throws(() => review('--brief', 'invalid'), /Use npm/)
  assert.throws(() => review('--brief', '9', '2'), /Use npm/)
})

test('only forward revisions on an unchanged base get an incremental range', t => {
  const { base, head, brief, commit, git } = fixture(t)
  const { data, file } = brief()
  data.findings.push('Check edge case')
  data.verification.push('Fixture passed')
  writeFileSync(file, JSON.stringify(data))
  assert.deepEqual(brief().data, data)
  const next = commit('Fix')
  const revised = brief().data
  assert.deepEqual(revised.history, [{ base, head, findings: data.findings, verification: data.verification }])
  assert.deepEqual(revised.findings, [])
  assert.deepEqual(revised.verification, [])
  assert.equal(revised.incrementalRange, head + '..' + next)
  assert.deepEqual(brief().data, revised)
  git('commit', '--amend', '-m', 'Replacement')
  assert.equal(brief().data.incrementalRange, null)
  git('branch', '-f', 'main', head)
  commit('Follow-up')
  assert.equal(brief().data.incrementalRange, null)
  writeFileSync(file, 'private invalid JSON')
  assert.throws(() => brief(), /Could not prepare/)
  assert.equal(readFileSync(file, 'utf8'), 'private invalid JSON')
})

test('changed parent requirements restart review even on the same revision', t => {
  const { brief, commit } = fixture(t)
  brief('9')
  commit('Fix')
  const { data, file } = brief('9')
  assert.ok(data.incrementalRange)
  data.issue.parent.body = 'Earlier requirements'
  data.verification.push('Prior tests')
  writeFileSync(file, JSON.stringify(data))
  const updated = brief('9').data
  assert.equal(updated.incrementalRange, null)
  assert.deepEqual(updated.verification, [])
  assert.equal(updated.history.at(-1).issue.parent.body, 'Earlier requirements')
  assert.deepEqual(updated.history.at(-1).verification, ['Prior tests'])
  assert.deepEqual(brief('9').data, updated)
})

test('record appends private revision notes to the selected scope offline and retains them in history', t => {
  const { git, brief, all, record, head, commit } = fixture(t)
  const issue = brief('9')
  const maintenance = brief()
  const snapshot = all()
  git('remote', 'remove', 'origin')
  assert.doesNotMatch(record('private finding\n', 'finding', '9'), /private/)
  record('Tests passed', 'verification', '9')
  record('Browser passed', 'live', '9')
  record('Maintenance', 'finding')
  record('Snapshot', 'verification', '--all')
  const read = ({ file }) => JSON.parse(readFileSync(file, 'utf8'))
  const findings = [{ revision: head, kind: 'finding', note: 'private finding' }]
  const verification = [
    { revision: head, kind: 'verification', note: 'Tests passed' },
    { revision: head, kind: 'live', note: 'Browser passed' }
  ]
  assert.deepEqual(read(issue), { ...issue.data, findings, verification })
  assert.equal(statSync(issue.file).mode & 0o777, 0o600)
  assert.deepEqual(read(maintenance).findings, [{ revision: head, kind: 'finding', note: 'Maintenance' }])
  assert.deepEqual(read(snapshot).verification, [{ revision: head, kind: 'verification', note: 'Snapshot' }])
  git('remote', 'add', 'origin', '.')
  commit('Fix')
  const revised = brief('9').data
  assert.deepEqual(revised.history, [{ base: issue.data.base, head, findings, verification }])
  record('Retested', 'verification', '9')
  assert.deepEqual(brief('9').data.history, revised.history)
})

test('record rejects unsafe input and missing, busy, dirty, stale or invalid briefs without overwriting', t => {
  const { git, brief, review, record, commit } = fixture(t)
  const append = () => record('private note', 'finding')
  assert.throws(append, /Could not record/)
  const { file } = brief()
  const before = readFileSync(file, 'utf8')
  // Argument and worktree checks exit before reading stdin. Piping a note can race that exit.
  for (const args of [[], ['unknown'], ['live', 'bad'], ['live', '--all', '9']])
    assert.throws(() => review('--record', ...args), /Use npm/)
  for (const input of [' ', 'two\nlines', 'https://private.invalid', 'Cookie: private', '\0'])
    assert.throws(() => record(input, 'live'), /Could not record/)
  writeFileSync(file + '.lock', 'busy')
  assert.throws(append, /Could not record/)
  assert.equal(readFileSync(file + '.lock', 'utf8'), 'busy')
  rmSync(file + '.lock')
  git('mv', 'changed file', 'renamed')
  assert.throws(() => review('--record', 'finding'), /Commit or set aside/)
  commit('Next')
  assert.throws(append, /Could not record/)
  assert.equal(readFileSync(file, 'utf8'), before)
  writeFileSync(file, 'private malformed JSON')
  assert.throws(append, error => /Could not record/.test(error.message) && !error.message.includes('private'))
  assert.equal(readFileSync(file, 'utf8'), 'private malformed JSON')
})

test('refresh repairs an incomplete inventory and upgrades earlier briefs', t => {
  const { all } = fixture(t)
  const { file, data } = all()
  for (const stale of [
    { ...data, files: data.files.slice(1) },
    { ...data, fileCount: undefined }
  ]) {
    writeFileSync(file, JSON.stringify(stale))
    assert.deepEqual(all().data, data)
  }
})
