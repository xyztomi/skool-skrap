import { readFileSync } from 'node:fs'
import nodeTest, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { chromium, firefox, type BrowserType } from 'playwright'
import { extensionOrigin, startTerminal } from './testTerminal'

const classroom = 'https://www.skool.com/demo/classroom'
const lessonUrl = classroom + '/abc?md=example'
const nav = '<nav><a>Community</a><a>Classroom</a><a>Calendar</a></nav>'

function fixture(name: string) {
  return readFileSync('v2/fixtures/' + name + '.html', 'utf8')
}

type Fixture = { context: TestContext, engine: BrowserType }

function test(name: string, run: (fixture: Fixture) => Promise<void>) {
  for (const engine of [chromium, firefox]) {
    nodeTest(engine.name() + ' · ' + name, { timeout: 30000 }, context => run({ context, engine }))
  }
}

async function popup(t: Fixture, deliver?: (raw: string) => Promise<number>) {
  const browser = await t.engine.launch()
  t.context.after(() => browser.close())
  const page = await browser.newPage()
  const tab = await browser.newPage()
  page.setDefaultTimeout(2000)
  await tab.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  await page.route('**/*', route => route.fulfill({
    contentType: 'text/html',
    body: readFileSync('firefox/popup.html', 'utf8').replace('<script src="popup.js"></script>', '')
  }))

  // Run the serialized inspector in a separate document, as Firefox does.
  await page.exposeFunction('activeUrl', () => tab.url())
  await page.exposeFunction('inspectTab', (source: string, args: boolean[]) => {
    assert.equal(new URL(tab.url()).hostname, 'www.skool.com')
    return tab.evaluate('(' + source + ')(...' + JSON.stringify(args) + ')')
  })
  const requests: string[] = []
  await page.exposeFunction('deliver', (raw: string) => {
    requests.push(raw)
    return deliver?.(raw) ?? 500
  })
  async function setBody(html: string) {
    await tab.evaluate(body => { document.body.innerHTML = body }, html)
  }
  const ready = page.locator('body > button:enabled')
  async function inspect(url: string, body: string) {
    await tab.goto(url)
    await setBody(body)
    await page.goto('https://popup.test/')
    await page.addScriptTag({ content: `
      window.fetch = async (url, options) => ({
        status: await window.deliver(JSON.stringify({ url, ...options }))
      })
      window.browser = {
        tabs: { query: async () => [{ url: await window.activeUrl(), id: 1 }] },
        scripting: { executeScript: async ({ func, args }) => [{ result: await window.inspectTab(func.toString(), args) }] }
      }` })
    await page.addScriptTag({ path: 'firefox/popup.js' })
    await ready.waitFor()
    return page.locator('h1').innerText()
  }
  async function refresh(body: string) {
    await setBody(body)
    await page.getByText('Check again', { exact: true }).click()
    await ready.waitFor()
  }
  async function manualCopy() {
    await page.addScriptTag({ content: 'Object.defineProperty(navigator, "clipboard", {value: undefined})' })
    await page.getByRole('button', { name: 'Copy diagnostic sample' }).click()
    const sample = page.getByLabel('Diagnostic sample', { exact: true })
    await sample.waitFor()
    return { sample, html: await sample.inputValue() }
  }
  const outline = page.getByRole('region', { name: 'Course outline' })
  const rows = outline.locator('ol > li')
  return { page, tab, inspect, refresh, outline, rows, requests, manualCopy }
}

test('classroom counts visible course links and clears stale results', async t => {
  const { page, inspect, refresh } = await popup(t)
  const links = `
    <a href="/demo/classroom/abc">One</a>
    <a href="/demo/classroom/abc/?md=2">Duplicate</a>
    <a hidden href="/demo/classroom/b">Hidden</a>
    <a href="/elsewhere/classroom/abc">Other</a>
    <a href="https://example.org/demo/classroom/c">External</a>`
  assert.equal(await inspect(classroom, links), 'Classroom detected')
  assert.equal(await page.locator('p').innerText(), 'demo · 1 visible course link')
  await refresh('')
  assert.equal(await page.locator('h1').innerText(), 'Page unverified')
})

