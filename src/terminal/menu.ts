import { validProfile } from '../domain/profile'
import { heading, highlight, success, warning, muted, failure, row } from './terminal'
import { browse, recoveryOptions, preview } from './selection'
import type { Library } from '../library/library'
import { targetUrl, type Target } from '../domain/target'
import { promptTarget } from './promptTarget'
import { editSettings, settingsSummary } from './settings'

import { reconcile } from '../media/recovery'
import type { DownloadRun } from '../domain/download'
import { DOWNLOAD_BUSY, downloadSelection, needsDownload, showTotals, type RecoveryAction } from './download'
import type { Connection } from '../browser/connection'

const CHECK_TIMEOUT_MS = 60_000

async function verify(connection: Connection, target: Target, mode: 'automatic' | 'saved' | 'login') {
  const { select } = await import('@clack/prompts')
  const controller = new AbortController()
  const finish = connection.trackCancellation(controller.signal)
  const { stdin } = process
  const raw = stdin.isRaw
  let deadline: NodeJS.Timeout | undefined
  let timedOut = false
  function cancel() {
    if (controller.signal.aborted) return
    clearTimeout(deadline)
    controller.abort()
  }
  function listen() {
    deadline = setTimeout(() => {
      timedOut = true
      cancel()
    }, CHECK_TIMEOUT_MS)
    process.once('SIGINT', cancel)
    console.log(row(heading('Checking Chromium'), muted('Any key to cancel')))
    stdin.setRawMode(true)
    stdin.once('data', cancel)
    stdin.resume()
  }
  function stop() {
    clearTimeout(deadline)
    process.off('SIGINT', cancel)
    stdin.off('data', cancel)
    stdin.pause()
    stdin.setRawMode(raw)
  }
  async function signIn() {
    stop()
    const result = await select({
      signal: controller.signal,
      message: 'Finish signing in to Skool in Chromium. Leave the window open.',
      options: [
        { value: 'continue', label: 'Continue' },
        { value: 'back', label: 'Back' }
      ]
    })
    if (result !== 'continue') {
      cancel()
      return false
    }
    listen()
    return true
  }
  const monitor = setInterval(() => {
    if (!connection.current()) cancel()
  }, 100)
  listen()
  try {
    const result = await connection.check(
      target,
      controller.signal,
      mode === 'login' ? signIn : mode === 'saved' ? 'saved' : undefined
    )
    return timedOut ? ('check-timeout' as const) : result
  } finally {
    clearInterval(monitor)
    stop()
    finish()
  }
}

const recovery = {
  'check-timeout': 'Chromium check timed out. Retry or go back.',
  'grant-error': 'Restore access to the Chromium authorization file in ~/.skool-skrap/ and retry.',
  network: 'Check your network connection and retry.',
  permissions: 'Restore owner-only write access to ~/.skool-skrap/chromium/ and your profile, then retry.',
  missing: 'Run npx patchright install chromium, then retry.',
  unavailable: 'Close other windows for this Chromium profile and retry.',
  'access-denied': 'Check your course access in Skool.',
  'lesson-missing': 'Lesson ID missing from the visible outline. Retry or check the link.',
  unverified: 'Unknown layout. Retry with --diagnostic.',
  redirected: 'Skool opened a different page. Check the target link.',
  'http-error': 'Skool returned an error. Try again later.',
  saved: 'Chromium has a saved profile. Check it to reconnect.',
  cancelled: 'Check cancelled.',
  'login-required': 'Chromium needs sign-in.'
}

const downloadRecovery = {
  ...recovery,
  'player-auth-required': 'The browser player received HTTP 401. Check whether this video plays in Skool.',
  'player-denied': 'The browser player received HTTP 403. Check video access with the course owner.',
  cancelled: 'Download cancelled.',
  'no-video': 'This lesson has no video.',
  'lookup-transient': 'Media lookup failed. The video provider is temporarily unavailable.',
  'lookup-failed': 'Media lookup failed. The video provider returned an error. Try again later.',
  'lookup-timeout': 'No matching media request was confirmed. Refresh the lesson.',
  ambiguous: 'Multiple players or sources matched. Check the lesson.',
  unsupported: 'The player uses an unsupported format. Ask the owner for an MP4 copy.',
  restricted: 'This video is restricted. Ask the owner for a downloadable copy.',
  'download-denied': 'The provider denied the download (HTTP 403). Ask the owner for a downloadable copy.',
  'download-auth-required': 'The download requires separate authorization (HTTP 401). Check with the owner.',
  'missing-tool': 'Check yt-dlp and FFmpeg on PATH.',
  'destination-error': 'Check available space and write access or choose another destination.',
  'no-format': 'No format fits this limit. Choose another quality or go back.',
  'transfer-failed': 'Transfer failed. Check the connection and try again.',
  'processing-failed': 'FFmpeg could not process or decode this video. Check FFmpeg and free disk space.',
  expired: 'The source expired again. Refresh the lesson.'
}

