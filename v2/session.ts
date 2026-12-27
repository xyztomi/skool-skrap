import { validProfile } from './profile'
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

export async function withProfile<T>(
  directory: string,
  visible: boolean,
  run: (page: Page) => Promise<T>,
  {
    signal,
    executablePath,
    headless = !visible
  }: { signal?: AbortSignal; executablePath?: string; headless?: boolean } = {}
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
  const context = await chromium.launchPersistentContext(directory, {
    channel: 'chromium',
    executablePath,
    headless,
    chromiumSandbox: true
  })
  const stop = () => {
    void context.close().catch(() => {})
  }
  signal?.addEventListener('abort', stop)
  try {
    signal?.throwIfAborted()
    return await run(context.pages()[0] ?? (await context.newPage()))
  } finally {
    signal?.removeEventListener('abort', stop)
    await context.close()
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
  if (status < 200 || status >= 300) return 'http-error'
  if (new URL(page.url()).origin !== new URL(target).origin) return 'redirected'
  return 'loaded'
}

export async function openLogin(page: Page) {
  return navigate(page, 'https://www.skool.com/login')
}

export async function checkCourse(
  page: Page,
  target: string,
  timeout = 15000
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
  function destination() {
    const current = new URL(page.url())
    if (current.origin === new URL(target).origin && /^\/(login|signup)(\/|$)/.test(current.pathname))
      return 'login-required'
    if (
      current.origin + current.pathname.replace(/\/$/, '') + current.search !== target ||
      current.hash ||
      current.username ||
      current.password
    )
      return 'redirected'
    return 'matched'
  }
  const initial = destination()
  if (initial !== 'matched') return initial
  try {
    const state = await page.waitForFunction(detectPage, { target, classroom }, { timeout, polling: 150 })
    if ((await state.jsonValue()) === 'login-required') return 'login-required'
  } catch (error) {
    const final = destination()
    if (final !== 'matched') return final
    if (error instanceof Error && error.name === 'TimeoutError') return 'unverified'
    throw error
  }
  const final = destination()
  if (final !== 'matched') return final
  return classroom ? 'classroom-visible' : 'course-visible'
}

// Serialized into the page. Only a status crosses the browser boundary.
function detectPage({ target, classroom }: { target: string; classroom: boolean }) {
  const requested = new URL(target)
  const visible = (node: Element) =>
    !node.closest('[aria-hidden="true"]') &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    node.getClientRects().length > 0
  if (Array.from(document.querySelectorAll('input[type=password]')).some(visible)) return 'login-required'
  if (
    !classroom &&
    Array.from(document.querySelectorAll('[class*="CourseMenuTopTitleText" i]')).some(
      node => visible(node) && node.textContent?.trim()
    )
  )
    return 'visible'

  const rows =
    '[aria-roledescription="sortable"], [data-rbd-draggable-id], [data-lesson-id], aside, [class*="CourseMenuWrapper"]'
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (link.origin !== requested.origin || link.username || link.password || !visible(link)) continue
    const path = link.pathname.replace(/\/$/, '')
    if (classroom) {
      const prefix = requested.pathname + '/'
      if (path.startsWith(prefix) && /^[\w-]{1,128}$/.test(path.slice(prefix.length))) return 'visible'
    } else if (path === requested.pathname && link.closest(rows) && link.textContent.trim()) {
      const ids = new URLSearchParams(link.search).getAll('md')
      const lesson = requested.searchParams.get('md')
      if (ids.length === 1 && /^[\w-]{1,128}$/.test(ids[0]) && (!lesson || lesson === ids[0])) return 'visible'
    }
  }
  return false
}
