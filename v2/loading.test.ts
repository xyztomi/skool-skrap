import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { chromium } from 'patchright'
import { discover } from './discovery'
import { readOutline } from './draft'

import { targetUrl, type Target } from './target'

async function inspectFixture(t: TestContext, body: string, target: Target) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body }))
  await page.goto(targetUrl(target))
  const found = await discover(page, target)
  assert.ok(typeof found === 'object')
  return found
}

async function outline(t: TestContext, body: string) {
  return readOutline(await inspectFixture(t, body, { community: 'demo', course: 'abc' }))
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

function virtualMenu(scope: 'flat' | 'section' | 'classroom', next = ['middle', 'last']) {
  const prefix = scope === 'classroom' ? '/demo/classroom/' : '?md='
  const links = (ids: string[]) => ids.map(id => `<a href="${prefix}${id}">${id}</a>`).join('')
  const section = scope === 'section' ? 'data-section-id="unit"' : ''
  return `<!doctype html><aside style="height:50px; overflow:auto">
    <div ${section} style="height:100px">${links(['example', 'middle'])}</div>
  </aside>
  <script>
    document.querySelector('aside').onscroll = () => {
      document.querySelector('div').innerHTML = '${links(next)}'
    }
  </script>`
}

test('overlapping virtual rows preserve flat lesson order by ID', async t => {
  const result = await outline(t, virtualMenu('flat'))
  assert.deepEqual([...result.lessons], ['example', 'middle', 'last'])
  assert.equal(result.gaps.size, 0)
})

test('disjoint virtual rows signal incomplete discovery', async t => {
  const result = await outline(t, virtualMenu('flat', ['last']))
  assert.ok(result.gaps.has('loading'))
})

test('a section that loses lessons while scrolling signals incomplete discovery', async t => {
  const result = await outline(t, virtualMenu('section'))
  assert.deepEqual([...result.lessons], ['middle', 'last'])
  assert.ok(result.gaps.has('loading'))
})

test('a classroom that loses confirmed courses while scrolling signals incomplete discovery', async t => {
  const found = await inspectFixture(t, virtualMenu('classroom'), { community: 'demo' })
  assert.deepEqual(found.links, ['middle', 'last'])
  assert.equal(found.estimated, true)
})

test('a scrolling section menu loads plain links without a sidebar landmark', async t => {
  const result = await outline(
    t,
    `<!doctype html>
    <h1 class="CourseMenuTopTitleText">Course</h1>
    <div style="overflow:auto;height:50px">
      <div data-section-id="unit" style="height:100px"><a href="?md=example">First</a></div>
    </div>
    <script>
      document.querySelector('div').onscroll = () => document.querySelector('[data-section-id]')
        .insertAdjacentHTML('beforeend','<a href="?md=last">Last</a>')
    </script>`
  )
  assert.deepEqual([...result.lessons], ['example', 'last'])
})
