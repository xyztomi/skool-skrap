import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { connection } from './connection'
import { readOutline } from './draft'
import { validProfile } from './profile'
import { identifier, type Target } from './target'

type Scope = 'classroom' | 'course' | 'lesson'

function saved(scope: Scope, index: number) {
  const db = new DatabaseSync(join(homedir(), '.skool-skrap', 'library.sqlite'), { readOnly: true })
  try {
    const profile = db.prepare('SELECT profile FROM selection').get()?.profile
    if (typeof profile !== 'string' || !validProfile(profile)) return
    const query = {
      classroom: 'SELECT DISTINCT community FROM pages WHERE profile = ? AND course IS NULL ORDER BY community',
      course:
        'SELECT DISTINCT community, course FROM pages WHERE profile = ? AND course IS NOT NULL ORDER BY community, course',
      lesson: 'SELECT community, course, lesson FROM savedLessons WHERE profile = ? ORDER BY community, course, lesson'
    }
    const row = db.prepare(query[scope] + ' LIMIT 1 OFFSET ?').get(profile, index - 1)
    if (!row || !Object.values(row).every(identifier)) return
    return { profile, target: row as Target }
  } finally {
    db.close()
  }
}

// Independently compare the final rendered HTML with discovery. Keep page
// data, labels, URLs and IDs inside the page and return only aggregates.
export function compareRendered({ target, ids }: { target: Target; ids: string[] }) {
  const visible = (node: Element) =>
    !node.closest('[aria-hidden=true]') &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    node.getClientRects().length > 0
  const sortable = '[role=button][aria-roledescription=sortable]'
  const section =
    '[data-section-id], [data-rbd-draggable-id^="set-"], div:has(> ' + sortable + ':first-child > div > [title])'
  const rows = 'a[href], [data-lesson-id]'
  const path = '/' + target.community + '/classroom/'
  const rendered = new Set<string>()
  let tiles = 0
  let collapsed = 0
  let sections = 0
  if (target.course) {
    for (const node of document.querySelectorAll(section)) {
      if (!visible(node)) continue
      sections++
      if (
        node.matches('[aria-expanded=false]') ||
        node.querySelector('[aria-expanded=false]') ||
        !Array.from(node.querySelectorAll(rows)).some(visible)
      )
        collapsed++
    }
    // Flat outlines can mix marked rows and unmarked links. A trailing
    // next-lesson link outside the outline has no marked row after it.
    const marked =
      '[data-lesson-id], [data-rbd-draggable-id^="module-"], [data-rbd-draggable-id^="setModule-"], ' +
      sortable +
      ':has(> a)'
    function hasRow(node: Element, direction: 'previousElementSibling' | 'nextElementSibling') {
      for (let other = node[direction]; other; other = other[direction]) {
        if (other.matches(marked) && visible(other)) return true
      }
      return false
    }
    for (const node of document.querySelectorAll<HTMLElement>(rows)) {
      if (!visible(node)) continue
      const menu = node.closest(
        'aside, :is(nav, [role=navigation]):is([aria-label="Course lessons" i], [aria-label="Course outline" i]), [class*="CourseMenuWrapper"], [data-rbd-draggable-id], [data-lesson-id], [aria-roledescription=sortable], ' +
          section
      )
      if (!menu && !(hasRow(node, 'previousElementSibling') && hasRow(node, 'nextElementSibling'))) continue
      if (node instanceof HTMLAnchorElement) {
        if (node.origin !== location.origin || node.pathname.replace(/\/$/, '') !== path + target.course) continue
        const values = new URLSearchParams(node.search).getAll('md')
        if (values.length === 1) rendered.add(values[0])
      } else if (node.dataset.lessonId) rendered.add(node.dataset.lessonId)
    }
  } else {
    const script = document.querySelector('script#__NEXT_DATA__[type="application/json"]')
    const props = JSON.parse(script?.textContent || '{}')?.props?.pageProps
    type Course = { name: string; groupId: string; metadata?: { title: string; coverImage: string; hasAccess: number } }
    const courses: Course[] = Array.isArray(props?.allCourses) ? props.allCourses : []
    for (const node of document.querySelectorAll<HTMLElement>('a[href], ' + sortable)) {
      if (!visible(node)) continue
      if (node instanceof HTMLAnchorElement) {
        if (node.origin !== location.origin || !node.pathname.startsWith(path)) continue
        const id = node.pathname.slice(path.length).replace(/\/$/, '')
        if (/^[\w-]+$/.test(id)) rendered.add(id)
      } else if (!node.querySelector('a[href]')) {
        const cover = Array.from(node.querySelectorAll('img')).find(visible)?.getAttribute('src')
        if (!cover) continue
        tiles++
        // biome-ignore lint/performance/useDomNodeTextContent: Only the first rendered line labels a tile.
        const title = node.innerText.trim().split('\n')[0].trim()
        const matches = courses.filter(
          item =>
            item?.groupId === props.currentGroup?.id &&
            item?.metadata?.title === title &&
            item.metadata.coverImage === cover
        )
        if (matches.length === 1 && matches[0].metadata?.hasAccess === 1) rendered.add(matches[0].name)
      }
    }
  }
  let previous = -1
  const ordered = [...rendered].every(id => {
    const next = ids.indexOf(id)
    if (next <= previous) return false
    previous = next
    return true
  })
  return {
    tiles,
    sections,
    collapsed,
    discovered: ids.length,
    rendered: rendered.size,
    visibleOrder: rendered.size === 0 ? 'unknown' : ordered ? 'match' : 'mismatch',
    exact: rendered.size > 0 && ordered && rendered.size === ids.length,
    requestedVisible: target.lesson ? rendered.has(target.lesson) : undefined
  }
}

export async function inspectSaved(args: string[], signal: AbortSignal, launch?: Parameters<typeof connection>[1]) {
  const [scope, value = '1'] = args
  if (
    (scope !== 'classroom' && scope !== 'course' && scope !== 'lesson') ||
    args.length > 2 ||
    !/^[1-9]\d*$/.test(value) ||
    !Number.isSafeInteger(Number(value))
  )
    return 'Usage: npm run inspect -- classroom|course|lesson [index]'
  const selection = saved(scope, Number(value))
  if (!selection) return 'No saved target at this index.'
  const { profile, target } = selection
  let summary: ReturnType<typeof compareRendered> | undefined
  const result = await connection(profile, launch).inspect(target, signal, async (page, found) => {
    const ids = target.course ? [...readOutline(found).lessons] : (found.links ?? [])
    summary = await page.evaluate(compareRendered, { target, ids })
  })
  if (typeof result === 'string') return result
  if (!summary) return 'unverified'
  return {
    scope,
    ...summary,
    estimatedCards: result.cards ?? 0,
    estimated: result.estimated,
    gaps: result.outline ? [...readOutline(result).gaps] : []
  }
}

if (require.main === module) {
  const controller = new AbortController()
  process.once('SIGINT', () => controller.abort())
  inspectSaved(process.argv.slice(2), controller.signal)
    .then(result => {
      if (typeof result === 'string') {
        console.error(result)
        process.exitCode = 1
      } else console.log(JSON.stringify(result))
    })
    .catch(() => {
      console.error('Inspection unavailable. Check the saved TUI library.')
      process.exitCode = 1
    })
}
