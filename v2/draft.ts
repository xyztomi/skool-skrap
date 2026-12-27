import type { Entry, SharedPage } from './library'

const HELP = 'Use select or deselect with course, section NUMBER or lesson ID, then review.'
const REFRESH = 'Expand sections in Firefox, enter r and share again.'

export function readOutline(page: SharedPage, chosen: Set<string>) {
  const lessons = new Set<string>()
  const labels = new Map<string, string>()
  const sections = new Map<string, string[]>()
  const rows: string[] = []
  const items: { label: string; ids: string[] }[] = []
  const gaps = new Set<string>()
  if (page.outline?.loading) gaps.add('loading')

  function visit(entries: Entry[], indent: string): string[] {
    const ids: string[] = []
    for (const entry of entries) {
      const { id, title } = entry
      if ('children' in entry) {
        const number = String(sections.size + 1)
        const gap = entry.collapsed ? 'collapsed' : !entry.children.length ? 'no visible lessons' : ''
        if (gap) gaps.add(gap)
        const label = indent + 'Section ' + number + ' · ' + (title || 'Untitled section') + (gap ? ' · ' + gap : '')
        rows.push(label)
        const item = { label, ids: [] as string[] }
        items.push(item)
        sections.set(number, [])
        const children = visit(entry.children, indent + '  ')
        item.ids = children
        sections.set(number, children)
        ids.push(...children)
      } else if (!id) {
        gaps.add('unresolved lessons')
        items.push({ label: indent + (title || 'Untitled lesson') + ' · Unresolved ID', ids: [] })
        rows.push(indent + '[?] ' + (title || 'Untitled lesson') + ' · Unresolved ID')
      } else {
        ids.push(id)
        if (lessons.has(id)) continue
        lessons.add(id)
        labels.set(id, lessons.size + '. ' + (title || 'Untitled lesson'))
        items.push({ label: indent + labels.get(id), ids: [id] })
        rows.push(indent + (chosen.has(id) ? '[x] ' : '[ ] ') + (title || 'Untitled lesson') + ' [' + id + ']')
      }
    }
    return ids
  }

  visit(page.outline?.entries ?? [], '')
  if (!lessons.size) gaps.add('no visible lessons')
  if (page.lesson && !lessons.has(page.lesson)) gaps.add('active lesson absent')
  return { items, lessons, labels, sections, rows, gaps }
}

export function editDraft(
  page: SharedPage,
  chosen: Set<string>,
  action: 'review' | 'select' | 'deselect',
  scope: string,
  args: string[]
) {
  if ((action === 'review' && scope) || args.length > 1) return { message: HELP }
  const [id] = args
  const { lessons, sections, rows, gaps } = readOutline(page, chosen)
  if (action !== 'review') {
    const selecting = action === 'select'
    let targets: Iterable<string>
    if (scope === 'course' && !id) targets = selecting ? lessons : chosen
    else if (scope === 'lesson' && (lessons.has(id) || (!selecting && chosen.has(id)))) targets = [id]
    else if (scope === 'section' && sections.has(id)) targets = sections.get(id)!
    else return { message: 'Unknown selection. ' + HELP }
    for (const target of targets) {
      if (selecting) chosen.add(target)
      else chosen.delete(target)
    }
  }

  const missing = [...chosen].filter(id => !lessons.has(id))
  if (missing.length) gaps.add(missing.length + ' missing from current outline')
  const summary = [
    page.community + ' / ' + page.course,
    chosen.size + ' selected',
    gaps.size ? 'Incomplete · ' + [...gaps].join(', ') : 'Visible only, completeness unverified',
    REFRESH
  ].join(' · ')
  if (action === 'review') {
    for (const id of missing) rows.push('[x] [' + id + '] · Missing from current outline')
    return { message: [summary + ' · ' + HELP, ...rows].join('\n') }
  }
  return { message: summary, ids: chosen }
}