function reporter(diagnostic: boolean) {
  return (outcome: Awaited<ReturnType<Connection['downloadConfirmed']>>) => {
    if (diagnostic) console.log('Diagnostic · Download outcome · ' + outcome)
    if (outcome !== 'saved')
      console.log((outcome === 'no-video' || outcome === 'cancelled' ? warning : failure)(downloadRecovery[outcome]))
  }
}

async function authorize(connection: Connection, profile: string, target: Target, expired = false): Promise<boolean> {
  const { select } = await import('@clack/prompts')
  if (!connection.current()) return false
  const step = await select({
    message: row(profile, expired ? recovery['login-required'] : 'Chromium needs authorization.'),
    options: [
      ...(!expired && connection.saved() ? [{ value: 'saved', label: 'Check saved profile' }] : []),
      { value: 'login', label: 'Sign in with Chromium' },
      { value: 'back', label: 'Back' }
    ]
  })
  if (!connection.current() || (step !== 'login' && step !== 'saved')) return false
  const result = await verify(connection, target, step)
  if (result === 'login-required' && step === 'saved') return authorize(connection, profile, target, true)
  if (typeof result === 'object' && connection.current() && connection.state() === 'connected') return true
  console.log(warning(recovery[typeof result === 'string' ? result : 'unverified']))
  return false
}

function recoveryCounts({ items }: DownloadRun) {
  const counts = { pending: 0, active: 0, completed: 0, failed: 0, unresolved: 0, 'no-video': 0 }
  for (const item of items) counts[item.status]++
  return counts
}

export function recoverySnapshot(library: Library, profile: string, { course, run }: DownloadRun) {
  const release = library.lockDownloads(profile)
  if (!release) return 'busy'
  try {
    const selection = library.downloads(profile, course).find(entry => entry.run === run)
    if (!selection) return
    // With the lock held, active rows belong to an interrupted transfer.
    for (const item of selection.items) if (item.status === 'active') item.status = 'pending'
    return { selection, counts: recoveryCounts(selection) }
  } finally {
    release()
  }
}

