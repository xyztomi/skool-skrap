const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { dirname, join } = require('node:path')
const test = require('node:test')
const { checkArchitecture } = require('./check-architecture')

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'architecture-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  return cwd
}

function check(t, sources) {
  const cwd = fixture(t)
  for (const [file, source] of Object.entries(sources)) {
    mkdirSync(join(cwd, dirname(file)), { recursive: true })
    writeFileSync(join(cwd, file), source)
  }
  return checkArchitecture(Object.keys(sources), cwd)
}

test('domain cannot import infrastructure or presentation, even through types or re-exports', t => {
  const file = 'src/domain/nested/entry.ts'
  const errors = check(t, {
    [file]: [
      "import type { Page } from '../../browser/page'",
      "export * from '../../library/records'",
      "type Clip = import('../../media/video').Clip",
      "import menu = require('../../terminal/menu')",
      "import '../../domain/../cli/run'"
    ].join('\n')
  })
  assert.deepEqual(
    errors,
    ['browser/page', 'library/records', 'media/video', 'terminal/menu', 'domain/../cli/run'].map(
      (path, i) => `${file}:${i + 1}: forbidden dependency on ../../${path}`
    )
  )
})

test('domain keeps platform and package dependencies outside its boundary', t => {
  const modules = ['node:fs/promises', 'fs', 'node:sqlite', 'patchright', '@clack/prompts']
  const source = modules.map(name => `import '${name}'`).join('\n')
  assert.deepEqual(
    check(t, { 'src/domain/a.ts': source, 'src/browser/b.ts': source }),
    modules.map((name, i) => `src/domain/a.ts:${i + 1}: forbidden dependency on ${name}`)
  )
})

test('infrastructure cannot load terminal or CLI code', t => {
  const errors = check(t, {
    'src/media/a.ts': "const cli = require('../cli/main')",
    'src/library/b.ts': 'import(`../terminal/read`)',
    'src/browser/c.ts': "import(\n  '../terminal/menu'\n)"
  })
  assert.deepEqual(errors, [
    'src/browser/c.ts:2: forbidden dependency on ../terminal/menu',
    'src/library/b.ts:1: forbidden dependency on ../terminal/read',
    'src/media/a.ts:1: forbidden dependency on ../cli/main'
  ])
})

test('all source layers exclude tests and scripts', t => {
  assert.deepEqual(
    check(t, {
      'src/cli/start.ts': "import '../../tests/fixture'",
      'src/terminal/run.js': "require('../../scripts/setup')"
    }),
    [
      'src/cli/start.ts:1: forbidden dependency on ../../tests/fixture',
      'src/terminal/run.js:1: forbidden dependency on ../../scripts/setup'
    ]
  )
})

test('allows inward imports and ignores comments, ordinary strings and non-source files', t => {
  assert.deepEqual(
    check(t, {
      'src/domain/entry.ts': [
        "import './target'",
        "// import '../media/example'",
        "/* export * from '../browser/example' */",
        'const text = "require(\'../terminal/menu\')"',
        "object.require('../cli/main')"
      ].join('\n'),
      'src/media/file.ts': "import '../domain/entry'",
      'src/terminal/menu.ts': "import '../browser/page'",
      'tests/example.ts': "import '../scripts/setup'"
    }),
    []
  )
})

test('skips deleted files and symlinks in the Git inventory', t => {
  const cwd = fixture(t)
  const dir = join(cwd, 'src/domain')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(cwd, 'example.ts'), "import 'patchright'")
  symlinkSync('../../example.ts', join(dir, 'link.ts'))
  symlinkSync('../..', join(dir, 'linked'))
  assert.deepEqual(
    checkArchitecture(['src/domain/gone.ts', 'src/domain/link.ts', 'src/domain/linked/example.ts'], cwd),
    []
  )
})
