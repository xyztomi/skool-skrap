import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { generateHls, serveMedia, verifyOffline } from './mediaFixture'
import { temporaryHome } from './testTerminal'

// The Firefox simulator alone receives network events. The terminal driver
// operates the real menu through a PTY and has no access to the source URL.
type Journey = {
  connectFirefox(t: TestContext, home: string, onLesson: (target: string) => string[]): Promise<void>
  pasteAndConfirm(t: TestContext, home: string, target: string): Promise<string>
}

function registerJourney(driver?: Journey) {
  const reason = 'Waiting for the TUI and simulated Firefox connection (#28, #29, #30, #31)'
  test('paste one lesson into an empty library, confirm once and play offline', { timeout: 30000 }, async t => {
    if (!driver && process.env.REQUIRE_LESSON_JOURNEY !== '1') return t.todo(reason)
    assert.ok(driver, reason)
    const home = temporaryHome(t)
    const lesson = 'https://www.skool.com/demo/classroom/abc?md=example'
    const { server, url } = await serveMedia(generateHls(), 'stream.m3u8')
    t.after(() => server.close())
    let observed = false
    await driver.connectFirefox(t, home, target => {
      assert.equal(target, lesson)
      observed = true
      return [url + '?token=secret']
    })
    const output = await driver.pasteAndConfirm(t, home, lesson)
    assert.ok(observed, 'Firefox never inspected the pasted lesson')
    assert.doesNotMatch(output, /stream\.m3u8|secret|127\.0\.0\.1|lesson\.json/i)
    const files = readdirSync(home, { recursive: true, encoding: 'utf8' })
    assert.ok(!files.some(file => file.endsWith('lesson.json')))
    const videos = files.filter(file => file.endsWith('.mp4'))
    assert.equal(videos.length, 1)
    await verifyOffline(server, join(home, videos[0]))
  })
}

// #8 must supply both drivers and make this test unconditional.
registerJourney()
