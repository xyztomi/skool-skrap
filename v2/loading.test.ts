import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { chromium } from 'patchright'
import { discover } from './discovery'
import { readOutline } from './draft'

async function outline(t: TestContext, body: string) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body }))
  await page.goto('https://www.skool.com/demo/classroom/abc')
  const found = await discover(page, { community: 'demo', course: 'abc' })
  assert.ok(typeof found === 'object')
  return readOutline(found)
}

test('a busy accordion finishes loading before the next section opens', async t => {
  const result = await outline(
    t,
    `<aside>
    <div data-section-id="one"><button aria-expanded="false">Start</button></div>
    <div data-section-id="two"><button aria-expanded="false">Next</button></div>
  </aside>
  <script>
    const menu = document.querySelector('aside')
    const [first, second] = document.querySelectorAll('button')
    first.onclick = () => {
      first.ariaExpanded = 'true'
      menu.ariaBusy = 'true'
      setTimeout(() => {
        if (first.ariaExpanded === 'true') first.insertAdjacentHTML('afterend','<a href="?md=example">Lesson</a>')
        menu.ariaBusy = 'false'
      }, 400)
    }
    second.onclick = () => {
      first.ariaExpanded = 'false'
      second.ariaExpanded = 'true'
      second.insertAdjacentHTML('afterend','<a href="?md=last">Lesson</a>')
    }
  </script>`
  )
  assert.deepEqual([...result.lessons], ['example', 'last'])
})

function virtualMenu(next: string) {
  return `<!doctype html><aside style="height:50px; overflow:auto">
    <div style="height:100px"><a href="?md=example">Lesson</a><a href="?md=middle">Lesson</a></div>
  </aside>
  <script>
    document.querySelector('aside').onscroll = () => {
      document.querySelector('div').innerHTML = '${next}'
    }
  </script>`
}

test('overlapping virtual rows preserve flat lesson order by ID', async t => {
  const result = await outline(t, virtualMenu('<a href="?md=middle">Lesson</a><a href="?md=last">Lesson</a>'))
  assert.deepEqual([...result.lessons], ['example', 'middle', 'last'])
  assert.equal(result.gaps.size, 0)
})

test('disjoint virtual rows signal incomplete discovery', async t => {
  const result = await outline(t, virtualMenu('<a href="?md=last">Lesson</a>'))
  assert.ok(result.gaps.has('loading'))
})
