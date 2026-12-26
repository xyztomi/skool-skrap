import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { extensionOrigin, startTerminal } from './testTerminal'

test('popup previews fixtures and sends only the confirmed lesson to the terminal', { timeout: 15000 }, async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route => route.fulfill({
    contentType: 'text/html',
    body: readFileSync('firefox/popup.html', 'utf8').replace('<script src="popup.js"></script>', '<section></section>')
  }))
  const classroom = 'https://www.skool.com/demo/classroom'
  async function inspect(url: string, body: string) {
    await page.goto(url)
    await page.locator('section').evaluate((element, html) => { element.innerHTML = html }, body)
    // Mock the Firefox popup API, running the serialized function in the fixture.
    await page.addScriptTag({ content: `
      window.fetch = async (url, options) => {
        return { status: await window.deliver(JSON.stringify({ url, ...options })) }
      }
      window.browser = {
        tabs: { query: async () => [{ url: location.href, id: 1 }] },
        scripting: { executeScript: async ({ func }) => {
          if (location.hostname !== 'www.skool.com') throw Error('Unexpected injection')
          return [{ result: func() }]
        }}
      }` })
    await page.addScriptTag({ path: 'firefox/popup.js' })
    return page.locator('h1').innerText()
  }
  const requests: string[] = []
  const { code, port, key, nextLine } = await startTerminal(t)
  const endpoint = 'http://127.0.0.1:' + port + '/share'
  // Simulate Firefox's extension origin while delivering the actual popup request.
  await page.exposeFunction('deliver', async (raw: string) => {
    requests.push(raw)
    const { url, headers, method, body } = JSON.parse(raw)
    assert.equal(url, endpoint)
    const response = await fetch(endpoint, {
      method, body, headers: { ...headers, origin: extensionOrigin }, redirect: 'error'
    })
    return response.status
  })
  const links = `
    <a href="/demo/classroom/abc">One</a>
    <a href="/demo/classroom/abc/?md=2">Duplicate</a>
    <a hidden href="/demo/classroom/b">Hidden</a>
    <a href="/elsewhere/classroom/abc">Other</a>
    <a href="https://example.org/demo/classroom/c">External</a>`
  assert.equal(await inspect(classroom, links), 'Classroom detected')
  assert.equal(await page.locator('p').innerText(), 'demo · 1 visible course link')
  await page.locator('section').evaluate(element => element.replaceChildren())
  await page.getByText('Check again').click()
  assert.equal(await page.locator('h1').innerText(), 'Page unverified')
  const nav = '<nav><a>Community</a><a>Classroom</a><a>Calendar</a></nav>'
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
  assert.equal(await inspect(classroom + '/abc', '<div class="CourseMenuTopTitleText">Intro</div>'), 'Course detected')
  const lessonUrl = classroom + '/abc?md=example'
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
  async function refreshOutline(html: string) {
    await page.locator('section').evaluate((element, body) => { element.innerHTML = body }, html)
    await page.getByText('Check again', { exact: true }).click()
  }
  const outline = page.getByRole('region', { name: 'Course outline' })
  assert.match(await outline.innerText(), /may be incomplete/i)
  await inspect(lessonUrl, `
    <a href="?md=first">Welcome</a>
    <a hidden href="?md=example">Hidden</a>
    <a href="/demo/classroom/abc/?md=example">Welcome</a>
    <a href="?md=example">Duplicate</a>
    <a href="/demo/classroom/other?md=wrong">Other course</a>`)
  assert.deepEqual(await outline.locator('li').allInnerTexts(), ['Welcome\nfirst', 'Welcome\nexample'])
  assert.equal(await outline.locator('[aria-current="page"] code').innerText(), 'example')
  await inspect(lessonUrl, `
    <div data-rbd-draggable-id="set-start">
      <button aria-expanded="true">Basics</button>
      <div data-rbd-draggable-id="setModule-42"><a href="?md=example"><span class="MenuItemTitle">Welcome</span> 5 min</a></div>
      <div data-rbd-draggable-id="setModule-43">Practice</div>
    </div>
    <div data-rbd-draggable-id="module-7"><a href="?md=1&md=2">Ambiguous</a></div>
    <div data-rbd-draggable-id="set-end" aria-expanded="false">Advanced</div>`)
  const rows = outline.locator('ol > li')
  assert.deepEqual(await rows.locator(':scope > code').allTextContents(), ['start', 'example', 'Unresolved', 'Unresolved', 'end'])
  assert.deepEqual(await outline.locator('ol ol li').allInnerTexts(), ['Welcome\nexample', 'Practice\nUnresolved'])
  assert.match(await rows.last().innerText(), /Advanced.*collapsed/i)
  assert.match(await outline.innerText(), /Basics/)
  await refreshOutline('<div data-section-id="" aria-busy="true"><h3>Advanced</h3></div>')
  assert.match(await outline.innerText(), /Loading/)
  assert.deepEqual(await rows.locator('code').allTextContents(), ['Unresolved'])
  await refreshOutline('<div data-section-id="end"><h3>Advanced</h3><a href="?md=example">Final</a></div>')
  assert.doesNotMatch(await outline.innerText(), /Loading|Basics|Collapsed/)
  assert.equal(await outline.locator('[aria-current="page"]').innerText(), 'Final\nexample')
  await inspect(lessonUrl, `
    <main aria-busy="true"><a href="?md=example">Next lesson</a></main>
    <aside>
      <div data-section-id="a"><h3>Start</h3>
        <div data-lesson-id="example">
          <a aria-hidden="true" href="?md=wrong">Copy</a>
          <a href="?md=example"><span hidden class="MenuItemTitle">Hidden</span>Selected</a>
        </div>
        <div data-lesson-id="x"><a href="?md=y">Conflict</a></div>
        <div data-rbd-draggable-id="module-z"><a href="?md=z">One</a><a href="?md=w">Two</a></div>
      </div>
      <div data-section-id="b"><span class="SetTitle">Later</span><button aria-expanded="false">Toggle</button>
        <a href="?md=closed">Closed</a>
      </div>
    </aside>`)
  assert.deepEqual(await rows.locator('code').allTextContents(), ['a', 'example', 'Unresolved', 'Unresolved', 'b'])
  assert.match(await page.locator('p').innerText(), /Lesson · Selected/)
  assert.match(await outline.innerText(), /Later · Collapsed/)
  assert.doesNotMatch(await outline.innerText(), /Loading|Hidden|Closed/)
  await inspect(lessonUrl, `
    <nav><a href="?md=next">Next lesson</a></nav>
    <div><div data-rbd-draggable-id="module-8"><a href="?md=example">Current</a></div>
      <div data-rbd-draggable-id="module-9"><a href="?md=next">Final</a></div></div>`)
  assert.deepEqual(await rows.allInnerTexts(), ['Current\nexample', 'Final\nnext'])
  assert.equal(await inspect(lessonUrl, '<input type=password>'), 'Sign-in required')
  assert.equal(await inspect(classroom, '<input type=password>'), 'Sign-in required')
  assert.equal(await inspect('https://example.org/demo/classroom', links), 'Open a Skool classroom')

  await inspect(lessonUrl + '&token=private#secret', `
    <div class="CourseMenuTopTitleText">Intro</div>
    <input hidden type=password value="password">
    <a href="?md=example">First<br>lesson</a>`)
  await page.evaluate(() => { document.cookie = 'session=private' })
  const input = page.getByLabel('Pairing code')
  await input.fill(code, { timeout: 1500 })
  const send = page.getByRole('button', { name: 'Send to personal' })
  assert.ok(await send.isEnabled())
  assert.match(await page.locator('main').innerText(), /demo.*abc.*example/s)
  await page.getByText('Cancel').click()
  assert.equal(await input.inputValue(), '')
  assert.deepEqual(requests, [])
  await input.fill(code)
  await page.evaluate(() => history.replaceState(null, '', '?md=changed'))
  await send.click()
  await page.getByText(/Page changed/).waitFor({ timeout: 1500 })
  assert.deepEqual(requests, [])
  await page.evaluate(() => history.replaceState(null, '', '?md=example&token=private#secret'))
  await page.getByText('Check again', { exact: true }).click()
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
  assert.equal(request.url, endpoint)
  assert.equal(request.credentials, 'omit')
  assert.equal(request.headers.authorization, 'Bearer ' + key)
  assert.doesNotMatch(requests.join(''), /private|secret|password|session/)
  assert.deepEqual(JSON.parse(request.body), {
    profile: 'personal', origin: 'https://www.skool.com', community: 'demo',
    course: 'abc', lesson: 'example', courseTitle: 'Intro', lessonTitle: 'First lesson', estimated: false
  })
})
