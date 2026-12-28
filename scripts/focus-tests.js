const { spawnSync } = require('node:child_process')

// Keep Node's normal CLI parsing, including both spellings of --test-name-pattern.
function testArguments(args) {
  const flags = ['--test']
  if (args.some(arg => arg === '--test-name-pattern' || arg.startsWith('--test-name-pattern='))) {
    if (!args.some(arg => arg === '--test-reporter' || arg.startsWith('--test-reporter=')))
      flags.push('--test-reporter=spec', '--test-reporter-destination=stdout')
    flags.push(`--test-reporter=${require.resolve('./require-test-match')}`, '--test-reporter-destination=stderr')
  }
  return [...flags, ...args]
}

if (require.main === module) {
  const result = spawnSync(process.execPath, testArguments(process.argv.slice(2)), { stdio: 'inherit' })
  process.exitCode = result.status ?? 1
}

module.exports = { testArguments }
