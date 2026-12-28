const { spawnSync } = require('node:child_process')

// Keep Node's normal CLI parsing, including both spellings of --test-name-pattern.
function testArguments(args) {
  const flags = ['--test']
  const hasOption = name => args.some(arg => arg === name || arg.startsWith(name + '='))
  if (hasOption('--test-name-pattern')) {
    if (!hasOption('--test-reporter')) flags.push('--test-reporter=spec')
    if (!hasOption('--test-reporter-destination')) flags.push('--test-reporter-destination=stdout')
    flags.unshift(`--test-reporter=${require.resolve('./require-test-match')}`, '--test-reporter-destination=stderr')
  }
  return [...flags, ...args]
}

if (require.main === module) {
  const result = spawnSync(process.execPath, testArguments(process.argv.slice(2)), { stdio: 'inherit' })
  process.exitCode = result.status ?? 1
}

module.exports = { testArguments }
