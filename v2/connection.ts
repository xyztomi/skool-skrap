import { discover } from './discovery'
import type { DiscoveredPage } from './library'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { chromium, type Page } from 'patchright'
import { checkCourse, openLogin, ProfileError, profilePath, readiness, trackDocument, withProfile } from './session'
import { parseTarget, targetUrl, type Target } from './target'

export function connection(profile: string, launch = withProfile, report?: (line: string) => void) {
  const root = join(homedir(), '.skool-skrap')
  const directory = profilePath(join(root, 'chromium'), profile)
  const grant = join(root, 'chromium-' + profile)
  function authorization() {
    try {
      return readFileSync(grant, 'utf8') || null
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : null
    }
  }
  function disconnect() {
    try {
      unlinkSync(grant)
      return true
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT'
    }
  }

  type Sample = (page: Page, found: DiscoveredPage) => Promise<void>
  async function check(
    target: Target,
    signal: AbortSignal,
    authorizationStep?: 'saved' | (() => Promise<boolean>),
    sample?: Sample
  ): Promise<
    | 'grant-error'
    | 'redirected'
    | 'http-error'
    | 'network'
    | 'permissions'
    | 'lesson-missing'
    | 'unverified'
    | 'login-required'
    | 'access-denied'
    | 'cancelled'
    | DiscoveredPage
    | 'unavailable'
    | 'missing'
  > {
    const url = targetUrl(target)
    if (!parseTarget(url)) return 'unverified'
    const original = authorization()
    if (original === null) return 'grant-error'
    const cancelled = () => signal.aborted || authorization() !== original
    if (!original && !authorizationStep) return 'login-required'
    try {
      if (typeof authorizationStep === 'function') {
        const completed = await launch(
          directory,
          true,
          async page => {
            report?.('Browser launched for sign-in')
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
      const result = await launch(
        directory,
        false,
        async page => {
          report?.('Browser launched for headless check')
          const { invalidated, denied } = trackDocument(page, url, report)
          const status = await Promise.race([checkCourse(page, url, undefined, report, true), denied])
          if (cancelled()) return 'cancelled' as const
          if (status !== 'course-visible' && status !== 'classroom-visible') return status
          const found = await discover(page, target, { invalidated })
          if (typeof found !== 'object') return found
          if (sample && !cancelled() && !invalidated()) await sample(page, found)
          const evidence = await readiness(page, url).catch(() => 'unverified' as const)
          const failure = invalidated()
          if (failure) return failure
          if (evidence !== 'verified' && evidence !== 'partial') return evidence
          return { found, evidence }
        },
        { signal }
      )
      if (cancelled()) return 'cancelled'
      if (!sample && result === 'login-required' && original && !disconnect()) return 'grant-error'
      if (typeof result !== 'object') return result
      if (!original && result.evidence === 'verified') {
        try {
          writeFileSync(grant, crypto.randomUUID(), { mode: 0o600, flag: 'wx' })
        } catch {
          return 'grant-error'
        }
      }
      return result.found
    } catch (error) {
      if (cancelled()) return 'cancelled'
      if (error instanceof ProfileError) {
        if (original && error.code === 'ENOENT') {
          return sample || disconnect() ? 'login-required' : 'grant-error'
        }
        return 'permissions'
      }
      return existsSync(chromium.executablePath()) ? 'unavailable' : 'missing'
    }
  }

  return {
    saved: () => existsSync(join(directory, 'Local State')),
    state() {
      const id = authorization()
      if (id === null) {
        report?.('Profile state · grant-error')
        return 'grant-error'
      }
      return id ? 'connected' : 'disconnected'
    },
    disconnect,
    inspect(target: Target, signal: AbortSignal, sample: Sample) {
      return check(target, signal, undefined, sample)
    },
    async check(target: Target, signal: AbortSignal, step?: Parameters<typeof check>[2]) {
      const result = await check(target, signal, step)
      const checkMode = !step ? 'Automatic' : step === 'saved' ? 'Saved' : 'Interactive'
      report?.(checkMode + ' profile check · ' + (typeof result === 'object' ? 'ready' : result))
      return result
    }
  }
}

export type Connection = ReturnType<typeof connection>
