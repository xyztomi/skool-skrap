// review.sh checks the working tree for both snapshots and patch reviews.
const { execFileSync, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { readFileSync, renameSync, rmSync, writeFileSync } = require('node:fs')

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

function readBrief(file) {
  let brief
  try {
    brief = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  if (![brief.findings, brief.verification, brief.history].every(Array.isArray)) throw new Error('Invalid brief')
  return brief
}

function notes(previous, base, head, issue) {
  const empty = { findings: [], verification: [], history: [], incrementalRange: null }
  if (!previous) return empty
  const { findings, verification, history, incrementalRange } = previous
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

function updateBrief(all, number, update) {
  const branch = git('branch', '--show-current')
  if (!branch) throw new Error('Detached HEAD')
  const key = createHash('sha256')
    .update(JSON.stringify([branch, all ? 'all' : number]))
    .digest('hex')
  const file = git('rev-parse', '--git-path', 'review-' + key + '.json')
  // Serialize refreshes and appends so concurrent reviewers cannot overwrite each other's notes.
  const lock = file + '.lock'
  writeFileSync(lock, '', { mode: 0o600, flag: 'wx' })
  try {
    const brief = update(readBrief(file), branch)
    writeFileSync(lock, JSON.stringify(brief, null, 2) + '\n')
    renameSync(lock, file)
    if (brief.fileCount !== undefined) console.log('Review files: ' + brief.fileCount)
  } catch (error) {
    rmSync(lock, { force: true })
    throw error
  }
  console.log('Review brief: ' + file)
}

function recordNote(kind, target) {
  if (process.stdin.isTTY) throw new Error('Pipe a note on stdin')
  const input = readFileSync(0, 'utf8').replace(/\r?\n$/, '')
  const note = input.trim()
  if (!note || /\p{Cc}|\p{Zl}|\p{Zp}|:\/\/|\b(?:cookie|authorization)\s*[:=]/iu.test(input))
    throw new Error('Expected a sanitized line')
  const all = target === '--all'
  const number = all ? undefined : target
  updateBrief(all, number, (brief, branch) => {
    const revision = git('rev-parse', 'HEAD')
    if (
      brief?.branch !== branch ||
      brief.head !== revision ||
      brief.scope !== (all ? 'all' : undefined) ||
      (number ? String(brief.issue?.number) !== number : brief.issue !== null)
    )
      throw new Error('Brief does not match')
    const entries = kind === 'finding' ? brief.findings : brief.verification
    entries.push({ revision, kind, note })
    return brief
  })
}

function writeBrief(target, head, number) {
  const all = target === '--all'
  const base = all ? null : target
  const range = all ? null : base + '...' + head
  const issue = number ? requirements(number) : null
  const commits = git('log', '--format=%H %s', ...(all ? ['-1', head] : [base + '..' + head])).split('\n')
  updateBrief(all, number, (previous, branch) => {
    // Both reviewers share one inventory for the same snapshot or base/head pair.
    let files = previous?.files
    if (
      previous?.base !== base ||
      previous.head !== head ||
      !Array.isArray(files) ||
      !files.length ||
      files.length !== previous.fileCount
    ) {
      const paths = all ? git('ls-tree', '-rz', '--name-only', head) : git('diff', '--name-only', '-z', range)
      files = paths.split('\0').filter(Boolean)
    }
    if (!files.length) throw new Error('Empty review inventory')
    return {
      ...(all && { scope: 'all' }),
      branch,
      base,
      head,
      range,
      commits,
      files,
      fileCount: files.length,
      issue,
      ...notes(previous, base, head, issue)
    }
  })
}

const [target, ...args] = process.argv.slice(2)
try {
  if (target === '--record') recordNote(...args)
  else writeBrief(target, ...args)
} catch {
  // JSON parse errors can contain private excerpts.
  if (target === '--record')
    console.error('Could not record note. Prepare a matching brief and pipe one sanitized line on stdin.')
  else console.error('Could not prepare the review brief. Check the branch, issue access and local brief JSON.')
  process.exitCode = 1
}
