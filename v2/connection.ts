import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { chromium } from 'patchright'
import { checkCourse, profilePath, withProfile } from './session'
import { parseTarget, type Target } from './target'

export function connection(profile: string, launch = withProfile) {
  const root = join(homedir(), '.skool-skrap')
  const directory = profilePath(join(root, 'chromium'), profile)
  const grant = join(root, 'chromium-' + profile)
  function authorization() {
    return existsSync(grant) ? readFileSync(grant, 'utf8') : undefined
  }
  function disconnect() {
    if (authorization()) unlinkSync(grant)
  }

  async function check(
    target: Target,
    signal: AbortSignal,
    signIn?: () => Promise<boolean>
  ): Promise<'unverified' | 'login-required' | 'access-denied' | 'cancelled' | 'ready' | 'unavailable' | 'missing'> {
    let url = 'https://www.skool.com/' + target.community + '/classroom'
    if (target.course) url += '/' + target.course
    if (target.lesson) url += '?md=' + target.lesson
    if (!parseTarget(url)) return 'unverified'
    const original = authorization()
    if (!original && !signIn) return 'login-required'
    try {
      if (signIn) {
        const completed = await launch(
          directory,
          true,
          async page => {
            await page.goto(url, { waitUntil: 'domcontentloaded' })
            return !signal.aborted && (await signIn())
          },
          { signal }
        )
        if (!completed) return 'cancelled'
      }
      if (signal.aborted || authorization() !== original) return 'cancelled'
      const result = await launch(directory, false, page => checkCourse(page, url), { signal })
      if (signal.aborted || authorization() !== original) return 'cancelled'
      if (result === 'login-required') disconnect()
      if (result === 'course-visible' || result === 'classroom-visible') {
        if (!original) writeFileSync(grant, crypto.randomUUID(), { mode: 0o600, flag: 'wx' })
        return 'ready'
      }
      return result
    } catch {
      if (signal.aborted) return 'cancelled'
      return existsSync(chromium.executablePath()) ? 'unavailable' : 'missing'
    }
  }

  return { connected: () => !!authorization(), disconnect, check }
}

export type Connection = ReturnType<typeof connection>
