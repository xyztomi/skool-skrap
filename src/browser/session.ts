import { transientStatus } from '../domain/network'
import { inspectClassroom } from './inspect'
import { validProfile } from '../domain/profile'
import { parseTarget, targetUrl } from '../domain/target'
import { mkdir, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, type Page, type Response } from 'patchright'

export function profilePath(root: string, name: string) {
  if (!validProfile(name)) {
    throw new Error('Use a lowercase profile name with letters, digits, hyphens or underscores.')
  }
  return join(root, name)
}

export function courseUrl(input: string) {
  const url = new URL(input)
  if (
    url.origin !== 'https://www.skool.com' ||
    url.username ||
    url.password ||
    !/^\/[\w-]+\/classroom(?:\/[\w-]+)?\/?$/.test(url.pathname)
  ) {
    throw new Error('Expected a Skool course URL.')
  }
  return url.origin + url.pathname.replace(/\/$/, '')
}

export class ProfileError extends Error {
  constructor(readonly code?: string) {
    super('Cannot use the private Chromium profile.')
  }
}

export type BrowserStage =
  'Chromium launch started' | 'Chromium launch completed' | 'Chromium cleanup started' | 'Chromium cleanup completed'

export async function withProfile<T>(
  directory: string,
  visible: boolean,
  run: (page: Page) => Promise<T>,
  {
    signal,
    executablePath,
    stage,
    headless = !visible
  }: { signal?: AbortSignal; executablePath?: string; headless?: boolean; stage?: (event: BrowserStage) => void } = {}
) {
  signal?.throwIfAborted()
  try {
    if (visible) await mkdir(directory, { recursive: true, mode: 0o700 })
    const info = await lstat(directory)
    if (!info.isDirectory() || (process.platform !== 'win32' && info.mode & 0o077)) {
      throw new ProfileError()
    }
  } catch (error) {
    throw new ProfileError((error as NodeJS.ErrnoException).code)
  }

  // Use the same Chromium engine for interactive login and background checks.
  stage?.('Chromium launch started')
  const context = await chromium.launchPersistentContext(directory, {
    channel: 'chromium',
    executablePath,
    headless,
    // The terminal owns Ctrl+C for checks with an abort signal.
    handleSIGINT: !signal,
    chromiumSandbox: true
  })
  stage?.('Chromium launch completed')
  let closing = false
  function close() {
    if (!closing) stage?.('Chromium cleanup started')
    closing = true
    return context.close()
  }
  const stop = () => {
    void close().catch(() => {})
  }
  signal?.addEventListener('abort', stop)
  try {
    signal?.throwIfAborted()
    return await run(await context.newPage())
  } finally {
    signal?.removeEventListener('abort', stop)
    await close()
    stage?.('Chromium cleanup completed')
  }
}

async function navigate(
  page: Page,
  target: string
): Promise<'network' | 'login-required' | 'access-denied' | 'http-error' | 'redirected' | 'loaded'> {
  // Chromium can reject navigation on an empty HTTP error response.
  let status = 0
  function recordStatus(response: Response) {
    if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) {
      status = response.status()
    }
  }
  page.on('response', recordStatus)
  try {
    await page.goto(target, { waitUntil: 'domcontentloaded' })
  } catch {
    if (status < 400) return 'network'
  } finally {
    page.off('response', recordStatus)
  }
  if (status === 401) return 'login-required'
  if (status === 403) return 'access-denied'
  if (transientStatus(status)) return 'network'
  if (status < 200 || status >= 300) return 'http-error'
  if (new URL(page.url()).origin !== new URL(target).origin) return 'redirected'
  return 'loaded'
}

// Hydration can emit framenavigated without replacing the document.
export function trackDocument(page: Page, target: string, report?: (line: string) => void) {
  let committed = false
  let replaced = false
  let changed = false
  type Denial = 'access-denied' | 'login-required'
  let denial: Denial | undefined
  page.on('framenavigated', frame => {
    if (frame !== page.mainFrame()) return
    // Remember even a temporary mismatch between inspection samples.
    if (destination(page, target) !== 'matched') {
      if (!changed) report?.('Target changed during navigation')
      changed = true
    }
    committed = true
  })
  const denied = new Promise<Denial>(resolve => {
    page.on('response', response => {
      if (!response.request().isNavigationRequest() || response.frame() !== page.mainFrame()) return
      if (committed && !replaced) {
        replaced = true
        report?.('Main document replaced')
      }
      if (response.status() === 403) denial = 'access-denied'
      if (response.status() === 401) denial = 'login-required'
      if (denial) resolve(denial)
    })
  })
  function invalidated() {
    if (denial) return denial
    const current = destination(page, target)
    if (current !== 'matched') return current
    if (changed || replaced) return 'redirected' as const
  }
  return { invalidated, denied }
}

