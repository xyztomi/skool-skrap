import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const FIXTURES = join(__dirname, '..', 'v2', 'fixtures')
export const layouts = readdirSync(FIXTURES)
  .filter(name => name.endsWith('.html'))
  .sort()

export function classroomLayout(name: string) {
  if (!layouts.includes(name)) throw new Error('Unknown classroom fixture')
  const html = readFileSync(join(FIXTURES, name), 'utf8')
  // flat.html is a fragment of bare links. The real page scopes these to its menu.
  return name === 'flat.html' ? '<aside>' + html + '</aside>' : html
}
