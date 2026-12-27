import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { suite, type TestContext } from 'node:test'
import { promisify } from 'node:util'
import { chromium } from 'patchright'
import { generateHls, serveMedia, verifyOffline } from './mediaFixture'
import { temporaryHome } from './testTerminal'

const failures = [
  'download-denied',
  'transfer-failed',
  'missing-source',
  'lookup-failed',
  'wrong-id',
  'access-denied',
  'no-video',
  'unsupported'
] as const

async function journey(t: TestContext, outcome: 'saved' | (typeof failures)[number], diagnostic = false) {
  const home = temporaryHome(t)
  const assets = outcome === 'saved' ? generateHls() : new Map<string, Buffer>()
  const transfer = outcome === 'saved' || outcome === 'download-denied' || outcome === 'transfer-failed'
  const requested = new Set<string>()
  let unsafeHeaders = false
  const { server, url } = await serveMedia(assets, 'stream.m3u8', request => {
    const { referer, authorization, cookie } = request.headers
    if (referer !== 'https://www.skool.com/' || authorization || cookie) {
      unsafeHeaders = true
      return false
    }
    requested.add(request.url?.slice(1) ?? '')
    return outcome !== 'download-denied'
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
  await promisify(execFile)(
    'python3',
    ['-B', 'v2/testJourneyPty.py', process.execPath, outcome, diagnostic ? 'diagnostic' : 'normal'],
    {
      env: {
        ...process.env,
        HOME: home,
        FIXTURE_LESSON: outcome,
        PATH: `${tools}:${process.env.PATH}`,
        no_proxy: '127.0.0.1',
        FIXTURE_CHROMIUM: chromium.executablePath(),
        NO_COLOR: '1',
        TERM: 'xterm'
      },
      timeout: 40000
    }
  )
  assert.equal(unsafeHeaders, false)
  assert.deepEqual(requested, new Set(outcome === 'saved' ? assets.keys() : transfer ? ['stream.m3u8'] : []))
  const files = readdirSync(home, { recursive: true, encoding: 'utf8' })
  assert.equal(files.includes('transfer'), transfer)
  assert.ok(!files.some(file => file.endsWith('lesson.json')))
  const library = readFileSync(join(home, '.skool-skrap', 'library.sqlite'))
  for (const value of ['fixture.invalid', 'privatePlayback', 'signedSecret', 'fixture=yes'])
    assert.ok(!library.includes(value))
  return { home, files, server }
}

suite('Lesson downloads', { concurrency: 2 }, () => {
  for (const diagnostic of [false, true]) {
    const mode = diagnostic ? 'diagnostic' : 'normal'
    test(`${mode}: paste one lesson into an empty library, confirm once and play offline`, {
      timeout: 45000
    }, async t => {
      const { home, files, server } = await journey(t, 'saved', diagnostic)
      const videos = files.filter(file => file.endsWith('.mp4'))
      assert.equal(videos.length, 1)
      assert.ok(videos[0].startsWith('Downloads/'))
      await verifyOffline(server, join(home, videos[0]))
    })
  }

  for (const failure of failures) {
    test(`report ${failure} without leaving a download folder`, { timeout: 45000 }, async t => {
      const { files } = await journey(t, failure, failure === 'download-denied')
      assert.ok(!files.some(file => file.startsWith('Downloads/') || file.endsWith('.mp4')))
    })
  }
})
