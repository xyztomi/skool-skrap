import { chromium } from 'patchright'
import type { Entry } from '../src/domain/classroom'
import { discover } from '../src/browser/discovery'
import { compareRendered } from '../src/cli/inspectCli'
import { targetUrl } from '../src/domain/target'
import { connection } from '../src/browser/connection'
import { temporaryHome } from './support/testTerminal'
import { classroomLayout, layouts } from './support/browserFixtures'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkCourse, courseUrl, profilePath, readiness, trackDocument, withProfile } from '../src/browser/session'

test('profile paths cannot escape the profile directory', () => {
  for (const name of ['../me', '', '.', '/tmp', 'Me']) {
    assert.throws(() => profilePath('/profiles', name))
  }
})

test('only Skool course URLs are accepted and lesson queries are removed', () => {
  const target = 'https://www.skool.com/demo/classroom/abc'
  assert.equal(courseUrl('https://www.skool.com/demo/classroom/'), 'https://www.skool.com/demo/classroom')
  assert.equal(courseUrl(target + '/?md=test#section'), target)
  for (const input of [
    'http://www.skool.com/demo/classroom/abc',
    target + '/extra',
    'https://www.skool.com@example.org/demo/classroom/abc',
    'file:///tmp/demo'
  ]) {
    assert.throws(() => courseUrl(input))
  }
})

test('persistent sign-in, profile isolation and course status', async t => {
  const root = await mkdtemp(join(tmpdir(), 'skool-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const a = profilePath(root, 'personal')
  const b = profilePath(root, 'work')
  await Promise.all([a, b].map(dir => mkdir(dir, { mode: 0o700 })))
  const base = 'https://fixture.invalid'
  const course = base + '/demo/classroom/abc'

  await withProfile(a, false, async page => {
    await page.route('**/*', route =>
      route.fulfill({
        headers: { 'Set-Cookie': 'signed=yes; Max-Age=600; Path=/; Secure; HttpOnly' },
        body: 'Signed in'
      })
    )
    await page.goto(base)
  })

  async function probe(directory: string) {
    return withProfile(directory, false, async page => {
      await page.route('**/*', async route => {
        const path = new URL(route.request().url()).pathname
        const signed = (await route.request().headerValue('cookie')) === 'signed=yes'
        if (path === '/demo/classroom' && signed) {
          return route.fulfill({ contentType: 'text/html', body: '<a href="/demo/classroom/abc">Example</a>' })
        }
        if (path === '/denied') return route.fulfill({ status: 403 })
        if (path === '/unknown') return route.fulfill({ body: 'Unknown' })
        return route.fulfill({
          contentType: 'text/html',
          body: signed ? '<h1 class="CourseMenuTopTitleText">Example course</h1>' : '<input type="password">'
        })
      })
      const result = await checkCourse(page, course)
      if (directory === a) {
        assert.equal(await checkCourse(page, base + '/unknown', 200), 'unverified')
        assert.equal(await checkCourse(page, base + '/demo/classroom'), 'classroom-visible')
        await page.context().clearCookies()
        assert.equal(await checkCourse(page, course), 'login-required')
        assert.equal(await checkCourse(page, base + '/denied'), 'access-denied')
      }
      return result
    })
  }
  assert.equal(await probe(b), 'login-required')
  assert.equal(await probe(a), 'course-visible')
})

test('a lesson check keeps its exact identity and rejects a different lesson', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'lesson-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await withProfile(directory, false, async page => {
    const lesson = 'https://www.skool.com/demo/classroom/course?md=lesson'
    await page.route('**/*', route =>
      route.fulfill({
        contentType: 'text/html',
        body: '<h1 class="CourseMenuTopTitleText">Course</h1>'
      })
    )
    assert.equal(await checkCourse(page, lesson), 'course-visible')
    assert.equal(await readiness(page, lesson), 'partial')
    await page.route('**/*', route =>
      route.fulfill({
        contentType: 'text/html',
        body: '<script>history.replaceState(null, "", "?md=other")</script><h1 class="CourseMenuTopTitleText">Course</h1>'
      })
    )
    assert.equal(await checkCourse(page, lesson), 'redirected')
  })
})

test('course hydration refuses malformed lesson queries and changes of course or community', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const course = 'https://www.skool.com/demo/classroom/abc'
  let next = ''
  await page.route('**/*', route =>
    route.fulfill({
      contentType: 'text/html',
      body: `<script>history.replaceState({}, '', ${JSON.stringify(next)})</script>
        <aside><a href="?md=example">Welcome</a></aside>`
    })
  )
  for (next of [
    '?md=',
    '?md=example&md=example',
    '?md=example&extra=1',
    '?md=example#more',
    '?md=example%20',
    '?md=' + 'a'.repeat(129),
    '/demo/classroom/other?md=example',
    '/other/classroom/abc?md=example'
  ]) {
    assert.equal(await checkCourse(page, course), 'redirected', next)
  }
})

