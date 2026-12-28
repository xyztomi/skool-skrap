// The overall summary can count a test file as a pass even when its filter
// selected nothing. Only the per-file summaries count actual tests.
module.exports = async function* requireTestMatch(events) {
  let matched = false
  for await (const { type, data } of events) {
    if (type !== 'test:summary') continue
    if (data.file && data.counts.tests > 0) matched = true
    if (!data.file && data.success && !matched) {
      process.exitCode = 1
      yield 'No tests matched --test-name-pattern\n'
    }
  }
}
