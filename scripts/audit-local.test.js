const assert = require('node:assert/strict')
const test = require('node:test')
const { packageProblems, registryUnavailable } = require('./audit-local')

test('recognizes imports, package subpaths, compiler types and script binaries', () => {
  const manifest = {
    dependencies: { '@scope/ui': '1', engine: '1', orphan: '1' },
    devDependencies: { '@types/node': '1', compiler: '1', formatter: '1', unused: '1' },
    scripts: { build: 'compile -p .' }
  }
  const sources = ["import type { Page } from 'engine'", "import('@scope/ui/menu')", "require.resolve('formatter/bin')"]
  const packages = { 'node_modules/compiler': { bin: { compile: 'bin/cli' } } }
  assert.deepEqual(packageProblems(manifest, [], sources, ['node'], packages), [
    'Possibly unused dependency — orphan',
    'Possibly unused dependency — unused'
  ])
})

test('checks chained commands and test globs against tracked sources, ignoring stale output', () => {
  const scripts = {
    build: 'tsc -p .',
    run: 'npm run build && node .build/src/app.js && sh scripts/gone.sh',
    test: 'node --test ".build/tests/*.test.js" "scripts/*.test.js"'
  }
  const paths = ['.build/src/app.js', 'tests/app.test.ts', 'scripts/tool.test.js']
  assert.deepEqual(packageProblems({ scripts }, paths, [], [], {}), [
    'Missing entry for run — .build/src/app.js',
    'Missing entry for run — scripts/gone.sh'
  ])
})

test('only connectivity failures skip the registry check', () => {
  assert.equal(registryUnavailable('getaddrinfo ENOTFOUND'), true)
  assert.equal(registryUnavailable('1 high severity vulnerability'), false)
  assert.equal(registryUnavailable('npm error code ENOLOCK'), false)
})

test('checks package entry points and npm task references', () => {
  const manifest = {
    main: 'src/index.js',
    bin: { menu: './.build/src/cli/tui.js' },
    scripts: { start: 'npm run deleted' }
  }
  assert.deepEqual(packageProblems(manifest, ['src/cli/tui.ts'], [], [], {}), [
    'Missing entry for main — src/index.js',
    'Missing script for start — deleted'
  ])
})