export async function openLogin(page: Page) {
  return navigate(page, 'https://www.skool.com/login')
}

export function destination(page: Pick<Page, 'url'>, target: string) {
  const current = new URL(page.url())
  if (current.origin === new URL(target).origin && /^\/(login|signup)(\/|$)/.test(current.pathname))
    return 'login-required'
  // A course can resume one lesson on hydration. Only an unqualified
  // course request can match the parent of a valid lesson URL.
  const resumed = parseTarget(current.href)
  if (resumed?.lesson && targetUrl({ community: resumed.community, course: resumed.course }) === target)
    return 'matched'
  if (
    current.origin + current.pathname.replace(/\/$/, '') + current.search !== target ||
    current.hash ||
    current.username ||
    current.password
  )
    return 'redirected'
  return 'matched'
}

export async function checkCourse(
  page: Page,
  target: string,
  timeout = 15000,
  report?: (line: string) => void,
  discovery = false
): Promise<
  | 'unverified'
  | 'http-error'
  | 'redirected'
  | 'network'
  | 'login-required'
  | 'access-denied'
  | 'course-visible'
  | 'classroom-visible'
> {
  const result = await navigate(page, target)
  if (result !== 'loaded') return result
  const classroom = /^\/[\w-]+\/classroom$/.test(new URL(target).pathname)
  async function describeLayout() {
    if (!report) return
    const sample = await page.evaluate(detectPage, { target, classroom, sample: true }).catch(() => false)
    if (!sample || typeof sample !== 'object') return report('Layout unavailable')
    report(sample.heading ? 'Course heading visible' : 'Course heading absent')
    report(sample.sidebar ? 'Sidebar detected' : 'Sidebar absent')
    if (Number.isSafeInteger(sample.count)) report('Lesson rows ' + sample.count)
  }
  const initial = destination(page, target)
  if (initial !== 'matched') return initial
  report?.('Target matched on initial load')
  try {
    const state = await page.waitForFunction(detectPage, { target, classroom, discovery }, { timeout, polling: 150 })
    if ((await state.jsonValue()) === 'login-required') return 'login-required'
  } catch (error) {
    const final = destination(page, target)
    if (final !== 'matched') return final
    if (error instanceof Error && error.name === 'TimeoutError') {
      await describeLayout()
      return 'unverified'
    }
    throw error
  }
  await describeLayout()
  const final = destination(page, target)
  if (final !== 'matched') return final
  return classroom ? 'classroom-visible' : 'course-visible'
}

// Recheck visible evidence after discovery. Estimated cards alone cannot
// authorize profile reuse.
export async function readiness(page: Page, target: string) {
  const classroom = /^\/[\w-]+\/classroom$/.test(new URL(target).pathname)
  if (classroom) {
    const result = await page.evaluate(inspectClassroom, false)
    const final = destination(page, target)
    if (final !== 'matched') return final
    if (result && 'status' in result) return result.status
    return result?.page.links?.length ? 'verified' : 'partial'
  }
  const state = await page.evaluate(detectPage, { target, classroom, verify: true })
  const final = destination(page, target)
  if (final !== 'matched') return final
  if (state === 'login-required') return state
  return state === 'visible' ? 'verified' : 'partial'
}