test('classroom estimates visible cards without course links', async t => {
  const { page, inspect } = await popup(t)
  const tiles = `
    <style>nav a {display:inline-block} .cover {width:348px;height:196px}</style>
    <div class="CourseCard"><img class="cover"></div>
    <div class="cover" style="background-image:url('data:image/png;base64,AA==')"></div>
    <img class="cover">
    <img hidden class="cover"><aside><img class="cover"></aside><img width="40" height="40">`
  assert.equal(await inspect(classroom, nav + tiles), 'Classroom detected')
  assert.match(await page.locator('p').innerText(), /3 possible course cards/)
  assert.equal(await inspect(classroom, nav), 'Classroom detected')
  assert.match(await page.locator('p').innerText(), /count unavailable/)
})

test('course preview distinguishes estimated titles and filters private text', async t => {
  const { page, inspect } = await popup(t)
  assert.equal(await inspect(classroom + '/abc', '<div class="CourseMenuTopTitleText">Intro</div>'), 'Course detected')
  const course = `${nav}<aside>
    <div>Example Course</div><div><span>0</span><span>%</span></div>
    <div>First lesson</div><div>Example Lesson</div><div>Next lesson</div>
    </aside><main><h2>Example Lesson</h2></main>`
  assert.equal(await inspect(lessonUrl, course), 'Course detected')
  assert.equal(await page.locator('p').innerText(), 'demo\nExample Course\nLesson · Example Lesson\nEstimated titles')
  await inspect(lessonUrl, course.replace('Example Course', 'https://example.org/?token=private'))
  assert.doesNotMatch(await page.locator('p').innerText(), /private/)
  assert.equal(await inspect(lessonUrl, nav), 'Lesson URL detected')
  assert.equal(await inspect(lessonUrl, '<a href="?md=example">First lesson</a>'), 'Course detected')
  assert.match(await page.locator('p').innerText(), /Lesson · First lesson/)
})

test('Firefox sortable menu preserves eight lessons and selects the sixth by URL', async t => {
  const { page, inspect, rows, outline } = await popup(t)
  assert.equal(await inspect(lessonUrl, fixture('firefox-flat')), 'Course detected')
  assert.equal(await page.locator('p').innerText(), 'demo\nSample course\nLesson · Lesson 6\nEstimated titles')
  assert.deepEqual(await rows.locator('code').allTextContents(),
    ['first', 'second', 'third', 'fourth', 'fifth', 'example', 'seventh', 'eighth'])
  assert.equal(await outline.locator('[aria-current="page"]').innerText(), 'Lesson 6\nexample')
})

test('flat outline distinguishes repeated titles and ignores hidden and foreign links', async t => {
  const { inspect, outline } = await popup(t)
  await inspect(lessonUrl, '<a href="?md=example">Only visible lesson</a>')
  assert.match(await outline.innerText(), /may be incomplete/i)
  await inspect(lessonUrl, fixture('flat'))
  assert.deepEqual(await outline.locator('li').allInnerTexts(), ['Welcome\nfirst', 'Welcome\nexample'])
  assert.equal(await outline.locator('[aria-current="page"] code').innerText(), 'example')
})

test('sections preserve classroom order and show unresolved rows', async t => {
  const { inspect, outline, rows } = await popup(t)
  await inspect(lessonUrl, fixture('sections'))
  assert.deepEqual(await rows.locator(':scope > code').allTextContents(), ['start', 'example', 'Unresolved', 'Unresolved', 'end'])
  assert.deepEqual(await outline.locator('ol ol li').allInnerTexts(), ['Welcome\nexample', 'Practice\nUnresolved'])
  assert.match(await rows.last().innerText(), /Advanced.*collapsed/i)
  assert.match(await outline.innerText(), /Basics/)
})

test('refresh replaces collapsed and loading sections with the selected lesson', async t => {
  const { inspect, refresh, rows, outline } = await popup(t)
  await inspect(lessonUrl, fixture('sections'))
  assert.match(await outline.innerText(), /Basics/)
  await refresh('<div data-section-id="" aria-busy="true"><h3>Advanced</h3></div>')
  assert.match(await outline.innerText(), /Loading/)
  assert.deepEqual(await rows.locator('code').allTextContents(), ['Unresolved'])
  await refresh('<div data-section-id="end"><h3>Advanced</h3><a href="?md=example">Final</a></div>')
  assert.doesNotMatch(await outline.innerText(), /Loading|Basics|Collapsed/)
  assert.equal(await outline.locator('[aria-current="page"]').innerText(), 'Final\nexample')
})

