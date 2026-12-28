import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { suite, type TestContext } from 'node:test'
import { promisify } from 'node:util'
import { chromium } from 'patchright'
import { generateHls, generateHlsMaster, serveMedia, verifyOffline } from './support/mediaFixture'
import { runPty, temporaryHome } from './support/testTerminal'

const failures = [
  'no-format',
  'destination-error',
  'download-denied',
  'transfer-failed',
  'missing-source',
  'lookup-failed',
  'lookup-missing',
  'lookup-reset',
  'wrong-id',
  'access-denied',
  'no-video',
  'unsupported'
] as const

type Outcome = 'saved' | 'override' | (typeof failures)[number]

// Route only expected signed playlists to loopback, keeping real yt-dlp flags.
function mediaTools(t: TestContext, playlists: Record<string, string>) {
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
playlists = ${JSON.stringify(playlists)}
source = sys.stdin.read()
matches = [key for key in playlists
           if source == f'https://stream.fixture.invalid/{key}.m3u8?token=signedSecret\\n']
if len(matches) != 1:
    sys.exit(1)
(Path.home() / 'transfer').touch(exist_ok=len(playlists) > 1 or os.environ.get('FIXTURE_LESSON') in ('interrupt', 'resume'))
if any('://' in arg or 'signedSecret' in arg or 'fixture=yes' in arg for arg in args):
    sys.exit(1)
key = matches[0]
full = Path.home() / 'full'
full_here = full.exists() and full.read_text() == key
if os.environ.get('FIXTURE_LESSON') == 'destination-error' or full_here:
    sys.exit('ERROR: unable to write data: [Errno 28] No space left on device')
if os.environ.get('FIXTURE_LESSON') == 'resume':
    attempts = Path.home() / 'attempts'
    with attempts.open('a') as log:
        print(key, file=log)
    if key == 'broken' and (Path.home() / 'finished-only').exists():
        import time
        print('transfer|finished|100%|NA|NA|NA|NA', flush=True)
        time.sleep(0.5)
        sys.exit(1)
    stubborn = Path.home() / 'stubborn'
    if key == 'broken' and stubborn.exists():
        # A helper inherits the pipes and ignores the first group signal.
        stubborn.unlink()
        helper = '''
import signal, time
from pathlib import Path
signal.signal(signal.SIGTERM, signal.SIG_IGN)
print('transfer|downloading|20%|NA|NA|1|5', flush=True)
time.sleep(6)
(Path.home() / 'survived').touch()
'''
        sys.exit(subprocess.run([sys.executable, '-c', helper]).returncode)
    if (Path.home() / 'unavailable').exists():
        sys.exit('ERROR: HTTP Error 503: Service Unavailable')
    if key == 'broken' and (Path.home() / 'slow').exists():
        args = ['--limit-rate', '16K', *args]
if os.environ.get('FIXTURE_LESSON') == 'interrupt':
    args = ['--limit-rate', '16K', *args]
sys.exit(subprocess.run(['yt-dlp', *args], input=(playlists[key] + '\\n').encode()).returncode)
`,
    { mode: 0o700 }
  )
  return tools
}

async function journey(t: TestContext, outcome: Outcome, diagnostic = false) {
  const home = temporaryHome(t)
  const height = outcome === 'saved' ? 1080 : outcome === 'override' ? 720 : undefined
  const assets = height || outcome === 'no-format' ? generateHlsMaster() : new Map<string, Buffer>()
  const expectsPlaylist = assets.size > 0 || outcome === 'download-denied' || outcome === 'transfer-failed'
  const requested = new Set<string>()
  let unsafeHeaders = false
  const { server, url } = await serveMedia(assets, 'stream.m3u8', request => {
    const { referer, authorization, cookie } = request.headers
    if (referer !== 'https://www.skool.com/' || authorization || cookie) {
      unsafeHeaders = true
      return false
    }
    const file = request.url?.slice(1) ?? ''
    // yt-dlp may inspect variant playlists before choosing which segments to download.
    if (file === 'stream.m3u8' || !assets.has(file) || !file.endsWith('.m3u8')) requested.add(file)
    return outcome !== 'download-denied'
  })
  t.after(() => server.close())

  const tools = mediaTools(t, { privatePlayback: url })
  await promisify(execFile)(
    'python3',
    ['-B', 'tests/pty/testJourneyPty.py', process.execPath, outcome, diagnostic ? 'diagnostic' : 'normal'],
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
  const expected = expectsPlaylist ? ['stream.m3u8'] : []
  if (height) {
    for (const file of assets.keys()) {
      if (file.startsWith(`${height}p`) && file.endsWith('.ts')) expected.push(file)
    }
  }
  assert.deepEqual(requested, new Set(expected))
  const files = readdirSync(home, { recursive: true, encoding: 'utf8' })
  assert.equal(files.includes('transfer'), expectsPlaylist || outcome === 'destination-error')
  assert.ok(!files.some(file => file.endsWith('lesson.json')))
  const library = readFileSync(join(home, '.skool-skrap', 'library.sqlite'))
  for (const value of ['fixture.invalid', 'privatePlayback', 'signedSecret', 'fixture=yes'])
    assert.ok(!library.includes(value))
  if (height) {
    const videos = files.filter(file => file.endsWith('.mp4'))
    assert.equal(videos.length, 1)
    const folder = outcome === 'saved' ? 'Downloads' : 'My videos'
    assert.equal(videos[0], join(folder, 'demo', 'Sample course', '06 - Lesson 6.mp4'))
    const file = join(home, videos[0])
    await verifyOffline(server, file)
    const probe = execFileSync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=height',
      '-of',
      'csv=p=0',
      file
    ])
    assert.equal(Number(probe), height)
  }
  return files
}

suite('Lesson downloads', { concurrency: 2 }, () => {
  for (const diagnostic of [false, true]) {
    const mode = diagnostic ? 'diagnostic' : 'normal'
    test(`${mode}: paste one lesson into an empty library, confirm once and play offline`, {
      timeout: 45000
    }, async t => {
      await journey(t, 'saved', diagnostic)
    })
  }

  test('recover from a blocked folder and save the highest qualifying video with one-run changes', {
    timeout: 45000
  }, async t => {
    await journey(t, 'override')
  })

  for (const failure of failures) {
    test(`report ${failure} without leaving a download folder`, { timeout: 45000 }, async t => {
      const files = await journey(t, failure, failure === 'download-denied')
      assert.ok(!files.some(file => file.startsWith('Downloads/') || file.endsWith('.mp4')))
    })
  }
})

test('download a partial course in classroom order and retain mixed results after restart', {
  timeout: 70000
}, async t => {
  const home = temporaryHome(t)
  const section = join(home, 'Downloads', 'demo', 'Sample course', '01 - Basics')
  mkdirSync(section, { recursive: true })
  const existing = join(section, '01 - Intro_One.mp4')
  writeFileSync(existing, 'previous download')
  // The middle transfer reaches the server, but its playlist returns 404.
  const assets = new Map([...generateHls('first'), ...generateHls('last')])
  const playlists: string[] = []
  const { server, url } = await serveMedia(assets, '', request => {
    if (request.url?.endsWith('.m3u8')) playlists.push(request.url)
    return true
  })
  t.after(() => server.close())
  const tools = mediaTools(t, { first: url + 'first.m3u8', broken: url + 'broken.m3u8', last: url + 'last.m3u8' })
  await promisify(execFile)('python3', ['-B', 'tests/pty/testBatchPty.py', process.execPath], {
    env: {
      ...process.env,
      HOME: home,
      PATH: `${tools}:${process.env.PATH}`,
      no_proxy: '127.0.0.1',
      FIXTURE_CHROMIUM: chromium.executablePath(),
      NO_COLOR: '1',
      TERM: 'xterm'
    },
    timeout: 65000
  })
  assert.deepEqual([...new Set(playlists)], ['/first.m3u8', '/broken.m3u8', '/last.m3u8'])
  assert.equal(readFileSync(existing, 'utf8'), 'previous download')
  const videos = ['01 - Intro_One (2).mp4', '05 - Intro_One.mp4']
  assert.deepEqual(readdirSync(section).sort(), [...videos, '01 - Intro_One.mp4'].sort())
  for (const video of videos) await verifyOffline(server, join(section, video))
  await verifyOffline(server, join(home, 'My videos', 'demo', 'Sample course', '01 - Basics', '01 - Intro_One.mp4'))
})

test('Ctrl+C stops an active local transfer and keeps it pending after restart', async t => {
  const { server, url } = await serveMedia(generateHlsMaster(), 'stream.m3u8')
  t.after(() => server.close())
  const tools = mediaTools(t, { privatePlayback: url })
  await runPty(t, 'tests/pty/testInterruptPty.py', {
    env: {
      FIXTURE_LESSON: 'interrupt',
      FIXTURE_CHROMIUM: chromium.executablePath(),
      PATH: `${tools}:${process.env.PATH}`,
      no_proxy: '127.0.0.1'
    },
    timeout: 60000
  })
})

test('resume an interrupted course and repair a damaged download after restart', async t => {
  const { server, url } = await serveMedia(generateHls(), 'stream.m3u8')
  t.after(() => server.close())
  const tools = mediaTools(t, { first: url, broken: url, last: url, unknown: url })
  await runPty(t, 'tests/pty/testResumePty.py', {
    env: {
      FIXTURE_LESSON: 'resume',
      FIXTURE_CHROMIUM: chromium.executablePath(),
      PATH: `${tools}:${process.env.PATH}`,
      no_proxy: '127.0.0.1'
    },
    timeout: 150000
  })
})

test('keep two profiles separate when resuming the same lesson after sign-in expires', async t => {
  const { server, url } = await serveMedia(generateHlsMaster(), 'stream.m3u8')
  t.after(() => server.close())
  const tools = mediaTools(t, { broken: url })
  await runPty(t, 'tests/pty/testProfilesPty.py', {
    env: {
      FIXTURE_LESSON: 'resume',
      FIXTURE_CHROMIUM: chromium.executablePath(),
      PATH: `${tools}:${process.env.PATH}`,
      no_proxy: '127.0.0.1'
    },
    timeout: 90000
  })
})

test('verify live workflow in disposable storage with synthetic Chromium and offline media', {
  skip: process.platform === 'win32' && 'Requires a POSIX pseudo-terminal'
}, async t => {
  const { server, url } = await serveMedia(generateHlsMaster([360]), 'stream.m3u8')
  t.after(() => server.close())
  const tools = mediaTools(t, { first: url, broken: url })
  await runPty(t, 'tests/pty/testVerifyLivePty.py', {
    env: {
      FIXTURE_LESSON: 'resume',
      FIXTURE_CHROMIUM: chromium.executablePath(),
      PATH: `${tools}:${process.env.PATH}`,
      no_proxy: '127.0.0.1'
    },
    timeout: 95000
  })
})
