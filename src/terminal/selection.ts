import { stripVTControlCharacters } from 'node:util'
import { field, heading, highlight, muted, row, success, warning } from './terminal'
import { editSettings, settingsSummary } from './settings'
import { readOutline, type OutlineLesson } from '../domain/draft'
import type { Library } from '../library/library'
import type { Course, DownloadSettings } from '../domain/download'
import type { DiscoveredPage } from '../domain/classroom'
import { showTotals, type DownloadResult } from './download'
import type { Target } from '../domain/target'

const back = { label: 'Back', value: 'back' }
const replace = { label: 'Replace URL', value: 'replace' }
const discard = { label: 'Discard URL', value: 'discard' }
const refresh = { label: 'Refresh', value: 'refresh' }
export function recoveryOptions(connected: boolean) {
  return connected ? [back, replace, refresh, discard] : [back, replace, discard]
}
const navigation = [refresh, back, replace, discard]

function duplicateLabels(labels: (string | undefined)[]) {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const label of labels) {
    if (!label) continue
    if (seen.has(label)) duplicates.add(label)
    seen.add(label)
  }
  return duplicates
}

export function libraryEntries(library: Pick<Library, 'pages' | 'savedLessons'>, profile: string) {
  const entries: { label: string; value: Target }[] = []
  for (const page of library.pages(profile)) {
    const { community, course } = page
    const label = community + ' · ' + (course ? page.courseTitle || course : 'Classroom')
    entries.push({ label, value: { community, course: course ?? undefined } })
    if (!course) continue
    const { labels } = readOutline(page)
    for (const { lesson, lessonTitle } of library.savedLessons(profile, community, course)) {
      const name = labels.get(lesson) || (lessonTitle || 'Lesson') + ' (missing from outline)'
      entries.push({ label: label + ' · ' + name, value: { community, course, lesson } })
    }
  }
  const duplicates = duplicateLabels(entries.map(entry => entry.label))
  for (const entry of entries) {
    const { course, lesson } = entry.value
    if (course && duplicates.has(entry.label)) entry.label += ' · ' + course + (lesson ? ' · ' + lesson : '')
  }
  return entries
}

export async function browse(library: Library, profile: string) {
  const { select } = await import('@clack/prompts')
  const totals = library.totals(profile)
  if (totals) {
    console.log(row(heading('Latest download'), highlight(profile)))
    showTotals(totals)
  }
  const entries = libraryEntries(library, profile)
  const choice = await select<Target | string>({
    message: entries.length
      ? row(heading('My Library'), muted('Open and refresh in Chromium'))
      : 'Library is empty. Start with Download from URL.',
    options: [...entries, back]
  })
  if (typeof choice === 'object') return choice
}

