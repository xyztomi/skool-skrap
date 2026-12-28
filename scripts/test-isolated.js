const { execFileSync } = require('node:child_process')
const { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { dirname, join, resolve } = require('node:path')

function isBuildInput(file) {
  return (
    /^(?:(?:src|scripts|tests)\/.*\.(?:ts|py)|tests\/fixtures\/.*\.html|tsconfig\.json)$/.test(file) ||
    /^(?:scripts\/.*\.(?:js|sh)|\.github\/workflows\/.*\.ya?ml)$/.test(file) ||
    file === '.githooks/pre-push' ||
    /^package(?:-lock)?\.json$/.test(file)
  )
}

function overlayFiles(args, cwd = process.cwd()) {
  const files = new Set()
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--changed') {
      const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).split('\0')
      // Treat a rename as a deletion and an addition so both paths overlay HEAD.
      const tracked = git('diff', '--name-only', '-z', '--no-renames', 'HEAD', '--')
      const untracked = git('ls-files', '--others', '--exclude-standard', '-z')
      for (const file of [...tracked, ...untracked]) {
        if (isBuildInput(file)) files.add(file)
      }
      continue
    }
    if (args[i] !== '--manifest') {
      files.add(args[i])
      continue
    }
    const path = args[++i]
    if (!path || path.startsWith('--')) throw new Error('Expected a path after --manifest')
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      if (line.trim()) files.add(line.trim())
    }
  }
  return files
}

function snapshot(cwd, dir, files) {
  for (const file of files) {
    if (
      !/^(?:(?:src|tests|scripts|\.github|\.githooks)\/(?:[\w-]+\/)*[\w.-]+|tsconfig\.json|package(?:-lock)?\.json)$/.test(
        file
      ) ||
      file.endsWith('/.') ||
      file.endsWith('/..')
    )
      throw new Error('Invalid overlay path: ' + file)
  }
  // Use committed sources even when another agent has staged a broken edit.
  const archive = execFileSync('git', ['archive', '--format=tar', 'HEAD'], { cwd, maxBuffer: 32 * 1024 * 1024 })
  execFileSync('tar', ['-xf', '-'], { cwd: dir, input: archive })
  for (const file of files) {
    // Reject links in both trees before copying or removing an overlay.
    for (const root of [cwd, dir]) {
      let path = root
      for (const part of file.split('/')) {
        path = join(path, part)
        if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
          throw new Error('Expected a regular path: ' + file)
      }
    }
    const from = join(cwd, file)
    const to = join(dir, file)
    const source = lstatSync(from, { throwIfNoEntry: false })
    if (!source) {
      if (!lstatSync(to).isFile()) throw new Error('Expected file: ' + file)
      rmSync(to)
    } else {
      if (!source.isFile()) throw new Error('Expected file: ' + file)
      mkdirSync(dirname(to), { recursive: true })
      copyFileSync(from, to)
    }
  }
}

function parseArgs(args) {
  const split = args.indexOf('--')
  const tests = args.slice(split + 1)
  if (split < 0 || !tests.length || tests.some(file => !/^(?:\.build\/tests|scripts)\/[\w.-]+\.test\.js$/.test(file)))
    throw new Error(
      'Usage: npm run test:isolated -- [--changed] [--manifest <path>] [--test-name-pattern=<regex>] [edited files] -- .build/tests/name.test.js'
    )
  const overlays = []
  const patterns = []
  for (const arg of args.slice(0, split)) {
    if (arg.startsWith('--test-name-pattern=')) {
      if (arg === '--test-name-pattern=') throw new Error('Expected a nonempty --test-name-pattern')
      if (overlays.at(-1) === '--manifest') throw new Error('Expected a path after --manifest')
      patterns.push(arg)
    } else overlays.push(arg)
  }
  const testArgs = ['--test']
  if (patterns.length)
    testArgs.push(
      ...patterns,
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      `--test-reporter=${require.resolve('./require-test-match')}`,
      '--test-reporter-destination=stderr'
    )
  return { overlays, testArgs: [...testArgs, ...tests] }
}

function run(args) {
  const { overlays, testArgs } = parseArgs(args)
  const dir = mkdtempSync(join(tmpdir(), 'skool-test-'))
  try {
    snapshot(process.cwd(), dir, overlayFiles(overlays))
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'dir')
    const home = join(dir, 'home')
    mkdirSync(home)
    // Locate the installed browser before redirecting the test home.
    const browser = require('patchright').chromium.executablePath()
    const cache = browser.split(/[\\/]chromium-\d+[\\/]/)[0]
    const env = { ...process.env, HOME: home, USERPROFILE: home, PLAYWRIGHT_BROWSERS_PATH: cache }
    const options = { cwd: dir, env, stdio: 'inherit' }
    execFileSync(resolve('node_modules/.bin/tsc'), ['-p', '.'], options)
    execFileSync(process.execPath, testArgs, options)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (require.main === module) {
  try {
    run(process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = error.status || 1
  }
}

module.exports = { overlayFiles, parseArgs, snapshot }
