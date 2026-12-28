import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { preflightTools, saveVideo, type TransferUpdate } from '../src/media/media'
import { generateDash, generateHls, generateVideo, serveMedia, verifyOffline } from './support/mediaFixture'

function folder(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'media check-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

async function runMediaCli(directory: string, source: string, env = process.env) {
  const child = spawn(process.execPath, ['.build/src/media/media.js', directory], { env })
  let output = ''
  child.stdout.on('data', chunk => {
    output += chunk
  })
  child.stderr.on('data', chunk => {
    output += chunk
  })
  child.stdin.end(source + '\n')
  const [status] = await once(child, 'close')
  return { status, output }
}

async function serve(t: TestContext, assets: Map<string, Buffer> = new Map(), name = 'private.mp4') {
  const { server, url } = await serveMedia(assets, name)
  t.after(() => server.close())
  return url + '?token=secret'
}

function taggedVideo(t: TestContext, name: string, options: string[] = []) {
  const metadata = join(folder(t), 'source.ffmeta')
  writeFileSync(
    metadata,
    ';FFMETADATA1\ncomment=secret-comment\n[CHAPTER]\nTIMEBASE=1/1\nSTART=0\nEND=3\ntitle=secret-chapter\n'
  )
  const video = generateVideo(name, [
    '-f',
    'ffmetadata',
    '-i',
    metadata,
    '-map_metadata',
    '1',
    '-metadata:s:v',
    'handler_name=secret-handler',
    ...options
  ])
  for (const tag of ['secret-comment', 'secret-handler', 'secret-chapter']) {
    assert.ok(video.includes(tag), `Missing fixture tag ${tag}`)
  }
  return video
}

test('save one offline MP4 without displaying the source or retaining source metadata', async t => {
  const directory = folder(t)
  const video = taggedVideo(t, 'fixture.mp4')
  const result = await runMediaCli(directory, await serve(t, new Map([['private.mp4', video]])))
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /Saved video.mp4/)
  assert.doesNotMatch(result.output, /private|secret|127\.0\.0\.1/)
  assert.deepEqual(readdirSync(directory), ['video.mp4'])
  assert.ok(!readFileSync(join(directory, 'video.mp4')).includes('secret-'))
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-xerror',
    '-f',
    'mp4',
    '-i',
    join(directory, 'video.mp4'),
    '-map',
    '0:v:0',
    '-abort_on',
    'empty_output',
    '-f',
    'null',
    '-'
  ])
})

test('transfer updates show only progress, speed and ETA before video verification', async t => {
  const video = generateVideo()
  const { server, url } = await serveMedia(new Map(), 'private.mp4')
  t.after(() => server.close())
  // Give the downloader a measurable interval for its ETA.
  server.removeAllListeners('request')
  server.on('request', (_, response) => {
    response.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': video.length })
    response.write(video.subarray(0, 8192))
    setTimeout(() => response.end(video.subarray(8192)), 250)
  })
  const updates: TransferUpdate[] = []
  const reports: string[] = []
  const options = {
    report(stage: string) {
      reports.push(stage)
      if (stage === 'Video verification') assert.equal(updates.at(-1)?.percent, 100)
    },
    progress: { update: (update: TransferUpdate) => updates.push(update) }
  }
  assert.equal(await saveVideo(folder(t), `${url}?token=secret`, new AbortController().signal, options), 'saved')
  assert.ok(updates.some(update => update.speed && update.eta))
  assert.match(reports[1], /^Progress · Part 1 · bytes · calculated [\d.]+% · downloader [\d.]+%$/)
  assert.doesNotMatch(reports.join(' '), /secret|private|127\.0\.0\.1/)
  for (const { speed, eta, percent } of updates) {
    if (speed) assert.match(speed, /^\d+(?:\.\d+)?(?:[KMGT]i)?B\/s$/)
    if (eta) assert.match(eta, /^(?:\d+:)?\d\d:\d\d$/)
    if (percent !== undefined) assert.ok(percent >= 0 && percent <= 100)
  }
  assert.ok(!JSON.stringify(updates).includes('secret'))
})

