import { mkdirSync, mkdtempSync, rmdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Connection } from './connection'
import type { Target } from './target'

export async function downloadLesson(connection: Connection, lesson: Required<Target>) {
  let directory: string
  try {
    const downloads = join(homedir(), 'Downloads')
    mkdirSync(downloads, { recursive: true, mode: 0o700 })
    directory = mkdtempSync(join(downloads, 'Skool-lesson-'))
  } catch {
    return 'destination-error' as const
  }

  const controller = new AbortController()
  const cancel = () => controller.abort()
  process.on('SIGINT', cancel)
  try {
    console.log('Downloading one lesson. Press Ctrl+C to cancel.')
    const result = await connection.downloadConfirmed(lesson, directory, controller.signal)
    if (result === 'saved') console.log('Video saved · ' + join(directory, 'video.mp4'))
    return result
  } finally {
    process.off('SIGINT', cancel)
    // Only remove an empty folder. Never delete published or user-created files.
    try {
      rmdirSync(directory)
    } catch {
      // A nonempty folder must stay in place.
    }
  }
}
