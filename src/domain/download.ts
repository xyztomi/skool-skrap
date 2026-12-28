import type { OutlineLesson } from './draft'

export type DownloadSettings = { maxHeight?: number; destination: string }

export type DownloadStatus = 'pending' | 'active' | 'completed' | 'failed' | 'unresolved' | 'no-video'

export type Course = { community: string; course: string; title: string }
export type DownloadRun = {
  run: string
  course: Course
  settings: DownloadSettings
  items: {
    download: number
    lesson: OutlineLesson
    status: DownloadStatus
    file: string | null
    digest: string | null
  }[]
}