test('sidebar ignores hidden copies and flags conflicting lesson IDs', async t => {
  const { page, inspect, outline, rows } = await popup(t)
  await inspect(lessonUrl, fixture('sidebar'))
  assert.deepEqual(await rows.locator('code').allTextContents(), ['a', 'example', 'Unresolved', 'Unresolved', 'b'])
  assert.match(await page.locator('p').innerText(), /Lesson · Selected/)
  assert.match(await outline.innerText(), /Later · Collapsed/)
  assert.doesNotMatch(await outline.innerText(), /Loading|Hidden|Closed/)
})

test('explicit lesson rows take priority over navigation', async t => {
  const { inspect, rows } = await popup(t)
  await inspect(lessonUrl, fixture('navigation'))
  assert.deepEqual(await rows.allInnerTexts(), ['Current\nexample', 'Final\nnext'])
})

test('sign-in and non-Skool pages do not offer pairing', async t => {
  const { inspect, page } = await popup(t)
  assert.equal(await inspect(lessonUrl, '<input type=password>'), 'Sign-in required')
  assert.equal(await inspect(classroom, '<input type=password>'), 'Sign-in required')
  assert.equal(await inspect('https://example.org/demo/classroom', fixture('flat')), 'Open a Skool classroom')
  assert.equal(await page.locator('fieldset').isVisible(), false)
})

test('cancel and changed selection prevent delivery', async t => {
  const { page, tab, inspect, requests } = await popup(t)
  await inspect(lessonUrl, fixture('flat'))
  const code = 'personal:12345:' + 'a'.repeat(32)
  const input = page.getByLabel('Pairing code')
  await input.fill(code, { timeout: 1500 })
  const send = page.getByRole('button', { name: 'Send to personal' })
  assert.ok(await send.isEnabled())
  assert.match(await page.locator('main').innerText(), /demo.*abc.*example/s)
  await page.getByText('Cancel').click()
  assert.equal(await input.inputValue(), '')
  assert.deepEqual(requests, [])
  await input.fill(code)
  await tab.locator('a[href="?md=first"]').evaluate(link => { link.textContent = 'Updated' })
  await send.click()
  await page.getByText(/Page changed/).waitFor({ timeout: 1500 })
  assert.deepEqual(requests, [])
  await input.fill(code)
  await tab.evaluate(() => history.replaceState(null, '', '?md=changed'))
  await send.click()
  await page.getByText(/Page changed/).waitFor({ timeout: 1500 })
  assert.deepEqual(requests, [])
})

function pairedPopup(t: Fixture, port: string) {
  const endpoint = 'http://127.0.0.1:' + port + '/share'
  // Simulate Firefox's extension origin while delivering the actual popup request.
  return popup(t, async raw => {
    const { url, headers, method, body } = JSON.parse(raw)
    assert.equal(url, endpoint)
    const response = await fetch(endpoint, {
      method, body, headers: { ...headers, origin: extensionOrigin }, redirect: 'error'
    })
    return response.status
  })
}

test('delivery sends the reviewed outline and confirmed lesson to the terminal', async t => {
  const { code, port, key, nextLine } = await startTerminal(t.context)
  const { page, tab, inspect, requests } = await pairedPopup(t, port)

  await inspect(lessonUrl + '&token=private#secret', `
    <div class="CourseMenuTopTitleText">Intro</div>
    <input hidden type=password value="password">
    <a href="?md=example">First<br>lesson</a>`)
  await tab.evaluate(() => { document.cookie = 'session=private' })
  const input = page.getByLabel('Pairing code')
  const send = page.getByRole('button', { name: 'Send to personal' })
  await input.fill(code.replace('personal:', 'other:'))
  await page.getByRole('button', { name: 'Send to other' }).click()
  await page.getByText(/Could not confirm delivery/).waitFor({ timeout: 1500 })
  assert.equal(requests.length, 1)
  await input.fill(code)
  await send.click()
  await page.getByText('Sent to personal').waitFor({ timeout: 1500 })
  assert.equal(requests.length, 2)
  assert.match(await nextLine(), /Firefox/)
  assert.match(await nextLine(), /reconnect/)
  assert.match(await nextLine(), /personal.*demo.*Intro.*abc.*First lesson.*example/)
  const request = JSON.parse(requests[1])
  assert.equal(request.credentials, 'omit')
  assert.equal(request.headers.authorization, 'Bearer ' + key)
  assert.doesNotMatch(requests.join(''), /private|secret|password|session/)
  assert.deepEqual(JSON.parse(request.body), {
    profile: 'personal', origin: 'https://www.skool.com', community: 'demo',
    course: 'abc', lesson: 'example', courseTitle: 'Intro', lessonTitle: 'First lesson', estimated: false,
    outline: { loading: false, entries: [{ id: 'example', title: 'First lesson', selected: true }] }
  })
})

