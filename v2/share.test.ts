import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { extensionOrigin, startTerminal, temporaryHome } from './testTerminal'

const page = {
  origin: 'https://www.skool.com',
  community: 'demo',
  course: 'abc',
  lesson: 'xyz',
  courseTitle: 'Introduction',
  lessonTitle: 'First lesson',
  estimated: true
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
    { profile: 'work' },
    { origin: 'https://example.org' },
    { lesson: '../bad' },
    { course: null },
    { lessonTitle: '\x1b[2J' },
    { cookie: 'private' },
    { estimated: 'no' }
  ])
    assert.equal((await send({ ...selection, ...invalid })).ok, false)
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
  execFileSync('python3', ['-B', 'v2/testSharePty.py', process.execPath], {
    env: { ...process.env, HOME: temporaryHome(t) },
    timeout: 10000
  })
})

const classroom = { course: null, courseTitle: null, lesson: null, lessonTitle: null, estimated: false }

test('browse refreshes classroom links and courses by identity across restart', { timeout: 8000 }, async t => {
  const home = temporaryHome(t)
  const { terminal, nextLine, key, port } = await startTerminal(t, home)
  const send = sharePage(port)
  await nextLine()
  await nextLine()
  for (const fields of [
    { links: ['abc'] },
    { ...classroom, links: ['../bad'] },
    { ...classroom, links: ['abc'], cards: 3 },
    { ...classroom, cards: -1 }
  ])
    assert.equal((await send(key, 'personal', fields)).status, 403)
  assert.equal((await send(key, 'personal', { ...classroom, links: ['abc', 'old'] })).status, 204)
  assert.match(await nextLine(), /demo.*confirmed links.*abc.*old/i)
  for (const fields of [{ ...classroom, links: ['abc', 'def'] }, {}, { courseTitle: 'Updated' }]) {
    terminal.stdin.write('r\n')
    const token = (await nextLine()).split(':')[2]
    await nextLine()
    await nextLine()
    assert.equal((await send(token, 'personal', fields)).status, 204)
    await nextLine()
  }
  const closed = once(terminal, 'exit')
  terminal.stdin.write('q\n')
  await closed
  const reopened = await startTerminal(t, home, [])
  await reopened.nextLine()
  await reopened.nextLine()
  reopened.terminal.stdin.write('browse demo\nlist\n')
  for (let i = 0; i < 2; i++) {
    assert.match(await reopened.nextLine(), /demo.*confirmed links.*abc, def/i)
    assert.match(await reopened.nextLine(), /Updated.*abc.*xyz.*access unverified/i)
  }
  assert.match(await reopened.nextLine(), /^Profiles/)
})

test('browse keeps visual counts estimated and asks for Firefox help', async t => {
  const { nextLine, key, port, terminal } = await startTerminal(t)
  await nextLine()
  await nextLine()
  const fields = { ...classroom, estimated: true, cards: 3 }
  assert.equal((await sharePage(port)(key, 'personal', fields)).status, 204)
  terminal.stdin.write('browse\n')
  const received = await nextLine()
  assert.match(received, /demo.*3 estimated cards.*open or refresh.*Firefox/i)
  assert.equal(await nextLine(), received)
})

test('pasted targets preserve the requested lesson within the current profile', async t => {
  const { terminal, nextLine, port, key } = await startTerminal(t)
  await nextLine()
  await nextLine()
  assert.equal((await sharePage(port)(key, 'personal')).status, 204)
  await nextLine()
  const url = 'https://www.skool.com/demo/classroom'
  terminal.stdin.write(
    [
      url,
      url + '/abc/',
      url + '/abc?md=xyz',
      url + '/abc?md=other',
      url + '/unknown',
      'create work',
      url + '/abc?md=xyz',
      'list',
      ''
    ].join('\n')
  )
  assert.match(await nextLine(), /demo.*Introduction/)
  assert.match(await nextLine(), /Introduction.*abc.*none selected/)
  assert.match(await nextLine(), /Introduction.*First lesson.*xyz.*Access unverified/)
  const other = await nextLine()
  assert.match(other, /Introduction.*other.*Open or refresh.*Firefox/)
  assert.doesNotMatch(other, /First lesson|xyz/)
  assert.match(await nextLine(), /Open or refresh.*Firefox/)
  assert.match(await nextLine(), /^Selected work/)
  const missing = await nextLine()
  assert.match(missing, /Open or refresh.*Firefox/)
  assert.doesNotMatch(missing, /Introduction|First lesson/)
  assert.match(await nextLine(), /^Profiles/)
})

