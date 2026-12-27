import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { promisify } from 'node:util'
import { chromium } from 'patchright'
import { generateHls, serveMedia, verifyOffline } from './mediaFixture'
import { temporaryHome } from './testTerminal'

// The Chromium fixture alone receives network events. The terminal driver
// operates the real menu through a PTY and has no access to the source URL.
type Journey = {
  connectChromium(t: TestContext, home: string, onLesson: (target: string) => string[]): Promise<void>
  pasteAndConfirm(t: TestContext, home: string, target: string): Promise<string>
}

function registerJourney(driver?: Journey) {
  const reason = 'Waiting for media discovery and the offline playback journey (#31, #8)'
  test('paste one lesson into an empty library, confirm once and play offline', { timeout: 30000 }, async t => {
    if (!driver && process.env.REQUIRE_LESSON_JOURNEY !== '1') return t.todo(reason)
    assert.ok(driver, reason)
    const home = temporaryHome(t)
    const lesson = 'https://www.skool.com/demo/classroom/abc?md=example'
    const { server, url } = await serveMedia(generateHls(), 'stream.m3u8')
    t.after(() => server.close())
    let observed = false
    await driver.connectChromium(t, home, target => {
      assert.equal(target, lesson)
      observed = true
      return [url + '?token=secret']
    })
    const output = await driver.pasteAndConfirm(t, home, lesson)
    assert.ok(observed, 'Chromium never inspected the pasted lesson')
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

async function diagnose(t: TestContext, outcome: 'saved' | 'download-denied') {
  const home = temporaryHome(t)
  const assets = generateHls()
  const requested = new Set<string>()
  let unsafeHeaders = false
  const { server, url } = await serveMedia(assets, 'stream.m3u8', request => {
    const { referer, authorization, cookie } = request.headers
    if (referer !== 'https://www.skool.com/' || authorization || cookie) {
      unsafeHeaders = true
      return false
    }
    requested.add(request.url?.slice(1) ?? '')
    return outcome === 'saved'
  })
  t.after(() => server.close())

  // Route only the expected signed playlist to loopback. Keep real yt-dlp flags and configuration.
  const tools = temporaryHome(t)
  writeFileSync(
    join(tools, 'yt-dlp'),
    `#!/usr/bin/env python3
import os, subprocess, sys
from pathlib import Path

args = sys.argv[1:]
os.environ['PATH'] = os.environ['PATH'].split(os.pathsep, 1)[1]
if args == ['--ignore-config', '--version']:
    os.execvp('yt-dlp', ['yt-dlp', *args])
(Path.home() / 'transfer').touch(exist_ok=False)
if sys.stdin.buffer.read() != b'https://stream.fixture.invalid/privatePlayback.m3u8?token=signedSecret\\n':
    sys.exit(1)
if any('://' in arg or 'signedSecret' in arg or 'fixture=yes' in arg for arg in args):
    sys.exit(1)
sys.exit(subprocess.run(['yt-dlp', *args], input=b'${url}\\n').returncode)
`,
    { mode: 0o700 }
  )
  await promisify(execFile)('python3', ['-B', 'v2/testDiagnosisPty.py', process.execPath, outcome], {
    env: {
      ...process.env,
      HOME: home,
      PATH: `${tools}:${process.env.PATH}`,
      no_proxy: '127.0.0.1',
      FIXTURE_CHROMIUM: chromium.executablePath(),
      NO_COLOR: '1',
      TERM: 'xterm'
    },
    timeout: 40000
  })
  assert.equal(unsafeHeaders, false)
  assert.deepEqual(requested, new Set(outcome === 'saved' ? assets.keys() : ['stream.m3u8']))
  const files = readdirSync(home, { recursive: true, encoding: 'utf8' })
  assert.ok(!files.some(file => file.endsWith('lesson.json')))
  const library = readFileSync(join(home, '.skool-skrap', 'library.sqlite'))
  for (const value of ['fixture.invalid', 'privatePlayback', 'signedSecret', 'fixture=yes'])
    assert.ok(!library.includes(value))
  return { home, files, server }
}

test('diagnose one pasted lesson, cancel, then confirm once and play offline', { timeout: 45000 }, async t => {
  const { home, files, server } = await diagnose(t, 'saved')
  const videos = files.filter(file => file.endsWith('.mp4'))
  assert.equal(videos.length, 1)
  assert.ok(videos[0].startsWith('Downloads/'))
  await verifyOffline(server, join(home, videos[0]))
})

test('diagnose a denied transfer without leaving a download folder', { timeout: 45000 }, async t => {
  const { files } = await diagnose(t, 'download-denied')
  assert.ok(!files.some(file => file.startsWith('Downloads/') || file.endsWith('.mp4')))
})