test('a second download tracks completed HLS fragments even without segment sizes', async t => {
  const assets = generateHls()
  const { server, url } = await serveMedia(assets, 'stream.m3u8')
  t.after(() => server.close())
  const positions: number[] = []
  const progress = {
    update({ percent }: TransferUpdate) {
      if (percent !== undefined) positions.push(percent)
    }
  }
  async function download() {
    positions.length = 0
    const reports: string[] = []
    const report = (line: string) => reports.push(line)
    assert.equal(await saveVideo(folder(t), url, new AbortController().signal, { progress, report }), 'saved')
    const changes = positions.filter((value, i) => value !== positions[i - 1])
    assert.deepEqual(changes, [0, 33.3, 66.7, 99.9, 100])
    assert.equal(reports.length, 3)
    assert.equal(reports[0], 'Media transfer')
    assert.equal(reports[2], 'Video verification')
    assert.match(
      reports[1],
      /^Progress · Part 1 · fragments \d\/3 · calculated [\d.]+% · downloader (?:[\d.]+%|unknown)$/
    )
    return reports[1]
  }
  await download()

  server.removeAllListeners('request')
  server.on('request', (request, response) => {
    const name = request.url?.slice(1) ?? ''
    response.writeHead(200, { 'Content-Type': name.endsWith('.ts') ? 'video/mp2t' : 'application/vnd.apple.mpegurl' })
    response.end(assets.get(name))
  })
  assert.match(await download(), /fragments 0\/3 · calculated 0% · downloader 100%$/)
})

test('explain missing tools before transfer', async t => {
  const directory = folder(t)
  const result = await runMediaCli(directory, 'http://127.0.0.1/private.mp4', { ...process.env, PATH: directory })
  assert.equal(result.status, 1)
  assert.match(result.output, /Install yt-dlp/)
  assert.deepEqual(readdirSync(directory), [])
})

test('reject an inaccessible destination before contacting the source', async t => {
  const result = await runMediaCli(join(folder(t), 'missing'), 'http://127.0.0.1/private.mp4')
  assert.equal(result.status, 1)
  assert.match(result.output, /writable folder/)
})

test('leave an existing video untouched and explain the conflict', async t => {
  const directory = folder(t)
  const file = join(directory, 'video.mp4')
  writeFileSync(file, 'original')
  const result = await runMediaCli(directory, 'http://127.0.0.1:1/private.mp4')
  assert.equal(result.status, 1)
  assert.match(result.output, /already exists/)
  assert.equal(readFileSync(file, 'utf8'), 'original')
})

test('reject embedded credentials without printing them', async t => {
  const result = await runMediaCli(folder(t), 'https://user:secret@127.0.0.1:1/private.mp4')
  assert.equal(result.status, 1)
  assert.match(result.output, /HTTP.*without credentials/)
  assert.doesNotMatch(result.output, /secret|private/)
})

test('a failed transfer leaves no partial files or private diagnostics', async t => {
  const directory = folder(t)
  const result = await runMediaCli(directory, await serve(t))
  assert.equal(result.status, 1)
  assert.match(result.output, /Transfer failed/)
  assert.doesNotMatch(result.output, /Saved|private|secret|127\.0\.0\.1/)
  assert.deepEqual(readdirSync(directory), [])
})

test('drop source metadata when video requires conversion to MP4', async t => {
  const directory = folder(t)
  const video = taggedVideo(t, 'fixture.mkv', ['-c:v', 'huffyuv'])
  const result = await runMediaCli(directory, await serve(t, new Map([['private.mp4', video]])))
  assert.equal(result.status, 0, result.output)
  assert.deepEqual(readdirSync(directory), ['video.mp4'])
  assert.ok(!readFileSync(join(directory, 'video.mp4')).includes('secret-'))
})

test('combine separate video and audio tracks from a local DASH source', async t => {
  const directory = folder(t)
  const assets = generateDash(folder(t))
  const result = await runMediaCli(directory, await serve(t, assets, 'private.mpd'))
  assert.equal(result.status, 0, result.output)
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-xerror',
    '-i',
    join(directory, 'video.mp4'),
    '-map',
    '0:v:0',
    '-map',
    '0:a:0',
    '-abort_on',
    'empty_output_stream',
    '-f',
    'null',
    '-'
  ])
})