test('foreign and malformed targets are rejected without echoing private input', async t => {
  const { terminal, nextLine } = await startTerminal(t)
  await nextLine()
  await nextLine()
  for (const url of [
    'https://example.org/demo/classroom',
    'https://private@www.skool.com/demo/classroom',
    'http://www.skool.com/demo/classroom',
    'https://www.skool.com/demo/../demo/classroom',
    ...['?md=a', '/abc?md=', '/abc?md=a&md=b', '/a/b', '/%2F', '/abc?token=private'].map(
      path => 'https://www.skool.com/demo/classroom' + path
    )
  ]) {
    terminal.stdin.write(url + '\n')
    assert.equal(await nextLine(), 'Invalid Skool link. Paste a classroom, course or lesson URL.')
  }
})

test('browsing a linked course distinguishes it from an unknown pasted target', async t => {
  const { terminal, nextLine, key, port } = await startTerminal(t)
  await nextLine()
  await nextLine()
  await sharePage(port)(key, 'personal', { ...classroom, links: ['abc'] })
  await nextLine()
  terminal.stdin.write('browse demo abc\nhttps://www.skool.com/demo/classroom/missing?md=first\n')
  assert.match(await nextLine(), /abc.*Confirmed link.*Open or refresh.*Firefox/)
  const unknown = await nextLine()
  assert.match(unknown, /missing.*first.*Unresolved.*Firefox/)
  assert.doesNotMatch(unknown, /visible page|Confirmed link/)
})

test('mixed classrooms keep confirmed links separate from estimated cards', async t => {
  const { nextLine, key, port, terminal } = await startTerminal(t)
  await nextLine()
  await nextLine()
  const send = sharePage(port)
  const fields = { ...classroom, links: ['abc'], estimated: true }
  assert.equal((await send(key, 'personal', fields)).status, 403)
  assert.equal((await send(key, 'personal', { ...fields, cards: 2 })).status, 204)
  terminal.stdin.write('browse\n')
  const received = await nextLine()
  assert.match(received, /Confirmed links: abc.*2 estimated cards.*Firefox/)
  assert.equal(await nextLine(), received)
})

const flat = [
  { id: 'xyz', title: 'Welcome', selected: true },
  { id: 'two', title: 'Welcome', selected: false }
]

test('flat course draft follows classroom order across edits, profiles and restart', { timeout: 5000 }, async t => {
  const home = temporaryHome(t)
  const { terminal, nextLine, port, key } = await startTerminal(t, home)
  await nextLine()
  await nextLine()
  const send = sharePage(port)
  assert.equal((await send(key, 'personal', { outline: { loading: false, entries: flat } })).status, 204)
  assert.match(await nextLine(), /review/)
  terminal.stdin.write('select lesson two\nselect course\ndeselect lesson xyz\nselect lesson xyz\nreview\n')
  for (const count of [1, 2, 1, 2]) assert.match(await nextLine(), new RegExp(count + ' selected'))
  assert.match(await nextLine(), /abc.*2 selected.*visible only/i)
  assert.match(await nextLine(), /\[x\] Welcome \[xyz\]/)
  assert.match(await nextLine(), /\[x\] Welcome \[two\]/)
  const closed = once(terminal, 'exit')
  terminal.stdin.write('create work\nreview\nswitch personal\nq\n')
  assert.match(await nextLine(), /Selected work/)
  assert.match(await nextLine(), /browse/)
  await closed
  const restarted = await startTerminal(t, home)
  await restarted.nextLine()
  await restarted.nextLine()
  await restarted.nextLine()
  restarted.terminal.stdin.write('browse demo abc\nreview\ndeselect course\n')
  assert.match(await restarted.nextLine(), /abc/)
  assert.match(await restarted.nextLine(), /2 selected/)
  assert.match(await restarted.nextLine(), /\[x\] Welcome \[xyz\]/)
  assert.match(await restarted.nextLine(), /\[x\] Welcome \[two\]/)
  assert.match(await restarted.nextLine(), /0 selected/)
})

