import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

test('popup recognizes classroom and course fixtures without reading unrelated tabs', async t => {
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
        await window.capture(JSON.stringify({ url, ...options }))
        return { ok: true, status: 204 }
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
  await page.exposeFunction('capture', (body: string) => requests.push(body))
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
  assert.equal(await inspect(lessonUrl, '<input type=password>'), 'Sign-in required')
  assert.equal(await inspect(classroom, '<input type=password>'), 'Sign-in required')
  assert.equal(await inspect('https://example.org/demo/classroom', links), 'Open a Skool classroom')

  await inspect(lessonUrl + '&token=private#secret', `
    <div class="CourseMenuTopTitleText">Intro</div>
    <input hidden type=password value="password">
    <a href="?md=example">First<br>lesson</a>`)
  await page.evaluate(() => { document.cookie = 'session=private' })
  const code = 'personal:45678:' + 'a'.repeat(32)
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
  await input.fill(code)
  await send.click()
  await page.getByText('Sent to personal').waitFor({ timeout: 1500 })
  assert.equal(requests.length, 1)
  const request = JSON.parse(requests[0])
  assert.equal(request.url, 'http://127.0.0.1:45678/share')
  assert.equal(request.credentials, 'omit')
  assert.equal(request.headers.authorization, 'Bearer ' + 'a'.repeat(32))
  assert.doesNotMatch(requests[0], /private|secret|password|session/)
  assert.deepEqual(JSON.parse(request.body), {
    profile: 'personal', origin: 'https://www.skool.com', community: 'demo',
    course: 'abc', lesson: 'example', courseTitle: 'Intro', lessonTitle: 'First lesson', estimated: false
  })
})
