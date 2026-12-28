const { execFileSync } = require('node:child_process')
const { checkMarkdown } = require('./check-markdown')

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' })
}

function check(command, ...args) {
  try {
    execFileSync(command, args, { stdio: 'inherit' })
  } catch (error) {
    if (error.code === 'ENOENT') console.error(`Install ${command} before checking changed files. See README.md.`)
    process.exit(error.status || 1)
  }
}

const base = git('merge-base', process.argv[2] || 'origin/main', 'HEAD').trim()
const untracked = git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean)
const paths = [...git('diff', '--name-only', '-z', '--diff-filter=ACMRT', base, '--').split('\0'), ...untracked]
  .filter(Boolean)
  .map(path => `./${path}`)

const scripts = paths.filter(path => /\.[cm]?[jt]sx?$/.test(path))
const python = paths.filter(path => path.endsWith('.py'))
if (scripts.length)
  check(process.execPath, require.resolve('@biomejs/biome/bin/biome'), 'check', '--diagnostic-level=warn', ...scripts)
if (python.length) {
  check('ruff', 'check', ...python)
  check('ruff', 'format', '--check', ...python)
}

// An unchanged document may link to a renamed file or a removed heading.
const tracked = git('ls-files', '-z').split('\0').filter(Boolean)
const files = [...tracked, ...untracked]
const errors = checkMarkdown(files)
if (files.some(file => file.startsWith('src/'))) {
  const { checkArchitecture } = require('./check-architecture')
  errors.push(...checkArchitecture(files))
}
if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
}
