// Never forward names, subprocess output, stacks or assertion values.
module.exports = async function* progress(events) {
  let completed = 0
  let failures = 0
  for await (const { type, data } of events) {
    if (type === 'test:summary' && !data.file) {
      const { tests, failed, cancelled, skipped, todo } = data.counts
      yield `total ${tests} ${failed + cancelled} ${skipped + todo}\n`
    }
    if ((type === 'test:pass' || type === 'test:fail') && data.details.type === 'test') {
      completed++
      if (type === 'test:fail') failures++
      yield `progress ${completed} ${failures}\n`
    }
  }
}
