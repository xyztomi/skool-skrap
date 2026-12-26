// Accept a GitHub REST pull request on stdin, locally or in Actions.
const { readFileSync } = require('node:fs')
const { base, head, body } = JSON.parse(readFileSync(0, 'utf8'))
const expected = 'Reviewed range: ' + base.sha + '...' + head.sha
const markers = (body || '').split(/\r?\n/).filter(line => line.startsWith('Reviewed range:'))

if (base.ref !== 'main' || markers.length !== 1 || markers[0] !== expected) {
  console.error('Review the full diff against main and record its exact range in the PR body.')
  console.error('See docs/agents/issue-tracker.md.')
  process.exitCode = 1
}
