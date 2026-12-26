import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

test('popup recognizes classroom and course fixtures without reading unrelated tabs', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route => route.fulfill({
    contentType: 'text/html',
    body: '<h1></h1><p style="white-space:pre-line"></p><button>Check again</button><section></section>'
  }))
  const classroom = 'https://www.skool.com/demo/classroom'
  async function inspect(url: string, body: string) {
    await page.goto(url)
    await page.locator('section').evaluate((element, html) => { element.innerHTML = html }, body)
    // Mock the Firefox popup API, running the serialized function in the fixture.
    await page.addScriptTag({ content: `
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
  const links = `
    <a href="/demo/classroom/abc">One</a>
    <a href="/demo/classroom/abc/?md=2">Duplicate</a>
    <a hidden href="/demo/classroom/b">Hidden</a>
    <a href="/elsewhere/classroom/abc">Other</a>
    <a href="https://example.org/demo/classroom/c">External</a>`
  assert.equal(await inspect(classroom, links), 'Classroom detected')
  assert.equal(await page.locator('p').innerText(), 'demo · 1 visible course link')
  await page.locator('section').evaluate(element => element.replaceChildren())
  await page.locator('button').click()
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
  assert.equal(await page.locator('p').innerText(), 'demo\nExample Course\nLesson · Example Lesson')
  assert.equal(await inspect(lessonUrl, nav), 'Lesson URL detected')
  assert.equal(await inspect(lessonUrl, '<a href="?md=example">First lesson</a>'), 'Course detected')
  assert.match(await page.locator('p').innerText(), /Lesson · First lesson/)
  assert.equal(await inspect(lessonUrl, '<input type=password>'), 'Sign-in required')
  assert.equal(await inspect(classroom, '<input type=password>'), 'Sign-in required')
  assert.equal(await inspect('https://example.org/demo/classroom', links), 'Open a Skool classroom')
})