// Serialized into the page. Return only status, booleans and counts.
function detectPage({
  target,
  classroom,
  sample,
  verify,
  discovery
}: {
  target: string
  classroom: boolean
  sample?: boolean
  verify?: boolean
  discovery?: boolean
}) {
  const requested = new URL(target)
  const visible = (node: Element) =>
    !node.closest('[aria-hidden="true"]') &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    node.getClientRects().length > 0
  if (Array.from(document.querySelectorAll('input[type=password]')).some(visible)) return 'login-required'
  // These are inspection candidates only. The task still needs to find
  // the requested outline row before returning a lesson.
  if (discovery) {
    // The inspector can also estimate plain image and background tiles
    // once the classroom navigation is present.
    if (classroom && document.body.textContent.includes('Classroom')) return 'candidate'
    const candidates = classroom
      ? '[data-course-id], [class*="CourseCard" i], [data-testid*="course-card" i], [role=button][aria-roledescription=sortable]'
      : '[data-section-id], [data-lesson-id], [data-rbd-draggable-id], [aria-roledescription="sortable"]'
    if (Array.from(document.querySelectorAll(candidates)).some(visible)) return 'candidate'
  }
  const heading =
    !classroom &&
    Array.from(document.querySelectorAll('[class*="CourseMenuTopTitleText" i]')).some(
      node => visible(node) && node.textContent?.trim()
    )
  // A heading can start discovery, but cannot confirm a specific lesson.
  if (heading && !sample && !(verify && requested.searchParams.has('md'))) return 'visible'
  const section =
    '[data-section-id], [data-rbd-draggable-id^="set-"], div:has(> [role=button][aria-roledescription=sortable]:first-child > div > [title])'
  const rows = '[aria-roledescription="sortable"], [data-rbd-draggable-id], [data-lesson-id], ' + section
  const menu =
    rows +
    ', aside, [class*="CourseMenuWrapper"], :is(nav, [role="navigation"]):is([aria-label="Course lessons" i], [aria-label="Course outline" i])'
  // A flat outline can also contain unmarked links between visible lesson
  // rows. Require both boundaries so next/previous navigation stays out.
  const marked =
    '[data-lesson-id], [data-rbd-draggable-id^="module-"], [data-rbd-draggable-id^="setModule-"], [aria-roledescription="sortable"]:has(> a)'
  function hasRow(link: Element, direction: 'previousElementSibling' | 'nextElementSibling') {
    for (let node = link[direction]; node; node = node[direction]) {
      if (node.matches(marked) && visible(node)) return true
    }
    return false
  }
  // Only accept a link if the whole visible row identifies one lesson.
  function consistent(link: HTMLAnchorElement, id: string) {
    for (let group = link.closest(section); group; group = group.parentElement?.closest(section) ?? null) {
      if (
        group.matches('[aria-expanded=false]') ||
        Array.from(group.querySelectorAll('[aria-expanded=false]')).some(
          control => visible(control) && control.closest(section) === group && !control.closest(marked)
        )
      )
        return false
    }
    const row = link.closest<HTMLElement>(marked)
    if (!row) return true
    if (row.dataset.lessonId && row.dataset.lessonId !== id) return false
    for (const other of row.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      if (other === link || !visible(other)) continue
      const values = new URLSearchParams(other.search).getAll('md')
      if (!values.length) continue
      if (
        other.origin !== requested.origin ||
        other.username ||
        other.password ||
        other.pathname.replace(/\/$/, '') !== requested.pathname ||
        values.length !== 1 ||
        values[0] !== id
      )
        return false
    }
    return true
  }
  const lessons = new Set<string>()
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (link.origin !== requested.origin || link.username || link.password || !visible(link)) continue
    const path = link.pathname.replace(/\/$/, '')
    if (classroom && !sample) {
      const prefix = requested.pathname + '/'
      if (path.startsWith(prefix) && /^[\w-]{1,128}$/.test(path.slice(prefix.length))) return 'visible'
    } else if (path === requested.pathname && link.textContent.trim()) {
      if (!link.closest(menu) && !(hasRow(link, 'previousElementSibling') && hasRow(link, 'nextElementSibling')))
        continue
      const ids = new URLSearchParams(link.search).getAll('md')
      const lesson = requested.searchParams.get('md')
      if (ids.length !== 1 || !/^[\w-]{1,128}$/.test(ids[0])) continue
      if (!consistent(link, ids[0])) continue
      if (sample) lessons.add(ids[0])
      else if (discovery || !lesson || lesson === ids[0]) return 'visible'
    }
  }
  if (sample) {
    const sidebar = Array.from(document.querySelectorAll(menu)).some(visible)
    return { heading, sidebar, count: lessons.size }
  }
  return false
}
