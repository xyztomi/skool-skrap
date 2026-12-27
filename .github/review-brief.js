// review.sh checks the working tree for both snapshots and patch reviews.
const { execFileSync, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { readFileSync, renameSync, writeFileSync } = require('node:fs')

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trimEnd()
}

function requirements(number, includeParent = true) {
  const fields = includeParent ? 'number,title,body,parent,blockedBy' : 'number,title,body'
  const output = execFileSync('gh', ['issue', 'view', String(number), '--json', fields], { encoding: 'utf8' })
  const issue = JSON.parse(output)
  if (includeParent && issue.parent) issue.parent = requirements(issue.parent.number, false)
  return issue
}

function notes(file, base, head, issue) {
  const empty = { findings: [], verification: [], history: [], incrementalRange: null }
  let previous
  try {
    previous = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return empty
    throw error
  }
  const { findings, verification, history, incrementalRange } = previous
  if (![findings, verification, history].every(Array.isArray)) throw new Error('Invalid brief')
  const changed = JSON.stringify(previous.issue) !== JSON.stringify(issue)
  if (!changed && previous.base === base && previous.head === head)
    return { findings, verification, history, incrementalRange }

  const prior = { base: previous.base, head: previous.head, findings, verification }
  if (changed) prior.issue = previous.issue
  history.push(prior)
  if (changed) return { ...empty, history }
  const fastForward =
    previous.base === base &&
    /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(previous.head) &&
    spawnSync('git', ['merge-base', '--is-ancestor', previous.head, head]).status === 0
  return { ...empty, history, incrementalRange: fastForward ? previous.head + '..' + head : null }
}

function writeBrief(target, head, number) {
  const all = target === '--all'
  const base = all ? null : target
  const branch = git('branch', '--show-current')
  if (!branch) throw new Error('Detached HEAD')
  const key = createHash('sha256')
    .update(JSON.stringify([branch, all ? 'all' : number]))
    .digest('hex')
  const file = git('rev-parse', '--git-path', 'review-' + key + '.json')
  const range = all ? null : base + '...' + head
  const paths = all ? git('ls-tree', '-rz', '--name-only', head) : git('diff', '--name-only', '-z', range)
  const issue = number ? requirements(number) : null
  const brief = {
    ...(all && { scope: 'all' }),
    branch,
    base,
    head,
    range,
    commits: git('log', '--format=%H %s', ...(all ? ['-1', head] : [base + '..' + head])).split('\n'),
    files: paths.split('\0').filter(Boolean),
    issue,
    ...notes(file, base, head, issue)
  }
  const temp = file + '.' + process.pid
  writeFileSync(temp, JSON.stringify(brief, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
  renameSync(temp, file)
  console.log('Review brief: ' + file)
}

try {
  writeBrief(...process.argv.slice(2))
} catch {
  // JSON parse errors can contain private excerpts.
  console.error('Could not prepare the review brief. Check the branch, issue access and local brief JSON.')
  process.exitCode = 1
}