test('resuming a lesson during course hydration still reveals the whole unselected course', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const course = 'https://www.skool.com/demo/classroom/abc'
  const body = `<script>history.replaceState({}, '', '?md=example')</script>
    <aside><a href="?md=example">Welcome</a>
      <div data-section-id="end"><button aria-expanded="false"
        onclick="this.ariaExpanded='true'; this.nextElementSibling.hidden=false">More</button>
        <div hidden><a href="?md=last">Last</a></div>
      </div>
    </aside>`
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body }))
  const { invalidated } = trackDocument(page, course)
  assert.equal(await checkCourse(page, course), 'course-visible')
  const found = await discover(page, { community: 'demo', course: 'abc' }, { invalidated })
  assert.ok(typeof found === 'object')
  assert.equal(found.lesson, null)
  assert.equal(found.lessonTitle, null)
  assert.deepEqual(found.outline?.entries, [
    { id: 'example', title: 'Welcome', selected: false },
    { id: 'end', title: 'More', collapsed: false, children: [{ id: 'last', title: 'Last', selected: false }] }
  ])
  await page.evaluate(() => {
    history.replaceState({}, '', '?md=example&md=other')
    history.replaceState({}, '', '?md=example')
  })
  assert.equal(invalidated(), 'redirected')
})

for (const change of ['same-URL reload', 'lesson change and return'] as const) {
  test(`a ready lesson stays invalidated after a ${change}`, async t => {
    const browser = await chromium.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    const target = 'https://www.skool.com/demo/classroom/abc?md=example'
    const body = '<aside><a href="?md=example">Lesson</a></aside>'
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body }))
    const { invalidated } = trackDocument(page, target)
    assert.equal(await checkCourse(page, target), 'course-visible')
    assert.equal(invalidated(), undefined)

    if (change === 'same-URL reload') {
      assert.equal((await page.reload())?.status(), 200)
    } else {
      await page.evaluate(() => {
        history.replaceState(null, '', '?md=other')
        history.replaceState(null, '', '?md=example')
      })
    }
    assert.equal(page.url(), target)
    assert.equal(invalidated(), 'redirected')
  })
}

test('a lesson between marked rows verifies the profile and counts in diagnostics', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: classroomLayout('mixed.html') }))
  const course = 'https://www.skool.com/demo/classroom/abc'
  const target = course + '?md=two'
  const lines: string[] = []
  const previous = process.env.HOME
  const home = temporaryHome(t)
  process.env.HOME = home
  t.after(() => {
    if (previous === undefined) delete process.env.HOME
    else process.env.HOME = previous
  })
  assert.equal(homedir(), home)
  await mkdir(join(home, '.skool-skrap'))
  const profile = connection(
    'mixed',
    async (_directory, _visible, run) => run(page),
    line => lines.push(line)
  )
  const result = await profile.check(
    { community: 'demo', course: 'abc', lesson: 'two' },
    new AbortController().signal,
    'saved'
  )
  assert.ok(typeof result === 'object')
  assert.equal(result.lesson, 'two')
  assert.equal(profile.state(), 'connected')
  assert.ok(lines.includes('Lesson rows 3'))
  const outside = course + '?md=outside'
  await page.goto(outside)
  assert.equal(await readiness(page, outside), 'partial')
  await page.goto(target)
  await page.locator('[data-lesson-id="three"]').evaluate(node => node.setAttribute('hidden', ''))
  assert.equal(await readiness(page, target), 'partial')
})

test('recognize matching sidebar lessons without the legacy title', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sortable-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  assert.ok(layouts.includes('sortable-flat.html'))
  let body = ''
  await withProfile(directory, false, async page => {
    const course = 'https://www.skool.com/demo/classroom/abc'
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body }))
    for (const name of layouts) {
      body = classroomLayout(name)
      assert.equal(await checkCourse(page, course + '?md=example', 1500), 'course-visible', name)
      assert.equal(await checkCourse(page, course, 1500), 'course-visible', name)
      assert.equal(await checkCourse(page, course + '?md=absent', 350), 'unverified', name)
    }
    await page.route('**/*', route =>
      route.fulfill({
        contentType: 'text/html',
        body:
          '<aside><a hidden href="?md=example">Hidden</a><a href="?md=example&md=b">Ambiguous</a>' +
          '<a href="/demo/classroom/other?md=example">Wrong course</a></aside><a href="?md=example">Outside menu</a>'
      })
    )
    const lines: string[] = []
    assert.equal(await checkCourse(page, course + '?md=example', 350, line => lines.push(line)), 'unverified')
    assert.deepEqual(lines, [
      'Target matched on initial load',
      'Course heading absent',
      'Sidebar detected',
      'Lesson rows 0'
    ])
  })
})

