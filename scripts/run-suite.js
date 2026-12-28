// Keep discovery identical when the install verifier supplies a private reporter.
const { spawnSync } = require('node:child_process')
const args = ['--test', '--test-concurrency=2', ...process.argv.slice(2), '.build/tests/*.test.js', 'scripts/*.test.js']
const result = spawnSync(process.execPath, args, { stdio: 'inherit' })
process.exitCode = result.status ?? 1