test('section edits overlap once and partial refresh keeps missing choices visible', { timeout: 5000 }, async t => {
  const { terminal, nextLine, port, key } = await startTerminal(t)
  await nextLine()
  await nextLine()
  const send = sharePage(port)
  const section = { id: 'start', title: 'Basics', collapsed: false, children: flat }
  const outline = { loading: false, entries: [section, ...flat] }
  for (const invalid of [{ cookie: 'private' }, { title: '\x1b[2J' }, { id: '../bad' }]) {
    const entries = [{ ...section, children: [{ ...flat[0], ...invalid }] }]
    assert.equal((await send(key, 'personal', { outline: { loading: false, entries } })).status, 403)
  }
  assert.equal((await send(key, 'personal', { outline })).status, 204)
  await nextLine()
  terminal.stdin.write('select section 1\nselect lesson two\ndeselect section 1\nselect course\nr\n')
  for (const count of [2, 2, 0, 2]) assert.match(await nextLine(), new RegExp(count + ' selected'))
  const fresh = (await nextLine()).split(':')[2]
  await nextLine()
  await nextLine()
  const entries = [
    { ...section, collapsed: true, children: [] },
    flat[0],
    { id: null, title: 'Practice', selected: false }
  ]
  assert.equal((await send(fresh, 'personal', { outline: { loading: true, entries } })).status, 204)
  await nextLine()
  terminal.stdin.write('select course\nreview\nr\n')
  assert.match(await nextLine(), /incomplete.*loading.*Firefox/i)
  assert.match(await nextLine(), /incomplete/i)
  assert.match(await nextLine(), /section 1.*Basics.*collapsed/i)
  assert.match(await nextLine(), /\[x\] Welcome \[xyz\]/)
  assert.match(await nextLine(), /Practice.*unresolved/i)
  assert.match(await nextLine(), /two.*missing/i)
  const refreshed = (await nextLine()).split(':')[2]
  await nextLine()
  await nextLine()
  assert.equal((await send(refreshed, 'personal', { outline })).status, 204)
  await nextLine()
  terminal.stdin.write('review\nlist\n')
  assert.match(await nextLine(), /2 selected/)
  assert.match(await nextLine(), /Basics/)
  assert.match(await nextLine(), /\[x\] Welcome \[xyz\]/)
  assert.match(await nextLine(), /\[x\] Welcome \[two\]/)
  assert.match(await nextLine(), /Profiles/)
})

test('large outlines preserve classroom order after refresh and restart', { timeout: 5000 }, async t => {
  const home = temporaryHome(t)
  const { terminal, nextLine, port, key } = await startTerminal(t, home)
  await nextLine()
  await nextLine()
  const send = sharePage(port)
  const entries = Array.from({ length: 1000 }, (_, index) => ({
    id: 'lesson-' + index,
    title: '授業'.repeat(40),
    selected: false
  }))
  const fields = { lesson: null, lessonTitle: null, outline: { loading: false, entries } }
  assert.equal((await send(key, 'personal', fields)).status, 204)
  await nextLine()
  terminal.stdin.write('select course\nr\n')
  assert.match(await nextLine(), /1000 selected/)
  const fresh = (await nextLine()).split(':')[2]
  await nextLine()
  await nextLine()
  entries.reverse()
  assert.equal((await send(fresh, 'personal', fields)).status, 204)
  const closed = once(terminal, 'exit')
  terminal.stdin.write('q\n')
  await closed
  const restarted = await startTerminal(t, home)
  await restarted.nextLine()
  await restarted.nextLine()
  await restarted.nextLine()
  restarted.terminal.stdin.write('browse demo abc\nreview\nq\n')
  await restarted.nextLine()
  assert.match(await restarted.nextLine(), /1000 selected/)
  assert.match(await restarted.nextLine(), /\[x\].*\[lesson-999\]/)
  assert.match(await restarted.nextLine(), /\[x\].*\[lesson-998\]/)
})