async function shareClassroom(t: Fixture, html: string) {
  const { page, inspect, requests } = await popup(t, async () => 204)
  await inspect(classroom, html)
  await page.getByLabel('Pairing code').fill('personal:12345:' + 'a'.repeat(32))
  await page.getByRole('button', { name: 'Send to personal' }).click()
  await page.getByText('Sent to personal').waitFor()
  return JSON.parse(JSON.parse(requests[0]).body)
}

test('classroom sharing sends distinct visible course IDs without URL parameters', async t => {
  const result = await shareClassroom(t, `
    <a href="/demo/classroom/abc?token=private">First</a>
    <a href="/demo/classroom/abc/">Duplicate</a>
    <a href="/demo/classroom/def">Second</a>
    <a hidden href="/demo/classroom/hidden">Hidden</a>
    <a href="/other/classroom/foreign">Other</a>`)
  assert.deepEqual(result.links, ['abc', 'def'])
  assert.doesNotMatch(JSON.stringify(result), /private/)
})

test('visual classroom sharing estimates cards without inventing course IDs', async t => {
  const result = await shareClassroom(t, '<div class="CourseCard" style="width:300px;height:180px">Example</div>')
  assert.equal(result.cards, 1)
  assert.equal(result.links, undefined)
  assert.equal(result.estimated, true)
})

test('mixed classrooms estimate only cards outside confirmed links', async t => {
  const result = await shareClassroom(t, `
    <style>.CourseCard {width:300px;height:180px}</style>
    <a href="/demo/classroom/abc"><div class="CourseCard">First</div></a>
    <div class="CourseCard"><a href="/demo/classroom/def">Second</a></div>
    <div class="CourseCard">Third</div>`)
  assert.deepEqual(result.links, ['abc', 'def'])
  assert.equal(result.cards, 1)
})

test('a linked title and sibling cover represent one course', async t => {
  const result = await shareClassroom(t, nav + `
    <div class="CourseCard">
      <img width="300" height="180">
      <a class="CourseCardTitle" href="/demo/classroom/abc">First</a>
    </div>`)
  assert.deepEqual(result.links, ['abc'])
  assert.equal(result.cards, undefined)
})

test('sortable section headers group all 43 lessons from popup to terminal', async t => {
  const { code, port, terminal, nextLine } = await startTerminal(t.context)
  const { page, inspect, outline, refresh } = await pairedPopup(t, port)
  // Preserve the sidebar hierarchy and group sizes with synthetic labels and IDs.
  const sortable = 'role="button" aria-roledescription="sortable" aria-disabled="true"'
  const groups = [2, 22, 5, 4, 8, 2].map((size, index) => {
    const lessons = Array.from({ length: size }, (_, row) => {
      const id = index === 3 && row === 1 ? 'example' : 'item-' + index + '-' + row
      return `<div ${sortable}><a href="?md=${id}"><div><div><div title="Lesson">Lesson</div></div></div></a></div>`
    })
    return `<div><div ${sortable}><div><div title="Unit ${index}">Unit ${index}</div></div><div><svg></svg></div></div>
      <div class="items">${lessons.join('')}</div></div>`
  })
  const sidebar = '<div><div><div title="Course">Course</div><span>16%</span></div>' + groups.join('') + '</div>'
  await inspect(lessonUrl, sidebar + '<a href="?md=outside">Next</a>')
  assert.deepEqual(await outline.locator('strong').allTextContents(),
    ['Unit 0', 'Unit 1', 'Unit 2', 'Unit 3', 'Unit 4', 'Unit 5'])
  assert.equal(await outline.locator('ol ol li').count(), 43)
  assert.equal(await outline.locator('[aria-current] code').innerText(), 'example')
  await page.getByLabel('Pairing code').fill(code)
  await page.getByRole('button', { name: 'Send to personal' }).click()
  await page.getByText('Sent to personal').waitFor()
  await nextLine()
  await nextLine()
  await nextLine()
  terminal.stdin.write('select section 4\nselect lesson example\nselect course\ndeselect section 2\nq\n')
  for (const count of [4, 4, 43, 21]) assert.match(await nextLine(), new RegExp(' · ' + count + ' selected'))
  await refresh(sidebar.replace('class="items"', 'hidden'))
  assert.match(await outline.innerText(), /Unit 0 · No visible lessons/)
})

