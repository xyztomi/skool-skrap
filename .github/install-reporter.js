const { resolve } = require('node:path')

// Never forward names, subprocess output, stacks or assertion values.
module.exports = async function* progress(events) {
  let completed = 0
  let failures = 0
  for await (const { type, data } of events) {
    if (type === 'test:summary' && !data.file) {
      const { tests, failed, cancelled, skipped, todo } = data.counts
      yield `total ${tests} ${failed + cancelled} ${skipped + todo}\n`
    }
    // Ordered pass/fail events wait for earlier files. Count completions as
    // they arrive, excluding the runner's extra event for each file.
    if (type === 'test:complete' && data.details.type === 'test' && resolve(data.name) !== data.file) {
      completed++
      if (!data.details.passed) failures++
      yield `progress ${completed} ${failures}\n`
    }
  }
}
