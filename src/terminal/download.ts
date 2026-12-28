import { heading, success, warning, failure, muted, highlight, row, transferLine } from './terminal'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Connection } from '../browser/connection'
import type { Target } from '../domain/target'
import { lessonFolder, publishLesson } from '../media/publication'
import type { DownloadRun, DownloadStatus } from '../domain/download'
import { preflightTools, probePublication } from '../media/media'
import type { Library } from '../library/library'
import { checksum, reconcile } from '../media/recovery'
import { setTimeout as delay } from 'node:timers/promises'

type Outcome = Awaited<ReturnType<Connection['downloadConfirmed']>>
export type DownloadResult = 'done' | { reviewFrom: number }
export type RecoveryAction = 'pending' | 'failed' | 'unresolved'

export const DOWNLOAD_BUSY = 'Another terminal is checking or downloading videos for this profile. Try again later.'

export function needsDownload(status: DownloadStatus, action?: RecoveryAction) {
  return action ? status === action : status !== 'completed' && status !== 'no-video'
}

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
  const { run, course, settings } = selection
  const controller = new AbortController()
  const { signal } = controller
  const finish = connection.trackCancellation(signal)
  const progress = transferLine()
  const cancel = () => {
    // Clear the in-place row before abort listeners print diagnostics.
    progress.end?.()
    controller.abort()
  }
  const release = library.lockDownloads(profile)
  if (!release) {
    finish()
    console.log(warning(DOWNLOAD_BUSY))
    return 'done'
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
    // A peer may have finished while the recovery prompt was open.
    const history = library.downloads(profile, course)
    const latest = history.find(entry => entry.run === run)
    if (!latest) return 'done'
    selection.items = latest.items
    const { items } = selection
    await reconcile(library, history, signal, connection.current, selection)
    if (!connection.current()) return 'done'
    const work = items.map((item, index) => ({ ...item, index })).filter(item => needsDownload(item.status, action))
    if (!work.length) {
      totals()
      return 'done'
    }
    let root: string
    try {
      mkdirSync(settings.destination, { recursive: true, mode: 0o700 })
      root = realpathSync(settings.destination)
      for (const { lesson } of work) lessonFolder(root, profile, course, lesson, false)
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
        const authorized = connection.authorized()
        for (let attempt = 1; ; attempt++) {
          if (attempt > 1 && !authorized()) {
            outcome = 'cancelled'
            break
          }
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
          file = publishLesson(stage, lessonFolder(root, profile, course, lesson, true), lesson, path =>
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
      // After release, the next activation reconciles this interrupted row.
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
    release()
    finish()
  }
}
