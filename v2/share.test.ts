import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { extensionOrigin, startTerminal } from './testTerminal'

const page = {
  origin: 'https://www.skool.com', community: 'demo', course: 'abc', lesson: 'xyz',
  courseTitle: 'Introduction', lessonTitle: 'First lesson', estimated: true
}

test('one pairing accepts only the named profile and prints the selected lesson', { timeout: 5000 }, async t => {
  const { terminal, nextLine, profile, port, key } = await startTerminal(t)
  assert.equal(profile, 'personal')
  const url = 'http://127.0.0.1:' + port + '/share'
  const send = (body: object, token = key, origin = extensionOrigin) =>
    fetch(url, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(body)
    })
  const selection = { profile, ...page }
  for (const invalid of [
    { profile: 'work' }, { origin: 'https://example.org' }, { lesson: '../bad' },
    { course: null }, { lessonTitle: '\x1b[2J' }, { cookie: 'private' }, { estimated: 'no' }
  ]) assert.equal((await send({ ...selection, ...invalid })).ok, false)
  assert.equal((await send(selection, 'wrong')).ok, false)
  assert.equal((await send(selection, key, 'https://example.org')).ok, false)
  const preflight = await fetch(url, { method: 'OPTIONS', headers: { origin: extensionOrigin } })
  assert.equal(preflight.headers.get('access-control-allow-origin'), extensionOrigin)
  assert.match(await nextLine(), /Firefox/)
  assert.match(await nextLine(), /reconnect/)
  assert.equal((await send(selection)).status, 204)
  assert.match(await nextLine(), /personal.*demo.*Introduction.*abc.*First lesson.*xyz.*estimated/i)
  assert.equal((await send(selection)).ok, false)
  terminal.stdin.write('r\n')
  const old = (await nextLine()).split(':')[2]
  await nextLine()
  await nextLine()
  terminal.stdin.write('r\n')
  const fresh = (await nextLine()).split(':')[2]
  assert.equal((await send(selection, old)).ok, false)
  assert.equal((await send({ ...selection, courseTitle: null, lessonTitle: null }, fresh)).status, 204)
  await nextLine()
  await nextLine()
  assert.match(await nextLine(), /title unconfirmed.*xyz/)
  const closed = once(terminal, 'exit')
  terminal.stdin.write('q\n')
  assert.equal((await closed)[0], 0)
  await assert.rejects(fetch(url))
})
