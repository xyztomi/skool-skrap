import { readOutline } from './draft'
import assert from 'node:assert/strict'
import { chromium } from 'patchright'
import test from 'node:test'
import { discover } from './discovery'
import { targetUrl } from './target'

const target = { community: 'demo' }
const group = { name: 'demo', id: 'a'.repeat(32) }
function record(name: string, title: string, hasAccess = 1) {
  const id = name.repeat(4)
  return {
    name,
    id,
    rootId: id,
    unitType: 'course',
    groupId: group.id,
    metadata: { title, hasAccess, coverImage: '/cover/' + name, desc: 'private detail' }
  }
}
function tile(course: ReturnType<typeof record>) {
  return `<div role="button" aria-roledescription="sortable" style="width:200px;height:100px">
    <img src="${course.metadata.coverImage}" style="width:180px;height:72px"><div>${course.metadata.title}</div>
  </div>`
}

test('classroom buttons confirm only visible accessible group courses in rendered order', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const a = record('aaaaaaaa', 'Basics')
  const b = record('bbbbbbbb', 'Basics')
  const locked = record('cccccccc', 'Locked', 0)
  const other = { ...record('dddddddd', 'Other'), groupId: 'e'.repeat(32) }
  const hidden = record('eeeeeeee', 'Hidden')
  const allCourses = [a, locked, other, hidden, b]
  const data = { props: { pageProps: { currentGroup: group, allCourses } } }
  const body = `<nav>Classroom Community</nav>
    ${[b, locked, other, a].map(tile).join('')}
    <script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`
  await page.route('**/*', route =>
    route.request().isNavigationRequest() ? route.fulfill({ contentType: 'text/html', body }) : route.abort()
  )
  await page.goto(targetUrl(target))
  const found = await discover(page, target)
  assert.ok(typeof found === 'object')
  assert.deepEqual(found.links, ['bbbbbbbb', 'aaaaaaaa'])
  assert.equal(found.cards, 2)
  assert.equal(found.estimated, true)
  assert.doesNotMatch(JSON.stringify(found), /private detail|Hidden|Locked|Other|cover/)
})

test('a matching sortable section uses its authorized lesson rows without toggling saved expansion', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const course = record('1234abcd', 'Course')
  const unit = { ...record('22222222', 'Section'), unitType: 'set', rootId: course.id }
  const row = { ...record('33333333', 'Example'), unitType: 'module', rootId: course.id }
  const second = { ...row, id: '4'.repeat(32) }
  const children = [{ course: row }, { course: second }]
  const props = { currentGroup: group, course: { course, children: [{ course: unit, children }] } }
  let toggled = false
  page.on('console', () => {
    toggled = true
  })
  await page.route('**/*', route =>
    route.fulfill({
      contentType: 'text/html',
      body: `
  <div><div role="button" aria-roledescription="sortable" aria-disabled="true" onclick="console.log('toggle')">
    <div><div title="Section">Section</div></div><div><div><svg></svg></div></div>
  </div><div></div></div>
  <script type="application/json" id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: props } })}</script>`
    })
  )
  const scope = { community: 'demo', course: course.name }
  await page.goto(targetUrl(scope))
  const found = await discover(page, scope)
  assert.ok(typeof found === 'object')
  assert.deepEqual([...readOutline(found).lessons], [row.id, second.id])
  assert.equal(toggled, false)
  second.metadata = { ...row.metadata, hasAccess: 0 }
  await page.reload()
  const partial = await discover(page, scope)
  assert.ok(typeof partial === 'object')
  assert.equal(readOutline(partial).lessons.has(second.id), false)
  assert.ok(readOutline(partial).gaps.size)
})