test('copy diagnostic sample recreates only the synthetic sidebar without sending it', async t => {
  const { page, inspect, requests, outline } = await popup(t)
  const sample = '<main>Private body<a href="?md=outside">Outside</a></main>' +
    '<aside id="private" aria-label="Private sidebar"><div data-section-id="private-section">' +
    '<button aria-expanded="true" onclick="private()">Private section</button>' +
    '<div role="button" aria-roledescription="sortable" aria-disabled="true" data-lesson-id="example">' +
    '<a href="?md=example&token=private#private"><div title="Private title">Private title</div></a></div>' +
    '<a href="?md=private-id">Other</a><a href="?md=example">Duplicate</a>' +
    '<img src="private"><script>private</script><input value="private"><a href="https://outside.test">Outside</a>' +
    '</div></aside>'
  await inspect(lessonUrl, sample)
  const copies: string[] = []
  await page.exposeFunction('captureCopy', (value: string) => { copies.push(value) })
  await page.addScriptTag({ content: 'Object.defineProperty(navigator, "clipboard", {value: {writeText: window.captureCopy}})' })
  await page.getByRole('button', { name: 'Copy diagnostic sample' }).click()
  await page.getByText(/Sample copied/).waitFor()
  assert.equal(copies.length, 1)
  assert.deepEqual(requests, [])
  const [html] = copies
  assert.doesNotMatch(html, /private|outside|example|token|onclick|<script|input|img|duplicate|other/i)
  assert.match(html, /aria-expanded="true"/)
  assert.match(html, /aria-roledescription="sortable"/)
  assert.match(html, /aria-disabled="true"/)
  await inspect(classroom + '/abc?md=lesson-1', html)
  assert.equal(await outline.locator('strong').count(), 1)
  assert.deepEqual(await outline.locator('ol ol code').allTextContents(), ['lesson-1', 'lesson-2'])
  assert.equal(await outline.locator('[aria-current] code').innerText(), 'lesson-1')
})

test('clipboard denial offers a flat menu sample and clears it on refresh', async t => {
  const { page, inspect, refresh, manualCopy } = await popup(t)
  await inspect(lessonUrl, fixture('firefox-flat'))
  const copy = page.getByRole('button', { name: 'Copy diagnostic sample' })
  const { sample, html } = await manualCopy()
  assert.equal(html.match(/aria-roledescription="sortable"/g)?.length, 8)
  assert.doesNotMatch(html, /Sample course|Lesson 6|example|drag-help|Drag instructions/)
  await refresh('<input type="password">')
  assert.equal(await copy.count(), 0)
  assert.equal(await sample.inputValue(), '')
})

test('diagnostics preserve repeated IDs, expanded content and determinate progress', async t => {
  const { inspect, outline, manualCopy } = await popup(t)
  await inspect(lessonUrl, `<aside>
    <div role="progressbar" aria-valuenow="73">73%</div>
    <article><details open><summary>Private</summary>
      <div data-section-id="same"><a data-rbd-draggable-id="module-private" href="?md=example">Private</a></div>
      <div data-section-id="same"><a data-rbd-draggable-id="module-private" href="?md=second">Private</a></div>
    </details></article></aside>`)
  const { html } = await manualCopy()
  assert.doesNotMatch(html, /private|same|73/i)
  assert.equal(html.match(/data-section-id="section-1"/g)?.length, 2)
  assert.equal(html.match(/data-rbd-draggable-id="module-1"/g)?.length, 2)
  await inspect(classroom + '/abc?md=lesson-1', html)
  assert.doesNotMatch(await outline.innerText(), /Loading/)
  assert.deepEqual(await outline.locator('ol ol code').allTextContents(), ['lesson-1', 'lesson-2'])
})

test('mixed menus keep explicit anchors and plain links in order', async t => {
  const { inspect, manualCopy, rows } = await popup(t)
  await inspect(lessonUrl, '<a data-lesson-id="example">First</a><a href="?md=two">Second</a>' +
    '<div data-lesson-id="three"><a href="?md=three">Third</a></div>')
  const { html } = await manualCopy()
  assert.equal(html.match(/href=/g)?.length, 2)
  await inspect(classroom + '/abc?md=lesson-1', html)
  assert.deepEqual(await rows.locator('code').allTextContents(), ['lesson-1', 'lesson-2', 'lesson-3'])
})