test('keep signed URLs out of yt-dlp and FFmpeg arguments', async t => {
  const bin = folder(t)
  const log = join(bin, 'calls')
  const env = {
    ...process.env,
    ORIGINAL_PATH: process.env.PATH,
    PATH: bin + ':' + process.env.PATH,
    CALL_LOG: log
  }
  // Keep the wrappers on PATH for nested tool calls. Record only tool names and
  // leak markers so a failure cannot copy the source into test diagnostics.
  for (const tool of ['yt-dlp', 'ffmpeg']) {
    writeFileSync(
      join(bin, tool),
      `#!/bin/sh
for arg do
  case "$arg" in
    *private.mp4*|*secret*) echo leak >> "$CALL_LOG" ;;
  esac
done
case " $* " in
  *" --version "*|*" -version "*) ;;
  *) echo ${tool} >> "$CALL_LOG" ;;
esac
real=$(PATH="$ORIGINAL_PATH" command -v ${tool}) || exit 1
exec "$real" "$@"
`,
      { mode: 0o755 }
    )
  }

  const url = await serve(t, new Map([['private.mp4', generateVideo()]]))
  const result = await runMediaCli(folder(t), url, env)
  assert.equal(result.status, 0, result.output)
  const calls = readFileSync(log, 'utf8').trim().split('\n')
  assert.ok(calls.includes('yt-dlp'))
  assert.ok(calls.includes('ffmpeg'))
  assert.ok(!calls.includes('leak'), 'A media tool received private source data in its arguments')
})

test('standalone media command saves a local HLS playlist for offline playback', async t => {
  const directory = folder(t)
  const { server, url } = await serveMedia(generateHls(), 'stream.m3u8')
  t.after(() => server.close())
  const result = await runMediaCli(directory, url + '?token=secret')
  assert.equal(result.status, 0, result.output)
  assert.doesNotMatch(result.output, /stream\.m3u8|secret|127\.0\.0\.1/)
  await verifyOffline(server, join(directory, 'video.mp4'))
})

test('only explicit expiry permits rediscovery after a refused transfer', async t => {
  const directory = folder(t)
  const { server, url } = await serveMedia(new Map(), 'expired.mp4')
  t.after(() => server.close())
  server.removeAllListeners('request')
  let status = 410
  server.on('request', (_, response) => response.writeHead(status).end())
  const { signal } = new AbortController()
  assert.equal(await saveVideo(directory, url, signal), 'expired')
  status = 403
  assert.equal(await saveVideo(directory, url, signal), 'download-denied')
  const denied = await runMediaCli(directory, url + '?token=private')
  assert.equal(denied.status, 1)
  assert.match(denied.output, /provider denied this download/)
  assert.doesNotMatch(denied.output, /private|127\.0\.0\.1|expired\.mp4/)
  status = 401
  assert.equal(await saveVideo(directory, url, signal), 'download-auth-required')
  status = 429
  assert.equal(await saveVideo(directory, url, signal), 'transfer-failed')
  status = 408
  assert.equal(await saveVideo(directory, url, signal), 'network')
  assert.deepEqual(readdirSync(directory), [])
})

test('a temporary fragment failure returns to the caller after one request', async t => {
  const directory = folder(t)
  const { server, url } = await serveMedia(new Map(), 'stream.m3u8')
  t.after(() => server.close())
  server.removeAllListeners('request')
  let attempts = 0
  server.on('request', (request, response) => {
    if (request.url === '/part.ts') {
      attempts++
      response.writeHead(503).end()
    } else {
      response.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' })
      response.end('#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\npart.ts\n#EXT-X-ENDLIST\n')
    }
  })
  assert.equal(await saveVideo(directory, url, new AbortController().signal), 'network')
  assert.equal(attempts, 1)
  assert.deepEqual(readdirSync(directory), [])
})

test('cancelling an active transfer removes the staged files', async t => {
  const directory = folder(t)
  const { server, url } = await serveMedia(new Map(), 'video.mp4')
  t.after(() => server.close())
  const controller = new AbortController()
  server.once('request', () => controller.abort())
  assert.equal(await saveVideo(directory, url, controller.signal), 'cancelled')
  assert.deepEqual(readdirSync(directory), [])
})

