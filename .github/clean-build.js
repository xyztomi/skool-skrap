// v2/tsconfig.json emits one top-level JS file per TypeScript source.
// Run after a successful compile and before Node expands the test glob.
const { lstatSync, readdirSync, unlinkSync } = require('node:fs')
const { join } = require('node:path')

if (!lstatSync('.build').isDirectory()) throw new Error('Expected a local .build directory')
const sources = new Set(readdirSync('v2').filter(name => !name.endsWith('.d.ts')))
for (const entry of readdirSync('.build', { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.js')) continue
  if (!sources.has(entry.name.slice(0, -3) + '.ts')) unlinkSync(join('.build', entry.name))
}
