// Accept a GitHub REST pull request on stdin, locally or in Actions.
const { readFileSync } = require('node:fs')
const { base, head, body } = JSON.parse(readFileSync(0, 'utf8'))
const range = base.sha + '...' + head.sha
const expected = 'Reviewed range: ' + range
const markers = (body || '').split(/\r?\n/).filter(line => line.startsWith('Reviewed range:'))

if (process.argv[2] && process.argv[2] !== range) {
  console.error('The live PR base or head differs from your local review range.')
  process.exitCode = 1
}

if (base.ref !== 'main' || markers.length !== 1 || markers[0] !== expected) {
  console.error('Review the full diff against main and record its exact range in the PR body.')
  console.error('See docs/agents/issue-tracker.md.')
  process.exitCode = 1
}
