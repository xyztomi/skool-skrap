import assert from 'node:assert/strict'
import test from 'node:test'
import { readOutline } from '../src/domain/draft'
import { transientStatus } from '../src/domain/network'
import { parseTarget, targetUrl } from '../src/domain/target'

test('lesson links round-trip without accepting normalized paths or extra queries', () => {
  const lesson = { community: 'demo', course: 'course', lesson: 'first' }
  const link = targetUrl(lesson)
  assert.deepEqual(parseTarget(link), lesson)
  assert.equal(parseTarget(link.replace('/course', '/other/../course')), undefined)
  assert.equal(parseTarget(link + '&md=second'), undefined)
})

test('outline keeps the first lesson order and flags unresolved entries', () => {
  const first = { id: 'one', title: 'First', selected: false }
  const { ordered, gaps } = readOutline({
    origin: 'https://www.skool.com',
    community: 'demo',
    course: 'abc',
    courseTitle: 'Course',
    lesson: null,
    lessonTitle: null,
    estimated: false,
    outline: {
      loading: false,
      entries: [first, { ...first, id: 'two' }, first, { ...first, id: null }]
    }
  })
  assert.deepEqual(
    ordered.map(lesson => lesson.id),
    ['one', 'two']
  )
  assert.deepEqual([...gaps], ['unresolved lessons'])
})

test('timeouts and server errors allow retries while access denials stop them', () => {
  for (const code of [408, 500, 503, 599]) assert.ok(transientStatus(code))
  for (const code of [401, 403, 404, 600]) assert.equal(transientStatus(code), false)
})