test('the HLS master keeps the highest quality available for offline playback', async t => {
  const directory = folder(t)
  const assets = generateHls()
  assets.set(
    'master.m3u8',
    Buffer.from(
      [
        '#EXTM3U',
        '#EXT-X-STREAM-INF:BANDWIDTH=100000,RESOLUTION=160x90',
        'unavailable.m3u8',
        '#EXT-X-STREAM-INF:BANDWIDTH=500000,RESOLUTION=320x180',
        'stream.m3u8'
      ].join('\n')
    )
  )
  const { server, url } = await serveMedia(assets, 'master.m3u8')
  t.after(() => server.close())
  assert.equal(await saveVideo(directory, `${url}?token=secret`, new AbortController().signal), 'saved')
  await verifyOffline(server, join(directory, 'video.mp4'))
})

test('a ceiling rejects unknown heights before downloading video segments', async t => {
  const directory = folder(t)
  const { server, url } = await serveMedia(generateHls(), 'stream.m3u8')
  t.after(() => server.close())
  let requestedSegment = false
  server.on('request', request => {
    if (request.url?.includes('.ts')) requestedSegment = true
  })
  const options = { maxHeight: 480 }
  assert.equal(await saveVideo(directory, url, new AbortController().signal, options), 'no-format')
  assert.equal(requestedSegment, false)
  assert.deepEqual(readdirSync(directory), [])
})

test('a ceiling blocks publication if the decoded video exceeds its advertised height', async t => {
  const directory = folder(t)
  const assets = generateHls()
  assets.set('master.m3u8', Buffer.from('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100000,RESOLUTION=160x90\nstream.m3u8\n'))
  const url = await serve(t, assets, 'master.m3u8')
  assert.equal(await saveVideo(directory, url, new AbortController().signal, { maxHeight: 90 }), 'no-format')
  assert.deepEqual(readdirSync(directory), [])
})

test('missing FFmpeg prevents a media request even when yt-dlp is installed', async t => {
  const directory = folder(t)
  const { server, url } = await serveMedia(new Map(), 'private.mp4')
  t.after(() => server.close())
  let contacted = false
  server.on('request', () => {
    contacted = true
  })
  const bin = folder(t)
  writeFileSync(join(bin, 'ffmpeg'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const original = process.env.PATH
  process.env.PATH = `${bin}:${original}`
  try {
    assert.equal(await preflightTools(new AbortController().signal), 'missing-tool')
    assert.equal(await saveVideo(directory, url, new AbortController().signal), 'missing-tool')
  } finally {
    process.env.PATH = original
  }
  assert.equal(contacted, false)
  assert.deepEqual(readdirSync(directory), [])
})

test('a ceiling includes video at the limit and retains separate DASH audio', async t => {
  const directory = folder(t)
  const { server, url } = await serveMedia(generateDash(folder(t)), 'private.mpd')
  t.after(() => server.close())
  const parts = new Map<number, number>()
  const snapshots: string[] = []
  let rowVisible = false
  function report(line: string) {
    assert.equal(rowVisible, false)
    if (line.startsWith('Progress')) snapshots.push(line)
  }
  const progress = {
    end() {
      rowVisible = false
    },
    update({ part, percent }: TransferUpdate) {
      rowVisible = true
      if (percent === undefined) return
      assert.ok(percent >= (parts.get(part) ?? 0))
      parts.set(part, percent)
    }
  }
  assert.equal(
    await saveVideo(directory, url, new AbortController().signal, { maxHeight: 90, progress, report }),
    'saved'
  )
  assert.equal(snapshots.length, 2)
  assert.match(snapshots[0], /^Progress · Part 1 · fragments /)
  assert.match(snapshots[1], /^Progress · Part 2 · fragments /)
  assert.deepEqual(
    [...parts],
    [
      [1, 100],
      [2, 100]
    ]
  )
  await verifyOffline(server, join(directory, 'video.mp4'))
})

test('keep a destination error when write access is revoked before publication and cleanup', {
  skip: process.getuid?.() === 0 || process.platform === 'win32'
}, async t => {
  const directory = folder(t)
  const { server, url } = await serveMedia(new Map([['private.mp4', generateVideo()]]), 'private.mp4')
  t.after(() => server.close())
  server.once('request', () => chmodSync(directory, 0o500))
  try {
    assert.equal(await saveVideo(directory, url, new AbortController().signal), 'destination-error')
    assert.ok(!readdirSync(directory).includes('video.mp4'))
  } finally {
    chmodSync(directory, 0o700)
  }
})
