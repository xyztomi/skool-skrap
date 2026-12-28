import { linkSync, lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import type { OutlineLesson } from '../domain/draft'
import type { Course } from '../domain/download'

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
export function lessonFolder(root: string, profile: string, course: Course, lesson: OutlineLesson, create: boolean) {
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

export function publishLesson(stage: string, directory: string, lesson: OutlineLesson, plan: (path: string) => void) {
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
