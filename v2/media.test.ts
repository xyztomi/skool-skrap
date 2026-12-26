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

async function check(directory: string, source: string, env = process.env) {
  const child = spawn(process.execPath, ['.build/media.js', directory], { env })
  let output = ''
  child.stdout.on('data', chunk => { output += chunk })
  child.stderr.on('data', chunk => { output += chunk })
  child.stdin.end(source + '\n')
  const [status] = await once(child, 'close')
  return { status, output }
}

async function serve(t: TestContext, video?: Buffer) {
  const server = createServer((request, response) => {
    response.writeHead(video ? 200 : 404, { 'Content-Type': 'video/mp4', 'Content-Length': video?.length ?? 0 })
    response.end(video)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return `http://127.0.0.1:${address.port}/private.mp4?token=secret`
}

test('save one MP4 that decodes offline without displaying the source', async t => {
  const directory = folder(t)
  const fixture = join(folder(t), 'fixture.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=160x90:d=1', fixture])
  const video = readFileSync(fixture)
  const result = await check(directory, await serve(t, video))
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /Saved video.mp4/)
  assert.doesNotMatch(result.output, /private|secret|127\.0\.0\.1/)
  assert.deepEqual(readdirSync(directory), ['video.mp4'])
  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-f', 'mp4', '-i', join(directory, 'video.mp4'),
    '-map', '0:v:0', '-abort_on', 'empty_output', '-f', 'null', '-'])
})

test('explain missing tools before transfer', async t => {
  const directory = folder(t)
  const result = await check(directory, 'http://127.0.0.1/private.mp4', { ...process.env, PATH: directory })
  assert.equal(result.status, 1)
  assert.match(result.output, /Install yt-dlp/)
  assert.deepEqual(readdirSync(directory), [])
})

test('reject an inaccessible destination before contacting the source', async t => {
  const result = await check(join(folder(t), 'missing'), 'http://127.0.0.1/private.mp4')
  assert.equal(result.status, 1)
  assert.match(result.output, /writable folder/)
})

test('leave an existing video untouched and explain the conflict', async t => {
  const directory = folder(t)
  const file = join(directory, 'video.mp4')
  writeFileSync(file, 'original')
  const result = await check(directory, 'http://127.0.0.1:1/private.mp4')
  assert.equal(result.status, 1)
  assert.match(result.output, /already exists/)
  assert.equal(readFileSync(file, 'utf8'), 'original')
})

test('reject embedded credentials without printing them', async t => {
  const result = await check(folder(t), 'https://user:secret@127.0.0.1:1/private.mp4')
  assert.equal(result.status, 1)
  assert.match(result.output, /HTTP.*without credentials/)
  assert.doesNotMatch(result.output, /secret|private/)
})

test('a failed transfer leaves no partial files or private diagnostics', async t => {
  const directory = folder(t)
  const result = await check(directory, await serve(t))
  assert.equal(result.status, 1)
  assert.match(result.output, /Transfer failed/)
  assert.doesNotMatch(result.output, /Saved|private|secret|127\.0\.0\.1/)
  assert.deepEqual(readdirSync(directory), [])
})

test('convert video that cannot be copied directly into MP4', async t => {
  const directory = folder(t)
  const fixture = join(folder(t), 'fixture.mkv')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=160x90:d=1', '-c:v', 'huffyuv', fixture])
  const result = await check(directory, await serve(t, readFileSync(fixture)))
  assert.equal(result.status, 0, result.output)
  assert.deepEqual(readdirSync(directory), ['video.mp4'])
})
