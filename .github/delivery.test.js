const assert = require('node:assert/strict')
const test = require('node:test')
const { reusable } = require('./test-delivery')
const { deliveryProblems } = require('./verify-delivery')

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
  const receipt = { passedAt: now, key: 'matching' }
  assert.equal(reusable(receipt, 'matching', now), true)
  assert.equal(reusable(receipt, 'changed', now), false)
  assert.equal(reusable(receipt, 'matching', now + 31 * 60 * 1000), false)
  assert.equal(reusable(receipt, 'matching', now - 1), false)
  assert.equal(reusable(null, 'matching', now), false)
  assert.equal(reusable({}, undefined, now), false)
})
