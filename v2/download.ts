import { heading, success, warning, failure, muted, highlight, row, transferLine } from './terminal'
import { linkSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Connection } from './connection'
import type { Target } from './target'
import type { OutlineLesson } from './draft'
import type { DownloadRun, Course, DownloadStatus } from './library'
import { preflightTools, probePublication } from './media'
import type { Library } from './selection'
import { checksum, reconcile } from './recovery'
import { setTimeout as delay } from 'node:timers/promises'

type Outcome = Awaited<ReturnType<Connection['downloadConfirmed']>>
export type DownloadResult = 'done' | { reviewFrom: number }
export type RecoveryAction = 'pending' | 'failed' | 'unresolved'

export function showTotals(counts: Record<DownloadStatus, number>) {
  const { completed, failed, unresolved, pending, active } = counts
  const remaining = pending + active
  console.log(
    row(
      success(`Completed ${completed}`),
      (failed ? failure : muted)(`Failed ${failed}`),
      (unresolved ? warning : muted)(`Unresolved ${unresolved}`),
      muted(`No video ${counts['no-video']}`),
      (remaining ? highlight : muted)(`Remaining ${remaining}`)
    )
  )
}

function status(outcome: Outcome): DownloadStatus {
  switch (outcome) {
    case 'saved':
      return 'completed'
    case 'cancelled':
    case 'login-required':
    case 'unavailable':
    case 'missing':
      return 'pending'
    case 'no-video':
      return 'no-video'
    case 'network':
    case 'transfer-failed':
    case 'processing-failed':
    case 'download-auth-required':
    case 'download-denied':
    case 'destination-error':
    case 'missing-tool':
    case 'no-format':
      return 'failed'
    default:
      return 'unresolved'
  }
}

function component(title: string) {
  const name = [...title.normalize().replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, '_')]
    .slice(0, 55)
    .join('')
    .trim()
    .replace(/[. ]+$/, '')
  if (!name) return 'Untitled'
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? '_' + name : name
}

function numbered(item: { number: number; title: string }) {
  return String(item.number).padStart(2, '0') + ' - ' + component(item.title)
}