async function resumeDownloads(connection: Connection, library: Library, profile: string, diagnostic: boolean) {
  const { select } = await import('@clack/prompts')
  const release = library.lockDownloads(profile)
  if (!release) {
    console.log(warning(DOWNLOAD_BUSY))
    return
  }
  let history: DownloadRun[]
  const controller = new AbortController()
  const finish = connection.trackCancellation(controller.signal)
  const cancel = () => controller.abort()
  process.on('SIGINT', cancel)
  try {
    history = library.downloads(profile)
    if (history.length) console.log(muted('Checking saved videos · Ctrl+C to cancel'))
    await reconcile(library, history, controller.signal, connection.current)
    if (!connection.current()) return
  } catch (error) {
    if (!controller.signal.aborted) throw error
    return
  } finally {
    process.off('SIGINT', cancel)
    release()
    finish()
  }
  const options: { value: DownloadRun; label: string }[] = []
  const seen = new Set<string>()
  for (const selection of history) {
    const { course, items, settings } = selection
    const key = JSON.stringify([course.community, course.course, settings, items.map(item => item.lesson.id)])
    if (seen.has(key)) continue
    seen.add(key)
    const counts = recoveryCounts(selection)
    if (!counts.pending && !counts.failed && !counts.unresolved) continue
    const scope = items.length === 1 ? items[0].lesson.title : items.length + ' lessons'
    options.push({
      value: selection,
      label: row(
        course.community,
        course.title,
        scope,
        `Completed ${counts.completed}`,
        `Failed ${counts.failed}`,
        `Unresolved ${counts.unresolved}`,
        `No video ${counts['no-video']}`,
        `Remaining ${counts.pending}`
      )
    })
  }
  const choice = await select<DownloadRun | string>({
    message: options.length ? row(heading('Unfinished downloads'), profile) : 'No downloads to resume.',
    options: [...options, { label: 'Back', value: 'back' }]
  })
  if (!connection.current() || typeof choice !== 'object') return
  const snapshot = recoverySnapshot(library, profile, choice)
  if (snapshot === 'busy') {
    console.log(warning(DOWNLOAD_BUSY))
    return
  }
  if (!snapshot) return
  const { selection, counts } = snapshot
  console.log(row(heading(selection.course.title), profile, selection.items.length + ' selected'))
  for (const { lesson, status } of selection.items) console.log(`  ${lesson.number}. ${lesson.title} · ${status}`)
  console.log(settingsSummary(selection.settings))
  showTotals(counts)
  const actions: { value: RecoveryAction | 'back'; label: string }[] = []
  if (counts.pending) actions.push({ value: 'pending', label: 'Resume' })
  if (counts.failed) actions.push({ value: 'failed', label: 'Retry Failed' })
  if (counts.unresolved) actions.push({ value: 'unresolved', label: 'Refresh' })
  if (!actions.length) return
  const action = await select({
    message: 'Resume selection',
    options: [...actions, { value: 'back' as const, label: 'Back' }]
  })
  if (!connection.current() || typeof action !== 'string' || action === 'back') return
  if (connection.state() !== 'connected') {
    const { community, course } = selection.course
    if (!(await authorize(connection, profile, { community, course }))) return
  }
  const report = reporter(diagnostic)
  let current = selection
  let filter: RecoveryAction | undefined = action
  while (true) {
    const result = await downloadSelection(connection, library, profile, current, report, filter, target =>
      authorize(connection, profile, target, true)
    )
    if (result === 'done') return
    const lessons = current.items
      .slice(result.reviewFrom)
      .filter(item => needsDownload(item.status, filter))
      .map(item => item.lesson)
    let settings = current.settings
    while (true) {
      if (!connection.current()) return
      console.log(row(heading(current.course.title), profile, lessons.length + ' selected'))
      for (const lesson of lessons) console.log(`  ${lesson.number}. ${lesson.title}`)
      console.log(settingsSummary(settings))
      const next = await select({
        message: 'Review remaining lessons',
        options: [
          { value: 'back', label: 'Back' },
          { value: 'download', label: 'Download selection' },
          { value: 'settings', label: 'Change for this download' }
        ]
      })
      if (!connection.current()) return
      if (next === 'download') break
      if (next !== 'settings') return
      settings = (await editSettings(settings, 'once', connection.current)) ?? settings
    }
    current = library.confirmDownload(profile, current.course, lessons, settings)
    filter = undefined
  }
}

async function downloadFromUrl(
  connection: Connection,
  library: Library,
  profile: string,
  diagnostic: boolean,
  pending?: Target,
  returnTo?: Target
) {
  const { select } = await import('@clack/prompts')
  const download: Parameters<typeof preview>[3] = (course, lessons, settings) =>
    downloadSelection(
      connection,
      library,
      profile,
      library.confirmDownload(profile, course, lessons, settings),
      reporter(diagnostic),
      undefined,
      target => authorize(connection, profile, target, true)
    )

  // A library visit can temporarily cover the URL the learner wants to retry.
  function discard(current: Target) {
    return returnTo && targetUrl(returnTo) !== targetUrl(current) ? returnTo : undefined
  }
  while (true) {
    if (pending) {
      const state = connection.state()
      let result =
        state === 'connected'
          ? await verify(connection, pending, 'automatic')
          : state === 'grant-error'
            ? state
            : connection.saved()
              ? ('saved' as const)
              : ('login-required' as const)
      while (true) {
        if (!connection.current()) {
          console.log(warning(recovery.cancelled))
          return returnTo ?? pending
        }
        if (typeof result === 'object') {
          const action = await preview(library, profile, result, download, connection.current)
          if (!connection.current()) return returnTo ?? pending
          if (action === 'discard') return discard(pending)
          if (action === 'replace') break
          if (typeof action === 'object') pending = action
          else if (action !== 'refresh') return returnTo ?? pending
          result = connection.state() === 'connected' ? await verify(connection, pending, 'automatic') : 'saved'
          continue
        }
        const scope = pending.lesson ? 'Lesson' : pending.course ? 'Course' : 'Classroom'
        const next = await select({
          message: heading(scope + ' link kept') + '\n' + warning(recovery[result]),
          options: [
            ...(connection.state() === 'disconnected' &&
            connection.saved() &&
            result !== 'login-required' &&
            result !== 'cancelled'
              ? [{ label: 'Check saved profile', value: 'saved' }]
              : []),
            ...(result === 'login-required' || result === 'saved'
              ? [{ label: 'Sign in with Chromium', value: 'login' }]
              : []),
            ...recoveryOptions(connection.state() === 'connected')
          ]
        })
        if (!connection.current()) return returnTo ?? pending
        if (next === 'discard') return discard(pending)
        if (next === 'replace') break
        if (next === 'refresh') {
          result = await verify(connection, pending, 'automatic')
          continue
        }
        if (next !== 'login' && next !== 'saved') return returnTo ?? pending
        result = await verify(connection, pending, next)
      }
    }
    const target = await promptTarget()
    if (!connection.current()) return returnTo ?? pending
    if (target) {
      pending = target
      returnTo = undefined
    } else if (!pending) return
  }
}

