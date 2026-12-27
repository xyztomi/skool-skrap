const { execFileSync, spawnSync } = require('node:child_process')

function deliveryProblems({ pr, issues, branch, local, remote, main, tracking, live, containsMerge, dirty }) {
  const problems = []
  if (pr.state !== 'MERGED' || pr.baseRefName !== 'main' || pr.isCrossRepository) {
    problems.push('Expected a merged same-repository PR targeting main')
  }
  if (!containsMerge) problems.push('Local main does not contain the merge')
  for (const issue of issues) {
    if (issue.state !== 'CLOSED') problems.push(`Issue #${issue.number} is still open`)
  }
  if (local.includes(pr.headRefName)) problems.push('The local task branch still exists')
  if (remote.includes(pr.headRefName)) problems.push('The task branch still exists on origin')
  if (branch !== 'main') problems.push('Check out main')
  if (!live || main !== tracking || main !== live) problems.push('Local main, origin/main and GitHub must agree')
  if (dirty) problems.push('The working tree has uncommitted changes')
  return problems
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

function github(...args) {
  return JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }))
}

const PROJECT_REPO = 'xyztomi/skool-skrap'

function isProjectOrigin(url) {
  const location = url
    .toLowerCase()
    .replace(/\/?$/, '')
    .replace(/\.git$/, '')
  return ['https://github.com/', 'git@github.com:', 'ssh://git@github.com/'].some(
    prefix => location === prefix + PROJECT_REPO
  )
}

function verify(number, expectedIssue) {
  if (!isProjectOrigin(git('remote', 'get-url', 'origin')))
    throw new Error(`Expected origin to point to github.com/${PROJECT_REPO}`)
  const fields = 'state,baseRefName,headRefName,isCrossRepository,mergeCommit,closingIssuesReferences'
  const pr = github('pr', 'view', number, '--repo', PROJECT_REPO, '--json', fields)
  const refs = pr.closingIssuesReferences
  if (expectedIssue && !refs.some(ref => ref.url === `https://github.com/${PROJECT_REPO}/issues/${expectedIssue}`)) {
    throw new Error(`PR does not close expected issue #${expectedIssue}`)
  }
  const issues = refs.map(ref => github('issue', 'view', ref.url, '--json', 'number,state'))
  const remote = new Map(
    git('ls-remote', '--heads', 'origin')
      .split('\n')
      .map(line => {
        const [oid, ref] = line.split('\t')
        return [ref?.slice('refs/heads/'.length), oid]
      })
  )
  const problems = deliveryProblems({
    pr,
    issues,
    branch: git('branch', '--show-current'),
    local: git('for-each-ref', '--format=%(refname:strip=2)', 'refs/heads').split('\n'),
    remote: [...remote.keys()],
    main: git('rev-parse', 'refs/heads/main'),
    tracking: git('rev-parse', 'refs/remotes/origin/main'),
    live: remote.get('main'),
    containsMerge:
      pr.mergeCommit &&
      spawnSync('git', ['merge-base', '--is-ancestor', pr.mergeCommit.oid, 'refs/heads/main']).status === 0,
    dirty: Boolean(git('status', '--porcelain', '--untracked-files=all'))
  })
  if (problems.length) throw new Error(problems.join('\n'))
  console.log(`Verified PR #${number} on main at ${remote.get('main')}. Closed issues checked: ${issues.length}.`)
}

if (require.main === module) {
  const args = process.argv.slice(2)
  try {
    if (args.length < 1 || args.length > 2 || args.some(arg => !/^[1-9]\d*$/.test(arg))) {
      throw new Error('Usage: npm run verify:delivery -- PR_NUMBER [ISSUE_NUMBER]')
    }
    verify(...args)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { deliveryProblems, isProjectOrigin }
