import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, lstatSync, realpathSync } from 'node:fs'
import { sep } from 'node:path'
import { promisify } from 'node:util'
import type { DownloadRun } from '../domain/download'
import type { Library } from '../library/library'

export async function checksum(file: string, signal: AbortSignal) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file, { signal })) hash.update(chunk)
  return hash.digest('hex')
}

async function verified(file: string, destination: string, digest: string | null, signal: AbortSignal) {
  try {
    const root = realpathSync(destination)
    if (
      !file.startsWith(root.endsWith(sep) ? root : root + sep) ||
      realpathSync(file) !== file ||
      !lstatSync(file).isFile()
    )
      return
    const actual = await checksum(file, signal)
    if (digest) return actual === digest ? actual : undefined
    // Upgrade pre-checksum publications only after an offline decode.
    await promisify(execFile)(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-xerror',
        '-protocol_whitelist',
        'file',
        '-f',
        'mov',
        '-i',
        file,
        '-map',
        '0:V:0',
        '-map',
        '0:a:0?',
        '-abort_on',
        'empty_output_stream',
        '-f',
        'null',
        '-'
      ],
      { signal }
    )
    return actual
  } catch {
    signal.throwIfAborted()
  }
}

function identity({ course, settings }: DownloadRun, id: string) {
  return JSON.stringify([course.community, course.course, id, settings.destination, settings.maxHeight])
}

// A lesson may also belong to a different confirmed selection in this profile.
export async function reconcile(
  library: Library,
  history: DownloadRun[],
  signal: AbortSignal,
  current: () => boolean,
  selected?: DownloadRun
) {
  const runs = selected ? [selected] : history
  const wanted = new Set(runs.flatMap(run => run.items.map(item => identity(run, item.lesson.id))))
  const saved = new Map<string, { file: string; digest: string }>()
  // Never fall back to decode-only verification for a path with a recorded fingerprint.
  const fingerprints = new Map<string, string>()
  for (const run of history) {
    for (const { file, digest } of run.items) {
      if (file && digest && !fingerprints.has(file)) fingerprints.set(file, digest)
    }
  }
  const empty = new Set<string>()
  for (const run of history) {
    for (const { download, lesson, status, file, digest } of run.items) {
      const key = identity(run, lesson.id)
      if (status === 'no-video') empty.add(JSON.stringify([run.course.community, run.course.course, lesson.id]))
      if (!file || !wanted.has(key) || saved.has(key)) continue
      const valid = await verified(file, run.settings.destination, digest ?? fingerprints.get(file) ?? null, signal)
      if (!current()) return
      if (!valid) continue
      if (!digest) library.record(download, status, file, valid)
      saved.set(key, { file, digest: valid })
    }
  }
  for (const run of runs) {
    for (const item of run.items) {
      const video = saved.get(identity(run, item.lesson.id))
      const noVideo = empty.has(JSON.stringify([run.course.community, run.course.course, item.lesson.id]))
      const status = video
        ? 'completed'
        : noVideo
          ? 'no-video'
          : item.status === 'completed' || item.status === 'active'
            ? 'pending'
            : item.status
      // Keep the fingerprint while a removable destination is offline.
      if (status === item.status && (!video || (video.digest === item.digest && video.file === item.file))) continue
      if (video) Object.assign(item, video)
      item.status = status
      if (!current()) return
      library.record(item.download, status, item.file ?? undefined, item.digest ?? undefined)
    }
  }
}
