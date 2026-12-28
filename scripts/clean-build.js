// TypeScript mirrors the project tree under .build. Prune stale output,
// including flat files from older builds, without following directory links.
const { existsSync, lstatSync, readdirSync, unlinkSync } = require('node:fs')
const { join } = require('node:path')

if (!lstatSync('.build').isDirectory()) throw new Error('Expected a local .build directory')
function prune(relative) {
  const directory = join('.build', relative)
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(relative, entry.name)
    if (entry.isDirectory()) prune(path)
    if (entry.isFile() && entry.name.endsWith('.js') && !existsSync(path.slice(0, -3) + '.ts'))
      unlinkSync(join('.build', path))
  }
}
prune('')