export async function preview(
  library: Library,
  profile: string,
  page: DiscoveredPage,
  download: (course: Course, lessons: OutlineLesson[], settings: DownloadSettings) => Promise<DownloadResult>,
  current: () => boolean
) {
  const { select } = await import('@clack/prompts')
  if (!current()) return 'back'
  library.save(profile, page)
  const { community, course, lesson } = page
  if (!course) {
    const links = page.links ?? []
    const estimate = page.cards
      ? ' · Incomplete · ' + page.cards + ' estimated additional cards'
      : page.estimated
        ? ' · Incomplete · Refresh to retry'
        : ' · Visible courses only'
    const names = links.map(id => (Object.hasOwn(page.courseTitles ?? {}, id) ? page.courseTitles?.[id] : undefined))
    const duplicates = duplicateLabels(names)
    return select<Target | string>({
      message:
        row(heading(community), highlight(links.length + ' confirmed courses')) +
        (page.estimated || page.cards ? warning(estimate) : muted(estimate)),
      options: [
        ...links.map((id, index) => {
          const name = names[index]
          const label = name && !duplicates.has(name) ? name : (name || 'Course') + ' · ' + id
          return { label, value: { community, course: id } }
        }),
        ...navigation
      ]
    })
  }

  // A pasted lesson is a separate scope. Preserve the course draft.
  const chosen = lesson ? new Set([lesson]) : library.draft(profile, page)
  const { ordered, lessons, labels, items, gaps } = readOutline(page)
  const missing = [...chosen].filter(id => !lessons.has(id))
  const title = community + ' / ' + (page.courseTitle || course) + (page.estimated ? muted(' (estimated)') : '')
  let settings = library.settings(profile)
  let review = Boolean(lesson)
  let offset = 0
  while (current()) {
    const selected = ordered.filter(item => chosen.has(item.id))
    const absent = missing.filter(id => chosen.has(id))
    const warnings = [...gaps]
    if (absent.length)
      warnings.push(
        absent.length + (absent.length === 1 ? ' saved lesson' : ' saved lessons') + ' missing from current outline'
      )
    const status = warnings.length
      ? warning('Incomplete · ' + warnings.join(', ') + ' · Refresh to retry')
      : muted('Discovered lessons only')
    const count = highlight(selected.length + ' selected')
    if (review) {
      // Leave room for the summary and the keyboard options on a 24-row terminal.
      let available = Math.max(1, process.stdout.rows - 20)
      const entries = [
        ...selected.map(({ id }) => labels.get(id) ?? id),
        ...absent.map(id => warning('Missing · ' + id))
      ]
      let end = offset
      while (end < entries.length) {
        const width = stripVTControlCharacters(field('', entries[end])).length
        const rows = Math.ceil(width / Math.max(1, process.stdout.columns))
        if (end > offset && rows > available) break
        available -= rows
        end++
      }
      const paged = offset > 0 || end < entries.length
      function showLessons() {
        const label = entries.length === 1 ? 'Lesson' : 'Lessons'
        for (const [index, name] of entries.slice(offset, end).entries()) console.log(field(index ? '' : label, name))
      }
      console.log()
      if (paged) {
        console.log(muted(`Showing ${offset + 1}–${end} of ${entries.length}`))
        showLessons()
        console.log()
      }
      console.log(row(heading(lesson ? 'Lesson ready' : 'Review selection'), highlight(profile), count))
      console.log(field('Course', title))
      if (!paged) showLessons()
      console.log(settingsSummary(settings))
      if (warnings.length) console.log('  ' + status)
      console.log()
      const canDownload = selected.length > 0
      const next = await select({
        message: canDownload ? 'Save selected videos with permission' : 'Preview only · No download started',
        options: [
          back,
          ...(canDownload
            ? [
                { label: lesson ? 'Download lesson' : 'Download selection', value: 'download' },
                { label: 'Change for this download', value: 'settings' }
              ]
            : []),
          ...(lesson ? [] : [{ label: 'Edit selection', value: 'edit' }]),
          ...(paged ? [{ label: end < entries.length ? 'Next lessons' : 'First lessons', value: 'page' }] : []),
          refresh,
          replace,
          discard
        ]
      })
      if (!current()) return 'back'
      if (next === 'page') {
        offset = end < entries.length ? end : 0
        continue
      }
      if (next === 'settings') {
        settings = (await editSettings(settings, 'once', current)) ?? settings
        continue
      }
      if (next === 'download' && canDownload) {
        const scope = { community, course, title: page.courseTitle || course }
        const result = await download(scope, selected, settings)
        if (result === 'done') return 'done'
        // Keep the interrupted lesson and the unattempted tail in review.
        offset = 0
        for (const item of selected.slice(0, result.reviewFrom)) chosen.delete(item.id)
        continue
      }
      if (next !== 'edit') return next
      offset = 0
      review = false
      continue
    }

    const scopes = [{ label: 'Whole course · discovered lessons', ids: [...lessons] }, ...items]
    const action = await select<string | string[]>({
      message: row(heading(title), highlight(profile), count) + '\n' + status,
      options: [
        { label: 'Review selection', value: 'review' },
        ...scopes.map(({ label, ids }) => ({
          label: (ids.length && ids.every(id => chosen.has(id)) ? success('[x] ') : muted('[ ] ')) + label,
          value: ids,
          disabled: !ids.length
        })),
        ...absent.map(id => ({ label: 'Remove missing lesson · ' + id, value: [id] })),
        ...navigation
      ]
    })
    if (!current()) return 'back'
    if (action === 'review') {
      review = true
      continue
    }
    if (!Array.isArray(action)) return action
    const ids = action
    const clear = ids.every(id => chosen.has(id))
    for (const id of ids) {
      if (clear) chosen.delete(id)
      else chosen.add(id)
    }
    library.saveDraft(profile, page, chosen)
  }
}
