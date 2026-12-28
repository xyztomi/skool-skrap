import { chromium } from 'patchright'
import test, { suite } from 'node:test'
import { runPty } from './testTerminal'

suite('Terminal menu', { concurrency: 2 }, () => {
  test('wait for the quality options after a fragmented 480p summary', {
    skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
  }, t => {
    return runPty(t, 'v2/testQualityPty.py')
  })

  test('paste a lesson in an empty library and return to it without starting a download', {
    skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
  }, t => {
    return runPty(t, 'v2/testTuiPty.py')
  })

  test('save quality and destination per profile across restarts', {
    skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
  }, t => {
    return runPty(t, 'v2/testSettingsPty.py')
  })

  test('sign in once, verify the lesson headlessly across restarts, and disconnect', {
    skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
  }, t => {
    return runPty(t, 'v2/testPatchrightPty.py', {
      env: { FIXTURE_CHROMIUM: chromium.executablePath() },
      timeout: 60000
    })
  })

  test('choose a confirmed course and reopen a draft against a changed outline', {
    skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
  }, t => {
    return runPty(t, 'v2/testSelectionPty.py', { env: { FIXTURE_CHROMIUM: chromium.executablePath() }, timeout: 60000 })
  })

  test('choose a confirmed course from classroom tiles and reuse sign-in after restart', {
    skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
  }, t => {
    return runPty(t, 'v2/testCardsPty.py', { env: { FIXTURE_CHROMIUM: chromium.executablePath() }, timeout: 60000 })
  })

  test('partial discovery cannot authorize automatic reuse and a saved check retries missing IDs', {
    skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
  }, t => {
    return runPty(t, 'v2/testPartialPty.py', { env: { FIXTURE_CHROMIUM: chromium.executablePath() }, timeout: 60000 })
  })
})

test(
  'keep the selection pending when a symlink escapes the destination and ignore stale recovery quality changes',
  {
    skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
  },
  t => runPty(t, 'v2/testContainmentPty.py', { env: { FIXTURE_CHROMIUM: chromium.executablePath() }, timeout: 35000 })
)

test(
  'page wrapped lesson titles above the confirmation on narrow terminals',
  {
    skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
  },
  t => runPty(t, 'v2/testReviewPty.py', { env: { FIXTURE_CHROMIUM: chromium.executablePath() }, timeout: 25000 })
)

test(
  'discard stale reviews, draft edits, URL changes and interactive sign-in after a profile switch',
  {
    skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
  },
  t => runPty(t, 'v2/testSwitchPty.py', { env: { FIXTURE_CHROMIUM: chromium.executablePath() }, timeout: 45000 })
)
