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
  if (visible) await mkdir(directory, { recursive: true, mode: 0o700 })
  const info = await lstat(directory)
  if (!info.isDirectory() || (process.platform !== 'win32' && info.mode & 0o077)) {
    throw new Error('Profile must be a private directory.')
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

export async function checkCourse(
  page: Page,
  target: string,
  timeout = 15000
): Promise<'unverified' | 'login-required' | 'access-denied' | 'course-visible' | 'classroom-visible'> {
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
  } catch (error) {
    if (status < 400) throw error
  } finally {
    page.off('response', recordStatus)
  }
  if (status === 401) return 'login-required'
  if (status === 403) return 'access-denied'
  if (status < 200 || status >= 300) return 'unverified'

  const location = new URL(page.url())
  if (location.origin !== new URL(target).origin) return 'unverified'
  if (/^\/(login|signup)(\/|$)/.test(location.pathname)) return 'login-required'

  const classroom = target.endsWith('/classroom')
  const path = new URL(target).pathname
  const title = classroom
    ? page.locator(`a[href^="${path}/"]:visible, a[href^="${target}/"]:visible`)
    : page.locator('[class*="CourseMenuTopTitleText"]:visible').filter({ hasText: /\S/ })
  const password = page.locator('input[type="password"]:visible')
  try {
    await title.or(password).first().waitFor({ timeout })
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') return 'unverified'
    throw error
  }
  if (await password.first().isVisible()) return 'login-required'
  const current = new URL(page.url())
  if (
    current.origin + current.pathname.replace(/\/$/, '') + current.search !== target ||
    current.hash ||
    current.username ||
    current.password ||
    !(await title.first().isVisible())
  )
    return 'unverified'
  return classroom ? 'classroom-visible' : 'course-visible'
}
