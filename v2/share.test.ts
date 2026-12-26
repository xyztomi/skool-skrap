import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { extensionOrigin, startTerminal, temporaryHome } from './testTerminal'

const page = {
  origin: 'https://www.skool.com', community: 'demo', course: 'abc', lesson: 'xyz',
  courseTitle: 'Introduction', lessonTitle: 'First lesson', estimated: true
}

function sharePage(port: string) {
  return (token: string, profile: string, fields = {}) =>
    fetch('http://127.0.0.1:' + port + '/share', {
      method: 'POST',
      headers: { origin: extensionOrigin, 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ ...page, profile, ...fields })
    })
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

test('keyboard profile selection survives a restart', { timeout: 5000 }, async t => {
  const home = temporaryHome(t)
  const { terminal, nextLine } = await startTerminal(t, home)
  await nextLine()
  await nextLine()
  const closed = once(terminal, 'exit')
  terminal.stdin.write('create work\nlist\nswitch personal\nswitch work\nq\n')
  assert.match(await nextLine(), /^Selected work/)
  assert.equal(await nextLine(), 'Profiles: personal, *work')
  assert.match(await nextLine(), /^Selected personal/)
  assert.match(await nextLine(), /^Selected work/)
  await closed
  const restarted = await startTerminal(t, home, [])
  assert.equal(restarted.profile, 'work')
})

test('shares stay private across switches and restart', { timeout: 5000 }, async t => {
  const home = temporaryHome(t)
  const { terminal, nextLine, key, port, diagnostics } = await startTerminal(t, home)
  const send = sharePage(port)
  async function reconnect() {
    terminal.stdin.write('r\n')
    const token = (await nextLine()).split(':')[2]
    await nextLine()
    await nextLine()
    return token
  }
  await nextLine()
  await nextLine()
  assert.equal((await send(key, 'personal', { cookie: 'secret-marker' })).status, 403)
  assert.equal((await send(key, 'personal')).status, 204)
  const personal = await nextLine()
  const stale = await reconnect()
  terminal.stdin.write('create work\n')
  assert.match(await nextLine(), /^Selected work/)
  const workKey = await reconnect()
  assert.equal((await send(stale, 'work')).status, 403)
  assert.equal((await send(workKey, 'personal')).status, 403)
  assert.equal((await send(workKey, 'work', { lessonTitle: 'Training' })).status, 204)
  const work = await nextLine()
  assert.match(work, /work.*Training/)
  const closed = once(terminal, 'exit')
  terminal.stdin.write('switch personal\nlist\nq\n')
  assert.match(await nextLine(), /^Selected personal/)
  assert.equal(await nextLine(), personal)
  assert.equal(await nextLine(), 'Profiles: *personal, work')
  await closed
  assert.doesNotMatch(diagnostics(), /secret-marker|Training|First lesson/)
  const stored = readFileSync(join(home, '.skool-skrap', 'library.sqlite'))
  for (const secret of ['secret-marker', key, stale, workKey]) {
    assert.equal(stored.includes(secret), false)
    assert.equal(diagnostics().includes(secret), false)
  }
  const restarted = await startTerminal(t, home, [])
  await restarted.nextLine()
  await restarted.nextLine()
  restarted.terminal.stdin.write('switch work\nlist\n')
  assert.equal(await restarted.nextLine(), personal)
  assert.match(await restarted.nextLine(), /^Selected work/)
  assert.equal(await restarted.nextLine(), work)
  assert.equal(await restarted.nextLine(), 'Profiles: personal, *work')
})

test('disconnect revokes the code and leaves local videos intact', { timeout: 5000 }, async t => {
  const home = temporaryHome(t)
  const video = join(home, 'lesson.mp4')
  writeFileSync(video, 'saved')
  const { terminal, nextLine, port, key } = await startTerminal(t, home)
  await nextLine()
  await nextLine()
  terminal.stdin.write('d\n')
  assert.match(await nextLine(), /Disconnected personal.*r to reconnect.*Firefox/)
  const send = sharePage(port)
  assert.equal((await send(key, 'personal')).status, 403)
  terminal.stdin.write('r\n')
  const fresh = (await nextLine()).split(':')[2]
  assert.equal((await send(fresh, 'personal')).status, 204)
  assert.equal(readFileSync(video, 'utf8'), 'saved')
})

test('creating and switching profiles clears the screen and scrollback before showing the selection', {
  skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
}, t => {
  execFileSync('python3', ['v2/testSharePty.py', process.execPath], {
    env: { ...process.env, HOME: temporaryHome(t) },
    timeout: 10000
  })
})
