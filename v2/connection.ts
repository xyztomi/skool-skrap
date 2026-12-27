import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { chromium } from 'patchright'
import { checkCourse, openLogin, ProfileError, profilePath, withProfile } from './session'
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
    authorizationStep?: 'saved' | (() => Promise<boolean>)
  ): Promise<
    | 'redirected'
    | 'http-error'
    | 'network'
    | 'permissions'
    | 'unverified'
    | 'login-required'
    | 'access-denied'
    | 'cancelled'
    | 'ready'
    | 'unavailable'
    | 'missing'
  > {
    let url = 'https://www.skool.com/' + target.community + '/classroom'
    if (target.course) url += '/' + target.course
    if (target.lesson) url += '?md=' + target.lesson
    if (!parseTarget(url)) return 'unverified'
    const original = authorization()
    const cancelled = () => signal.aborted || authorization() !== original
    if (!original && !authorizationStep) return 'login-required'
    try {
      if (typeof authorizationStep === 'function') {
        const completed = await launch(
          directory,
          true,
          async page => {
            const status = await openLogin(page)
            if (status !== 'loaded') return status
            return !signal.aborted && (await authorizationStep())
          },
          { signal }
        )
        if (cancelled() || !completed) return 'cancelled'
        if (completed !== true) return completed
      }
      if (cancelled()) return 'cancelled'
      const result = await launch(directory, false, page => checkCourse(page, url), { signal })
      if (cancelled()) return 'cancelled'
      if (result === 'login-required') disconnect()
      if (result === 'course-visible' || result === 'classroom-visible') {
        if (!original) writeFileSync(grant, crypto.randomUUID(), { mode: 0o600, flag: 'wx' })
        return 'ready'
      }
      return result
    } catch (error) {
      if (cancelled()) return 'cancelled'
      if (error instanceof ProfileError) {
        if (original && error.code === 'ENOENT') {
          disconnect()
          return 'login-required'
        }
        return 'permissions'
      }
      return existsSync(chromium.executablePath()) ? 'unavailable' : 'missing'
    }
  }

  return {
    saved: () => existsSync(join(directory, 'Local State')),
    connected: () => !!authorization(),
    disconnect,
    check
  }
}

export type Connection = ReturnType<typeof connection>