test('a course named classroom still requires a course marker', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'scope-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await withProfile(directory, false, async page => {
    const course = 'https://www.skool.com/demo/classroom/classroom'
    let body = '<aside><a href="?md=example">Lesson</a></aside>'
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body }))
    assert.equal(await checkCourse(page, course + '?md=example', 600), 'course-visible')
    assert.equal(await checkCourse(page, course, 600), 'course-visible')
    body = '<a href="/demo/classroom/classroom/other">Other</a>'
    assert.equal(await checkCourse(page, course, 350), 'unverified')
  })
})

test('discovery waits for lazy sections and discards navigation during expansion', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'discovery-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const course = 'https://www.skool.com/demo/classroom/abc'
  const target = { community: 'demo', course: 'abc', lesson: 'example' }
  await withProfile(directory, false, async page => {
    let moved = false
    await page.route('**/*', route =>
      route.fulfill({
        contentType: 'text/html',
        body: `<h1 class="CourseMenuTopTitleText">Course</h1>
      <aside aria-busy="true"><div data-section-id="one">
        <button aria-expanded="false">Start</button></div></aside>
      <script>
        const menu = document.querySelector('aside')
        const button = document.querySelector('button')
        button.onclick = () => {
          button.ariaExpanded = 'true'
          setTimeout(() => {
            if (${moved}) history.replaceState(null,'','?md=other')
            button.insertAdjacentHTML('afterend','<a href="?md=example">Welcome</a>')
            menu.ariaBusy = 'false'
          }, 250)
        }
      </script>`
      })
    )
    const open = async () => {
      assert.equal(await checkCourse(page, course + '?md=example'), 'course-visible')
      return discover(page, target)
    }
    const found = await open()
    assert.ok(typeof found === 'object')
    assert.equal(found.lessonTitle, 'Welcome')
    assert.equal(found.outline?.loading, false)
    moved = true
    assert.equal(await open(), 'redirected')
  })
})

test('a course heading and a next link outside the menu cannot confirm a lesson', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'outside-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const url = 'https://www.skool.com/demo/classroom/abc?md=example'
  await withProfile(directory, false, async page => {
    await page.route('**/*', route =>
      route.fulfill({
        contentType: 'text/html',
        body: '<h1 class="CourseMenuTopTitleText">Course</h1><main><a href="?md=example">Next</a></main>'
      })
    )
    assert.equal(await checkCourse(page, url), 'course-visible')
    assert.equal(
      await discover(page, { community: 'demo', course: 'abc', lesson: 'example' }, { timeout: 650 }),
      'unverified'
    )
  })
})

