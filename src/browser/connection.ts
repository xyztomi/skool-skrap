import { observeLesson, preventPlayback, type MediaLookup } from './lessonMedia'
import { saveVideo, type TransferProgress } from '../media/media'
import { discover } from './discovery'
import type { DiscoveredPage } from '../domain/classroom'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { chromium, type Page } from 'patchright'
import {
  type BrowserStage,
  checkCourse,
  openLogin,
  ProfileError,
  profilePath,
  readiness,
  trackDocument,
  withProfile
} from './session'
import { parseTarget, targetUrl, type Target } from '../domain/target'

const CANCEL_GRACE_MS = 750
type CheckStage =
  BrowserStage | 'Lesson verification started' | 'Course verification started' | 'Classroom verification started'

export function connection(
  profile: string,
  launch = withProfile,
  report?: (line: string) => void,
  warn?: (message: string) => void,
  current = () => true,
  readOnlyRoot?: string
) {
  const root = readOnlyRoot ?? join(homedir(), '.skool-skrap')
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
    if (readOnlyRoot !== undefined) return false
    try {
      unlinkSync(grant)
      return true
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT'
    }
  }

  // Only bound the wait for Chromium. Transfer processes still finish cleanup
  // before their staging directories are removed.
  async function terminalCheck(
    target: Target,
    signal: AbortSignal,
    step?: Parameters<typeof check>[2],
    media?: MediaLookup
  ) {
    if (signal.aborted) return 'cancelled' as const
    const start = performance.now()
    let active = true
    function stage(event: CheckStage) {
      if (active) report?.(`${event} · ${Math.round(performance.now() - start)}ms`)
    }
    let grace: NodeJS.Timeout | undefined
    let cancel: (() => void) | undefined
    const cancelled = new Promise<'cancelled'>(resolve => {
      cancel = () => {
        const requested = performance.now()
        grace = setTimeout(() => {
          report?.(`Chromium cleanup pending · ${Math.round(performance.now() - requested)}ms`)
          resolve('cancelled')
        }, CANCEL_GRACE_MS)
      }
      signal.addEventListener('abort', cancel, { once: true })
    })
    try {
      return await Promise.race([check(target, signal, step, undefined, media, stage), cancelled])
    } finally {
      active = false
      clearTimeout(grace)
      if (cancel) signal.removeEventListener('abort', cancel)
    }
  }

  type Sample = (page: Page, found: DiscoveredPage) => Promise<void>
  async function check(
    target: Target,
    signal: AbortSignal,
    authorizationStep?: 'saved' | (() => Promise<boolean>),
    sample?: Sample,
    media?: MediaLookup,
    stage?: (event: CheckStage) => void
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
    const cancelled = () => signal.aborted || !current() || authorization() !== original
    if (cancelled()) return 'cancelled'
    if (readOnlyRoot !== undefined && authorizationStep) return 'cancelled'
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
            return !cancelled() && (await authorizationStep())
          },
          { signal, stage }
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
          stage?.(
            target.lesson
              ? 'Lesson verification started'
              : target.course
                ? 'Course verification started'
                : 'Classroom verification started'
          )
          const { invalidated, denied } = trackDocument(page, url, report)
          await page.addInitScript(preventPlayback, false)
          const observer = media && observeLesson(page, media.lesson)
          try {
            const status = await Promise.race([checkCourse(page, url, undefined, report, true), denied])
            if (cancelled()) return 'cancelled' as const
            if (status !== 'course-visible' && status !== 'classroom-visible') return status
            // Patchright may skip init scripts on documents without a script tag.
            await page.evaluate(preventPlayback, true)
            const found = await discover(page, target, { invalidated })
            if (typeof found !== 'object') return found
            if (sample && !cancelled() && !invalidated()) await sample(page, found)
            if (observer && media) media.result = await observer.resolve(() => cancelled() || Boolean(invalidated()))
            const evidence = await readiness(page, url).catch(() => 'unverified' as const)
            const failure = invalidated()
            if (failure) return failure
            if (evidence !== 'verified' && evidence !== 'partial') return evidence
            if (media && evidence !== 'verified') return 'unverified' as const
            return { found, evidence }
          } finally {
            observer?.stop()
          }
        },
        { signal, stage }
      )
      if (cancelled()) return 'cancelled'
      if (readOnlyRoot === undefined && !sample && result === 'login-required' && original && !disconnect())
        return 'grant-error'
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
          return readOnlyRoot !== undefined || sample || disconnect() ? 'login-required' : 'grant-error'
        }
        return 'permissions'
      }
      return existsSync(chromium.executablePath()) ? 'unavailable' : 'missing'
    }
  }

  return {
    current,
    authorized() {
      const original = authorization()
      return () => Boolean(original) && current() && authorization() === original
    },
    trackCancellation(signal: AbortSignal) {
      if (!report) return () => {}
      const start = performance.now()
      let requested: number | undefined
      function cancel() {
        requested = performance.now()
        report?.(`Cancellation requested · ${Math.round(requested - start)}ms`)
      }
      signal.addEventListener('abort', cancel, { once: true })
      return () => {
        signal.removeEventListener('abort', cancel)
        if (requested !== undefined)
          report?.(`Terminal control restored · ${Math.round(performance.now() - requested)}ms`)
      }
    },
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
    async downloadConfirmed(
      target: Required<Target>,
      destination: string,
      signal: AbortSignal,
      maxHeight?: number,
      progress?: TransferProgress
    ) {
      const lesson = { ...target }
      if (!lesson.lesson || !lesson.course || !parseTarget(targetUrl(lesson))) return 'unverified'
      const grant = authorization()
      if (!grant) return grant === null ? 'grant-error' : 'login-required'
      const controller = new AbortController()
      const active = AbortSignal.any([signal, controller.signal])
      const revoked = () => !current() || authorization() !== grant
      const monitor = setInterval(() => {
        if (revoked()) controller.abort()
      }, 100)
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          if (active.aborted || revoked()) return 'cancelled'
          report?.(attempt ? 'Media discovery · refreshing expired source' : 'Media discovery')
          const media: MediaLookup = { lesson: lesson.lesson }
          const result = await terminalCheck(lesson, active, undefined, media)
          if (typeof result === 'string') return result
          if (active.aborted || revoked()) return 'cancelled'
          const outcome =
            typeof media.result === 'object'
              ? await saveVideo(destination, media.result.source, active, {
                  maxHeight,
                  progress: progress && {
                    update(value) {
                      if (!active.aborted && !revoked()) progress.update(value)
                    },
                    end: progress.end
                  },
                  warn,
                  publicSkoolReferrer: media.result.publicSkoolReferrer,
                  report
                })
              : media.result
          if (outcome !== 'expired') return outcome ?? 'lookup-timeout'
        }
        return 'expired'
      } finally {
        clearInterval(monitor)
      }
    },
    inspect(target: Target, signal: AbortSignal, sample: Sample) {
      return check(target, signal, undefined, sample)
    },
    async check(target: Target, signal: AbortSignal, step?: Parameters<typeof check>[2]) {
      const result = await terminalCheck(target, signal, step)
      const checkMode = !step ? 'Automatic' : step === 'saved' ? 'Saved' : 'Interactive'
      report?.(checkMode + ' profile check · ' + (typeof result === 'object' ? 'ready' : result))
      return result
    }
  }
}

export type Connection = ReturnType<typeof connection>