export async function runMenu(library: Library, connect: (name: string) => Connection, diagnostic = false) {
  const { select, text, isCancel, outro, updateSettings } = await import('@clack/prompts')
  updateSettings({ withGuide: false })
  const screens = ['Download from URL', 'My Library', 'Resume Downloads', 'Profiles', 'Settings', 'Exit']
  const links = new Map<string, Target | undefined>()
  while (true) {
    const profile = library.selected()
    if (!profile || !validProfile(profile)) throw new Error('Invalid profile')
    const connection = connect(profile)
    let pending = links.get(profile)
    const authorized = connection.authorized()
    const state = connection.state()
    const connected = state === 'connected'
    const status = state === 'grant-error' ? recovery[state] : 'Chromium ' + state
    const action = await select({
      message: row(heading('Skool Skrap'), highlight(profile), connected ? success(status) : warning(status)),
      options: screens.map(label => ({ label, value: label }))
    })
    if (isCancel(action) || action === 'Exit') break
    if (!connection.current()) continue
    console.log()
    if (action === 'Download from URL') {
      pending = await downloadFromUrl(connection, library, profile, diagnostic, pending)
    } else if (action === 'Resume Downloads') {
      await resumeDownloads(connection, library, profile, diagnostic)
    } else if (action === 'Settings') {
      const settings = await editSettings(library.settings(profile), 'defaults', connection.current)
      if (settings && connection.current()) library.saveSettings(profile, settings)
    } else if (action === 'My Library') {
      const target = await browse(library, profile)
      if (target && connection.current())
        pending = await downloadFromUrl(connection, library, profile, diagnostic, target, pending)
    } else {
      const names = library.profiles().filter(validProfile)
      const next = await select({
        message: row('Active profile: ' + profile, status),
        options: [
          { label: 'Back', value: 'back' },
          connected
            ? { label: 'Disconnect Chromium', value: 'disconnect' }
            : { label: 'Connect Chromium', value: 'connect' },
          { label: 'Create profile', value: 'create' },
          ...names
            .filter(name => name !== profile)
            .map(name => ({ label: 'Switch to ' + name, value: 'switch:' + name }))
        ]
      })
      if (!connection.current()) continue
      if (next === 'disconnect' && authorized() && !connection.disconnect()) console.log(recovery['grant-error'])
      if (next === 'connect') {
        pending ??= await promptTarget()
        if (!connection.current()) continue
        if (pending) await authorize(connection, profile, pending)
      } else if (next === 'create') {
        const name = await text({
          message: 'Profile name',
          validate(value) {
            if (!value || !validProfile(value))
              return 'Start with a lowercase letter or digit. Use a-z, 0-9, - or _ (1–40 characters).'
            if (names.includes(value)) return 'This profile already exists.'
          }
        })
        if (!isCancel(name) && connection.current()) library.select(name)
      } else if (typeof next === 'string' && next.startsWith('switch:')) {
        library.select(next.slice(7))
      }
    }
    links.set(profile, pending)
    console.log()
  }
  outro('Goodbye')
}
