import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const FIXTURES = join(__dirname, '../../..', 'tests', 'fixtures')
export const layouts = readdirSync(FIXTURES)
  .filter(name => name.endsWith('.html'))
  .sort()

export function classroomLayout(name: string) {
  if (!layouts.includes(name)) throw new Error('Unknown classroom fixture')
  const html = readFileSync(join(FIXTURES, name), 'utf8')
  // flat.html is a fragment of bare links. The real page scopes these to its menu.
  return name === 'flat.html' ? '<aside>' + html + '</aside>' : html
}

export function classroomTile({ metadata }: { metadata: { title: string; coverImage: string } }) {
  return readFileSync(join(FIXTURES, 'fragments', 'tile.html'), 'utf8')
    .replace('{{title}}', metadata.title)
    .replace('{{cover}}', metadata.coverImage)
}

export const sortableSection = readFileSync(join(FIXTURES, 'fragments', 'section.html'), 'utf8')
