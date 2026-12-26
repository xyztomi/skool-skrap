import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

function folder(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'media check-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

async function runMediaCli(directory: string, source: string, env = process.env) {
  const child = spawn(process.execPath, ['.build/media.js', directory], { env })
  let output = ''
  child.stdout.on('data', chunk => { output += chunk })
  child.stderr.on('data', chunk => { output += chunk })
  child.stdin.end(source + '\n')
  const [status] = await once(child, 'close')
  return { status, output }
}

async function serve(t: TestContext, video?: Buffer, dash?: string) {
  const name = dash ? 'private.mpd' : 'private.mp4'
  const assets = new Map<string, Buffer>()
  if (dash) {
    for (const file of readdirSync(dash)) assets.set('/' + file, readFileSync(join(dash, file)))
  }
  const server = createServer((request, response) => {
    const path = request.url?.split('?')[0] ?? ''
    const data = assets.get(path) ?? video
    const type = path.endsWith('.mpd') ? 'application/dash+xml' : 'video/mp4'
    response.writeHead(data ? 200 : 404, { 'Content-Type': type, 'Content-Length': data?.length ?? 0 })
    response.end(data)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return `http://127.0.0.1:${address.port}/${name}?token=secret`
}

function generateVideo(t: TestContext, name: string, options: string[] = []) {
  const fixture = join(folder(t), name)
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=160x90:d=1', ...options, fixture])
  return readFileSync(fixture)
}

test('save one MP4 that decodes offline without displaying the source', async t => {
  const directory = folder(t)
  const video = generateVideo(t, 'fixture.mp4')
  const result = await runMediaCli(directory, await serve(t, video))
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /Saved video.mp4/)
  assert.doesNotMatch(result.output, /private|secret|127\.0\.0\.1/)
  assert.deepEqual(readdirSync(directory), ['video.mp4'])
  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-f', 'mp4', '-i', join(directory, 'video.mp4'),
    '-map', '0:v:0', '-abort_on', 'empty_output', '-f', 'null', '-'])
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

test('convert video that cannot be copied directly into MP4', async t => {
  const directory = folder(t)
  const video = generateVideo(t, 'fixture.mkv', ['-c:v', 'huffyuv'])
  const result = await runMediaCli(directory, await serve(t, video))
  assert.equal(result.status, 0, result.output)
  assert.deepEqual(readdirSync(directory), ['video.mp4'])
})

test('combine separate video and audio tracks from a local DASH source', async t => {
  const directory = folder(t)
  const dash = folder(t)
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=160x90:d=1',
    '-f', 'lavfi', '-i', 'anullsrc=d=1', '-f', 'dash', join(dash, 'private.mpd')])
  const result = await runMediaCli(directory, await serve(t, undefined, dash))
  assert.equal(result.status, 0, result.output)
  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', join(directory, 'video.mp4'),
    '-map', '0:v:0', '-map', '0:a:0', '-abort_on', 'empty_output_stream', '-f', 'null', '-'])
})
