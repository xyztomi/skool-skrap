import type { Entry, DiscoveredPage } from './library'

export function readOutline(page: DiscoveredPage) {
  const lessons = new Set<string>()
  const labels = new Map<string, string>()
  let sectionCount = 0
  const items: { label: string; ids: string[] }[] = []
  const gaps = new Set<string>()
  if (page.outline?.incompleteSection) gaps.add('incomplete section')
  if (page.outline?.loading) gaps.add('loading')

  function visit(entries: Entry[], indent: string): string[] {
    const ids: string[] = []
    for (const entry of entries) {
      const { id, title } = entry
      if ('children' in entry) {
        const number = String(++sectionCount)
        const gap = entry.collapsed ? 'collapsed' : !entry.children.length ? 'no visible lessons' : ''
        if (gap) gaps.add(gap)
        const label = indent + 'Section ' + number + ' · ' + (title || 'Untitled section') + (gap ? ' · ' + gap : '')
        const item = { label, ids: [] as string[] }
        items.push(item)
        const children = visit(entry.children, indent + '  ')
        item.ids = children
        ids.push(...children)
      } else if (!id) {
        gaps.add('unresolved lessons')
        items.push({ label: indent + (title || 'Untitled lesson') + ' · Unresolved ID', ids: [] })
      } else {
        ids.push(id)
        if (lessons.has(id)) continue
        lessons.add(id)
        labels.set(id, lessons.size + '. ' + (title || 'Untitled lesson'))
        items.push({ label: indent + labels.get(id), ids: [id] })
      }
    }
    return ids
  }

  visit(page.outline?.entries ?? [], '')
  if (!lessons.size) gaps.add('no visible lessons')
  if (page.lesson && !lessons.has(page.lesson)) gaps.add('active lesson absent')
  return { items, lessons, labels, gaps }
}
