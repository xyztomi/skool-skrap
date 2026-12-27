const { execFileSync, spawnSync } = require('node:child_process')
const { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { dirname, join, matchesGlob, resolve } = require('node:path')

function packageProblems(manifest, paths, sources, types, packages) {
  const problems = []
  const commands = new Set()
  const used = new Set(types.map(type => `@types/${type}`))
  for (const source of sources) {
    const imports = /\b(?:from\s*|import\s*\(?\s*|require(?:\.resolve)?\s*\(\s*)['"]((?:@[^/'"]+\/)?[^/'"]+)/g
    for (const match of source.matchAll(imports)) used.add(match[1])
  }
  function entry(name, file) {
    const source = file.replace(/^\.\//, '').replace(/^\.build\/([^/]+)\.js$/, 'v2/$1.ts')
    if (!paths.some(path => matchesGlob(path, source))) problems.push(`Missing entry for ${name} — ${file}`)
  }
  if (manifest.main) entry('main', manifest.main)
  const bins = typeof manifest.bin === 'string' ? [manifest.bin] : Object.values(manifest.bin ?? {})
  for (const file of bins) entry('bin', file)
  for (const [name, script] of Object.entries(manifest.scripts)) {
    for (const command of script.split(/&&|\|\||[;|]/)) {
      const [tool, ...args] = command.trim().split(/\s+/)
      if (tool === 'npm' && args[0] === 'run' && args[1] && !Object.hasOwn(manifest.scripts, args[1]))
        problems.push(`Missing script for ${name} — ${args[1]}`)
      commands.add(tool === 'npx' ? args[0] : tool)
      if (!['node', 'sh', 'bash', 'python', 'python3'].includes(tool)) continue
      for (const arg of args) {
        const file = arg.replace(/^['"]|['"]$/g, '').replace(/^\.\//, '')
        if (file.startsWith('-') || !/\.(?:[cm]?[jt]s|sh|py)$/.test(file)) continue
        entry(name, file)
      }
    }
  }
  for (const dependency of Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })) {
    const commandsProvided = packages[`node_modules/${dependency}`]?.bin || {}
    if (!used.has(dependency) && !Object.keys(commandsProvided).some(bin => commands.has(bin)))
      problems.push(`Possibly unused dependency — ${dependency}`)
  }
  return problems
}

function registryUnavailable(output) {
  return /\b(?:EAI_AGAIN|ENOTFOUND|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED|ECONNRESET|ETIMEDOUT)\b/.test(output)
}

function audit(offline) {
  const paths = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(path => path && lstatSync(path, { throwIfNoEntry: false })?.isFile())
  const scripts = paths.filter(path => /\.[cm]?[jt]sx?$/.test(path))
  const python = paths.filter(path => path.endsWith('.py'))
  // Isolate the compiler's include glob from untracked local sources and stale build output.
  const root = mkdtempSync(join(tmpdir(), 'skool-audit-'))
  const read = path => readFileSync(join(root, path), 'utf8')
  try {
    for (const path of [
      ...scripts,
      ...python,
      'package.json',
      'package-lock.json',
      'biome.json',
      'ruff.toml',
      'v2/tsconfig.json'
    ]) {
      if (!paths.includes(path)) throw new Error(`Missing tracked file — ${path}`)
      mkdirSync(dirname(join(root, path)), { recursive: true })
      copyFileSync(path, join(root, path))
    }
    symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'dir')
    const problems = packageProblems(
      JSON.parse(read('package.json')),
      paths,
      scripts.map(read),
      JSON.parse(read('v2/tsconfig.json')).compilerOptions.types,
      JSON.parse(read('package-lock.json')).packages
    )
    const check = (tool, ...args) => {
      console.log(`Checking ${tool} ${args[0]}`)
      const result = spawnSync(tool, args, { cwd: root, stdio: 'inherit' })
      if (result.status !== 0) problems.push(result.error?.message || `Failed — ${tool} ${args[0]}`)
    }
    check('node_modules/.bin/tsc', '-p', 'v2', '--noEmit', '--noUnusedLocals', '--noUnusedParameters')
    check('node_modules/.bin/biome', 'check', '--diagnostic-level=warn', ...scripts)
    if (python.length) {
      check('ruff', 'check', ...python)
      check('ruff', 'format', '--check', ...python)
    }
    if (offline) console.warn('Skipped npm audit (--offline)')
    else {
      const result = spawnSync('npm', ['audit', '--package-lock-only', '--audit-level=info', '--fetch-retries=0'], {
        cwd: root,
        encoding: 'utf8'
      })
      if (result.status !== 0 && registryUnavailable(result.stderr))
        console.warn('Skipped npm audit (registry unreachable)')
      else {
        process.stdout.write(result.stdout || '')
        process.stderr.write(result.stderr || '')
        if (result.status !== 0) problems.push(result.error?.message || 'npm audit failed')
      }
    }
    if (problems.length) throw new Error(problems.join('\n'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2)
    if (args.some(arg => arg !== '--offline')) throw new Error('Usage: npm run audit:local [-- --offline]')
    audit(args.includes('--offline'))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { packageProblems, registryUnavailable }
