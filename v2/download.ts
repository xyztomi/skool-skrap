import { heading, success, warning, failure, muted, highlight, row, transferLine } from './terminal'
import { linkSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Connection } from './connection'
import type { OutlineLesson } from './draft'
import type { DownloadStatus } from './library'
import { preflightTools, probePublication } from './media'
import type { Library } from './selection'
import type { DownloadSettings } from './settings'

type Outcome = Awaited<ReturnType<Connection['downloadConfirmed']>>
export type DownloadResult = 'done' | { reviewFrom: number }
export type Course = { community: string; course: string; title: string }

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
      return 'pending'
    case 'no-video':
      return 'no-video'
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
function folder(root: string, course: Course, lesson: OutlineLesson, create: boolean) {
  if (realpathSync(root) !== root) throw new Error('Destination moved')
  let path = root
  const parts = [component(course.community), component(course.title)]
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

function publish(stage: string, directory: string, lesson: OutlineLesson) {
  const name = numbered(lesson)
  for (let copy = 1; ; copy++) {
    const path = join(directory, name + (copy === 1 ? '' : ` (${copy})`) + '.mp4')
    try {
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
  course: Course,
  lessons: OutlineLesson[],
  settings: DownloadSettings,
  report: (outcome: Outcome) => void
): Promise<DownloadResult> {
  const { log } = await import('@clack/prompts')
  const { run, items } = library.confirmDownload(profile, course.community, course.course, lessons, settings)
  const controller = new AbortController()
  const { signal } = controller
  const cancel = () => controller.abort()
  process.on('SIGINT', cancel)
  function totals() {
    const counts = library.totals(profile, run)
    if (counts) showTotals(counts)
  }
  try {
    console.log()
    let root: string
    try {
      mkdirSync(settings.destination, { recursive: true, mode: 0o700 })
      root = realpathSync(settings.destination)
      for (const lesson of lessons) folder(root, course, lesson, false)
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
    for (const [index, { download, lesson, target }] of items.entries()) {
      if (signal.aborted) break
      if (index) console.log()
      log.step(row(heading(`Lesson ${index + 1}/${items.length}`), lesson.title, muted('Ctrl+C to cancel')), {
        spacing: 0
      })
      library.record(download, 'active')
      let stage: string | undefined
      let file: string | undefined
      let outcome: Outcome
      try {
        if (realpathSync(root) !== root) throw new Error('Destination moved')
        stage = mkdtempSync(join(root, '.lesson-'))
        outcome = await connection.downloadConfirmed(target, stage, signal, settings.maxHeight, transferLine())
        if (outcome === 'saved') {
          file = publish(stage, folder(root, course, lesson, true), lesson)
        }
      } catch {
        outcome = 'destination-error'
      } finally {
        if (stage) {
          try {
            rmSync(stage, { recursive: true, force: true })
          } catch {
            console.error('Could not remove temporary files. Check the destination for a hidden .lesson- folder.')
          }
        }
      }
      library.record(download, status(outcome), file)
      if (file) console.log(success('Video saved') + '\n  ' + file)
      report(outcome)
      totals()
      if (outcome === 'cancelled' || outcome === 'login-required' || outcome === 'grant-error') break
      if (
        outcome === 'missing-tool' ||
        outcome === 'destination-error' ||
        (items.length === 1 && outcome === 'no-format')
      )
        return { reviewFrom: index }
    }
    return 'done'
  } finally {
    process.off('SIGINT', cancel)
  }
}
