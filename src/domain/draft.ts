import type { Entry, DiscoveredPage } from './classroom'

export type OutlineLesson = {
  id: string
  title: string
  number: number
  section?: { title: string; number: number }
}

export function readOutline(page: DiscoveredPage) {
  const lessons = new Set<string>()
  const labels = new Map<string, string>()
  const ordered: OutlineLesson[] = []
  let sectionCount = 0
  const items: { label: string; ids: string[] }[] = []
  const gaps = new Set<string>()
  if (page.outline?.incompleteSection) gaps.add('incomplete section')
  if (page.outline?.loading) gaps.add('loading')

  function visit(entries: Entry[], indent: string, section?: OutlineLesson['section']): string[] {
    const ids: string[] = []
    for (const entry of entries) {
      const { id, title } = entry
      if ('children' in entry) {
        const number = String(++sectionCount)
        const gap = entry.collapsed ? 'collapsed' : !entry.children.length ? 'section with no visible lessons' : ''
        if (gap) gaps.add(gap)
        const label = indent + 'Section ' + number + ' · ' + (title || 'Untitled section') + (gap ? ' · ' + gap : '')
        const item = { label, ids: [] as string[] }
        items.push(item)
        const children = visit(entry.children, indent + '  ', {
          number: sectionCount,
          title: title || 'Untitled section'
        })
        item.ids = children
        ids.push(...children)
      } else if (!id) {
        gaps.add('unresolved lessons')
        items.push({ label: indent + (title || 'Untitled lesson') + ' · Unresolved ID', ids: [] })
      } else {
        ids.push(id)
        if (lessons.has(id)) continue
        lessons.add(id)
        ordered.push({ id, title: title || 'Untitled lesson', number: lessons.size, section })
        labels.set(id, lessons.size + '. ' + (title || 'Untitled lesson'))
        items.push({ label: indent + labels.get(id), ids: [id] })
      }
    }
    return ids
  }

  visit(page.outline?.entries ?? [], '')
  if (!lessons.size) gaps.add('no visible lessons')
  if (page.lesson && !lessons.has(page.lesson)) gaps.add('active lesson absent')
  return { ordered, items, lessons, labels, gaps }
}
