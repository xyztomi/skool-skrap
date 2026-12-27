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
): Promise<'network' | 'login-required' | 'access-denied' | 'unverified' | 'loaded'> {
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
  if (status < 200 || status >= 300) return 'unverified'
  if (new URL(page.url()).origin !== new URL(target).origin) return 'unverified'
  return 'loaded'
}

export async function openLogin(page: Page) {
  return navigate(page, 'https://www.skool.com/login')
}

export async function checkCourse(
  page: Page,
  target: string,
  timeout = 15000
): Promise<'unverified' | 'network' | 'login-required' | 'access-denied' | 'course-visible' | 'classroom-visible'> {
  const result = await navigate(page, target)
  if (result !== 'loaded') return result
  const location = new URL(page.url())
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
  if (!(await title.first().isVisible())) return 'unverified'
  const current = new URL(page.url())
  if (
    current.origin + current.pathname.replace(/\/$/, '') + current.search !== target ||
    current.hash ||
    current.username ||
    current.password
  )
    return 'unverified'
  return classroom ? 'classroom-visible' : 'course-visible'
}