// Check each existing ancestor before descending. Check again after transfer.
function folder(root: string, profile: string, course: Course, lesson: OutlineLesson, create: boolean) {
  if (realpathSync(root) !== root) throw new Error('Destination moved')
  let path = root
  const parts = [component(course.community), component(course.title)]
  // Preserve personal downloads. Community IDs cannot contain spaces.
  if (profile !== 'personal') parts.unshift('Profile - ' + profile)
  if (lesson.section) parts.push(numbered(lesson.section))
  for (const part of parts) {
    path = join(path, part)
    if (create) {
      try {
        mkdirSync(path, { mode: 0o700 })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
    const entry = lstatSync(path, { throwIfNoEntry: false })
    if (!entry && !create) break
    if (!entry?.isDirectory()) throw new Error('Invalid download directory')
  }
  return path
}

function publish(stage: string, directory: string, lesson: OutlineLesson, plan: (path: string) => void) {
  const name = numbered(lesson)
  for (let copy = 1; ; copy++) {
    const path = join(directory, name + (copy === 1 ? '' : ` (${copy})`) + '.mp4')
    try {
      plan(path)
      linkSync(join(stage, 'video.mp4'), path)
      return path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

export async function downloadSelection(
  connection: Connection,
  library: Library,
  profile: string,
  selection: DownloadRun,
  report: (outcome: Outcome) => void,
  action?: RecoveryAction,
  reconnect?: (target: Required<Target>) => Promise<boolean>
): Promise<DownloadResult> {
  const { log } = await import('@clack/prompts')
  const { run, items, course, settings } = selection
  const controller = new AbortController()
  const { signal } = controller
  const finish = connection.trackCancellation(signal)
  const progress = transferLine()
  const cancel = () => {
    // Clear the in-place row before abort listeners print diagnostics.
    progress.end?.()
    controller.abort()
  }
  process.on('SIGINT', cancel)
  function totals() {
    if (!connection.current()) return
    const counts = library.totals(profile, run)
    if (counts) showTotals(counts)
  }
  try {
    console.log()
    if (!connection.current()) return 'done'
    await reconcile(library, library.downloads(profile, course), signal, connection.current, selection)
    if (!connection.current()) return 'done'
    const work = items
      .map((item, index) => ({ ...item, index }))
      .filter(item => (action ? item.status === action : item.status !== 'completed' && item.status !== 'no-video'))
    if (!work.length) {
      totals()
      return 'done'
    }
    let root: string
    try {
      mkdirSync(settings.destination, { recursive: true, mode: 0o700 })
      root = realpathSync(settings.destination)
      for (const { lesson } of work) folder(root, profile, course, lesson, false)
      const probe = mkdtempSync(join(root, '.probe-'))
      try {
        probePublication(probe)
      } finally {
        rmSync(probe, { recursive: true, force: true })
      }
    } catch {
      report('destination-error')
      totals()
      return { reviewFrom: 0 }
    }
    const missing = await preflightTools(signal)
    if (signal.aborted || missing) {
      report(signal.aborted ? 'cancelled' : 'missing-tool')
      totals()
      return signal.aborted ? 'done' : { reviewFrom: 0 }
    }
    let retriedLogin = false
    for (let cursor = 0; cursor < work.length; ) {
      if (signal.aborted || !connection.current()) break
      const { index, download, lesson } = work[cursor]
      const target = { community: course.community, course: course.course, lesson: lesson.id }
      if (index) console.log()
      log.step(row(heading(`Lesson ${index + 1}/${items.length}`), lesson.title, muted('Ctrl+C to cancel')), {
        spacing: 0
      })
      library.record(download, 'active')
      let stage: string | undefined
      let file: string | undefined
      let digest: string | undefined
      let outcome: Outcome
      try {
        if (realpathSync(root) !== root) throw new Error('Destination moved')
        stage = mkdtempSync(join(root, '.lesson-'))
        let authorized: () => boolean
        for (let attempt = 1; ; attempt++) {
          authorized = connection.authorized()
          outcome = await connection.downloadConfirmed(target, stage, signal, settings.maxHeight, progress)
          if (outcome !== 'network' && outcome !== 'lookup-transient') break
          if (attempt === 3) break
          console.log(warning(`Network error · Attempt ${attempt + 1}/3 in ${attempt}s · Ctrl+C to cancel`))
          await delay(attempt * 1000, undefined, { signal })
        }
        if (outcome === 'saved') digest = await checksum(join(stage, 'video.mp4'), signal)
        if (signal.aborted || ((outcome === 'saved' || outcome === 'no-video') && !authorized())) {
          outcome = 'cancelled'
        } else if (outcome === 'saved') {
          // Remember the expected bytes before linking so a crash after publication is recoverable.
          file = publish(stage, folder(root, profile, course, lesson, true), lesson, path =>
            library.record(download, 'active', path, digest)
          )
        }
      } catch {
        outcome = signal.aborted ? 'cancelled' : 'destination-error'
      } finally {
        if (stage) {
          try {
            rmSync(stage, { recursive: true, force: true })
          } catch {
            console.error('Could not remove temporary files. Check the destination for a hidden .lesson- folder.')
          }
        }
      }
      // A new activation may already have resumed this row. Leave any old
      // active record for reconciliation, just as on process interruption.
      if (!connection.current()) break
      library.record(download, status(outcome), file, digest)
      if (outcome === 'login-required' && reconnect && !retriedLogin) {
        progress.end?.()
        process.off('SIGINT', cancel)
        try {
          if (!(await reconnect(target))) {
            totals()
            break
          }
        } finally {
          process.on('SIGINT', cancel)
        }
        // Retry this lesson once with the newly verified profile.
        retriedLogin = true
        continue
      }
      retriedLogin = false
      cursor++
      if (file) console.log(success('Video saved') + '\n  ' + file)
      report(outcome)
      totals()
      if (
        outcome === 'cancelled' ||
        outcome === 'login-required' ||
        outcome === 'grant-error' ||
        outcome === 'missing' ||
        outcome === 'unavailable'
      )
        break
      if (
        outcome === 'missing-tool' ||
        outcome === 'destination-error' ||
        (items.length === 1 && outcome === 'no-format')
      )
        return { reviewFrom: index }
    }
    return 'done'
  } catch (error) {
    if (!signal.aborted) throw error
    report('cancelled')
    totals()
    return 'done'
  } finally {
    process.off('SIGINT', cancel)
    finish()
  }
}
