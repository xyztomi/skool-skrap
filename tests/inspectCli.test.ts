import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { chromium } from 'patchright'
import { classroomLayout } from './support/browserFixtures'
import { compareRendered, inspectSaved } from '../src/cli/inspectCli'
import { openLibrary } from '../src/library/library'
import type { withProfile } from '../src/browser/session'

test('inspection uses only the selected profile, never signs in and preserves the grant and library', async t => {
  const original = process.env.HOME
  const home = mkdtempSync(join(tmpdir(), 'inspect-'))
  process.env.HOME = home
  t.after(() => {
    if (original === undefined) delete process.env.HOME
    else process.env.HOME = original
    rmSync(home, { recursive: true, force: true })
  })
  assert.equal(homedir(), home)
  const library = openLibrary()
  const lesson = {
    origin: 'https://www.skool.com',
    community: 'demo',
    course: 'abc',
    lesson: 'example',
    courseTitle: 'Private',
    lessonTitle: 'Secret',
    estimated: false
  }
  library.select('other')
  library.save('other', { ...lesson, community: 'another' })
  library.select('chosen')
  library.save('chosen', lesson)
  library.save('chosen', { ...lesson, course: 'aaa', lesson: null })
  library.save('chosen', { ...lesson, course: null, lesson: null })
  library.close()
  const file = join(home, '.skool-skrap', 'library.sqlite')
  const before = readFileSync(file)
  const grant = join(home, '.skool-skrap', 'chromium-chosen')
  const signal = new AbortController().signal
  let launches = 0
  let status = 200
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const launch: typeof withProfile = async (directory, visible, run) => {
    launches++
    assert.equal(directory, join(home, '.skool-skrap', 'chromium', 'chosen'))
    assert.equal(visible, false)
    const page = await browser.newPage()
    await page.route('**/*', route =>
      route.fulfill({
        status,
        contentType: 'text/html',
        body: '<aside><a href="?md=first">Private</a><a href="?md=example">Secret</a><div data-section-id="hidden" aria-expanded="false">Later</div></aside>'
      })
    )
    try {
      const result = await run(page)
      if (status === 200) assert.match(page.url(), /^https:\/\/www\.skool\.com\/demo\/classroom\/abc(\?md=example)?$/)
      return result
    } finally {
      await page.close()
    }
  }
  const inspect = (...args: string[]) => inspectSaved(args, signal, launch)
  assert.match(String(await inspect('course', 'private')), /^Usage/)
  assert.match(String(await inspect('lesson', '2')), /^No saved/)
  assert.equal(await inspect('lesson'), 'login-required')
  assert.equal(launches, 0)
  writeFileSync(grant, 'existing')
  for (const scope of ['course', 'lesson']) {
    const result = scope === 'course' ? await inspect(scope, '2') : await inspect(scope)
    assert.ok(typeof result === 'object')
    assert.equal(result.rendered, 2)
    assert.equal(result.exact, true)
    assert.equal(result.collapsed, 1)
    assert.equal(result.requestedVisible, scope === 'lesson' ? true : undefined)
    assert.doesNotMatch(JSON.stringify(result), /Private|Secret|chosen|demo|abc|example|first|https/)
  }
  status = 401
  assert.equal(await inspect('lesson'), 'login-required')
  assert.equal(readFileSync(grant, 'utf8'), 'existing')
  assert.deepEqual(readFileSync(file), before)
})

test('identical counts can mask a missing or reordered classroom ID', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route =>
    route.fulfill({
      contentType: 'text/html',
      body: '<a href="/demo/classroom/abc">One</a><a hidden href="/demo/classroom/hidden">Hidden</a><a href="/demo/classroom/xyz">Two</a>'
    })
  )
  await page.goto('https://www.skool.com/demo/classroom')
  const compare = (...ids: string[]) => page.evaluate(compareRendered, { target: { community: 'demo' }, ids })
  assert.equal((await compare('abc', 'xyz')).exact, true)
  assert.equal((await compare('xyz', 'abc')).visibleOrder, 'mismatch')
  assert.equal((await compare('abc', 'other')).visibleOrder, 'mismatch')
  const partial = await compare('abc', 'extra', 'xyz')
  assert.equal(partial.visibleOrder, 'match')
  assert.equal(partial.exact, false)

  const pageProps = {
    currentGroup: { id: 'group' },
    allCourses: ['abc', 'xyz'].map(name => ({
      name,
      groupId: 'group',
      metadata: { title: 'Secret', coverImage: '/' + name, hasAccess: 1 }
    }))
  }
  await page.setContent(
    ['xyz', 'abc']
      .map(
        id => `<div role="button" aria-roledescription="sortable">
      <img width="80" height="80" src="/${id}"><div>Secret</div><div>Details</div>
    </div>`
      )
      .join('') +
      `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps } })}</script>`
  )
  const tiles = await compare('xyz', 'abc')
  assert.equal(tiles.tiles, 2)
  assert.equal(tiles.exact, true)
  assert.equal((await compare('abc', 'xyz')).visibleOrder, 'mismatch')
})

test('inspection counts plain links between marked rows and excludes trailing navigation', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: classroomLayout('mixed.html') }))
  await page.goto('https://www.skool.com/demo/classroom/abc?md=two')
  const result = await page.evaluate(compareRendered, {
    target: { community: 'demo', course: 'abc', lesson: 'two' },
    ids: ['example', 'two', 'three']
  })
  assert.equal(result.rendered, 3)
  assert.equal(result.requestedVisible, true)
  assert.equal(result.exact, true)
  await page.setContent(
    '<nav aria-label="Pagination"><a href="?md=outside">Next</a></nav>' +
      '<nav aria-label="Course lessons"><a href="?md=two">Second</a></nav>'
  )
  const navigation = await page.evaluate(compareRendered, {
    target: { community: 'demo', course: 'abc' },
    ids: ['two']
  })
  assert.equal(navigation.rendered, 1)
  assert.equal(navigation.exact, true)
})
