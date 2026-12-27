import type { Entry, SharedPage } from './library'

const HELP = 'Use select or deselect with course, section NUMBER or lesson ID, then review.'
const REFRESH = 'Expand sections in Firefox, enter r and share again.'

function readOutline(page: SharedPage, chosen: Set<string>) {
  const lessons = new Set<string>()
  const sections = new Map<string, string[]>()
  const rows: string[] = []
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
        rows.push(indent + 'Section ' + number + ' · ' + (title || 'Untitled section') + (gap ? ' · ' + gap : ''))
        sections.set(number, [])
        const children = visit(entry.children, indent + '  ')
        sections.set(number, children)
        ids.push(...children)
      } else if (!id) {
        gaps.add('unresolved lessons')
        rows.push(indent + '[?] ' + (title || 'Untitled lesson') + ' · Unresolved ID')
      } else {
        ids.push(id)
        if (lessons.has(id)) continue
        lessons.add(id)
        rows.push(indent + (chosen.has(id) ? '[x] ' : '[ ] ') + (title || 'Untitled lesson') + ' [' + id + ']')
      }
    }
    return ids
  }

  visit(page.outline?.entries ?? [], '')
  if (!lessons.size) gaps.add('no visible lessons')
  if (page.lesson && !lessons.has(page.lesson)) gaps.add('active lesson absent')
  return { lessons, sections, rows, gaps }
}

export function editDraft(page: SharedPage, saved: string[], command: string) {
  const chosen = new Set(saved)
  const { lessons, sections, rows, gaps } = readOutline(page, chosen)
  if (command !== 'review') {
    const [action, scope, id, ...extra] = command.split(/\s+/)
    if (action === 'review' || extra.length) return { message: HELP }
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
  if (missing.length) gaps.add(missing.length + ' missing from draft view')
  const summary = [
    page.community + ' / ' + page.course, chosen.size + ' selected',
    gaps.size ? 'Incomplete · ' + [...gaps].join(', ') : 'Visible only, completeness unverified',
    REFRESH
  ].join(' · ')
  if (command === 'review') {
    for (const id of missing) rows.push('[x] [' + id + '] · Missing from current outline')
    return { message: [summary + ' · ' + HELP, ...rows].join('\n') }
  }
  const ids = [...lessons].filter(id => chosen.has(id)).concat(missing)
  return { message: summary, ids }
}