test('classroom discovery waits for loading after scrolling and excludes hidden links', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'classroom-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await withProfile(directory, false, async page => {
    await page.route('**/*', route =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><main aria-busy="true" style="height:2500px">
      <a href="/demo/classroom/abc">First</a>
      <a aria-hidden="true" href="/demo/classroom/hidden">Hidden</a>
      </main><script>
        window.onscroll = () => setTimeout(() => {
          document.querySelector('main').ariaBusy='false'
          document.querySelector('main').insertAdjacentHTML('beforeend','<a href="/demo/classroom/end">End</a>')
        }, 800)
      </script>`
      })
    )
    assert.equal(await checkCourse(page, 'https://www.skool.com/demo/classroom'), 'classroom-visible')
    const found = await discover(page, { community: 'demo' })
    assert.ok(typeof found === 'object')
    assert.deepEqual(found.links, ['abc', 'end'])
  })
})

const orderedLessons: Record<string, string[]> = {
  'flat.html': ['first', 'example'],
  'mixed.html': ['example', 'two', 'three'],
  'sortable-flat.html': ['first', 'second', 'third', 'fourth', 'fifth', 'example', 'seventh', 'eighth'],
  'navigation.html': ['example', 'next'],
  'plain-section.html': ['example', 'extra'],
  'sections.html': ['example'],
  'sidebar.html': ['example']
}

const rejectedLessons: Record<string, string[]> = {
  'flat.html': ['wrong'],
  'mixed.html': ['wrong', 'outside'],
  'plain-section.html': ['a', 'b'],
  'sections.html': ['1', '2'],
  'sidebar.html': ['wrong', 'x', 'y', 'z', 'w', 'closed']
}

function ids(entries: Entry[]): (string | null)[] {
  return entries.flatMap(entry => ('children' in entry ? ids(entry.children) : [entry.id]))
}

test('discovery, readiness and rendered inspection agree on lesson identity and order across layouts', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const target = { community: 'demo', course: 'abc', lesson: 'example' }
  let body = classroomLayout('sortable-flat.html').replace('?md=first', '')
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body }))
  await page.goto('https://www.skool.com/demo/classroom/abc')
  const partial = await discover(page, { community: 'demo', course: 'abc' })
  assert.ok(typeof partial === 'object')
  assert.deepEqual(partial.outline?.entries[0], { id: null, title: 'Lesson 1', selected: false })
  body = classroomLayout('sidebar.html').replaceAll('href="?md=example"', 'href="/demo/classroom/other?md=example"')
  await page.goto('https://www.skool.com/demo/classroom/abc?md=example')
  assert.equal(await discover(page, target, { timeout: 200 }), 'lesson-missing')
  for (const name of layouts) {
    body = classroomLayout(name)
    await page.goto(targetUrl(target))
    const found = await discover(page, target)
    assert.ok(typeof found === 'object', name)
    const discovered = ids(found.outline?.entries ?? []).filter(id => id !== null)
    const expected = orderedLessons[name]
    assert.deepEqual(discovered, expected, name)
    for (const lesson of [...expected, ...(rejectedLessons[name] ?? []), 'absent']) {
      const requested = { ...target, lesson }
      const url = targetUrl(requested)
      await page.goto(url)
      const label = name + ' ' + lesson
      const valid = expected.includes(lesson)
      assert.equal(await readiness(page, url), valid ? 'verified' : 'partial', label)
      const rendered = await page.evaluate(compareRendered, { target: requested, ids: discovered })
      assert.equal(rendered.requestedVisible, valid, label)
      assert.equal(rendered.rendered, expected.length, label)
      assert.equal(rendered.visibleOrder, 'match', label)
      assert.equal(rendered.exact, true, label)
      if (!valid) {
        assert.equal(await discover(page, requested, { timeout: 200 }), 'lesson-missing', label)
        await page.evaluate(() => {
          document.body.insertAdjacentHTML('afterbegin', '<h1 class="CourseMenuTopTitleText">Course</h1>')
        })
        assert.equal(await readiness(page, url), 'partial', label)
      }
    }
  }
})

for (const { container, style } of [
  { container: 'window', style: 'body { height: 2500px }' },
  { container: 'menu', style: '.menu { height: 60px; overflow: auto }' }
]) {
  test(`flat sortable menus load later lessons on ${container} scroll`, async t => {
    const browser = await chromium.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    const body = `<!doctype html><style>${style}</style>
      ${classroomLayout('sortable-flat.html')}
      <script>
        const menu = document.querySelector('.menu')
        ${container}.addEventListener('scroll', () => menu.insertAdjacentHTML('beforeend',
          '<div aria-roledescription="sortable"><a href="?md=last">Last</a></div>'), {once:true})
      </script>`
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body }))
    await page.goto('https://www.skool.com/demo/classroom/abc')
    const found = await discover(page, { community: 'demo', course: 'abc' })
    assert.ok(typeof found === 'object')
    assert.deepEqual(ids(found.outline?.entries ?? []), [...orderedLessons['sortable-flat.html'], 'last'])
  })
}

test('classroom cover tiles without explicit cards give estimates only', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route =>
    route.fulfill({
      contentType: 'text/html',
      body: '<nav>Classroom Community</nav><div style="width:200px;height:90px;background-image:url(data:,cover)"></div>'
    })
  )
  const url = 'https://www.skool.com/demo/classroom'
  assert.equal(await checkCourse(page, url, 700, undefined, true), 'classroom-visible')
  const found = await discover(page, { community: 'demo' })
  assert.ok(typeof found === 'object')
  assert.equal(found.cards, 1)
  assert.equal(found.estimated, true)
  assert.equal(found.links, undefined)
})

test('review keeps the matching accordion section open', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route =>
    route.fulfill({
      contentType: 'text/html',
      body: `<aside>
      <div data-section-id="one"><button aria-expanded="true">Start</button><a href="?md=example">Exact</a></div>
      <div data-section-id="two"><button aria-expanded="false"
        onclick="this.ariaExpanded='true';document.querySelector('button').ariaExpanded='false'">Next</button>
        <a href="?md=other">Other</a></div></aside>`
    })
  )
  await page.goto('https://www.skool.com/demo/classroom/abc?md=example')
  const found = await discover(page, { community: 'demo', course: 'abc', lesson: 'example' }, { timeout: 1000 })
  assert.ok(typeof found === 'object')
  assert.equal(found.lessonTitle, 'Exact')
})
